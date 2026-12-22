// @vitest-environment jsdom
// Acceptance: specs/browser-chrome.feature.md (The status bar), specs/page-commands.feature.md (Zoom)
import { act, createElement, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { TabState } from '@app/specs/browser.spec';
import { pageAuditSummary } from '@app/specs/audit-summary.spec';
import { DEFAULT_TAB_OVERRIDES } from '@app/specs/render-profile.spec';
import { NOTICE_MESSAGES, UNRESPONSIVE_STATUS } from '@app/specs/tabs.spec';

const calls = vi.hoisted(() => ({ rerunAudit: vi.fn(), pageCommand: vi.fn(async () => undefined) }));
vi.mock('../ipc', () => ({ actions: calls, ipc: {} }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { StatusBar } = await import('../components/StatusBar');
const { onDevtoolsRequest } = await import('../devtools-palette');

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const audited = (error: number, warning: number, info = 0) => pageAuditSummary({ error, warning, info }, Date.now())!;
const tab = (over: Partial<TabState> = {}): TabState =>
  ({ id: 7, url: 'http://kitchen.example/guide', title: '', loading: false, error: null, crashed: false, unresponsive: false, permissionPrompt: null, fullscreen: null, zoom: 1, renderProfile: null, tabOverrides: DEFAULT_TAB_OVERRIDES, overridesStatus: 'active', ...over }) as TabState;
const openOverview = vi.fn();
const show = (over: Partial<TabState> = {}, props: Partial<ComponentProps<typeof StatusBar>> = {}) =>
  act(() => root.render(createElement(StatusBar, { tab: tab(over), notes: { open: false, toggle: () => undefined }, notice: null, ping: 'pong', connection: 'connected', devtoolsOpen: false, onOpenOverview: openOverview, ...props })));
const byId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const findings = () => [...host.querySelectorAll<HTMLElement>('[data-testid="status-finding"]')];

test('status-bar-page-group', async () => {
  show();
  expect(byId('status-audit')).toBeNull();
  expect(host.querySelector('.status-security')?.textContent).toBe('Not secure');
  show({ auditSummary: audited(1, 2, 3) });
  expect(findings().map((el) => [el.tagName, el.textContent, el.getAttribute('aria-label'), el.querySelector('.status-mark')?.getAttribute('data-status')])).toEqual([
    ['BUTTON', '1 error', '1 error. Open Overview', 'error'],
    ['BUTTON', '2 warnings', '2 warnings. Open Overview', 'warning'],
  ]);
  act(() => findings()[1]!.click());
  expect(openOverview).toHaveBeenCalledOnce();
  // The arrow asks once until main has answered; the button keeps focus meanwhile.
  let answer = () => undefined as void;
  calls.rerunAudit.mockImplementation(() => new Promise<void>((resolve) => (answer = resolve)));
  const rerun = byId('status-rerun')!;
  expect(rerun.textContent).toMatch(/^Audited \S/);
  expect(rerun.getAttribute('aria-label')).toBe(`${rerun.textContent}. Run the audit again`);
  act(() => rerun.click());
  act(() => rerun.click());
  expect(calls.rerunAudit.mock.calls).toEqual([[7]]);
  expect([rerun.getAttribute('aria-disabled'), rerun.hasAttribute('disabled')]).toEqual(['true', false]);
  await act(async () => answer());
  expect(rerun.getAttribute('aria-disabled')).toBeNull();
  // A zero is left out; nothing to fix is a pass.
  show({ auditSummary: audited(0, 1) });
  expect(findings().map((el) => el.textContent)).toEqual(['1 warning']);
  show({ auditSummary: audited(0, 0, 5) });
  expect(findings().map((el) => [el.textContent, el.querySelector('.status-mark')?.getAttribute('data-status')])).toEqual([['Nothing to fix', 'pass']]);
  show({ url: 'https://kitchen.example/' });
  expect(host.querySelector('.status-security')?.textContent).toBe('Secure connection');
});

test('status-bar-messages', () => {
  const summary = { auditSummary: audited(1, 0) };
  const message = () => {
    expect(byId('status-audit')).toBeNull();
    expect(host.querySelector('.status-security')).toBeNull();
    return host.querySelector('.status-text')?.textContent;
  };
  show({ ...summary, loading: true });
  expect(message()).toBe('Loading kitchen.example…');
  show({ ...summary, crashed: true });
  expect(message()).toBe('kitchen.example · Page crashed');
  show({ ...summary, unresponsive: true });
  expect(message()).toBe(UNRESPONSIVE_STATUS);
  show(summary, { notice: 'tab-limit' });
  expect(message()).toBe(NOTICE_MESSAGES['tab-limit']);
  show({ url: '' });
  expect(message()).toBe('Ready');
  expect(byId('status-zoom')).toBeNull();
  show(summary);
  expect(host.querySelector('.status-text')).toBeNull();
});

test('status-bar-keeps-focus', async () => {
  // A load, a message, a tab without a page or without render changes: each takes its groups away.
  const summary = { auditSummary: audited(1, 0) };
  const pretends = { tabOverrides: { ...DEFAULT_TAB_OVERRIDES, cssDisabled: true } };
  for (const [button, next] of [
    [() => findings()[0]!, { loading: true }],
    [() => byId('status-rerun')!, { crashed: true }],
    [() => byId('status-render-profile')!, { tabOverrides: DEFAULT_TAB_OVERRIDES }],
    [() => byId('status-render-profile')!, { fullscreen: 'full' }],
    [() => host.querySelector<HTMLElement>('button[aria-label="Zoom in"]')!, { url: '' }],
  ] as const) {
    show({ ...summary, ...pretends });
    button().focus();
    expect(document.activeElement).toBe(button());
    await act(async () => void show({ ...summary, ...pretends, ...next } as Partial<TabState>));
    expect(document.activeElement, JSON.stringify(next)).toBe(byId('status-devtools'));
  }
});

test('status-bar-devtools-switch', () => {
  const asked = vi.fn();
  const stop = onDevtoolsRequest(asked);
  show();
  const button = byId('status-devtools')!;
  expect([button.textContent, button.getAttribute('aria-pressed')]).toEqual(['SEO Devtools', 'false']);
  act(() => button.click());
  expect(asked).toHaveBeenCalledExactlyOnceWith({ kind: 'toggle' });
  show({}, { devtoolsOpen: true });
  expect(button.getAttribute('aria-pressed')).toBe('true');
  stop();
});

test('status-bar-zoom-steps', () => {
  const button = (name: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
  show();
  expect(byId('status-zoom')!.textContent).toBe('100%');
  act(() => button('Zoom out').click());
  act(() => button('Zoom in').click());
  expect(calls.pageCommand.mock.calls).toEqual([['zoom-out'], ['zoom-in']]);
  calls.pageCommand.mockClear();
  show({ zoom: 5 });
  act(() => button('Zoom in').click());
  expect([button('Zoom in').getAttribute('aria-disabled'), button('Zoom out').getAttribute('aria-disabled')]).toEqual(['true', null]);
  show({ zoom: 0.25 });
  act(() => button('Zoom out').click());
  expect(button('Zoom out').getAttribute('aria-disabled')).toBe('true');
  // Chromium's float for either end is that end too, as in `stepZoom`.
  show({ zoom: 4.999999999999999 });
  act(() => button('Zoom in').click());
  expect(button('Zoom in').getAttribute('aria-disabled')).toBe('true');
  show({ zoom: 0.25000000000000006 });
  act(() => button('Zoom out').click());
  expect(button('Zoom out').getAttribute('aria-disabled')).toBe('true');
  expect(calls.pageCommand).not.toHaveBeenCalled();
  show({ zoom: 4 });
  expect(button('Zoom in').getAttribute('aria-disabled')).toBeNull();
});

test('status bar: Feedback and the connection share the corner', () => {
  show();
  const corner = byId('ping')!.closest('.status-group')!;
  expect(corner).toBe(host.querySelector('footer')!.querySelector('.status-end')!.lastElementChild);
  expect(corner.querySelector('button')!.getAttribute('aria-label')).toBe('Send feedback');
  expect(corner.querySelector('.connection')!.textContent).toBe('Connectedpong');
});
