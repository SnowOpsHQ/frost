import { DatabaseSync } from 'node:sqlite';
import { describe, expect, test } from 'vitest';
import { serpFiltersOf } from '@app/specs/rankings-url.spec';
import { captureFiltersSql } from '../capture-lookups';
import { pageKey } from '../checks';

// spec: specs/capture-db.feature.md — capture-lookup-indexes: what the index keeps of a landed URL reads
// as the URL does (`serpFiltersOf`, which the rankings file a reading under).
describe('landed-filters-read-as-the-url-does', () => {
  const db = new DatabaseSync(':memory:');
  const read = db.prepare(`SELECT ${captureFiltersSql()} AS landed FROM (SELECT ? AS page_url)`);
  const landed = (url: string) => read.get(url)!['landed'] as string | null;
  const filters = (url: string, engine: string) => {
    const query = landed(url);
    return query === null ? {} : serpFiltersOf(`https://landed.invalid/?${query}`, engine);
  };
  const HOST = 'https://www.google.com/search';

  test.each([
    // A bare name is a first, empty value: the one after it does not count.
    ['?q=tea&safe&safe=active', null],
    ['?safe&q=tea&safe=active', null],
    ['?q=tea&safe=active&safe', '&safe=active'],
    ['?q=tea&safe', null],
    ['?q=tea&safe=&safe=active', '&safe='],
    ['?q=tea&safe&tbs=qdr:w', '&tbs=qdr:w'],
    ['?q=tea&unsafe&safe=active', '&safe=active'],
    ['?q=tea&SAFE=off&safe=active', '&safe=active'],
    ['?', null],
    ['', null],
    // A name that may be a filter's once unescaped: the whole query, for `serpFiltersOf` to read.
    ['?q=tea&saf%65=active&ei=1', '&q=tea&saf%65=active&ei=1'],
    ['?%74%62%73=qdr:w', '&%74%62%73=qdr:w'],
    // No filter's name, whatever it says: a tracking parameter tells no landings apart.
    ['?q=tea&%65i=1', null],
    ['?q=100%25&oq%2D=2', null],
  ])('%s', (search, kept) => {
    const url = `${HOST}${search}`;
    expect(landed(url)).toBe(kept);
    for (const engine of ['google', 'duckduckgo', 'bing']) expect(filters(url, engine)).toEqual(serpFiltersOf(url, engine));
  });

  test('odd URLs', () => {
    // Deterministic (mulberry32): a failure names the URL.
    let seed = 20_261_222;
    const random = (n: number): number => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) % n;
    };
    const pick = <T>(from: readonly T[]): T => from[random(from.length)]!;
    const NAMES = ['safe', 'tbs', 'num', 'pws', 'df', 'kp', 'q', 'ei', 'saf', 'safer', 'atbs', 'kpp', '', '?safe', 'é', '+kp', 'kp+', '[df]', 'num[]', '*', "it's"];
    const VALUES = ['', '1', 'active', 'ACTIVE', 'qdr:w', 'a=b', 'safe=off', '?kp=1', '%26safe%3Doff', '%', '%7', '%zz', '+', 'é', '%C3%A9', '日本', 'x'.repeat(700), '"', '\\', "'"];
    const escaped = (name: string) => [...name].map((c) => (random(3) === 0 && c.charCodeAt(0) < 128 ? `%${c.charCodeAt(0).toString(16)[pick(['toLowerCase', 'toUpperCase'] as const)]()}` : c)).join('');
    const part = () => {
      const name = pick([(n: string) => n, (n: string) => n, (n: string) => n, (n: string) => n.toUpperCase(), escaped])(pick(NAMES));
      return pick([() => name, () => `${name}=`, () => `${name}=${pick(VALUES)}`, () => `${name}=${pick(VALUES)}`])();
    };
    const seen = { filtered: 0, plain: 0 };
    for (let i = 0; i < 6_000; i++) {
      const typed = `${HOST}?${Array.from({ length: random(7) }, part).join(pick(['&', '&', '&', '&&', '&?', ';']))}${pick(['', '', '#safe=active'])}`;
      const url = pageKey(typed);
      if (url === null) continue;
      for (const engine of ['google', 'duckduckgo']) {
        const expected = serpFiltersOf(url, engine);
        expect(filters(url, engine), url).toEqual(expected);
        seen[expected !== null && Object.keys(expected).length === 0 ? 'plain' : 'filtered'] += 1;
      }
    }
    // Enough of both to mean something.
    expect(Math.min(seen.filtered, seen.plain)).toBeGreaterThan(1_000);
  });
});
