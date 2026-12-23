import { ROBOTS_AGENTS, ROBOTS_PARSE_LIMITS, ROBOTS_UNKNOWN_OUTCOMES, type ResponseHeaderName, type RobotsFetchOutcome } from '@app/specs/seo-indexability.spec';
import { NOT_INDEXABLE_RULES, type SeoRuleId } from '@app/specs/seo-rules.spec';
import { ROBOTS_META_NAMES, SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import type { PageSnapshot, RobotsFetch } from '@app/specs/seo-snapshot.spec';
import { HAS_SCHEME, mayMatch, parseUrl, part, withoutFragment, type Part } from '../util';
import { parseLinkHeader, parseXRobotsTag, type LinkValue, type XRobotsTag } from './headers';
import { isValidHreflang } from './hreflang';
import type { CanonicalReport, HreflangEntry, HreflangReport, HttpReport, IndexabilityReport, RobotsAgentVerdict, RobotsReport } from './model';
import { decodeRobotsBytes, matchRobots, parseRobotsTxt, robotsPathOf, type RobotsFile } from './robots';
import { inScope, robotsMetaWith, type NoindexScope } from './scope';

// The page's indexability facts, read once per snapshot (memoised, like `analyseSchema`) so the
// `indexability` / `hreflang` rules and the panel share one pass (acceptance
// `seo-indexability.feature.md`). Everything here runs in the analysis worker, never on main's thread.

/** The facts without the verdict (the verdict depends on which rules fail: `indexabilityReport`). */
export type IndexabilityFacts = Omit<IndexabilityReport, 'verdict' | 'reasons'>;

const facts = new WeakMap<PageSnapshot, IndexabilityFacts>();

/** Crawlers whose `X-Robots-Tag` counts like the robots meta tags (`ROBOTS_META_NAMES` without the generic name). */
const X_ROBOTS_AGENTS: ReadonlySet<string> = new Set(ROBOTS_META_NAMES.filter((name) => name !== 'robots'));

const UNKNOWN: ReadonlySet<RobotsFetchOutcome> = new Set(ROBOTS_UNKNOWN_OUTCOMES);

/** `url` (resolved against `base`) without its fragment, to compare it by (`cut`: it went on), or `null`. */
function key(url: string | null, base?: string, cut?: boolean): Part | null {
  const parsed = parseUrl(url, base);
  return parsed ? part(withoutFragment(parsed), cut) : null;
}

/** Whether two addresses are known to differ, or are known to be the same (neither when one that was cut leaves it open). */
const differs = (a: Part | null, b: Part | null): boolean => a !== null && b !== null && !mayMatch(a, b);
const same = (a: Part | null, b: Part | null): boolean => a !== null && b !== null && a.starts === undefined && b.starts === undefined && a.key === b.key;
const pageKey = (s: PageSnapshot): Part | null => key(s.url, undefined, s.truncatedFields?.includes('url'));

function httpReport(s: PageSnapshot, linksWhole: boolean): HttpReport | null {
  const response = s.response;
  if (!response) return null;
  const beyond = response.redirectTotal - response.redirects.length;
  return {
    url: response.url,
    source: response.source,
    status: response.status,
    headersAvailable: response.headersAvailable,
    headers: response.headers,
    headersCut: [...new Set([...(response.headersDropped ?? []), ...response.headers.filter((header) => header.truncated).map((header) => header.name), ...(linksWhole ? [] : (['link'] as const))])],
    redirects: response.redirects,
    redirectTotal: response.redirectTotal,
    serverRedirects: response.redirects.filter((hop) => !hop.internal).length + Math.max(0, beyond),
  };
}

const headersOf = (s: PageSnapshot, name: ResponseHeaderName) => (s.response?.headersAvailable ? s.response.headers.filter((header) => header.name === name) : []);

/** The values of response header `name` (lowercase), in order; none without headers. */
export function headerValues(s: PageSnapshot, name: ResponseHeaderName): string[] {
  return headersOf(s, name).map((header) => header.value);
}

/**
 * How much of response header `name` was read: every value of it to its end (`full`, also when it was
 * not sent), some (`part`) or nothing (`none`: the headers are not known). Only a header read in full
 * lacks what is not in it.
 */
export function headerReading(http: Pick<HttpReport, 'headersAvailable' | 'headersCut'> | null, name: ResponseHeaderName): 'full' | 'part' | 'none' {
  return http?.headersAvailable !== true ? 'none' : http.headersCut.includes(name) ? 'part' : 'full';
}

/**
 * The `X-Robots-Tag` values that apply to indexing in search (every crawler, or one of
 * `X_ROBOTS_AGENTS`), in `scope` (the generic tag counts as `robots`), carrying one of `directives`.
 */
export function xRobotsWith(tags: readonly XRobotsTag[], directives: readonly string[], scope: NoindexScope = 'all'): XRobotsTag[] {
  return tags.filter((tag) => (tag.agent === null || X_ROBOTS_AGENTS.has(tag.agent)) && inScope(tag.agent ?? 'robots', scope) && tag.directives.some((d) => directives.includes(d)));
}

const NOINDEX = ['noindex', 'none'];

/** One noindex: where it is, and the crawler it names (`null`: every one). */
export interface NoindexTag {
  readonly from: 'meta' | 'header';
  readonly agent: string | null;
}

/**
 * The page's noindex tags as the rules read them: those that make it "Not indexable" (`blocking`), those
 * that keep it from another crawler frost judges (`others`), and those of a header for a crawler frost does
 * not (`unjudged`; `robots: noindex` is one: in a header that is a crawler's name).
 */
export function noindexOf({ robotsMeta, xRobotsTag }: Pick<IndexabilityReport, 'robotsMeta' | 'xRobotsTag'>): Readonly<Record<'blocking' | 'others' | 'unjudged', readonly NoindexTag[]>> {
  const read = (scope: NoindexScope): NoindexTag[] => [
    ...robotsMetaWith(robotsMeta, NOINDEX, scope).map((meta) => ({ from: 'meta' as const, agent: meta.name === 'robots' ? null : meta.name })),
    ...xRobotsWith(xRobotsTag, NOINDEX, scope).map((tag) => ({ from: 'header' as const, agent: tag.agent })),
  ];
  const judged = new Set(xRobotsWith(xRobotsTag, NOINDEX));
  const unjudged = xRobotsTag.filter((tag) => !judged.has(tag) && tag.directives.some((directive) => NOINDEX.includes(directive)));
  return { blocking: read('verdict'), others: read('other'), unjudged: unjudged.map((tag) => ({ from: 'header', agent: tag.agent })) };
}

interface LinkValues {
  readonly links: readonly LinkValue[];
  readonly whole: boolean;
  /** How many of them come before anything that was cut: which of these is the first of its kind is known. */
  readonly inOrder: number;
}

/** The page's `Link` header values (parsed), at most `maxHreflang` of them, and whether those are all. */
function linkValues(s: PageSnapshot): LinkValues {
  const max = SNAPSHOT_LIMITS.maxHreflang;
  const values: LinkValue[] = [];
  let inOrder: number | undefined;
  for (const { value, truncated } of headersOf(s, 'link')) {
    values.push(...parseLinkHeader(value, max + 1 - values.length, truncated));
    if (truncated) inOrder ??= values.length;
  }
  return { links: values.slice(0, max), whole: values.length <= max, inOrder: inOrder ?? values.length };
}

function canonicalReport(s: PageSnapshot, { links, inOrder }: LinkValues): CanonicalReport {
  const first = s.canonicals[0];
  const html = first ? (first.resolved ?? (first.href || null)) : null;
  const headerIndex = links.findIndex((link) => link.rel.includes('canonical'));
  // (After a header that was cut another one is not known to be the first, so it is not taken.)
  const headerLink = headerIndex < inOrder ? links[headerIndex] : undefined;
  const header = headerLink ? (parseUrl(headerLink.target, s.url)?.href ?? headerLink.target) : null;
  // One the page has and frost did not read may be any: the header's is not the one in effect then.
  const effective = html ?? (first || s.canonicalTotal === 0 ? header : null);
  const page = pageKey(s);
  const htmlKey = key(html, s.url, first?.truncated);
  const headerKey = key(header, s.url);
  const effectiveKey = html !== null ? htmlKey : key(effective, s.url);
  const elsewhere = differs(effectiveKey, page);
  return {
    html,
    header,
    effective,
    elsewhere,
    self: same(effectiveKey, page),
    unsure: !elsewhere && effectiveKey !== null && page !== null && !same(effectiveKey, page),
    conflict: differs(htmlKey, headerKey),
    headerDecided: header !== null,
  };
}

interface ParsedRobots {
  readonly text: string;
  readonly file: RobotsFile | null;
}

const parsedRobots = new WeakMap<RobotsFetch, ParsedRobots>();
// Worker messages clone fetch objects. Reuse the last successful parse across
// clones without keeping its source or matched paths alive after a crawl.
let lastParse: WeakRef<ParsedRobots> | undefined;

/**
 * A robots.txt fetch decoded and parsed (`file`: `null` unless it is `ok`), once per fetch: the
 * Indexability panel and the AI crawlers' verdicts (`ai-readiness`) share it.
 */
export function parsedRobotsOf(fetched: RobotsFetch): ParsedRobots {
  const cached = parsedRobots.get(fetched);
  if (cached) return cached;
  let parsed: ParsedRobots;
  if (fetched.outcome === 'ok') {
    const text = decodeRobotsBytes(fetched.body);
    const previous = lastParse?.deref();
    parsed = previous?.text === text ? previous : { text, file: parseRobotsTxt(text) };
    if (parsed !== previous) lastParse = new WeakRef(parsed);
  } else {
    parsed = { text: '', file: null };
  }
  parsedRobots.set(fetched, parsed);
  return parsed;
}

/** The page's path and query as robots.txt rules see it (`/` for a URL that does not parse). */
export function pageRobotsPath(s: PageSnapshot): string {
  const page = parseUrl(s.url);
  return page ? robotsPathOf(page) : '/';
}

function robotsReport(s: PageSnapshot): RobotsReport | null {
  const fetched = s.robots;
  if (!fetched) return null;
  const path = pageRobotsPath(s);
  const { text, file } = parsedRobotsOf(fetched);
  // Unknown until it can be read: an unreadable file, or one still being fetched.
  const unknown = UNKNOWN.has(fetched.outcome) || fetched.outcome === 'pending';
  const agents: RobotsAgentVerdict[] = ROBOTS_AGENTS.map((agent) => {
    if (!file) return { agent, allowed: unknown ? null : true, groupAgents: [], groupLine: null, fallback: false, rule: null };
    const match = matchRobots(file, agent, path);
    return {
      agent,
      allowed: match.allowed,
      groupAgents: match.groups.flatMap((group) => group.agents),
      groupLine: match.groups[0]?.line ?? null,
      fallback: match.fallback,
      rule: match.rule && { allow: match.rule.allow, raw: match.rule.raw, line: match.rule.line },
    };
  });
  const base = fetched.finalUrl ?? fetched.url;
  return {
    url: fetched.url,
    finalUrl: fetched.finalUrl,
    outcome: fetched.outcome,
    status: fetched.status,
    redirects: fetched.redirects,
    bytes: fetched.body.byteLength,
    truncated: fetched.truncated,
    groupCount: file?.groups.length ?? 0,
    ruleCount: file?.ruleCount ?? 0,
    sitemaps: (file?.sitemaps ?? []).map((sitemap) => {
      const url = parseUrl(sitemap.raw, base);
      return { raw: sitemap.raw, url: url && (url.protocol === 'http:' || url.protocol === 'https:') ? url.href : null, line: sitemap.line };
    }),
    sitemapTotal: file?.sitemapTotal ?? 0,
    path,
    agents,
    text: text.slice(0, ROBOTS_PARSE_LIMITS.maxViewChars),
    textCut: text.length > ROBOTS_PARSE_LIMITS.maxViewChars,
  };
}

function hreflangReport(s: PageSnapshot, links: readonly LinkValue[], canonical: CanonicalReport): HreflangReport {
  const selves = [pageKey(s), key(canonical.effective, s.url, canonical.html !== null && s.canonicals[0]?.truncated)];
  const raw: Omit<HreflangEntry, 'duplicate'>[] = [];
  const counts = new Map<string, number>();
  let maybeSelf = false;
  const add = (value: string, href: string, resolved: string | null, source: HreflangEntry['source'], hrefCut = false) => {
    const code = value.trim().toLowerCase();
    counts.set(code, (counts.get(code) ?? 0) + 1);
    const target = key(resolved, undefined, hrefCut);
    maybeSelf ||= target !== null && selves.some((self) => self !== null && mayMatch(self, target));
    raw.push({ value, href, resolved, source, valid: isValidHreflang(value), self: selves.some((self) => same(self, target)), relative: !HAS_SCHEME.test(href.trim()) });
  };
  for (const link of s.hreflang) add(link.hreflang, link.href, link.resolved, 'html', link.hrefTruncated);
  let headerTotal = 0;
  for (const link of links) {
    if (link.hreflang === null || !link.rel.includes('alternate')) continue;
    headerTotal++;
    add(link.hreflang, link.target, parseUrl(link.target, s.url)?.href ?? null, 'header');
  }
  const entries = raw.map((entry) => ({ ...entry, duplicate: (counts.get(entry.value.trim().toLowerCase()) ?? 0) > 1 }));
  const hasSelf = entries.some((entry) => entry.self);
  return {
    entries,
    total: s.hreflangTotal + headerTotal,
    hasXDefault: entries.some((entry) => entry.value.trim().toLowerCase() === 'x-default'),
    hasSelf,
    codesCut: s.hreflang.some((link) => link.hreflangTruncated),
    // (One that was cut, or the page's canonical that was not read, may be it.)
    selfUnsure: !hasSelf && entries.length > 0 && (maybeSelf || (s.canonicals.length === 0 && s.canonicalTotal > 0)),
  };
}

/** The snapshot's indexability facts (memoised per snapshot). Pure; bounded by the snapshot's caps. */
export function analyseIndexability(s: PageSnapshot): IndexabilityFacts {
  const cached = facts.get(s);
  if (cached) return cached;
  const values = linkValues(s);
  const canonical = canonicalReport(s, values);
  const result: IndexabilityFacts = {
    http: httpReport(s, values.whole),
    robotsMeta: s.metaRobots,
    xRobotsTag: headersOf(s, 'x-robots-tag').map(({ value, truncated }) => parseXRobotsTag(value, truncated)),
    canonical,
    robots: robotsReport(s),
    hreflang: hreflangReport(s, values.links, canonical),
  };
  facts.set(s, result);
  return result;
}

/** The crawlers a list of `X-Robots-Tag` values addresses (`all crawlers` for the generic one). */
export function xRobotsAgents(tags: readonly XRobotsTag[]): string {
  return [...new Set(tags.map((tag) => tag.agent ?? 'all crawlers'))].join(', ');
}

/** The verdict and its reasons, given the facts and the rules that failed (`NOT_INDEXABLE_RULES`). */
export function indexabilityReport(s: PageSnapshot, failing: ReadonlySet<SeoRuleId>, noindexFor: readonly string[]): IndexabilityReport {
  const base = analyseIndexability(s);
  const reasons: string[] = [];
  for (const id of NOT_INDEXABLE_RULES) {
    if (!failing.has(id)) continue;
    switch (id) {
      case 'robots-noindex':
        reasons.push(`A robots meta tag asks not to index it (${noindexFor.filter((name) => inScope(name, 'verdict')).join(', ')})`);
        break;
      case 'x-robots-noindex':
        reasons.push(`The X-Robots-Tag header asks not to index it (${xRobotsAgents(xRobotsWith(base.xRobotsTag, ['noindex', 'none'], 'verdict'))})`);
        break;
      case 'robots-txt-blocks-googlebot': {
        const rule = base.robots?.agents.find((agent) => agent.agent === 'Googlebot')?.rule;
        reasons.push(rule ? `robots.txt blocks Googlebot (line ${rule.line}: Disallow: ${rule.raw})` : 'robots.txt blocks Googlebot');
        break;
      }
      default:
        reasons.push(`The server answered HTTP ${base.http?.status ?? '?'}`);
    }
  }
  if (reasons.length > 0) return { ...base, verdict: 'not-indexable', reasons };
  if (base.robots?.outcome === 'pending') return { ...base, verdict: 'pending', reasons: [] };
  if (failing.has('canonical-elsewhere') && base.canonical.effective) return { ...base, verdict: 'canonicalised', reasons: [`Its canonical points to ${base.canonical.effective}`] };
  return { ...base, verdict: 'indexable', reasons: [] };
}

export { parseLinkHeader, parseXRobotsTag, type LinkValue, type XRobotsTag } from './headers';
export { isValidHreflang, parseHreflangCode, type HreflangCode } from './hreflang';
export { decodeRobotsBytes, groupsFor, matchRobots, normaliseRobotsPath, parseRobotsTxt, productToken, robotsPathOf, robotsPatternMatches, type RobotsFile, type RobotsGroup, type RobotsMatch, type RobotsRule } from './robots';
export type * from './model';
export { inScope, robotsMetaWith, type NoindexScope } from './scope';
