// @vitest-environment jsdom
// Spec: specs/render-profile.spec.ts (RenderControlProps, RenderNotesToggle, RENDER_CONTROL_TEST_IDS, RENDER_STATUS_TEXT,
// RENDER_CONTROL_TEXT, RENDER_NOTES_ID, RENDER_CUSTOM_FIELD_LABELS), specs/browser.spec.ts (BrowserState.renderCustomRequest)
// Acceptance: specs/render-profile.feature.md (The render control; The status bar's render chip; The notes row; The custom field)
import { act, createElement, Fragment } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { BrowserState, TabState } from '@app/specs/browser.spec';
import {
  COOKIES_OFF_HINT,
  CRAWLER_HONESTY_NOTE,
  DEFAULT_RENDER_PROFILE,
  DEFAULT_TAB_OVERRIDES,
  NOT_THE_REAL_CRAWLER_LABEL,
  PINNED_TO_SITE_LABEL,
  RENDER_CONTROL_TEST_IDS as IDS,
  RENDER_CONTROL_TEXT,
  RENDER_CONTROL_TITLE,
  RENDER_CUSTOM_FIELD_LABELS,
  RENDER_CUSTOM_GRID,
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
const { StatusRenderChip } = await import('../components/RenderProfile');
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
    expect(byId(IDS.control)!.getAttribute('aria-label')).toBe('Render profile: Cookies off · unconfirmed');
    expect(byId(IDS.control)!.getAttribute('data-state')).toBe('failed');
    expect(byId(IDS.status)!.textContent).toBe(RENDER_STATUS_TEXT.overridesFailed);
    act(() => root.render(createElement(RenderNotes, { tab: failed, notes: { ...closedNotes, open: true } })));
    expect(byId('render-note-overrides-failed')?.textContent).toBe(TAB_OVERRIDES_FAILED_NOTE);
    act(() => root.render(createElement(StatusRenderChip, { tab: failed, notes: null })));
    expect(byId('status-render-profile')?.textContent).toBe('Cookies off· unconfirmed');
    expect(byId('status-render-profile')?.dataset.status).toBe('failed');
    expect(byId('status-render-profile')?.getAttribute('title')).toContain(TAB_OVERRIDES_FAILED_NOTE);
    // Applied (or still applying): no note, no suffix.
    act(() => root.render(createElement(RenderNotes, { tab: { ...failed, overridesStatus: 'applying' }, notes: { ...closedNotes, open: true } })));
    expect(byId('render-note-overrides-failed')).toBeNull();
  });
});

const openNotes = { open: true, toggle: () => undefined };
const cookiesOff = { ...DEFAULT_TAB_OVERRIDES, cookiesDisabled: true };
const chip = (t: TabState) => act(() => root.render(createElement(StatusRenderChip, { tab: t, notes: null })));

