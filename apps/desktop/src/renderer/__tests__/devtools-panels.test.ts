// @vitest-environment jsdom
// Spec: specs/devtools.spec.ts (the `devtools.*` answers, MASKED_VALUE)
// Acceptance: specs/devtools.feature.md (Panels; The five tabs' layout)
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { SeoAuditResponse } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { MASKED_VALUE, NETWORK_RESOURCE_TYPES, NETWORK_TYPE_LABELS, ROBOTS_VERDICTS, type ClearSiteDataResult, type ConsoleLogAnswer, type NetworkEntry, type NetworkExportResult, type NetworkLogAnswer, type RedirectTraceAnswer, type StorageAnswer } from '@app/specs/devtools.spec';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Ready<T> = Extract<T, { status: 'ready' }>;
/** What main answers. */
const main = {
  network: null as unknown as Ready<NetworkLogAnswer> | Promise<NetworkLogAnswer>,
  console: null as unknown as Ready<ConsoleLogAnswer> | Promise<ConsoleLogAnswer>,
  /** `null`: the call failed. */
  storage: null as unknown as Ready<StorageAnswer> | null | Promise<StorageAnswer | null>,
  redirects: null as unknown as Ready<RedirectTraceAnswer> | null | Promise<RedirectTraceAnswer | null>,
  clear: 'cleared' as ClearSiteDataResult | Promise<ClearSiteDataResult>,
  exported: 'saved' as NetworkExportResult | Promise<NetworkExportResult>,
};
/** The calls that ask main for a tab's data. */
const asked: string[] = [];
const answer = async <K extends 'network' | 'console' | 'storage' | 'redirects'>(name: K) => {
  asked.push(name);
  return main[name];
};
vi.mock('../components/devtools/api', () => ({
  devtoolsApi: {
    network: () => answer('network'),
    requestHeaders: async () => ({ status: 'ready', requestHeaders: [], omittedRequestHeaders: 0, responseHeaders: [], omittedResponseHeaders: 0, headersDropped: false }),
    console: () => answer('console'),
    storage: () => answer('storage'),
    redirects: () => answer('redirects'),
    setPreserveLog: async () => true,
    clearSiteData: async () => main.clear,
    exportNetwork: async () => main.exported,
  },
}));
/** How often each status was drawn: once per drawn Network row. */
const drawn: string[] = [];
const reads: number[] = [];
vi.mock('../devtools-view', async (load) => {
  const view = await load<typeof import('../devtools-view')>();
  return {
    ...view,
    waterfall(entries: Parameters<typeof view.waterfall>[0]) {
      const bars = view.waterfall(entries);
      const get = bars.get.bind(bars);
      bars.get = (key) => {
        reads.push(key);
        return get(key);
      };
      return bars;
    },
    requestMark(entry: Parameters<typeof view.requestMark>[0]) {
      const mark = view.requestMark(entry);
      drawn.push(mark);
      return mark;
    },
  };
});

const { ROBOTS_VERDICT_LABELS } = await import('../devtools-view');
const { NetworkPanel } = await import('../components/devtools/NetworkPanel');
const { ConsolePanel } = await import('../components/devtools/ConsolePanel');
const { StoragePanel } = await import('../components/devtools/StoragePanel');
const { RedirectsPanel } = await import('../components/devtools/RedirectsPanel');
const { IssuesPanel } = await import('../components/devtools/IssuesPanel');

let host: HTMLElement;
let root: Root;
const tab = { id: 7, documentSeq: 1, url: 'https://site.example/' } as TabState;

const request = (key: number, over: Partial<NetworkEntry> = {}): NetworkEntry =>
  ({ key, rev: key, document: 1, method: 'GET', url: `https://site.example/a/${key}.js`, urlTruncated: false, type: 'script', state: 'done', status: 200, error: null, redirectTo: null, size: 10, startedAt: 1_000, durationMs: 5, fromCache: false, thirdParty: false, robots: 'allowed', requestHeaderCount: 0, responseHeaderCount: 0, headersDropped: false, ...over }) as NetworkEntry;
