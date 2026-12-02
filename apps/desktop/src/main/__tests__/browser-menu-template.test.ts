// Spec: specs/browser-menu.spec.ts (BROWSER_MENU_IDS, BROWSER_MENU_LABELS, browserMenuModel, browserMenuItems)
// Acceptance: specs/browser-menu.feature.md (Place and contents: template-draws-the-model, popup-uses-popup-labels;
// Keeping the application menu true: sync-sets-enabled-and-checkboxes-both-ways, sync-radio-groups-assign-only-true,
// no-window-or-fullscreen-disables-every-item, sync-runs-at-most-once-per-tick, app-menu-clicks-act-on-the-last-synced-tab)
import type { MenuItemConstructorOptions } from 'electron';
import { describe, expect, test, vi } from 'vitest';
import {
  BROWSER_MENU_IDS,
  BROWSER_MENU_LABELS,
  browserMenuItems,
  browserMenuModel,
  type BrowserMenuItemId,
  type BrowserMenuModel,
  type BrowserMenuState,
  type BrowserMenuTab,
} from '@app/specs/browser-menu.spec';
import { DEFAULT_RENDER_PROFILE, DEFAULT_TAB_OVERRIDES, GEOLOCATION_PRESETS, deviceLabel, type RenderProfile, type TabRenderProfile } from '@app/specs/render-profile.spec';
import { browserApplicationMenu, browserMenuTemplate, createBrowserMenuSync, syncBrowserMenu } from '../browser-menu';

const PHONE_BOT: RenderProfile = { ...DEFAULT_RENDER_PROFILE, device: 'phone', userAgent: 'googlebot-smartphone' };

function profiled(profile: RenderProfile, extra: Partial<TabRenderProfile> = {}): TabRenderProfile {
  return { profile, source: 'tab', pinned: false, needsReload: false, status: 'active', ...extra };
}

function tab(extra: Partial<BrowserMenuTab> = {}): BrowserMenuTab {
  return { id: 4, renderProfile: null, tabOverrides: DEFAULT_TAB_OVERRIDES, fullscreen: null, webPage: true, ...extra };
}

function state(extra: Partial<BrowserMenuState> = {}): BrowserMenuState {
  return { windowPresent: true, tab: tab(), ...extra };
}

/**
 * A native menu as Electron 45 keeps it, built from a template: `checked` and `enabled` are plain
 * fields, except that a radio item's `checked` setter selects that item (and clears the rest of its
 * group) whatever value is assigned; a click flips `checked` on a checkbox or radio item first.
 */
class NativeItem {
  enabled: boolean;
  private own: boolean;
  group: NativeItem[] | null = null;
  constructor(
    readonly options: MenuItemConstructorOptions,
    readonly type: string,
  ) {
    this.enabled = options.enabled ?? true;
    this.own = options.checked ?? false;
  }
  get checked(): boolean {
    return this.own;
  }
  set checked(value: boolean) {
    if (this.group) {
      for (const other of this.group) other.own = false;
      this.own = true;
      return;
    }
    this.own = value;
  }
  /** What a menu click does in Electron: flip, then the item's own handler (the window argument left out, as `item.click()` leaves it). */
  click(): void {
    if (this.type === 'checkbox' || this.type === 'radio') this.checked = !this.checked;
    (this.options.click as unknown as ((...args: unknown[]) => void) | undefined)?.(this, undefined, {});
  }
}

class NativeMenu {
  readonly byId = new Map<string, NativeItem>();
  constructor(template: readonly MenuItemConstructorOptions[]) {
    this.add(template);
  }
  private add(template: readonly MenuItemConstructorOptions[]): void {
    let group: NativeItem[] | null = null;
    for (const options of template) {
      const type = options.type ?? (options.submenu ? 'submenu' : 'normal');
      const item = new NativeItem(options, type);
      if (type === 'radio') {
        group ??= [];
        group.push(item);
        item.group = group;
      } else {
        group = null;
      }
      if (options.id) this.byId.set(options.id, item);
      if (Array.isArray(options.submenu)) this.add(options.submenu);
    }
  }
  getMenuItemById(id: string): NativeItem | null {
    return this.byId.get(id) ?? null;
  }
  item(id: string): NativeItem {
    const found = this.byId.get(id);
    if (!found) throw new Error(`no native item ${id}`);
    return found;
  }
  /** Ids of the checked items under the submenu `parent`. */
  checkedIn(parent: string): string[] {
    const submenu = this.item(parent).options.submenu as MenuItemConstructorOptions[];
    return submenu.filter((options) => this.item(options.id!).checked).map((options) => options.id!);
  }
}

