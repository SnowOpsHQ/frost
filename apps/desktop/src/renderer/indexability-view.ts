import { formatBytes, sitemapPlan, urlMayBeCut, type AuditCoverage, type CanonicalReport, type HreflangEntry, type HttpReport, type IndexabilityReport, type Reading, type RobotsAgentVerdict, type RobotsReport, type SeoAudit } from '@app/seo-core';
import type { SitemapRunState } from '@app/specs/seo-checks.spec';
import { NOINDEX_VERDICT_NAMES, ROBOTS_ALLOW_ALL_OUTCOMES, ROBOTS_OUTCOME_LABELS, type IndexabilityVerdict, type RobotsFetchOutcome } from '@app/specs/seo-indexability.spec';
import { sitemapAnswer } from './checks-view';
import { formatCount } from './seo-view';
import { sectionAnswer, type SectionAnswer } from './sheet-view';

// Pure helpers behind the Indexability panel (acceptance `seo-indexability.feature.md`, Panel):
// frost's own labels for statuses, sources, robots.txt verdicts and hreflang flags. Every value
// they take from the audit is rendered as text by the panel.

export type Tone = 'ok' | 'warn' | 'error' | 'muted';

/** Reason phrases for the statuses a page commonly answers with (anything else shows the code alone). */
const REASONS: Readonly<Record<number, string>> = {
  200: 'OK',
  201: 'Created',
  203: 'Non-Authoritative Information',
  204: 'No Content',
  206: 'Partial Content',
  300: 'Multiple Choices',
  301: 'Moved Permanently',
  302: 'Found',
  303: 'See Other',
  304: 'Not Modified',
  307: 'Temporary Redirect',
  308: 'Permanent Redirect',
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  410: 'Gone',
  429: 'Too Many Requests',
  451: 'Unavailable For Legal Reasons',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
};

/** `404 Not Found`, `599`, or `Unknown`. */
export function statusText(status: number | null): string {
  if (status === null) return 'Unknown';
  const reason = REASONS[status];
  return reason ? `${status} ${reason}` : String(status);
}

/** How a final status reads: 2xx ok, 3xx warn, 4xx/5xx error, unknown muted. */
export function statusTone(status: number | null): Tone {
  if (status === null) return 'muted';
  if (status >= 200 && status < 300) return 'ok';
  if (status >= 300 && status < 400) return 'warn';
  return 'error';
}

/** What the panel says about where the response metadata came from (`RESPONSE_SOURCES`); `null` for a plain network response. */
export function sourceNote(http: HttpReport): string | null {
  switch (http.source) {
    case 'cache':
      return 'Served from the browser cache: the status and headers are the cached response’s.';
    case 'navigation':
      return 'Headers unavailable: this page came from the back/forward cache or memory, so frost saw no response. The status is the one the browser kept. Reload to see the headers.';
    case 'in-page':
      return 'The address changed inside the page (no new document was loaded), so this URL has no response of its own. Reload to fetch it.';
    default:
      return null;
  }
}

/** A size in bytes (`512 B`, `12.8 kB`, `512.0 kB`): the one formatter every panel uses (decimal units). */
export { formatBytes };

const ALLOW_ALL: ReadonlySet<RobotsFetchOutcome> = new Set(ROBOTS_ALLOW_ALL_OUTCOMES);

/** A crawler's robots.txt verdict as a word and a tone (`Checking…` while robots.txt is fetched). */
export function robotsVerdictLabel(verdict: Pick<RobotsAgentVerdict, 'allowed'>, outcome?: RobotsFetchOutcome): { label: string; tone: Tone } {
  if (outcome === 'pending') return { label: 'Checking…', tone: 'muted' };
  if (verdict.allowed === true) return { label: 'Allowed', tone: 'ok' };
  if (verdict.allowed === false) return { label: 'Blocked', tone: 'error' };
  return { label: 'Unknown', tone: 'warn' };
}