const log = (entries: NetworkEntry[], over: Partial<Ready<NetworkLogAnswer>> = {}): Ready<NetworkLogAnswer> => ({ status: 'ready', tabId: 7, pageUrl: 'https://site.example/', rev: 1, full: true, more: false, entries, removed: [], dropped: 0, notKept: 0, overBudget: { entries: 0, bytes: 0 }, preserve: false, ...over });
const message = (key: number, level: 'debug' | 'info' | 'warning' | 'error', text: string, count = 1) => ({ key, level, message: text, truncated: false, source: 'https://site.example/app.js', line: 3, count, firstAt: 0, lastAt: 0 });
const cookie = (name: string) => ({ name, domain: 'site.example', path: '/', hostOnly: true, expires: null, httpOnly: true, secure: false, sameSite: 'lax' as const, value: null, valueTruncated: false });
const area = (keys: string[]) => ({ status: 'ready' as const, total: keys.length, items: keys.map((key) => ({ key, keyTruncated: false, size: 4, value: null, valueTruncated: false })) });
const finding = (ruleId: string, severity: string, category: string, facts: [string, string][] = [], count?: number) => ({ ruleId, severity, category, title: `Title ${ruleId}`, why: '', fix: '', details: { facts: facts.map(([label, value]) => ({ label, value })), samples: [], count } });
const audit = {
  status: 'ready',
  audit: { findings: [finding('b-note', 'info', 'links'), finding('c-error', 'error', 'security', [['URL', 'http://site.example/'], ['Scheme', 'http']]), finding('a-warn', 'warning', 'images', [], 3)] },
} as unknown as SeoAuditResponse;

