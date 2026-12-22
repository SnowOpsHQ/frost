// @vitest-environment jsdom
// Spec: specs/account-settings.spec.ts (SETTINGS_SECTIONS, SETTINGS_OPTIONAL_SECTIONS, settingsSectionsShown, settingsLanding,
// SETTINGS_SCROLL_SPY, settingsSectionInView, SETTINGS_BUTTON)
// Acceptance: specs/account-settings.feature.md (Decisions: "Unconfigured sections are left out", "The section list follows
// the scroll"; Sections shown and the section list)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AccountState } from '@app/specs/account-state.schema';
import type { GscStatus } from '@app/specs/gsc.spec';
import {
  SETTINGS_BUTTON,
  SETTINGS_GROUPS,
  SETTINGS_OPTIONAL_SECTIONS,
  SETTINGS_SCROLL_SPY,
  SETTINGS_SECTIONS,
  settingsLanding,
  settingsSectionInView,
  settingsSectionsShown,
  type SettingsSectionId,
} from '@app/specs/account-settings.spec';

const ALL = SETTINGS_SECTIONS.map((entry) => entry.id);

describe('the sections shown', () => {
  test('settings-sections-left-out-when-unconfigured', () => {
    expect(SETTINGS_OPTIONAL_SECTIONS).toEqual(['account', 'search-console']);
    // Not answered yet, or configured: every section, in order.
    expect(settingsSectionsShown({})).toEqual(ALL);
    expect(settingsSectionsShown({ account: false, 'search-console': false })).toEqual(ALL);
    // Each left out on its own, the rest in order.
    expect(settingsSectionsShown({ account: true })).toEqual(ALL.filter((id) => id !== 'account'));
    expect(settingsSectionsShown({ 'search-console': true })).toEqual(ALL.filter((id) => id !== 'search-console'));
    expect(settingsSectionsShown({ account: true, 'search-console': true })).toEqual(['appearance', 'history', 'telemetry', 'ai-checks', 'data-sources', 'locations']);
  });

  test('settings-request-lands-on-a-shown-section', () => {
    const shown = settingsSectionsShown({ account: true, 'search-console': true });
    for (const id of shown) expect(settingsLanding(id, shown)).toBe(id);
    expect(settingsLanding('account', shown)).toBe('appearance');
    expect(settingsLanding('search-console', shown)).toBe('appearance');
    // Only Account left out: the top is Appearance.
    expect(settingsLanding(SETTINGS_BUTTON.section, settingsSectionsShown({ account: true }))).toBe('appearance');
    expect(settingsLanding(SETTINGS_BUTTON.section, ALL)).toBe('account');
  });

  test('settings-section-in-view', () => {
    const tops = [
      { id: 'a', top: 0 },
      { id: 'b', top: 300 },
      { id: 'c', top: 900 },
      { id: 'd', top: 1100 },
    ];
    const view = (scrollTop: number) => ({ scrollTop, clientHeight: 600, scrollHeight: 1400 });
    expect(SETTINGS_SCROLL_SPY.line).toBeCloseTo(1 / 3);
    // At the top: the first. A heading at the line (a third of 600 below the top) is current.
    expect(settingsSectionInView(tops, view(0))).toBe('a');
    expect(settingsSectionInView(tops, view(99))).toBe('a');
    expect(settingsSectionInView(tops, view(100))).toBe('b');
    expect(settingsSectionInView(tops, view(699))).toBe('b');
    expect(settingsSectionInView(tops, view(700))).toBe('c');
    // At the end of the scroll the last, though its heading is below the line.
    expect(settingsSectionInView(tops, view(799))).toBe('d');
    expect(settingsSectionInView(tops, view(800))).toBe('d');
    // Headings below the top (the first heading after a gap): still the first until one crosses the line.
    expect(settingsSectionInView([{ id: 'a', top: 400 }, ...tops.slice(1)], view(0))).toBe('a');
    // Content that does not scroll is never "at its end": the line decides (not the last section).
    expect(settingsSectionInView(tops, { scrollTop: 0, clientHeight: 1400, scrollHeight: 1400 })).toBe('b');
    // No sections, no current one.
    expect(settingsSectionInView([], view(0))).toBeNull();
  });
});

