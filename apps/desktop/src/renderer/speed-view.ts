import { formatBytes, formatMs, rankFindings, type Finding, type NavigationPhase, type NavigationReport, type Reading, type SeoAudit, type SpeedReport, type SpeedResponse, type SpeedSummary, type VitalReading } from '@app/seo-core';
import {
  BUFFER_FULL_NOTE,
  CORE_WEB_VITALS,
  IFRAME_NOTE,
  INP_HINT,
  LOADED_HIDDEN_HINT,
  LOW_RESOURCES_NOTE,
  NAVIGATION_PHASE_MIN_WIDTH,
  SIZE_UNAVAILABLE_LABEL,
  SNAPSHOT_PERFORMANCE_RULES,
  SOFT_NAVIGATION_NOTE,
  VITAL_BAND_LABELS,
  VITAL_THRESHOLDS,
  WAYLAND_HINT,
  WAYLAND_PAINT_NOTE,
  type VitalBand,
  type VitalMetric,
} from '@app/specs/seo-speed.spec';
import { isWebUrl } from '@app/specs/web-url.spec';
import type { StatusMarkStatus } from './components/StatusMark';
import { formatCount } from './seo-view';

// Pure helpers behind the Speed panel (spec `seo-speed.spec.ts`; acceptance `seo-speed.feature.md`,
// Renderer helpers). Every geometry is in a 0…100 SVG user space: the panel draws bars as SVG
// `<rect>` attributes (never `style=`, which the chrome's CSP forbids).

/** One decimal, at least `min` for a non-zero value (so a tiny value is still visible), at most 100. */
function pct(value: number, scale: number, min = 0): number {
  if (!(scale > 0) || !(value > 0)) return 0;
  return Math.max(min, Math.min(100, Math.round((value / scale) * 1000) / 10));
}

/**
 * A metric card's threshold bar: the scale runs from 0 to 1.5 × the `poor` threshold; the
 * good / needs-improvement / poor zones end at `good` and `poor`; the marker is the value (clamped).
 */
export function meterGeometry(metric: VitalMetric, value: number | null): { readonly good: number; readonly poor: number; readonly marker: number | null } {
  const { good, poor } = VITAL_THRESHOLDS[metric];
  const scale = poor * 1.5;
  return { good: pct(good, scale), poor: pct(poor, scale), marker: value === null ? null : Math.min(100, pct(value, scale)) };
}

/** Why a metric has no value (`null` when it has one). */
export function missingVitalText(reading: VitalReading, summary: Pick<SpeedSummary, 'loadedHidden' | 'paintUnavailable'>): string | null {
  if (reading.value !== null) return null;
  if (reading.metric === 'inp') return INP_HINT;
  const paintMetric = reading.metric === 'lcp' || reading.metric === 'fcp' || reading.metric === 'cls';
  if (summary.loadedHidden && paintMetric) return LOADED_HIDDEN_HINT;
  if (summary.paintUnavailable && paintMetric) return WAYLAND_HINT;
  return 'Not reported yet';
}

/** How many of the Core Web Vitals this measurement has a value for. */
export function vitalsMeasured(vitals: readonly VitalReading[]): { readonly measured: number; readonly total: number } {
  const core = vitals.filter((reading) => (CORE_WEB_VITALS as readonly string[]).includes(reading.metric));
  return { measured: core.filter((reading) => reading.value !== null).length, total: CORE_WEB_VITALS.length };
}

/** The verdict in words: "so far" while a vital that could still lower it is not measured. */
export function speedVerdict(summary: Pick<SpeedSummary, 'verdict' | 'vitals'> | null): string {
  if (summary === null) return 'Not measured yet';
  if (summary.verdict === null) return 'Not enough data yet';
  const { measured, total } = vitalsMeasured(summary.vitals);
  return `${VITAL_BAND_LABELS[summary.verdict]}${measured < total && summary.verdict !== 'poor' ? ' so far' : ''}`;
}

const BAND_MARK = { good: 'pass', 'needs-improvement': 'warning', poor: 'error' } as const satisfies Readonly<Record<VitalBand, StatusMarkStatus>>;
export const bandMark = (band: VitalBand | null): StatusMarkStatus => (band === null ? 'unchecked' : BAND_MARK[band]);

