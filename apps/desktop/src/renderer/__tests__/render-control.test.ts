// @vitest-environment jsdom
// Spec: specs/render-profile.spec.ts (RenderControlProps, RENDER_CONTROL_TEST_IDS, RENDER_STATUS_TEXT, RENDER_RESET_LABELS,
// RENDER_NOTES_ID, RENDER_CUSTOM_FIELD_LABELS), specs/browser.spec.ts (BrowserState.renderCustomRequest)
// Acceptance: specs/render-profile.feature.md (The render control; The notes row; The custom field)
import { act, createElement, Fragment } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { BrowserState, TabState } from '@app/specs/browser.spec';
import {
  DEFAULT_RENDER_PROFILE,
  DEFAULT_TAB_OVERRIDES,
  NOT_THE_REAL_CRAWLER_LABEL,
  PINNED_TO_SITE_LABEL,
  RENDER_CONTROL_TEST_IDS as IDS,
  RENDER_CUSTOM_FIELD_LABELS,
  RENDER_NOTES_ID,
  RENDER_RESET_LABELS,
  RENDER_STATUS_TEXT,
  TAB_OVERRIDES_FAILED_NOTE,
  type TabRenderProfile,
} from '@app/specs/render-profile.spec';

const actions = vi.hoisted(() => {
  const known: Record<string, ReturnType<typeof vi.fn>> = {};
  return new Proxy(known, { get: (target, key: string) => (target[key] ??= vi.fn(async () => undefined)) }) as Record<'popupRenderMenu' | 'reload' | 'clearRenderProfile' | 'setRenderProfile' | 'setTabOverrides', ReturnType<typeof vi.fn>>;
});
vi.mock('../ipc', () => ({ actions }));

const { RenderControl, RenderNotes, RenderStatus } = await import('../components/RenderControl');
const { PageHeader } = await import('../components/PageHeader');
const { StatusOverridesChip } = await import('../components/RenderProfile');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class FakeObserver {
  observe(): void {}
  disconnect(): void {}
}

function tab(changes: Partial<TabState> = {}): TabState {
  return {
    id: 4,
    url: 'https://www.example.com/a',
    title: 'A',
    loading: false,
    canGoBack: false,
    canGoForward: false,
    error: null,
    crashed: false,
    unresponsive: false,
    permissionPrompt: null,
    fullscreen: null,
    zoom: 1,
    auditVersion: 1,
    documentSeq: 1,
    highlight: 'off',
    highlightPhrase: null,
    renderProfile: null,
    tabOverrides: DEFAULT_TAB_OVERRIDES,
    loadedUnderOverrides: false,
    overridesRevision: 0,
    overridesStatus: 'active',
    ...changes,
  } as TabState;
}

const profile = (over: Partial<TabRenderProfile> = {}): TabRenderProfile => ({
  profile: { ...DEFAULT_RENDER_PROFILE, javascriptDisabled: true },
  source: 'tab',
  pinned: false,
  needsReload: false,
  status: 'active',
  ...over,
});

const googlebot = { ...DEFAULT_RENDER_PROFILE, device: 'phone', userAgent: 'googlebot-smartphone' } as const;

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', FakeObserver);
  Element.prototype.scrollIntoView = () => undefined;
  for (const key of Object.keys(actions)) delete (actions as Record<string, unknown>)[key];
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const byId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const control = (t: TabState | undefined, notesOpen = false, onToggleNotes = () => undefined) =>
  act(() => root.render(createElement(Fragment, null, createElement(RenderStatus, { tab: t }), createElement(RenderControl, { tab: t, notesOpen, onToggleNotes }))));

/** A popup that stays open until `close` is called with its result. */
function deferredPopup() {
  let close!: (result: { custom: boolean }) => void;
  actions.popupRenderMenu.mockImplementation(() => new Promise((resolve) => (close = resolve)));
  return (result: { custom: boolean }) => act(async () => close(result));
}