beforeEach(() => {
  main.network = log([request(1)]);
  main.console = { status: 'ready', total: 1, dropped: 0, entries: [message(1, 'info', 'hello')] };
  main.storage = { status: 'ready', origin: 'https://site.example', cookies: [], cookieTotal: 0, usage: null, quota: null, webStorage: { local: area([]), session: area([]) } };
  main.redirects = { status: 'ready', url: 'https://site.example/', source: 'network', hops: [], hopTotal: 0, finalStatus: 200, finalHeaders: [] };
  main.clear = 'cleared';
  main.exported = 'saved';
  drawn.length = 0;
  reads.length = 0;
  asked.length = 0;
  Element.prototype.scrollIntoView = () => {};
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const show = (element: ReactElement) => act(async () => root.render(element));
const all = (testId: string) => [...host.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`)];
const one = (testId: string) => {
  const found = all(testId);
  expect(found, testId).toHaveLength(1);
  return found[0]!;
};
const click = (el: Element) => act(async () => (el as HTMLElement).click());
const heads = (scope: ParentNode = host) => [...scope.querySelectorAll('th')].map((th) => th.textContent);
const cells = (row: Element) => [...row.children].map((cell) => cell.textContent);
const network = (version = 1) => show(createElement(NetworkPanel, { tab, version }));
const filterRequests = (value: string) => act(() => {
  const search = one('devtools-network-search');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, value);
  search.dispatchEvent(new Event('input', { bubbles: true }));
});

test('devtools-tabs-share-one-toolbar', async () => {
  const panels: ReactElement[] = [
    ...[NetworkPanel, ConsolePanel, StoragePanel, RedirectsPanel].map((panel) => createElement(panel, { tab, version: 1 })),
    createElement(IssuesPanel, { tab, audit, onOpenPanel: () => {} }),
  ];
  for (const panel of panels) {
    await show(panel);
    expect(host.querySelectorAll('.devtools-toolbar')).toHaveLength(1);
    expect(host.firstElementChild!.firstElementChild!.className).toBe('devtools-toolbar');
  }
});

test('network-row-reads-status-first', async () => {
  main.network = log([request(1, { url: 'https://site.example/img/jar.png', type: 'image' }), request(2, { url: 'https://cdn.other.net/api', type: 'fetch', method: 'POST', thirdParty: true, fromCache: true, status: 404 })]);
  await network();
  expect(heads()).toEqual(['Status', 'Name', 'Type', 'Size', 'Time', 'robots.txt', 'Waterfall']);
  const [image, api] = all('devtools-network-row');
  expect(cells(image!).slice(0, 3)).toEqual(['200', '/img/jar.png', 'Image']);
  expect(image!.querySelector('.devtools-path-name')!.textContent).toBe('jar.png');
  expect(cells(api!)[1]).toBe('POST cdn.other.net/apiThird-partyCached');
  expect(api!.querySelector('.devtools-status')!.getAttribute('data-status-mark')).toBe('error');
  // Counted chips, over the whole log.
  const chips = all('devtools-network-type');
  expect(chips.map((chip) => chip.textContent)).toEqual(['All2', 'Image1', 'Fetch/XHR1']);
  expect(one('devtools-network-count').textContent).toBe('');
  await click(chips[1]!);
  expect(all('devtools-network-type').map((chip) => chip.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);
  expect(all('devtools-network-row')).toHaveLength(1);
  expect(one('devtools-network-count').textContent).toBe('1 of 2 requests');
  // The narrow drawer's select says and does the same.
  const select = one('devtools-network-type-select') as HTMLSelectElement;
  expect(select.value).toBe('image');
  expect([...select.options].map((option) => option.textContent)).toEqual(['All types (2)', 'Image (1)', 'Fetch/XHR (1)']);
  await click(all('devtools-network-type')[0]!);
  await click(one('devtools-network-failed'));
  expect(one('devtools-network-failed').getAttribute('aria-pressed')).toBe('true');
  expect(all('devtools-network-row').map((row) => row.dataset.type)).toEqual(['fetch']);
});

// specs/devtools.feature.md — Following a Network request
test('network-type-controls-stay-put', async () => {
  main.network = log([1, 2, 3].map((key) => request(key)));
  await network();
  const box = host.querySelector('.devtools-types')!;
  const measures: MutationRecord[] = [];
  const observer = new MutationObserver((changes) => measures.push(...changes));
  observer.observe(box, { attributeFilter: ['data-measure'] });
  try {
    main.network = log([request(2, { rev: 4, status: 500 }), request(4)], { full: false, rev: 4 });
    await network(2);
    expect(all('devtools-network-row')).toHaveLength(4);
    expect.soft(measures).toHaveLength(0);
    measures.length = 0;
    main.network = log([5, 6, 7, 8, 9, 10].map((key) => request(key)), { full: false, rev: 10 });
    await network(3);
    expect(all('devtools-network-row')).toHaveLength(10);
    expect(measures.length).toBeGreaterThan(0);
  } finally {
    observer.disconnect();
  }
});

test('network-rows-redraw-alone', async () => {
  main.network = log([1, 2, 3].map((key) => request(key)));
  await network();
  expect(all('devtools-network-row')).toHaveLength(3);
  drawn.length = 0;
  main.network = log([request(2, { rev: 9, status: 500 })], { full: false, rev: 9 });
  await network(2);
  expect(all('devtools-network-row').map((row) => row.dataset.status)).toEqual(['200', '500', '200']);
  expect(drawn).toEqual(['error']);
  // Opening a row draws that row again, not the list.
  drawn.length = 0;
  await click(all('devtools-network-name')[0]!);
  expect(one('devtools-network-details').textContent).toContain('GET https://site.example/a/1.js');
  expect(drawn).toEqual(['pass']);
});

// specs/desktop-performance.feature.md — network-excluded-groups
test('network-excluded-groups discard removed requests on the next snapshot', async () => {
  const many = Array.from({ length: 128 }, (_, i) => request(i + 1));
  main.network = log(many);
  await network();
  await filterRequests('/1.js');
  expect(one('devtools-network-row').textContent).toContain('1.js');
  expect(host.querySelectorAll('tbody tr[hidden]')).toHaveLength(127);
  main.network = log([request(1, { url: 'https://site.example/new/1.js', status: 404 }), request(2)], { rev: 2 });
  await network(2);
  expect(one('devtools-network-row').textContent).toContain('/new/1.js');
  expect(one('devtools-network-row').dataset.status).toBe('404');
  expect(host.querySelectorAll('tbody tr[hidden]')).toHaveLength(0);
  await filterRequests('');
  expect(all('devtools-network-row').map((el) => el.dataset.status)).toEqual(['404', '200']);
  expect(host.textContent).not.toContain('128.js');
});

// specs/desktop-performance.feature.md — network-local-groups
test('network-local-groups leaves unrelated bars alone on selection and a narrower search', async () => {
  main.network = log(Array.from({ length: 128 }, (_, index) => request(index + 1)));
  await network();
  const buttons = all('devtools-network-name');
  expect(reads).toContain(128);
  reads.length = 0;
  await click(buttons[0]!);
  expect(buttons[0]!.ariaExpanded).toBe('true');
  expect.soft(reads).not.toContain(128);
  await click(buttons[64]!);
  expect(buttons[0]!.ariaExpanded).toBe('false');
  expect(buttons[64]!.ariaExpanded).toBe('true');
  expect.soft(reads).not.toContain(128);
  await filterRequests('/6');
  reads.length = 0;
  await filterRequests('/65');
  expect(one('devtools-network-row').textContent).toContain('65.js');
  expect.soft(reads).not.toContain(128);
  await filterRequests('');
  expect(reads).toContain(128);
  expect(all('devtools-network-name')[127]).toBe(buttons[127]);
});

test('network-local-groups covers every type and robots verdict', async () => {
  const entries = [
    ...NETWORK_RESOURCE_TYPES.map((type, i) => request(i + 1, { type })),
    ...ROBOTS_VERDICTS.map((robots, i) => request(i + 1 + NETWORK_RESOURCE_TYPES.length, { robots })),
  ];
  main.network = log(entries);
  await network();
  const rows = all('devtools-network-row');
  expect(rows.map((row) => cells(row)[2])).toEqual(entries.map((entry) => NETWORK_TYPE_LABELS[entry.type]));
  expect(rows.map((row) => cells(row)[5])).toEqual(entries.map((entry) => ROBOTS_VERDICT_LABELS[entry.robots]));
});

// specs/desktop-performance.feature.md — network-filter-keeps-bars
test('network-filter-keeps-bars and updates a replacement with the same key', async () => {
  const many = Array.from({ length: 100 }, (_, i) => request(i + 1, { startedAt: i * 10 }));
  const state = vi.fn(() => 'done');
  Object.defineProperty(many[0]!, 'state', { get: state });
  main.network = log(many);
  await network();
  const [first, second] = all('devtools-network-row');
  const bar = first!.querySelector('rect')!;
  const width = second!.querySelector('rect')!.getAttribute('width');
  expect(state).toHaveBeenCalled();
  state.mockClear();
  await filterRequests('/2.js');
  expect(first!.hidden).toBe(true);
  expect(one('devtools-network-row')).toBe(second);
  expect(second!.querySelector('rect')!.getAttribute('width')).not.toBe(width);
  await filterRequests('');
  expect(first!.hidden).toBe(false);
  expect(first!.querySelector('rect')).toBe(bar);
  expect(second!.querySelector('rect')!.getAttribute('width')).toBe(width);
  expect(state).not.toHaveBeenCalled();
  main.network = log([request(1, { rev: 101, startedAt: 0, state: 'failed', status: null })], { full: false, rev: 101 });
  await network(2);
  expect(first!.dataset.failed).toBe('true');
  expect(bar.classList.contains('devtools-bar-failed')).toBe(true);
  expect(first!.querySelector('.devtools-status')!.getAttribute('data-status-mark')).toBe('error');
});

test('console-levels-named-and-counted', async () => {
  main.console = { status: 'ready', total: 5, dropped: 0, entries: [message(1, 'info', 'first', 3), message(2, 'warning', 'careful'), message(3, 'error', 'broken')] };
  await show(createElement(ConsolePanel, { tab, version: 1 }));
  expect(heads()).toEqual(['Level', 'Times', 'Message', 'Source']);
  expect(all('devtools-console-row').map((row) => cells(row).slice(0, 3))).toEqual([
    ['Error', '1', 'broken'],
    ['Warning', '1', 'careful'],
    ['Info', '3', 'first'],
  ]);
  const chips = () => all('devtools-console-level');
  expect(chips().map((chip) => chip.textContent)).toEqual(['All3', 'Error1', 'Warning1', 'Info1', 'Debug0']);
  await click(chips()[2]!);
  expect(all('devtools-console-row').map((row) => row.dataset.level)).toEqual(['warning']);
  await click(chips()[4]!);
  expect(all('devtools-console-row')).toHaveLength(0);
  expect(host.querySelector('.devtools-empty')!.textContent).toBe('No messages at this level.');
});

test('issue-details-beside-the-list', async () => {
  const opened: string[] = [];
  await show(createElement(IssuesPanel, { tab, audit, onOpenPanel: (panel) => void opened.push(panel) }));
  const chosen = () => host.querySelector('[data-testid="devtools-issue"] [aria-current="true"]')!.textContent;
  const at = () => one('devtools-issue-position').textContent;
  // The worst first, and selected.
  expect(all('devtools-issue').map((row) => row.dataset.rule)).toEqual(['c-error', 'a-warn', 'b-note']);
  expect([chosen(), at()]).toEqual(['Title c-error', '1 of 3']);
  const facts = () => [...one('devtools-issue-details').querySelectorAll('dl > div')].map((row) => [...row.children].map((cell) => cell.textContent));
  expect(facts()).toEqual([['URL', 'http://site.example/'], ['Scheme', 'http'], ['Category', 'Security'], ['Rule', 'c-error']]);
  expect(one('devtools-issue-open').textContent).toBe('Open the Compliance panel');
  await click(one('devtools-issue-open'));
  expect(opened).toEqual(['compliance']);
  // Next and Previous step in the list's order; the end is aria-disabled and does nothing.
  const [previous, next] = [one('devtools-issue-previous'), one('devtools-issue-next')];
  expect(previous.getAttribute('aria-disabled')).toBe('true');
  await click(next);
  expect([chosen(), at()]).toEqual(['Title a-warn', '2 of 3']);
  expect(facts()[0]).toEqual(['Found', '3']);
  next.focus();
  await click(next);
  await click(next);
  expect([chosen(), at()]).toEqual(['Title b-note', '3 of 3']);
  expect(next.getAttribute('aria-disabled')).toBe('true');
  expect(document.activeElement).toBe(next);
  // Up in the list moves the selection and the focus.
  const press = (key: string) => act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
  (host.querySelector('[data-testid="devtools-issue"] [aria-current="true"]') as HTMLElement).focus();
  await press('ArrowUp');
  expect(chosen()).toBe('Title a-warn');
  expect(document.activeElement!.textContent).toBe('Title a-warn');
  // A sort keeps the selection; a severity narrows the list and the position follows.
  await click(host.querySelector('[data-testid="devtools-issue-sort"][data-key="rule"]')!);
  expect([chosen(), at()]).toEqual(['Title a-warn', '1 of 3']);
  await click(all('devtools-issue-severity')[1]!);
  expect(all('devtools-issue-severity').map((chip) => chip.textContent)).toEqual(['All3', 'Error1', 'Warning1', 'Info1']);
  expect([chosen(), at()]).toEqual(['Title c-error', '1 of 1']);
});

test('issue-pick-is-the-documents', async () => {
  const issues = (documentSeq: number, findings: unknown[]) =>
    show(createElement(IssuesPanel, { tab: { ...tab, documentSeq }, audit: { status: 'ready', audit: { findings } } as unknown as SeoAuditResponse, onOpenPanel: () => {} }));
  const chosen = () => host.querySelector('[data-testid="devtools-issue"] [aria-current="true"]')!.textContent;
  await issues(1, [finding('a-warn', 'warning', 'images'), finding('b-note', 'info', 'links')]);
  await click(all('devtools-issue')[1]!);
  // The same document audited again keeps the pick; another document starts at its worst.
  await issues(1, [finding('c-error', 'error', 'security'), finding('b-note', 'info', 'links')]);
  expect(chosen()).toBe('Title b-note');
  await issues(2, [finding('c-error', 'error', 'security'), finding('b-note', 'info', 'links')]);
  expect(chosen()).toBe('Title c-error');
});

test('issue-arrow-keys-start-from-the-focus', async () => {
  const four = { status: 'ready', audit: { findings: ['r1', 'r2', 'r3', 'r4'].map((id) => finding(id, 'error', 'links')) } } as unknown as SeoAuditResponse;
  await show(createElement(IssuesPanel, { tab, audit: four, onOpenPanel: () => {} }));
  const chosen = () => host.querySelector('[data-testid="devtools-issue"] [aria-current="true"]')!.textContent;
  // Tabbed to the third row while the first is selected.
  all('devtools-issue-select')[2]!.focus();
  await act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })));
  expect([chosen(), document.activeElement!.textContent]).toEqual(['Title r4', 'Title r4']);
  // Previous steps from the selection, wherever the focus is.
  all('devtools-issue-select')[0]!.focus();
  await click(one('devtools-issue-previous'));
  expect(chosen()).toBe('Title r3');
});

test('storage-never-shows-another-document', async () => {
  const storage = (documentSeq: number, version: number) => show(createElement(StoragePanel, { tab: { ...tab, documentSeq }, version }));
  const ready = main.storage as Ready<StorageAnswer>;
  const revealed = { ...cookie('sid'), value: 'old-secret' };
  main.storage = { ...ready, cookies: [revealed], cookieTotal: 1 };
  await storage(1, 1);
  expect(one('devtools-cookie-value').textContent).toBe('old-secret');
  // A failed refetch in the same document keeps what is known of it.
  main.storage = null;
  await storage(1, 2);
  expect(one('devtools-cookie-value').textContent).toBe('old-secret');
  // The next document, not answered yet: nothing of the old one.
  let fail = (_: null) => {};
  main.storage = new Promise<null>((resolve) => (fail = resolve));
  await storage(2, 2);
  expect(host.textContent).toBe('Loading…');
  // Its answer fails: said, and it can be asked again.
  await act(async () => fail(null));
  expect(one('devtools-storage-failed').textContent).toContain('couldn’t be read');
  expect(host.textContent).not.toContain('old-secret');
  main.storage = { ...ready, cookies: [cookie('sid')], cookieTotal: 1 };
  await click(one('devtools-storage-refresh'));
  expect(one('devtools-cookie-value').textContent).toBe(MASKED_VALUE);
});

test('other-tabs-keep-their-content-while-the-next-document-answers', async () => {
  for (const [panel, row] of [[NetworkPanel, 'devtools-network-row'], [ConsolePanel, 'devtools-console-row'], [RedirectsPanel, 'devtools-redirect-final']] as const) {
    await show(createElement(panel, { tab, version: 1 }));
    // Before the effects' answers arrive (a synchronous act), the drawn rows stay.
    act(() => root.render(createElement(panel, { tab: { ...tab, documentSeq: 2 }, version: 2 })));
    expect(all(row), row).toHaveLength(1);
    await act(async () => {});
  }
});

/** An answer main gives when told to. */
function later<T>(): { readonly promise: Promise<T>; readonly give: (value: T) => Promise<void> } {
  let resolve = (_: T) => {};
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, give: (value) => act(async () => resolve(value)) };
}

test('devtools-loads-are-never-starved', async () => {
  const panels = { network: NetworkPanel, console: ConsolePanel, storage: StoragePanel, redirects: RedirectsPanel } as const;
  // What each tab draws of its `n`th answer.
  const nth = {
    network: (n: number) => log([request(n)], { rev: n }),
    console: (n: number): ConsoleLogAnswer => ({ status: 'ready', total: 1, dropped: 0, entries: [message(n, 'info', `answer /${n}.js`)] }),
    storage: (n: number): StorageAnswer => ({ status: 'ready', origin: `https://site.example/${n}.js`, cookies: [], cookieTotal: 0, usage: null, quota: null, webStorage: null }),
    redirects: (n: number): RedirectTraceAnswer => ({ status: 'ready', url: `https://site.example/${n}.js`, source: 'network', hops: [], hopTotal: 0, finalStatus: 200, finalHeaders: [] }),
  } as const;
  for (const name of ['network', 'console', 'storage', 'redirects'] as const) {
    asked.length = 0;
    const slow = () => {
      const call = later<never>();
      main[name] = call.promise;
      return (n: number) => call.give(nth[name](n) as never);
    };
    const at = (version: number, documentSeq = 1) => show(createElement(panels[name], { tab: { ...tab, documentSeq }, version }));
    const first = slow();
    await at(1);
    const second = slow();
    // Updates while the first load runs start no other and never drop it.
    for (const version of [2, 3, 4]) await at(version);
    expect(asked, name).toEqual([name]);
    await first(1);
    expect(host.textContent, name).toContain('/1.js');
    // They become one more load, asked after the last of them.
    expect(asked, name).toEqual([name, name]);
    const third = slow();
    await at(5);
    await second(2);
    expect(host.textContent, name).toContain('/2.js');
    expect(asked, name).toHaveLength(3);
    await third(3);
    expect(host.textContent, name).toContain('/3.js');
    expect(asked, name).toHaveLength(3);
    await act(async () => root.render(null));
  }
});

