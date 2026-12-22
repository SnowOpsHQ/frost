import { formatBytes } from '@app/seo-core';
import { LEGAL_GATE_NOTE } from '@app/specs/data-sources.spec';
import { SEO_CATEGORY_LABELS, SEO_RULE_SPECS, type SeoCategory, type SeoSeverity } from '@app/specs/seo-rules.spec';
// Type-only from the Zod spec (its schemas must stay out of this bundle: strict Trusted Types).
import type { CrawlCsvAnswer, CrawlPageFilter, CrawlPageListRow, CrawlPagesSummary, CrawlRunView, CrawlStartInput, CrawlStatusView, CrawlTreeNode, CrawlWatchView } from '@app/specs/site-crawl.schema';
import {
  CRAWL_EXCLUDED_CATEGORIES,
  CRAWL_EXCLUDED_RULES,
  CRAWL_INTERVAL_MS,
  CRAWL_LIMITS,
  CRAWL_PAGE_FLAGS,
  CRAWL_PAGES_LIMITS,
  CRAWL_REFUSAL_TEXT,
  CRAWL_REFRESH_MS,
  CRAWL_ROBOTS_UNREACHABLE_MESSAGE,
  CRAWL_RULE_IDS,
  CRAWL_SCORE_LABEL,
  CRAWL_SLOW_DOWN_MESSAGE,
  crawlPageFlags,
  type CrawlPageOutcome,
  type CrawlPageSort,
  type CrawlRobotsVerdict,
  type CrawlRunReason,
  type CrawlRunState,
  type CrawlScope,
  type CrawlServiceAnswer,
  type CrawlSortDirection,
  type CrawlStatusClass,
} from '@app/specs/site-crawl.spec';
import { parseWebUrl } from '@app/specs/web-url.spec';

// The site crawl sheet's view model (Phase 12 Task 7; spec `site-crawl.spec.ts`; acceptance
// `site-crawl.feature.md`, Pages and Site structure: The crawl sheet, Pages, Site structure). Pure: the
// sheet (`components/crawl/*`) renders what this answers and sends what it builds. Whether a crawl may
// start comes from main's view (`available`), never from `CRAWL_AVAILABLE`: while it is `false`, Start and
// Resume are disabled with `LEGAL_GATE_NOTE`. Viewing, exporting and deleting runs never are. The score is
// `CRAWL_SCORE_LABEL`, never the sidebar's health score, and the sheet names the crawl's rule set.

// ---- The start form -----------------------------------------------------------------------------

/** The start form as typed (prefixes one per line, max pages as text). */
export interface CrawlForm {
  readonly startUrl: string;
  readonly scope: CrawlScope;
  readonly include: string;
  readonly exclude: string;
  readonly maxPages: string;
  readonly intervalMs: number;
  readonly sitemaps: boolean;
}

/** The intervals the form offers (ms), within `CRAWL_INTERVAL_MS`. */
export const CRAWL_INTERVAL_CHOICES: readonly number[] = [500, 1_000, 2_000, 4_000].filter((ms) => ms >= CRAWL_INTERVAL_MS.min && ms <= CRAWL_INTERVAL_MS.max);

export const CRAWL_SCOPE_LABELS: Readonly<Record<CrawlScope, string>> = {
  host: 'This host',
  site: 'The whole domain',
  path: 'This folder',
};

/** The site of a page: its origin's root (`https://example.com/`), or `null` for anything but an `http(s)` page. */
export function crawlSiteOf(url: string | undefined | null): string | null {
  const parsed = parseWebUrl(url);
  return parsed === null ? null : `${parsed.origin}/`;
}

/**
 * The form's first values: the start URL is the active tab's site (or `startUrl` when the sheet was asked
 * for one), the scope `host` unless asked (a project covering its subdomains asks for `site`).
 */
export function crawlFormFor(startUrl: string | undefined | null, scope: CrawlScope = 'host'): CrawlForm {
  return { startUrl: crawlSiteOf(startUrl) ?? '', scope, include: '', exclude: '', maxPages: String(CRAWL_LIMITS.defaultMaxPages), intervalMs: CRAWL_INTERVAL_MS.default, sitemaps: true };
}

