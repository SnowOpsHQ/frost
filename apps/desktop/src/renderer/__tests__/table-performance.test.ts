// @vitest-environment jsdom
// Spec: specs/desktop-performance.feature.md — independent-table-rows, shared-thumbnails;
// specs/seo-panels.feature.md — open-link-follows-the-link, same-check-keeps-the-focus
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import { linkTargetKey, runAudit } from '@app/seo-core';
import { IDLE_LINK_RUN, type LinkCheckResult } from '@app/specs/seo-checks.spec';
import { cleanSnapshot } from '../../../../../packages/seo-core/src/__tests__/fixtures';
import type { TabState } from '@app/specs/browser.spec';
import { Links } from '../components/seo/Links';
import { linkDestinationCell } from '../components/seo/LinkChecks';
import { SheetKept, type Kept } from '../components/seo/SheetSection';
import { Images } from '../components/seo/Images';

vi.mock('../ipc', () => ({ actions: {}, ipc: {} }));
const checks = vi.hoisted(() => ({ state: null as unknown }));
vi.mock('../hooks/useChecks', () => ({ useChecks: () => checks.state, checksActions: {} }));
vi.mock('../components/seo/LinkChecks', { spy: true });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const tab = { id: 1, highlight: 'off' } as TabState;

function filterTable(element: HTMLElement, value: string) {
  return act(() => {
    const input = element.querySelector('input')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

// specs/desktop-performance.feature.md — refine-link-filter
test('refine-link-filter skips excluded destinations and restores their latest check', async () => {
  const base = cleanSnapshot();
  const links = Array.from({ length: 300 }, (_, i) => ({ ...base.links[0]!, href: `https://example.org/${i}`, text: `Link ${i}` }));
  const audit = runAudit({ ...base, links });
  const status = vi.fn(() => 200);
  const result: LinkCheckResult = {
    url: linkTargetKey(links[260]!.href)!, kind: 'ok', get status() { return status(); },
    finalUrl: null, method: 'HEAD', reason: null, redirects: 0, cached: false,
  };
  const element = document.createElement('div');
  const root = createRoot(element);
  const render = (current: LinkCheckResult) => {
    checks.state = { tabId: tab.id, links: { ...IDLE_LINK_RUN, status: 'done', total: 1, settled: 1, results: [current] } };
    return act(() => root.render(createElement(Links, { audit, audited: true, tab })));
  };
  try {
    await render(result);
    const rows = () => element.querySelectorAll('[data-testid="seo-link-row"]');
    const button = rows()[260]!.querySelector('button');
    expect(rows()[260]!.textContent).toContain('200');
    await filterTable(element, 'Link 1');
    expect(rows()).toHaveLength(111);
    status.mockClear();
    await filterTable(element, 'Link 19');
    expect(rows()).toHaveLength(11);
    await filterTable(element, 'Link 1');
    expect(rows()).toHaveLength(111);
    expect(status).not.toHaveBeenCalled();
    await render({ ...result, kind: 'broken', status: 404 });
    await filterTable(element, '');
    expect(rows()).toHaveLength(300);
    expect(rows()[260]!.querySelector('button')).toBe(button);
    expect(rows()[260]!.textContent).toContain('404');
  } finally {
    checks.state = null;
    act(() => root.unmount());
  }
});

// specs/desktop-performance.feature.md — link-filter-keeps-checks, reuse-link-cells
test('link-filter-keeps-checks and reuse-link-cells through a reset and neighbouring expansions', async () => {
  const base = cleanSnapshot();
  const links = Array.from({ length: 200 }, (_, i) => ({ ...base.links[0]!, href: `https://example.org/${i}`, text: `Link ${i}` }));
  const audit = runAudit({ ...base, links });
  const status = vi.fn(() => 200);
  const result: LinkCheckResult = {
    url: linkTargetKey(links[11]!.href)!, kind: 'ok', get status() { return status(); },
    finalUrl: null, method: 'HEAD', reason: null, redirects: 0, cached: false,
  };
  checks.state = { tabId: tab.id, links: { ...IDLE_LINK_RUN, status: 'done', total: 1, settled: 1, results: [result] } };
  const element = document.createElement('div');
  const root = createRoot(element);
  const rows = () => element.querySelectorAll('[data-testid="seo-link-row"]');
  const buttons = () => Array.from(rows(), row => row.querySelector('button')!);
  try {
    await act(() => root.render(createElement(Links, { audit, audited: true, tab })));
    const original = buttons();
    const cell = rows()[11]!.querySelector('[data-testid="seo-link-status"]');
    expect(cell?.textContent).toContain('200');
    expect(status).toHaveBeenCalled();
    const draw = vi.mocked(linkDestinationCell);
    expect(draw.mock.calls.some(([kind]) => kind === 'ok')).toBe(true);
    draw.mockClear();
    status.mockClear();
    await filterTable(element, 'Link 11');
    expect(rows()).toHaveLength(11);
    expect(buttons()[0]).toBe(original[11]);
    await filterTable(element, 'absent');
    expect(rows()).toHaveLength(0);
    await filterTable(element, '');
    expect(buttons().every((button, index) => button === original[index])).toBe(true);
    expect(rows()[11]!.querySelector('[data-testid="seo-link-status"]')).toBe(cell);
    for (const i of [10, 12, 111, 11]) {
      await act(() => original[i]!.click());
      expect(element.querySelector('.links-open[aria-expanded="true"]')).toBe(original[i]);
      expect(element.querySelectorAll('.links-detail')).toHaveLength(1);
    }
    expect(status).not.toHaveBeenCalled();
    expect(draw.mock.calls.filter(([kind]) => kind === 'ok')).toHaveLength(0);
  } finally {
    checks.state = null;
    act(() => root.unmount());
  }
});

// specs/desktop-performance.feature.md — link-button-text
test('link-button-text keeps both directions and full tooltips inside the named button', async () => {
  const base = cleanSnapshot();
  const text = 'تقرير 25 <strong>';
  const path = '/guide?year=2026#results';
  const audit = runAudit({ ...base, links: [{ ...base.links[0]!, text, href: `https://example.org${path}`, target: '_blank' }] });
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    await act(() => root.render(createElement(Links, { audit, audited: true, tab })));
    const labels = [...host.querySelectorAll<HTMLElement>('.links-open bdi')];
    expect(labels.map((el) => el.textContent)).toEqual([text, path, 'target _blank']);
    for (const label of labels) {
      expect(label.dir).toBe('auto');
      expect(label.title).toBe(`\u2068${label.textContent}\u2069`);
      expect(label.closest('[aria-hidden="true"], [inert]')).toBeNull();
      expect(['none', 'presentation']).toContain(label.getAttribute('role'));
    }
    expect(host.querySelector('.links-site bdi')!.hasAttribute('role')).toBe(false);
  } finally {
    act(() => root.unmount());
  }
});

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

// specs/desktop-performance.feature.md — reuse-link-descriptions
test('reuse-link-descriptions through expansion, filtering and the first answer', async () => {
  const base = cleanSnapshot();
  const links = Array.from({ length: 100 }, (_, i) => ({ ...base.links[0]!, text: `Result ${i}` }));
  const audit = runAudit({ ...base, links });
  const link = audit.page.linkList[0]!;
  const scheme = vi.fn(() => 'https:');
  Object.defineProperty(link, 'scheme', { get: scheme });
  const element = document.createElement('div');
  const root = createRoot(element);
  const render = (current = audit) => act(() => root.render(createElement(Links, { audit: current, audited: true, tab })));
  const cells = () => [...element.querySelectorAll<HTMLElement>('[data-testid="seo-link-markup"]')];
  try {
    await render();
    const [first, second] = cells();
    expect(first).not.toBe(second);
    expect(first!.textContent).toBe('OK');
    expect(scheme).toHaveBeenCalled();
    scheme.mockClear();
    const button = element.querySelector<HTMLButtonElement>('.links-open')!;
    await act(() => button.click());
    expect(button.ariaExpanded).toBe('true');
    await act(() => button.click());
    expect(button.ariaExpanded).toBe('false');
    checks.state = { tabId: 1, links: IDLE_LINK_RUN };
    await render();
    await filterTable(element, 'Result 1');
    expect(button.closest('tr')!.hasAttribute('inert')).toBe(true);
    await filterTable(element, '');
    expect(scheme).not.toHaveBeenCalled();
    expect(cells()[0]).toBe(first);
    expect(cells()[1]).toBe(second);
    expect(element.querySelector('.links-open')).toBe(button);
    await render(runAudit({ ...base, links: [{ ...base.links[0]!, text: '' }] }));
    expect(cells()[0]!.textContent).toBe('No text');
  } finally {
    checks.state = null;
    act(() => root.unmount());
  }
});

// specs/desktop-performance.feature.md — link-detail-local-update
test('link-detail-local-update leaves unrelated checked destinations alone', async () => {
  const base = cleanSnapshot();
  const links = Array.from({ length: 120 }, (_, i) => ({ ...base.links[0]!, href: `https://example.org/${i}`, text: `Link ${i}` }));
  const audit = runAudit({ ...base, links });
  const status = vi.fn(() => 200);
  const result: LinkCheckResult = {
    url: linkTargetKey(links[60]!.href)!, kind: 'ok', get status() { return status(); },
    finalUrl: null, method: 'HEAD', reason: null, redirects: 0, cached: false,
  };
  checks.state = { tabId: tab.id, links: { ...IDLE_LINK_RUN, status: 'done', total: 1, settled: 1, results: [result] } };
  const element = document.createElement('div');
  const root = createRoot(element);
  try {
    await act(() => root.render(createElement(Links, { audit, audited: true, tab })));
    const buttons = element.querySelectorAll<HTMLButtonElement>('.links-open');
    expect(status).toHaveBeenCalled();
    status.mockClear();
    for (const [index, opened] of [[0, true], [119, true], [119, false]] as const) {
      await act(() => buttons[index]!.click());
      expect(buttons[index]!.ariaExpanded).toBe(String(opened));
      expect(element.querySelectorAll('.links-detail')).toHaveLength(opened ? 1 : 0);
    }
    expect(buttons[0]!.ariaExpanded).toBe('false');
    expect(buttons[119]!.ariaExpanded).toBe('false');
    expect(element.querySelectorAll('.links-open')[60]).toBe(buttons[60]);
    expect(status).not.toHaveBeenCalled();
  } finally {
    checks.state = null;
    act(() => root.unmount());
  }
});

// specs/desktop-performance.feature.md — one-visible-link-detail
test('one-visible-link-detail after restoring another set of sheet choices', async () => {
  const base = cleanSnapshot();
  const links = Array.from({ length: 100 }, (_, i) => ({ ...base.links[0]!, href: `https://example.org/${i}`, text: `Link ${i}` }));
  const audit = runAudit({ ...base, links });
  const element = document.body.appendChild(document.createElement('div'));
  const root = createRoot(element);
  const saved = (): Kept => ({ chosen: new Map(), led: new Map() });
  const a = saved();
  const b = saved();
  const render = (value: Kept) => act(() => root.render(createElement(SheetKept.Provider, { value }, createElement(Links, { audit, audited: true, tab }))));
  const buttons = () => element.querySelectorAll<HTMLButtonElement>('.links-open');
  const filter = (value: string) => filterTable(element, value);
  try {
    await render(a);
    await act(() => buttons()[0]!.click());
    await render(b);
    await act(() => buttons()[1]!.click());
    await render(a);
    expect(element.querySelectorAll('.links-detail')).toHaveLength(1);
    expect(buttons()[0]!.ariaExpanded).toBe('true');
    buttons()[0]!.focus();
    await filter('Link 99');
    expect.soft(element.querySelector('.links-detail')).toBeNull();
    expect.soft(document.activeElement).toBe(element.querySelector('[data-testid="seo-links-type"][aria-pressed="true"]'));
    await filter('');
    expect(element.querySelector('.links-detail')).toBeNull();
    expect(buttons()[0]!.ariaExpanded).toBe('false');
  } finally {
    await act(() => root.unmount());
    element.remove();
  }
});

// specs/desktop-performance.feature.md
test('link-status-keeps-markup', async () => {
  const base = cleanSnapshot();
  const url = 'https://example.com/first';
  const auditWith = (text: string) => runAudit({ ...base, links: [{ ...base.links[0]!, href: url, text }] });
  const audit = auditWith('Guide');
  const read = vi.fn(() => 'Guide');
  Object.defineProperty(audit.page.linkList[0]!, 'text', { get: read });
  const element = document.createElement('div');
  const root = createRoot(element);
  const render = (next = audit) => act(() => root.render(createElement(Links, { audit: next, audited: true, tab })));
  const status = () => element.querySelector('[data-testid="seo-link-status"]')!.textContent;
  try {
    checks.state = null;
    await render();
    expect(status()).toBe('Loading…');
    expect(read).toHaveBeenCalled();
    read.mockClear();
    checks.state = { tabId: 1, links: IDLE_LINK_RUN };
    await render();
    expect(status()).toBe('Not checked');
    checks.state = { tabId: 1, links: { ...IDLE_LINK_RUN, status: 'running', total: 1 } };
    await render();
    expect(status()).toBe('Checking…');
    const ok: LinkCheckResult = { url, kind: 'ok', status: 200, finalUrl: null, method: 'HEAD', reason: null, redirects: 0, cached: false };
    checks.state = { tabId: 1, links: { ...IDLE_LINK_RUN, status: 'done', total: 1, settled: 1, results: [ok] } };
    await render();
    expect(status()).toBe('200');
    expect(read).not.toHaveBeenCalled();
    await act(() => element.querySelector<HTMLButtonElement>('.links-open')!.click());
    checks.state = null;
    await render(auditWith('Changed'));
    expect(element.querySelector('.links-text')!.textContent).toBe('Changed');
    expect(element.querySelector('.links-detail')).toBeNull();
    expect(status()).toBe('Loading…');
  } finally {
    checks.state = null;
    await act(() => root.unmount());
  }
});

// specs/desktop-performance.feature.md
test('link-progress-keeps-settled-rows', async () => {
  const base = cleanSnapshot();
  const first = 'https://example.com/first';
  const last = 'https://example.com/last';
  const audit = runAudit({ ...base, links: [first, last, last + '#second'].map((href) => ({ ...base.links[0]!, href })) });
  const read = vi.fn(() => last);
  Object.defineProperty(audit.page.linkList[1]!, 'href', { get: read });
  const element = document.createElement('div');
  const root = createRoot(element);
  const ok = (url: string): LinkCheckResult => ({ url, kind: 'ok', status: 200, finalUrl: null, method: 'HEAD', reason: null, redirects: 0, cached: false });
  const update = async (results: LinkCheckResult[]) => {
    checks.state = { tabId: 1, links: { ...IDLE_LINK_RUN, status: results.length === 2 ? 'done' : 'running', total: 2, settled: results.length, results } };
    await act(() => root.render(createElement(Links, { audit, audited: true, tab })));
  };
  const labels = () => Array.from(element.querySelectorAll('[data-testid="seo-link-status"]'), (node) => node.textContent);
  try {
    await update([ok(last)]);
    expect(labels()).toEqual(['Checking…', '200', '200']);
    read.mockClear();
    await update([ok(first), ok(last)]);
    expect(labels()).toEqual(['200', '200', '200']);
    expect(read).not.toHaveBeenCalled();
    await act(() => element.querySelectorAll<HTMLButtonElement>('.links-open')[1]!.click());
    await update([ok(first), { ...ok(last), kind: 'redirect', redirects: 1, finalUrl: first }]);
    expect(element.querySelector('.links-ended')?.textContent).toContain(first);
    await update([ok(first), { ...ok(last), kind: 'skipped', status: null, method: null, reason: 'private' }]);
    expect(labels()[1]).toContain('Private address');
    expect(element.querySelector('.links-ended')).toBeNull();
    await update([]);
    expect(labels()).toEqual(['Checking…', 'Checking…', 'Checking…']);
  } finally {
    checks.state = null;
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