function appMenu(click: (id: BrowserMenuItemId) => void = () => undefined): NativeMenu {
  return new NativeMenu([browserApplicationMenu(click)]);
}

describe('the Browser menu drawn from the model', () => {
  test('template-draws-the-model', () => {
    const model = browserMenuModel(state({ tab: tab({ renderProfile: profiled(PHONE_BOT) }) }));
    const template = browserMenuTemplate(model, { popup: false, click: () => undefined });
    // A separator before each heading but the first.
    const separators = template.flatMap((entry, index) => (entry.type === 'separator' ? [index] : []));
    expect(separators).toHaveLength(1);
    expect(template[separators[0]! + 1]!.id).toBe(BROWSER_MENU_IDS.tabOnlyHeading);
    expect(template[0]!.id).toBe(BROWSER_MENU_IDS.renderAsHeading);
    // Every model item, in order, with its id, label, kind, checked and enabled.
    const drawn = template.filter((entry) => entry.type !== 'separator');
    expect(drawn.map((entry) => entry.id)).toEqual(model.items.map((entry) => entry.id));
    const all = (entries: readonly MenuItemConstructorOptions[]): MenuItemConstructorOptions[] => entries.flatMap((entry) => [entry, ...(Array.isArray(entry.submenu) ? all(entry.submenu) : [])]);
    const flat = all(drawn);
    expect(flat.map((entry) => entry.id)).toEqual(browserMenuItems(model).map((entry) => entry.id));
    for (const [index, item] of browserMenuItems(model).entries()) {
      const entry = flat[index]!;
      expect(entry.label, item.id).toBe(item.label);
      expect(entry.enabled, item.id).toBe(item.enabled);
      expect(entry.accelerator, item.id).toBeUndefined();
      if (item.type === 'heading') {
        expect(entry.type ?? 'normal', item.id).toBe('normal');
        expect(entry.enabled, item.id).toBe(false);
        expect(entry.click, item.id).toBeUndefined();
      } else if (item.type === 'submenu') {
        expect(Array.isArray(entry.submenu), item.id).toBe(true);
      } else {
        expect(entry.type ?? 'normal', item.id).toBe(item.type);
        expect(typeof entry.click, item.id).toBe('function');
      }
      if (item.type === 'checkbox' || item.type === 'radio') expect(entry.checked, item.id).toBe(item.checked);
    }
    // Static application-menu labels on the parents.
    expect(flat.find((entry) => entry.id === BROWSER_MENU_IDS.device)!.label).toBe(BROWSER_MENU_LABELS.device);
    expect(flat.find((entry) => entry.id === BROWSER_MENU_IDS.location)!.label).toBe(BROWSER_MENU_LABELS.location);
  });

  test('popup-uses-popup-labels', () => {
    const model = browserMenuModel(state({ tab: tab({ renderProfile: profiled({ ...PHONE_BOT, userAgent: 'custom', customUserAgent: 'Secret/1.0' }) }) }));
    const template = browserMenuTemplate(model, { popup: true, click: () => undefined });
    const labels = Object.fromEntries(template.filter((entry) => entry.id).map((entry) => [entry.id, entry.label]));
    expect(labels[BROWSER_MENU_IDS.device]).toBe(`Device: ${deviceLabel('phone')}`);
    expect(labels[BROWSER_MENU_IDS.userAgent]).toBe('User Agent: Custom');
    expect(labels[BROWSER_MENU_IDS.location]).toBe('Location: Your own');
    expect(JSON.stringify(template)).not.toContain('Secret/1.0');
    for (const item of browserMenuItems(model).filter((entry) => entry.type !== 'submenu')) {
      const all = (entries: readonly MenuItemConstructorOptions[]): MenuItemConstructorOptions[] => entries.flatMap((entry) => [entry, ...(Array.isArray(entry.submenu) ? all(entry.submenu) : [])]);
      expect(all(template).find((entry) => entry.id === item.id)!.label).toBe(item.popupLabel);
    }
  });

  test('items-call-back-with-their-model-item-and-never-read-the-window', () => {
    const click = vi.fn();
    const model = browserMenuModel(state());
    const menu = new NativeMenu(browserMenuTemplate(model, { popup: true, click }));
    menu.item(BROWSER_MENU_IDS.deviceOption.phone).click();
    expect(click).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: BROWSER_MENU_IDS.deviceOption.phone, group: 'device' }));
    menu.item(BROWSER_MENU_IDS.userAgentOption.custom).click();
    expect(click).toHaveBeenLastCalledWith(expect.objectContaining({ id: BROWSER_MENU_IDS.userAgentOption.custom, custom: 'user-agent' }));
  });

  test('the-application-menu-entry-is-browser-with-no-accelerators', () => {
    const click = vi.fn();
    const entry = browserApplicationMenu(click);
    expect(entry).toMatchObject({ id: BROWSER_MENU_IDS.menu, label: BROWSER_MENU_LABELS.menu });
    const menu = new NativeMenu([entry]);
    for (const [id, item] of menu.byId) {
      expect(item.options.accelerator, id).toBeUndefined();
      expect(item.options.role, id).toBeUndefined();
    }
    // Built for no tab and no window: every item starts disabled until the first sync.
    for (const item of browserMenuItems(browserMenuModel({ windowPresent: false, tab: null }))) expect(menu.item(item.id).enabled, item.id).toBe(false);
    menu.item(BROWSER_MENU_IDS.cacheDisabled).click();
    expect(click).toHaveBeenCalledExactlyOnceWith(BROWSER_MENU_IDS.cacheDisabled);
  });
});

