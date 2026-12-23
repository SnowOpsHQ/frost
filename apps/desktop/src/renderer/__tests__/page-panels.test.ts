// @vitest-environment jsdom
// Spec: specs/browse-guard.spec.ts; Acceptance: specs/browse-guard.feature.md (page-panel-hands-focus-on)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { TabState } from '@app/specs/browser.spec';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
const actions = vi.hoisted(() => ({ focusPage: vi.fn(async () => true), reload: vi.fn(async () => undefined), back: vi.fn(async () => undefined), setPageBounds: vi.fn(async () => undefined) }));
vi.mock('../ipc', () => ({ actions, ipc: {} }));
vi.mock('../components/StartView', () => ({ StartView: () => null }));
vi.mock('../components/RenderProfile', () => ({ RenderDeviceOutline: () => null }));
const { PageArea } = await import('../components/PagePanels');

const tab = (changes: Partial<TabState> = {}): TabState => ({ id: 1, url: 'https://a.test/', loading: false, canGoBack: false, error: null, crashed: false, renderProfile: null, ...changes }) as TabState;
const failed = tab({ error: { url: 'https://a.test/', code: -102, description: 'ERR_CONNECTION_REFUSED' } as TabState['error'] });
const crashed = tab({ crashed: true });

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const show = (shown: TabState) => act(async () => root.render(createElement(PageArea, { tab: shown, empty: false })));
const button = (id: string) => host.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!;

test('page-panel-hands-focus-on', async () => {
  // The panel's button goes with it once the page is back: focus goes to the page.
  for (const [from, id] of [[failed, 'page-error-retry'], [crashed, 'page-crashed-reload']] as const) {
    await show(from);
    button(id).focus();
    await show(tab());
    expect(actions.focusPage, id).toHaveBeenCalledOnce();
    actions.focusPage.mockClear();
  }
  // Another panel instead of the page: its main button.
  actions.focusPage.mockResolvedValue(false);
  await show(crashed);
  button('page-crashed-reload').focus();
  await show(failed);
  expect(document.activeElement).toBe(button('page-error-retry'));
  actions.focusPage.mockClear();
  // Focus that is elsewhere, or in another window, is left alone.
  button('page-error-retry').blur();
  await show(tab());
  await show(failed);
  button('page-error-retry').focus();
  vi.mocked(document.hasFocus).mockReturnValue(false);
  await show(tab());
  expect(actions.focusPage).not.toHaveBeenCalled();
});

const dns = { url: 'https://nowhere.test/', code: -105, description: 'ERR_NAME_NOT_RESOLVED' } as TabState['error'];
const certificate = { url: 'https://a.test/', code: -202, description: 'ERR_CERT_AUTHORITY_INVALID' } as TabState['error'];

test('page-panel-hands-focus-on: another failure is another panel', async () => {
  actions.focusPage.mockResolvedValue(false);
  // Another tab's failure, then another failure of the same tab: the focused button may have no twin there.
  for (const next of [tab({ id: 2, error: certificate }), tab({ error: certificate })]) {
    await show(tab({ error: dns }));
    const before = host.querySelector('[data-testid="page-error"]');
    button('page-error-edit').focus();
    await show(next);
    expect(host.querySelector('[data-testid="page-error"]')).not.toBe(before);
    expect(button('page-error-edit')).toBeNull();
    expect(document.activeElement).toBe(button('page-error-retry'));
  }
  // The same failure again (Try again did not help) is the same panel: the button and its focus stay.
  await show(tab({ error: dns }));
  const retry = button('page-error-retry');
  retry.focus();
  await show(tab({ loading: true, error: { ...dns! } }));
  expect(document.activeElement).toBe(retry);
  // One button of a panel that stays goes: its main one takes focus.
  await show(tab({ error: dns, canGoBack: true }));
  button('page-error-back').focus();
  await show(tab({ error: dns }));
  expect(document.activeElement).toBe(button('page-error-edit'));
});

test('page-panel-hands-focus-on: no page and no panel leaves the address bar', async () => {
  const address = document.body.appendChild(document.createElement('input'));
  address.className = 'address-input';
  try {
    actions.focusPage.mockResolvedValue(false);
    await show(tab({ error: dns }));
    button('page-error-edit').focus();
    await act(async () => root.render(createElement(PageArea, { tab: tab({ url: '' }), empty: true })));
    expect(document.activeElement).toBe(address);
    // In a window without focus the page is never focused (it would come to the front); the chrome's own place waits.
    await show(tab({ error: dns }));
    button('page-error-edit').focus();
    vi.mocked(document.hasFocus).mockReturnValue(false);
    actions.focusPage.mockClear();
    await show(tab());
    expect(actions.focusPage).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(address);
  } finally {
    address.remove();
  }
});
