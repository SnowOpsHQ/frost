// @vitest-environment jsdom
// Spec: specs/render-profile.spec.ts (RenderControlProps, RenderNotesToggle, RENDER_CONTROL_TEST_IDS, RENDER_STATUS_TEXT,
// RENDER_CONTROL_TEXT, RENDER_NOTES_ID, RENDER_CUSTOM_FIELD_LABELS), specs/browser.spec.ts (BrowserState.renderCustomRequest)
// Acceptance: specs/render-profile.feature.md (The render control; The status bar's render chips; The notes row; The custom field)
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
  RENDER_CONTROL_TEXT,
  RENDER_CONTROL_TITLE,
  RENDER_CUSTOM_FIELD_LABELS,
  RENDER_NOTES_CLOSE_LABEL,
  RENDER_NOTES_ID,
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
const { StatusOverridesChip, StatusProfileChip } = await import('../components/RenderProfile');
const { StatusBar } = await import('../components/StatusBar');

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
const control = (t: TabState | undefined) => act(() => root.render(createElement(Fragment, null, createElement(RenderStatus, { tab: t }), createElement(RenderControl, { tab: t }))));
const closedNotes = { open: false, toggle: () => undefined };

/** A popup that stays open until `close` is called with its result. */
function deferredPopup() {
  let close!: (result: { custom: boolean }) => void;
  actions.popupRenderMenu.mockImplementation(() => new Promise((resolve) => (close = resolve)));
  return (result: { custom: boolean }) => act(async () => close(result));
}

describe('render control', () => {
  test('render-control-opens-the-menu', async () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 300, bottom: 40, top: 12, right: 380, width: 80, height: 28, x: 300, y: 12, toJSON: () => ({}) });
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

  test('focus-stays-on-the-control-as-its-state-changes', () => {
    control(tab());
    const button = byId(IDS.control) as HTMLButtonElement;
    button.focus();
    // A profile arrives, then a failure, then Reset: one button throughout, focus kept.
    control(tab({ renderProfile: profile() }));
    control(tab({ renderProfile: profile({ status: 'failed' }) }));
    control(tab());
    expect(byId(IDS.control)).toBe(button);
    expect(document.activeElement).toBe(button);
  });

  test('control-dom-states', () => {
    // At rest: the icon, "Render" and the chevron; no warning, no fill state; the divider after it.
    control(tab());
    const button = byId(IDS.control)!;
    expect([button.getAttribute('data-state'), button.getAttribute('title'), button.getAttribute('aria-busy')]).toEqual(['rest', RENDER_CONTROL_TITLE, 'false']);
    expect(byId(IDS.label)?.textContent).toBe(RENDER_CONTROL_TEXT);
    expect(button.textContent).toBe(RENDER_CONTROL_TEXT);
    expect(byId(IDS.warning)).toBeNull();
    expect(button.nextElementSibling?.className).toBe('render-control-divider');
    expect(button.nextElementSibling?.getAttribute('aria-hidden')).toBe('true');
    // On, applying, pinned, with overrides: no summary on screen, the state in its name.
    control(tab({ renderProfile: profile({ status: 'applying', pinned: true }), tabOverrides: { ...DEFAULT_TAB_OVERRIDES, cookiesDisabled: true } }));
    expect(button.getAttribute('data-state')).toBe('on');
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.getAttribute('aria-label')).toBe('Render profile: JavaScript off (pinned to this site) · Cookies off');
    expect(button.getAttribute('title')).toBe(button.getAttribute('aria-label'));
    expect(button.textContent).toBe(RENDER_CONTROL_TEXT);
    // Failed: the warning mark.
    control(tab({ renderProfile: profile({ status: 'failed' }) }));
    expect(button.getAttribute('data-state')).toBe('failed');
    expect(byId(IDS.warning)).not.toBeNull();
    expect(button.contains(byId(IDS.warning))).toBe(true);
  });

  test('crawler-and-failures-are-announced-apart', () => {
    control(tab({ renderProfile: profile({ profile: googlebot, status: 'failed' }) }));
    const status = byId(IDS.status)!;
    expect(status.getAttribute('role')).toBe('status');
    expect(status.tagName).toBe('SPAN');
    expect(status.textContent).toBe(`${RENDER_STATUS_TEXT.crawler}. ${RENDER_STATUS_TEXT.profileFailed}`);
    expect(byId(IDS.control)!.contains(status)).toBe(false);
  });

  test('status-span-is-there-before-its-text', () => {
    // At rest: the live region exists, empty, and is no part of the control.
    control(tab());
    const status = byId(IDS.status)!;
    expect([status.getAttribute('role'), status.textContent]).toEqual(['status', '']);
    // A crawler: the same node gets the text.
    control(tab({ renderProfile: profile({ profile: googlebot }) }));
    expect(byId(IDS.status)).toBe(status);
    expect(status.textContent).toBe(RENDER_STATUS_TEXT.crawler);
    // And back: empty again, still the same node.
    control(tab());
    expect(byId(IDS.status)).toBe(status);
    expect(status.textContent).toBe('');
  });

  test('overrides-failure-shown-without-a-profile', () => {
    const failed = tab({ tabOverrides: { ...DEFAULT_TAB_OVERRIDES, cookiesDisabled: true }, overridesStatus: 'failed' });
    control(failed);
    expect(byId(IDS.control)!.getAttribute('aria-label')).toBe('Render profile: Cookies off · not applied');
    expect(byId(IDS.control)!.getAttribute('data-state')).toBe('failed');
    expect(byId(IDS.status)!.textContent).toBe(RENDER_STATUS_TEXT.overridesFailed);
    act(() => root.render(createElement(RenderNotes, { tab: failed, notes: { ...closedNotes, open: true } })));
    expect(byId('render-note-overrides-failed')?.textContent).toBe(TAB_OVERRIDES_FAILED_NOTE);
    act(() => root.render(createElement(StatusOverridesChip, { tab: failed, notes: null })));
    expect(byId('status-tab-overrides')?.textContent).toBe('Cookies off · not applied');
    expect(byId('status-tab-overrides')?.getAttribute('title')).toContain(TAB_OVERRIDES_FAILED_NOTE);
    // Applied (or still applying): no note, no suffix.
    act(() => root.render(createElement(RenderNotes, { tab: { ...failed, overridesStatus: 'applying' }, notes: { ...closedNotes, open: true } })));
    expect(byId('render-note-overrides-failed')).toBeNull();
  });
});

