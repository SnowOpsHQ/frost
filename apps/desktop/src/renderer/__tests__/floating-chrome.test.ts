// @vitest-environment jsdom
// Spec: specs/floating-view.spec.ts (FLOATING_STOP_LABELS, FLOATING_PROMPT_HINT), specs/browser.spec.ts (PageBounds)
// Acceptance: specs/floating-view.feature.md (The chrome's part)
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { BrowserState, TabState } from '@app/specs/browser.spec';
import { FLOATING_PROMPT_HINT, FLOATING_STOP_LABELS } from '@app/specs/floating-view.spec';

const sent = vi.hoisted(() => ({ calls: [] as [string, unknown][], enters: true, boundsFail: false }));
vi.mock('../ipc', () => {
  const never = () => new Promise<never>(() => undefined);
  const procedure: unknown = new Proxy(() => undefined, { get: (_target, key) => (key === 'then' ? undefined : key === 'query' || key === 'mutate' ? never : procedure) });
  const actions = {
    enterFloating: async (at: unknown) => {
      sent.calls.push(['enterFloating', at]);
      return sent.enters;
    },
    setPageBounds: async (bounds: unknown) => {
      sent.calls.push(['setPageBounds', bounds]);
      return !sent.boundsFail;
    },
  };
  return { ipc: procedure, actions: new Proxy(actions, { get: (target, key) => (key === 'then' ? undefined : (Reflect.get(target, key) ?? never)) }) };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = () => undefined;
let resized: () => void;
vi.stubGlobal('ResizeObserver', class {
  constructor(callback: () => void) {
    resized = callback;
  }
  observe() {}
  disconnect() {}
});

const { ChromeRow } = await import('../components/ChromeRow');
const { TabStrip } = await import('../components/TabStrip');
const { PageArea } = await import('../components/PagePanels');
const { RequestAnnouncement } = await import('../components/RequestAnnouncement');

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  sent.calls = [];
  sent.enters = true;
  sent.boundsFail = false;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});
const render = (element: ReactElement) => act(async () => root.render(element));

const PROMPT = { id: '0f8b2f63-3b7e-4b0e-9d43-7f1f0d6f2a11', origin: 'https://kitchen.example', topLevelOrigin: null, permission: 'notifications' } as const;
const tab = (id: number, over: Partial<TabState> = {}): TabState => ({ id, url: '', title: '', loading: false, canGoBack: false, canGoForward: false, error: null, crashed: false, unresponsive: false, permissionPrompt: null, fullscreen: null, zoom: 1, ...over }) as TabState;
const stateOf = (tabs: TabState[], floating: BrowserState['floating']) => ({ tabs, activeTabId: 1, focusAddressBarSeq: 0, floating }) as unknown as BrowserState;

test('stop-after-the-address-bar-enters-the-view', async () => {
  const agent = { state: null, open: false, folded: false, setOpen: () => undefined, show: () => undefined, focusAfter: { current: null }, toggleRef: { current: null } };
  const row = (floating: BrowserState['floating']) => render(createElement(ChromeRow, { state: stateOf([tab(1)], floating), tab: undefined, sidebarOpen: false, onToggleSidebar: () => undefined, onOpenOverview: () => undefined, agent }));
  const stop = () => host.querySelector<HTMLElement>('[data-testid="floating-stop"]');
  await row(null);
  expect(stop()).toBeNull();
  for (const shows of ['prompt', 'find'] as const) {
    await row(shows);
    expect(stop()!.getAttribute('aria-label')).toBe(FLOATING_STOP_LABELS[shows]);
    expect(stop()!.previousElementSibling!.classList.contains('address')).toBe(true);
  }
  const input = host.querySelector<HTMLElement>('.address-input')!;
  input.focus();
  await act(async () => stop()!.focus());
  expect(sent.calls).toEqual([['enterFloating', 'start']]);
  // It keeps no focus: coming back to the window must not send it in again.
  expect(document.activeElement).toBe(document.body);
  // From after it (Shift+Tab): at the view's end.
  host.querySelector<HTMLElement>('[data-testid="agent-toggle"]')!.focus();
  await act(async () => stop()!.focus());
  expect(sent.calls.at(-1)).toEqual(['enterFloating', 'end']);
  // The view went meanwhile: focus isn't lost.
  sent.enters = false;
  await act(async () => stop()!.focus());
  expect(document.activeElement).toBe(input);
});

