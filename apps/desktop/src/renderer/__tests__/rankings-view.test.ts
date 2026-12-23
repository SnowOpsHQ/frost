// Spec: specs/rankings.spec.ts (RANK_TABLE_COLUMNS, RANK_RANGES, RANK_RANGE_LABELS, DEFAULT_RANK_RANGE,
// RANK_VIEW_TEXT, COMPARE_MOVEMENT_LABELS, RANKINGS_REFUSAL_MESSAGES, rankLabel, RANK_CHANGE_LABELS,
// compareHeadline, RANK_HISTORY_NOTE, rankHistoryNote)
// Acceptance: specs/rankings.feature.md (The views; scenarios rank-row-view, trend-points-from-numbers,
// position-chart-from-readings, seconds-when-two-share-a-minute, compare-headline-from-two-points, range-and-tag-filter, history-note-follows-retention, compare-view-rows)
import { describe, expect, test } from 'vitest';
import {
  COMPARE_MOVEMENT_LABELS,
  DEFAULT_RANK_RANGE,
  RANKINGS_REFUSAL_MESSAGES,
  RANK_HISTORY_NOTE,
  RANK_RANGES,
  RANK_RANGE_LABELS,
  RANK_VIEW_TEXT,
  compareHeadline,
  rankHistoryNote,
  type RankPoint,
  type RankTableRow,
  type ReadingDate,
  type SearchParamsShape,
  type SerpComparison,
  type SerpComparisonSide,
} from '@app/specs/rankings.spec';
import { serpFiltersOf } from '@app/specs/rankings-url.spec';
import { SERP_RESULT_TYPE_LABELS } from '@app/specs/serp-selector-pack.spec';
import {
  CHART_GEOMETRY,
  compareEmptyText,
  compareFeatureRows,
  compareGaps,
  compareProblem,
  compareSideLabel,
  compareViewRows,
  copyCsvText,
  defaultComparePicks,
  exportNote,
  featureNotReported,
  emptyStates,
  formatWhen,
  formatWhenRange,
  historyNote,
  inTimeOrder,
  movementCounts,
  noReadingsText,
  positionChart,
  rangeOptions,
  rankRowView,
  rankTableInput,
  rankingsRefusalText,
  readingDateOptions,
  resultPageUrl,
  rowsForTag,
  saveCsvText,
  rankSourceLabel,
  searchSummary,
  seriesRows,
  tagOptions,
  trendPoints,
} from '../rankings-view';

const P1 = '01920000-0000-7000-8000-0000000000a1';
const KEY = 'a'.repeat(64);
const HOSTILE = '"><script>alert(1)</script>';

const params = (changes: Partial<SearchParamsShape> = {}): SearchParamsShape => ({
  engine: 'google',
  engineLabel: 'Google',
  query: 'green tea',
  gl: 'de',
  hl: 'en',
  device: 'desktop',
  page: 1,
  offset: null,
  url: 'https://www.google.com/search?q=green+tea&gl=de&hl=en',
  ...changes,
});

const point = (changes: Partial<RankPoint> = {}): RankPoint => ({ readingId: P1, at: Date.UTC(2026, 9, 1, 12), outcome: 'ranked', position: 3, url: 'https://example.com/a', organicRead: 10, page: 1, alsoIn: [], ...changes });

const row = (changes: Partial<RankTableRow> = {}): RankTableRow => ({
  searchKey: KEY,
  params: params(),
  filters: {},
  saved: { id: P1, tags: ['brand'] },
  latest: point(),
  previous: point({ position: 5 }),
  change: 2,
  best: 2,
  points: [point({ position: 5 }), point()],
  competitors: {},
  capped: false,
  ...changes,
});