// ---- The sheet, against main's account and Search Console states (injected) -----------------------

const store = vi.hoisted(() => ({ account: null as unknown, gsc: null as unknown }));
vi.mock('../settings-hooks', () => ({
  accountStore: { current: () => store.account, subscribe: () => () => undefined },
  gscStore: { current: () => store.gsc, subscribe: () => () => undefined },
  useAccountState: () => store.account,
  useGscStatus: () => store.gsc,
  useSettingsMenuSeq: () => undefined,
  useTelemetryState: () => [{ state: null, failed: false }, async () => undefined],
  settingsActions: {},
}));
// Every call to main waits for ever: these tests look at the sheet's sections and list.
vi.mock('../ipc', () => {
  const never = () => new Promise<never>(() => undefined);
  const procedure: unknown = new Proxy(() => undefined, { get: (_target, key) => (key === 'then' ? undefined : key === 'query' || key === 'mutate' ? never : procedure) });
  return { ipc: procedure, actions: new Proxy({}, { get: (_target, key) => (key === 'then' ? undefined : never) }) };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom lays nothing out (Settings scrolls its section's heading into view).
Element.prototype.scrollIntoView = () => undefined;

const { requestSettings } = await import('../settings-open');
const { SettingsSlot } = await import('../settings-view');

const ENTITLEMENTS = { plan: 'free', status: 'none', features: [], issuedAtMs: 0, expiresAtMs: 0, graceEndsAtMs: null } as unknown as AccountState['entitlements'];
const account = (status: AccountState['status']): AccountState => ({ status, user: null, entitlements: ENTITLEMENTS, keychain: 'persistent', requestId: null, fingerprint: null, error: null, version: 1 });
const gsc = (configured: boolean): GscStatus => ({ configured, entitled: true, connected: false, connecting: false, keychain: 'persistent', error: null, version: 1 }) as GscStatus;

describe('the sheet', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    store.account = null;
    store.gsc = null;
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    // A test's stand-in `ResizeObserver` (jsdom has none) goes with it.
    vi.unstubAllGlobals();
  });
  const render = () => act(() => root.render(createElement(SettingsSlot, { tab: { id: 1, documentSeq: 1 }, historySeq: undefined, onOpen: () => undefined })));
  const navIds = () => [...host.querySelectorAll<HTMLElement>('.settings-nav-item')].map((item) => item.dataset['testid']!.replace('settings-nav-', ''));
  const sectionIds = () => [...host.querySelectorAll<HTMLElement>('.settings-section')].map((section) => section.dataset['testid']!.replace('settings-', ''));
  const current = () => [...host.querySelectorAll<HTMLElement>('.settings-nav-item[aria-current]')].map((item) => [item.dataset['testid'], item.getAttribute('aria-current')]);
  const focusedId = () => (document.activeElement as HTMLElement | null)?.id;
  /** Lays the content out: eight headings 400px apart in a 600px view of 3200px (`view` changes it; a heading's
   * place follows the headings still shown). */
  const layOutContent = () => {
    const box = host.querySelector<HTMLElement>('[data-testid="settings-content"]')!;
    const view = { scrollTop: 0, clientHeight: 600, scrollHeight: 3200 };
    Object.defineProperties(box, {
      scrollTop: { get: () => view.scrollTop, configurable: true },
      clientHeight: { get: () => view.clientHeight, configurable: true },
      scrollHeight: { get: () => view.scrollHeight, configurable: true },
    });
    box.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    const headings = () => [...host.querySelectorAll<HTMLElement>('.settings-section-title')];
    for (const heading of headings()) heading.getBoundingClientRect = () => ({ top: headings().indexOf(heading) * 400 - view.scrollTop }) as DOMRect;
    const scrolled = () => act(async () => void box.dispatchEvent(new Event('scroll')));
    return { view, scrolled };
  };
  /** Report a resize of one element, only to observers watching it. */
  const observeResizes = (selector = '.settings-content') => {
    const observing = new Set<() => void>();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        readonly #report: () => void;
        constructor(callback: ResizeObserverCallback) {
          this.#report = () => callback([], this as unknown as ResizeObserver);
        }
        observe(target: Element) {
          if (target.matches(selector)) observing.add(this.#report);
        }
        unobserve(target: Element) {
          if (target.matches(selector)) observing.delete(this.#report);
        }
        disconnect() {
          observing.delete(this.#report);
        }
      },
    );
    return () => act(async () => observing.forEach((report) => report()));
  };

  test('settings-focus-outlives-its-control', async () => {
    store.account = account('signed-out');
    store.gsc = gsc(true);
    render();
    await act(async () => void requestSettings('search-console'));
    const button = (testId: string) => host.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`);
    const show = async (change: Partial<GscStatus>) => {
      store.gsc = { ...gsc(true), ...change };
      render();
      await act(async () => undefined);
    };
    // Connect gives way to Cancel, and Cancel to Disconnect: focus goes to the section's heading each time.
    for (const [testId, next] of [['gsc-connect', { connecting: true }], ['gsc-cancel', { connected: true }], ['gsc-disconnect', {}]] as const) {
      button(testId)!.focus();
      await show(next);
      expect(button(testId), testId).toBeNull();
      expect(focusedId(), testId).toBe('settings-section-search-console');
    }
    button('account-sign-in')!.focus();
    store.account = account('awaiting-browser');
    render();
    await act(async () => undefined);
    expect(focusedId()).toBe('settings-section-account');
    // Focus the user moved meanwhile stays where they put it.
    button('gsc-connect')!.focus();
    button('settings-nav-history')!.focus();
    await show({ connecting: true });
    expect(document.activeElement).toBe(button('settings-nav-history'));
  });

  test('settings-sheet-leaves-out-unconfigured', async () => {
    // Before main answers: every section (each says "Loading…").
    render();
    await act(async () => void requestSettings(SETTINGS_BUTTON.section));
    expect(navIds()).toEqual(ALL);
    expect(sectionIds()).toEqual(ALL);
    expect(focusedId()).toBe('settings-section-account');
    act(() => root.unmount());
    root = createRoot(host);

    // A build with neither: both left out; the gear's request lands on the top (Appearance).
    store.account = account('unconfigured');
    store.gsc = gsc(false);
    render();
    await act(async () => void requestSettings(SETTINGS_BUTTON.section));
    const shown: SettingsSectionId[] = ['appearance', 'history', 'telemetry', 'ai-checks', 'data-sources', 'locations'];
    expect(navIds()).toEqual(shown);
    expect(sectionIds()).toEqual(shown);
    expect(host.querySelector('#settings-section-account, #settings-section-search-console, [data-testid="account-section"], [data-testid="gsc-section"]')).toBeNull();
    expect(current()).toEqual([['settings-nav-appearance', 'true']]);
    expect(focusedId()).toBe('settings-section-appearance');
    // A request for Search Console lands there too; one for a shown section lands on it.
    await act(async () => void requestSettings('telemetry'));
    expect(focusedId()).toBe('settings-section-telemetry');
    await act(async () => void requestSettings('search-console'));
    expect(focusedId()).toBe('settings-section-appearance');
    expect(current()).toEqual([['settings-nav-appearance', 'true']]);
  });

  test('settings-sections-are-grouped', async () => {
    const groups = () => [...host.querySelectorAll<HTMLElement>('.settings-nav [role="group"]')].map((group) => [document.getElementById(group.getAttribute('aria-labelledby')!)!.textContent, [...group.querySelectorAll<HTMLElement>('button')].map((item) => item.textContent)]);
    render();
    await act(async () => void requestSettings('account'));
    expect(groups()).toEqual([
      ['General', ['Account', 'Appearance', 'History']],
      ['Privacy', ['Telemetry', 'AI checks']],
      ['Search data', ['Search Console', 'Data sources', 'Locations']],
    ]);
    // The list and the sheet are in one order, so the scroll walks down the list.
    expect(SETTINGS_SECTIONS.map((entry) => SETTINGS_GROUPS.findIndex((group) => group.id === entry.group))).toEqual([0, 0, 0, 1, 1, 2, 2, 2]);
    expect(navIds()).toEqual(sectionIds());
    store.account = account('unconfigured');
    store.gsc = gsc(false);
    render();
    expect(groups()).toEqual([
      ['General', ['Appearance', 'History']],
      ['Privacy', ['Telemetry', 'AI checks']],
      ['Search data', ['Data sources', 'Locations']],
    ]);
  });

  test('settings-theme-is-a-choice', async () => {
    store.account = account('unconfigured');
    render();
    await act(async () => void requestSettings('appearance'));
    const group = host.querySelector<HTMLElement>('[data-testid="settings-appearance"] [role="radiogroup"]')!;
    expect(document.getElementById(group.getAttribute('aria-labelledby')!)!.textContent).toBe('Theme');
    const themes = () => [...group.querySelectorAll<HTMLElement>('[role="radio"]')].map((item) => [item.textContent, item.getAttribute('aria-checked')]);
    expect(themes()).toEqual([['System', 'true'], ['Light', 'false'], ['Dark', 'false']]);
    act(() => group.querySelector<HTMLButtonElement>('[data-theme-choice="dark"]')!.click());
    expect(themes()).toEqual([['System', 'false'], ['Light', 'false'], ['Dark', 'true']]);
    expect(document.documentElement.dataset['theme']).toBe('dark');
    act(() => group.querySelector<HTMLButtonElement>('[data-theme-choice="system"]')!.click());
    expect(document.documentElement.dataset['theme']).toBe('light');
    // The header keeps the title and Close alone.
    expect(host.querySelectorAll('.settings-header select, .settings-header [role="radio"]')).toHaveLength(0);
  });

  test('settings-nav-follows-the-request', async () => {
    store.account = account('signed-out');
    store.gsc = gsc(true);
    render();
    await act(async () => void requestSettings('account'));
    expect(navIds()).toEqual(ALL);
    expect(current()).toEqual([['settings-nav-account', 'true']]);
    await act(async () => void requestSettings('history'));
    expect(current()).toEqual([['settings-nav-history', 'true']]);
    expect(focusedId()).toBe('settings-section-history');
    // A click in the list.
    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="settings-nav-locations"]')!.click());
    expect(current()).toEqual([['settings-nav-locations', 'true']]);
    expect(focusedId()).toBe('settings-section-locations');
  });

  test('settings-nav-survives-a-section-leaving', async () => {
    // Main has answered for accounts, not yet for Search Console: every section shows.
    store.account = account('signed-out');
    render();
    await act(async () => void requestSettings('account'));
    // Lay the content out: headings 400px apart in a 600px view of 3200px.
    const box = host.querySelector<HTMLElement>('[data-testid="settings-content"]')!;
    let scrollTop = 0;
    Object.defineProperties(box, {
      scrollTop: { get: () => scrollTop, configurable: true },
      clientHeight: { value: 600, configurable: true },
      scrollHeight: { value: 3200, configurable: true },
    });
    box.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    host.querySelectorAll<HTMLElement>('.settings-section-title').forEach((heading, index) => {
      heading.getBoundingClientRect = () => ({ top: index * 400 - scrollTop }) as DOMRect;
    });
    // The user scrolls Search Console's heading to the top.
    scrollTop = 2000;
    await act(async () => void box.dispatchEvent(new Event('scroll')));
    expect(current()).toEqual([['settings-nav-search-console', 'true']]);
    // Main answers late: no Search Console client. Nothing scrolls; one shown section is still current.
    store.gsc = gsc(false);
    render();
    expect(navIds()).not.toContain('search-console');
    expect(current()).toHaveLength(1);
    expect(navIds()).toContain(current()[0]![0]!.replace('settings-nav-', ''));
  });

  test('settings-nav-keeps-a-request-through-layout', async () => {
    store.account = account('signed-out');
    render();
    await act(async () => void requestSettings('account'));
    const { view, scrolled } = layOutContent();
    // Locations (eighth) asked for: its heading scrolled as far as the content goes.
    view.scrollTop = 2600;
    await act(async () => void requestSettings('locations'));
    expect(current()).toEqual([['settings-nav-locations', 'true']]);
    // Main leaves Search Console out: the content is 400px shorter and its scroll clamped.
    store.gsc = gsc(false);
    render();
    view.scrollHeight = 2800;
    view.scrollTop = 2200;
    await scrolled();
    expect(current()).toEqual([['settings-nav-locations', 'true']]);
    // The sheet resized taller: clamped again, still the request's.
    view.clientHeight = 700;
    view.scrollTop = 2100;
    await scrolled();
    expect(current()).toEqual([['settings-nav-locations', 'true']]);
    // The user scrolls to the top: the list follows the scroll again.
    view.scrollTop = 0;
    await scrolled();
    expect(current()).toEqual([['settings-nav-account', 'true']]);
  });

  // specs/account-settings.feature.md
  test('settings-target-survives-async-content', async () => {
    const resized = observeResizes('[data-testid="settings-locations"]');
    render();
    await act(async () => void requestSettings('telemetry'));
    const { view, scrolled } = layOutContent();
    const heading = host.querySelector<HTMLElement>('#settings-section-telemetry')!;
    const align = vi.spyOn(heading, 'scrollIntoView');
    await resized();
    expect(align).toHaveBeenCalledWith({ block: 'start' });
    align.mockClear();
    view.scrollTop = 400;
    await scrolled();
    await resized();
    expect(align).not.toHaveBeenCalled();
  });

  test('settings-nav-keeps-a-request-when-the-clamp-is-seen-first', async () => {
    const resized = observeResizes();
    store.account = account('signed-out');
    render();
    await act(async () => void requestSettings('account'));
    const { view, scrolled } = layOutContent();
    view.scrollTop = 2600;
    await act(async () => void requestSettings('locations'));
    expect(current()).toEqual([['settings-nav-locations', 'true']]);
    // Main leaves Search Console out, and the content is already 400px shorter and its scroll clamped
    // when the sheet works out the list again; the clamp's scroll event comes after.
    view.scrollHeight = 2800;
    view.scrollTop = 2200;
    store.gsc = gsc(false);
    render();
    expect(current()).toEqual([['settings-nav-locations', 'true']]);
    await scrolled();
    expect(current()).toEqual([['settings-nav-locations', 'true']]);
    // The sheet resized taller and its scroll clamped: the resize is seen before the scroll event.
    view.clientHeight = 700;
    view.scrollTop = 2100;
    await resized();
    expect(current()).toEqual([['settings-nav-locations', 'true']]);
    await scrolled();
    expect(current()).toEqual([['settings-nav-locations', 'true']]);
    // The user scrolls to the top: the list follows the scroll again.
    view.scrollTop = 0;
    await scrolled();
    expect(current()).toEqual([['settings-nav-account', 'true']]);
  });

  test('settings-nav-keeps-a-request-through-a-resize-seen-last', async () => {
    const resized = observeResizes();
    store.account = account('signed-out');
    render();
    await act(async () => void requestSettings('account'));
    const { view, scrolled } = layOutContent();
    // Locations asked for, scrolled to the end of the content.
    view.scrollTop = 2600;
    await act(async () => void requestSettings('locations'));
    expect(current()).toEqual([['settings-nav-locations', 'true']]);
    // The sheet resized taller and its scroll clamped: the scroll event comes before the resize is seen.
    view.clientHeight = 700;
    view.scrollTop = 2500;
    await scrolled();
    expect(current()).toEqual([['settings-nav-locations', 'true']]);
    await resized();
    expect(current()).toEqual([['settings-nav-locations', 'true']]);
    // The user scrolls to the top: the list follows the scroll again.
    view.scrollTop = 0;
    await scrolled();
    expect(current()).toEqual([['settings-nav-account', 'true']]);
  });
});
