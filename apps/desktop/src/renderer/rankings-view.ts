import type { RetentionMode } from '@app/specs/capture-db.spec';
import { DATA_CHECK_TEXT, DATA_PROVIDER_LABELS } from '@app/specs/data-sources.spec';
import { otherEngineHost } from '@app/specs/rankings-url.spec';
import {
  COMPARE_MOVEMENTS,
  COMPARE_MOVEMENT_LABELS,
  DEFAULT_RANK_RANGE,
  RANKINGS_REFUSAL_MESSAGES,
  RANK_CHANGE_LABELS,
  RANK_HISTORY_NOTE,
  RANK_RANGES,
  RANK_RANGE_LABELS,
  RANK_VIEW_TEXT,
  SERP_FILTER_PARAMS,
  rankHistoryNote,
  rankLabel,
  type CompareMovement,
  type RankOutcome,
  type RankPoint,
  type RankRange,
  type RankRow,
  type RankSeriesCompetitor,
  type RankCsvKind,
  type RankTableRow,
  type RankingsRefusal,
  type ReadingDate,
  type SaveCsvAnswer,
  type SearchParamsShape,
  type SerpComparison,
  type SerpComparisonSide,
  type SerpFeatureType,
  type SerpFilters,
} from '@app/specs/rankings.spec';
import { SERP_RESULT_TYPE_LABELS, type SerpResultType } from '@app/specs/serp-selector-pack.spec';
import { SERP_DEVICE_LABELS, type SerpDevice } from '@app/specs/serp.spec';
import { isWebUrl } from '@app/specs/web-url.spec';
import { linearScale, niceTicks } from './gsc-chart';

// The Rankings and Compare views' pure view model (Phase 10 Task 6; acceptance `rankings.feature.md`,
// The views). Rows, trend geometry, filters, notes, the series, export outcomes and the comparison
// as the components show them. No React, no IPC. Every reading's text (queries, URLs, domains) is
// passed through as data for React to render as text; the trend's SVG `points` are built from
// numbers only.

// ---- Small helpers ------------------------------------------------------------------------------

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null;
/** Keeps the items of a list that are objects (a list from main is checked, but the views never throw). */
const present = <T,>(value: T): value is NonNullable<T> => typeof value === 'object' && value !== null;
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const featureLabel = (type: unknown): string => (typeof type === 'string' && Object.hasOwn(SERP_RESULT_TYPE_LABELS, type) ? SERP_RESULT_TYPE_LABELS[type as SerpResultType] : text(type));

const WHEN = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const WHEN_SECONDS = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' });

/** The "no readings yet" notice: names Check rankings only when it is offered (`shown`: `rankCheckShown()`, L1), else Capture now. */
export const noReadingsText = (shown: boolean): string => (shown ? RANK_VIEW_TEXT.noReadings : RANK_VIEW_TEXT.noReadingsWithoutRankCheck);

const isTime = (at: unknown): at is number => typeof at === 'number' && Number.isFinite(at) && !Number.isNaN(new Date(at).getTime());

/** Whether two of these times would read the same without their seconds. */
function sharesMinute(times: readonly unknown[]): boolean {
  const shown = times.filter(isTime).map((at) => WHEN.format(at));
  return new Set(shown).size < shown.length;
}

/** A reading's time as the views show it (`—` for a time that is not a date), with its `seconds` where a list needs them. */
export function formatWhen(at: number, seconds = false): string {
  return isTime(at) ? (seconds ? WHEN_SECONDS : WHEN).format(at) : RANK_VIEW_TEXT.none;
}

/** Two readings' times as one range, the earlier first (seconds when they share a minute). */
export function formatWhenRange(a: number, b: number): string {
  if (!isTime(a) || !isTime(b)) return `${formatWhen(a)} – ${formatWhen(b)}`;
  return (sharesMinute([a, b]) ? WHEN_SECONDS : WHEN).formatRange(Math.min(a, b), Math.max(a, b));
}

/** "Also in Featured snippet, AI overview" for a point's `alsoIn` (empty with none). */
function alsoInText(alsoIn: unknown): string {
  if (!Array.isArray(alsoIn) || alsoIn.length === 0) return '';
  return `${RANK_VIEW_TEXT.alsoIn} ${alsoIn.map(featureLabel).filter((label) => label !== '').join(', ')}`;
}

