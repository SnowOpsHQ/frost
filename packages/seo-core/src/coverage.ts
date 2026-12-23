import type { SecurityHeaderName } from '@app/specs/seo-compliance.spec';
import { ROBOTS_UNKNOWN_OUTCOMES, type ResponseHeaderName, type RobotsFetchOutcome } from '@app/specs/seo-indexability.spec';
import type { JsFieldId } from '@app/specs/seo-javascript.spec';
import { SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { SEO_CATEGORIES, SEO_RULE_SPECS, type SeoCategory, type SeoRuleId } from '@app/specs/seo-rules.spec';
import type { AccessibilityReport } from './compliance/model';
import { headerReading } from './indexability';
import type { CappedText, SeoAudit } from './types';
import { isCut } from './util';

// What frost read of the page (acceptance `seo-rules.feature.md`, What was read). The one place that
// knows it: from the audit (and the accessibility run) it says for each thing the rules read, and for
// each of the check areas, whether it was read in full, in part or not at all, and why. The audit's
// `passed`, AI readiness, Overview's areas, On-Page's rows and the SEO Rail's marks all take it from
// here, so none of them calls clean, or missing, what was not read. Pure.

export interface Reading {
  readonly read: 'full' | 'part' | 'none';
  /** frost's few words for it, `null` when read in full. */
  readonly why: string | null;
}

/** Why a reading is not whole, in the order an area with several says them. */
const WHY = ['Checking…', 'Not run', 'Incomplete', 'Not measured', 'Not available', 'robots.txt not read', 'Headers not read', 'Not read', 'Partial'] as const;

const FULL: Reading = { read: 'full', why: null };
const PART: Reading = { read: 'part', why: 'Partial' };
const none = (why: (typeof WHY)[number]): Reading => ({ read: 'none', why });

/** Everything the rules read. */
export type ReadInput =
  // The page's HTML. A list, then what its entries say, each on its own (`canonical`: the tags there are; `canonicalUrl`: the first one's address to its end, `ogUrl` what it is held against).
  | 'url' | 'title' | 'description' | 'canonical' | 'canonicalUrl' | 'ogUrl' | 'robotsMeta' | 'headings' | 'headingText' | 'text' | 'images' | 'imageSize'
  | 'links' | 'linkText' | 'linkRel' | 'hreflang' | 'hreflangSelf' | 'hreflangCodes' | 'schema' | 'blockingScripts'
  // Its response and robots.txt (`canonicalHeader`: the Link header's canonical; `effectiveCanonical`: the HTML one, else that, and whether it is this page).
  | 'status' | 'redirects' | 'xRobots' | 'linkHeader' | 'canonicalHeader' | 'effectiveCanonical' | 'robotsFetch' | 'robotsTxt'
  // Its speed measurement.
  | 'measurement' | 'lcp' | 'cls' | 'fcp' | 'ttfb' | 'requests' | 'sizes' | 'itemised'
  // Its security (`cspSet`: whether there is a policy; `csp`: what it says).
  | 'mixedActive' | 'mixedPassive' | 'hsts' | 'cspSet' | 'csp' | 'nosniff' | 'framing' | 'referrer'
  // Its served HTML and the rendered page side by side (`compared`: all of what the verdict reads), and the accessibility check.
  | 'comparedCanonical' | 'comparedRobots' | 'comparedTitle' | 'comparedText' | 'comparedLinks' | 'compared' | 'accessibility';

/** What each rule reads. `[]`: only what is always read whole (that `lang`, the viewport and social tags are there, how long the URL is), or a check the reader starts (`ran.ts`). */
export const RULE_READS: Readonly<Record<SeoRuleId, readonly ReadInput[]>> = {
  'title-missing': ['title'],
  'title-empty': ['title'],
  'title-multiple': ['title'],
  'title-too-short': ['title'],
  'title-too-wide': ['title'],
  'meta-description-missing': ['description'],
  'meta-description-too-short': ['description'],
  'meta-description-too-wide': ['description'],
  'meta-description-multiple': ['description'],
  'h1-missing': ['headings'],
  'h1-multiple': ['headings'],
  'h1-empty': ['headings', 'headingText'],
  'heading-level-skipped': ['headings'],
  'canonical-missing': ['canonical'],
  'canonical-multiple': ['canonical'],
  'canonical-relative': ['canonical'],
  'canonical-off-host': ['canonical'],
  'canonical-og-url-mismatch': ['canonicalUrl', 'ogUrl'],
  'canonical-has-query': ['canonicalUrl'],
  'robots-noindex': ['robotsMeta'],
  'robots-noindex-other-bot': ['robotsMeta'],
  'robots-nofollow': ['robotsMeta'],
  'lang-missing': [],
  'viewport-missing': [],
  'content-thin': ['text'],
  'images-missing-alt': ['images'],
  'image-alt-too-long': ['images'],
  'images-missing-dimensions': ['images', 'imageSize'],
  'images-oversized': ['images', 'imageSize'],
  'images-lazy-in-first-viewport': ['images', 'imageSize'],
  'links-empty-anchor': ['links', 'linkText'],
  'links-javascript-href': ['links'],
  'links-nofollow': ['links', 'linkRel'],
  'links-broken': [],
  'links-internal-redirect': [],
  'url-too-long': [],
  'url-uppercase': ['url'],
  'url-underscores': ['url'],
  'og-title-missing': [],
  'og-description-missing': [],
  'og-image-missing': [],
  'og-image-not-https': [],
  'twitter-card-missing': [],
  'schema-none': ['schema'],
  'schema-json-invalid': ['schema'],
  'schema-over-limit': ['schema'],
  'schema-context-missing': ['schema'],
  'schema-context-not-schema-org': ['schema'],
  'schema-type-missing': ['schema'],
  'schema-type-unknown': ['schema'],
  'schema-required-missing': ['schema'],
  'schema-recommended-missing': ['schema'],
  'schema-url-not-absolute': ['schema'],
  'schema-date-invalid': ['schema'],
  'schema-breadcrumb-positions': ['schema'],
  'schema-price-invalid': ['schema'],
  'schema-entity-conflict': ['schema'],
  'http-status-redirect': ['status'],
  'http-status-client-error': ['status'],
  'http-status-server-error': ['status'],
  'http-redirect-chain': ['redirects'],
  'x-robots-noindex': ['xRobots'],
  'x-robots-noindex-other-bot': ['xRobots'],
  'x-robots-nofollow': ['xRobots'],
  'robots-txt-blocks-googlebot': ['robotsTxt', 'url'],
  'robots-txt-blocks-all': ['robotsTxt', 'url'],
  'robots-txt-unreachable': ['robotsFetch'],
  'robots-txt-no-sitemap': ['robotsTxt'],
  'sitemap-page-not-listed': [],
  'sitemap-unreachable': [],
  'canonical-elsewhere': ['effectiveCanonical'],
  'canonical-header-conflict': ['canonicalUrl', 'canonicalHeader'],
  'hreflang-invalid-code': ['hreflang', 'linkHeader'],
  'hreflang-missing-self': ['hreflang', 'linkHeader', 'hreflangSelf'],
  'hreflang-no-x-default': ['hreflang', 'linkHeader'],
  'hreflang-duplicate': ['hreflang', 'linkHeader', 'hreflangCodes'],
  'hreflang-relative-url': ['hreflang', 'linkHeader'],
  'hreflang-no-return-link': [],
  'lcp-poor': ['lcp'],
  'lcp-needs-improvement': ['lcp'],
  'cls-poor': ['cls'],
  'cls-needs-improvement': ['cls'],
  // INP has a value only once the reader has used the page: without one there is nothing to judge (`rules/applies.ts`).
  'inp-poor': ['measurement'],
  'inp-needs-improvement': ['measurement'],
  'fcp-poor': ['fcp'],
  'fcp-needs-improvement': ['fcp'],
  'ttfb-poor': ['ttfb'],
  'ttfb-needs-improvement': ['ttfb'],
  'page-weight-heavy': ['sizes'],
  'request-count-high': ['requests'],
  'dom-size-large': ['measurement'],
  'uncompressed-text-resources': ['itemised'],
  'render-blocking-scripts': ['blockingScripts'],
  'https-missing': [],
  'mixed-content-active': ['mixedActive'],
  'mixed-content-passive': ['mixedPassive'],
  'hsts-missing': ['hsts'],
  'hsts-short-max-age': ['hsts'],
  'csp-missing': ['cspSet'],
  'csp-unsafe-inline': ['csp'],
  'nosniff-missing': ['nosniff'],
  'clickjacking-unprotected': ['framing'],
  'referrer-policy-missing': ['referrer'],
  'referrer-policy-unsafe': ['referrer'],
  'a11y-critical': ['accessibility'],
  'a11y-serious': ['accessibility'],
  'js-canonical-changed': ['comparedCanonical'],
  'js-robots-changed': ['comparedRobots'],
  'js-title-changed': ['comparedTitle'],
  'js-content-added': ['comparedText'],
  'js-links-added': ['comparedLinks'],
};

// The JavaScript area also says whether the served page is the one people see, from more than its rules read.
const AREA_READS = Object.fromEntries(
  SEO_CATEGORIES.map((category) => [category, [...new Set([...SEO_RULE_SPECS.filter((rule) => rule.category === category).flatMap((rule) => RULE_READS[rule.id]), ...(category === 'javascript' ? (['compared'] as const) : [])])]]),
) as unknown as Readonly<Record<SeoCategory, readonly ReadInput[]>>;

/** The accessibility check as far as it got: the panel's view of the run (`compliance-view.ts`), or of the audit's own report. */
export type AccessibilityState =
  | { readonly kind: 'idle' | 'running' | 'scoring' | 'timed-out' | 'failed' | 'invalid' }
  | { readonly kind: 'results'; readonly report: Pick<Extract<AccessibilityReport, { status: 'done' }>, 'partial' | 'truncated'> };

const reportState = (report: AccessibilityReport): AccessibilityState => (report.status === 'done' ? { kind: 'results', report } : { kind: report.status === 'invalid' ? 'invalid' : 'idle' });

/** What the accessibility check read. */
export function accessibilityReading(state: AccessibilityState): Reading {
  if (state.kind === 'results') return state.report.partial || state.report.truncated ? PART : FULL;
  if (state.kind === 'idle') return none('Not run');
  return none(state.kind === 'running' || state.kind === 'scoring' ? 'Checking…' : 'Incomplete');
}

/** A list of the page's: its total counts the whole page, so one that holds them all was finished, whatever time ran out after it. */
function listReading(read: number, total: number): Reading {
  if (total === 0) return FULL;
  if (read === 0) return none('Not read');
  return read < total ? PART : FULL;
}

/**
 * The page's headings. The total counts hidden headings, which are never listed: a list shorter than
 * its limit holds every visible one, unless not all were looked at (`truncated`: `PageFacts.headingsTruncated`).
 */
export function headingsReading(truncated: boolean, listed: number, total: number): Reading {
  if (total === 0) return FULL;
  if (truncated) return listed === 0 ? none('Not read') : PART;
  return listed >= SNAPSHOT_LIMITS.maxHeadings && listed < total ? PART : FULL;
}

const UNKNOWN_ROBOTS: ReadonlySet<RobotsFetchOutcome> = new Set(ROBOTS_UNKNOWN_OUTCOMES);

type Audit = Omit<SeoAudit, 'passed'>;

function pageReadings({ page, schema, indexability, findings }: Audit) {
  const tag = (value: unknown, total: number): Reading => (value === null && total > 0 ? none('Not read') : FULL);
  const text = (value: CappedText | null, total: number): Reading => (value !== null && isCut(value) ? (value.text === '' ? none('Not read') : PART) : tag(value, total));
  const found = (id: SeoRuleId) => findings.some((finding) => finding.ruleId === id);
  const robotsRead = indexability.robotsMeta.length;
  const cut = (left: boolean): Reading => (left ? PART : FULL);
  const canonical = tag(page.canonical, page.canonicalTotal);
  const headings = headingsReading(page.headingsTruncated, page.headings.length, page.headingTotal);
  const images = listReading(page.images.analysed, page.images.total);
  const links = listReading(page.links.analysed, page.links.total);
  // What the entries of a list say: nothing was read of a list that was not.
  const entries = (list: Reading, left: boolean): Reading => (list.read === 'none' ? list : cut(left));
  return {
    url: cut(page.truncatedFields.includes('url')),
    title: page.truncatedFields.includes('titles') ? (page.title === null ? none('Not read') : PART) : text(page.title, page.titleTotal),
    // Descriptions that were all read and are all empty have a finding of their own.
    description: found('meta-description-missing') ? FULL : text(page.description, page.descriptionTotal),
    canonical,
    canonicalUrl: entries(canonical, page.canonicalTruncated),
    ogUrl: entries(canonical, page.truncatedFields.includes('ogUrl')),
    robotsMeta: page.robotsTotal !== null && robotsRead >= page.robotsTotal ? (indexability.robotsMeta.some((meta) => meta.truncated) ? PART : FULL) : robotsRead === 0 ? none('Not read') : PART,
    headings,
    headingText: entries(headings, page.headings.some((heading) => heading.level === 1 && heading.text === '' && heading.truncated)),
    text: !page.textTruncated ? FULL : page.wordCount === 0 ? none('Not read') : PART,
    images,
    imageSize: entries(images, page.imageList.some((image) => image.unread !== undefined)),
    links,
    linkText: entries(links, page.linkList.some((link) => link.textTruncated)),
    linkRel: entries(links, page.linkList.some((link) => link.relTruncated)),
    hreflang: listReading(indexability.hreflang.entries.length, indexability.hreflang.total),
    hreflangSelf: cut(indexability.hreflang.selfUnsure),
    hreflangCodes: cut(indexability.hreflang.codesCut),
    schema: cut(!schema.whole),
    blockingScripts: cut(page.blockingScriptsTruncated),
  } satisfies Partial<Record<ReadInput, Reading>>;
}

function responseReadings({ indexability, compliance: { security } }: Audit, canonical: Reading) {
  const { http, robots } = indexability;
  const header = (name: ResponseHeaderName): Reading => ({ none: none('Headers not read'), part: PART, full: FULL })[headerReading(http, name)];
  const linkHeader = header('link');
  const canonicalHeader = indexability.canonical.headerDecided ? FULL : linkHeader;
  const effective = canonical.read !== 'full' || indexability.canonical.html !== null ? canonical : canonicalHeader;
  // Whether what a security header says is known (`SecurityFacts.undecided`: the value that decides was read).
  const decided = (name: SecurityHeaderName, cut = false): Reading => (!security.undecided.includes(name) ? FULL : security.headersKnown || cut ? PART : none('Headers not read'));
  const robotsFetch = robots === null ? none('robots.txt not read') : robots.outcome === 'pending' ? none('Checking…') : FULL;
  const cspSet = security.cspPolicies.length > 0 ? FULL : security.cspCut ? PART : header('content-security-policy');
  const { mixed } = security;
  const resources = mixed.truncated || mixed.total > mixed.active.length + mixed.passive.length + mixed.upgraded.length;
  // A cut policy might upgrade the http resources there are.
  const mixedReading = (list: readonly unknown[]): Reading => (resources || (mixed.upgradeUnknown && list.length > 0) ? PART : FULL);
  return {
    status: http?.status == null ? none('Headers not read') : FULL,
    redirects: http?.source === 'network' || http?.source === 'cache' ? FULL : none('Headers not read'),
    xRobots: header('x-robots-tag'),
    linkHeader,
    canonicalHeader,
    effectiveCanonical: effective.read === 'full' && indexability.canonical.unsure ? PART : effective,
    robotsFetch,
    robotsTxt: robotsFetch.read !== 'full' ? robotsFetch : UNKNOWN_ROBOTS.has(robots!.outcome) ? none('robots.txt not read') : robots!.truncated ? PART : FULL,
    mixedActive: mixedReading(mixed.active),
    mixedPassive: mixedReading(mixed.passive),
    hsts: decided('strict-transport-security'),
    cspSet,
    csp: decided('content-security-policy', security.cspCut),
    nosniff: decided('x-content-type-options'),
    framing: decided('x-frame-options', security.cspCut),
    referrer: decided('referrer-policy', security.referrerCut),
  } satisfies Partial<Record<ReadInput, Reading>>;
}

function speedReadings({ performance: speed }: Audit) {
  if (speed === null) {
    const unmeasured = none('Not measured');
    return { measurement: unmeasured, lcp: unmeasured, cls: unmeasured, fcp: unmeasured, ttfb: unmeasured, requests: unmeasured, sizes: unmeasured, itemised: unmeasured };
  }
  const { requests } = speed;
  const missing = (metric: string) => speed.vitals.find((vital) => vital.metric === metric)?.value == null;
  // A page loaded in the background, or drawn with no paint entries, is not measured as a reader sees it.
  const paint = (metric: string): Reading => (missing(metric) ? none('Partial') : speed.loadedHidden || speed.paintUnavailable ? PART : FULL);
  const counted = !speed.bufferFull && !speed.resourcesLow;
  return {
    measurement: FULL,
    lcp: paint('lcp'),
    cls: paint('cls'),
    fcp: paint('fcp'),
    ttfb: missing('ttfb') ? none('Partial') : FULL,
    requests: counted ? FULL : PART,
    sizes: counted && requests.unavailable === 0 ? FULL : PART,
    itemised: counted && requests.unavailable === 0 && requests.notItemised === 0 ? FULL : PART,
  } satisfies Partial<Record<ReadInput, Reading>>;
}

function comparedReadings({ javascript: report }: Audit) {
  if (report.status === 'pending' || report.status === 'unavailable') {
    const absent = none(report.status === 'pending' ? 'Checking…' : 'Not available');
    return { comparedCanonical: absent, comparedRobots: absent, comparedTitle: absent, comparedText: absent, comparedLinks: absent, compared: absent };
  }
  const both = (compared: { readonly servedWhole: boolean; readonly renderedWhole: boolean }): Reading => (compared.servedWhole && compared.renderedWhole ? FULL : PART);
  const field = (id: JsFieldId): Reading => both(report.fields.find((entry) => entry.id === id)!);
  return {
    comparedCanonical: field('canonical'),
    comparedRobots: field('robots'),
    comparedTitle: field('title'),
    comparedText: field('word-count'),
    comparedLinks: both(report.links),
    compared: report.verdictWhole ? FULL : PART,
  } satisfies Partial<Record<ReadInput, Reading>>;
}

function areaReading(readings: readonly Reading[]): Reading {
  const missing = readings.filter((reading) => reading.read !== 'full');
  if (missing.length === 0) return FULL;
  if (missing.length === readings.length && missing.every((reading) => reading.read === 'none')) return { read: 'none', why: firstWhy(missing) };
  // Something was read: "Not read" is one tag's, not the area's.
  const why = firstWhy(missing);
  return { read: 'part', why: why === 'Not read' ? 'Partial' : why };
}

const firstWhy = (readings: readonly Reading[]): string => WHY.find((why) => readings.some((reading) => reading.why === why))!;

export interface AuditCoverage {
  /** Each thing the rules read; On-Page's facts are among them. */
  readonly inputs: Readonly<Record<ReadInput, Reading>>;
  /** Each check area: read in full only when everything its rules read was. */
  readonly areas: Readonly<Record<SeoCategory, Reading>>;
}

/** What was read of the page `audit` is of. `accessibility`: the run as it stands (default: the audit's own report). */
export function auditCoverage(audit: Audit, accessibility: AccessibilityState = reportState(audit.compliance.accessibility)): AuditCoverage {
  const page = pageReadings(audit);
  const inputs: Record<ReadInput, Reading> = {
    ...page,
    ...responseReadings(audit, page.canonical),
    ...speedReadings(audit),
    ...comparedReadings(audit),
    accessibility: accessibilityReading(accessibility),
  };
  const areas = Object.fromEntries(SEO_CATEGORIES.map((category) => [category, areaReading(AREA_READS[category].map((input) => inputs[input]))])) as unknown as Record<SeoCategory, Reading>;
  return { inputs, areas };
}

/** Whether all that rule `id` reads was read in full. */
export function ruleRead(id: SeoRuleId, { inputs }: AuditCoverage): boolean {
  return RULE_READS[id].every((input) => inputs[input].read === 'full');
}