/** The verdict's mark: a check only of every Core Web Vital; one that is not good is already so. */
export function speedVerdictMark(summary: Pick<SpeedSummary, 'verdict' | 'vitals'> | null): StatusMarkStatus {
  if (summary === null) return 'unchecked';
  const { measured, total } = vitalsMeasured(summary.vitals);
  return summary.verdict === 'good' && measured < total ? 'unchecked' : bandMark(summary.verdict);
}

export interface LoadMoment {
  readonly id: string;
  readonly label: string;
  readonly ms: number;
  /** Where it sits on the axis, 0…100. */
  readonly x: number;
}

/**
 * The page load on one axis from the start of the navigation: first byte, load, first and largest
 * paint, in the order they happened. Moments that read as the same time are one; `missing` names the
 * ones this measurement does not have.
 */
export function loadTimeline(summary: Pick<SpeedSummary, 'navigation' | 'vitals'>): { readonly moments: readonly LoadMoment[]; readonly missing: readonly string[] } {
  const vital = (metric: VitalMetric) => summary.vitals.find((reading) => reading.metric === metric)?.value ?? null;
  const all = [
    { id: 'ttfb', label: 'First byte', ms: summary.navigation?.ttfb ?? vital('ttfb') },
    { id: 'load', label: 'Load', ms: summary.navigation?.load ?? null },
    { id: 'fcp', label: 'First paint', ms: vital('fcp') },
    { id: 'lcp', label: 'Largest paint', ms: vital('lcp') },
  ];
  const known = all.flatMap((moment) => (moment.ms === null ? [] : [{ ...moment, ms: moment.ms }])).sort((a, b) => a.ms - b.ms);
  const end = Math.max(1, ...known.map((moment) => moment.ms));
  const moments: LoadMoment[] = [];
  for (const moment of known) {
    const last = moments.at(-1);
    if (last && formatMs(last.ms) === formatMs(moment.ms)) {
      const both = last.id === 'fcp' && moment.id === 'lcp' ? 'First and largest paint' : `${last.label}, ${moment.label.toLowerCase()}`;
      moments[moments.length - 1] = { ...last, id: `${last.id}-${moment.id}`, label: both };
    } else moments.push({ ...moment, x: pct(moment.ms, end) });
  }
  return { moments, missing: all.filter((moment) => moment.ms === null).map((moment) => moment.label) };
}

/** What a closed Issues row says: its worst severity counted; with nothing found, how much was measured (`null`: nothing). */
export function speedIssuesAnswer(findings: readonly Finding[], reading: Pick<Reading, 'read'> | null): { readonly text: string; readonly status: 'error' | 'warning' | null } {
  const fixes = findings.filter((finding) => finding.severity !== 'info');
  if (findings.length === 0) return { text: reading === null ? 'Not measured yet' : reading.read === 'full' ? 'None' : 'None in what was measured', status: null };
  if (fixes.length === 0) return { text: `${findings.length} ${findings.length === 1 ? 'notice' : 'notices'}`, status: null };
  return { text: `${fixes.length} to fix`, status: fixes.some((finding) => finding.severity === 'error') ? 'error' : 'warning' };
}

export interface SpeedNote {
  readonly id: 'wayland' | 'soft-navigation' | 'low-resources' | 'buffer-full' | 'iframes';
  readonly text: string;
}

/** The panel's notes about the measurement, most important first. */
export function speedNotes(summary: Pick<SpeedSummary, 'softNavigation' | 'paintUnavailable' | 'resourcesLow' | 'bufferFull'>): SpeedNote[] {
  const notes: SpeedNote[] = [];
  if (summary.paintUnavailable) notes.push({ id: 'wayland', text: WAYLAND_PAINT_NOTE });
  if (summary.softNavigation) notes.push({ id: 'soft-navigation', text: SOFT_NAVIGATION_NOTE });
  if (summary.resourcesLow) notes.push({ id: 'low-resources', text: LOW_RESOURCES_NOTE });
  if (summary.bufferFull) notes.push({ id: 'buffer-full', text: BUFFER_FULL_NOTE });
  notes.push({ id: 'iframes', text: IFRAME_NOTE });
  return notes;
}

export const PHASE_LABELS: Readonly<Record<NavigationPhase, string>> = {
  redirect: 'Redirect',
  dns: 'DNS',
  connect: 'Connect',
  tls: 'TLS',
  request: 'Waiting (TTFB)',
  response: 'Download',
};