test('storage-load-dropped-with-its-document', async () => {
  const ready = main.storage as Ready<StorageAnswer>;
  const storage = (documentSeq: number) => show(createElement(StoragePanel, { tab: { ...tab, documentSeq }, version: 1 }));
  const old = later<StorageAnswer>();
  main.storage = old.promise;
  await storage(1);
  // The next document's load doesn't wait for the old one's, which is dropped when it comes.
  const next = later<StorageAnswer>();
  main.storage = next.promise;
  await storage(2);
  expect(asked).toHaveLength(2);
  await old.give({ ...ready, origin: 'https://old.example' });
  expect(host.textContent).toBe('Loading…');
  await next.give({ ...ready, origin: 'https://new.example' });
  expect(host.textContent).toContain('https://new.example');
  expect(asked).toHaveLength(2);
});

test('late-answers-go-with-their-document', async () => {
  const entries = (text: string): ConsoleLogAnswer => ({ status: 'ready', total: 1, dropped: 0, entries: [message(1, 'info', text)] });
  const cases = [
    { name: 'console', panel: ConsolePanel, old: entries('old'), next: entries('next'), drawn: () => all('devtools-console-row').map((row) => row.textContent).join() },
    { name: 'network', panel: NetworkPanel, old: log([request(1, { url: 'https://site.example/old' })]), next: log([request(2, { url: 'https://site.example/next' })], { rev: 2 }), drawn: () => all('devtools-network-row').map((row) => row.textContent).join() },
  ] as const;
  for (const { name, panel, old, next, drawn: rows } of cases) {
    asked.length = 0;
    const at = (documentSeq: number) => show(createElement(panel, { tab: { ...tab, documentSeq }, version: documentSeq }));
    const late = later<never>();
    main[name] = late.promise;
    await at(1);
    // The next document asks at once, not after the old one's slow load, whose answer is not drawn.
    const now = later<never>();
    main[name] = now.promise;
    await at(2);
    expect(asked, name).toHaveLength(2);
    await late.give(old as never);
    expect(rows(), name).toBe('');
    await now.give(next as never);
    expect(rows(), name).toContain('next');
    expect(asked, name).toHaveLength(2);
    await act(async () => root.render(null));
  }
});