describe('status bar render chips', () => {
  test('status-chip-crawler-tag-and-pin', () => {
    act(() => root.render(createElement(StatusProfileChip, { state: profile({ profile: googlebot, needsReload: true, pinned: true }), notes: null })));
    const chip = byId('status-render-profile')!;
    expect(chip.querySelector('.status-render-profile-text')?.textContent).toBe('Phone 412×915 · Googlebot smartphone · Reload to apply');
    expect(byId(IDS.crawler)?.textContent).toBe(NOT_THE_REAL_CRAWLER_LABEL);
    expect(byId(IDS.crawler)?.getAttribute('aria-hidden')).toBe('true');
    expect(byId(IDS.pin)?.textContent).toBe(`, ${PINNED_TO_SITE_LABEL}`);
    // The reload mark stays when the text truncates; it is the text's, so hidden from the name.
    expect(byId(IDS.reload)?.getAttribute('aria-hidden')).toBe('true');
    // The whole text in its title, the pin's words following `pinned` (the profile here is the tab's own).
    expect(chip.getAttribute('title')).toBe('Render profile: Phone 412×915 · Googlebot smartphone (pinned to this site) · Reload to apply');
    // Reloaded: no mark.
    act(() => root.render(createElement(StatusProfileChip, { state: profile({ profile: googlebot, pinned: true }), notes: null })));
    expect(byId(IDS.reload)).toBeNull();
    // Not applied: the text says so, and no reload is asked for.
    act(() => root.render(createElement(StatusProfileChip, { state: profile({ profile: googlebot, needsReload: true, status: 'failed' }), notes: null })));
    expect(byId(IDS.reload)).toBeNull();
    // No crawler, not pinned (the site's pin edited on the tab: `source` still 'site'): neither, and no pin's words in the title.
    act(() => root.render(createElement(StatusProfileChip, { state: profile({ source: 'site', pinned: false }), notes: null })));
    expect(byId(IDS.crawler)).toBeNull();
    expect(byId(IDS.pin)).toBeNull();
    expect(byId('status-render-profile')!.getAttribute('title')).toBe('Render profile: JavaScript off');
  });

  test('status-chips-toggle-the-notes-row', () => {
    const toggle = vi.fn();
    const crawler = tab({ renderProfile: profile({ profile: googlebot }), tabOverrides: { ...DEFAULT_TAB_OVERRIDES, cssDisabled: true } });
    const chips = (open: boolean, notes: boolean) =>
      act(() =>
        root.render(
          createElement(StatusBar, { tab: crawler as TabState, notes: { open, toggle }, notice: null, ping: '', connection: 'connected' as const, devtoolsOpen: false, onOpenOverview: () => undefined, ...(notes ? {} : { tab: tab({ renderProfile: profile() }) as TabState }) }),
        ),
      );
    // In HTML fullscreen the notes row is not rendered, so the chips are plain text with nothing to control.
    for (const fullscreen of ['notice', 'full'] as const) {
      act(() => root.render(createElement(StatusBar, { tab: { ...crawler, fullscreen } as TabState, notes: { open: true, toggle }, notice: null, ping: '', connection: 'connected' as const, devtoolsOpen: false, onOpenOverview: () => undefined })));
      for (const id of ['status-render-profile', 'status-tab-overrides']) {
        const chip = byId(id)!;
        expect([chip.tagName, chip.getAttribute('aria-expanded'), chip.getAttribute('aria-controls')], `${id} ${fullscreen}`).toEqual(['SPAN', null, null]);
      }
    }
    chips(false, true);
    for (const id of ['status-render-profile', 'status-tab-overrides']) {
      const chip = byId(id)!;
      expect([chip.tagName, chip.getAttribute('aria-expanded'), chip.getAttribute('aria-controls')], id).toEqual(['BUTTON', 'false', RENDER_NOTES_ID]);
      act(() => chip.click());
    }
    expect(toggle).toHaveBeenCalledTimes(2);
    chips(true, true);
    expect(byId('status-render-profile')!.getAttribute('aria-expanded')).toBe('true');
    // A tab with no note: plain text, not a button.
    chips(false, false);
    const plain = byId('status-render-profile')!;
    expect([plain.tagName, plain.getAttribute('aria-expanded')]).toEqual(['SPAN', null]);
  });

  test('notes-close-button-closes-the-row', () => {
    const toggle = vi.fn();
    const crawler = tab({ renderProfile: profile({ profile: googlebot }) }) as TabState;
    act(() =>
      root.render(
        createElement(
          Fragment,
          null,
          createElement(RenderNotes, { tab: crawler, notes: { open: true, toggle } }),
          createElement(StatusBar, { tab: crawler, notes: { open: true, toggle }, notice: null, ping: '', connection: 'connected' as const, devtoolsOpen: false, onOpenOverview: () => undefined }),
        ),
      ),
    );
    // The row: shown while open, its list scrollable by keyboard, then its close button.
    const row = byId(IDS.notes)!;
    expect([row.id, row.hidden, row.getAttribute('aria-label')]).toEqual([RENDER_NOTES_ID, false, 'Render notes']);
    const list = row.querySelector('ul')!;
    expect(list.tabIndex).toBe(0);
    const close = byId(IDS.notesClose)!;
    expect([close.tagName, close.getAttribute('aria-label'), close.previousElementSibling]).toEqual(['BUTTON', RENDER_NOTES_CLOSE_LABEL, list]);
    act(() => close.click());
    expect(toggle).toHaveBeenCalledTimes(1);
    // Focus goes to the chip that toggles the row.
    expect(document.activeElement).toBe(byId('status-render-profile'));
    // Closed: hidden. Gone in HTML fullscreen.
    act(() => root.render(createElement(RenderNotes, { tab: crawler, notes: { open: false, toggle } })));
    expect(byId(IDS.notes)!.hidden).toBe(true);
    act(() => root.render(createElement(RenderNotes, { tab: { ...crawler, fullscreen: 'full' }, notes: { open: true, toggle } })));
    expect(byId(IDS.notes)).toBeNull();
  });
});

