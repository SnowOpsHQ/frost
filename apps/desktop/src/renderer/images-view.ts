import { altState, imageCounts, isSvg, type Finding, type PageImage, type Reading, type SeoAudit } from '@app/seo-core';
import { IMAGE_OVERSIZE_FACTOR, SEO_RULE_SPECS, type SeoRuleId, type SeoRuleSpec } from '@app/specs/seo-rules.spec';
import { IMAGE_FILTERS, type ImageFilter } from '@app/specs/seo-sidebar.spec';
import type { StatusMarkStatus } from './components/StatusMark';
import { formatCount } from './seo-view';
import { readScope } from './sheet-view';

// What the Images panel says about each check (acceptance `seo-panels.feature.md`, Page panel helpers),
// from the audit's own list. Pure.

export type ImageCheck = Exclude<ImageFilter, 'all'>;
export const IMAGE_CHECKS = IMAGE_FILTERS.filter((filter): filter is ImageCheck => filter !== 'all');

/** Images a group shows before "Show all". */
export const IMAGES_SHOWN = 6;

interface CheckWords {
  readonly rule: SeoRuleId;
  readonly label: string;
  /** "1 of 2 images" + this. */
  readonly found: readonly [one: string, many: string];
  readonly none: string;
  /** The images it does not name. */
  readonly rest: string;
  readonly why: string;
  /** An image the check has nothing measured to judge by. */
  readonly unread: (image: PageImage) => boolean;
}

const notRead = (image: PageImage, measure: NonNullable<PageImage['unread']>[number]): boolean => image.unread?.includes(measure) ?? false;

const OVER = `over ${IMAGE_OVERSIZE_FACTOR}× the size shown`;
const WORDS: Readonly<Record<ImageCheck, CheckWords>> = {
  'missing-alt': {
    rule: 'images-missing-alt',
    label: 'No alt text',
    found: ['has no alt text', 'have no alt text'],
    none: 'No image is missing alt text',
    rest: 'Has alt text',
    why: 'Alt text tells screen readers and search engines what an image shows.',
    unread: () => false,
  },
  'no-dimensions': {
    rule: 'images-missing-dimensions',
    label: 'No width and height',
    found: ['has no width and height', 'have no width and height'],
    none: 'No image shown lacks a width and height',
    rest: 'Other images',
    why: 'The content below jumps when the image arrives.',
    unread: (image) => image.rendered === null || notRead(image, 'cssSized'),
  },
  oversized: {
    rule: 'images-oversized',
    label: 'Oversized files',
    found: [`is ${OVER}`, `are ${OVER}`],
    none: `No image measured is ${OVER}`,
    rest: 'Other images',
    why: 'The browser downloads pixels that nobody sees.',
    unread: (image) => !isSvg(image.src) && (image.rendered === null || image.natural === null || notRead(image, 'natural')),
  },
  'lazy-first-viewport': {
    rule: 'images-lazy-in-first-viewport',
    label: 'Lazy on the first screen',
    found: ['loads lazily on the first screen', 'load lazily on the first screen'],
    none: 'No image loads lazily on the first screen',
    rest: 'Other images',
    why: 'Images people see first arrive late.',
    unread: (image) => notRead(image, 'rendered') && image.loading?.trim().toLowerCase() === 'lazy',
  },
};

export const imageCheckWords = (check: ImageCheck): CheckWords => WORDS[check];

export function imageCheckRule(check: ImageCheck): SeoRuleSpec {
  return SEO_RULE_SPECS.find((rule) => rule.id === WORDS[check].rule)!;
}

type Facts = Pick<SeoAudit['page'], 'imageList' | 'images'>;

const RANK = { error: 0, warning: 1, info: 2 } as const;

/** The worst check that names an image; `null` with nothing to fix. */
export function worstImageCheck(images: readonly PageImage[]): ImageCheck | null {
  const counts = imageCounts(images);
  const failing = IMAGE_CHECKS.filter((check) => counts[check] > 0);
  return failing.sort((a, b) => RANK[imageCheckRule(a).severity] - RANK[imageCheckRule(b).severity])[0] ?? null;
}

