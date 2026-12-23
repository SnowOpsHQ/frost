// Spec: specs/rankings.feature.md (Comparison) and specs/rankings.spec.ts (COMPARE_MOVEMENTS,
// SerpComparison, RANK_LIMITS).
import { expect, test } from 'vitest';
import { COMPARE_MOVEMENTS, RANK_LIMITS, type SerpObservation, type SerpReadyShape, type SerpResultShape, type SiteMatch } from '@app/specs/rankings.spec';
import { compareSerps } from '../index';
import { DAY, NOW, UNREADABLE, observe, organic, paramsOf, ready } from './serp-fixtures';

const SITE: SiteMatch = { owner: 'example.com', host: 'example.com', subdomains: true };
const RIVAL: SiteMatch = { owner: 'rival.org', host: 'rival.org', subdomains: true };

test('compare-two-readings', () => {
  // spec: rankings.feature.md — Comparison: per domain up/down/same/new/gone; features; site and competitors flagged
  const a = observe(
    ready([
      { type: 'featured-snippet', url: 'https://example.com/f' },
      organic('https://down.org/1'),
      organic('https://same.org/2'),
      { type: 'ad', url: 'https://ads.org/x' },
      organic('https://up.org/3'),
      organic('https://gone.org/4'),
      { type: 'people-also-ask', url: null, title: 'Is tea good?' },
      organic('https://example.com/5'),
      organic('https://rival.org/6'),
      organic('https://www.example.com/7'),
    ]),
    NOW - DAY,
  );
  const b = observe(
    ready(
      [
        { type: 'people-also-ask', url: null, title: 'Is tea good?' },
        organic('https://up.org/1'),
        organic('https://same.org/2'),
        organic('https://down.org/3'),
        { type: 'ai-overview', url: 'https://rival.org/ai' },
        organic('https://new.org/4'),
        organic('https://shop.rival.org/5'),
        organic('https://example.com/6'),
      ],
      { params: paramsOf({ query: 'tea' }) },
    ),
    NOW,
  );
  const comparison = compareSerps(a, b, { site: SITE, competitors: [RIVAL], readsFeature: () => true });
  expect(comparison.rows.map((row) => [row.domain, row.a?.position ?? null, row.b?.position ?? null, row.movement, row.change, row.role])).toEqual([
    ['up.org', 3, 1, 'up', 2, null],
    ['same.org', 2, 2, 'same', 0, null],
    ['down.org', 1, 3, 'down', -2, null],
    ['new.org', null, 4, 'new', null, null],
    ['rival.org', 6, 5, 'up', 1, 'competitor'],
    ['example.com', 5, 6, 'down', -1, 'site'],
    ['gone.org', 4, null, 'gone', null, null],
  ]);
  for (const row of comparison.rows) expect(COMPARE_MOVEMENTS).toContain(row.movement);
  expect(comparison.rows.find((row) => row.domain === 'example.com')!.a).toEqual({ position: 5, url: 'https://example.com/5' });
  expect(comparison.rows.some((row) => row.domain === 'ads.org')).toBe(false);
  expect(comparison.features).toEqual([
    { type: 'featured-snippet', a: true, b: false },
    { type: 'people-also-ask', a: true, b: true },
    { type: 'ai-overview', a: false, b: true },
  ]);
  expect(comparison.a).toEqual({ readingId: a.id, at: NOW - DAY, params: a.params, filters: {}, status: 'ready', organicRead: 7, organicUnnamed: 0, complete: true, featuresComplete: true, features: ['featured-snippet', 'people-also-ask'] });
  expect(comparison.b).toMatchObject({ readingId: b.id, status: 'ready', organicRead: 6, features: ['people-also-ask', 'ai-overview'] });
  expect(comparison.site?.a).toMatchObject({ outcome: 'ranked', position: 5, alsoIn: ['featured-snippet'] });
  expect(comparison.site?.b).toMatchObject({ outcome: 'ranked', position: 6 });
  expect(comparison.truncated).toBe(false);
  // The site's points use the full rule (exact host, subdomains off); its row is flagged by owner domain.
  const exact = compareSerps(a, b, { site: { ...SITE, host: 'shop.example.com', subdomains: false } });
  expect(exact.site?.a.outcome).toBe('not-found');
  expect(exact.rows.find((row) => row.domain === 'example.com')!.role).toBe('site');
  expect(exact.rows.find((row) => row.domain === 'rival.org')!.role).toBeNull();
  // No site: no site points; an unreadable side has no organic results.
  const half = compareSerps(observe(UNREADABLE, NOW - DAY), b, { site: null });
  expect(half.site).toBeNull();
  expect(half.a).toMatchObject({ status: 'unreadable', organicRead: 0, features: [] });
  expect(half.rows).not.toHaveLength(0);
  expect(half.rows.every((row) => row.movement === 'unknown')).toBe(true);
});

test('compare-claims-only-what-was-read', () => {
  // spec: rankings.feature.md — Comparison: new and gone need the other side read whole
  const whole = observe(ready([organic('https://both.org/1'), organic('https://only.org/2')]), NOW);
  const movements = (a: SerpObservation, b: SerpObservation) => Object.fromEntries(compareSerps(a, b, { site: null }).rows.map((row) => [row.domain, row.movement]));
  const unreadable = observe(UNREADABLE, NOW - DAY);
  expect(movements(whole, unreadable)).toEqual({ 'both.org': 'unknown', 'only.org': 'unknown' });
  expect(movements(unreadable, whole)).toEqual({ 'both.org': 'unknown', 'only.org': 'unknown' });
  // A reader cap cut the organic results: what is read is compared, what is missing may be further down.
  const snapshot = ready([organic('https://x.org/1'), organic('https://both.org/2')]);
  const cut = observe({ ...snapshot, ownership: { ...snapshot.ownership, complete: false } }, NOW - DAY);
  expect(movements(cut, whole)).toEqual({ 'both.org': 'up', 'only.org': 'unknown', 'x.org': 'gone' });
  expect(movements(whole, cut)).toEqual({ 'both.org': 'down', 'only.org': 'unknown', 'x.org': 'new' });
  // Both read whole: new and gone, as before.
  expect(movements(observe(ready([organic('https://both.org/1')]), NOW - DAY), whole)).toEqual({ 'both.org': 'same', 'only.org': 'new' });
});