/** The search's result page when it may be opened (`http(s)` only), else `null`: its canonical URL, which leaves filters out, with the recorded ones its engine has. */
export function resultPageUrl(params: Pick<SearchParamsShape, 'url' | 'engine'> | null | undefined, filters: SerpFilters): string | null {
  const url = isObject(params) ? params.url : undefined;
  if (!isObject(params) || typeof url !== 'string' || !isWebUrl(url)) return null;
  const engine: unknown = params.engine;
  const names: readonly string[] = typeof engine === 'string' && Object.hasOwn(SERP_FILTER_PARAMS, engine) ? SERP_FILTER_PARAMS[engine as keyof typeof SERP_FILTER_PARAMS] : [];
  const recorded = names.flatMap((name) => {
    const value: unknown = isObject(filters) && Object.hasOwn(filters, name) ? filters[name] : undefined;
    return typeof value === 'string' && value !== '' ? [[name, value] as const] : [];
  });
  if (recorded.length === 0) return url;
  const page = new URL(url);
  for (const [name, value] of recorded) page.searchParams.set(name, value);
  return page.href;
}

const deviceText = (device: unknown): string => (typeof device === 'string' && Object.hasOwn(SERP_DEVICE_LABELS, device) ? SERP_DEVICE_LABELS[device as SerpDevice] : text(device));

/** How a reading's place was asked for (`location.via`), as a search's label says it. */
const LOCATION_VIA: Readonly<Record<string, string>> = { proxy: 'proxy', uule: 'the search address', api: 'API' };

/** Where a search was made from, when it says ("from Berlin via API"). */
function locationText(location: unknown): string {
  if (!isObject(location) || text(location.label) === '') return '';
  const via = text(location.via);
  return `from ${text(location.label)}${Object.hasOwn(LOCATION_VIA, via) ? ` via ${LOCATION_VIA[via]}` : ''}`;
}

/** A search's settings, short: the engine's host when it is not the usual one, country, language, device, page (past the first) and place ("DE", "en", "desktop", "page 2"). */
const searchSettings = (params: SearchParamsShape): string[] =>
  [
    otherEngineHost({ engine: text(params.engine), url: text(params.url) }) ?? '',
    typeof params.gl === 'string' ? params.gl.toUpperCase() : '',
    text(params.hl),
    deviceText(params.device).toLowerCase(),
    typeof params.page === 'number' && params.page > 1 ? `page ${params.page}` : '',
    locationText(params.location),
  ].filter((part) => part !== '');

/** A search's filters as they are in its address, by name ("num=20", "tbs=qdr:w"). */
const filterTexts = (filters: unknown): string[] =>
  Object.entries(isObject(filters) ? filters : {})
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([name, value]) => `${name}=${value}`);

/** A search in a line, with everything that makes it one of its own (`“green tea” on Google (DE, en, desktop, tbs=qdr:w)`). */
export function searchSummary(params: SearchParamsShape, filters: SerpFilters): string {
  const settings = [...searchSettings(params), ...filterTexts(filters)];
  return `“${text(params.query)}” on ${text(params.engineLabel)}${settings.length > 0 ? ` (${settings.join(', ')})` : ''}`;
}

// ---- The table ----------------------------------------------------------------------------------

/** How a row's change reads at a glance. */
export type ChangeDirection = 'up' | 'down' | 'same' | 'new' | 'lost' | 'none';

function directionOf(change: RankRow['change']): ChangeDirection {
  if (change === 'new' || change === 'lost') return change;
  if (typeof change !== 'number' || !Number.isFinite(change)) return 'none';
  return change > 0 ? 'up' : change < 0 ? 'down' : 'same';
}

/** A change in words ("Up 2", "Down 1", "Same", "New", "Lost"; empty with none): which way is better is never colour alone. */
function changeText(change: RankRow['change']): string {
  const direction = directionOf(change);
  return direction === 'none' ? '' : RANK_CHANGE_LABELS[direction].replace('{n}', String(Math.abs(Number(change))));
}