/** The options button: what a crawl started now would do, in one line. */
export function crawlOptionsText(form: CrawlForm): string {
  return [
    CRAWL_SCOPE_LABELS[form.scope],
    `${form.maxPages.trim() || '?'} pages`,
    `every ${form.intervalMs / 1000} s`,
    ...(form.include.trim() !== '' || form.exclude.trim() !== '' ? ['path rules'] : []),
    ...(form.sitemaps ? [] : ['no sitemaps']),
  ].join(' · ');
}

const PREFIX_FORBIDDEN = /[\s\u0000-\u001f\u007f-\u009f]/;

/** One prefix per line, trimmed, blank lines dropped; `null` when one is not a literal path prefix or there are too many. */
function prefixesOf(text: string): string[] | null {
  const prefixes = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  if (prefixes.length > CRAWL_LIMITS.maxPrefixes) return null;
  return prefixes.every((prefix) => prefix.startsWith('/') && prefix.length <= CRAWL_LIMITS.maxPrefixChars && !PREFIX_FORBIDDEN.test(prefix)) ? prefixes : null;
}

/**
 * The form as main's `crawl.start` input, or what is wrong with it (frost's own words) and whether it is
 * the address or one of the options. Main checks it
 * again with `CrawlSettingsSchema` (a private start's scope, too).
 */
export function crawlStartInput(form: CrawlForm, projectId: string | null): { readonly ok: true; readonly input: CrawlStartInput } | { readonly ok: false; readonly problem: string; readonly about: 'address' | 'options' } {
  const start = parseWebUrl(form.startUrl.trim());
  if (start === null || start.username !== '' || start.password !== '' || form.startUrl.trim().length > CRAWL_LIMITS.maxUrlChars) return { ok: false, problem: 'Type an http or https address to start from.', about: 'address' };
  const include = prefixesOf(form.include);
  const exclude = prefixesOf(form.exclude);
  if (include === null || exclude === null) return { ok: false, problem: `Prefixes are paths starting with /, one per line, at most ${CRAWL_LIMITS.maxPrefixes}.`, about: 'options' };
  const maxPages = /^\d+$/.test(form.maxPages.trim()) ? Number(form.maxPages.trim()) : Number.NaN;
  if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > CRAWL_LIMITS.maxPagesCap) return { ok: false, problem: `Max pages is a number from 1 to ${CRAWL_LIMITS.maxPagesCap}.`, about: 'options' };
  const intervalMs = Math.min(CRAWL_INTERVAL_MS.max, Math.max(CRAWL_INTERVAL_MS.min, Math.round(form.intervalMs)));
  return { ok: true, input: { settings: { startUrl: form.startUrl.trim(), scope: form.scope, include, exclude, maxPages, intervalMs, sitemaps: form.sitemaps }, projectId } };
}

/** The Start button: disabled while main's view is not here yet, while the L6 gate is closed (with its note), or while a crawl runs. */
export function startControl(view: CrawlStatusView | null): { readonly disabled: boolean; readonly note: string | null } {
  if (view === null) return { disabled: true, note: null };
  if (!view.available) return { disabled: true, note: LEGAL_GATE_NOTE };
  if (view.activeRunId !== null) return { disabled: true, note: CRAWL_REFUSAL_TEXT.busy };
  return { disabled: false, note: null };
}

// ---- Runs ---------------------------------------------------------------------------------------

export const CRAWL_RUN_STATE_LABELS: Readonly<Record<CrawlRunState, string>> = {
  queued: 'Queued',
  running: 'Running',
  paused: 'Paused',
  done: 'Done',
  cancelled: 'Cancelled',
  failed: 'Failed',
};

const REASON_TEXT: Readonly<Partial<Record<CrawlRunReason, string>>> = {
  quit: 'frost quit while it ran',
  interrupted: 'frost closed while it ran',
  'slow-down': CRAWL_SLOW_DOWN_MESSAGE,
  'max-pages': 'it reached its page limit',
  'project-deleted': 'its project was deleted',
  error: 'it could not go on',
  'robots-unreachable': CRAWL_ROBOTS_UNREACHABLE_MESSAGE,
};

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** A run's size: the bytes its fetches read (its page count is already in the run's progress line). */
export function runSizeText(counts: CrawlRunView['counts']): string {
  return `${formatBytes(counts.bytes)} fetched`;
}