/** Which rule decided (`Line 4 · Disallow: /x`), or why none did. */
export function robotsRuleText(verdict: RobotsAgentVerdict, robots: Pick<RobotsReport, 'outcome' | 'truncated'>): string {
  if (verdict.rule) return `Line ${formatCount(verdict.rule.line)} · ${verdict.rule.allow ? 'Allow' : 'Disallow'}: ${verdict.rule.raw}`;
  if (robots.outcome === 'pending') return 'Waiting for robots.txt';
  if (ALLOW_ALL.has(robots.outcome)) return 'No robots.txt: everything may be crawled';
  if (robots.outcome !== 'ok') return 'robots.txt could not be read: crawlers assume everything is blocked';
  if (verdict.groupAgents.length === 0) return robots.truncated ? 'No group applies in the part read' : 'No group applies: everything may be crawled';
  return `No rule matches this URL${robots.truncated ? ' in the part read' : ''}`;
}

/** Which group a crawler follows (`User-agent: *`), or that it follows none. */
export function robotsGroupText(verdict: RobotsAgentVerdict, robots: Pick<RobotsReport, 'outcome' | 'truncated'>): string {
  if (verdict.groupAgents.length === 0) return robots.outcome !== 'ok' && !ALLOW_ALL.has(robots.outcome) ? 'Groups not read' : robots.truncated ? 'No group in the part read' : 'No group';
  const agents = verdict.groupAgents.length > 3 ? [...verdict.groupAgents.slice(0, 3), `+${verdict.groupAgents.length - 3}`] : verdict.groupAgents;
  return `User-agent: ${agents.join(', ')}${verdict.fallback ? ' (fallback)' : ''}`;
}

/** The robots.txt fetch in one line: `Fetched · 200 · 1.2 kB · 1 redirect`. */
export function robotsFetchText(robots: RobotsReport): string {
  const parts: string[] = [ROBOTS_OUTCOME_LABELS[robots.outcome]];
  if (robots.status !== null) parts.push(String(robots.status));
  if (robots.outcome === 'ok') parts.push(formatBytes(robots.bytes) + (robots.truncated ? ' (cut at the limit)' : ''));
  if (robots.redirects > 0) parts.push(`${formatCount(robots.redirects)} ${robots.redirects === 1 ? 'redirect' : 'redirects'}`);
  return parts.join(' · ');
}

/** The flags an hreflang row shows, in order. */
export function hreflangFlags(entry: HreflangEntry): { flag: string; label: string; tone: Tone }[] {
  const flags: { flag: string; label: string; tone: Tone }[] = [];
  if (!entry.valid) flags.push({ flag: 'invalid', label: 'Invalid code', tone: 'error' });
  if (entry.duplicate) flags.push({ flag: 'duplicate', label: 'Duplicate', tone: 'warn' });
  if (entry.relative) flags.push({ flag: 'relative', label: 'Relative URL', tone: 'warn' });
  if (entry.self) flags.push({ flag: 'self', label: 'This page', tone: 'ok' });
  if (entry.source === 'header') flags.push({ flag: 'header', label: 'HTTP header', tone: 'muted' });
  return flags;
}

/** What the closed "Language alternatives" row says: how many, what a rule found among them, and what was not read. */
export function languagesAnswer(audit: Pick<SeoAudit, 'findings' | 'indexability'>, reading: Reading): SectionAnswer {
  const { total } = audit.indexability.hreflang;
  const whole = reading.read === 'full';
  const count = total > 0 ? `${formatCount(total)}${whole ? '' : ', read in part'}` : whole ? 'None' : 'None in the page, Link header not read whole';
  const answer = sectionAnswer(audit, ['hreflang'], count);
  return answer.status === null ? answer : { ...answer, text: `${count} · ${answer.text}` };
}

/** One step on the path to the index. */
export interface PathStep {
  readonly id: 'robots' | 'http' | 'indexing' | 'canonical' | 'sitemap' | 'google';
  readonly title: string;
  /** What frost read, in short, beside the title. */
  readonly value: string;
  readonly note: string;
  /** `muted`: not known, or not checked. */
  readonly tone: Tone;
}

/** What of the page the steps say something about (`auditCoverage`): without it a step claims nothing. */
export type PathReadings = Pick<AuditCoverage['inputs'], 'robotsMeta' | 'xRobots' | 'canonical' | 'linkHeader' | 'robotsTxt'>;