/** One table row as the view shows it (columns `RANK_TABLE_COLUMNS`, then the competitors). */
export interface RankRowView {
  readonly key: string;
  readonly search: string;
  /** The engine and the search's settings: "Google, DE, en, desktop", then its page (past the first) and place. */
  readonly detail: string;
  readonly filters: string;
  readonly tags: readonly string[];
  readonly position: string;
  /** The latest point's outcome (`none`: no reading). */
  readonly outcome: RankOutcome | 'none';
  readonly change: string;
  readonly direction: ChangeDirection;
  readonly best: string;
  readonly lastChecked: string;
  readonly competitors: readonly { readonly host: string; readonly position: string }[];
  readonly alsoIn: string;
  /** `RANK_VIEW_TEXT.capped` when main read only the newest of the range's readings; else `null`. */
  readonly capped: string | null;
  /** The result page "Open this result page" loads, with the row's filters (`null`: not `http(s)`). */
  readonly url: string | null;
  /** Where the latest point came from (`rankSourceLabel`; empty with no reading). */
  readonly source: string;
}

/**
 * Where a point came from, as the views say it (Phase 12 Task 4; `projects.feature.md`, Checking
 * searches via a data API): "Tab capture", or "<Vendor> API" for a SERP API reading ("Data API" when
 * the reading names no vendor frost knows). Empty for no point.
 */
export function rankSourceLabel(point: Pick<RankPoint, 'source' | 'provider'> | null): string {
  if (point === null) return '';
  if (point.source !== 'serp-api') return DATA_CHECK_TEXT.sourceCapture;
  const provider = point.provider;
  return provider !== undefined && Object.hasOwn(DATA_PROVIDER_LABELS, provider) ? DATA_CHECK_TEXT.sourceApi(DATA_PROVIDER_LABELS[provider]) : DATA_CHECK_TEXT.sourceApiUnknown;
}

/** A rank table row as the view shows it; `competitors` are the project's competitor domains, in its order. */
export function rankRowView(row: RankTableRow, competitors: readonly string[]): RankRowView {
  const { params, latest } = row;
  return {
    key: row.searchKey,
    search: text(params.query),
    detail: [text(params.engineLabel), ...searchSettings(params)].filter((part) => part !== '').join(', '),
    filters: filterTexts(row.filters).join(' '),
    tags: row.saved?.tags ?? [],
    position: rankLabel(latest),
    outcome: latest?.outcome ?? 'none',
    change: changeText(row.change),
    direction: directionOf(row.change),
    best: typeof row.best === 'number' ? String(row.best) : RANK_VIEW_TEXT.none,
    lastChecked: latest ? formatWhen(latest.at) : RANK_VIEW_TEXT.noReading,
    competitors: competitors.map((host) => {
      const point = isObject(row.competitors) ? row.competitors[host] : undefined;
      return { host, position: point ? rankLabel(point) : RANK_VIEW_TEXT.none };
    }),
    alsoIn: latest ? alsoInText(latest.alsoIn) : '',
    capped: row.capped === true ? RANK_VIEW_TEXT.capped : null,
    url: resultPageUrl(params, row.filters),
    source: rankSourceLabel(latest),
  };
}

/** Which notices the table shows: no site set, and no reading in any row. */
export function emptyStates(answer: { readonly site: unknown; readonly rows: readonly Pick<RankRow, 'latest'>[] }): ('no-site' | 'no-readings')[] {
  const states: ('no-site' | 'no-readings')[] = [];
  if (answer.site === null) states.push('no-site');
  if (!answer.rows.some((row) => row.latest !== null)) states.push('no-readings');
  return states;
}

/** The history note (Decision 15): the horizon when the project keeps limited history, and whose view a position is, always. */
export function historyNote(retention: { readonly mode: RetentionMode; readonly value: number | null }): { readonly limited: boolean; readonly text: string } {
  const limited = retention.mode === 'versions' || retention.mode === 'days';
  return { limited, text: limited ? rankHistoryNote(retention) : RANK_HISTORY_NOTE.profile };
}

// ---- Filters ------------------------------------------------------------------------------------

/** The view's range and tag (`null`: all searches). */
export interface RankFilter {
  readonly range: RankRange;
  readonly tag: string | null;
}

/** The range filter's options. */
export function rangeOptions(): { readonly value: RankRange; readonly label: string }[] {
  return RANK_RANGES.map((range) => ({ value: range, label: RANK_RANGE_LABELS[range] }));
}

/** The tag filter's options: all searches, then the project's tags. */
export function tagOptions(tags: readonly string[]): { readonly value: string; readonly label: string }[] {
  return [{ value: '', label: RANK_VIEW_TEXT.allTags }, ...tags.map((tag) => ({ value: tag, label: tag }))];
}

