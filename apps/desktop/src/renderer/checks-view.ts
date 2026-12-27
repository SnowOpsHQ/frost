import { linkTargetKey, type PageLink, type SeoAudit } from '@app/seo-core';
import {
  CHECKS_RULE_SPECS,
  LINK_REASON_LABELS,
  LINK_STATUS_LABELS,
  LINK_STATUS_KINDS,
  RECIPROCITY_LABELS,
  RECIPROCITY_STATUSES,
  type CheckKind,
  type CheckRunStatus,
  type ChecksState,
  type HreflangRunState,
  type LinkCheckResult,
  type LinkRunState,
  type LinkStatusKind,
  type ReciprocityStatus,
  type SitemapRunState,
} from '@app/specs/seo-checks.spec';
import type { Tone } from './indexability-view';
import { formatCount } from './seo-view';

// What the check surfaces show (acceptance `seo-checks.feature.md`, Panels): pure helpers, unit
// tested. Every URL and status comes from main; these only pick labels and tones.

/** A link's result in a run (looked up by its target: parsed, no fragment; a non-`http(s)` one by its `href`). */
export function linkResultIndex(run: LinkRunState | undefined, targets?: ReadonlyMap<PageLink, string | null>): (link: PageLink) => LinkCheckResult | undefined {
  if (!run?.results.length) return () => undefined;
  const byUrl = new Map(run.results.map((result) => [result.url, result]));
  return (link) => {
    const web = targets?.get(link);
    const key = (web === undefined ? linkTargetKey(link.href) : web) ?? link.href;
    return key === '' ? undefined : byUrl.get(key);
  };
}

/** How many results of each kind. */
export function linkKindCounts(run: LinkRunState | undefined): Record<LinkStatusKind, number> {
  const counts = Object.fromEntries(LINK_STATUS_KINDS.map((kind) => [kind, 0])) as Record<LinkStatusKind, number>;
  for (const result of run?.results ?? []) counts[result.kind] += 1;
  return counts;
}

/** The tone of a link's status chip. */
export function linkTone(kind: LinkStatusKind): Tone {
  switch (kind) {
    case 'ok':
      return 'ok';
    case 'broken':
      return 'error';
    case 'redirect':
    case 'blocked':
    case 'temporary':
      return 'warn';
    default:
      return 'muted';
  }
}

/** A link's status chip text: the status code (or the kind) and why, in frost's words. */
export function linkStatusText(result: LinkCheckResult): string {
  const label = LINK_STATUS_LABELS[result.kind];
  if (result.kind === 'skipped') return `${label}: ${LINK_REASON_LABELS[result.reason ?? 'not-http']}`;
  if (result.kind === 'blocked') return label;
  if (result.status !== null) return result.kind === 'broken' || result.kind === 'redirect' ? `${result.status} ${label}` : String(result.status);
  return result.reason ? `${label}: ${LINK_REASON_LABELS[result.reason]}` : label;
}

/** A link run's one-line progress / summary. `unasked`: how many of the settled no server was asked for (skipped, or blocked by robots.txt). */
export function runSummary(status: CheckRunStatus, settled: number, total: number, unasked = 0): string {
  const asked = settled - unasked;
  switch (status) {
    case 'running':
      return `Checking… ${formatCount(asked)} of ${formatCount(total - unasked)}`;
    case 'done':
      if (asked === 0) return 'No links checked';
      return `Checked ${unasked === 0 ? '' : `${formatCount(asked)} of `}${formatCount(total)} ${total === 1 ? 'link' : 'links'}`;
    case 'stopped':
      return `Stopped after ${formatCount(asked)} of ${formatCount(total - unasked)}`;
    case 'cancelled':
      return 'Cancelled: the page changed';
    case 'failed':
      return 'The check could not run';
    default:
      return 'Not checked yet';
  }
}

/** The links of `run` a server was asked for and answered, or did not. */
const askedOf = (run: LinkRunState): number => {
  const { skipped, blocked } = linkKindCounts(run);
  return run.settled - skipped - blocked;
};

export function linkRunSummary(run: LinkRunState): string {
  return runSummary(run.status, run.settled, run.total, run.settled - askedOf(run));
}

/** Why "Broken only" has nothing to show, as far as `run` can tell. */
export function noBrokenNote(run: LinkRunState): string {
  const asked = askedOf(run);
  if (run.status === 'running') return 'No broken links so far';
  if (run.status === 'failed' || run.status === 'cancelled') return runSummary(run.status, run.settled, run.total);
  if (asked === 0) return 'No links were checked';
  return run.status === 'done' && asked === run.total ? 'No broken links found' : `No broken links among the ${formatCount(asked)} checked`;
}

