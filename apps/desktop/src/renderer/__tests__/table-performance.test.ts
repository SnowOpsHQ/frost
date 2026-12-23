// @vitest-environment jsdom
// Spec: specs/desktop-performance.feature.md — independent-table-rows, shared-thumbnails;
// specs/seo-panels.feature.md — open-link-follows-the-link, same-check-keeps-the-focus
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import { linkTargetKey, runAudit } from '@app/seo-core';
import { IDLE_LINK_RUN } from '@app/specs/seo-checks.spec';
import { cleanSnapshot } from '../../../../../packages/seo-core/src/__tests__/fixtures';
import type { TabState } from '@app/specs/browser.spec';
import { Links } from '../components/seo/Links';
import { Images } from '../components/seo/Images';

vi.mock('../ipc', () => ({ actions: {}, ipc: {} }));
const checks = vi.hoisted(() => ({ state: null as unknown }));
vi.mock('../hooks/useChecks', () => ({ useChecks: () => checks.state, checksActions: {} }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const tab = { id: 1, highlight: 'off' } as TabState;

test('independent-table-rows', async () => {
  const audit = runAudit(cleanSnapshot());
  const rootElement = document.createElement('div');
  const root = createRoot(rootElement);
  const read = vi.fn(() => 'https://example.org/other');
  Object.defineProperty(audit.page.linkList[2]!, 'href', { get: read });
  try {
    await act(() => root.render(createElement(Links, { audit, audited: true, tab })));
    const buttons = rootElement.querySelectorAll<HTMLButtonElement>('.links-open');
    expect(read).toHaveBeenCalled();
    read.mockClear();
    await act(() => buttons[1]!.click());
    await act(() => buttons[0]!.click());
    expect(Array.from(buttons, (b) => b.ariaExpanded)).toEqual(['true', 'false', 'false']);
    expect(read).not.toHaveBeenCalled();
    await act(() => rootElement.querySelector<HTMLButtonElement>('[data-type="internal"]')!.click());
    expect(rootElement.querySelector('.links-open')?.ariaExpanded).toBe('false');
  } finally {
    await act(() => root.unmount());
  }
});

test('shared-thumbnails', async () => {
  const root = createRoot(document.createElement('div'));
  const observe = vi.fn();
  const unobserve = vi.fn();
  const ctor = vi.fn();
  vi.stubGlobal('IntersectionObserver', class {
    constructor() { ctor(); }
    observe = observe;
    unobserve = unobserve;
  });
  try {
    await act(() => root.render(createElement(Images, { audit: runAudit(cleanSnapshot()), tab })));
    expect(observe).toHaveBeenCalledTimes(2);
    expect(ctor).toHaveBeenCalledTimes(1);
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
  expect(unobserve).toHaveBeenCalledTimes(2);
});

test('open-link-follows-the-link', async () => {
  const base = cleanSnapshot();
  const [guides] = base.links;
  // Two links of one site: they share a group.
  const audit = runAudit({ ...base, links: [guides!, { ...guides!, href: 'https://example.com/recipes/', text: 'Recipes' }] });
  const [first, second] = audit.page.linkList;
  const broken = (link: typeof first) => ({ url: linkTargetKey(link!.href)!, kind: 'broken', status: 404, method: 'HEAD', finalUrl: null, hops: 0, error: null });
  const ran = (results: unknown[]) => ({ tabId: 1, links: { ...IDLE_LINK_RUN, status: 'running', total: 2, settled: results.length, results } });
  const rootElement = document.createElement('div');
  const root = createRoot(rootElement);
  const render = () => act(() => root.render(createElement(Links, { audit, audited: true, tab: { ...tab } })));
  const openText = () => rootElement.querySelector('.links-open[aria-expanded="true"] [data-testid="seo-link-text"]')?.textContent;
  try {
    checks.state = ran([broken(second)]);
    await render();
    await act(() => rootElement.querySelector<HTMLButtonElement>('[data-testid="seo-links-broken-only"]')!.click());
    await act(() => rootElement.querySelector<HTMLButtonElement>('.links-open')!.click());
    expect(openText()).toBe(second!.text);
    // The check finds the link before it broken too: the open row is still the one that was opened.
    checks.state = ran([broken(second), broken(first)]);
    await render();
    expect(rootElement.querySelectorAll('.links-open')).toHaveLength(2);
    expect(openText()).toBe(second!.text);
  } finally {
    checks.state = null;
    await act(() => root.unmount());
  }
});

test('same-check-keeps-the-focus', async () => {
  const audit = runAudit(cleanSnapshot());
  const rootElement = document.body.appendChild(document.createElement('div'));
  const root = createRoot(rootElement);
  const render = () => act(() => root.render(createElement(Images, { audit, tab: { ...tab } })));
  try {
    await render();
    const all = rootElement.querySelector<HTMLButtonElement>('[data-testid="seo-images-filter"][data-filter="all"]')!;
    all.focus();
    await act(() => all.click());
    // The check was already chosen, so nothing changed; a later update must not move the focus.
    await render();
    expect(document.activeElement).toBe(all);
  } finally {
    await act(() => root.unmount());
    rootElement.remove();
  }
});
