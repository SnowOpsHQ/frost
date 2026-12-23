// Spec: specs/seo-speed.spec.ts (VITAL_THRESHOLDS, INP_HINT, SNAPSHOT_PERFORMANCE_RULES, NAVIGATION_PHASE_MIN_WIDTH)
// Acceptance: specs/seo-speed.feature.md (Renderer helpers)
import { describe, expect, test } from 'vitest';
import type { Finding, NavigationReport, SeoAudit, SpeedReport, VitalReading } from '@app/seo-core';
import { INP_HINT, LOADED_HIDDEN_HINT, NAVIGATION_PHASE_MIN_WIDTH, SPEED_SOURCE_LABELS, WAYLAND_HINT, WAYLAND_PAINT_NOTE } from '@app/specs/seo-speed.spec';
import { agoText, largestNone, barWidth, loadTimeline, meterGeometry, missingVitalText, speedNotes, openableResource, requestWords, shareText, shownSpeed, sizeText, thirdPartyShare, rowWords, speedIssues, speedIssuesAnswer, speedVerdict, speedVerdictMark, waterfall } from '../speed-view';

const finding = (ruleId: string, severity: Finding['severity']): Finding => ({ ruleId: ruleId as Finding['ruleId'], category: 'performance', severity, title: ruleId, why: '', fix: '', details: { facts: [], samples: [] } });