/** Why the list under "Broken only" is empty: none was found broken, or the other filters leave out the ones that were. */
export function noBrokenShown(run: LinkRunState): string {
  if (linkKindCounts(run).broken === 0) return noBrokenNote(run);
  return `No broken links match these filters${run.status === 'running' ? ' so far' : ''}`;
}

/** A link run's start and result, for its live line. */
export function linkRunSaid(run: LinkRunState): string {
  if (run.status === 'idle') return '';
  if (run.status === 'running') return 'Checking links';
  const { broken } = linkKindCounts(run);
  return `${linkRunSummary(run)}${broken > 0 ? `, ${formatCount(broken)} broken` : ''}`;
}

const RUN_ENDS: Readonly<Partial<Record<CheckRunStatus, string>>> = { failed: 'The check could not run.', cancelled: 'Cancelled: the page changed.' };

export interface SitemapFacts {
  readonly files: string;
  readonly urls: string;
  readonly lastmod: string;
  /** What of it was not read, and how the run ended if not by reading all. */
  readonly notes: readonly string[];
}

/** What a sitemap run read: a count or "No problems" for the whole site only once every sitemap was read whole. */
export function sitemapFacts(run: SitemapRunState): SitemapFacts {
  const running = run.status === 'running';
  const whole = run.status === 'done' && run.complete;
  // Read to its end, valid or not: its own row says which. One that broke off, or in which the budget ended, was read in part.
  const read = run.files.filter((file) => file.error === null || file.error === 'wrong-namespace').length;
  const part = run.files.filter((file) => file.error !== null && file.error !== 'wrong-namespace' && file.entries > 0).length;
  const known = run.omitted - run.unidentified;
  const tried = run.files.length;
  const nothing = read + part === 0 && run.urlCount === 0;
  const scope = whole ? '' : running ? ' so far' : ' in what was read';
  const looked = run.source !== 'fallback' || tried === 0 ? '' : run.robotsRead ? ' (no usable Sitemap line: tried /sitemap.xml)' : ' (tried /sitemap.xml)';
  const { invalid, future } = run.lastmod;
  const unread = running ? 'No file read yet' : 'No file read';
  const notes = [
    running ? 'Reading sitemaps…' : run.status === 'stopped' && !run.complete ? 'Stopped before every sitemap was read.' : (RUN_ENDS[run.status] ?? ''),
    run.source !== null && !run.robotsRead ? 'robots.txt was not read whole: it may name other sitemaps.' : '',
    // While it runs an index may still name one of them.
    known > 0 && !running ? `${formatCount(known)} more ${known === 1 ? 'sitemap was' : 'sitemaps were'} named and not read.` : '',
    run.unidentified > 0 ? `${formatCount(run.unidentified)} sitemap ${run.unidentified === 1 ? 'declaration was skipped: it has' : 'declarations were skipped: they have'} no address frost can read, or ${run.unidentified === 1 ? 'is' : 'are'} past the number it takes.` : '',
  ];
  return {
    files: tried === 0 ? (running ? 'None yet' : 'None') : `${formatCount(read)}${read === tried ? '' : ` of ${formatCount(tried)}`}${part > 0 ? `, ${formatCount(part)} in part` : ''}${running ? ' so far' : ''}${looked}`,
    urls: nothing ? unread : `${formatCount(run.urlCount)}${scope}`,
    lastmod: invalid + future > 0 ? `${formatCount(invalid)} not valid, ${formatCount(future)} in the future${scope && `,${scope}`}` : nothing ? unread : `No problems${scope}`,
    notes: notes.filter((note) => note !== ''),
  };
}

/** Until main has answered for the tab its checks are neither run nor not run: `null` for a run. */
export const LOADING = 'Loading…';
export const LOADING_LINK_CHECK = 'Loading the link check…';

/** What a sitemap run says of the page: the path's sitemap step, and its live line. */
export function sitemapAnswer(run: SitemapRunState | null): { readonly title: string; readonly value: string; readonly tone: Tone } {
  const step = (value: string, tone: Tone = 'muted', title = 'Listed in a sitemap') => ({ title, value, tone });
  if (run === null) return step(LOADING);
  if (run.status === 'idle' || run.status === 'cancelled') return step('Not checked');
  if (run.status === 'running') return step('Checking…');
  if (run.status === 'failed') return step('The check could not run');
  if (run.listed !== null) return run.listed ? step('Page is listed', 'ok') : step('Page is not listed', 'warn', 'Not in a sitemap');
  if (!run.complete) return step('Couldn’t check every sitemap');
  return step(run.files.length > 0 && run.files.every((file) => file.error === 'not-found') ? 'No sitemap found' : 'Unknown');
}

