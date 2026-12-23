// Spec: specs/gsc-panel.spec.ts (GSC_CHART, GSC_LOWER_IS_BETTER, GSC_METRIC_LABELS), specs/gsc.spec.ts (gscDateRange, GSC_MAX_RANGE_DAYS)
// Acceptance: specs/gsc-panel.feature.md (Chart)
import { describe, expect, test } from 'vitest';
import type { GscPerformanceRow } from '@app/specs/gsc.schema';
import { GSC_CHART, GSC_RATE_HIGHLIGHT_MIN_IMPRESSIONS } from '@app/specs/gsc-panel.spec';
import { GSC_MAX_RANGE_DAYS, gscDateRange, gscRangeDays } from '@app/specs/gsc.spec';
import { chartModel, niceTicks, rangeDays } from '../gsc-chart';

const NOW = Date.parse('2026-10-28T15:00:00Z');
const RANGE_7 = gscDateRange(7, NOW); // 2026-10-20 … 2026-10-26
const plotTop = GSC_CHART.padTop;
const plotBottom = GSC_CHART.height - GSC_CHART.padBottom;
const plotLeft = GSC_CHART.padLeft;
const plotRight = GSC_CHART.width - GSC_CHART.padRight;

const row = (date: string, clicks: number, impressions: number, position: number): GscPerformanceRow => ({ date, clicks, impressions, ctr: impressions === 0 ? 0 : clicks / impressions, position });

/** Whether `ticks` are evenly `step` apart. */
const evenly = (ticks: readonly number[]) => {
  const step = ticks[1]! - ticks[0]!;
  return ticks.every((t, i) => i === 0 || Math.abs(t - ticks[i - 1]! - step) < 1e-9);
};
const isNiceStep = (step: number) => {
  const mag = 10 ** Math.floor(Math.log10(step));
  return [1, 2, 5, 10].some((n) => Math.abs(step / mag - n) < 1e-9);
};

