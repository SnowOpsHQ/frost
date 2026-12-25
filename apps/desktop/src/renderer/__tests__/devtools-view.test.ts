// Spec: specs/devtools.spec.ts (DEVTOOLS_HEIGHT, DEVTOOLS_TABS, DEVTOOLS_DEFAULT_OPEN, NETWORK_SEARCH_MAX_CHARS, ISSUE_SORT_KEYS,
// ISSUE_FALLBACK_PANEL), specs/seo-sidebar.spec.ts (SEO_PANELS)
// Acceptance: specs/devtools.feature.md (Chrome helpers)
import { describe, expect, test } from 'vitest';
import {
  DEFAULT_DEVTOOLS_TAB,
  DEVTOOLS_DEFAULT_OPEN,
  DEVTOOLS_HEIGHT,
  DEVTOOLS_REFRESH_MIN_MS,
  DEVTOOLS_WATCH_BACKOFF_MS,
  DEVTOOLS_WATCH_EVICTED,
  ISSUE_FALLBACK_PANEL,
  NETWORK_SEARCH_MAX_CHARS,
  type NetworkEntry,
  type NetworkLogAnswer,
} from '@app/specs/devtools.spec';
import { SEO_CATEGORIES, SEO_CATEGORY_LABELS } from '@app/specs/seo-rules.spec';
import { SEO_PANELS } from '@app/specs/seo-sidebar.spec';
import { WORKSPACE_GAP, WORKSPACE_GAP_TIGHT } from '@app/specs/workspace-layout.spec';
import {
  clampHeight,
  cookieFlags,
  drawerColumn,
  maxHeight,
  filterNetwork,
  formatBytes,
  formatDuration,
  formatExpiry,
  heightAfterKey,
  heightFromStorage,
  isFailed,
  mergeRows,
  networkTypes,
  requestMark,
  requestName,
  storageSummary,
  worstFirst,
  watchStep,
  NO_NETWORK_FILTER,
  openFromStorage,
  issueCategoryLabel,
  panelForCategory,
  shortName,
  sortIssues,
  statusLabel,
  tabFromStorage,
  waterfall,
  WATERFALL_MIN_WIDTH,
  WATERFALL_WIDTH,
} from '../devtools-view';

type Row = Pick<NetworkEntry, 'key' | 'type' | 'thirdParty' | 'state' | 'status' | 'url' | 'method' | 'startedAt' | 'durationMs'>;
const row = (over: Partial<Row>): Row => ({ key: 1, type: 'script', thirdParty: false, state: 'done', status: 200, url: 'https://www.example.com/app.js', method: 'GET', startedAt: 0, durationMs: 10, ...over });