/** One run as the sheet lists it: what it says and which controls it offers. */
export interface CrawlRunRow {
  readonly state: string;
  readonly progress: string;
  readonly size: string;
  readonly canPause: boolean;
  readonly canCancel: boolean;
  readonly canDelete: boolean;
  readonly canExport: boolean;
  /** Resume: offered for a paused run whose settings still parse; disabled with the gate's note while main says `available: false`, or while another crawl runs. */
  readonly resume: { readonly shown: boolean; readonly disabled: boolean; readonly note: string | null };
}

export function runRowOf(run: CrawlRunView, view: CrawlStatusView): CrawlRunRow {
  const running = view.activeRunId === run.id || run.state === 'running';
  const reason = run.reason === null || run.reason === 'user' ? undefined : REASON_TEXT[run.reason];
  const { pages, queued, refused, failed } = run.counts;
  const resumable = run.state === 'paused' && run.settings !== null && !running;
  const resume = !resumable
    ? { shown: false, disabled: true, note: null }
    : !view.available
      ? { shown: true, disabled: true, note: LEGAL_GATE_NOTE }
      : view.activeRunId !== null
        ? { shown: true, disabled: true, note: CRAWL_REFUSAL_TEXT.busy }
        : { shown: true, disabled: false, note: null };
  return {
    state: reason === undefined ? CRAWL_RUN_STATE_LABELS[run.state] : `${CRAWL_RUN_STATE_LABELS[run.state]}: ${reason}`,
    progress: `${plural(pages, 'page')} recorded · ${queued} queued · ${refused} refused · ${failed} failed`,
    size: runSizeText(run.counts),
    canPause: running,
    canCancel: running || run.state === 'paused' || run.state === 'queued',
    canDelete: true,
    canExport: true,
    resume,
  };
}

const WHEN = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** A run in the list of runs: its address, state and when it was made. */
export function runPickText(run: Pick<CrawlRunView, 'startUrl' | 'state' | 'createdAt'>): string {
  return `${run.startUrl} · ${CRAWL_RUN_STATE_LABELS[run.state]} · ${WHEN.format(run.createdAt)}`;
}

/** What main's answer to a run action says (`null`: nothing to say). `unavailable` is the gate's note as main sent it. */
export function answerText(answer: CrawlServiceAnswer | null): string | null {
  if (answer === null) return CRAWL_REFUSAL_TEXT['store-failed'];
  if (answer.status !== 'refused') return null;
  if (answer.reason === 'unavailable') return answer.note ?? LEGAL_GATE_NOTE;
  return CRAWL_REFUSAL_TEXT[answer.reason];
}

// ---- The sheet's status line ----------------------------------------------------------------------

/**
 * A line the sheet says (its `crawl-status`) and, when it is about one run, the states it holds through:
 * once main's view shows that run in any other state the line is stale and clears (so "Crawl started."
 * never sits above a run that is Done). `run: null`: it holds until the next line replaces it. `only`: it
 * is what one of the run's own controls answered, so it shows only while the sheet shows that run.
 */
export interface CrawlSaid {
  readonly text: string;
  readonly run: { readonly id: string; readonly holds: readonly CrawlRunState[]; readonly only?: true } | null;
}

export const CRAWL_STARTED_TEXT = 'Crawl started.';

/** What the sheet says for Start's answer: "Crawl started." holds while the run is queued or running. */
export function startSaid(answer: CrawlServiceAnswer | null): CrawlSaid | null {
  if (answer?.status === 'started') return { text: CRAWL_STARTED_TEXT, run: { id: answer.runId, holds: ['queued', 'running'] } };
  return saidOf(answerText(answer), null);
}

/** What the sheet says for a run action's answer (pause, resume, cancel, delete): it holds while the run stays in `run.state`. */
export function runActionSaid(answer: CrawlServiceAnswer | null, run: Pick<CrawlRunView, 'id' | 'state'>): CrawlSaid | null {
  return saidOf(answerText(answer), { id: run.id, holds: [run.state], only: true });
}