const unmeasured = (images: readonly PageImage[], check: ImageCheck): number => images.filter(WORDS[check].unread).length;

/** A check's line: how many images it names, of which ones when not all were read (`reading`), and how many it could not judge. */
export function imageCheckResult({ imageList: images, images: { total } }: Facts, check: ImageCheck, reading: Reading): string {
  const count = imageCounts(images)[check];
  const skipped = unmeasured(images, check);
  const found = count > 0 ? `${formatCount(count)} of ${formatCount(images.length)}` : skipped === images.length ? null : `None${readScope(reading, images.length, total)}`;
  return [found, skipped > 0 ? `${formatCount(skipped)} not measured` : null].filter((part) => part !== null).join(' · ');
}

/** A check's mark: passed only when it judged every image of the page. */
export function imageCheckStatus(images: readonly PageImage[], check: ImageCheck, reading: Reading): StatusMarkStatus {
  if (imageCounts(images)[check] > 0) return imageCheckRule(check).severity;
  return reading.read === 'full' && unmeasured(images, check) === 0 ? 'pass' : 'unchecked';
}

/** The image findings that are none of the checks', so no line and no card shows them. */
export function otherImageFindings(findings: readonly Finding[]): readonly Finding[] {
  return findings.filter((finding) => finding.category === 'images' && !IMAGE_CHECKS.some((check) => WORDS[check].rule === finding.ruleId));
}

/** The mark of the card that says no check named an image (`others`: findings of the rest). */
export function imagesLeadStatus(images: readonly PageImage[], others: readonly Finding[], reading: Reading): StatusMarkStatus {
  if (others.length > 0) return others[0]!.severity;
  return images.length > 0 && IMAGE_CHECKS.every((check) => imageCheckStatus(images, check, reading) === 'pass') ? 'pass' : 'unchecked';
}

/** The first card's heading: `check`'s result, or that no check found anything (`null`; `others`: how many findings the rest have). `reading`: how much of the page's images was read. */
export function imagesHeading(page: Facts, check: ImageCheck | null, reading: Reading, others = 0): string {
  const images = page.imageList;
  const scope = readScope(reading, images.length, page.images.total);
  if (images.length === 0) return reading.read === 'full' ? 'This page has no images' : `Images not read. The page has ${formatCount(page.images.total)}.`;
  const all = `${formatCount(images.length)} ${images.length === 1 ? 'image' : 'images'}`;
  if (check === null) {
    const where = scope ? scope.replace(/^ in /, '').replace(/^the first [\d,]+$/, `the first ${all}`) : all;
    if (others > 0) return `${formatCount(others)} ${others === 1 ? 'notice' : 'notices'} for ${where}`;
    const skipped = images.filter((image) => IMAGE_CHECKS.some((one) => WORDS[one].unread(image))).length;
    return `No problems found in ${where}${skipped > 0 ? `, ${formatCount(skipped)} not measured` : ''}`;
  }
  const count = imageCounts(images)[check];
  const { found, none } = WORDS[check];
  if (count === 0) {
    const skipped = unmeasured(images, check);
    if (skipped === images.length) return `${all} not measured`;
    return `${none}${scope}${skipped > 0 ? `, ${formatCount(skipped)} not measured` : ''}`;
  }
  return `${formatCount(count)} of ${all} ${found[count === 1 ? 0 : 1]}${scope}`;
}

/** The group under the first card; `images`: its own. */
export function imageRestTitle(images: readonly PageImage[], check: ImageCheck | null): string {
  if (check === null) return 'Images';
  if (check !== 'missing-alt') return WORDS[check].rest;
  const decorative = images.filter((image) => altState(image) === 'decorative').length;
  return decorative === 0 ? WORDS[check].rest : decorative === images.length ? 'Marked decorative' : 'Has alt text or is decorative';
}