describe('rankings view', () => {
  test('rank-row-view', () => {
    const view = rankRowView(row({ filters: { tbs: 'qdr:w', num: '20' }, competitors: { 'rival.com': point({ position: 1 }), 'other.org': null } }), ['other.org', 'rival.com']);
    expect(view.key).toBe(KEY);
    expect(view.search).toBe('green tea');
    expect(view.detail).toBe('Google, DE, en, desktop');
    expect(view.filters).toBe('num=20 tbs=qdr:w');
    expect(view.tags).toEqual(['brand']);
    expect(view.position).toBe('3');
    expect(view.outcome).toBe('ranked');
    expect(view.change).toBe('Up 2');
    expect(view.direction).toBe('up');
    expect(view.best).toBe('2');
    expect(view.lastChecked).toBe(formatWhen(Date.UTC(2026, 9, 1, 12)));
    // Competitors in the project's order; one with no reading is a dash.
    expect(view.competitors).toEqual([
      { host: 'other.org', position: RANK_VIEW_TEXT.none },
      { host: 'rival.com', position: '1' },
    ]);
    expect(view.capped).toBeNull();
    expect(view.alsoIn).toBe('');
    expect(view.url).toBe('https://www.google.com/search?q=green+tea&gl=de&hl=en&tbs=qdr%3Aw&num=20');

    // Each outcome's label, as `rankLabel` says it.
    expect(rankRowView(row({ latest: point({ outcome: 'not-found', position: null, organicRead: 10 }), change: 'lost' }), []).position).toBe('> 10');
    expect(rankRowView(row({ latest: point({ outcome: 'not-found', position: null, organicRead: 8, page: 2 }) }), []).position).toBe('p2 · > 8');
    expect(rankRowView(row({ latest: point({ page: 2 }) }), []).position).toBe('p2 · 3');
    expect(rankRowView(row({ latest: point({ outcome: 'unknown', position: null }) }), []).position).toBe('Unknown');
    expect(rankRowView(row({ latest: point({ outcome: 'unreadable', position: null }) }), []).position).toBe('Unreadable');
    expect(rankRowView(row({ latest: point({ outcome: 'no-site', position: null }) }), []).position).toBe('No site set');
    // Change text and direction.
    const changeOf = (change: RankTableRow['change']) => {
      const shown = rankRowView(row({ change }), []);
      return [shown.change, shown.direction];
    };
    expect(changeOf(-3)).toEqual(['Down 3', 'down']);
    expect(changeOf(0)).toEqual(['Same', 'same']);
    expect(changeOf('new')).toEqual(['New', 'new']);
    expect(changeOf('lost')).toEqual(['Lost', 'lost']);
    expect(changeOf(null)).toEqual(['', 'none']);
    // No reading at all: never checked, no best.
    const unread = rankRowView(row({ latest: null, previous: null, change: null, best: null, points: [], saved: null, params: params({ gl: null, hl: null, device: 'mobile' }) }), []);
    expect(unread.position).toBe('No reading');
    expect(unread.outcome).toBe('none');
    expect(unread.best).toBe(RANK_VIEW_TEXT.none);
    expect(unread.lastChecked).toBe(RANK_VIEW_TEXT.noReading);
    expect(unread.detail).toBe('Google, mobile');
    // A search of a later result page says which.
    expect(rankRowView(row({ params: params({ page: 2 }) }), []).detail).toBe('Google, DE, en, desktop, page 2');
    expect(unread.tags).toEqual([]);
    // Also in: the feature labels, in order.
    expect(rankRowView(row({ latest: point({ alsoIn: ['featured-snippet', 'ai-overview'] }) }), []).alsoIn).toBe(`${RANK_VIEW_TEXT.alsoIn} ${SERP_RESULT_TYPE_LABELS['featured-snippet']}, ${SERP_RESULT_TYPE_LABELS['ai-overview']}`);
    // A capped row carries its hint.
    expect(rankRowView(row({ capped: true }), []).capped).toBe(RANK_VIEW_TEXT.capped);
    // Only an http(s) canonical URL opens.
    expect(rankRowView(row({ params: params({ url: 'javascript:alert(1)' }) }), []).url).toBeNull();
    expect(resultPageUrl(params({ url: 'file:///etc/passwd' }), {})).toBeNull();
    expect(resultPageUrl(params({ url: 'http://www.bing.com/search?q=x' }), {})).toBe('http://www.bing.com/search?q=x');
    expect(resultPageUrl({ url: 42 } as unknown as SearchParamsShape, {})).toBeNull();
    // With the row's filters, so the page opened is the search the row is of (`serpFiltersOf` reads them back).
    const past = { num: '20', tbs: 'qdr:w' };
    const opened = rankRowView(row({ filters: past }), []).url!;
    expect(opened.startsWith(params().url)).toBe(true);
    expect(serpFiltersOf(opened, 'google')).toEqual(past);
    expect(resultPageUrl(params(), { tbs: 'cdr:1,cd_min:1/1/2026&num=5' })).toContain('tbs=cdr%3A1%2Ccd_min%3A1%2F1%2F2026%26num%3D5');
    // Only its own engine's, and only text.
    expect(resultPageUrl(params(), { df: 'w', evil: 'x' })).toBe(params().url);
    expect(resultPageUrl(params(), { tbs: 7, __proto__: { num: '3' } } as never)).toBe(params().url);
    expect(resultPageUrl(params({ engine: 'constructor' }), past)).toBe(params().url);
    expect(resultPageUrl(params(), null as never)).toBe(params().url);
    // Untrusted text passes as data (React renders it as text).
    expect(rankRowView(row({ params: params({ query: HOSTILE }) }), []).search).toBe(HOSTILE);
  });

  test('trend-points-from-numbers', () => {
    const points = [
      point({ position: 4, url: HOSTILE }),
      point({ position: 1, url: 'javascript:alert(1)' }),
      point({ outcome: 'unreadable', position: null }),
      point({ position: 7 }),
      point({ outcome: 'not-found', position: null }),
      point({ position: 2 }),
    ];
    const trend = trendPoints(points);
    expect(trend.empty).toBe(false);
    // Runs of consecutive positions are lines; a lone one a dot.
    expect(trend.segments).toHaveLength(1);
    expect(trend.dots).toHaveLength(2);
    for (const segment of trend.segments) expect(segment).toMatch(/^[\d.]+,[\d.]+( [\d.]+,[\d.]+)+$/);
    for (const dot of trend.dots) {
      expect(Number.isFinite(dot.x) && Number.isFinite(dot.y)).toBe(true);
    }
    // Best (1) at the top, worst (7) at the bottom: y grows with the position.
    const [first, second] = trend.segments[0]!.split(' ').map((pair) => pair.split(',').map(Number));
    expect(second![1]).toBeLessThan(first![1]!);
    const ys = [first![1]!, second![1]!, ...trend.dots.map((dot) => dot.y)];
    expect(Math.min(...ys)).toBe(second![1]);
    expect(trend.dots[0]!.y).toBe(Math.max(...ys));
    // x follows the index, left to right.
    expect(first![0]).toBeLessThan(second![0]!);
    expect(trend.dots[0]!.x).toBeLessThan(trend.dots[1]!.x);
    expect(trend.label).toBe('4 positions over 6 readings; best 1, worst 7.');
    expect(trend.label).not.toContain('script');

    // One position: a dot in the middle row.
    const one = trendPoints([point({ position: 5 })]);
    expect(one.segments).toEqual([]);
    expect(one.dots).toHaveLength(1);
    expect(one.dots[0]!.y).toBe(one.height / 2);
    // Nothing ranked, or garbage: nothing drawn, never a throw.
    const none = trendPoints([point({ outcome: 'unknown', position: null }), null as unknown as RankPoint, { outcome: 'ranked', position: '3' } as unknown as RankPoint, point({ position: Number.NaN })]);
    expect(none.empty).toBe(true);
    expect(none.segments).toEqual([]);
    expect(none.dots).toEqual([]);
    expect(trendPoints([]).empty).toBe(true);
    expect(trendPoints(null as unknown as RankPoint[]).empty).toBe(true);
  });

  test('position-chart-from-readings', () => {
    const day = 86_400_000;
    const start = Date.UTC(2026, 9, 1, 12);
    const at = (days: number, position: number | null) => point({ readingId: `r${days}`, at: start + days * day, outcome: position === null ? 'not-found' : 'ranked', position });
    // A week's gap between the last two readings, and one with no position in between.
    const points = [at(0, 5), at(1, 3), at(2, null), at(3, 4), at(10, 2)];
    const chart = positionChart(points, [{ host: 'rival.com', positions: [1, 1, 1, 1, null] }, { host: 'absent.org', positions: [null, null, null, null, null] }], 'example.com', 600)!;
    // A competitor nobody saw is not drawn; the site is first.
    expect(chart.lines.map((line) => [line.role, line.host])).toEqual([['site', 'example.com'], ['competitor', 'rival.com']]);
    const [site, rival] = [chart.lines[0]!, chart.lines[1]!];
    // The missing position breaks the line; every position is marked.
    expect(site.segments).toHaveLength(2);
    expect(site.dots).toHaveLength(4);
    expect(rival.segments).toHaveLength(1);
    // 1 is at the top, and a lower position is higher up.
    const tick = (position: number) => chart.yTicks.find((entry) => entry.position === position)!.y;
    expect(chart.yTicks[0]!.position).toBe(1);
    expect(tick(1)).toBe(Math.min(...chart.yTicks.map((entry) => entry.y)));
    expect(rival.dots.every((dot) => dot.y === tick(1))).toBe(true);
    expect(site.dots[3]!.y).toBe(tick(2));
    expect(site.dots[0]!.y).toBeGreaterThan(site.dots[1]!.y);
    // By time, not by index: the last gap is seven days wide.
    const [x0, x1, x3, x10] = site.dots.map((dot) => dot.x);
    expect((x10! - x3!) / (x1! - x0!)).toBeCloseTo(7, 1);
    // Named where it ends, with its last position; one with none in the newest reading says so.
    expect(site.caption).toBe('Your site, 2');
    expect(rival.caption).toBe('Competitor, last at 1');
    expect(Math.abs(site.labelY - rival.labelY)).toBeGreaterThanOrEqual(CHART_GEOMETRY.labelHeight);
    expect(chart.times.map((time) => time.label)).toEqual([formatWhen(start), formatWhen(start + 10 * day)]);
    expect(chart.label).toContain('1 at the top, over 5 readings');
    expect(chart.label).toContain('example.com (your site): from 5 to 2, best 2, worst 5');

    // One reading: marks, no line. Nothing ranked: no chart.
    const one = positionChart([at(0, 3)], [], 'example.com', 600)!;
    expect(one.lines[0]!.segments).toEqual([]);
    expect(one.lines[0]!.dots).toHaveLength(1);
    expect(one.times).toHaveLength(1);
    expect(positionChart([at(0, null)], [], 'example.com', 600)).toBeNull();
    expect(positionChart([], [], null, 600)).toBeNull();
    // Ten competitors on one position: labels neither overlap nor leave the drawing, and it stays in its box.
    const many = positionChart([at(0, 1), at(1, 1)], Array.from({ length: 10 }, (_, index) => ({ host: `c${index}.org`, positions: [1, 1] })), 'example.com', 320)!;
    const tops = many.lines.map((line) => line.labelY).sort((a, b) => a - b);
    for (let index = 1; index < tops.length; index++) expect(tops[index]! - tops[index - 1]!).toBeGreaterThanOrEqual(CHART_GEOMETRY.labelHeight - 0.2);
    expect(tops[0]).toBeGreaterThanOrEqual(0);
    expect(tops.at(-1)! + CHART_GEOMETRY.labelHeight).toBeLessThanOrEqual(many.height);
    expect(many.labelX + many.labelWidth).toBeLessThanOrEqual(many.width);
    // Coordinates are numbers only, whatever the readings hold.
    const hostile = positionChart([at(0, 2), { ...at(1, 3), url: HOSTILE }, { ...at(2, 1), at: HOSTILE as unknown as number }], [{ host: HOSTILE, positions: [HOSTILE as unknown as number, 1, 0] }], HOSTILE, Number.NaN)!;
    expect(hostile.width).toBe(CHART_GEOMETRY.minWidth);
    for (const line of hostile.lines) for (const segment of line.segments) expect(segment).toMatch(/^[\d.]+,[\d.]+( [\d.]+,[\d.]+)+$/);
    expect(hostile.lines.map((line) => line.dots.length)).toEqual([2, 1]);
  });

  // spec: specs/rankings.feature.md — The position chart: the two dates neither overlap nor leave the drawing
  test('position-chart-dates-never-overlap', () => {
    const start = Date.UTC(2026, 11, 28, 22, 58, 58);
    // A little more than the widest digit of --text-micro (11px), for every character.
    const spans = (width: number, gap: number) => {
      const chart = positionChart([point({ readingId: 'r1', at: start }), point({ readingId: 'r2', at: start + gap })], [], 'example.com', width)!;
      return { chart, spans: chart.times.map((time) => ({ y: time.y, from: time.anchor === 'end' ? time.x - time.label.length * 6.2 : time.x, to: time.anchor === 'end' ? time.x : time.x + time.label.length * 6.2 })) };
    };
    for (const gap of [1_000, 86_400_000]) {
      for (let width = CHART_GEOMETRY.minWidth; width <= 700; width += 20) {
        const { chart, spans: [first, last] } = spans(width, gap);
        expect(first!.from, `${width}`).toBeGreaterThanOrEqual(0);
        expect(last!.from, `${width}`).toBeGreaterThanOrEqual(0);
        expect(Math.max(first!.to, last!.to), `${width}`).toBeLessThanOrEqual(chart.width);
        // Side by side with room between them, or on two lines.
        expect(last!.y - first!.y >= 14 || last!.from - first!.to >= 8, `${width}`).toBe(true);
        expect(last!.y).toBeLessThan(chart.height);
      }
    }
    // Wide enough, they share a line, each at its end of the plot.
    const wide = spans(600, 86_400_000).chart;
    expect(wide.times.map((time) => [time.x, time.anchor])).toEqual([[wide.left, 'start'], [wide.right, 'end']]);
    expect(wide.times[0]!.y).toBe(wide.times[1]!.y);
    expect(spans(CHART_GEOMETRY.minWidth, 86_400_000).chart.height).toBeGreaterThan(wide.height);
  });

  test('seconds-when-two-share-a-minute', () => {
    const base = Date.UTC(2026, 9, 1, 12);
    const plain = seriesRows([point({ at: base }), point({ at: base + 60_000 })]);
    expect(plain.map((entry) => entry.when)).toEqual([formatWhen(base + 60_000), formatWhen(base)]);
    const close = seriesRows([point({ at: base }), point({ at: base + 1_000 })]);
    expect(close.map((entry) => entry.when)).toEqual([formatWhen(base + 1_000, true), formatWhen(base, true)]);
    expect(close[0]!.when).not.toBe(close[1]!.when);
    // One reading's time needs none; a time that is not a date is a dash.
    expect(seriesRows([point({ at: base })])[0]!.when).toBe(formatWhen(base));
    expect(formatWhen(Number.NaN, true)).toBe(RANK_VIEW_TEXT.none);
    // A range reads the earlier first, whichever way it is asked.
    expect(formatWhenRange(base + 1_000, base)).toBe(formatWhenRange(base, base + 1_000));
    expect(formatWhenRange(base, base + 1_000)).toMatch(/:00.*:01/);
  });

  test('range-and-tag-filter', () => {
    expect(rangeOptions()).toEqual(RANK_RANGES.map((range) => ({ value: range, label: RANK_RANGE_LABELS[range] })));
    expect(tagOptions(['brand', 'shop'])).toEqual([
      { value: '', label: RANK_VIEW_TEXT.allTags },
      { value: 'brand', label: 'brand' },
      { value: 'shop', label: 'shop' },
    ]);
    expect(rankTableInput(P1, { range: '7d', tag: null }, ['brand'])).toEqual({ projectId: P1, range: '7d' });
    expect(rankTableInput(P1, { range: '90d', tag: 'brand' }, ['brand'])).toEqual({ projectId: P1, range: '90d', tag: 'brand' });
    // A tag the project no longer has: all searches. An unknown range: the default.
    expect(rankTableInput(P1, { range: '365d', tag: 'gone' }, ['brand'])).toEqual({ projectId: P1, range: '365d' });
    expect(rankTableInput(P1, { range: 'bogus' as '7d', tag: '' }, [])).toEqual({ projectId: P1, range: DEFAULT_RANK_RANGE });
    // The rows shown keep only searches carrying the tag (observed-only searches have none).
    const rows = [row({ searchKey: 'a'.repeat(64) }), row({ searchKey: 'b'.repeat(64), saved: { id: P1, tags: ['shop'] } }), row({ searchKey: 'c'.repeat(64), saved: null })];
    expect(rowsForTag(rows, null).map((r) => r.searchKey[0])).toEqual(['a', 'b', 'c']);
    expect(rowsForTag(rows, 'brand').map((r) => r.searchKey[0])).toEqual(['a']);
    expect(rowsForTag(rows, 'shop').map((r) => r.searchKey[0])).toEqual(['b']);
    expect(rowsForTag(rows, 'none')).toEqual([]);
  });

  test('history-note-follows-retention', () => {
    expect(historyNote({ mode: 'forever', value: null })).toEqual({ limited: false, text: RANK_HISTORY_NOTE.profile });
    expect(historyNote({ mode: 'versions', value: 5 })).toEqual({ limited: true, text: rankHistoryNote({ mode: 'versions', value: 5 }) });
    expect(historyNote({ mode: 'versions', value: 5 }).text).toContain('newest 5 versions');
    expect(historyNote({ mode: 'days', value: 30 }).text).toContain('30 days');
    expect(historyNote({ mode: 'days', value: 30 }).text).toContain(RANK_HISTORY_NOTE.profile);
    // A limit, not a claim that there are 30 days of readings.
    expect(historyNote({ mode: 'days', value: 30 }).text).toContain('the newest API reading of each search');
    // Empty states follow the site and the readings.
    const site = { domain: 'example.com', subdomains: true };
    expect(emptyStates({ site, rows: [row()] })).toEqual([]);
    expect(emptyStates({ site: null, rows: [row()] })).toEqual(['no-site']);
    expect(emptyStates({ site, rows: [] })).toEqual(['no-readings']);
    expect(emptyStates({ site: null, rows: [row({ latest: null, previous: null })] })).toEqual(['no-site', 'no-readings']);
    expect(RANK_VIEW_TEXT.noSite).toBe("Set your site's domain to see its position");
    expect(RANK_VIEW_TEXT.noReadings).toBe('No readings yet: capture a search or run Check rankings');
    // Check rankings is named only once it is offered (RANK_CHECK_AVAILABLE, L1); else Capture now.
    expect(noReadingsText(true)).toBe(RANK_VIEW_TEXT.noReadings);
    expect(noReadingsText(false)).toBe(RANK_VIEW_TEXT.noReadingsWithoutRankCheck);
    expect(RANK_VIEW_TEXT.noReadingsWithoutRankCheck).toBe('No readings yet: capture a search, or capture the project with Capture now');
    expect(noReadingsText(false)).not.toContain('Check rankings');
    // The series: newest first, date, position, URL.
    const series = seriesRows([point({ readingId: 'r1', at: 1_000, position: 5 }), point({ readingId: 'r2', at: 62_000, outcome: 'not-found', position: null, url: null, alsoIn: ['video'] })]);
    expect(series).toEqual([
      { readingId: 'r2', when: formatWhen(62_000), position: '> 10', url: RANK_VIEW_TEXT.none, alsoIn: `${RANK_VIEW_TEXT.alsoIn} ${SERP_RESULT_TYPE_LABELS.video}`, source: 'Tab capture' },
      { readingId: 'r1', when: formatWhen(1_000), position: '5', url: 'https://example.com/a', alsoIn: '', source: 'Tab capture' },
    ]);
    // Phase 12 Task 4 (rank-point-shows-source): an API point names its vendor ("<Vendor> API").
    expect(seriesRows([point({ readingId: 'r3', source: 'serp-api', provider: 'dataforseo' }), point({ readingId: 'r4', source: 'serp-api' })]).map((r) => r.source)).toEqual(['Data API', 'DataForSEO API']);
    expect(rankSourceLabel(null)).toBe('');
    expect(rankSourceLabel(point({ source: 'serp-api', provider: 'serper' }))).toBe('Serper API');
    expect(rankSourceLabel(point({ source: 'serp-api', provider: 'toString' as never }))).toBe('Data API');
    expect(rankRowView(row({ latest: point({ source: 'serp-api', provider: 'serpapi' }) }), []).source).toBe('SerpApi API');
    expect(rankRowView(row({ latest: null }), []).source).toBe('');
    // Refusals and export outcomes in words.
    expect(rankingsRefusalText({ status: 'ok' })).toBeNull();
    expect(rankingsRefusalText({ status: 'refused', reason: 'not-found' })).toBe(RANKINGS_REFUSAL_MESSAGES['not-found']);
    expect(rankingsRefusalText(null)).toBe(RANKINGS_REFUSAL_MESSAGES['store-failed']);
    expect(rankingsRefusalText({ status: 'refused', reason: 'bogus' })).toBe(RANKINGS_REFUSAL_MESSAGES['store-failed']);
    expect(copyCsvText(12)).toBe('Copied 12 rows as CSV.');
    expect(copyCsvText(null)).toBe(RANK_VIEW_TEXT.notCopied);
    expect(saveCsvText({ status: 'saved', rows: 3 })).toBe('Saved 3 rows as CSV.');
    expect(saveCsvText({ status: 'cancelled' })).toBe(RANK_VIEW_TEXT.saveCancelled);
    expect(saveCsvText({ status: 'refused', reason: 'write-failed' })).toBe(RANKINGS_REFUSAL_MESSAGES['write-failed']);
    expect(saveCsvText(null)).toBe(RANKINGS_REFUSAL_MESSAGES['store-failed']);
  });

  test('compare-view-rows', () => {
    const side = (changes: Partial<SerpComparisonSide> = {}): SerpComparisonSide => ({ readingId: P1, at: 1_000, params: params(), filters: {}, status: 'ready', organicRead: 10, organicUnnamed: 0, complete: true, featuresComplete: true, features: [], ...changes });
    const comparison: SerpComparison = {
      a: side(),
      b: side({ readingId: 'b', at: 2_000 }),
      rows: [
        { domain: 'example.com', a: { position: 4, url: null }, b: { position: 2, url: null }, movement: 'up', change: 2, role: 'site' },
        { domain: 'rival.com', a: { position: 1, url: null }, b: { position: 3, url: null }, movement: 'down', change: -2, role: 'competitor' },
        { domain: 'same.net', a: { position: 5, url: null }, b: { position: 5, url: null }, movement: 'same', change: 0, role: null },
        { domain: HOSTILE, a: null, b: { position: 6, url: null }, movement: 'new', change: null, role: null },
        { domain: 'old.org', a: { position: 7, url: null }, b: null, movement: 'gone', change: null, role: null },
      ],
      features: [
        { type: 'featured-snippet', a: true, b: false },
        { type: 'video', a: false, b: true },
      ],
      site: { a: point({ position: 4 }), b: point({ position: 2 }) },
      truncated: false,
    };
    expect(compareViewRows(comparison)).toEqual([
      { domain: 'example.com', a: '4', b: '2', movement: 'up', movementLabel: 'Up 2', role: 'site', roleLabel: RANK_VIEW_TEXT.siteRole },
      { domain: 'rival.com', a: '1', b: '3', movement: 'down', movementLabel: 'Down 2', role: 'competitor', roleLabel: RANK_VIEW_TEXT.competitorRole },
      { domain: 'same.net', a: '5', b: '5', movement: 'same', movementLabel: COMPARE_MOVEMENT_LABELS.same, role: null, roleLabel: '' },
      { domain: HOSTILE, a: RANK_VIEW_TEXT.none, b: '6', movement: 'new', movementLabel: 'New', role: null, roleLabel: '' },
      { domain: 'old.org', a: '7', b: RANK_VIEW_TEXT.none, movement: 'gone', movementLabel: 'Gone', role: null, roleLabel: '' },
    ]);
    expect(compareFeatureRows(comparison)).toEqual([
      { type: 'featured-snippet', label: SERP_RESULT_TYPE_LABELS['featured-snippet'], a: RANK_VIEW_TEXT.present, b: RANK_VIEW_TEXT.absent },
      { type: 'video', label: SERP_RESULT_TYPE_LABELS.video, a: RANK_VIEW_TEXT.absent, b: RANK_VIEW_TEXT.present },
    ]);
    expect(compareSideLabel(side())).toEqual({ search: '“green tea” on Google (DE, en, desktop)', when: formatWhen(1_000), status: 'ready' });
    expect(compareSideLabel(side({ params: null, status: 'unreadable' }))).toEqual({ search: 'Unreadable', when: formatWhen(1_000), status: 'unreadable' });
    expect(compareViewRows({ ...comparison, rows: null } as unknown as SerpComparison)).toEqual([]);
    // The site's row is first wherever main put it; the rest keep their order.
    expect(compareViewRows({ ...comparison, rows: [comparison.rows[1]!, comparison.rows[2]!, comparison.rows[0]!] }).map((entry) => entry.domain)).toEqual(['example.com', 'rival.com', 'same.net']);
    // The movements a result has, counted; one it does not have is not offered.
    expect(movementCounts(compareViewRows(comparison)).map(({ label, count }) => [label, count])).toEqual([['Up', 1], ['Down', 1], ['Same', 1], ['New', 1], ['Gone', 1]]);
    expect(movementCounts(compareViewRows({ ...comparison, rows: comparison.rows.slice(0, 1) })).map(({ movement }) => movement)).toEqual(['up']);

    // The date picker: newest first as main answers, an unreadable reading says so.
    const dates: ReadingDate[] = [
      { readingId: 'r3', at: 3_000, status: 'ready' },
      { readingId: 'r2', at: 2_000, status: 'unreadable' },
      { readingId: 'r1', at: 1_000, status: 'ready' },
    ];
    expect(readingDateOptions(dates)).toEqual([
      { value: 'r3', label: formatWhen(3_000, true) },
      { value: 'r2', label: `${formatWhen(2_000, true)} (${RANK_VIEW_TEXT.unreadableDate})` },
      { value: 'r1', label: formatWhen(1_000, true) },
    ]);
    // A on the second-newest, B on the newest; one reading: both on it; none: nothing.
    expect(defaultComparePicks(dates)).toEqual({ a: 'r2', b: 'r3' });
    expect(defaultComparePicks(dates.slice(0, 1))).toEqual({ a: 'r3', b: 'r3' });
    expect(defaultComparePicks([])).toEqual({ a: null, b: null });
    // Before is the earlier reading, whichever way round the two were picked.
    expect(inTimeOrder('r3', 'r1', dates)).toEqual({ a: 'r1', b: 'r3' });
    expect(inTimeOrder('r1', 'r3', dates)).toEqual({ a: 'r1', b: 'r3' });
    // Compare waits for two different readings.
    expect(compareProblem('r1', 'r2')).toBeNull();
    expect(compareProblem(null, 'r2')).toBe(RANK_VIEW_TEXT.compareNeedsTwo);
    expect(compareProblem('r2', 'r2')).toBe(RANK_VIEW_TEXT.compareSame);
  });

  const sideOf = (changes: Partial<SerpComparisonSide> = {}): SerpComparisonSide => ({ readingId: P1, at: 1_000, params: params(), filters: {}, status: 'ready', organicRead: 10, organicUnnamed: 0, complete: true, featuresComplete: true, features: [], ...changes });
  const compared = (changes: Partial<SerpComparison>): SerpComparison => ({ a: sideOf(), b: sideOf({ readingId: 'b', at: 2_000 }), rows: [], features: [], site: null, truncated: false, ...changes });

  // spec: specs/rankings.feature.md — Compare: a search is named by everything that makes it one of its own
  test('search-summary-tells-searches-apart', () => {
    const at = (label: string, via: string) => params({ location: { label, via } });
    const filters = { tbs: 'qdr:w', num: '20' };
    const all: [SearchParamsShape, Record<string, string>][] = [
      [params(), {}],
      [params({ page: 2 }), {}],
      [params(), { tbs: 'qdr:w' }],
      [params(), filters],
      [at('Berlin', 'api'), {}],
      [at('Berlin', 'proxy'), {}],
      [at('Munich', 'api'), {}],
      [params({ url: 'https://www.google.de/search?q=green+tea&gl=de&hl=en' }), {}],
    ];
    const picker = all.map(([search, set]) => searchSummary(search, set));
    expect(new Set(picker).size).toBe(all.length);
    // The result says the same words.
    expect(all.map(([search, set]) => compareSideLabel(sideOf({ params: search, filters: set })).search)).toEqual(picker);
    expect(searchSummary(params(), {})).toBe('“green tea” on Google (DE, en, desktop)');
    expect(searchSummary(params({ page: 2, location: { label: 'Berlin', via: 'api' }, url: 'https://www.google.de/search?q=green+tea' }), filters)).toBe('“green tea” on Google (www.google.de, DE, en, desktop, page 2, from Berlin via API, num=20, tbs=qdr:w)');
    // A row's detail says them too (its filters have a line of their own).
    expect(rankRowView(row({ params: at('Berlin', 'api') }), []).detail).toBe('Google, DE, en, desktop, from Berlin via API');
    expect(new Set(all.map(([search, set]) => rankRowView(row({ params: search, filters: set }), [])).map((view) => `${view.detail}|${view.filters}`)).size).toBe(all.length);
    // Anything else in their place is left out.
    expect(searchSummary(params({ location: 'Berlin' as unknown as undefined, url: 'nonsense' }), null as never)).toBe('“green tea” on Google (DE, en, desktop)');
  });

  // spec: specs/rankings.feature.md — Compare: the rows are owner domains, the headline the site as set
  test('compare-owner-row-is-not-the-exact-site', () => {
    const owner = { domain: 'example.com', a: { position: 2, url: null }, b: { position: 1, url: null }, movement: 'up' as const, change: 1, role: 'site' as const };
    const label = (a: Partial<RankPoint>, b: Partial<RankPoint>) => compareViewRows(compared({ rows: [owner], site: { a: point(a), b: point(b) } }))[0]!.roleLabel;
    // example.com fell from 2 to 5 while shop.example.com rose to 1: the row is not the site's own.
    expect(label({ position: 2 }, { position: 5 })).toBe(RANK_VIEW_TEXT.siteDomainRole);
    expect(label({ position: 2 }, { outcome: 'not-found', position: null })).toBe(RANK_VIEW_TEXT.siteDomainRole);
    expect(label({ position: 2 }, { position: 1 })).toBe(RANK_VIEW_TEXT.siteRole);
    // The comparison itself is still the owner domain's.
    expect(compareViewRows(compared({ rows: [owner], site: { a: point({ position: 2 }), b: point({ position: 5 }) } }))[0]).toMatchObject({ role: 'site', a: '2', b: '1', movementLabel: 'Up 1' });
  });

  // spec: specs/rankings.feature.md — Compare: a page frost could not read, or read only part of
  test('compare-says-what-was-not-read', () => {
    const names = { a: 'Before', b: 'After' };
    const unread = sideOf({ status: 'unreadable', complete: false, featuresComplete: false, organicRead: 0 });
    const cut = sideOf({ complete: false, featuresComplete: false, organicRead: 40 });
    const features = sideOf({ featuresComplete: false });
    expect(compareGaps(compared({}), names)).toEqual([]);
    expect(compareGaps(compared({ b: unread }), names)).toEqual([{ side: 'b', text: RANK_VIEW_TEXT.compareUnreadable.replace('{side}', 'After') }]);
    expect(compareGaps(compared({ a: cut }), names)).toEqual([{ side: 'a', text: RANK_VIEW_TEXT.compareCut.replace('{side}', 'Before').replace('{n}', '40') }, { side: 'a', text: RANK_VIEW_TEXT.compareFeaturesCut.replace('{side}', 'Before') }]);
    // Its organic results were read whole, the page was not: only its features are in doubt.
    expect(compareGaps(compared({ b: features }), names)).toEqual([{ side: 'b', text: RANK_VIEW_TEXT.compareFeaturesCut.replace('{side}', 'After') }]);
    expect(compareGaps(compared({ a: unread, b: unread }), names)).toHaveLength(2);
    // What is missing on that side is unreadable or unknown, never absent.
    const only = { domain: 'old.org', a: { position: 7, url: null }, b: null, movement: 'unknown' as const, change: null, role: null };
    const feature = { type: 'video' as const, a: true, b: false };
    const unknown = { ...feature, b: null };
    expect(compareViewRows(compared({ b: unread, rows: [only] }))[0]).toMatchObject({ a: '7', b: RANK_VIEW_TEXT.unreadable, movementLabel: COMPARE_MOVEMENT_LABELS.unknown });
    expect(compareViewRows(compared({ b: cut, rows: [only] }))[0]).toMatchObject({ a: '7', b: RANK_VIEW_TEXT.unknown, movementLabel: COMPARE_MOVEMENT_LABELS.unknown });
    expect(compareFeatureRows(compared({ b: unread, features: [unknown] }))[0]).toMatchObject({ a: RANK_VIEW_TEXT.present, b: RANK_VIEW_TEXT.unreadable });
    expect(compareFeatureRows(compared({ b: cut, features: [unknown] }))[0]).toMatchObject({ a: RANK_VIEW_TEXT.present, b: RANK_VIEW_TEXT.unknown });
    expect(compareFeatureRows(compared({ features: [feature] }))[0]).toMatchObject({ a: RANK_VIEW_TEXT.present, b: RANK_VIEW_TEXT.absent });
    expect(compareFeatureRows(compared({ b: features, features: [unknown] }))[0]).toMatchObject({ b: RANK_VIEW_TEXT.unknown });
    expect(compareViewRows(compared({ b: features, rows: [{ ...only, movement: 'gone' }] }))[0]).toMatchObject({ b: RANK_VIEW_TEXT.none });
    // Unknown on a page read to its end is explained: only what reads it never looks for the feature.
    expect([compared({ features: [unknown] }), compared({ features: [feature] }), compared({ b: cut, features: [unknown] }), compared({ b: unread, features: [unknown] })].map(featureNotReported)).toEqual([true, false, false, false]);
  });

  // spec: specs/rankings.feature.md — Compare: "No organic results on either page" is of pages that had none
  test('compare-empty-says-why', () => {
    const [none, some, cut] = [sideOf({ organicRead: 0 }), sideOf({ organicRead: 2, organicUnnamed: 2 }), sideOf({ organicRead: 0, complete: false })];
    expect(compareEmptyText({ a: none, b: none })).toBe(RANK_VIEW_TEXT.compareNoResults);
    expect(compareEmptyText({ a: some, b: some })).toBe(RANK_VIEW_TEXT.compareNoDomains);
    expect(compareEmptyText({ a: none, b: some })).toBe(RANK_VIEW_TEXT.compareNoDomains);
    expect(compareEmptyText({ a: none, b: cut })).toBeNull();
    expect(compareGaps(compared({ b: some }), { a: 'Before', b: 'After' })).toEqual([{ side: 'b', text: RANK_VIEW_TEXT.compareUnnamed.replace('{side}', 'After').replace('{n}', '2').replace('{total}', '2') }]);
  });

  test('rankings-claim-only-the-range', () => {
    // One point of the chosen range, and what its CSV holds: neither says there is no other reading.
    expect(RANK_VIEW_TEXT.oneReading).toBe('One reading in this range: a line needs two.');
    expect(RANK_VIEW_TEXT.exportKinds.history).not.toMatch(/every/i);
    expect(exportNote('history', [{ capped: false }, { capped: true }])).toBe(RANK_VIEW_TEXT.exportCapped);
    expect([exportNote('history', [{ capped: false }]), exportNote('table', [{ capped: true }]), exportNote('history', [])]).toEqual([null, null, null]);
  });

  test('compare-headline-from-two-points', () => {
    const at = (position: number, page = 1) => point({ position, page });
    const missing = point({ outcome: 'not-found', position: null, organicRead: 10 });
    const unknown = point({ outcome: 'unknown', position: null });
    expect(compareHeadline({ a: at(3), b: at(2) }, true)).toBe('Your site moved up 1, from 3 to 2');
    expect(compareHeadline({ a: at(2), b: at(5) }, true)).toBe('Your site moved down 3, from 2 to 5');
    expect(compareHeadline({ a: at(2), b: at(2) }, true)).toBe('Your site stayed at 2');
    expect(compareHeadline({ a: missing, b: at(4) }, true)).toBe('Your site came into the organic results of this page at 4, from > 10');
    expect(compareHeadline({ a: at(4), b: missing }, true)).toBe('Your site dropped out of the organic results of this page, from 4 to > 10');
    expect(compareHeadline({ a: missing, b: missing }, true)).toBe('Your site has no organic position in either reading');
    // An unknown side is no movement: both are said as they are.
    expect(compareHeadline({ a: unknown, b: at(2) }, true)).toBe("Your site's organic position: Unknown before, 2 after");
    // Two searches never "move"; nor does a project without a site.
    expect(compareHeadline({ a: at(3), b: at(2) }, false)).toBe("Your site's organic position: 3 in the first search, 2 in the second");
    expect(compareHeadline(null, true)).not.toContain('moved up');
    // In a featured snippet on both pages, with no organic position: it is on them, so nothing says it is not.
    const snippet = point({ outcome: 'not-found', position: null, organicRead: 10, alsoIn: ['featured-snippet'] });
    for (const [a, b] of [[snippet, snippet], [snippet, at(4)], [at(4), snippet]] as const) expect(compareHeadline({ a, b }, true)).toMatch(/organic/);
  });
});