const NOINDEX = ['noindex', 'none'];
const VERDICT_NAMES: ReadonlySet<string> = new Set(NOINDEX_VERDICT_NAMES);
/** A robots meta's directives: of one that was cut, without the last, which may be the start of another word. */
const wholeDirectives = ({ content, truncated }: IndexabilityReport['robotsMeta'][number]): string[] => content.toLowerCase().split(/[\s,]+/).slice(0, truncated ? -1 : undefined);
const list = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)!}`);

function crawlStep(robots: RobotsReport | null, read: PathReadings): Omit<PathStep, 'id'> {
  if (!robots) return { title: 'Crawling not checked', value: 'robots.txt', note: 'Not checked for this page.', tone: 'muted' };
  const googlebot = robots.agents.find((agent) => agent.agent === 'Googlebot');
  if (robots.outcome === 'pending' || !googlebot) return { title: 'Checking robots.txt', value: 'robots.txt', note: 'Waiting for robots.txt to answer', tone: 'muted' };
  if (googlebot.allowed === null) return { title: 'Crawling not known', value: 'robots.txt', note: `${robotsFetchText(robots)}. Crawlers assume everything is blocked`, tone: 'warn' };
  const named = (allowed: boolean) => list(robots.agents.filter((agent) => (agent.allowed === true) === allowed).map((agent) => (agent.agent === '*' ? 'other crawlers' : agent.agent)));
  if (googlebot.allowed === false) return { title: 'Crawling blocked', value: 'robots.txt', note: `robots.txt stops ${named(false)}`, tone: 'error' };
  const all = robots.agents.every((agent) => agent.allowed === true);
  if (!all) return { title: 'Crawling allowed for Googlebot', value: 'robots.txt', note: `robots.txt stops ${named(false)}`, tone: 'warn' };
  if (read.robotsTxt.read !== 'full') return { title: 'Crawling allowed in the part read', value: 'robots.txt', note: 'The file is longer than crawlers and frost read', tone: 'muted' };
  return { title: 'Crawling allowed', value: 'robots.txt', note: robots.outcome === 'ok' ? `${named(true)} may fetch it` : robotsFetchText(robots), tone: 'ok' };
}

/** The redirects before the page's response, or that they were not seen (`RESPONSE_SOURCES`). */
export function redirectsText(http: HttpReport): string {
  if (http.source === 'navigation' || http.source === 'in-page') return 'Redirects not seen';
  if (http.redirectTotal === 0) return http.source === 'cache' ? 'No redirects, from the browser cache' : 'No redirects';
  return `After ${formatCount(http.redirectTotal)} ${http.redirectTotal === 1 ? 'redirect' : 'redirects'}`;
}

function fetchStep(http: HttpReport | null): Omit<PathStep, 'id'> {
  if (!http || http.status === null) return { title: 'Response not known', value: 'HTTP', note: http?.source === 'in-page' ? 'The address changed inside the page. Reload to fetch it' : 'Reload the page to see its response', tone: 'muted' };
  const tone = statusTone(http.status);
  return { title: tone === 'ok' ? 'Page responds' : tone === 'warn' ? 'Page redirects' : 'Page answers with an error', value: `HTTP ${http.status}`, note: redirectsText(http), tone };
}

function indexingStep(report: IndexabilityReport, { robotsMeta, xRobots }: PathReadings): Omit<PathStep, 'id'> {
  const tags = [
    ...report.robotsMeta.map((meta) => ({ from: 'robots meta tag', name: meta.name.toLowerCase() === 'robots' ? null : meta.name.toLowerCase(), directives: wholeDirectives(meta) })),
    ...report.xRobotsTag.map((tag) => ({ from: 'X-Robots-Tag header', name: tag.agent, directives: tag.directives })),
  ];
  const noindex = tags.filter((tag) => tag.directives.some((directive) => NOINDEX.includes(directive)));
  // Only the generic noindex and Googlebot's count (`NOINDEX_VERDICT_NAMES`), as in the audit's verdict.
  const blocking = noindex.filter((tag) => tag.name === null || VERDICT_NAMES.has(tag.name));
  if (blocking.length > 0) return { title: 'Indexing blocked', value: 'noindex', note: `Asked for by the ${list([...new Set(blocking.map((tag) => tag.from))])}`, tone: 'error' };
  const metaUnread = robotsMeta.read === 'none' ? 'the robots meta tag was not read' : robotsMeta.read === 'part' ? 'not every robots meta tag was read' : null;
  const headerUnread = xRobots.read === 'none' ? 'the X-Robots-Tag header was not seen' : xRobots.read === 'part' ? 'the X-Robots-Tag header was read in part' : null;
  const unread = [metaUnread, headerUnread].filter((part) => part !== null);
  const known = unread.length === 0;
  if (noindex.length > 0) {
    const others = `noindex for ${list([...new Set(noindex.map((tag) => tag.name!))])}`;
    return { title: known ? 'Indexing allowed for Google' : 'Indexing not fully known', value: 'noindex for others', note: known ? others : `${others}, but ${unread.join(' and ')}`, tone: 'warn' };
  }
  const meta = metaUnread ?? (report.robotsMeta.length === 0 ? 'no robots meta tag' : 'the robots meta tag allows it');
  const header = headerUnread ?? (report.xRobotsTag.length === 0 ? 'no X-Robots-Tag header' : 'the X-Robots-Tag header allows it');
  const note = `${meta.charAt(0).toUpperCase()}${meta.slice(1)}${unread.length === 1 ? ', but' : ' and'} ${header}`;
  if (!known) return { title: 'Indexing not fully known', value: 'No noindex read', note, tone: 'muted' };
  return { title: 'Indexing allowed', value: tags.length === 0 ? 'No directives' : 'No noindex', note, tone: 'ok' };
}

/** What the page's canonical comes to, as far as it was read: the step and the card's pill say the same. */
export type CanonicalState = 'none' | 'tag-unread' | 'header-unread' | 'conflict' | 'elsewhere' | 'cut' | 'invalid' | 'self';
export function canonicalState(canonical: CanonicalReport, read: Pick<PathReadings, 'canonical' | 'linkHeader'>): CanonicalState {
  if (read.canonical.read !== 'full') return 'tag-unread';
  if (canonical.effective === null) return read.linkHeader.read === 'full' ? 'none' : 'header-unread';
  if (canonical.conflict) return 'conflict';
  if (canonical.elsewhere) return 'elsewhere';
  if (canonical.self) return 'self';
  return urlMayBeCut(canonical.effective) ? 'cut' : 'invalid';
}

function canonicalStep(canonical: CanonicalReport, read: PathReadings): Omit<PathStep, 'id'> {
  const state = canonicalState(canonical, read);
  if (state === 'none') return { title: 'No canonical', value: 'None', note: 'Search engines choose the address to show', tone: 'muted' };
  if (state === 'tag-unread') return { title: 'Canonical not read', value: 'Not read', note: 'The page has a canonical link frost did not read', tone: 'muted' };
  if (state === 'header-unread') return { title: 'Canonical not known', value: 'Not known', note: 'No canonical link in the page, and its Link header was not read whole', tone: 'muted' };
  if (state === 'conflict') return { title: 'Canonicals disagree', value: 'Conflict', note: 'The <link> tag and the Link header name different URLs', tone: 'warn' };
  const from = canonical.html !== null ? 'canonical link' : 'Link header';
  if (state === 'elsewhere') return { title: 'Canonical is another page', value: 'Elsewhere', note: `The ${from} points to another URL`, tone: 'warn' };
  if (state === 'cut') return { title: 'Canonical not known', value: 'Too long', note: `The ${from}’s address is longer than frost reads`, tone: 'muted' };
  if (state === 'invalid') return { title: 'Canonical is not an address', value: 'Not valid', note: `Search engines cannot read the ${from}’s address`, tone: 'warn' };
  if (read.linkHeader.read !== 'full') return { title: 'Canonical is this page', value: 'Self', note: `The ${from} points to this URL. The Link header was not read whole`, tone: 'muted' };
  return { title: 'Canonical is this page', value: 'Self', note: `The ${from} points to this URL`, tone: 'ok' };
}

/** The sitemaps robots.txt names and which of them the check reads, by the plan it runs (`sitemapPlan`). */
function namedSitemaps(robots: RobotsReport): string {
  const { sitemaps, sitemapTotal: total } = robots;
  const { sources, over, unusable } = sitemapPlan(sitemaps.map((sitemap) => sitemap.raw), robots.finalUrl ?? robots.url);
  const listed = sitemaps.length === total;
  const names = `robots.txt names ${total === 1 ? 'a sitemap' : `${formatCount(total)} sitemaps`}${robots.truncated ? ' in the part read' : ''}`;
  if (sources.length === 0) return `${names}, ${total === 1 ? 'but not' : listed ? 'none' : `none of the first ${formatCount(sitemaps.length)}`} at an address frost can read, so the check tries /sitemap.xml and follows sitemap indexes.`;
  const twice = sitemaps.length - unusable - over - sources.length;
  const count = formatCount(sources.length);
  const reads = twice > 0 ? `${count} of them, each address once,` : unusable > 0 ? (listed && over === 0 ? 'the rest' : `${count} of them`) : over > 0 || !listed ? `the first ${count}` : total === 1 ? 'it' : 'them';
  return `${names}${unusable > 0 && listed ? `, ${formatCount(unusable)} of them not at an address frost can read` : ''}. The check reads ${reads} and follows sitemap indexes.`;
}

function sitemapStep(robots: RobotsReport | null, run: SitemapRunState, read: PathReadings): Omit<PathStep, 'id'> {
  const note = !robots || robots.outcome === 'pending' ? 'No sitemap declaration read yet. The check tries /sitemap.xml and follows sitemap indexes.'
    : read.robotsTxt.read === 'none' ? 'robots.txt could not be read, so frost does not know which sitemaps it names. The check tries /sitemap.xml and follows sitemap indexes.'
    : robots.sitemapTotal > 0 ? namedSitemaps(robots)
    : `${robots.outcome !== 'ok' ? 'No sitemap is declared' : robots.truncated ? 'robots.txt has no Sitemap line in the part read' : 'robots.txt has no Sitemap line'}, so the check tries /sitemap.xml and follows sitemap indexes.`;
  return { ...sitemapAnswer(run), note };
}

/**
 * The steps a search engine takes, in order: crawl, fetch, index, canonical, sitemap, Google's index.
 * `google`: the verdict of a URL Inspection the user asked for; without one, frost cannot know. `asking`:
 * Google is asked again, so that verdict is its earlier one.
 */
export function indexPath(report: IndexabilityReport, read: PathReadings, sitemaps: SitemapRunState, google: string | null = null, asking = false): PathStep[] {
  return [
    { id: 'robots', ...crawlStep(report.robots, read) },
    { id: 'http', ...fetchStep(report.http) },
    { id: 'indexing', ...indexingStep(report, read) },
    { id: 'canonical', ...canonicalStep(report.canonical, read) },
    { id: 'sitemap', ...sitemapStep(report.robots, sitemaps, read) },
    google === null
      ? { id: 'google', title: 'In Google’s index', value: 'Not known', note: 'Only Google can confirm this.', tone: 'muted' }
      : asking
        ? { id: 'google', title: 'In Google’s index', value: `${google} before`, note: 'Google’s earlier answer. It is being asked again.', tone: 'muted' }
      : { id: 'google', title: 'In Google’s index', value: google, note: 'Google’s own answer when you asked, shown below.', tone: google === 'Passed' ? 'ok' : google === 'Failed' ? 'error' : 'muted' },
  ];
}

/** How many steps pass from the start: the line that joins them is solid up to there, dashed after. */
export function passedSteps(steps: readonly PathStep[]): number {
  const stop = steps.findIndex((step) => step.tone !== 'ok');
  return stop === -1 ? steps.length : stop;
}

/** The verdict card's headline under the label. `whole`: every signal behind it was read. */
export function verdictSummary(verdict: IndexabilityVerdict, whole = true): string {
  switch (verdict) {
    case 'not-indexable':
      return 'This page has signals that can prevent indexing.';
    case 'pending':
      return 'No block found so far. Still reading robots.txt.';
    case 'canonicalised':
      return 'This page points search engines to another canonical URL.';
    default:
      return whole ? 'The signals checked on this page permit indexing.' : 'Nothing frost read prevents indexing, but it could not read every signal.';
  }
}