describe('syncing the application menu in place', () => {
  const sync = (menu: NativeMenu, model: BrowserMenuModel) => syncBrowserMenu(model, (id) => menu.getMenuItemById(id));

  test('sync-sets-enabled-and-checkboxes-both-ways', () => {
    const menu = appMenu();
    sync(menu, browserMenuModel(state({ tab: tab({ renderProfile: profiled({ ...PHONE_BOT, cacheDisabled: true }, { pinned: true }), tabOverrides: { ...DEFAULT_TAB_OVERRIDES, cssDisabled: true } }) })));
    expect(menu.item(BROWSER_MENU_IDS.quick['googlebot-smartphone']).checked).toBe(false);
    expect(menu.item(BROWSER_MENU_IDS.cacheDisabled).checked).toBe(true);
    expect(menu.item(BROWSER_MENU_IDS.pin).checked).toBe(true);
    expect(menu.item(BROWSER_MENU_IDS.pin).enabled).toBe(true);
    expect(menu.item(BROWSER_MENU_IDS.cssDisabled).checked).toBe(true);
    expect(menu.item(BROWSER_MENU_IDS.resetProfile).enabled).toBe(true);
    expect(menu.item(BROWSER_MENU_IDS.resetOverrides).enabled).toBe(true);
    expect(menu.item(BROWSER_MENU_IDS.renderAsHeading).enabled).toBe(false);
    // And back.
    sync(menu, browserMenuModel(state({ tab: tab({ renderProfile: profiled(PHONE_BOT) }) })));
    expect(menu.item(BROWSER_MENU_IDS.quick['googlebot-smartphone']).checked).toBe(true);
    expect(menu.item(BROWSER_MENU_IDS.cacheDisabled).checked).toBe(false);
    expect(menu.item(BROWSER_MENU_IDS.pin).checked).toBe(false);
    expect(menu.item(BROWSER_MENU_IDS.cssDisabled).checked).toBe(false);
    expect(menu.item(BROWSER_MENU_IDS.resetOverrides).enabled).toBe(false);
    sync(menu, browserMenuModel(state({ tab: tab({ webPage: false }) })));
    expect(menu.item(BROWSER_MENU_IDS.quick['googlebot-smartphone']).checked).toBe(false);
    expect(menu.item(BROWSER_MENU_IDS.pin).enabled).toBe(false);
    expect(menu.item(BROWSER_MENU_IDS.resetProfile).enabled).toBe(false);
  });

  test('no-window-or-fullscreen-disables-every-item', () => {
    const menu = appMenu();
    const all = (model: BrowserMenuModel) => browserMenuItems(model).map((item) => [item.id, menu.item(item.id).enabled] as const);
    let model = browserMenuModel(state({ tab: tab({ renderProfile: profiled(PHONE_BOT) }) }));
    sync(menu, model);
    expect(all(model).filter(([, enabled]) => enabled).length).toBeGreaterThan(10);
    for (const blocked of [state({ windowPresent: false }), state({ tab: null }), state({ tab: tab({ fullscreen: 'full' }) }), state({ tab: tab({ fullscreen: 'notice' }) })]) {
      model = browserMenuModel(blocked);
      sync(menu, model);
      expect(all(model).filter(([, enabled]) => enabled), JSON.stringify(blocked)).toEqual([]);
      sync(menu, browserMenuModel(state()));
    }
  });

  // Each radio group, driven both ways, as the menu's own clicks and the tab's state move it.
  const GROUPS = [
    { parent: BROWSER_MENU_IDS.device, a: BROWSER_MENU_IDS.deviceOption.none, b: BROWSER_MENU_IDS.deviceOption.phone, profile: (on: boolean) => ({ ...DEFAULT_RENDER_PROFILE, device: on ? 'phone' : 'none' }) as RenderProfile },
    { parent: BROWSER_MENU_IDS.userAgent, a: BROWSER_MENU_IDS.userAgentOption.browser, b: BROWSER_MENU_IDS.userAgentOption.bingbot, profile: (on: boolean) => ({ ...DEFAULT_RENDER_PROFILE, userAgent: on ? 'bingbot' : 'browser' }) as RenderProfile },
    { parent: BROWSER_MENU_IDS.network, a: BROWSER_MENU_IDS.networkOption.none, b: BROWSER_MENU_IDS.networkOption['slow-3g'], profile: (on: boolean) => ({ ...DEFAULT_RENDER_PROFILE, network: on ? 'slow-3g' : 'none' }) as RenderProfile },
  ] as const;
  const tabWith = (profile: RenderProfile, id = 4) => tab({ id, renderProfile: profile.device === 'none' && profile.userAgent === 'browser' && profile.network === 'none' ? null : profiled(profile) });

  test.each(GROUPS)('sync-radio-groups-assign-only-true ($parent)', ({ parent, a, b, profile }) => {
    const menu = appMenu();
    const assigned: [string, boolean][] = [];
    const spy = (id: string) => {
      const item = menu.getMenuItemById(id);
      if (!item) return null;
      return {
        get checked() {
          return item.checked;
        },
        set checked(value: boolean) {
          assigned.push([id, value]);
          item.checked = value;
        },
        get enabled() {
          return item.enabled;
        },
        set enabled(value: boolean) {
          item.enabled = value;
        },
      };
    };
    const syncSpied = (model: BrowserMenuModel) => syncBrowserMenu(model, spy);
    // A → B → A.
    syncSpied(browserMenuModel(state({ tab: tabWith(profile(false)) })));
    expect(menu.checkedIn(parent)).toEqual([a]);
    syncSpied(browserMenuModel(state({ tab: tabWith(profile(true)) })));
    expect(menu.checkedIn(parent)).toEqual([b]);
    syncSpied(browserMenuModel(state({ tab: tabWith(profile(false)) })));
    expect(menu.checkedIn(parent)).toEqual([a]);
    // Only `true` is ever assigned to a radio item, and only to the chosen one.
    const radios = new Set(browserMenuItems(browserMenuModel(state())).filter((item) => item.type === 'radio').map((item) => item.id as string));
    expect(assigned.filter(([id, value]) => radios.has(id) && value !== true)).toEqual([]);
    // A tab switch between tabs with different values, and back.
    syncSpied(browserMenuModel(state({ tab: tabWith(profile(true), 7) })));
    expect(menu.checkedIn(parent)).toEqual([b]);
    syncSpied(browserMenuModel(state({ tab: tabWith(profile(false), 4) })));
    expect(menu.checkedIn(parent)).toEqual([a]);
    // A refused action: the native click ticked B, nothing changed, the sync puts A back.
    menu.item(b).click();
    expect(menu.checkedIn(parent)).toEqual([b]);
    syncSpied(browserMenuModel(state({ tab: tabWith(profile(false)) })));
    expect(menu.checkedIn(parent)).toEqual([a]);
  });

  test('sync-radio-groups-assign-only-true (location, and a cancelled Custom…)', () => {
    const menu = appMenu();
    const london = GEOLOCATION_PRESETS.find((preset) => preset.id === 'london')!.geolocation;
    const at = (geolocation: typeof london | null, id = 4) => tab({ id, tabOverrides: { ...DEFAULT_TAB_OVERRIDES, geolocation } });
    sync(menu, browserMenuModel(state({ tab: at(null) })));
    expect(menu.checkedIn(BROWSER_MENU_IDS.location)).toEqual([BROWSER_MENU_IDS.locationOption.own]);
    sync(menu, browserMenuModel(state({ tab: at(london) })));
    expect(menu.checkedIn(BROWSER_MENU_IDS.location)).toEqual([BROWSER_MENU_IDS.locationOption.london]);
    sync(menu, browserMenuModel(state({ tab: at(null, 9) })));
    expect(menu.checkedIn(BROWSER_MENU_IDS.location)).toEqual([BROWSER_MENU_IDS.locationOption.own]);
    sync(menu, browserMenuModel(state({ tab: at(london) })));
    // Custom… clicked: the native click ticks it; the field is cancelled, so the model still says London.
    menu.item(BROWSER_MENU_IDS.locationOption.custom).click();
    expect(menu.checkedIn(BROWSER_MENU_IDS.location)).toEqual([BROWSER_MENU_IDS.locationOption.custom]);
    sync(menu, browserMenuModel(state({ tab: at(london) })));
    expect(menu.checkedIn(BROWSER_MENU_IDS.location)).toEqual([BROWSER_MENU_IDS.locationOption.london]);
    // The same for User Agent ▸ Custom….
    sync(menu, browserMenuModel(state({ tab: tab({ renderProfile: profiled(PHONE_BOT) }) })));
    menu.item(BROWSER_MENU_IDS.userAgentOption.custom).click();
    expect(menu.checkedIn(BROWSER_MENU_IDS.userAgent)).toEqual([BROWSER_MENU_IDS.userAgentOption.custom]);
    sync(menu, browserMenuModel(state({ tab: tab({ renderProfile: profiled(PHONE_BOT) }) })));
    expect(menu.checkedIn(BROWSER_MENU_IDS.userAgent)).toEqual([BROWSER_MENU_IDS.userAgentOption['googlebot-smartphone']]);
  });

  test('a-checkbox-flipped-by-a-refused-click-is-put-back', () => {
    const menu = appMenu();
    const model = browserMenuModel(state({ tab: tab({ renderProfile: profiled(PHONE_BOT) }) }));
    sync(menu, model);
    // Choosing the already-ticked quick profile unticks it natively; nothing changed, the sync re-ticks it.
    menu.item(BROWSER_MENU_IDS.quick['googlebot-smartphone']).click();
    expect(menu.item(BROWSER_MENU_IDS.quick['googlebot-smartphone']).checked).toBe(false);
    sync(menu, model);
    expect(menu.item(BROWSER_MENU_IDS.quick['googlebot-smartphone']).checked).toBe(true);
  });
});