describe('custom field', () => {
  const stateOf = (tabs: readonly TabState[], activeTabId: number, renderCustomRequest?: BrowserState['renderCustomRequest']) =>
    ({ tabs, activeTabId, focusAddressBarSeq: 0, ...(renderCustomRequest ? { renderCustomRequest } : {}) }) as unknown as BrowserState;
  /** The page header, with the address bar's render control beside it (where Set, Cancel and Esc return focus). */
  const header = (state: BrowserState) => {
    const active = state.tabs.find((t) => t.id === state.activeTabId);
    act(() => root.render(createElement(Fragment, null, createElement(RenderControl, { tab: active }), createElement(PageHeader, { state, tab: active }))));
  };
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

  test('the-same-custom-item-again-refocuses-the-open-field', () => {
    const a = tab({ id: 4 });
    header(stateOf([a], 4));
    header(stateOf([a], 4, { kind: 'user-agent', tabId: 4, seq: 1 }));
    const input = byId(IDS.customUserAgent) as HTMLInputElement;
    type(input, 'Bot/1');
    // The control is still in the address bar while the field is open: focus goes to it, and its menu's
    // Custom… item is chosen again (a newer request for the same field).
    act(() => byId(IDS.control)!.focus());
    expect(document.activeElement).toBe(byId(IDS.control));
    header(stateOf([a], 4, { kind: 'user-agent', tabId: 4, seq: 2 }));
    // The same field, what was typed still in it, its first input focused again.
    expect(byId(IDS.customUserAgent)).toBe(input);
    expect(input.value).toBe('Bot/1');
    expect(document.activeElement).toBe(input);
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