/** `rankings.table`'s input: a known range (else the default) and the tag only while the project has it. */
export function rankTableInput(projectId: string, filter: RankFilter, knownTags: readonly string[]): { projectId: string; range: RankRange; tag?: string } {
  const range = (RANK_RANGES as readonly string[]).includes(filter.range) ? filter.range : DEFAULT_RANK_RANGE;
  const tag = filter.tag !== null && filter.tag !== '' && knownTags.includes(filter.tag) ? filter.tag : null;
  return tag === null ? { projectId, range } : { projectId, range, tag };
}

/** The rows shown for a tag (`null`: all): only saved searches carrying it. */
export function rowsForTag<T extends Pick<RankRow, 'saved'>>(rows: readonly T[], tag: string | null): T[] {
  return tag === null || tag === '' ? [...rows] : rows.filter((row) => row.saved !== null && row.saved.tags.includes(tag));
}

// ---- The trend ----------------------------------------------------------------------------------

/** The trend's box, in SVG user units. */
export const TREND_GEOMETRY = { width: 52, height: 22, pad: 3 } as const;

export interface TrendModel {
  readonly width: number;
  readonly height: number;
  /** No position to draw. */
  readonly empty: boolean;
  /** `points` of each run of two or more consecutive positions (`x,y x,y …`, numbers only). */
  readonly segments: readonly string[];
  /** Positions with no positioned neighbour. */
  readonly dots: readonly { readonly x: number; readonly y: number }[];
  /** The SVG's accessible name, from numbers only. */
  readonly label: string;
}

const round = (value: number): number => Math.round(value * 10) / 10;

/** A list position a chart may draw (whole, 1 or more); `null`: none in that reading. */
const drawable = (position: unknown): number | null => (typeof position === 'number' && Number.isInteger(position) && position >= 1 ? position : null);
const sitePosition = (point: unknown): number | null => (isObject(point) && point.outcome === 'ranked' ? drawable(point.position) : null);

interface At {
  readonly x: number;
  readonly y: number;
}

/** A line's runs of consecutive positions: two or more a segment (`x,y x,y …`), a lone one a dot. A `null` breaks the line. */
function runsOf(line: readonly (At | null)[]): { segments: string[]; dots: At[] } {
  const segments: string[] = [];
  const dots: At[] = [];
  let run: At[] = [];
  for (const at of [...line, null]) {
    if (at !== null) {
      run.push(at);
      continue;
    }
    if (run.length === 1) dots.push(run[0]!);
    else if (run.length > 1) segments.push(run.map(({ x, y }) => `${x},${y}`).join(' '));
    run = [];
  }
  return { segments, dots };
}

/**
 * The trend line of a series (oldest first): x by the point's index among all points (so a reading
 * without a position leaves a gap), y by its position, best at the top. Only `ranked` points with a
 * whole positive position count; nothing of a reading's text is read.
 */
export function trendPoints(points: readonly RankPoint[], geometry: { readonly width: number; readonly height: number; readonly pad: number } = TREND_GEOMETRY): TrendModel {
  const { width, height, pad } = geometry;
  const list = Array.isArray(points) ? points : [];
  const positions = list.map(sitePosition);
  const ranked = positions.filter((position): position is number => position !== null);
  if (ranked.length === 0) return { width, height, empty: true, segments: [], dots: [], label: 'No positions in this range.' };
  const min = Math.min(...ranked);
  const max = Math.max(...ranked);
  const n = positions.length;
  const xOf = (index: number) => round(n === 1 ? width / 2 : pad + (index * (width - 2 * pad)) / (n - 1));
  const yOf = (position: number) => round(max === min ? height / 2 : pad + ((position - min) * (height - 2 * pad)) / (max - min));
  const { segments, dots } = runsOf(positions.map((position, index) => (position === null ? null : { x: xOf(index), y: yOf(position) })));
  return { width, height, empty: false, segments, dots, label: `${ranked.length} ${ranked.length === 1 ? 'position' : 'positions'} over ${n} ${n === 1 ? 'reading' : 'readings'}; best ${min}, worst ${max}.` };
}

// ---- The position chart ------------------------------------------------------------------------