test('storage-follows-the-path', async () => {
  const ready = main.storage as Ready<StorageAnswer>;
  const at = (url: string) => show(createElement(StoragePanel, { tab: { ...tab, url }, version: 1 }));
  main.storage = { ...ready, cookies: [{ ...cookie('sid'), path: '/admin', value: 'old-secret' }], cookieTotal: 1 };
  await at('https://site.example/admin');
  expect(one('devtools-cookie-value').textContent).toBe('old-secret');
  // Main answers cookies by path: neither a query nor a fragment changes them.
  await at('https://site.example/admin?tab=2#part');
  expect(asked).toHaveLength(1);
  const moved = later<StorageAnswer>();
  main.storage = moved.promise;
  await at('https://site.example/public');
  expect(host.textContent).toBe('Loading…');
  await moved.give(ready);
  expect(all('devtools-cookie-value')).toHaveLength(0);
});

test('results-are-said-of-their-document', async () => {
  const cases = [
    { panel: StoragePanel, result: 'devtools-storage-status', said: 'This site’s data was cleared.', slow: () => (main.clear = clear.promise), ask: () => click(one('devtools-clear-site-data')), give: () => clear.give('cleared') },
    {
      panel: NetworkPanel,
      result: 'devtools-network-export-status',
      said: 'Saved.',
      slow: () => (main.exported = saved.promise),
      ask: async () => {
        await click(one('devtools-network-export'));
        await click(all('devtools-network-export-format')[0]!);
      },
      give: () => saved.give('saved'),
    },
  ];
  const clear = later<ClearSiteDataResult>();
  const saved = later<NetworkExportResult>();
  for (const { panel, result, said, slow, ask, give } of cases) {
    const at = (over: Partial<TabState>) => show(createElement(panel, { tab: { ...tab, ...over }, version: 1 }));
    await at({});
    await ask();
    expect(one(result).textContent).toBe(said);
    await at({ documentSeq: 2 });
    expect(one(result).textContent, 'another document').toBe('');
    await ask();
    expect(one(result).textContent).toBe(said);
    await at({ id: 8, documentSeq: 2 });
    expect(one(result).textContent, 'another tab').toBe('');
    // Answered after the navigation: about the document it was asked for, so not said here.
    slow();
    await ask();
    await at({ id: 8, documentSeq: 3 });
    await give();
    expect(one(result).textContent, 'answered late').toBe('');
    await act(async () => root.render(null));
  }
});