describe('speed view helpers', () => {
  test('meter-geometry', () => {
    // LCP: the scale is 0…6 s (1.5 × poor); good ends at 2.5 s, poor starts at 4 s.
    expect(meterGeometry('lcp', 3_000)).toEqual({ good: 41.7, poor: 66.7, marker: 50 });
    expect(meterGeometry('lcp', 60_000).marker).toBe(100);
    expect(meterGeometry('cls', null).marker).toBeNull();
    expect(meterGeometry('cls', 0).marker).toBe(0);
  });

  test('missing-vital-text', () => {
    const ok = { loadedHidden: false, paintUnavailable: false };
    expect(missingVitalText({ metric: 'inp', value: null, band: null }, ok)).toBe(INP_HINT);
    expect(INP_HINT).toBe('Interact with the page');
    expect(missingVitalText({ metric: 'lcp', value: null, band: null }, { ...ok, loadedHidden: true })).toBe(LOADED_HIDDEN_HINT);
    expect(missingVitalText({ metric: 'cls', value: null, band: null }, { ...ok, loadedHidden: true })).toBe(LOADED_HIDDEN_HINT);
    expect(missingVitalText({ metric: 'lcp', value: null, band: null }, ok)).toBe('Not reported yet');
    expect(missingVitalText({ metric: 'lcp', value: 1, band: 'good' }, ok)).toBeNull();
    // Native Wayland without paint timing: the paint metrics say why; TTFB and INP do not.
    for (const metric of ['lcp', 'fcp', 'cls'] as const) expect(missingVitalText({ metric, value: null, band: null }, { ...ok, paintUnavailable: true })).toBe(WAYLAND_HINT);
    expect(missingVitalText({ metric: 'inp', value: null, band: null }, { ...ok, paintUnavailable: true })).toBe(INP_HINT);
  });

  const reading = (metric: VitalReading['metric'], value: number | null): VitalReading => ({ metric, value, band: value === null ? null : 'good' });
  test('speed-verdict-counts-what-is-measured', () => {
    const vitals = [reading('lcp', 320), reading('cls', 0), reading('inp', null), reading('fcp', 320), reading('ttfb', 25)];
    expect(speedVerdict({ verdict: 'good', vitals })).toBe('Good so far');
    // speed-verdict-so-far-has-no-check: a check is of every vital; what was seen to be wrong is so already.
    expect(speedVerdictMark({ verdict: 'good', vitals })).toBe('unchecked');
    expect(speedVerdictMark({ verdict: 'needs-improvement', vitals })).toBe('warning');
    expect(speedVerdictMark({ verdict: 'poor', vitals })).toBe('error');
    expect(speedVerdictMark({ verdict: null, vitals })).toBe('unchecked');
    expect(speedVerdictMark(null)).toBe('unchecked');
    // INP can only lower it: a poor page stays poor, a good one with every vital measured is good.
    expect(speedVerdict({ verdict: 'poor', vitals })).toBe('Poor');
    expect(speedVerdict({ verdict: 'needs-improvement', vitals })).toBe('Needs improvement so far');
    expect(speedVerdict({ verdict: 'good', vitals: vitals.map((one) => (one.metric === 'inp' ? reading('inp', 40) : one)) })).toBe('Good');
    expect(speedVerdict({ verdict: null, vitals: [] })).toBe('Not enough data yet');
    expect(speedVerdict(null)).toBe('Not measured yet');
  });

  test('load-timeline', () => {
    const navigation = { ttfb: 25, load: 158 } as NavigationReport;
    const page = loadTimeline({ navigation, vitals: [reading('lcp', 320), reading('fcp', 320.4), reading('ttfb', 25)] });
    expect(page.moments.map(({ label, ms, x }) => [label, Math.round(ms), Math.round(x)])).toEqual([['First byte', 25, 8], ['Load', 158, 49], ['Largest paint, first paint', 320, 100]]);
    expect(page.missing).toEqual([]);
    expect(loadTimeline({ navigation, vitals: [reading('fcp', 320), reading('lcp', 320)] }).moments.at(-1)?.label).toBe('First and largest paint');
    // In the order they happened, and what was not measured is named, not placed.
    const slow = loadTimeline({ navigation: { ttfb: 100, load: null } as NavigationReport, vitals: [reading('fcp', 400), reading('lcp', null)] });
    expect(slow.moments.map((moment) => moment.label)).toEqual(['First byte', 'First paint']);
    expect(slow.missing).toEqual(['Load', 'Largest paint']);
    expect(loadTimeline({ navigation: null, vitals: [] })).toEqual({ moments: [], missing: ['First byte', 'Load', 'First paint', 'Largest paint'] });
  });

  test('speed-issues-answer', () => {
    expect(speedIssuesAnswer([], { read: 'full' })).toEqual({ text: 'None', status: null });
    expect(speedIssuesAnswer([], { read: 'part' })).toEqual({ text: 'None in what was measured', status: null });
    // Nothing measured is not "None"; what the page's HTML shows still counts.
    expect(speedIssuesAnswer([], null)).toEqual({ text: 'Not measured yet', status: null });
    expect(speedIssuesAnswer([finding('a', 'warning')], null)).toEqual({ text: '1 to fix', status: 'warning' });
    expect(speedIssuesAnswer([finding('a', 'info')], { read: 'full' })).toEqual({ text: '1 notice', status: null });
    expect(speedIssuesAnswer([finding('a', 'warning'), finding('b', 'info')], { read: 'full' })).toEqual({ text: '1 to fix', status: 'warning' });
  });

  test('speed-notes', () => {
    const base = { softNavigation: false, paintUnavailable: false, resourcesLow: false, bufferFull: false };
    expect(speedNotes(base).map((n) => n.id)).toEqual(['iframes']);
    expect(speedNotes({ softNavigation: true, paintUnavailable: true, resourcesLow: true, bufferFull: true }).map((n) => n.id)).toEqual(['wayland', 'soft-navigation', 'low-resources', 'buffer-full', 'iframes']);
    expect(speedNotes({ ...base, paintUnavailable: true })[0]!.text).toBe(WAYLAND_PAINT_NOTE);
    expect(WAYLAND_PAINT_NOTE).toContain('--ozone-platform=x11');
    expect(SPEED_SOURCE_LABELS).toEqual({ live: 'Live', audit: 'At audit time' });
  });

  test('waterfall-geometry', () => {
    const nav: NavigationReport = {
      type: 'navigate',
      redirectCount: 0,
      spans: [
        { phase: 'dns', start: 0, end: 1 },
        { phase: 'request', start: 10, end: 100 },
        { phase: 'response', start: 100, end: 200 },
      ],
      durations: { redirect: 0, dns: 1, connect: 0, tls: 0, request: 90, response: 100 },
      ttfb: 100,
      domInteractive: 300,
      domContentLoaded: 400,
      load: 1_000,
    };
    const row = waterfall(nav);
    expect(row.end).toBe(1_000);
    // DNS (0.1 of the axis) is drawn at the minimum; the request starts where it ends (1.5, not its real 1)
    // and ends at its real end; the response is where it is.
    expect(NAVIGATION_PHASE_MIN_WIDTH).toBe(1.5);
    expect(row.bars).toEqual([
      { phase: 'dns', x: 0, width: 1.5 },
      { phase: 'request', x: 1.5, width: 8.5 },
      { phase: 'response', x: 10, width: 10 },
    ]);
    expect(row.markers).toEqual([
      { id: 'dcl', label: 'DOMContentLoaded', x: 40, ms: 400 },
      { id: 'load', label: 'Load', x: 100, ms: 1_000 },
    ]);
    // Before the load event the row ends at the last phase.
    expect(waterfall({ ...nav, domContentLoaded: null, load: null }).end).toBe(200);
  });

  test('waterfall-shows-every-phase', () => {
    const at = (spans: NavigationReport['spans'], load: number | null): NavigationReport => ({ type: 'navigate', redirectCount: 0, spans, durations: { redirect: 0, dns: 0, connect: 0, tls: 0, request: 0, response: 0 }, ttfb: 0, domInteractive: null, domContentLoaded: null, load });
    // Four short phases in a row (a local page): each is drawn at the minimum, one after another, and the
    // long one after them keeps its real end; none covers another.
    const short = waterfall(
      at(
        [
          { phase: 'dns', start: 0, end: 1 },
          { phase: 'connect', start: 1, end: 2 },
          { phase: 'tls', start: 2, end: 3 },
          { phase: 'request', start: 3, end: 4 },
          { phase: 'response', start: 4, end: 500 },
        ],
        1_000,
      ),
    );
    expect(short.bars).toEqual([
      { phase: 'dns', x: 0, width: 1.5 },
      { phase: 'connect', x: 1.5, width: 1.5 },
      { phase: 'tls', x: 3, width: 1.5 },
      { phase: 'request', x: 4.5, width: 1.5 },
      { phase: 'response', x: 6, width: 44 },
    ]);
    // A short last phase at the axis's end (before the load event): pulled back inside it, the phase
    // before it ending where it starts.
    const late = waterfall(
      at(
        [
          { phase: 'request', start: 0, end: 999 },
          { phase: 'response', start: 999, end: 1_000 },
        ],
        null,
      ),
    );
    expect(late.bars).toEqual([
      { phase: 'request', x: 0, width: 98.5 },
      { phase: 'response', x: 98.5, width: 1.5 },
    ]);
    // The pulled-back row moves a long phase's end: the 999ms request ends at 98.5, not its real 99.9.
    expect(late.bars[0]!.x + late.bars[0]!.width).toBe(98.5);
    // A phase between the minimum and about twice it, after a widened one, has its end pushed: Connect
    // (1–17ms of 1,000) is drawn to 3.0, not its real 1.7; a 1–21ms request to 3.0 (30ms), not 2.1.
    const pushed = (phase: 'connect' | 'request', end: number) => waterfall(at([{ phase: 'dns', start: 0, end: 1 }, { phase, start: 1, end }], 1_000)).bars;
    expect(pushed('connect', 17)).toEqual([
      { phase: 'dns', x: 0, width: 1.5 },
      { phase: 'connect', x: 1.5, width: 1.5 },
    ]);
    expect(pushed('request', 21)[1]).toEqual({ phase: 'request', x: 1.5, width: 1.5 });
    // A long redirect, then five short phases before the load event: pulled back from the axis's end, the
    // starts move by up to 7.1 and the redirect's end by 6.9, each under n × the minimum (6 × 1.5).
    const drift = waterfall(
      at(
        [
          { phase: 'redirect', start: 0, end: 900 },
          { phase: 'dns', start: 900, end: 901 },
          { phase: 'connect', start: 901, end: 902 },
          { phase: 'tls', start: 902, end: 903 },
          { phase: 'request', start: 903, end: 904 },
          { phase: 'response', start: 904, end: 905 },
        ],
        null,
      ),
    );
    expect(drift.bars).toEqual([
      { phase: 'redirect', x: 0, width: 92.5 },
      { phase: 'dns', x: 92.5, width: 1.5 },
      { phase: 'connect', x: 94, width: 1.5 },
      { phase: 'tls', x: 95.5, width: 1.5 },
      { phase: 'request', x: 97, width: 1.5 },
      { phase: 'response', x: 98.5, width: 1.5 },
    ]);
    // The markers stay real, so a pushed bar can pass one: the 3–5ms response draws from 4.5 to 6.0 while
    // DOMContentLoaded (12ms of 300) sits at 4.0. The legend gives each phase's real duration.
    const passing = waterfall({
      ...at(
        [
          { phase: 'dns', start: 0, end: 1 },
          { phase: 'connect', start: 1, end: 2 },
          { phase: 'request', start: 2, end: 3 },
          { phase: 'response', start: 3, end: 5 },
        ],
        300,
      ),
      domContentLoaded: 12,
    });
    expect(passing.bars.at(-1)).toEqual({ phase: 'response', x: 4.5, width: 1.5 });
    expect(passing.markers[0]).toMatchObject({ id: 'dcl', x: 4 });
    // Any row: every phase at least the minimum, in order, none overlapping, all inside the axis; no start
    // or end more than n × the minimum from its real place.
    const real = (row: typeof short, spans: NavigationReport['spans'], end: number) =>
      row.bars.map((bar, i) => Math.max(Math.abs(bar.x - (spans[i]!.start / end) * 100), Math.abs(bar.x + bar.width - (spans[i]!.end / end) * 100)));
    for (const offset of real(drift, [0, 900, 901, 902, 903, 904].map((start, i) => ({ phase: 'dns', start, end: [900, 901, 902, 903, 904, 905][i]! })), 905)) expect(offset).toBeLessThanOrEqual(6 * NAVIGATION_PHASE_MIN_WIDTH);
    for (const row of [short, late, drift, passing]) {
      let right = 0;
      for (const bar of row.bars) {
        expect(bar.width).toBeGreaterThanOrEqual(NAVIGATION_PHASE_MIN_WIDTH);
        expect(bar.x).toBeGreaterThanOrEqual(right - 1e-9);
        right = bar.x + bar.width;
      }
      expect(right).toBeLessThanOrEqual(100 + 1e-9);
    }
  });

  test('bars-and-shares', () => {
    expect([barWidth(0, 10), barWidth(1, 1_000), barWidth(5, 10), barWidth(20, 10), barWidth(3, 0)]).toEqual([0, 1, 50, 100, 0]);
    expect([shareText(0, 10), shareText(1, 1_000), shareText(1, 3), shareText(5, 0)]).toEqual(['0%', '<1%', '33%', '0%']);
  });

  test('speed-sizes-say-what-is-known', () => {
    expect([sizeText(0, 0, 0), sizeText(1_200, 3, 0), sizeText(1_200, 3, 1), sizeText(0, 2, 2)]).toEqual(['0 B', '1.2 kB', '1.2 kB+', 'size unavailable']);
    const requests = { total: 10, itemised: 10, notItemised: 0, transfer: 900, decoded: 2_000, weight: 1_000, unavailable: 0, cached: 1 };
    const of = (changes: Partial<typeof requests>, counted = true, largest = 3) => requestWords({ requests: { ...requests, ...changes }, largest: Array(largest).fill({}) as never, thirdParty: { hostTotal: 4 } as never }, counted);
    expect(of({})).toEqual({ count: '10', weight: '1.0 kB', transfer: '900 B', decoded: '2.0 kB', largest: '3', hosts: '4' });
    expect(of({ unavailable: 2 })).toMatchObject({ count: '10', weight: '1.0 kB+', transfer: '900 B+', largest: '3 with a known size', hosts: '4' });
    expect(of({ unavailable: 10, weight: 0, transfer: 0, decoded: 0 }, true, 0)).toMatchObject({ weight: 'size unavailable', transfer: 'size unavailable', decoded: 'size unavailable', largest: 'No sizes' });
    expect(of({ total: 900, notItemised: 890 })).toMatchObject({ count: '900', weight: '1.0 kB', largest: '3 in the first 10 requests', hosts: '4+' });
    // A thousand itemised with no size, then one of 900 bytes: the largest are known of the itemised alone.
    expect(of({ total: 1_001, itemised: 1_000, notItemised: 1, unavailable: 1_000, weight: 900 }, true, 0)).toMatchObject({ weight: '900 B+', largest: 'No sizes in the first 1,000 requests' });
    expect(of({ total: 1_001, itemised: 1_000, notItemised: 1 })).toMatchObject({ largest: '3 in the first 1,000 requests' });
    expect(largestNone({ ...requests, notItemised: 1, itemised: 1_000 })).toBe('No sizes in the first 1,000 requests.');
    expect(largestNone(requests)).toBe('No request reported a size.');
    expect(largestNone(requests, false)).toBe('No request seen reported a size.');
    // Each type's row, and each host's: a floor too, when requests are missing from the list.
    const row = { requests: 2, weight: 500, unavailable: 0 };
    expect(rowWords(row, requests, true)).toEqual({ count: '2', weight: '500 B' });
    expect(rowWords(row, requests, false)).toEqual({ count: '2+', weight: '500 B+' });
    expect(rowWords({ requests: 0, weight: 0, unavailable: 0 }, { ...requests, notItemised: 1 }, true)).toEqual({ count: '0+', weight: '0 B+' });
    expect(rowWords({ ...row, weight: 0, unavailable: 2 }, requests, false)).toEqual({ count: '2+', weight: 'size unavailable' });
    // The browser's log was full, or began late.
    expect(of({}, false)).toMatchObject({ count: '10+', weight: '1.0 kB+', hosts: '4+' });

    // 100 third-party bytes of the 100 itemised ones; 900 more whose host nobody knows.
    const share = (changes: Partial<typeof requests>, itemised: number, third: number, counted = true, unavailable = changes.unavailable ?? 0) => thirdPartyShare({ requests: { ...requests, ...changes }, byType: [{ weight: itemised, unavailable }] as never, thirdParty: { requests: 5, weight: third } as never }, counted);
    expect(share({}, 1_000, 100)).toEqual({ requests: '50%', ofRequests: 'of requests', bytes: '10%', ofBytes: 'of bytes' });
    expect(share({ total: 900, notItemised: 890 }, 100, 100)).toEqual({ requests: '50%', ofRequests: 'of the first 10 requests', bytes: '100%', ofBytes: 'of their bytes' });
    expect(share({ unavailable: 2 }, 1_000, 100)).toMatchObject({ bytes: '10%', ofBytes: 'of the bytes known for them' });
    expect(share({ unavailable: 10 }, 0, 0).bytes).toBeNull();
    // The one with no size is past the itemised ones: their share is of all their bytes.
    expect(share({ total: 900, notItemised: 890, unavailable: 1 }, 100, 100, true, 0).ofBytes).toBe('of their bytes');
    expect(share({}, 1_000, 100, false)).toMatchObject({ ofRequests: 'of the requests seen', ofBytes: 'of their bytes' });
  });

  test('shown-speed-prefers-live-for-this-url', () => {
    const live = { url: 'https://a.example/', findings: [] } as unknown as SpeedReport;
    const fromAudit = { url: 'https://a.example/', findings: [] } as unknown as SpeedReport;
    const audit = { performance: fromAudit, findings: [] } as unknown as SeoAudit;
    expect(shownSpeed('https://a.example/', { status: 'ready', url: 'https://a.example/', report: live }, audit)).toEqual({ report: live, source: 'live' });
    // A live answer for another URL, or none yet: the audit's measurement.
    expect(shownSpeed('https://a.example/b', { status: 'ready', url: 'https://a.example/', report: live }, audit)).toEqual({ report: fromAudit, source: 'audit' });
    expect(shownSpeed('https://a.example/', { status: 'unavailable', url: 'https://a.example/', reason: 'timeout' }, audit).source).toBe('audit');
    expect(shownSpeed('https://a.example/', null, { ...audit, performance: null })).toEqual({ report: null, source: null });
  });

  test('speed-issues-merge-measured-and-snapshot-rules', () => {
    const report = { findings: [finding('cls-needs-improvement', 'info'), finding('lcp-poor', 'warning')] };
    const audit = { findings: [finding('render-blocking-scripts', 'warning'), finding('lcp-poor', 'warning'), finding('title-missing', 'error')] };
    // The audit's measured findings are replaced by the live ones; only its snapshot rules are taken.
    expect(speedIssues(report, audit).map((f) => f.ruleId)).toEqual(['lcp-poor', 'render-blocking-scripts', 'cls-needs-improvement']);
    expect(speedIssues(null, audit).map((f) => f.ruleId)).toEqual(['render-blocking-scripts']);
  });

  test('openable-resources-and-ago', () => {
    expect(openableResource('https://example.com/a.js', false)).toBe(true);
    expect(openableResource('https://example.com/a.js', true)).toBe(false);
    expect(openableResource('data:image/png;base64,AAAA', false)).toBe(false);
    expect(openableResource('javascript:alert(1)', false)).toBe(false);
    expect([agoText(1_000, 1_500), agoText(0, 5_000), agoText(0, 125_000)]).toEqual(['just now', '5 s ago', '2 min ago']);
  });
});