/** The chart's fixed sizes, in SVG user units (its width is the box it is drawn in). */
export const CHART_GEOMETRY = { minWidth: 240, axis: 28, pad: 12, plot: 104, foot: 24, label: 160, labelShare: 0.36, labelHeight: 34, maxYTicks: 5, maxMarks: 60, timeLine: 16, timeGap: 12, timeChar: 6.5 } as const;

/** A time label's width at most, in SVG user units: its text cannot be measured before it is drawn (a CJK sign is about twice a digit). */
const textWidth = (label: string): number => [...label].reduce((sum, sign) => sum + (sign.codePointAt(0)! >= 0x2e80 ? 2 : 1) * CHART_GEOMETRY.timeChar, 0);

export interface ChartLine {
  readonly role: 'site' | 'competitor';
  readonly host: string;
  readonly segments: readonly string[];
  /** Each position's mark; only the lone ones (no line through them) past `maxMarks` readings. */
  readonly dots: readonly At[];
  /** Whose the line is and its last position: "Your site, 2". */
  readonly caption: string;
  /** The top of its label, moved apart from the others'. */
  readonly labelY: number;
}

export interface PositionChartModel {
  readonly width: number;
  readonly height: number;
  /** The plot's edges: where the grid lines start and end. */
  readonly left: number;
  readonly right: number;
  /** The label column: where it starts and its width. */
  readonly labelX: number;
  readonly labelWidth: number;
  readonly yTicks: readonly { readonly position: number; readonly y: number }[];
  /** The first and the last reading's time (one when they are the same), on two lines where one does not hold both. */
  readonly times: readonly { readonly x: number; readonly y: number; readonly label: string; readonly anchor: 'start' | 'middle' | 'end' }[];
  readonly lines: readonly ChartLine[];
  /** The SVG's accessible name: every line in words. */
  readonly label: string;
}

/**
 * A search's positions over time (oldest first), 1 at the top: the site's (named `siteHost`) and each
 * competitor's in those same readings. Coordinates come from numbers only. A reading without a position
 * breaks its line; a line nobody has a position on is left out; `null` with nothing at all to draw.
 */