export interface WaterfallBar {
  readonly phase: NavigationPhase;
  readonly x: number;
  readonly width: number;
}
export interface WaterfallMarker {
  readonly id: 'dcl' | 'load';
  readonly label: string;
  readonly x: number;
  readonly ms: number;
}

/**
 * The navigation timing row: each phase as a bar on one 0…100 axis that ends at the load event (or,
 * before it, the last milestone or phase), and the DOMContentLoaded and load markers at their real times.
 * A phase is at least `NAVIGATION_PHASE_MIN_WIDTH` wide, so every phase with a duration shows; the next one
 * starts at its real start or where the one before it is drawn to end, whichever is later, and ends at its
 * real end or the minimum past its start, whichever is later. A row pushed past the axis's end is pulled
 * back from there: the last phase ends at 100, each one before it where the next starts. So starts and
 * ends move by up to n × the minimum near short phases and at the axis's end, and a pushed bar can pass a
 * marker; the legend gives each phase's real duration.
 */
export function waterfall(nav: NavigationReport): { readonly end: number; readonly bars: readonly WaterfallBar[]; readonly markers: readonly WaterfallMarker[] } {
  const end = Math.max(nav.load ?? 0, nav.domContentLoaded ?? 0, ...nav.spans.map((s) => s.end), 1);
  const min = NAVIGATION_PHASE_MIN_WIDTH;
  const drawn: { phase: NavigationPhase; x: number; right: number }[] = [];
  let cursor = 0;
  for (const s of nav.spans) {
    const x = Math.max(pct(s.start, end), cursor);
    const right = Math.max(pct(s.end, end), x + min);
    drawn.push({ phase: s.phase, x, right });
    cursor = right;
  }
  let limit = 100;
  for (let i = drawn.length - 1; i >= 0; i--) {
    const bar = drawn[i]!;
    bar.right = Math.min(bar.right, limit);
    bar.x = Math.min(bar.x, bar.right - min);
    limit = bar.x;
  }
  const tenth = (n: number) => Math.round(n * 10) / 10;
  const bars = drawn.map((bar) => ({ phase: bar.phase, x: tenth(bar.x), width: tenth(bar.right - bar.x) }));
  const markers: WaterfallMarker[] = [];
  if (nav.domContentLoaded !== null) markers.push({ id: 'dcl', label: 'DOMContentLoaded', x: pct(nav.domContentLoaded, end), ms: nav.domContentLoaded });
  if (nav.load !== null) markers.push({ id: 'load', label: 'Load', x: pct(nav.load, end), ms: nav.load });
  return { end, bars, markers };
}

/** A bar's width (0…100) for `value` of `max`: at least 1 for a non-zero value. */
export function barWidth(value: number, max: number): number {
  return pct(value, max, 1);
}

/** `part` of `whole` as a whole percentage (`0%` for an empty whole; `<1%` for a small non-zero share). */
export function shareText(part: number, whole: number): string {
  if (!(whole > 0) || !(part > 0)) return '0%';
  const value = (part / whole) * 100;
  return value < 1 ? '<1%' : `${Math.round(value)}%`;
}

/** `bytes` as `of` requests reported them, `unavailable` of which reported none: "+" when some are missing from it. */
export function sizeText(bytes: number, of: number, unavailable: number): string {
  return of > 0 && unavailable >= of ? SIZE_UNAVAILABLE_LABEL : `${formatBytes(bytes)}${unavailable > 0 ? '+' : ''}`;
}

/** The itemised ones of more requests, by name. */
const firstRequests = (itemised: number) => (itemised === 1 ? 'the first request' : `the first ${formatCount(itemised)} requests`);

export interface RequestWords {
  /** Every request seen; "+" when the browser's log missed some. */
  readonly count: string;
  readonly weight: string;
  readonly transfer: string;
  readonly decoded: string;
  /** Of which the largest files are the largest. */
  readonly largest: string;
  readonly hosts: string;
}