/** A line not about a run (`run: null`), or about one; `null` text says nothing. */
export function saidOf(text: string | null, run: CrawlSaid['run']): CrawlSaid | null {
  return text === null ? null : { text, run };
}

/** Whether `said` still holds in main's view: one about a run clears once the view shows that run outside `holds`. */
export function crawlSaidHolds(said: CrawlSaid, view: CrawlStatusView | null): boolean {
  if (said.run === null || view === null) return true;
  const { id, holds } = said.run;
  const run = view.runs.find((entry) => entry.id === id);
  // Not in the view (yet, or any more): nothing has moved on that the line could contradict.
  return run === undefined || holds.includes(run.state);
}

const saidBeside = (said: CrawlSaid, shown: string | null): boolean => said.run?.only !== true || said.run.id === shown;

/** The line the sheet says while it shows run `shown`: the newest that is not another run's. */
export function crawlSaidShown(lines: readonly CrawlSaid[], shown: string | null): CrawlSaid | null {
  return lines.findLast((line) => saidBeside(line, shown)) ?? null;
}

/**
 * The sheet's lines once `next` is said (`null`: nothing) by run `by`'s controls, or by the start form
 * (`null`), while run `shown` shows. It takes the place of the line shown; said late, about a run no longer
 * shown, only of that run's own.
 */
export function crawlSaidNext(lines: readonly CrawlSaid[], next: CrawlSaid | null, by: string | null, shown: string | null): readonly CrawlSaid[] {
  const kept = lines.filter((line) => (by === null || by === shown ? !saidBeside(line, shown) : line.run?.only !== true || line.run.id !== by));
  return next === null ? kept : [...kept, next];
}

/** What the CSV export's answer says. */
export function csvAnswerText(answer: CrawlCsvAnswer | null): string | null {
  if (answer === null) return CRAWL_REFUSAL_TEXT['write-failed'];
  if (answer.status === 'saved') return `Saved ${plural(answer.rows, 'page')} as CSV.`;
  if (answer.status === 'cancelled') return null;
  return CRAWL_REFUSAL_TEXT[answer.reason];
}

// ---- The rule-set note --------------------------------------------------------------------------

const RULE_TITLES: ReadonlyMap<string, string> = new Map(SEO_RULE_SPECS.map((rule) => [rule.id, rule.title] as const));
const RULE_CATEGORIES: ReadonlyMap<string, SeoCategory> = new Map(SEO_RULE_SPECS.map((rule) => [rule.id, rule.category] as const));

/**
 * The sheet's note on the crawl's rule set (Decision 6): the categories `CRAWL_RULE_IDS` come from, in
 * catalogue order, and what is left out and why (whole categories, then single rules by title).
 */
export function crawlRuleSetNote(): { readonly categories: string[]; readonly excluded: { readonly label: string; readonly reason: string }[] } {
  const used = new Set(CRAWL_RULE_IDS.map((id) => RULE_CATEGORIES.get(id)).filter((category): category is SeoCategory => category !== undefined));
  const categories = (Object.keys(SEO_CATEGORY_LABELS) as SeoCategory[]).filter((category) => used.has(category)).map((category) => SEO_CATEGORY_LABELS[category]);
  const excluded = [
    ...Object.entries(CRAWL_EXCLUDED_CATEGORIES).map(([category, reason]) => ({ label: SEO_CATEGORY_LABELS[category as SeoCategory], reason })),
    ...Object.entries(CRAWL_EXCLUDED_RULES).map(([id, reason]) => ({ label: RULE_TITLES.get(id) ?? id, reason })),
  ];
  return { categories, excluded };
}

// ---- Pages --------------------------------------------------------------------------------------

/** The Pages table's columns; the score column is `CRAWL_SCORE_LABEL`, drawn as its `short` word. */
export const CRAWL_PAGE_COLUMNS: readonly { readonly id: string; readonly label: string; readonly short?: string }[] = [
  { id: 'page', label: 'Page' },
  { id: 'status', label: 'Status' },
  { id: 'indexable', label: 'Indexable' },
  { id: 'score', label: CRAWL_SCORE_LABEL, short: 'Score' },
  { id: 'findings', label: 'Findings' },
  { id: 'words', label: 'Words' },
  { id: 'inlinks', label: 'In-links' },
  { id: 'depth', label: 'Depth' },
];