export function positionChart(points: readonly RankPoint[], competitors: readonly RankSeriesCompetitor[], siteHost: string | null, boxWidth: number): PositionChartModel | null {
  const g = CHART_GEOMETRY;
  const readings = points.filter((point) => present(point) && isTime(point.at));
  const series = [
    { role: 'site' as const, host: siteHost ?? RANK_VIEW_TEXT.siteRole, positions: points.map(sitePosition) },
    ...competitors.filter(present).map(({ host, positions }) => ({ role: 'competitor' as const, host: text(host), positions: points.map((_, index) => drawable(positions[index])) })),
  ]
    .map((line) => ({ ...line, positions: line.positions.filter((_, index) => present(points[index]) && isTime(points[index]?.at)) }))
    .filter((line) => line.positions.some((position) => position !== null));
  if (series.length === 0) return null;

  const width = Math.max(g.minWidth, Math.round(Number.isFinite(boxWidth) ? boxWidth : 0));
  const labelWidth = Math.min(g.label, Math.round(width * g.labelShare));
  const [left, right] = [g.axis, width - labelWidth - g.pad];
  const times = readings.map((point) => point.at);
  const [first, last] = [Math.min(...times), Math.max(...times)];
  const seconds = sharesMinute([first, last]);
  const [firstLabel, lastLabel] = [formatWhen(first, seconds), formatWhen(last, seconds)];
  // Both under the plot only where both fit; else the last one's line is under the first's.
  const stacked = first !== last && textWidth(firstLabel) + textWidth(lastLabel) + g.timeGap > right - left;
  const foot = stacked ? g.foot + g.timeLine : g.foot;
  const height = Math.max(g.plot + 2 * g.pad, series.length * g.labelHeight) + foot;
  const bottom = height - foot - g.pad;

  const worst = Math.max(2, ...series.flatMap((line) => line.positions.filter((position) => position !== null)));
  const ticks = [...new Set(niceTicks(0, worst, g.maxYTicks, 1).map((tick) => Math.max(1, tick)))];
  const yOf = linearScale(1, Math.max(worst, ticks.at(-1)!), g.pad, bottom);
  // Marks keep clear of the plot's edges.
  const xOf = linearScale(first, last, left + g.pad, right - g.pad);

  const drawn = series.map((line) => {
    const at = line.positions.map((position, index) => (position === null ? null : { x: round(xOf(times[index]!)), y: round(yOf(position)) }));
    const { segments, dots } = runsOf(at);
    const known = line.positions.filter((position) => position !== null);
    const lastKnown = known.at(-1)!;
    const role = line.role === 'site' ? RANK_VIEW_TEXT.siteRole : RANK_VIEW_TEXT.competitorRole;
    return {
      role: line.role,
      host: line.host,
      segments,
      dots: at.length <= g.maxMarks ? at.filter((mark) => mark !== null) : dots,
      caption: line.positions.at(-1) === null ? `${role}, last at ${lastKnown}` : `${role}, ${lastKnown}`,
      wanted: yOf(lastKnown) - g.labelHeight / 2,
      words: `${line.host} (${role.toLowerCase()}): ${known.length === 1 ? `position ${lastKnown} in one reading` : `from ${known[0]} to ${lastKnown}, best ${Math.min(...known)}, worst ${Math.max(...known)}`}`,
    };
  });

  // The labels, top to bottom: each below the one above it, then the pile moved up from the foot.
  const labelY = new Map<object, number>();
  const order = [...drawn].sort((a, b) => a.wanted - b.wanted);
  let floor = 0;
  for (const line of order) {
    labelY.set(line, Math.max(floor, line.wanted));
    floor = labelY.get(line)! + g.labelHeight;
  }
  let ceiling = height - foot;
  for (const line of order.reverse()) {
    labelY.set(line, Math.min(ceiling - g.labelHeight, labelY.get(line)!));
    ceiling = labelY.get(line)!;
  }

  const timeY = height - g.foot / 3;
  return {
    width,
    height,
    left,
    right,
    labelX: right + g.pad,
    labelWidth,
    yTicks: ticks.map((position) => ({ position, y: round(yOf(position)) })),
    times:
      first === last
        ? [{ x: round(xOf(first)), y: timeY, label: formatWhen(first), anchor: 'middle' }]
        : [
            { x: left, y: stacked ? timeY - g.timeLine : timeY, label: firstLabel, anchor: 'start' },
            // At the plot's end, or further right when it would start before the drawing does.
            { x: Math.max(right, Math.min(width, Math.ceil(textWidth(lastLabel)))), y: timeY, label: lastLabel, anchor: 'end' },
          ],
    lines: drawn.map(({ wanted: _wanted, words: _words, ...line }, index) => ({ ...line, labelY: round(labelY.get(drawn[index]!)!) })),
    label: `${RANK_VIEW_TEXT.positionOverTime}, 1 at the top, over ${times.length} ${times.length === 1 ? 'reading' : 'readings'}. ${drawn.map((line) => line.words).join('. ')}.`,
  };
}

// ---- The series ---------------------------------------------------------------------------------

export interface SeriesRowView {
  readonly readingId: string;
  readonly when: string;
  readonly position: string;
  /** The site's result URL as text (`—` with none). */
  readonly url: string;
  readonly alsoIn: string;
  /** Where the point came from (`rankSourceLabel`). */
  readonly source: string;
}

/** A search's points as the series lists them: newest first, with date (seconds when two share a minute), position and URL. */
export function seriesRows(points: readonly RankPoint[]): SeriesRowView[] {
  const seconds = sharesMinute(points.filter(present).map((point) => point.at));
  return [...points]
    .filter(present)
    .reverse()
    .map((point) => ({ readingId: point.readingId, when: formatWhen(point.at, seconds), position: rankLabel(point), url: typeof point.url === 'string' && point.url !== '' ? point.url : RANK_VIEW_TEXT.none, alsoIn: alsoInText(point.alsoIn), source: rankSourceLabel(point) }));
}

// ---- Refusals and export ------------------------------------------------------------------------

/** A rankings answer's refusal in words; `null` when it answered. An IPC failure (`null`) reads as `store-failed`. */
export function rankingsRefusalText(answer: { readonly status: string; readonly reason?: unknown } | null): string | null {
  if (answer === null) return RANKINGS_REFUSAL_MESSAGES['store-failed'];
  if (answer.status !== 'refused') return null;
  const { reason } = answer;
  return typeof reason === 'string' && Object.hasOwn(RANKINGS_REFUSAL_MESSAGES, reason) ? RANKINGS_REFUSAL_MESSAGES[reason as RankingsRefusal] : RANKINGS_REFUSAL_MESSAGES['store-failed'];
}