test('compare-counts-organic-results-without-a-domain', () => {
  // spec: rankings.feature.md — Comparison: a result whose redirect could not be resolved is in no row, and counted
  const [first, second] = [ready([organic('https://a.org/1'), organic('https://b.org/2')]), ready([organic('https://a.org/1')])];
  const hidden = (snapshot: SerpReadyShape, ranks: readonly number[]): SerpReadyShape => ({ ...snapshot, results: snapshot.results.map((result) => (ranks.includes(result.rank) ? { ...result, url: null, domain: null } : result)) });
  const none = compareSerps(observe(hidden(first, [1, 2]), NOW - DAY), observe(hidden(second, [1]), NOW), { site: SITE });
  expect(none.rows).toEqual([]);
  expect([none.a.organicRead, none.a.organicUnnamed, none.b.organicRead, none.b.organicUnnamed]).toEqual([2, 2, 1, 1]);
  const some = compareSerps(observe(hidden(first, [1]), NOW - DAY), observe(second, NOW), { site: SITE });
  expect(some.rows.map((row) => row.domain)).toEqual(['a.org', 'b.org']);
  expect([some.a.organicUnnamed, some.b.organicUnnamed]).toEqual([1, 0]);
});

test('compare-features-only-where-read', () => {
  // spec: rankings.feature.md — Comparison: a missing feature is `false` only of a page read to its end, by a source that looks for it
  const shop = { type: 'shopping', url: 'https://shop.org/' } as const;
  const [withShop, without] = [ready([organic('https://x.org/1'), shop]), ready([organic('https://x.org/1')])];
  const cell = (snapshot: SerpReadyShape, reads?: (observation: SerpObservation, type: string) => boolean) => {
    const comparison = compareSerps(observe(withShop, NOW - DAY), observe(snapshot, NOW), { site: null, ...(reads ? { readsFeature: reads } : {}) });
    return [comparison.features[0]!.a, comparison.features[0]!.b, comparison.b.complete, comparison.b.featuresComplete];
  };
  expect(cell(without, () => true)).toEqual([true, false, true, true]);
  // The cap took other results than the organic ones: those are whole, the features are not.
  expect(cell({ ...without, truncated: true }, () => true)).toEqual([true, null, true, false]);
  // One that was read is there, however the page was cut.
  expect(cell({ ...withShop, truncated: true }, () => true)).toEqual([true, true, true, false]);
  // Read to its end by a source that never looks for it, one frost knows nothing of, and one that throws.
  expect(cell(without, (observation, type) => observation.snapshot !== without && type === 'shopping')).toEqual([true, null, true, true]);
  expect(cell(without)).toEqual([true, null, true, true]);
  expect(cell(without, () => { throw new Error('no'); })).toEqual([true, null, true, true]);
  expect(compareSerps(observe(withShop, NOW - DAY), observe(UNREADABLE, NOW), { site: null, readsFeature: () => true }).features).toEqual([{ type: 'shopping', a: true, b: null }]);
});

test('compare-is-bounded', () => {
  // spec: rankings.feature.md — Comparison: at most RANK_LIMITS.maxRows rows, the site's and competitors' kept; never throws
  const many = (count: number, offset: number, extra: readonly string[] = []): SerpReadyShape => {
    const domains = [...Array.from({ length: count }, (_, i) => `d${i + offset}.org`), ...extra];
    const results: SerpResultShape[] = domains.map((domain, i) => ({ rank: i + 1, type: 'organic', position: i + 1, featureSlot: null, title: domain, url: `https://${domain}/`, redirected: false, domain }));
    return { ...ready([organic('https://x.org/')]), results, ownership: { page: 1, organic: results.length, complete: true, domains: [] } };
  };
  const a = observe(many(300, 0), NOW - DAY);
  const b = observe(many(300, 200, ['rival.org', 'example.com']), NOW);
  const comparison = compareSerps(a, b, { site: SITE, competitors: [RIVAL] });
  expect(comparison.rows).toHaveLength(RANK_LIMITS.maxRows);
  expect(comparison.truncated).toBe(true);
  expect(comparison.rows.find((row) => row.domain === 'example.com')).toMatchObject({ role: 'site', movement: 'new', b: { position: 302 } });
  expect(comparison.rows.find((row) => row.domain === 'rival.org')).toMatchObject({ role: 'competitor', movement: 'new' });
  expect(comparison.rows[0]).toMatchObject({ domain: 'd200.org', movement: 'up' });
  const bs = comparison.rows.map((row) => row.b?.position ?? Number.POSITIVE_INFINITY);
  expect(bs.every((value, i) => i === 0 || bs[i - 1]! <= value)).toBe(true);
  // Garbage never throws.
  const junk = [null, undefined, 3, {}, { id: 'x', snapshot: { status: 'ready', results: [null, { type: 'organic', position: 'one', domain: 5 }] } }] as unknown as SerpObservation[];
  for (const x of junk) for (const y of junk) expect(() => compareSerps(x, y, { site: SITE, competitors: [RIVAL] })).not.toThrow();
  expect(() => compareSerps(a, b, null as never)).not.toThrow();
  expect(compareSerps(null as never, null as never, { site: null }).rows).toEqual([]);
});