describe('render control', () => {
  test('render-control-icon-opens-the-menu', async () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 300, bottom: 40, top: 12, right: 328, width: 28, height: 28, x: 300, y: 12, toJSON: () => ({}) });
    control(tab());
    const button = byId(IDS.control)! as HTMLButtonElement;
    expect(button.tagName).toBe('BUTTON');
    expect([button.getAttribute('aria-label'), button.getAttribute('aria-haspopup'), button.getAttribute('aria-expanded')]).toEqual(['Render profile', 'menu', 'false']);
    const close = deferredPopup();
    await act(async () => button.click());
    // At the control's bottom-left; aria-expanded while open.
    expect(actions.popupRenderMenu).toHaveBeenCalledWith({ x: 300, y: 40 });
    expect(button.getAttribute('aria-expanded')).toBe('true');
    // A second press while it is open does nothing.
    await act(async () => button.click());
    expect(actions.popupRenderMenu).toHaveBeenCalledTimes(1);
    await close({ custom: false });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);
    // ArrowDown opens it too.
    button.blur();
    const again = deferredPopup();
    await act(async () => button.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
    expect(actions.popupRenderMenu).toHaveBeenCalledTimes(2);
    // Custom…: focus is the custom field's, not the control's.
    await again({ custom: true });
    expect(document.activeElement).not.toBe(button);
  });

  test('focus-stays-put-when-the-tab-changed', async () => {
    control(tab({ id: 4 }));
    const close = deferredPopup();
    await act(async () => byId(IDS.control)!.click());
    control(tab({ id: 5 }));
    await close({ custom: false });
    expect(document.activeElement).toBe(document.body);
  });

  test('focus-follows-the-menu-button-from-icon-to-chip', () => {
    control(tab());
    (byId(IDS.control) as HTMLButtonElement).focus();
    // The profile arrives: the icon gives way to the chip, which takes the focus.
    control(tab({ renderProfile: profile() }));
    expect(document.activeElement).toBe(byId(IDS.chip));
    // And back, on Reset.
    control(tab());
    expect(document.activeElement).toBe(byId(IDS.control));
    // Unfocused, nothing takes focus.
    (document.activeElement as HTMLElement).blur();
    control(tab({ renderProfile: profile() }));
    expect(document.activeElement).toBe(document.body);
  });

  test('chip-dom-states', () => {
    control(tab({ renderProfile: profile({ status: 'applying', pinned: true }), tabOverrides: { ...DEFAULT_TAB_OVERRIDES, cookiesDisabled: true } }));
    const group = byId(IDS.control)!;
    expect([group.tagName, group.getAttribute('role'), group.getAttribute('aria-label')]).toEqual(['DIV', 'group', 'Render profile']);
    const chip = byId(IDS.chip)!;
    expect(chip.getAttribute('aria-busy')).toBe('true');
    expect(chip.getAttribute('aria-label')).toBe('Render profile: JavaScript off (pinned to this site) · Cookies off');
    expect(chip.getAttribute('title')).toBe(chip.getAttribute('aria-label'));
    expect(chip.getAttribute('aria-describedby')).toBe(RENDER_NOTES_ID);
    expect(chip.textContent).toContain('JavaScript off · Cookies off');
    expect(byId(IDS.pin)?.textContent).toBe(PINNED_TO_SITE_LABEL);
    // Siblings, never nested: every button is a child of the group.
    const buttons = [...group.querySelectorAll('button')];
    expect(buttons.every((button) => button.parentElement === group)).toBe(true);
    expect(buttons.map((button) => button.getAttribute('data-testid'))).toEqual([IDS.chip, IDS.reset, IDS.notesToggle]);
  });

  test('crawler-tag-and-failures-are-announced-apart', () => {
    control(tab({ renderProfile: profile({ profile: googlebot, status: 'failed' }) }));
    expect(byId(IDS.crawler)?.textContent).toBe(NOT_THE_REAL_CRAWLER_LABEL);
    expect(byId(IDS.crawler)?.getAttribute('aria-hidden')).toBe('true');
    const status = byId(IDS.status)!;
    expect(status.getAttribute('role')).toBe('status');
    expect(status.tagName).toBe('SPAN');
    expect(status.textContent).toBe(`${RENDER_STATUS_TEXT.crawler}. ${RENDER_STATUS_TEXT.profileFailed}`);
    expect(byId(IDS.chip)!.getAttribute('data-failed')).toBe('true');
    expect(byId(IDS.chip)!.textContent).toContain('· not applied');
  });

  test('status-span-is-there-before-its-text', () => {
    // The icon button: the live region exists, empty, and is no part of the control.
    control(tab());
    const status = byId(IDS.status)!;
    expect([status.getAttribute('role'), status.textContent]).toEqual(['status', '']);
    expect(byId(IDS.control)!.contains(status)).toBe(false);
    // The chip takes the icon's place: the same node gets the text.
    control(tab({ renderProfile: profile({ profile: googlebot }) }));
    expect(byId(IDS.status)).toBe(status);
    expect(status.textContent).toBe(RENDER_STATUS_TEXT.crawler);
    expect(byId(IDS.control)!.contains(status)).toBe(false);
    // And back: empty again, still the same node.
    control(tab());
    expect(byId(IDS.status)).toBe(status);
    expect(status.textContent).toBe('');
  });

  test('overrides-failure-shown-without-a-profile', () => {
    const failed = tab({ tabOverrides: { ...DEFAULT_TAB_OVERRIDES, cookiesDisabled: true }, overridesStatus: 'failed' });
    control(failed);
    expect(byId(IDS.chip)!.getAttribute('aria-label')).toBe('Cookies off · not applied');
    expect(byId(IDS.status)!.textContent).toBe(RENDER_STATUS_TEXT.overridesFailed);
    act(() => root.render(createElement(RenderNotes, { tab: failed, open: true })));
    expect(byId('render-note-overrides-failed')?.textContent).toBe(TAB_OVERRIDES_FAILED_NOTE);
    act(() => root.render(createElement(StatusOverridesChip, { tab: failed })));
    expect(byId('status-tab-overrides')?.textContent).toBe('Cookies off · not applied');
    expect(byId('status-tab-overrides')?.getAttribute('title')).toContain(TAB_OVERRIDES_FAILED_NOTE);
    // Applied (or still applying): no note, no suffix.
    act(() => root.render(createElement(RenderNotes, { tab: { ...failed, overridesStatus: 'applying' }, open: true })));
    expect(byId('render-note-overrides-failed')).toBeNull();
  });

  test('reload-and-reset-call-one-procedure-each', async () => {
    control(tab({ renderProfile: profile({ needsReload: true }), tabOverrides: { ...DEFAULT_TAB_OVERRIDES, cssDisabled: true } }));
    await act(async () => byId(IDS.reload)!.click());
    expect(actions.reload).toHaveBeenCalledTimes(1);
    const reset = byId(IDS.reset)!;
    expect(reset.getAttribute('aria-label')).toBe(RENDER_RESET_LABELS.profile);
    await act(async () => reset.click());
    expect(actions.clearRenderProfile).toHaveBeenCalledWith(4);
    expect(actions.setTabOverrides).not.toHaveBeenCalled();
    control(tab({ tabOverrides: { ...DEFAULT_TAB_OVERRIDES, cssDisabled: true } }));
    expect(byId(IDS.reload)).toBeNull();
    expect(byId(IDS.reset)!.getAttribute('aria-label')).toBe(RENDER_RESET_LABELS.overrides);
    await act(async () => byId(IDS.reset)!.click());
    expect(actions.setTabOverrides).toHaveBeenCalledWith(4, DEFAULT_TAB_OVERRIDES);
  });

  test('notes-toggle-and-row', () => {
    const toggle = vi.fn();
    const crawler = tab({ renderProfile: profile({ profile: googlebot }) });
    control(crawler, false, toggle);
    const button = byId(IDS.notesToggle)!;
    expect([button.getAttribute('aria-expanded'), button.getAttribute('aria-controls')]).toEqual(['false', RENDER_NOTES_ID]);
    act(() => button.click());
    expect(toggle).toHaveBeenCalledTimes(1);
    control(crawler, true, toggle);
    expect(byId(IDS.notesToggle)!.getAttribute('aria-expanded')).toBe('true');
    // No notes: no toggle.
    control(tab({ renderProfile: profile() }));
    expect(byId(IDS.notesToggle)).toBeNull();
    // The row: hidden while closed, scrollable by keyboard, gone in HTML fullscreen.
    act(() => root.render(createElement(RenderNotes, { tab: crawler, open: false })));
    const row = byId(IDS.notes)!;
    expect([row.id, row.hidden, row.tabIndex, row.getAttribute('aria-label')]).toEqual([RENDER_NOTES_ID, true, 0, 'Render notes']);
    act(() => root.render(createElement(RenderNotes, { tab: { ...crawler, fullscreen: 'full' }, open: true })));
    expect(byId(IDS.notes)).toBeNull();
  });
});