test('redirects-follow-the-url', async () => {
  const at = (url: string) => show(createElement(RedirectsPanel, { tab: { ...tab, url }, version: 1 }));
  await at('https://site.example/a');
  expect(one('devtools-redirects-answer').textContent).toBe('Direct');
  await click(one('devtools-redirect-open'));
  // A route change in place: no new document and no devtools version, only the URL.
  const moved = later<RedirectTraceAnswer | null>();
  main.redirects = moved.promise;
  await at('https://site.example/b');
  expect(host.textContent).toBe('Loading…');
  const inPage: Ready<RedirectTraceAnswer> = { status: 'ready', url: 'https://site.example/b', source: 'in-page', hops: [], hopTotal: 0, finalStatus: null, finalHeaders: [] };
  await moved.give(inPage);
  expect(cells(one('devtools-redirect-final'))).toEqual(['—', 'https://site.example/b', 'Final page', 'Not recorded', 'Not recorded']);
  expect(all('devtools-redirects-answer')).toHaveLength(0);
  expect(all('devtools-redirect-details')).toHaveLength(0);
  // A fragment is no other URL to main: nothing is asked and nothing blinks.
  const before = asked.length;
  await at('https://site.example/b#part');
  expect([asked.length, all('devtools-redirect-final').length]).toEqual([before, 1]);
  main.redirects = null;
  await at('https://site.example/c');
  expect(one('devtools-redirects-failed').textContent).toBe('This page’s redirects couldn’t be read.');
});