/** What an export leaves out, said before it is made: readings of the range past what was read. */
export function exportNote(kind: RankCsvKind, rows: readonly Pick<RankTableRow, 'capped'>[]): string | null {
  return kind === 'history' && rows.some((row) => row.capped) ? RANK_VIEW_TEXT.exportCapped : null;
}

/** What Copy CSV did. */
export function copyCsvText(rows: number | null): string {
  return typeof rows === 'number' ? RANK_VIEW_TEXT.copied.replace('{n}', String(rows)) : RANK_VIEW_TEXT.notCopied;
}

/** What Save CSV… did. */
export function saveCsvText(answer: SaveCsvAnswer | null): string {
  if (answer === null) return RANKINGS_REFUSAL_MESSAGES['store-failed'];
  if (answer.status === 'saved') return RANK_VIEW_TEXT.saved.replace('{n}', String(answer.rows));
  if (answer.status === 'cancelled') return RANK_VIEW_TEXT.saveCancelled;
  return rankingsRefusalText(answer) ?? RANKINGS_REFUSAL_MESSAGES['store-failed'];
}

// ---- Compare ------------------------------------------------------------------------------------

export interface CompareRowView {
  readonly domain: string;
  readonly a: string;
  readonly b: string;
  readonly movement: CompareMovement;
  readonly movementLabel: string;
  readonly role: 'site' | 'competitor' | null;
  readonly roleLabel: string;
}

function movementLabel(movement: CompareMovement, change: number | null): string {
  const label = COMPARE_MOVEMENT_LABELS[movement] ?? '';
  return label.includes('{n}') ? (typeof change === 'number' && Number.isFinite(change) ? label.replace('{n}', String(Math.abs(change))) : label.replace(' {n}', '')) : label;
}

/** What a comparison leaves unknown, by side: a page frost could not read, read only the first organic results of, could not tell the site of some of them, or did not read to its end. `names`: how the view names the sides. */
export function compareGaps(comparison: SerpComparison, names: { readonly a: string; readonly b: string }): { readonly side: 'a' | 'b'; readonly text: string }[] {
  return (['a', 'b'] as const).flatMap((side) => {
    const { status, complete, featuresComplete, organicRead, organicUnnamed } = comparison[side];
    const said = [];
    if (status === 'unreadable') said.push(RANK_VIEW_TEXT.compareUnreadable);
    else {
      if (!complete) said.push(RANK_VIEW_TEXT.compareCut.replace('{n}', String(organicRead)));
      if (organicUnnamed > 0) said.push(RANK_VIEW_TEXT.compareUnnamed.replace('{n}', String(organicUnnamed)).replace('{total}', String(organicRead)));
      if (!featuresComplete) said.push(RANK_VIEW_TEXT.compareFeaturesCut);
    }
    return said.map((text) => ({ side, text: text.replace('{side}', names[side]) }));
  });
}

/** What a side says of something it does not have: absent (`absent`) only where it would have been read (`read`). */
const missingFrom = (side: SerpComparisonSide, read: boolean, absent: string): string => (side.status === 'unreadable' ? RANK_VIEW_TEXT.unreadable : read ? absent : RANK_VIEW_TEXT.unknown);

/** Whose the site's row is: the exact site's, unless its positions are another host's of the same domain. */
function siteRoleLabel(row: SerpComparison['rows'][number], site: SerpComparison['site']): string {
  const same = (place: SerpComparison['rows'][number]['a'], point: RankPoint | undefined) => (place?.position ?? null) === (point?.position ?? null);
  return site === null || (same(row.a, site.a) && same(row.b, site.b)) ? RANK_VIEW_TEXT.siteRole : RANK_VIEW_TEXT.siteDomainRole;
}

/** The comparison's domains as the Compare view lists them: the site's first, the rest as main answers them. */
export function compareViewRows(comparison: SerpComparison): CompareRowView[] {
  const rows = Array.isArray(comparison.rows) ? comparison.rows : [];
  const listed = rows.filter(present);
  return [...listed.filter((row) => row.role === 'site'), ...listed.filter((row) => row.role !== 'site')].map((row) => ({
    domain: row.domain,
    a: row.a ? String(row.a.position) : missingFrom(comparison.a, comparison.a.complete, RANK_VIEW_TEXT.none),
    b: row.b ? String(row.b.position) : missingFrom(comparison.b, comparison.b.complete, RANK_VIEW_TEXT.none),
    movement: row.movement,
    movementLabel: movementLabel(row.movement, row.change),
    role: row.role,
    roleLabel: row.role === 'site' ? siteRoleLabel(row, comparison.site) : row.role === 'competitor' ? RANK_VIEW_TEXT.competitorRole : '',
  }));
}

