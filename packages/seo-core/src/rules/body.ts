import { IMAGE_ALT_MAX_CHARS, IMAGE_OVERSIZE_FACTOR, THIN_CONTENT_WORDS, URL_MAX_CHARS } from '@app/specs/seo-rules.spec';
import { headingsReading } from '../coverage';
import { isLazyInFirstViewport, isOversized, lacksDimensions } from '../images';
import { relFlags } from '../links';
import type { FindingDetails, PageHeading, PageImage, PageSnapshot } from '../types';
import { characters, details, fact, formatCount, parseUrl, withoutFragment } from '../util';

// Checks on the document's body (headings, text, images, links) and on the page URL (catalog:
// `specs/seo-rules.spec.ts`). Lists are the snapshot's capped lists; counts say "of the analysed".

type Check = (snapshot: PageSnapshot) => FindingDetails | null;

/** `n of the m analysed` (`of m` only when the list was capped below the page's total). */
function ofAnalysed(n: number, analysed: number, total: number): string {
  return analysed < total ? `${formatCount(n)} of the first ${formatCount(analysed)} (page has ${formatCount(total)})` : `${formatCount(n)} of ${formatCount(total)}`;
}

/** A sample's label for an element without a usable URL. */
const orNone = (value: string) => value || '(none)';

/** `w × h` of a measured size. */
const size = (value: { width: number; height: number }) => `${formatCount(value.width)} × ${formatCount(value.height)}`;

/** A sample for an oversized image: its source, natural and rendered sizes. */
const oversizedSample = (image: PageImage) => `${orNone(image.src)} (${size(image.natural!)} shown at ${size(image.rendered!)})`;

function pagePath(s: PageSnapshot): string {
  return parseUrl(s.url)?.pathname ?? '';
}

/** A heading's text in a sample. */
const headingText = ({ text, truncated }: PageHeading): string => text || (truncated ? '(text not read)' : '(empty)');

// Shared with the local Explore frost example. A shallower heading may skip any number of levels.
export function skippedHeadingLevels(headings: readonly PageHeading[]): string[] {
  const skips: string[] = [];
  for (let i = 1; i < headings.length; i++) {
    const before = headings[i - 1]!;
    const heading = headings[i]!;
    if (heading.level > before.level + 1) skips.push(`H${before.level} → H${heading.level}: ${headingText(heading)}`);
  }
  return skips;
}

export const BODY_CHECKS = {
  // An H1 may follow the headings that were read.
  'h1-missing': (s) => (s.headings.some((h) => h.level === 1) || headingsReading(s.headingsTruncated === true, s.headings.length, s.headingTotal).read !== 'full' ? null : details([fact('H1 headings', 'None')])),
  'h1-multiple': (s) => {
    const h1s = s.headings.filter((h) => h.level === 1);
    return h1s.length > 1 ? details([fact('H1 headings', formatCount(h1s.length))], h1s.map(headingText), h1s.length) : null;
  },
  'h1-empty': (s) => {
    const empty = s.headings.filter((h) => h.level === 1 && h.text === '' && !h.truncated);
    return empty.length > 0 ? details([fact('Empty H1 headings', formatCount(empty.length))], [], empty.length) : null;
  },
  'heading-level-skipped': (s) => {
    const skips = skippedHeadingLevels(s.headings);
    return skips.length > 0 ? details([fact('Skips', formatCount(skips.length))], skips, skips.length) : null;
  },

  'content-thin': (s) =>
    !s.textTruncated && s.wordCount < THIN_CONTENT_WORDS ? details([fact('Words', formatCount(s.wordCount)), fact('Recommended', `at least ${formatCount(THIN_CONTENT_WORDS)}`)]) : null,

  'images-missing-alt': (s) => {
    const missing = s.images.filter((image) => image.alt === null);
    return missing.length > 0 ? details([fact('Images without alt', ofAnalysed(missing.length, s.images.length, s.imageTotal))], missing.map((image) => orNone(image.src)), missing.length) : null;
  },
  'image-alt-too-long': (s) => {
    const long = s.images.filter((image) => image.alt !== null && image.alt.length > IMAGE_ALT_MAX_CHARS);
    if (long.length === 0) return null;
    const longest = Math.max(...long.map((image) => image.alt!.length));
    return details(
      [fact('Images', formatCount(long.length)), fact('Longest alt', characters(longest)), fact('Recommended', `at most ${IMAGE_ALT_MAX_CHARS} characters`)],
      long.map((image) => image.alt!.text),
      long.length,
    );
  },

  'images-missing-dimensions': (s) => {
    const missing = s.images.filter(lacksDimensions);
    return missing.length > 0
      ? details([fact('Images without width and height', ofAnalysed(missing.length, s.images.length, s.imageTotal))], missing.map((image) => orNone(image.src)), missing.length)
      : null;
  },
  'images-oversized': (s) => {
    const oversized = s.images.filter(isOversized);
    return oversized.length > 0
      ? details([fact('Oversized images', ofAnalysed(oversized.length, s.images.length, s.imageTotal)), fact('Threshold', `natural size over ${IMAGE_OVERSIZE_FACTOR}× the size shown`)], oversized.map(oversizedSample), oversized.length)
      : null;
  },
  'images-lazy-in-first-viewport': (s) => {
    const lazy = s.images.filter(isLazyInFirstViewport);
    return lazy.length > 0 ? details([fact('Lazy images in the first viewport', formatCount(lazy.length))], lazy.map((image) => orNone(image.src)), lazy.length) : null;
  },

  'links-empty-anchor': (s) => {
    const empty = s.links.filter((link) => link.text === '' && !link.textTruncated);
    return empty.length > 0 ? details([fact('Links without text', ofAnalysed(empty.length, s.links.length, s.linkTotal))], empty.map((link) => orNone(link.href)), empty.length) : null;
  },
  'links-javascript-href': (s) => {
    const scripted = s.links.filter((link) => link.scheme === 'javascript:');
    return scripted.length > 0 ? details([fact('javascript: links', ofAnalysed(scripted.length, s.links.length, s.linkTotal))], scripted.map((link) => link.text || orNone(link.href)), scripted.length) : null;
  },
  'links-nofollow': (s) => {
    const nofollow = s.links.filter((link) => relFlags(link).nofollow);
    return nofollow.length > 0 ? details([fact('nofollow links', ofAnalysed(nofollow.length, s.links.length, s.linkTotal))], nofollow.map((link) => orNone(link.href)), nofollow.length) : null;
  },

  'url-too-long': (s) => {
    const url = parseUrl(s.url);
    const length = url ? [...withoutFragment(url)].length : 0;
    return length > URL_MAX_CHARS ? details([fact('URL', url!.href), fact('Length', characters(length)), fact('Recommended', `at most ${URL_MAX_CHARS} characters`)]) : null;
  },
  // Percent-escapes (`%E6`) are encoded bytes, not letters of the path.
  'url-uppercase': (s) => (/[A-Z]/.test(pagePath(s).replace(/%[0-9A-Fa-f]{2}/g, '')) ? details([fact('Path', pagePath(s))]) : null),
  'url-underscores': (s) => (pagePath(s).includes('_') ? details([fact('Path', pagePath(s))]) : null),
} as const satisfies Record<string, Check>;