test('storage-kinds-side-by-side', async () => {
  const empty = main.storage as Ready<StorageAnswer>;
  const storage = () => show(createElement(StoragePanel, { tab, version: Math.random() }));
  const kinds = () => [...host.querySelectorAll('.devtools-kind')].map((kind) => [kind.getAttribute('aria-label'), kind.querySelector('h3')!.textContent]);
  const answer = () => one('devtools-storage-answer').textContent;
  await storage();
  expect(kinds()).toEqual([['Cookies', 'Cookies0'], ['Local storage', 'Local storage0'], ['Session storage', 'Session storage0']]);
  expect(answer()).toBe('Nothing stored');
  expect(host.textContent).toContain('No cookies for this page.');
  // Not read yet: said, never counted as empty.
  main.storage = { ...empty, webStorage: null };
  await storage();
  expect(answer()).toBe('No cookies');
  expect(one('devtools-web-storage-unread').textContent).toContain('Press Refresh');
  main.storage = { ...empty, cookies: [cookie('sid')], cookieTotal: 201, webStorage: { local: area(['token', 'theme']), session: { status: 'unavailable', reason: 'denied' } } };
  await storage();
  expect(answer()).toBe('201 cookies, 2 keys');
  expect(kinds()).toEqual([['Cookies', 'Cookies201 (the first 1 shown)'], ['Local storage', 'Local storage2'], ['Session storage', 'Session storage']]);
  expect(heads(host.querySelector('.devtools-kind')!)).toEqual(['Name', 'Value', 'Domain', 'Path', 'Expires', 'Flags']);
  expect(cells(one('devtools-cookie')).at(-1)).toBe('HttpOnly, SameSite Lax');
  expect(one('devtools-cookie-value').textContent).toBe(MASKED_VALUE);
  expect(one('devtools-web-storage-unavailable').dataset.reason).toBe('denied');
});

