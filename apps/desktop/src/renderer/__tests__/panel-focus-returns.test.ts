// @vitest-environment jsdom
// Acceptance: specs/surface-parts.feature.md (The focus comes back with a panel's own answer)
import { act, createElement } from 'react';
import { beforeEach, expect, test, vi } from 'vitest';
import type { SeoAudit, SeoAuditResponse } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import type { SeoPanelId } from '@app/specs/seo-sidebar.spec';
import type { SerpTabState } from '@app/specs/serp-service.schema';
import { audit } from './ai-readiness-fixtures';
import { panelHost } from './panel-cases';
import { readingOf, searchUrl, snapshotOf, tabAt } from './search-panels-fixtures';

const main = vi.hoisted(() => ({ watch: vi.fn(), open: vi.fn(), run: vi.fn() }));
vi.mock('../ipc', () => {
  const never = () => new Promise<never>(() => undefined);
  const procedure: unknown = new Proxy(() => undefined, { get: (_target, key) => (key === 'then' ? undefined : key === 'query' || key === 'mutate' ? never : procedure) });
  const known: Record<string, unknown> = { watch: { query: main.watch }, openDestination: { mutate: main.open }, runProbes: { mutate: main.run } };
  const serp = new Proxy({}, { get: (_target, key) => known[String(key)] ?? procedure });
  return { ipc: new Proxy({}, { get: (_target, key) => (key === 'serp' ? serp : procedure) }), actions: new Proxy({}, { get: (_target, key) => (key === 'then' ? undefined : never) }) };
});
Element.prototype.scrollIntoView = () => undefined;
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
const { SeoSidebar } = await import('../components/SeoSidebar');

const { draw, settle, one, press, focused, goElsewhere, elsewhere } = panelHost();
const URL_ = searchUrl('tea');
let asked: ((state: SerpTabState) => void)[] = [];
const read = async (version: number, documentSeq: number) => {
  await act(async () => asked.at(-1)!(readingOf(snapshotOf('tea', ['a.example']), version, documentSeq)));
  await settle();
};
const audited = (takenAt: number): SeoAuditResponse => ({ status: 'ready', url: URL_, audit: { ...audit(), url: URL_, takenAt } as SeoAudit }) as SeoAuditResponse;
const PENDING: SeoAuditResponse = { status: 'pending', url: URL_ };
let jump: { panel: SeoPanelId; focus: boolean; seq: number };
const show = async (tab: TabState, response: SeoAuditResponse) => {
  await draw(createElement(SeoSidebar, { tab, open: true, response, onOpenChange: () => undefined, jump: jump as never }));
  await settle();
};

beforeEach(() => {
  asked = [];
  main.watch.mockImplementation(() => new Promise<SerpTabState>((resolve) => asked.push(resolve)));
  main.open.mockReset().mockResolvedValue({ status: 'refused', reason: 'search-changed' });
  main.run.mockReset().mockResolvedValue('page-changed');
});

for (const first of ['audit', 'reading'] as const)
  test(`focus-returns-to-open-in-after-a-reload: the ${first} first`, async () => {
    jump = { panel: 'serp', focus: false, seq: 1 };
    await show(tabAt(URL_), audited(1));
    await read(1, 1);
    one('serp-open-in')!.closest('details')!.open = true;
    await press(one('serp-open-in-chatgpt'));
    expect(one('seo-sheet-flash')!.textContent).toBe('Nothing sent: the search changed. Try again.');
    await show(tabAt(URL_, 2), PENDING);
    expect(one('serp-open-in-chatgpt')).toBeNull();
    // Meanwhile it is in the sheet, never on the page's body.
    expect(one('seo-panel')!.contains(focused())).toBe(true);
    if (first === 'audit') await show(tabAt(URL_, 2), audited(2));
    await read(2, 2);
    if (first === 'reading') await show(tabAt(URL_, 2), audited(2));
    expect(focused()).toBe(one('serp-open-in-chatgpt'));
  });

test('focus-the-reader-moved-is-not-taken-back', async () => {
  jump = { panel: 'serp', focus: false, seq: 2 };
  for (const go of [goElsewhere, async () => act(async () => one('seo-pin')!.focus())]) {
    await show(tabAt(URL_), audited(1));
    await read(1, 1);
    await press(one('serp-open-in-chatgpt'));
    await show(tabAt(URL_, 2), PENDING);
    await go();
    const at = focused();
    await show(tabAt(URL_, 2), audited(2));
    await read(2, 2);
    expect(focused()).toBe(at);
    expect([elsewhere(), one('seo-pin')]).toContain(at);
    await draw(createElement('p'));
  }
});

test('visibility-run-keeps-its-focus-over-a-reload', async () => {
  jump = { panel: 'visibility', focus: false, seq: 3 };
  await show(tabAt(URL_), audited(1));
  await press(one('visibility-run'));
  expect(one('seo-sheet-flash')!.textContent).toBe('Nothing sent: the page changed. Try again.');
  await show(tabAt(URL_, 2), PENDING);
  await show(tabAt(URL_, 2), audited(2));
  expect(focused()).toBe(one('visibility-run'));
});