describe('devtools drawer helpers', () => {
  test('drawer-height-clamped', () => {
    expect(heightFromStorage(null)).toBe(DEVTOOLS_HEIGHT.default);
    expect(heightFromStorage('abc')).toBe(DEVTOOLS_HEIGHT.default);
    expect(heightFromStorage('-5')).toBe(DEVTOOLS_HEIGHT.default);
    expect(heightFromStorage('12.5')).toBe(DEVTOOLS_HEIGHT.default);
    expect(heightFromStorage('10')).toBe(DEVTOOLS_HEIGHT.min);
    expect(heightFromStorage('333')).toBe(333);
    const column = 800;
    const max = column - DEVTOOLS_HEIGHT.pageMinVisible;
    expect(clampHeight(5000, column)).toBe(max);
    expect(clampHeight(10, column)).toBe(DEVTOOLS_HEIGHT.min);
    expect(clampHeight(300.4, column)).toBe(300);
    expect(clampHeight(Number.NaN, column)).toBe(DEVTOOLS_HEIGHT.default);
    // Not laid out yet: only the floor applies; a tiny column never goes below the floor.
    expect(clampHeight(5000, 0)).toBe(5000);
    expect(clampHeight(500, 200)).toBe(DEVTOOLS_HEIGHT.min);
    // The resize edge's `aria-valuemax`: the same ceiling, unknown before layout.
    expect(maxHeight(column)).toBe(max);
    expect(maxHeight(200)).toBe(DEVTOOLS_HEIGHT.min);
    expect(maxHeight(0)).toBeNull();
    // Keys on the resize edge.
    expect(heightAfterKey(300, 'ArrowUp', column)).toBe(300 + DEVTOOLS_HEIGHT.keyboardStep);
    expect(heightAfterKey(300, 'ArrowDown', column)).toBe(300 - DEVTOOLS_HEIGHT.keyboardStep);
    expect(heightAfterKey(300, 'PageUp', column)).toBe(300 + 4 * DEVTOOLS_HEIGHT.keyboardStep);
    expect(heightAfterKey(300, 'PageDown', column)).toBe(300 - 4 * DEVTOOLS_HEIGHT.keyboardStep);
    expect(heightAfterKey(300, 'Home', column)).toBe(DEVTOOLS_HEIGHT.min);
    expect(heightAfterKey(300, 'End', column)).toBe(max);
    expect(heightAfterKey(DEVTOOLS_HEIGHT.min, 'ArrowDown', column)).toBe(DEVTOOLS_HEIGHT.min);
    expect(heightAfterKey(300, 'a', column)).toBeNull();
  });

  test('drawer-keeps-the-page-gap-counted', () => {
    // specs/workspace-layout.feature.md: the drawer is a sheet WORKSPACE_GAP under the workspace row, so
    // its column (what it and the page share) is the stack's height less that gap; unmeasured stays 0.
    expect(drawerColumn(800)).toBe(800 - WORKSPACE_GAP.px);
    expect(maxHeight(drawerColumn(800))).toBe(800 - WORKSPACE_GAP.px - DEVTOOLS_HEIGHT.pageMinVisible);
    expect(drawerColumn(0)).toBe(0);
    expect(drawerColumn(WORKSPACE_GAP.px - 1)).toBe(0);
    // In a narrow workspace the gap is the tight one.
    expect(drawerColumn(800, WORKSPACE_GAP_TIGHT.px)).toBe(800 - WORKSPACE_GAP_TIGHT.px);
  });

  test('drawer-leaves-room-for-a-sheet', () => {
    for (const gap of [WORKSPACE_GAP.px, WORKSPACE_GAP_TIGHT.px]) {
      const sheet = drawerColumn(800, gap, 'sheet');
      expect(maxHeight(sheet)).toBe(800 - gap - DEVTOOLS_HEIGHT.sheetMinVisible - 2);
      expect(maxHeight(drawerColumn(800, gap, 'page'))).toBe(800 - gap - DEVTOOLS_HEIGHT.pageMinVisible);
      expect(clampHeight(600, drawerColumn(430, gap, 'sheet'))).toBe(DEVTOOLS_HEIGHT.min);
      expect(maxHeight(drawerColumn(0, gap, 'sheet'))).toBeNull();
    }
  });

  test('drawer-leaves-room-for-the-agent', () => {
    const height = 550;
    const gap = WORKSPACE_GAP_TIGHT.px;
    const agent = maxHeight(drawerColumn(height, gap, 'agent'))!;
    expect(agent).toBe(height - gap - DEVTOOLS_HEIGHT.agentMinVisible - 2);
    expect(agent).toBeGreaterThan(maxHeight(drawerColumn(height, gap, 'sheet'))!);
    expect(agent).toBeLessThan(maxHeight(drawerColumn(height, gap))!);
  });

  test('drawer-state-from-storage', () => {
    expect(openFromStorage('1')).toBe(true);
    expect(openFromStorage('0')).toBe(false);
    expect(openFromStorage(null)).toBe(DEVTOOLS_DEFAULT_OPEN);
    expect(openFromStorage('yes')).toBe(DEVTOOLS_DEFAULT_OPEN);
    expect(tabFromStorage('console')).toBe('console');
    expect(tabFromStorage('elements')).toBe(DEFAULT_DEVTOOLS_TAB);
    expect(tabFromStorage(null)).toBe(DEFAULT_DEVTOOLS_TAB);
  });

  // specs/devtools.feature.md — Following a Network request
  test('network-filter-keeps-identical-results', () => {
    const entries = [row({ key: 1, url: 'https://example.org/page' }), row({ key: 2, url: 'https://example.org/file' })];
    expect(filterNetwork(entries, NO_NETWORK_FILTER)).toBe(entries);
    expect(filterNetwork(entries, { ...NO_NETWORK_FILTER, search: 'HTTP' })).toBe(entries);
    expect(filterNetwork(entries, { ...NO_NETWORK_FILTER, search: 'file' })).toEqual([entries[1]]);
  });

  test('network-filters', () => {
    const rows = [
      row({ key: 1, type: 'document', url: 'https://www.example.com/' }),
      row({ key: 2, type: 'script', thirdParty: true, url: 'https://cdn.other.net/Lib.js' }),
      row({ key: 3, type: 'image', status: 404, url: 'https://www.example.com/missing.png' }),
      row({ key: 4, type: 'fetch', state: 'failed', status: null, url: 'https://api.other.net/x', method: 'POST' }),
      row({ key: 5, type: 'stylesheet', status: 304, url: 'https://www.example.com/site.css' }),
    ];
    const keys = (filter: Partial<typeof NO_NETWORK_FILTER>) => filterNetwork(rows, { ...NO_NETWORK_FILTER, ...filter }).map((r) => r.key);
    expect(keys({})).toEqual([1, 2, 3, 4, 5]);
    expect(keys({ type: 'script' })).toEqual([2]);
    expect(keys({ type: 'font' })).toEqual([]);
    expect(keys({ thirdParty: true })).toEqual([2]);
    expect(keys({ failed: true })).toEqual([3, 4]);
    expect(keys({ search: 'LIB' })).toEqual([2]);
    expect(keys({ search: ' post ' })).toEqual([4]);
    expect(keys({ search: 'other', failed: true })).toEqual([4]);
    expect(keys({ search: `${'x'.repeat(NETWORK_SEARCH_MAX_CHARS)}lib` })).toEqual([]);
    expect([isFailed({ state: 'done', status: 399 }), isFailed({ state: 'done', status: 400 }), isFailed({ state: 'failed', status: null })]).toEqual([false, true, true]);
    expect([statusLabel({ state: 'pending', status: null, error: null }), statusLabel({ state: 'failed', status: null, error: 'x' }), statusLabel({ state: 'done', status: 301, error: null })]).toEqual(['Pending', 'Failed', '301']);
    expect([formatBytes(null), formatBytes(512), formatBytes(2_500), formatBytes(3_200_000)]).toEqual(['—', '512 B', '2.5 kB', '3.2 MB']);
    expect([formatDuration(null), formatDuration(12.4), formatDuration(1_234)]).toEqual(['—', '12 ms', '1.23 s']);
    expect([shortName('https://a.test/x/app.js?v=1'), shortName('https://a.test/'), shortName('not a url')]).toEqual(['app.js?v=1', 'a.test', 'not a url']);
    expect([formatExpiry(null), formatExpiry(Date.UTC(2030, 0, 2, 3, 4))]).toEqual(['Session', '2030-01-02 03:04 UTC']);
  });

  test('request-name-parts', () => {
    const name = (url: string, host = 'www.example.com') => Object.values(requestName(url, host));
    expect(name('https://www.example.com/img/jar.png?v=2')).toEqual(['', '/img/', 'jar.png?v=2']);
    expect(name('https://www.example.com/')).toEqual(['', '', '/']);
    expect(name('https://www.example.com/blog/2026/')).toEqual(['', '/blog/', '2026/']);
    // Another host leads the name, a subdomain or port too.
    expect(name('https://cdn.other.net/lib.js')).toEqual(['cdn.other.net', '/', 'lib.js']);
    expect(name('https://www.example.com:8443/a', 'www.example.com')).toEqual(['www.example.com:8443', '/', 'a']);
    expect(name('not a url')).toEqual(['', '', 'not a url']);
    expect(name('data:image/png;base64,AA/BB')).toEqual(['', '', 'data:image/png;base64,AA/BB']);
  });

  test('network-type-counts', () => {
    const log = [row({ type: 'image' }), row({ type: 'document' }), row({ type: 'image' })];
    expect(networkTypes(log, 'all')).toEqual([{ type: 'all', count: 3 }, { type: 'document', count: 1 }, { type: 'image', count: 2 }]);
    expect(networkTypes(log, 'font')).toEqual([{ type: 'all', count: 3 }, { type: 'document', count: 1 }, { type: 'image', count: 2 }, { type: 'font', count: 0 }]);
    expect(networkTypes([], 'all')).toEqual([{ type: 'all', count: 0 }]);
  });

  test('request-status-marks', () => {
    expect(requestMark({ state: 'done', status: 200 })).toBe('pass');
    expect(requestMark({ state: 'done', status: 304 })).toBe('pass');
    expect(requestMark({ state: 'redirected', status: 301 })).toBe('warning');
    expect(requestMark({ state: 'done', status: 404 })).toBe('error');
    expect(requestMark({ state: 'failed', status: null })).toBe('error');
    expect(requestMark({ state: 'pending', status: null })).toBe('unchecked');
    // Its response started, its body has not arrived.
    expect(requestMark({ state: 'pending', status: 200 })).toBe('unchecked');
    expect(requestMark({ state: 'pending', status: 404 })).toBe('unchecked');
  });

  test('console-worst-first', () => {
    const log = (['info', 'debug', 'error', 'info', 'warning', 'error'] as const).map((level, key) => ({ level, key }));
    expect(worstFirst(log).map((e) => e.key)).toEqual([2, 5, 4, 0, 3, 1]);
  });

  test('storage-answer', () => {
    const area = (total: number) => ({ status: 'ready', total, items: [] }) as const;
    const refused = { status: 'unavailable', reason: 'denied' } as const;
    expect(storageSummary({ cookieTotal: 0, webStorage: { local: area(0), session: area(0) } })).toBe('Nothing stored');
    // Not read, or refused: never claimed empty.
    expect(storageSummary({ cookieTotal: 0, webStorage: null })).toBe('No cookies');
    expect(storageSummary({ cookieTotal: 0, webStorage: { local: area(0), session: refused } })).toBe('No cookies, 0 keys');
    expect(storageSummary({ cookieTotal: 1, webStorage: { local: area(1), session: area(0) } })).toBe('1 cookie, 1 key');
    expect(storageSummary({ cookieTotal: 214, webStorage: { local: area(2), session: area(3) } })).toBe('214 cookies, 5 keys');
  });

  test('cookie-flags', () => {
    expect(cookieFlags({ httpOnly: true, secure: true, sameSite: 'lax' })).toBe('HttpOnly, Secure, SameSite Lax');
    expect(cookieFlags({ httpOnly: false, secure: true, sameSite: 'no_restriction' })).toBe('Secure, SameSite None');
    expect(cookieFlags({ httpOnly: false, secure: false, sameSite: 'unspecified' })).toBe('—');
  });

  test('watch-backs-off-without-news', () => {
    // Evicted, unchanged (a timeout) or failed: wait before asking again, never a busy loop.
    expect(watchStep(DEVTOOLS_WATCH_EVICTED, 7, 0, 10_000)).toEqual({ kind: 'backoff', ms: DEVTOOLS_WATCH_BACKOFF_MS });
    expect(watchStep(7, 7, 0, 10_000)).toEqual({ kind: 'backoff', ms: DEVTOOLS_WATCH_BACKOFF_MS });
    expect(watchStep(0, 0, 0, 10_000)).toEqual({ kind: 'backoff', ms: DEVTOOLS_WATCH_BACKOFF_MS });
    expect(watchStep(null, 7, 0, 10_000)).toEqual({ kind: 'backoff', ms: DEVTOOLS_WATCH_BACKOFF_MS });
    // A new version: refresh, no sooner than the minimum gap after the last refresh.
    expect(watchStep(8, 7, 0, 10_000)).toEqual({ kind: 'refresh', version: 8, waitMs: 0 });
    expect(watchStep(8, 7, 10_000 - 100, 10_000)).toEqual({ kind: 'refresh', version: 8, waitMs: DEVTOOLS_REFRESH_MIN_MS - 100 });
  });

  test('network-rows-merge', () => {
    const r = (key: number, rev: number, url = `https://a.test/${key}`): NetworkEntry =>
      ({ key, rev, url, document: 1, method: 'GET', urlTruncated: false, type: 'script', state: 'done', status: 200, error: null, redirectTo: null, size: null, startedAt: 0, durationMs: 1, fromCache: false, thirdParty: false, robots: 'not-checked', requestHeaderCount: 0, responseHeaderCount: 0, headersDropped: false }) as NetworkEntry;
    const answer = (over: Partial<Extract<NetworkLogAnswer, { status: 'ready' }>>): Extract<NetworkLogAnswer, { status: 'ready' }> => ({ status: 'ready', tabId: 1, pageUrl: '', rev: 0, full: false, more: false, entries: [], removed: [], dropped: 0, notKept: 0, overBudget: { entries: 0, bytes: 0 }, preserve: false, ...over });
    const first = mergeRows([], answer({ full: true, rev: 3, entries: [r(2, 2), r(1, 1), r(3, 3)] }));
    expect(first.map((e) => e.key)).toEqual([1, 2, 3]);
    // Changed rows replace theirs by key; removed ones go; new ones land in key order.
    const next = mergeRows(first, answer({ rev: 6, entries: [r(2, 5, 'https://a.test/changed'), r(4, 6)], removed: [1] }));
    expect(next.map((e) => [e.key, e.url])).toEqual([
      [2, 'https://a.test/changed'],
      [3, 'https://a.test/3'],
      [4, 'https://a.test/4'],
    ]);
    // A full answer replaces everything.
    expect(mergeRows(next, answer({ full: true, rev: 9, entries: [r(7, 9)] })).map((e) => e.key)).toEqual([7]);
    // Nothing changed: the same array (no re-render).
    expect(mergeRows(next, answer({ rev: 6 }))).toBe(next);
  });

  test('waterfall-geometry', () => {
    expect(waterfall([]).size).toBe(0);
    const bars = waterfall([
      { key: 1, startedAt: 1_000, durationMs: 100 },
      { key: 2, startedAt: 1_100, durationMs: 100 },
      { key: 3, startedAt: 1_150, durationMs: 0 },
      { key: 4, startedAt: 1_190, durationMs: null },
    ]);
    expect(bars.get(1)).toEqual({ x: 0, width: WATERFALL_WIDTH / 2 });
    expect(bars.get(2)).toEqual({ x: WATERFALL_WIDTH / 2, width: WATERFALL_WIDTH / 2 });
    // No time: still visible.
    expect(bars.get(3)).toEqual({ x: 750, width: WATERFALL_MIN_WIDTH });
    // Pending: runs to the end.
    expect(bars.get(4)).toEqual({ x: 950, width: 50 });
    for (const bar of bars.values()) expect(bar.x + bar.width).toBeLessThanOrEqual(WATERFALL_WIDTH);
    // One instant request fills the space from its start.
    expect(waterfall([{ key: 9, startedAt: 5, durationMs: 0 }]).get(9)).toEqual({ x: 0, width: WATERFALL_MIN_WIDTH });
  });

  // spec: specs/devtools.feature.md — issues-show-category-labels
  test('issues-show-category-labels', () => {
    expect(SEO_CATEGORIES.map(issueCategoryLabel)).toEqual(SEO_CATEGORIES.map((category) => SEO_CATEGORY_LABELS[category]));
    expect([issueCategoryLabel('meta-description'), issueCategoryLabel('performance'), issueCategoryLabel('schema')]).toEqual(['Meta description', 'Page speed', 'Structured data']);
    expect(issueCategoryLabel('no-such-category')).toBe('no-such-category');
  });

  test('issues-sorted', () => {
    const findings = [
      { ruleId: 'b-rule', category: 'links', severity: 'info' },
      { ruleId: 'a-rule', category: 'title', severity: 'warning' },
      { ruleId: 'c-rule', category: 'images', severity: 'error' },
      { ruleId: 'd-rule', category: 'images', severity: 'warning' },
    ] as const;
    const ids = (key: 'severity' | 'rule' | 'category', ascending: boolean) => sortIssues(findings, key, ascending).map((f) => f.ruleId);
    expect(ids('severity', true)).toEqual(['c-rule', 'a-rule', 'd-rule', 'b-rule']);
    expect(ids('severity', false)).toEqual(['b-rule', 'a-rule', 'd-rule', 'c-rule']);
    expect(ids('rule', true)).toEqual(['a-rule', 'b-rule', 'c-rule', 'd-rule']);
    expect(ids('category', true)).toEqual(['c-rule', 'd-rule', 'b-rule', 'a-rule']);
    expect(ids('category', false)).toEqual(['a-rule', 'b-rule', 'c-rule', 'd-rule']);
  });

  test('issue-jumps-to-panel', () => {
    expect(panelForCategory('links')).toBe('links');
    expect(panelForCategory('schema')).toBe('schema');
    expect(panelForCategory('performance')).toBe('speed');
    expect(panelForCategory('security')).toBe('compliance');
    expect(panelForCategory('hreflang')).toBe('indexability');
    // The most specific panel: title rules are Content's (On-Page covers them too).
    expect(panelForCategory('title')).toBe('content');
    expect(panelForCategory('headings')).toBe('on-page');
    expect(panelForCategory('no-such-category')).toBe(ISSUE_FALLBACK_PANEL);
    // Every category lands on a panel that covers it (never Overview).
    for (const category of SEO_CATEGORIES) {
      const panel = SEO_PANELS.find((p) => p.id === panelForCategory(category))!;
      expect(panel.id, category).not.toBe('overview');
      expect(panel.categories as readonly string[], category).toContain(category);
    }
  });
});