test('redirect-rows-and-headers', async () => {
  const direct = main.redirects as Ready<RedirectTraceAnswer>;
  const header = (name: string, value: string) => ({ name, value, masked: false, truncated: false });
  const redirects = () => show(createElement(RedirectsPanel, { tab, version: Math.random() }));
  await redirects();
  expect(one('devtools-redirects-answer').textContent).toBe('Direct');
  expect(heads()).toEqual(['Status', 'URL', 'Step', 'cache-control', 'x-robots-tag']);
  expect(cells(one('devtools-redirect-final'))).toEqual(['200', 'https://site.example/', 'Final page', 'Not sent', 'Not sent']);
  main.redirects = {
    ...direct,
    hops: [
      { url: 'http://site.example/', status: 301, location: 'https://site.example/', internal: false, headers: [header('cache-control', 'max-age=60'), header('age', '12')], headersRecorded: true },
      { url: 'http://site.example/b', status: 307, location: 'https://site.example/b', internal: true, headers: [], headersRecorded: false },
    ],
    hopTotal: 2,
  };
  await redirects();
  expect(one('devtools-redirects-answer').textContent).toBe('Redirected');
  expect(one('devtools-redirects-summary').textContent).toBe('2 redirects before the page.');
  const hops = all('devtools-redirect-hop');
  expect(cells(hops[0]!)).toEqual(['301', 'http://site.example/', 'Redirect', 'max-age=60', 'Not sent']);
  expect(cells(hops[1]!).slice(3)).toEqual(['Not recorded', 'Not recorded']);
  await click(hops[0]!.querySelector('button')!);
  const details = one('devtools-redirect-details').textContent;
  expect(details).toContain('Redirected to https://site.example/');
  expect(details).toContain('age12');
  await click(hops[1]!.querySelector('button')!);
  expect(one('devtools-redirect-details').textContent).toContain('a redirect Chromium made itself');
  // Nothing recorded (back/forward cache, or an in-page move): no claim about redirects or headers; a known status stays.
  for (const [source, finalStatus, shown] of [['navigation', 200, '200'], ['navigation', null, '—'], ['in-page', null, '—']] as const) {
    main.redirects = { ...direct, source, finalStatus };
    await redirects();
    expect(all('devtools-redirects-answer')).toHaveLength(0);
    expect(one('devtools-redirects-summary').textContent).toBe('Not recorded: any redirects before this page aren’t known.');
    expect(host.textContent).not.toMatch(/answered directly|Not sent|1 response|the trace is/);
    expect(cells(one('devtools-redirect-final'))).toEqual([shown, 'https://site.example/', 'Final page', 'Not recorded', 'Not recorded']);
  }
});