describe('status bar render chip', () => {
  test('status-chip-todo-and-pin', () => {
    chip(tab({ renderProfile: profile({ profile: googlebot, needsReload: true, pinned: true }), tabOverrides: cookiesOff }));
    const el = byId('status-render-profile')!;
    expect(el.querySelector('.status-render-profile-text')?.textContent).toBe('3 render changes');
    expect(byId(IDS.reload)?.textContent).toBe('· Reload to apply');
    expect(byId(IDS.pin)?.textContent).toBe(`, ${PINNED_TO_SITE_LABEL}`);
    expect(el.dataset.needsReload).toBe('true');
    // Reloaded, and unpinned: neither.
    chip(tab({ renderProfile: profile({ profile: googlebot, source: 'site' }) }));
    expect(byId(IDS.reload)).toBeNull();
    expect(byId(IDS.pin)).toBeNull();
    expect(byId('status-render-profile')!.getAttribute('title')).not.toContain('pinned');
    // Nothing changed: no chip.
    chip(tab());
    expect(byId('status-render-profile')).toBeNull();
  });

  test('status-chip-toggles-the-notes-row', () => {
    const toggle = vi.fn();
    const bar = (t: TabState, open: boolean) => act(() => root.render(createElement(StatusBar, { tab: t, notes: { open, toggle }, notice: null, ping: '', connection: 'connected' as const, devtoolsOpen: false, onOpenOverview: () => undefined })));
    const phone = tab({ renderProfile: profile({ profile: { ...DEFAULT_RENDER_PROFILE, device: 'phone' } }) });
    const state = () => {
      const el = byId('status-render-profile')!;
      return [el.tagName, el.getAttribute('aria-expanded'), el.getAttribute('aria-controls')];
    };
    // In HTML fullscreen the notes row is not rendered, so the chip is plain text with nothing to control.
    for (const fullscreen of ['notice', 'full'] as const) {
      bar({ ...phone, fullscreen }, true);
      expect(state(), fullscreen).toEqual(['SPAN', null, null]);
    }
    // Any change has a cell in the row, so any chip opens it.
    bar(phone, false);
    expect(state()).toEqual(['BUTTON', 'false', RENDER_NOTES_ID]);
    act(() => byId('status-render-profile')!.click());
    expect(toggle).toHaveBeenCalledTimes(1);
    bar(phone, true);
    expect(state()[1]).toBe('true');
  });

  test('notes-row-cells-and-limits', () => {
    const row = (t: TabState) => act(() => root.render(createElement(RenderNotes, { tab: t, notes: openNotes })));
    const crawler = tab({ renderProfile: profile({ profile: googlebot, pinned: true }), tabOverrides: cookiesOff });
    row(crawler);
    // A cell per change; the tag sits in the crawler's own cell.
    expect([...host.querySelectorAll('.render-change')].map((cell) => cell.getAttribute('data-testid'))).toEqual(['render-change-device', 'render-change-user-agent', 'render-change-cookies']);
    expect(byId('render-change-user-agent')!.contains(byId(IDS.crawler))).toBe(true);
    expect(byId(IDS.crawler)?.textContent).toBe(NOT_THE_REAL_CRAWLER_LABEL);
    expect(byId('render-note-pinned')?.textContent).toBe(PINNED_TO_SITE_LABEL);
    // The full notes, behind their disclosure.
    const limits = byId(IDS.notesLimits)!;
    const full = document.getElementById(limits.getAttribute('aria-controls')!)!;
    expect([limits.getAttribute('aria-expanded'), full.hidden]).toEqual(['false', true]);
    act(() => limits.click());
    expect([limits.getAttribute('aria-expanded'), full.hidden]).toEqual(['true', false]);
    expect([byId('render-note-crawler')?.textContent, byId('render-note-cookies-off')?.textContent]).toEqual([CRAWLER_HONESTY_NOTE, COOKIES_OFF_HINT]);
    // Another tab starts with them closed; no change with a note, no disclosure.
    row({ ...crawler, id: 9 });
    expect(byId(IDS.notesLimits)!.getAttribute('aria-expanded')).toBe('false');
    row(tab({ renderProfile: profile() }));
    expect(byId(IDS.notesLimits)).toBeNull();
    // A failure is said over the cells, not behind anything, and the cells it may concern are unconfirmed.
    row(tab({ renderProfile: profile({ profile: googlebot }), tabOverrides: cookiesOff, overridesStatus: 'failed' }));
    expect(byId('render-note-overrides-failed')!.closest('[hidden]')).toBeNull();
    expect(byId('render-change-cookies')?.textContent).toContain('unconfirmed');
    expect(byId('render-change-device')?.textContent).not.toContain('unconfirmed');
    // Nothing changed: no row.
    row(tab());
    expect(byId(IDS.notes)).toBeNull();
  });

  test('notes-row-reloads-to-apply', () => {
    const row = (over: Partial<TabRenderProfile>) => act(() => root.render(createElement(RenderNotes, { tab: tab({ renderProfile: profile(over) }), notes: openNotes })));
    for (const over of [{}, { needsReload: true, status: 'failed' as const }]) {
      row(over);
      expect(byId(IDS.notesReload)).toBeNull();
    }
    row({ needsReload: true });
    byId(IDS.notesReload)!.focus();
    act(() => byId(IDS.notesReload)!.click());
    expect(actions.reload).toHaveBeenCalledTimes(1);
  });

  test('notes-row-keeps-focus', async () => {
    const crawler = tab({ renderProfile: profile({ profile: googlebot, needsReload: true }) });
    const show = (t: TabState | undefined, notes = openNotes, chip = true) =>
      act(async () =>
        root.render(
          createElement(
            Fragment,
            null,
            createElement(RenderControl, { tab: t }),
            createElement(RenderNotes, { tab: t, notes }),
            chip && t ? createElement(StatusRenderChip, { tab: t, notes: t.fullscreen === null ? notes : null }) : null,
          ),
        ),
      );
    // Reloaded, by this button or by any other way: the button goes, the row stays.
    await show(crawler);
    byId(IDS.notesReload)!.focus();
    await show({ ...crawler, renderProfile: profile({ profile: googlebot }) });
    expect(byId(IDS.notesReload)).toBeNull();
    expect(document.activeElement).toBe(byId(IDS.notesClose));
    // The last change with a note goes: so does the disclosure.
    byId(IDS.notesLimits)!.focus();
    await show(tab({ renderProfile: profile() }));
    expect(byId(IDS.notesLimits)).toBeNull();
    expect(document.activeElement).toBe(byId(IDS.notesClose));
    // Another tab: its own open row, else the chip that opens it, else the control.
    await show({ ...crawler, id: 9 });
    expect(document.activeElement).toBe(byId(IDS.notesClose));
    await show(tab({ id: 10, renderProfile: profile() }), closedNotes);
    expect(document.activeElement).toBe(byId('status-render-profile'));
    for (const next of [tab(), tab({ ...crawler, fullscreen: 'full' }), undefined]) {
      await show(crawler);
      byId(IDS.notes)!.focus();
      await show(next);
      expect(byId(IDS.notes)).toBeNull();
      expect(document.activeElement).toBe(byId(IDS.control));
    }
    // Focus elsewhere is left alone.
    await show(crawler);
    byId(IDS.control)!.focus();
    await show(tab({ id: 11 }));
    expect(document.activeElement).toBe(byId(IDS.control));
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
    // The row: shown while open, scrollable by keyboard, its close button last.
    const row = byId(IDS.notes)!;
    expect([row.id, row.hidden, row.getAttribute('aria-label')]).toEqual([RENDER_NOTES_ID, false, 'Render notes']);
    expect(row.tabIndex).toBe(0);
    const close = byId(IDS.notesClose)!;
    expect([close.tagName, close.getAttribute('aria-label'), [...row.querySelectorAll('button')].at(-1)]).toEqual(['BUTTON', RENDER_NOTES_CLOSE_LABEL, close]);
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

  test('custom-field-keeps-focus', async () => {
    // It ends without Set, Cancel or Esc: focus that was in it goes to the control that opened it.
    const [a, b] = [tab({ id: 4 }), tab({ id: 5 })];
    let seq = 0;
    for (const next of [stateOf([a, b], 5), stateOf([b], 5), stateOf([tab({ id: 4, fullscreen: 'full' }), b], 4)]) {
      header(stateOf([a, b], 4));
      seq += 1;
      header(stateOf([a, b], 4, { kind: 'location', tabId: 4, seq }));
      const city = byId(IDS.customField)!.querySelector<HTMLElement>('button')!;
      city.focus();
      header(next);
      expect(byId(IDS.customField)).toBeNull();
      expect(document.activeElement).toBe(byId(IDS.control));
    }
    // Focus that left the field first is left alone.
    header(stateOf([a, b], 4));
    header(stateOf([a, b], 4, { kind: 'location', tabId: 4, seq: seq + 1 }));
    const other = host.appendChild(document.createElement('button'));
    other.focus();
    await act(async () => header(stateOf([a, b], 5)));
    expect(byId(IDS.customField)).toBeNull();
    expect(document.activeElement).toBe(other);
    other.remove();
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

  test('custom-field-identifies-the-invalid-input', () => {
    const a = tab({ id: 4 });
    header(stateOf([a], 4));
    header(stateOf([a], 4, { kind: 'location', tabId: 4, seq: 1 }));
    const city = byId('render-custom-city-sydney')!;
    for (const [id, value] of [
      [IDS.customLatitude, '91'],
      [IDS.customLongitude, '-185'],
      [IDS.customLatitude, '36.123456'],
      [IDS.customLongitude, '-36.123456'],
      [IDS.customAccuracy, '1.5'],
    ] as const) {
      act(() => city.click());
      const input = byId(id) as HTMLInputElement;
      type(input, value);
      act(() => byId(IDS.customSet)!.click());
      expect(document.activeElement).toBe(input);
      expect(input.value).toBe(value);
      expect(input.getAttribute('aria-invalid')).toBe('true');
      const message = byId('render-custom-error')!;
      expect(message.getAttribute('role')).toBe('alert');
      expect(document.getElementById(input.getAttribute('aria-describedby')!)).toBe(message);
      act(() => city.click());
      expect(byId('render-custom-error')).toBeNull();
      expect(input.hasAttribute('aria-invalid')).toBe(false);
    }
    expect(actions.setTabOverrides).not.toHaveBeenCalled();
    header(stateOf([a], 4, { kind: 'user-agent', tabId: 4, seq: 2 }));
    const agent = byId(IDS.customUserAgent) as HTMLInputElement;
    type(agent, 'boté');
    act(() => byId(IDS.customSet)!.click());
    expect(document.activeElement).toBe(agent);
    expect(agent.getAttribute('aria-invalid')).toBe('true');
    type(agent, 'bot');
    expect(byId('render-custom-error')).toBeNull();
    expect(agent.hasAttribute('aria-invalid')).toBe(false);
    expect(actions.setRenderProfile).not.toHaveBeenCalled();
  });

  test('location-cities-fill-the-fields', async () => {
    const a = tab({ id: 4 });
    header(stateOf([a], 4));
    header(stateOf([a], 4, { kind: 'location', tabId: 4, seq: 1 }));
    const pressed = () => [...host.querySelectorAll('[aria-pressed="true"]')].map((city) => city.textContent);
    const values = () => [IDS.customLatitude, IDS.customLongitude, IDS.customAccuracy].map((id) => (byId(id) as HTMLInputElement).value);
    expect(pressed()).toEqual([]);
    act(() => byId('render-custom-city-sydney')!.click());
    expect(values()).toEqual(['-33.8688', '151.2093', '100']);
    expect(pressed()).toEqual(['Sydney']);
    // A starting point: nothing is applied, and an edited value is no longer the city's.
    expect(actions.setTabOverrides).not.toHaveBeenCalled();
    type(byId(IDS.customLatitude) as HTMLInputElement, '33.8688');
    expect(pressed()).toEqual([]);
    expect(byId(IDS.customSet)!.textContent).toBe('Set location');
  });

  test('location-grid-plots-the-point', () => {
    const a = tab({ id: 4 });
    header(stateOf([a], 4));
    header(stateOf([a], 4, { kind: 'location', tabId: 4, seq: 1 }));
    const grid = byId('render-custom-grid')!;
    expect(grid.getAttribute('aria-label')).toBe(`${RENDER_CUSTOM_GRID.label}: ${RENDER_CUSTOM_GRID.empty}`);
    expect(grid.querySelector('circle')).toBeNull();
    type(byId(IDS.customLatitude) as HTMLInputElement, '45');
    type(byId(IDS.customLongitude) as HTMLInputElement, '-90');
    const point = grid.querySelector('circle')!;
    expect([Number(point.getAttribute('cx')), Number(point.getAttribute('cy'))]).toEqual([RENDER_CUSTOM_GRID.width / 4, RENDER_CUSTOM_GRID.height / 4]);
    expect(grid.getAttribute('aria-label')).toBe(`${RENDER_CUSTOM_GRID.label}: 45° north, 90° west`);
    // Out of range: nothing is plotted.
    type(byId(IDS.customLatitude) as HTMLInputElement, '145');
    expect(grid.querySelector('circle')).toBeNull();
  });

  test('requests-at-mount-or-for-another-tab-do-not-open', async () => {
    const a = tab({ id: 4 });
    const b = tab({ id: 5 });
    // Present in the first state: consumed.
    header(stateOf([a, b], 4, { kind: 'user-agent', tabId: 4, seq: 7 }));
    expect(byId(IDS.customField)).toBeNull();
    // For a background tab: consumed without opening, also once that tab is active.
    header(stateOf([a, b], 4, { kind: 'user-agent', tabId: 5, seq: 8 }));
    expect(byId(IDS.customField)).toBeNull();
    await act(async () => header(stateOf([a, b], 5, { kind: 'user-agent', tabId: 5, seq: 8 })));
    expect(byId(IDS.customField)).toBeNull();
  });

  test('the-field-closes-on-tab-change-or-fullscreen', async () => {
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
    await act(async () => header(stateOf([{ ...a, fullscreen: 'notice' }, b], 4, { kind: 'location', tabId: 4, seq: 2 })));
    expect(byId(IDS.customField)).toBeNull();
    expect(actions.setTabOverrides).not.toHaveBeenCalled();
  });
});