/** A status's class, as the filter names it; `null` for one outside them. */
export function statusClassOf(status: number | null): CrawlStatusClass | null {
  if (status === null) return 'none';
  const digit = Math.floor(status / 100);
  return digit >= 2 && digit <= 5 ? (`${digit}xx` as CrawlStatusClass) : null;
}

/** The run's pages, and how many are in each status class. */
export function statusCounts(statuses: CrawlPagesSummary['statuses']): { readonly total: number; readonly classes: ReadonlyMap<CrawlStatusClass, number> } {
  const classes = new Map<CrawlStatusClass, number>();
  let total = 0;
  for (const { status, pages } of statuses) {
    total += pages;
    const of = statusClassOf(status);
    if (of !== null) classes.set(of, (classes.get(of) ?? 0) + pages);
  }
  return { total, classes };
}

/** The run's result in one line, over all its pages. */
export function crawlHeadline(statuses: CrawlPagesSummary['statuses']): string {
  const { total, classes } = statusCounts(statuses);
  if (total === 0) return 'No pages recorded yet';
  const of = (pages: number) => `${pages} of ${plural(total, 'page')}`;
  const errors = statuses.filter(({ status }) => status !== null && status >= 400);
  const failed = errors.reduce((sum, { pages }) => sum + pages, 0);
  if (errors.length === 1) return `${of(failed)} answered ${errors[0]!.status}`;
  if (failed > 0) return `${of(failed)} answered with an error`;
  const silent = classes.get('none') ?? 0;
  if (silent > 0) return `${of(silent)} ${silent === 1 ? 'has' : 'have'} no answer`;
  return total === 1 ? 'The one page answered without an error' : `All ${total} pages answered without an error`;
}

/** A page's name in the table: its path when it is on the run's start origin, else its whole address. */
export function pageLabel(url: string, startUrl: string): string {
  const page = parseWebUrl(url);
  return page !== null && page.origin === parseWebUrl(startUrl)?.origin ? `${page.pathname}${page.search}` : url;
}

/**
 * Each outcome, true in every case that records it (`main/crawl/fetch.ts`, `crawler.ts`). A pair: refused
 * before its request (no status), or as a redirect (the redirect's own status). `blocked-by-robots` is also
 * a robots.txt that could not be parsed in time; `private-redirect` also a private start sent off its origin.
 */
const OUTCOME_TEXT: Readonly<Record<Exclude<CrawlPageOutcome, 'crawled'>, string | readonly [initial: string, redirect: string]>> = {
  'not-html': 'Not served as HTML, not checked',
  'parse-failed': 'Its HTML could not be checked',
  redirected: 'Redirects to another host, not checked',
  'blocked-by-robots': ['robots.txt blocks it or could not be checked, not requested', 'Redirects to a page robots.txt blocks or could not be checked for, not followed'],
  'out-of-scope': ['Outside the crawl’s scope, not requested', 'Redirects out of the crawl’s scope, not followed'],
  'private-redirect': 'Redirects to or from a private address, not followed',
  'robots-unreachable': ['Its robots.txt could not be read, not requested', 'Redirects to a page whose robots.txt could not be read, not followed'],
  'private-address': 'A private address, not requested',
  'too-many-redirects': 'Too many redirects',
  'bad-redirect': 'Redirects to an address that cannot be used',
  'no-location': 'Redirects without saying where',
  unreachable: 'Could not be fetched, not checked',
  timeout: 'Timed out, not checked',
};

/** Why a page has nothing to show for itself (`null`: it was checked). */
export function pageOutcomeText(row: Pick<CrawlPageListRow, 'outcome' | 'status' | 'score'>): string | null {
  if (row.outcome !== 'crawled') {
    const text = OUTCOME_TEXT[row.outcome];
    return typeof text === 'string' ? text : text[row.status === null ? 0 : 1];
  }
  if (row.score !== null || row.status === null || row.status < 400) return null;
  return row.status < 500 ? 'Client error, not checked' : 'Server error, not checked';
}