/** Why a comparison lists no domains: neither page had an organic result, or none that was read says whose it is; `null` when it is not known (the gaps say why). */
export function compareEmptyText({ a, b }: Pick<SerpComparison, 'a' | 'b'>): string | null {
  if (a.organicRead + b.organicRead > 0) return RANK_VIEW_TEXT.compareNoDomains;
  return a.complete && b.complete ? RANK_VIEW_TEXT.compareNoResults : null;
}

/** The movements a result has, in `COMPARE_MOVEMENTS` order, with how many of its domains made each. */
export function movementCounts(rows: readonly Pick<CompareRowView, 'movement'>[]): { readonly movement: CompareMovement; readonly label: string; readonly count: number }[] {
  return COMPARE_MOVEMENTS.map((movement) => ({ movement, label: movementLabel(movement, null), count: rows.filter((row) => row.movement === movement).length })).filter(({ count }) => count > 0);
}

/** The SERP features on either side, with whether each side has it. */
export function compareFeatureRows(comparison: SerpComparison): { readonly type: SerpFeatureType; readonly label: string; readonly a: string; readonly b: string }[] {
  const features = Array.isArray(comparison.features) ? comparison.features : [];
  return features.filter(present).map((feature) => ({ type: feature.type, label: featureLabel(feature.type), a: feature.a ? RANK_VIEW_TEXT.present : missingFrom(comparison.a, feature.a === false, RANK_VIEW_TEXT.absent), b: feature.b ? RANK_VIEW_TEXT.present : missingFrom(comparison.b, feature.b === false, RANK_VIEW_TEXT.absent) }));
}

/** Whether a feature is unknown on a page that was read to its end: only its source never looks for it. */
export function featureNotReported(comparison: SerpComparison): boolean {
  const features = Array.isArray(comparison.features) ? comparison.features.filter(present) : [];
  return (['a', 'b'] as const).some((side) => comparison[side].featuresComplete && features.some((feature) => feature[side] === null));
}

/** One side's heading: its search, its date and whether it was read. */
export function compareSideLabel(side: SerpComparisonSide): { readonly search: string; readonly when: string; readonly status: 'ready' | 'unreadable' } {
  return { search: side.params ? searchSummary(side.params, side.filters) : RANK_VIEW_TEXT.unreadable, when: formatWhen(side.at), status: side.status };
}

/** A search's readings as the date picker lists them (newest first, as main answers; seconds when two share a minute). */
export function readingDateOptions(dates: readonly ReadingDate[]): { readonly value: string; readonly label: string }[] {
  const seconds = sharesMinute(dates.map((date) => date.at));
  return dates.map((date) => ({ value: date.readingId, label: date.status === 'unreadable' ? `${formatWhen(date.at, seconds)} (${RANK_VIEW_TEXT.unreadableDate})` : formatWhen(date.at, seconds) }));
}

/** The pickers' first choice for one search: A the second-newest reading, B the newest. */
export function defaultComparePicks(dates: readonly ReadingDate[]): { readonly a: string | null; readonly b: string | null } {
  const newest = dates[0]?.readingId ?? null;
  return { a: dates[1]?.readingId ?? newest, b: newest };
}

/** Two readings of one search, the earlier first (Before is always the earlier), whichever way round they were picked. */
export function inTimeOrder(a: string, b: string, dates: readonly ReadingDate[]): { readonly a: string; readonly b: string } {
  const at = (id: string) => dates.find((date) => date.readingId === id)?.at ?? 0;
  return at(a) > at(b) ? { a: b, b: a } : { a, b };
}

/** Why Compare cannot run yet (`null`: it can). */
export function compareProblem(a: string | null, b: string | null): string | null {
  if (a === null || b === null || a === '' || b === '') return RANK_VIEW_TEXT.compareNeedsTwo;
  return a === b ? RANK_VIEW_TEXT.compareSame : null;
}