/** A sitemap run's start and result, for its live line: the words the path and the notes under it show. */
export function sitemapRunSaid(run: SitemapRunState): string {
  if (run.status === 'idle') return '';
  const { notes } = sitemapFacts(run);
  return run.status === 'running' ? notes[0]! : [...new Set([`${sitemapAnswer(run).value}.`, ...notes])].join(' ');
}

/** Each outcome of one alternate, and of several. */
const RETURNS: Readonly<Record<ReciprocityStatus, readonly [string, string]>> = {
  reciprocal: ['links back', 'link back'],
  'wrong-language': ['links back with another language', 'link back with another language'],
  'missing-return': ['does not link back', 'do not link back'],
  unreachable: ['could not be read', 'could not be read'],
  skipped: ['was not checked', 'were not checked'],
};

/** How many alternates came to what: only a link back in the page's own language is one. */
function returnsFound({ alternates }: HreflangRunState): string {
  if (alternates.length === 1) return `The alternate ${RETURNS[alternates[0]!.status][0]}.`;
  const counts = RECIPROCITY_STATUSES.map((status) => [status, alternates.filter((alternate) => alternate.status === status).length] as const).filter(([, n]) => n > 0);
  return `Of ${formatCount(alternates.length)} alternates, ${counts.map(([status, n]) => `${formatCount(n)} ${RETURNS[status][n === 1 ? 0 : 1]}`).join(', ')}.`;
}

/**
 * The line over the list of alternates, which is also what is said of the run: how it goes, what it came
 * to, or why there is none; `null` before one. `whole`: every annotation of the page was read.
 */
export function hreflangLine(run: HreflangRunState, whole: boolean): string | null {
  const some = run.alternates.length > 0;
  if (run.status === 'running') {
    const checked = run.alternates.filter((alternate) => alternate.status !== 'skipped').length;
    return `Checking return links…${checked > 0 ? ` ${formatCount(checked)} checked` : ''}`;
  }
  const over = run.over > 0 ? ` ${formatCount(run.over)} more ${run.over === 1 ? 'was' : 'were'} not checked.` : '';
  if (run.status === 'stopped') return `${some ? `Stopped. ${returnsFound(run)} Those not in this list were not checked.` : 'Stopped before any alternate was checked.'}${over}`;
  if (run.status === 'done') return some ? `${returnsFound(run)}${over}` : `No alternate other than this page to check${whole ? '' : ' in the part read'}.`;
  return RUN_ENDS[run.status] ?? null;
}

const checkOf = ({ id, category }: (typeof CHECKS_RULE_SPECS)[number]): CheckKind => (category === 'links' ? 'links' : id.startsWith('sitemap-') ? 'sitemaps' : 'hreflang');

export const EARLIER_FINDINGS = 'From the check before this one';

/** The rules whose findings in an audit are of an earlier run (`scored`, `SeoAudit.checkRuns`) than the one that shows. */
export function earlierFindings(scored: SeoAudit['checkRuns'], checks: ChecksState | null): ReadonlySet<string> {
  const stale = CHECKS_RULE_SPECS.filter((rule) => {
    const run = checks?.[checkOf(rule)];
    const from = scored[checkOf(rule)];
    return run !== undefined && run.status !== 'idle' && from !== null && from !== run.startedAt;
  });
  return new Set(stale.map((rule) => rule.id));
}

export function reciprocityTone(status: ReciprocityStatus): Tone {
  return status === 'reciprocal' ? 'ok' : status === 'skipped' || status === 'unreachable' ? 'muted' : 'error';
}

export function reciprocityText(status: ReciprocityStatus): string {
  return RECIPROCITY_LABELS[status];
}

/** The checks state if it is for `tabId` (main answers for the URL the tab shows now: another URL's runs are idle). */
export function checksFor(state: ChecksState | null, tabId: number): ChecksState | null {
  return state !== null && state.tabId === tabId ? state : null;
}

// The latest state seen per tab while it is watched (the command palette's "Stop" asks whether a
// check runs). A tab nothing watches is forgotten: its run may end unseen.
const latest = new Map<number, ChecksState>();

export function rememberChecks(state: ChecksState): void {
  latest.set(state.tabId, state);
  while (latest.size > 32) latest.delete(latest.keys().next().value!);
}

export function knownChecks(tabId: number): ChecksState | undefined {
  return latest.get(tabId);
}

/** The tab's watch ended (its panel closed, the tab switched or closed): its last state may go stale. */
export function forgetChecks(tabId: number): void {
  latest.delete(tabId);
}