/** The requests' totals in words, each with what is missing from it. */
export function requestWords({ requests, largest, thirdParty }: Pick<SpeedSummary, 'requests' | 'largest' | 'thirdParty'>, counted: boolean): RequestWords {
  const missed = counted ? '' : '+';
  const size = (bytes: number) => {
    const text = sizeText(bytes, requests.total, requests.unavailable);
    return text === SIZE_UNAVAILABLE_LABEL || text.endsWith('+') ? text : `${text}${missed}`;
  };
  const itemised = requests.notItemised > 0 ? ` in ${firstRequests(requests.itemised)}` : '';
  return {
    count: `${formatCount(requests.total)}${missed}`,
    weight: size(requests.weight),
    transfer: size(requests.transfer),
    decoded: size(requests.decoded),
    largest: largest.length === 0 ? `No sizes${itemised}` : `${formatCount(largest.length)}${itemised || (counted && requests.unavailable === 0 ? '' : ' with a known size')}`,
    hosts: `${formatCount(thirdParty.hostTotal)}${counted && requests.notItemised === 0 ? '' : '+'}`,
  };
}

/** The requests of one type, or to one host, and their bytes; "+" when some that may be of it are not among the itemised. */
export function rowWords(row: Pick<SpeedSummary['byType'][number], 'requests' | 'weight' | 'unavailable'>, { notItemised }: Pick<SpeedSummary['requests'], 'notItemised'>, counted: boolean): { readonly count: string; readonly weight: string } {
  const missed = counted && notItemised === 0 ? '' : '+';
  const weight = sizeText(row.weight, row.requests, row.unavailable);
  return { count: `${formatCount(row.requests)}${missed}`, weight: weight === SIZE_UNAVAILABLE_LABEL || weight.endsWith('+') ? weight : `${weight}${missed}` };
}

/** Why no file is listed as the largest: only the itemised requests are known one by one. */
export function largestNone(requests: SpeedSummary['requests'], counted = true): string {
  return requests.notItemised > 0 ? `No sizes in ${firstRequests(requests.itemised)}.` : `No request ${counted ? '' : 'seen '}reported a size.`;
}

/** The third parties' share of the itemised requests and of their bytes, and what each is a share of. `bytes`: `null` with no size known. */
export function thirdPartyShare({ requests, byType, thirdParty }: Pick<SpeedSummary, 'requests' | 'byType' | 'thirdParty'>, counted: boolean): { readonly requests: string; readonly ofRequests: string; readonly bytes: string | null; readonly ofBytes: string } {
  const itemised = byType.reduce((sum, type) => sum + type.weight, 0);
  const unsized = byType.reduce((sum, type) => sum + type.unavailable, 0);
  const some = requests.notItemised > 0 ? `of ${firstRequests(requests.itemised)}` : counted ? null : 'of the requests seen';
  return {
    requests: shareText(thirdParty.requests, requests.itemised),
    ofRequests: some ?? 'of requests',
    bytes: unsized >= requests.itemised || itemised === 0 ? null : shareText(thirdParty.weight, itemised),
    ofBytes: unsized > 0 ? 'of the bytes known for them' : some === null ? 'of bytes' : 'of their bytes',
  };
}

/** What the panel shows: the live report for the tab's current URL, else the audit's (taken with it), else none. */
export function shownSpeed(tabUrl: string, live: SpeedResponse | null, audit: SeoAudit): { readonly report: SpeedReport | null; readonly source: 'live' | 'audit' | null } {
  if (live?.status === 'ready' && live.url === tabUrl) return { report: live.report, source: 'live' };
  if (audit.performance) return { report: audit.performance, source: 'audit' };
  return { report: null, source: null };
}

/**
 * The panel's issues: the report's measured findings and the audit's snapshot ones
 * (`SNAPSHOT_PERFORMANCE_RULES`: render-blocking scripts), ranked like every panel's.
 */
export function speedIssues(report: Pick<SpeedReport, 'findings'> | null, audit: Pick<SeoAudit, 'findings'>): Finding[] {
  const fromSnapshot = audit.findings.filter((f) => (SNAPSHOT_PERFORMANCE_RULES as readonly string[]).includes(f.ruleId));
  return rankFindings([...(report?.findings ?? []), ...fromSnapshot]);
}

/** Whether a resource URL may be offered as "Open in new tab": `http(s)` and not cut (a cut URL is another address). */
export function openableResource(url: string, urlCut: boolean): boolean {
  return !urlCut && isWebUrl(url);
}

/** How long ago `at` was, for the live line (`just now`, `5 s ago`, `2 min ago`). */
export function agoText(at: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 2) return 'just now';
  if (seconds < 60) return `${seconds} s ago`;
  return `${Math.round(seconds / 60)} min ago`;
}