const SEVERITY_ORDER: readonly SeoSeverity[] = ['error', 'warning', 'info'];
const SEVERITY_WORDS: Readonly<Record<SeoSeverity, string>> = { error: 'Error', warning: 'Warning', info: 'Notice' };

/** A page's findings by name, worst first, each with its severity in words. */
export function pageFindings(row: Pick<CrawlPageListRow, 'findings'>): { readonly id: string; readonly severity: SeoSeverity; readonly word: string; readonly title: string }[] {
  return row.findings
    .map(({ id, severity }) => ({ id, severity, word: SEVERITY_WORDS[severity], title: findingTitle(id) }))
    .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));
}

/** What the Pages view asks main for. */
export interface CrawlPagesQuery {
  readonly filter: CrawlPageFilter;
  readonly sort: CrawlPageSort;
  readonly direction: CrawlSortDirection;
  readonly offset: number;
  readonly limit: number;
}

export const DEFAULT_PAGES_QUERY: CrawlPagesQuery = Object.freeze({ filter: {}, sort: 'order', direction: 'asc', offset: 0, limit: CRAWL_PAGES_LIMITS.defaultPageSize });

/** A filter change (a value `undefined` drops that filter), a sort change or a page move; a filter or sort change goes back to the first page. */
export function pagesQueryWith(
  query: CrawlPagesQuery,
  change: { readonly filter?: { readonly [K in keyof CrawlPageFilter]?: CrawlPageFilter[K] | undefined }; readonly sort?: CrawlPageSort; readonly direction?: CrawlSortDirection; readonly offset?: number },
): CrawlPagesQuery {
  if (change.filter === undefined && change.sort === undefined && change.direction === undefined) return { ...query, offset: Math.max(0, change.offset ?? query.offset) };
  const merged: Record<string, unknown> = { ...query.filter, ...change.filter };
  for (const key of Object.keys(merged)) if (merged[key] === undefined) delete merged[key];
  return { ...query, filter: merged as CrawlPageFilter, sort: change.sort ?? query.sort, direction: change.direction ?? query.direction, offset: 0 };
}

/** The table's place in the filtered pages, and the offsets of the pages before and after (`null`: none). */
export function pagingOf(query: CrawlPagesQuery, total: number): { readonly text: string; readonly prev: number | null; readonly next: number | null } {
  if (total <= 0) return { text: 'No pages', prev: null, next: null };
  const first = Math.min(query.offset, total - 1);
  const last = Math.min(first + query.limit, total);
  return { text: `${first + 1}–${last} of ${total}`, prev: first > 0 ? Math.max(0, first - query.limit) : null, next: last < total ? last : null };
}

/** The marks a page row shows (`CRAWL_PAGE_FLAGS`). */
export function pageFlagsText(row: CrawlPageListRow): string[] {
  return crawlPageFlags(row).map((flag) => CRAWL_PAGE_FLAGS[flag]);
}

const VERDICT_TEXT: Readonly<Record<CrawlRobotsVerdict, string>> = { allowed: 'allowed', blocked: 'blocked', unknown: 'unknown' };

/**
 * The robots.txt line under the table: what every page of the run shares, or how many both agents may
 * fetch (`split`: each other page then says its own verdicts, `robotsText`).
 */
export function robotsSummary(robots: CrawlPagesSummary['robots']): { readonly text: string | null; readonly split: boolean } {
  const total = robots.reduce((sum, { pages }) => sum + pages, 0);
  if (total === 0) return { text: null, split: false };
  const every = total === 1 ? 'the one page' : `all ${total} pages`;
  const allowed = robots.find(({ crawl, googlebot }) => crawl === 'allowed' && googlebot === 'allowed')?.pages ?? 0;
  if (robots.length > 1) return { text: `robots.txt allows frost-crawl and Googlebot on ${allowed} of ${total} pages. Each other page says its own verdicts.`, split: true };
  if (allowed === total) return { text: `robots.txt allows frost-crawl and Googlebot on ${every}.`, split: false };
  const [{ crawl, googlebot }] = robots as [CrawlPagesSummary['robots'][number]];
  return { text: `robots.txt on ${every}: ${robotsText({ robotsCrawl: crawl, robotsGooglebot: googlebot })}.`, split: false };
}