describe('the sync loop', () => {
  function harness(initial: BrowserMenuState = state()) {
    let current = initial;
    const tasks: (() => void)[] = [];
    const run = vi.fn();
    const native = appMenu((id) => loop.clicked(id));
    let installed: NativeMenu | null = native;
    const loop = createBrowserMenuSync({
      state: () => current,
      menu: () => installed,
      run,
      schedule: (task) => void tasks.push(task),
    });
    return {
      loop,
      run,
      native,
      tasks,
      set: (next: BrowserMenuState) => void (current = next),
      uninstall: () => void (installed = null),
      flush: () => {
        for (const task of tasks.splice(0)) task();
      },
    };
  }

  test('sync-runs-at-most-once-per-tick', () => {
    const h = harness();
    h.loop.request();
    h.loop.request();
    h.loop.request();
    expect(h.tasks).toHaveLength(1);
    h.flush();
    expect(h.native.item(BROWSER_MENU_IDS.cacheDisabled).enabled).toBe(true);
    h.loop.request();
    expect(h.tasks).toHaveLength(1);
  });

  test('sync-follows-state-attach-close-and-clicks', () => {
    const tasks: (() => void)[] = [];
    const listeners: (() => void)[] = [];
    const closed: (() => void)[] = [];
    const native = appMenu((id) => loop.clicked(id));
    let current = state({ windowPresent: false, tab: null });
    const loop = createBrowserMenuSync({
      state: () => current,
      menu: () => native,
      run: vi.fn(),
      changes: (listener) => void listeners.push(listener),
      schedule: (task) => void tasks.push(task),
    });
    const flush = (): void => {
      for (const task of tasks.splice(0)) task();
    };
    const enabled = (): boolean => native.item(BROWSER_MENU_IDS.cacheDisabled).enabled;
    expect(listeners).toHaveLength(1);
    expect(tasks).toHaveLength(0);

    // A window is attached, which publishes no state change: that alone syncs.
    current = state();
    loop.attached({ once: (event, listener) => void (event === 'closed' && closed.push(listener)) });
    expect(tasks).toHaveLength(1);
    flush();
    expect(enabled()).toBe(true);
    expect(closed).toHaveLength(1);

    // A state change alone syncs.
    current = state({ tab: null });
    listeners[0]!();
    expect(tasks).toHaveLength(1);
    flush();
    expect(enabled()).toBe(false);

    // The window going alone syncs.
    current = state();
    flush();
    expect(enabled()).toBe(false);
    closed[0]!();
    expect(tasks).toHaveLength(1);
    flush();
    expect(enabled()).toBe(true);

    // A click alone syncs.
    native.item(BROWSER_MENU_IDS.cacheDisabled).click();
    expect(tasks).toHaveLength(1);
  });

  test('a-sync-without-an-installed-menu-does-nothing', () => {
    const h = harness();
    h.uninstall();
    h.loop.request();
    expect(() => h.flush()).not.toThrow();
    expect(h.loop.tabId()).toBe(4);
  });

  test('app-menu-clicks-act-on-the-last-synced-tab', () => {
    const h = harness(state({ tab: null }));
    // Before any sync: no tab is known, and the click says so.
    h.native.item(BROWSER_MENU_IDS.cacheDisabled).click();
    expect(h.run).toHaveBeenLastCalledWith(null, BROWSER_MENU_IDS.cacheDisabled);
    h.set(state({ tab: tab({ id: 7 }) }));
    h.flush();
    h.native.item(BROWSER_MENU_IDS.cacheDisabled).click();
    expect(h.run).toHaveBeenLastCalledWith(7, BROWSER_MENU_IDS.cacheDisabled);
    // A click asks for a sync (its native flip is put right).
    expect(h.tasks).toHaveLength(1);
    expect(h.native.item(BROWSER_MENU_IDS.cacheDisabled).checked).toBe(true);
    h.flush();
    expect(h.native.item(BROWSER_MENU_IDS.cacheDisabled).checked).toBe(false);
    // The active tab changed but no sync ran yet: the click names the tab the menu shows.
    h.set(state({ tab: tab({ id: 9 }) }));
    h.native.item(BROWSER_MENU_IDS.cssDisabled).click();
    expect(h.run).toHaveBeenLastCalledWith(7, BROWSER_MENU_IDS.cssDisabled);
    h.flush();
    h.native.item(BROWSER_MENU_IDS.cssDisabled).click();
    expect(h.run).toHaveBeenLastCalledWith(9, BROWSER_MENU_IDS.cssDisabled);
  });
});