describe('chart scales, ticks and paths', () => {
  test('chart-nice-ticks', () => {
    for (const [min, max] of [
      [0, 31],
      [0, 30],
      [7, 13],
      [0, 0.137],
      [0, 987_654],
      [2, 3.4],
      [1, 9],
    ] as const) {
      const ticks = niceTicks(min, max, GSC_CHART.maxYTicks);
      expect(ticks.length, `${min}…${max}`).toBeGreaterThanOrEqual(2);
      expect(ticks.length, `${min}…${max}`).toBeLessThanOrEqual(GSC_CHART.maxYTicks);
      expect(ticks[0]!, `${min}…${max}`).toBeLessThanOrEqual(min);
      expect(ticks.at(-1)!, `${min}…${max}`).toBeGreaterThanOrEqual(max);
      expect(evenly(ticks)).toBe(true);
      expect(isNiceStep(ticks[1]! - ticks[0]!), `${min}…${max}: ${ticks.join(',')}`).toBe(true);
    }
    expect(niceTicks(0, 30, 4)).toEqual([0, 10, 20, 30]);
    expect(niceTicks(0, 0.137, 4)).toEqual([0, 0.05, 0.1, 0.15]);
    // A flat zero series still gets an axis; counts never get fractional ticks.
    expect(niceTicks(0, 0, 4, 1)).toEqual([0, 1]);
    expect(niceTicks(0, 3, 4, 1)).toEqual([0, 1, 2, 3]);
    expect(niceTicks(0, 2, 4, 1)).toEqual([0, 1, 2]);
    expect(chartModel([row('2026-10-21', 1, 2, 3)], 'clicks', RANGE_7).yTicks.every((t) => Number.isInteger(t.value))).toBe(true);
    // No two labels alike, however small the step.
    const unique = (labels: string[]) => new Set(labels).size === labels.length;
    const tinyCtr = chartModel([row('2026-10-20', 1, 1000, 2), row('2026-10-21', 3, 1000, 2)], 'ctr', RANGE_7);
    expect(unique(tinyCtr.yTicks.map((t) => t.label)), tinyCtr.yTicks.map((t) => t.label).join(',')).toBe(true);
    const closePositions = chartModel([row('2026-10-20', 1, 100, 1.02), row('2026-10-21', 1, 100, 1.13)], 'position', RANGE_7);
    expect(unique(closePositions.yTicks.map((t) => t.label)), closePositions.yTicks.map((t) => t.label).join(',')).toBe(true);
    // Counts start at zero.
    const clicks = chartModel([row('2026-10-21', 40, 400, 3), row('2026-10-22', 55, 500, 4)], 'clicks', RANGE_7);
    expect(clicks.yTicks[0]!.value).toBe(0);
  });

  test('chart-empty-range', () => {
    const model = chartModel([], 'clicks', RANGE_7);
    expect(model.empty).toBe(true);
    expect(model.segments).toEqual([]);
    expect(model.dots).toEqual([]);
    expect(model.yTicks.map((t) => t.value)).toContain(0);
    expect(model.summary).toMatch(/no data/i);
  });

  test('chart-single-point', () => {
    const model = chartModel([row('2026-10-23', 5, 50, 2)], 'ctr', RANGE_7);
    expect(model.segments).toEqual([]);
    expect(model.dots).toHaveLength(1);
    const days = rangeDays(RANGE_7);
    expect(days).toHaveLength(7);
    const step = (plotRight - plotLeft) / (days.length - 1);
    expect(model.dots[0]!.x).toBeCloseTo(plotLeft + 3 * step, 1);
    expect(model.dots[0]!.date).toBe('2026-10-23');
    expect(model.dots[0]!.y).toBeGreaterThanOrEqual(plotTop);
    expect(model.dots[0]!.y).toBeLessThanOrEqual(plotBottom);
  });

  test('chart-days-filled-and-gaps', () => {
    const rows = [row('2026-10-20', 10, 100, 2), row('2026-10-21', 20, 200, 3), row('2026-10-23', 30, 300, 4), row('2026-10-24', 10, 100, 5)];
    const clicks = chartModel(rows, 'clicks', RANGE_7);
    // Google omits a day without impressions: inside the answered span it counts as no clicks. After
    // the last answered day there is no data yet: no value, and the line ends there.
    expect(clicks.points.map((p) => p.value)).toEqual([10, 20, 0, 30, 10, null, null]);
    expect(clicks.segments).toHaveLength(1);
    expect(clicks.segments[0]!.match(/[ML]/g)).toHaveLength(5);
    expect(clicks.lastDate).toBe('2026-10-24');
    // Answered to the range's end: every day has a value.
    expect(chartModel([...rows, row('2026-10-26', 1, 10, 2)], 'clicks', RANGE_7).points.map((p) => p.value)).toEqual([10, 20, 0, 30, 10, 0, 1]);
    // CTR has no value on an unanswered day: the line breaks there.
    const ctr = chartModel(rows, 'ctr', RANGE_7);
    expect(ctr.points.map((p) => p.value)).toEqual([0.1, 0.1, null, 0.1, 0.1, null, null]);
    expect(ctr.segments).toHaveLength(2);
    expect(ctr.dots).toEqual([]);
  });

  test('chart-position-inverted', () => {
    const rows = [row('2026-10-20', 10, 100, 1.5), row('2026-10-21', 10, 100, 8.2), row('2026-10-22', 10, 100, 4)];
    const model = chartModel(rows, 'position', RANGE_7);
    expect(model.inverted).toBe(true);
    const [best, worst] = [model.points[0]!, model.points[1]!];
    // The best (lowest) position is drawn higher up (a smaller y).
    expect(best.y!).toBeLessThan(worst.y!);
    // Ticks run top to bottom from the best position, evenly spaced; none is below position 1.
    expect(model.yTicks.every((t) => t.value >= 1)).toBe(true);
    expect(evenly(model.yTicks.map((t) => t.value))).toBe(true);
    expect(model.yTicks[0]!.value).toBe(1);
    const top = model.yTicks.reduce((a, b) => (a.pos < b.pos ? a : b));
    const bottom = model.yTicks.reduce((a, b) => (a.pos > b.pos ? a : b));
    expect(top.value).toBeLessThan(bottom.value);
    expect(top.pos).toBeCloseTo(plotTop, 5);
    // Clicks are not inverted.
    const clicks = chartModel(rows, 'clicks', RANGE_7);
    expect(clicks.inverted).toBe(false);
    expect(clicks.yTicks.find((t) => t.value === 0)!.pos).toBeCloseTo(plotBottom, 5);
  });

  test('chart-large-numbers', () => {
    const rows = [row('2026-10-20', 1_200_000, 40_000_000, 3), row('2026-10-21', 2_750_000, 55_000_000, 3)];
    const model = chartModel(rows, 'impressions', RANGE_7);
    expect(model.yTicks.map((t) => t.label)).toEqual(expect.arrayContaining(['0']));
    expect(model.yTicks.some((t) => /^\d+(\.\d)?M$/.test(t.label))).toBe(true);
    // Days after the last answered one have no value (nothing drawn).
    expect(model.points.slice(2).every((p) => p.y === null)).toBe(true);
    for (const point of model.points.filter((p) => p.y !== null)) {
      expect(point.y!).toBeGreaterThanOrEqual(plotTop - 1e-9);
      expect(point.y!).toBeLessThanOrEqual(plotBottom + 1e-9);
      expect(point.x).toBeGreaterThanOrEqual(plotLeft);
      expect(point.x).toBeLessThanOrEqual(plotRight);
    }
    // Thousands are compact too.
    expect(chartModel([row('2026-10-20', 1_500, 30_000, 3)], 'clicks', RANGE_7).yTicks.some((t) => /K$/.test(t.label))).toBe(true);
  });

  test('chart-ctr-percent-ticks', () => {
    const model = chartModel([row('2026-10-20', 10, 100, 2), row('2026-10-21', 3, 100, 2)], 'ctr', RANGE_7);
    expect(model.yTicks.every((t) => t.label.endsWith('%'))).toBe(true);
    expect(model.yTicks.map((t) => t.label)).toContain('0%');
    // Below 1%: two decimals.
    const low = chartModel([row('2026-10-20', 1, 1000, 2), row('2026-10-21', 8, 1000, 2)], 'ctr', RANGE_7);
    expect(low.yTicks.map((t) => t.label)).toEqual(['0%', '0.50%', '1%']);
  });

  test('chart-x-ticks', () => {
    const model = chartModel([row('2026-10-20', 1, 10, 2)], 'clicks', gscDateRange(28, NOW));
    expect(model.xTicks).toHaveLength(GSC_CHART.xTicks);
    expect(model.xTicks.map((t) => t.label)).toEqual(['Sep 29', 'Oct 12', 'Oct 26']);
    expect(model.xTicks[0]!.pos).toBeCloseTo(plotLeft, 5);
    expect(model.xTicks.at(-1)!.pos).toBeCloseTo(plotRight, 5);
  });

  test('chart-long-range-ticks', () => {
    // The longest range there is: 490 days (Jun 25, 2025 to Oct 26, 2026), a row every day.
    const range = { start: '2025-06-24', end: '2026-10-26' };
    expect(gscRangeDays(range)).toBe(GSC_MAX_RANGE_DAYS);
    const days = rangeDays(range);
    expect(days).toHaveLength(GSC_MAX_RANGE_DAYS);
    expect([days[0], days.at(-1)]).toEqual([range.start, range.end]);
    const rows = days.map((date, i) => row(date, 1_000 + (i % 50) * 37, 20_000 + i * 11, 1 + (i % 9)));
    for (const metric of ['clicks', 'impressions', 'ctr', 'position'] as const) {
      const model = chartModel(rows, metric, range);
      expect(model.points).toHaveLength(GSC_MAX_RANGE_DAYS);
      expect(model.segments).toHaveLength(1);
      for (const point of model.points) {
        expect(point.x).toBeGreaterThanOrEqual(plotLeft - 1e-9);
        expect(point.x).toBeLessThanOrEqual(plotRight + 1e-9);
        expect(point.y!).toBeGreaterThanOrEqual(plotTop - 1e-9);
        expect(point.y!).toBeLessThanOrEqual(plotBottom + 1e-9);
      }
      for (const tick of model.yTicks) {
        expect(tick.pos).toBeGreaterThanOrEqual(plotTop - 1e-9);
        expect(tick.pos).toBeLessThanOrEqual(plotBottom + 1e-9);
      }
      // First, middle and last stay, labelled by month over 90 days.
      expect(model.xTicks.map((t) => t.value)).toEqual([0, 244, 489]);
      expect(model.xTicks.map((t) => t.label)).toEqual(['Jun 2025', 'Feb 2026', 'Oct 2026']);
      expect(model.xTicks[0]!.pos).toBeCloseTo(plotLeft, 5);
      expect(model.xTicks.at(-1)!.pos).toBeCloseTo(plotRight, 5);
    }
    // 90 days is still labelled by day; 91 by month.
    expect(chartModel([], 'clicks', gscDateRange(90, NOW)).xTicks.map((t) => t.label)).toEqual(['Jul 29', 'Sep 11', 'Oct 26']);
    expect(chartModel([], 'clicks', gscDateRange(91, NOW)).xTicks.map((t) => t.label)).toEqual(['Jul 2026', 'Sep 2026', 'Oct 2026']);
  });

  test('chart-reported-days', () => {
    // A day filled with 0 has no mark: Search Console reported nothing for it.
    const rows = [row('2026-10-20', 10, 100, 2), row('2026-10-22', 30, 300, 4)];
    const early = chartModel(rows, 'clicks', RANGE_7);
    expect(early.marks.map((m) => m.date)).toEqual(['2026-10-20', '2026-10-22']);
    expect(early.last).toMatchObject({ label: '30 on Oct 22', x: early.points[2]!.x, anchor: 'start' });
    expect(early.last!.y).toBeLessThan(plotTop);
    // The gap runs from halfway to the first day without a value to the plot's end.
    expect(early.gap!.x).toBeCloseTo((early.points[2]!.x + early.points[3]!.x) / 2, 5);
    expect(early.gap!.x + early.gap!.width).toBeCloseTo(plotRight, 5);
    // Four of seven days are too narrow for the words; 26 of 28 aren't.
    expect(early.gap!.label).toBeNull();
    const month = gscDateRange(28, NOW);
    expect(chartModel([row(month.start, 3, 30, 2)], 'clicks', month).gap!.label).toBe('No data for Sep 30 – Oct 26');
    // Reported to the end: no gap, the value's words end at its day.
    const full = chartModel([...rows, row('2026-10-26', 5, 50, 2.25)], 'position', RANGE_7);
    expect(full.gap).toBeNull();
    expect(full.last).toMatchObject({ label: '2.3 on Oct 26', anchor: 'end' });
    // One day without: named alone. No row at all: nothing to name or shade.
    expect(chartModel([row('2026-10-25', 5, 50, 2)], 'clicks', RANGE_7).gap!.label).toBeNull();
    expect(chartModel([], 'clicks', RANGE_7)).toMatchObject({ marks: [], last: null, gap: null });
    // A long range marks only its lone values, and its day has a year.
    const long = chartModel([row('2026-05-01', 5, 50, 2), row('2026-05-02', 6, 60, 2)], 'clicks', { start: '2025-10-27', end: '2026-10-26' });
    expect(long.marks).toEqual([]);
    expect(long.last!.label).toBe('6 on May 2, 2026');
  });

  test('chart-summary', () => {
    const rows = [row('2026-10-20', 10, 100, 2), row('2026-10-21', 30, 200, 3), row('2026-10-22', 20, 300, 4)];
    const clicks = chartModel(rows, 'clicks', RANGE_7).summary;
    expect(clicks).toContain('data through Oct 22, 2026');
    expect(chartModel([...rows, row('2026-10-26', 0, 10, 5)], 'clicks', RANGE_7).summary).not.toContain('data through');
    expect(clicks).toContain('Clicks');
    expect(clicks).toContain('Oct 20, 2026');
    expect(clicks).toContain('Oct 26, 2026');
    expect(clicks).toContain('60 in total');
    expect(clicks).toContain('Oct 21 (30)');
    const position = chartModel(rows, 'position', RANGE_7).summary;
    expect(position).toContain('Average position');
    // Impression-weighted: (2·100 + 3·200 + 4·300) / 600.
    expect(position).toContain('3.3 on average');
    expect(position).toMatch(/lower is better/);
    expect(position).toContain('Oct 20 (2.0)');
    const ctr = chartModel(rows, 'ctr', RANGE_7).summary;
    expect(ctr).toContain('10.0% overall');
    expect(ctr).toContain('Oct 21 (15.0%)');
    // A rate's best day needs enough impressions: one click from one impression is not a 100% day.
    expect(GSC_RATE_HIGHLIGHT_MIN_IMPRESSIONS).toBe(10);
    const noisy = [...rows, row('2026-10-23', 1, 1, 1)];
    expect(chartModel(noisy, 'ctr', RANGE_7).summary).toContain('Oct 21 (15.0%)');
    expect(chartModel(noisy, 'position', RANGE_7).summary).toContain('Oct 20 (2.0)');
    const thin = chartModel([row('2026-10-20', 1, 3, 2), row('2026-10-21', 2, 5, 3)], 'ctr', RANGE_7).summary;
    expect(thin).not.toMatch(/highest|best/);
    expect(thin).toMatch(/overall\.$/);
  });
});
