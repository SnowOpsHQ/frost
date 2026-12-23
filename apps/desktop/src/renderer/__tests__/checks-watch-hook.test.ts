// @vitest-environment jsdom
// Spec: specs/seo-checks.spec.ts (ChecksState)
// Acceptance: specs/seo-checks.feature.md (Panels: checks-loading-is-not-idle; Panels and palette: checks-watch-forgets-on-unmount)
import { act, createElement, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import { checksContextOf, runAudit } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { IDLE_HREFLANG_RUN, IDLE_LINK_RUN, IDLE_SITEMAP_RUN, type ChecksState } from '@app/specs/seo-checks.spec';
import { collectedSnapshot } from '../../../../../packages/seo-core/src/__tests__/coverage-cases';

const watch = vi.fn<(input: { tabId: number; sinceVersion: number }) => Promise<ChecksState>>();
vi.mock('../ipc', () => ({ ipc: { checks: { watch: { query: (input: { tabId: number; sinceVersion: number }) => watch(input) } } }, actions: {} }));
vi.mock('../hooks/useGscInspection', () => ({ useGscInspection: () => ({ status: null, entry: null, inspect: () => undefined, openLink: async () => 'opened' }), gscInspectPaletteApi: {} }));
const { useChecks } = await import('../hooks/useChecks');
const { knownChecks } = await import('../checks-view');
const { Links } = await import('../components/seo/Links');
const { Indexability } = await import('../components/seo/Indexability');
const { SheetKept } = await import('../components/seo/SheetSection');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Probe({ tabId }: { tabId: number }) {
  useChecks(tabId);
  return null;
}

test('checks-watch-forgets-on-unmount', async () => {
  const running: ChecksState = { version: 3, tabId: 7, url: 'https://example.com/', links: { ...IDLE_LINK_RUN, status: 'running', total: 4 }, sitemaps: IDLE_SITEMAP_RUN, hreflang: IDLE_HREFLANG_RUN };
  // The first poll answers "running"; the next waits for a push that never comes (the run ends unseen).
  watch.mockImplementation(({ sinceVersion }) => (sinceVersion < 0 ? Promise.resolve(running) : new Promise<ChecksState>(() => undefined)));
  const root = createRoot(document.createElement('div'));
  act(() => root.render(createElement(Probe, { tabId: 7 })));
  await act(async () => undefined);
  expect(knownChecks(7)?.links.status).toBe('running');
  // The Links panel closes: nothing watches tab 7 now, so the palette must not keep offering "Stop link check".
  act(() => root.unmount());
  expect(knownChecks(7)).toBeUndefined();
});

test('checks-loading-is-not-idle', async () => {
  const page = collectedSnapshot();
  const links = ['a', 'b', 'c'].map((name) => ({ ...page.links[0]!, href: `https://example.com/${name}`, text: name }));
  const hreflang = [{ hreflang: 'de', href: 'https://example.com/de', resolved: 'https://example.com/de' }];
  const ended = { status: 'done' as const, startedAt: 100, finishedAt: 101 };
  const gone = { url: 'https://example.com/a', kind: 'broken' as const, status: 404, finalUrl: null, redirects: 0, reason: 'http-error' as const, method: 'HEAD' as const, cached: false };
  const checked: ChecksState = {
    version: 4,
    tabId: 7,
    url: page.url,
    links: { ...IDLE_LINK_RUN, ...ended, total: 1, settled: 1, results: [gone] },
    sitemaps: { ...IDLE_SITEMAP_RUN, ...ended, source: 'robots', listed: false, urlCount: 3 },
    hreflang: { ...IDLE_HREFLANG_RUN, ...ended, alternates: [{ lang: 'de', url: 'https://example.com/de', status: 'missing-return', httpStatus: 200, returnLangs: [] }] },
  };
  const audit = runAudit(collectedSnapshot({ links, linkTotal: 3, hreflang, hreflangTotal: 1, checks: checksContextOf(checked, links) }));
  expect(audit.findings.map(({ ruleId }) => ruleId)).toEqual(expect.arrayContaining(['links-broken', 'sitemap-page-not-listed', 'hreflang-no-return-link']));
  const tab = { id: 7, url: page.url, highlight: 'off' } as unknown as TabState;
  const kept = { led: new Map<string, unknown>(), chosen: new Map<string, unknown>([['links-broken', true]]) };

  /** The panel opened anew, main's first answer held back until `answer`. */
  const open = async (panel: ReactElement) => {
    let answer!: (state: ChecksState) => Promise<void>;
    const first = new Promise<ChecksState>((resolve) => {
      answer = (state) => act(async () => resolve(state));
    });
    watch.mockImplementation(({ sinceVersion }) => (sinceVersion < 0 ? first : new Promise<ChecksState>(() => undefined)));
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    await act(async () => root.render(createElement(SheetKept.Provider, { value: kept }, panel)));
    const one = (testId: string) => host.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
    const said = () => [...host.querySelectorAll('[role="status"]')].map((el) => el.textContent).join('');
    return { host, one, said, answer, close: () => act(() => (root.unmount(), host.remove())) };
  };

  const list = await open(createElement(Links, { audit, audited: true, tab }));
  expect(list.one('seo-link-checks')!.dataset.status).toBe('loading');
  expect(list.one('seo-link-checks-summary')!.textContent).toBe('Loading the link check…');
  expect(list.host.querySelector('[data-rule-id="links-broken"]')).not.toBeNull();
  // "Broken only" was on: it still is, and which links those are is not known yet.
  expect(list.one('seo-links-broken-only')!.getAttribute('aria-pressed')).toBe('true');
  expect(list.host.querySelectorAll('[data-testid="seo-link-row"]')).toHaveLength(0);
  expect(list.host.textContent).not.toMatch(/not checked|No (broken )?links|0 of 3|0 rows/i);
  await list.answer(checked);
  expect([...list.host.querySelectorAll('[data-testid="seo-link-href"]')].map((el) => el.textContent)).toEqual(['/a']);
  expect(list.one('seo-link-checks-summary')!.textContent).toBe('Checked 1 link');
  // It ended before the panel opened: shown, not said.
  expect(list.said()).toBe('');
  list.close();

  kept.chosen.clear();
  const all = await open(createElement(Links, { audit, audited: true, tab }));
  expect([...all.host.querySelectorAll('[data-testid="seo-link-status"]')].map((el) => el.textContent)).toEqual(['Loading…', 'Loading…', 'Loading…']);
  expect(all.one('seo-links-broken-only')).toBeNull();
  await all.answer({ ...checked, links: IDLE_LINK_RUN });
  expect(all.one('seo-link-checks-summary')!.textContent).toBe('3 destinations not checked');
  all.close();

  const path = await open(createElement(Indexability, { audit, audited: true, tab }));
  expect(path.one('seo-sitemap-listed')!.textContent).toBe('Loading…');
  for (const testId of ['seo-sitemap-checks', 'seo-hreflang-checks']) expect(path.one(testId)!.dataset.status).toBe('loading');
  expect(path.host.querySelector('[data-rule-id="sitemap-page-not-listed"]')).not.toBeNull();
  await path.answer(checked);
  expect(path.one('seo-sitemap-listed')!.textContent).toBe('Page is not listed');
  expect(path.said()).toBe('');
  path.close();
});
