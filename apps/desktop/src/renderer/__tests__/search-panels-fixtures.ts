// A result page and a probe run, as main answers them, for the SERP and Visibility panels' tests.
import type { TabState } from '@app/specs/browser.spec';
import { SERP_RESULT_TYPES } from '@app/specs/serp-selector-pack.spec';
import type { SerpTabState } from '@app/specs/serp-service.schema';
import type { SerpReady } from '@app/specs/serp-snapshot.schema';
import type { SearchParams } from '@app/specs/serp-search-params.schema';

export const searchUrl = (query: string) => `https://www.google.com/search?q=${encodeURIComponent(query)}`;
export const tabAt = (url: string, documentSeq = 1) => ({ id: 1, url, documentSeq, title: '', loading: false, error: null, crashed: false, highlight: 'off' }) as unknown as TabState;

const paramsOf = (query: string): SearchParams => ({ engine: 'google', engineLabel: 'Google', query, gl: null, hl: null, device: 'desktop', page: 1, offset: null, url: searchUrl(query) });

/** A page with one organic result for each of `owners`, then a snippet of `snippet`'s. */
export function snapshotOf(query: string, owners: readonly string[], cut = false, snippet = 'answers.example'): SerpReady {
  const results: SerpReady['results'] = owners.map((domain, i) => ({ rank: i + 1, type: 'organic', position: i + 1, featureSlot: null, title: `Result ${i + 1}`, url: `https://${domain}/`, redirected: false, domain }));
  results.push({ rank: owners.length + 1, type: 'featured-snippet', position: null, featureSlot: 1, title: 'A snippet', url: `https://${snippet}/`, redirected: false, domain: snippet });
  const counts = Object.fromEntries(SERP_RESULT_TYPES.map((type) => [type, type === 'organic' ? owners.length : type === 'featured-snippet' ? 1 : 0])) as SerpReady['composition']['counts'];
  const domains = [...new Set(owners)].map((domain) => {
    const positions = owners.flatMap((owner, i) => (owner === domain ? [i + 1] : []));
    return { domain, count: positions.length, share: positions.length / owners.length, positions, best: positions[0]! };
  });
  return { status: 'ready', params: paramsOf(query), packVersion: 1, results, composition: { counts, features: [] }, ownership: { page: 1, organic: owners.length, complete: !cut, domains }, truncated: cut };
}

export function readingOf(snapshot: SerpReady, version: number, documentSeq = 1, url = snapshot.params.url): SerpTabState {
  return {
    version,
    tabId: 1,
    serp: { status: 'ready', tabId: 1, documentSeq, url, readAt: 1_700_000_000_000, snapshot },
    outlines: false,
    intent: null,
    pack: { state: 'ready', version: 1, source: 'bundled', published: null, lastUpdate: null, checking: false },
    paramNames: { query: 'q', gl: 'gl', hl: 'hl' },
  };
}