/**
 * One page's robots.txt verdicts (Decision 6): the crawl's own verdict (`frost-crawl`) and Googlebot's, both from the
 * same robots.txt (nothing was fetched as Googlebot).
 */
export function robotsText(row: Pick<CrawlPageListRow, 'robotsCrawl' | 'robotsGooglebot'>): string {
  return `frost-crawl: ${VERDICT_TEXT[row.robotsCrawl]} · Googlebot: ${VERDICT_TEXT[row.robotsGooglebot]}`;
}

/** A finding's title for the Findings cell. */
export const findingTitle = (id: string): string => RULE_TITLES.get(id) ?? id;

/** The page "Open in tab" opens: the crawled URL, when it is an `http(s)` page (`null`: none). */
export function openTargetOf(row: Pick<CrawlPageListRow, 'url'>): string | null {
  return parseWebUrl(row.url) === null ? null : row.url;
}

/**
 * "Open in tab": the sheet closes, then the URL goes the address bar's path (`browser.navigate`, with its
 * browse guards) into the active tab. Anything but an `http(s)` URL opens nothing (`false`).
 */
export async function openInTab(url: string, deps: { readonly close: () => void; readonly navigate: (url: string) => Promise<boolean> }): Promise<boolean> {
  if (parseWebUrl(url) === null) return false;
  deps.close();
  return deps.navigate(url);
}

// ---- Site structure -----------------------------------------------------------------------------

/** The click-depth histogram's bars, each as a share of the tallest (0–100). */
export function depthBars(depths: readonly { readonly depth: number; readonly pages: number }[]): { depth: number; pages: number; percent: number }[] {
  const tallest = Math.max(0, ...depths.map((bar) => bar.pages));
  return depths.map(({ depth, pages }) => ({ depth, pages, percent: tallest === 0 ? 0 : Math.round((pages / tallest) * 100) }));
}

/** A tree node's label: an origin as is, a folder with its `/`, a folder's own page as `/ (this folder)`. */
export function treeNodeLabel(node: CrawlTreeNode): string {
  if (node.label === '') return '/ (this folder)';
  if (node.prefix !== null && node.label.includes('://')) return node.label;
  return node.prefix !== null ? `${node.label}/` : node.label;
}

// ---- Refreshing the run's views -----------------------------------------------------------------

/** What the Pages and Site structure views were last read for. */
export interface CrawlRefreshMark {
  readonly runId: string;
  readonly state: CrawlRunState;
  readonly pages: number;
  readonly at: number;
}

/**
 * When the run's views read again (`CRAWL_REFRESH_MS`): at once for another run or another state; for
 * new pages, not sooner than `intervalMs` after the last read (answered as the wait left, in ms); never
 * when nothing changed (`null`).
 */
export function refreshDelay(last: CrawlRefreshMark | null, next: Omit<CrawlRefreshMark, 'at'>, now: number, intervalMs: number = CRAWL_REFRESH_MS): number | null {
  if (last === null || last.runId !== next.runId || last.state !== next.state) return 0;
  if (last.pages === next.pages) return null;
  return Math.max(0, last.at + intervalMs - now);
}

// ---- Progress: `crawl.watch` --------------------------------------------------------------------

/**
 * The sheet's long-poll: asks main for the view newer than the last version seen, hands each answer to
 * `onView`, and rests `retryMs` before asking again after a failed poll or an answer with an unchanged
 * version (a timeout, or main answering an evicted poll), so it never spins; until `isLive()` is false
 * (the sheet closed: the poll in flight is abandoned, its answer dropped).
 */
export async function runCrawlWatch(deps: {
  readonly watch: (sinceVersion: number) => Promise<CrawlWatchView>;
  readonly onView: (view: CrawlWatchView) => void;
  readonly isLive: () => boolean;
  readonly sleep: (ms: number) => Promise<void>;
  readonly retryMs: number;
}): Promise<void> {
  let since = 0;
  while (deps.isLive()) {
    try {
      const next = await deps.watch(since);
      if (!deps.isLive()) return;
      if (next.version === since) {
        await deps.sleep(deps.retryMs);
        continue;
      }
      deps.onView(next);
      since = next.version;
    } catch {
      await deps.sleep(deps.retryMs);
    }
  }
}
