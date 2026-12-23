import { auditCoverage, snippetText, type Reading, type SeoAudit, type SnippetCut } from '@app/seo-core';
import { SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { SNIPPET_ELLIPSIS } from '@app/specs/seo-content.spec';
import type { SeoCategory } from '@app/specs/seo-rules.spec';
import { formatCount } from './seo-view';

// The SEO Sheet's one-line answers (specs/surface-parts.feature.md, The SEO Sheet's frame): what a
// section says while it is closed, from the ready audit alone. A status only with something to fix.

export interface SectionAnswer {
  readonly text: string;
  readonly status: 'error' | 'warning' | null;
}

/**
 * The section's answer over `categories`: its worst error or warning, "and N more"; else `clean`, with
 * its notices counted. `wording` says a rule in this page's own numbers in place of the rule's title;
 * `also` is one more thing to fix that no rule reports.
 */
export function sectionAnswer(
  audit: Pick<SeoAudit, 'findings'>,
  categories: readonly SeoCategory[],
  clean: string,
  { wording = {}, also }: { readonly wording?: Partial<Record<string, string>>; readonly also?: string } = {},
): SectionAnswer {
  const mine = audit.findings.filter((finding) => categories.includes(finding.category));
  const fixes = mine.filter((finding) => finding.severity !== 'info');
  const worst = fixes.find((finding) => finding.severity === 'error') ?? fixes[0];
  if (worst) {
    const more = fixes.length - 1 + (also === undefined ? 0 : 1);
    return { text: `${wording[worst.ruleId] ?? worst.title}${more > 0 ? ` and ${formatCount(more)} more` : ''}`, status: worst.severity === 'error' ? 'error' : 'warning' };
  }
  if (also !== undefined) return { text: also, status: 'warning' };
  return { text: mine.length > 0 ? `${clean} · ${formatCount(mine.length)} ${mine.length === 1 ? 'notice' : 'notices'}` : clean, status: null };
}

/** What a count covers when it is not the whole page (`auditCoverage`): a list cut at its limit, or a page read in part. */
export function readScope({ read }: Reading, analysed?: number, total?: number): string {
  if (read === 'full') return '';
  return analysed !== undefined && total !== undefined && analysed < total ? ` in the first ${formatCount(analysed)}` : ' in the part read';
}

const plural = (count: number, noun: string): string => `${formatCount(count)} ${noun}${count === 1 ? '' : 's'}`;

export type OnPageSection = 'search' | 'headings' | 'url' | 'content' | 'links' | 'images';

/** On-Page's sections, in one line each. What of the page was read is `auditCoverage`'s to say: nothing is called missing, or counted as none, where it was not. */
export function onPageAnswers(audit: SeoAudit): Readonly<Record<OnPageSection, SectionAnswer>> {
  const { page } = audit;
  const { inputs } = auditCoverage(audit);
  const { descriptionDesktop, descriptionMobile } = audit.content.snippet;
  const texts = [['title', page.title], ['description', page.description]] as const;
  const unread = texts.filter(([name]) => inputs[name].read === 'none').map(([name]) => name);
  const absent = texts.filter(([name, value]) => inputs[name].read !== 'none' && !value?.text).map(([name]) => name);
  const inPart = texts.filter(([name, value]) => inputs[name].read === 'part' && value?.text).map(([name]) => name);
  const search = [absent.length > 0 ? `No ${absent.join(' or ')}` : null, unread.length > 0 ? `${unread.join(' and ')} not read` : null, inPart.length > 0 ? `${inPart.join(' and ')} read in part` : null].filter((part) => part !== null).join(', ');
  // Mobile's cut breaks no rule, and desktop's (which mobile, the shorter, has too) is only a notice: say
  // either here, as worth fixing. A cut title is a warning of its own.
  const cut = descriptionDesktop?.truncated ? 'Description is cut off on desktop and mobile' : descriptionMobile?.truncated ? 'Description is cut off on mobile' : undefined;
  const levels = [1, 2, 3, 4, 5, 6].map((level) => [level, page.headings.filter((heading) => heading.level === level).length] as const).filter(([, count]) => count > 0);
  const self = page.canonical === page.url && inputs.url.read === 'full' && inputs.canonicalUrl.read === 'full';
  const canonical = inputs.canonical.read === 'none' ? 'Canonical not read' : page.canonical === null ? 'No canonical' : self ? 'Canonical points to this page' : page.canonical === page.url ? 'Canonical set' : 'Canonical points to another address';
  const robots = { full: page.robots === null ? 'robots not set' : 'robots set', part: 'robots set in part', none: 'robots not read' }[inputs.robotsMeta.read];
  const { links, images } = page;
  const headingCounts = levels.map(([level, count]) => `${formatCount(count)} H${level}`).join(', ');
  const headings =
    inputs.headings.read === 'none'
      ? `${plural(page.headingTotal, 'heading')} · not read`
      : levels.length > 0
        ? // Hidden headings are in the total and never listed: only a full list is "the first N".
          `${headingCounts}${page.headings.length >= SNAPSHOT_LIMITS.maxHeadings ? readScope(inputs.headings, page.headings.length, page.headingTotal) : readScope(inputs.headings)}`
        : page.headingTotal === 0
          ? 'No headings'
          : `No visible headings${readScope(inputs.headings)}`;
  // Cut at the scan limit: at least so many. Cut by the time limit: so many in what was read.
  const words = `${formatCount(page.wordCount)}${page.textTruncated ? '+' : ''} ${page.wordCount === 1 ? 'word' : 'words'}${page.partial ? readScope(inputs.text) : ''}`;
  const imageScope = readScope(inputs.images, images.analysed, images.total);
  return {
    search: sectionAnswer(audit, ['title', 'meta-description'], search === '' ? 'Title and description fit' : `${search[0]!.toUpperCase()}${search.slice(1)}`, cut === undefined ? {} : { also: cut }),
    headings: sectionAnswer(audit, ['headings'], headings),
    url: sectionAnswer(audit, ['url', 'canonical', 'indexing', 'language', 'mobile'], `${canonical}, ${robots}`),
    content: sectionAnswer(audit, ['content'], inputs.text.read === 'none' ? 'Words not counted' : words),
    links: sectionAnswer(audit, ['links'], inputs.links.read === 'none' ? `${plural(links.total, 'link')} · not read` : `${formatCount(links.internal)} internal, ${formatCount(links.external)} external${links.other > 0 ? `, ${formatCount(links.other)} other` : ''}${readScope(inputs.links, links.analysed, links.total)}`),
    images: sectionAnswer(
      audit,
      ['images'],
      images.total === 0 ? 'No images' : inputs.images.read === 'none' ? `${plural(images.total, 'image')} · alt text not checked` : `${plural(images.analysed, 'image')}, none missing alt text${imageScope}`,
      { wording: { 'images-missing-alt': `${formatCount(images.missingAlt)} of ${formatCount(images.analysed)} ${images.missingAlt === 1 ? 'has' : 'have'} no alt text${imageScope}` } },
    ),
  };
}

/** A text where frost's measure cut it: what a result shows and what it drops (they join to the measured text); `null` when it fits. */
export function cutWords(text: string, cut: SnippetCut | null): { readonly kept: string; readonly lost: string } | null {
  if (!cut?.truncated) return null;
  const whole = snippetText(text);
  const kept = cut.shown.slice(0, cut.shown.length - SNIPPET_ELLIPSIS.length);
  return whole.startsWith(kept) ? { kept, lost: whole.slice(kept.length) } : null;
}