test('request-is-announced-once', async () => {
  const say = async (prompt: typeof PROMPT | null, shown: boolean) => {
    await render(createElement(RequestAnnouncement, { prompt, shown }));
    return host.querySelector('[data-testid="permission-announcement"]')!;
  };
  const region = await say(null, false);
  expect(region.getAttribute('aria-live')).toBe('polite');
  expect(region.textContent).toBe('');
  // Not before it can be answered; then with how to.
  expect((await say(PROMPT, false)).textContent).toBe('');
  const said = `kitchen.example wants to show notifications. ${FLOATING_PROMPT_HINT}`;
  expect((await say(PROMPT, true)).textContent).toBe(said);
  // Covered and back: the same words, so nothing is said again.
  expect((await say(PROMPT, false)).textContent).toBe(said);
  expect((await say(null, false)).textContent).toBe('');
});

test('tab-says-a-request-is-waiting', async () => {
  const dots = async (floating: BrowserState['floating']) => {
    await render(createElement(TabStrip, { state: stateOf([tab(1, { permissionPrompt: PROMPT }), tab(2, { permissionPrompt: PROMPT }), tab(3)], floating) }));
    return [...host.querySelectorAll('[role="tab"]')].map((el) => el.querySelector('[data-testid="tab-permission-dot"]') !== null);
  };
  // The active tab's too while its request can't be on screen (a sheet is over the page).
  expect(await dots(null)).toEqual([true, true, false]);
  expect(await dots('find')).toEqual([true, true, false]);
  expect(await dots('prompt')).toEqual([false, true, false]);
});

test('page-area-says-when-it-is-covered', async () => {
  let sheet = 0;
  const box = (y: number, height: number) => ({ x: 0, y, width: 800, height }) as DOMRect;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return this.className === 'page-area' ? box(100 + sheet, 600 - sheet) : this.className === 'address' ? ({ ...box(8, 36), x: 212 } as DOMRect) : box(100, 600);
  });
  // The palette's status line is always in the column, out of its flow: it covers nothing.
  await render(createElement('div', { className: 'page-column' }, createElement('p', { role: 'status' }), createElement(PageArea, { tab: undefined, empty: false })));
  expect(sent.calls).toEqual([['setPageBounds', { x: 0, y: 100, width: 800, height: 600, covered: false }]]);
  sheet = 380;
  act(() => resized());
  expect(sent.calls.at(-1)).toEqual(['setPageBounds', { x: 0, y: 480, width: 800, height: 220, covered: true }]);
});

// specs/desktop-performance.feature.md
test('report-new-page-bounds-only', async () => {
  let x = 0;
  let addressX = 90;
  let covered = false;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return { x: this.className === 'address' ? addressX : x, y: 80, width: 920, height: this.className === 'page-column' && covered ? 600 : 550 } as DOMRect;
  });
  await render(createElement('div', { className: 'page-column' },
    createElement('div', { className: 'chrome-row' }, createElement('div', { className: 'address' })),
    createElement(PageArea, { tab: undefined, empty: false })));
  act(() => resized());
  window.dispatchEvent(new Event('resize'));
  expect(sent.calls).toHaveLength(1);
  x = 0.5;
  act(() => resized());
  addressX = 154;
  act(() => resized());
  covered = true;
  act(() => resized());
  act(() => resized());
  expect(sent.calls).toHaveLength(4);
  expect(sent.calls.at(-1)).toEqual(['setPageBounds', { x, addressX, covered, y: 80, width: 920, height: 550 }]);
});

test('report-new-page-bounds-only retries an unacknowledged layout', async () => {
  sent.boundsFail = true;
  await render(createElement(PageArea, { tab: undefined, empty: false }));
  sent.boundsFail = false;
  await act(async () => resized());
  await act(async () => resized());
  expect(sent.calls).toHaveLength(2);
});