describe('custom field', () => {
  const stateOf = (tabs: readonly TabState[], activeTabId: number, renderCustomRequest?: BrowserState['renderCustomRequest']) =>
    ({ tabs, activeTabId, focusAddressBarSeq: 0, ...(renderCustomRequest ? { renderCustomRequest } : {}) }) as unknown as BrowserState;
  const header = (state: BrowserState) =>
    act(() => root.render(createElement(PageHeader, { state, tab: state.tabs.find((t) => t.id === state.activeTabId), notesOpen: false, onToggleNotes: () => undefined })));
  const type = (el: HTMLInputElement, value: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });

  test('custom-field-set-cancel-escape', async () => {
    const a = tab({ id: 4 });
    header(stateOf([a], 4));
    // A new request for the active tab opens the field, its first input focused.
    header(stateOf([a], 4, { kind: 'user-agent', tabId: 4, seq: 1 }));
    const field = byId(IDS.customField)!;
    expect(field.getAttribute('aria-label')).toBe(RENDER_CUSTOM_FIELD_LABELS['user-agent']);
    expect(byId('page-header')!.getAttribute('data-mode')).toBe('custom');
    const input = byId(IDS.customUserAgent) as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    // Esc closes without applying and focuses the control.
    await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(byId(IDS.customField)).toBeNull();
    expect(document.activeElement).toBe(byId(IDS.control));
    expect(actions.setRenderProfile).not.toHaveBeenCalled();
    // The same request again does not reopen it; a newer one does.
    header(stateOf([a], 4, { kind: 'user-agent', tabId: 4, seq: 1 }));
    expect(byId(IDS.customField)).toBeNull();
    header(stateOf([a], 4, { kind: 'user-agent', tabId: 4, seq: 2 }));
    // An invalid value: an error, nothing applied.
    type(byId(IDS.customUserAgent) as HTMLInputElement, 'boté');
    await act(async () => byId(IDS.customSet)!.click());
    expect(byId('render-custom-error')?.getAttribute('role')).toBe('alert');
    expect(actions.setRenderProfile).not.toHaveBeenCalled();
    // Set: the request's tab's profile with the custom user agent (the site's pin left as it is).
    type(byId(IDS.customUserAgent) as HTMLInputElement, '  Bot/1  ');
    await act(async () => byId(IDS.customSet)!.click());
    expect(actions.setRenderProfile).toHaveBeenCalledWith(4, { ...DEFAULT_RENDER_PROFILE, userAgent: 'custom', customUserAgent: 'Bot/1' });
    expect(byId(IDS.customField)).toBeNull();
    expect(document.activeElement).toBe(byId(IDS.control));
    // Cancel closes too.
    header(stateOf([a], 4, { kind: 'user-agent', tabId: 4, seq: 3 }));
    await act(async () => byId(IDS.customCancel)!.click());
    expect(byId(IDS.customField)).toBeNull();
  });

  test('custom-location-sets-the-tab-overrides', async () => {
    const a = tab({ id: 4, tabOverrides: { ...DEFAULT_TAB_OVERRIDES, cssDisabled: true } });
    header(stateOf([a], 4));
    header(stateOf([a], 4, { kind: 'location', tabId: 4, seq: 1 }));
    expect(document.activeElement).toBe(byId(IDS.customLatitude));
    type(byId(IDS.customLatitude) as HTMLInputElement, '48.8566');
    type(byId(IDS.customLongitude) as HTMLInputElement, '2.3522');
    type(byId(IDS.customAccuracy) as HTMLInputElement, '50');
    await act(async () => byId(IDS.customSet)!.click());
    expect(actions.setTabOverrides).toHaveBeenCalledWith(4, { cssDisabled: true, cookiesDisabled: false, geolocation: { latitude: 48.8566, longitude: 2.3522, accuracy: 50 } });
  });

  test('requests-at-mount-or-for-another-tab-do-not-open', () => {
    const a = tab({ id: 4 });
    const b = tab({ id: 5 });
    // Present in the first state: consumed.
    header(stateOf([a, b], 4, { kind: 'user-agent', tabId: 4, seq: 7 }));
    expect(byId(IDS.customField)).toBeNull();
    // For a background tab: consumed without opening, also once that tab is active.
    header(stateOf([a, b], 4, { kind: 'user-agent', tabId: 5, seq: 8 }));
    expect(byId(IDS.customField)).toBeNull();
    header(stateOf([a, b], 5, { kind: 'user-agent', tabId: 5, seq: 8 }));
    expect(byId(IDS.customField)).toBeNull();
  });

  test('the-field-closes-on-tab-change-or-fullscreen', () => {
    const a = tab({ id: 4 });
    const b = tab({ id: 5 });
    header(stateOf([a, b], 4));
    header(stateOf([a, b], 4, { kind: 'location', tabId: 4, seq: 1 }));
    expect(byId(IDS.customField)).not.toBeNull();
    header(stateOf([a, b], 5, { kind: 'location', tabId: 4, seq: 1 }));
    expect(byId(IDS.customField)).toBeNull();
    // Back on tab 4: it stays closed.
    header(stateOf([a, b], 4, { kind: 'location', tabId: 4, seq: 1 }));
    expect(byId(IDS.customField)).toBeNull();
    header(stateOf([a, b], 4, { kind: 'location', tabId: 4, seq: 2 }));
    expect(byId(IDS.customField)).not.toBeNull();
    header(stateOf([{ ...a, fullscreen: 'notice' }, b], 4, { kind: 'location', tabId: 4, seq: 2 }));
    expect(byId(IDS.customField)).toBeNull();
    expect(actions.setTabOverrides).not.toHaveBeenCalled();
  });
});
