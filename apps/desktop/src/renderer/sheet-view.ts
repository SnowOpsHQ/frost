import { snippetText, type SeoAudit, type SnippetCut } from '@app/seo-core';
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

/** What a count covers when it is not the whole page: a list cut at its limit, or a page read in part. */
export function readScope(page: Pick<SeoAudit['page'], 'partial'>, analysed?: number, total?: number): string {
  if (analysed !== undefined && total !== undefined && analysed < total) return ` in the first ${formatCount(analysed)}`;
  return page.partial ? ' in the part read' : '';
}

/**
 * What the heading counts cover. `headingTotal` counts hidden headings, which are never listed, so a
 * shorter list is only "the first N" once it is full.
 */
function headingScope(page: Pick<SeoAudit['page'], 'partial' | 'headings' | 'headingTotal'>): string {
  return page.headings.length >= SNAPSHOT_LIMITS.maxHeadings ? readScope(page, page.headings.length, page.headingTotal) : readScope(page);
}

const plural = (count: number, noun: string): string => `${formatCount(count)} ${noun}${count === 1 ? '' : 's'}`;

export type OnPageSection = 'search' | 'headings' | 'url' | 'content' | 'links' | 'images';

/** On-Page's sections, in one line each. */
export function onPageAnswers(audit: SeoAudit): Readonly<Record<OnPageSection, SectionAnswer>> {
  const { page } = audit;
  const { descriptionDesktop, descriptionMobile } = audit.content.snippet;
  // Rules that need the whole page do not run on a part of it: say what was not found there.
  const unread = [page.title?.text ? null : 'title', page.description?.text ? null : 'description'].filter((name) => name !== null);
  // Mobile's cut breaks no rule, and desktop's (which mobile, the shorter, has too) is only a notice: say
  // either here, as worth fixing. A cut title is a warning of its own.
  const cut = descriptionDesktop?.truncated ? 'Description is cut off on desktop and mobile' : descriptionMobile?.truncated ? 'Description is cut off on mobile' : undefined;
  const levels = [1, 2, 3, 4, 5, 6].map((level) => [level, page.headings.filter((heading) => heading.level === level).length] as const).filter(([, count]) => count > 0);
  const self = page.canonical === page.url && page.url.length < SNAPSHOT_LIMITS.maxUrlChars;
  const canonical = page.canonical === null ? 'No canonical' : self ? 'Canonical points to this page' : page.canonical === page.url ? 'Canonical set' : 'Canonical points to another address';
  const { links, images } = page;
  const headingCounts = levels.map(([level, count]) => `${formatCount(count)} H${level}`).join(', ');
  const imageScope = readScope(page, images.analysed, images.total);
  return {
    search: sectionAnswer(audit, ['title', 'meta-description'], unread.length > 0 ? `No ${unread.join(' or ')}${readScope(page)}` : 'Title and description fit', cut === undefined ? {} : { also: cut }),
    headings: sectionAnswer(audit, ['headings'], levels.length > 0 ? `${headingCounts}${headingScope(page)}` : page.headingTotal === 0 ? `No headings${readScope(page)}` : page.partial ? `${plural(page.headingTotal, 'heading')} · not read` : 'No visible headings'),
    url: sectionAnswer(audit, ['url', 'canonical', 'indexing', 'language', 'mobile'], `${canonical}, ${page.robots === null ? 'robots not set' : 'robots set'}${readScope(page)}`),
    content: sectionAnswer(audit, ['content'], page.wordCount === 0 && page.textTruncated ? 'Words not counted' : `${formatCount(page.wordCount)}${page.textTruncated ? '+' : ''} ${page.wordCount === 1 ? 'word' : 'words'}${readScope(page)}`),
    links: sectionAnswer(audit, ['links'], links.analysed === 0 && links.total > 0 ? `${plural(links.total, 'link')} · not read` : `${formatCount(links.internal)} internal, ${formatCount(links.external)} external${links.other > 0 ? `, ${formatCount(links.other)} other` : ''}${readScope(page, links.analysed, links.total)}`),
    images: sectionAnswer(
      audit,
      ['images'],
      images.total === 0
        ? `No images${imageScope}`
        : images.analysed === 0
          ? `${plural(images.total, 'image')} · alt text not checked`
          : `${plural(images.analysed, 'image')}, none missing alt text${imageScope}`,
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
