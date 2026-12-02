// Spec: specs/browser-menu.spec.ts (BROWSER_MENU_IDS, BROWSER_MENU_CUSTOM_ITEMS, browserMenuModel, editRenderProfile),
// specs/browser.spec.ts (BrowserStateSchema: renderCustomRequest; PopupRenderMenuResult)
// Acceptance: specs/browser-menu.feature.md (What each item does; Keeping the application menu true:
// forget-pins-publishes-a-state-change; The popup)
import type { MenuItemConstructorOptions } from 'electron';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { BrowserStateSchema } from '@app/specs/browser.spec';
import { BROWSER_MENU_CUSTOM_ITEMS, BROWSER_MENU_IDS, browserMenuItems, browserMenuModel, type BrowserMenuItemId } from '@app/specs/browser-menu.spec';
import { DEFAULT_RENDER_PROFILE, DEFAULT_TAB_OVERRIDES, GEOLOCATION_PRESETS, QUICK_RENDER_PROFILES, deviceLabel, type RenderProfile, type TabRenderProfile } from '@app/specs/render-profile.spec';
import { commit, FakeHostWindow, FakeTabContents, FakeTabView } from '../../../test/controller-fakes';
import { fakeEvent } from '../../../test/electron-fake';
import { createBrowserController, type BrowserController, type HostWindow, type RenderMenuPopup, type TabView } from '../controller';
import type { CdpCommand } from '../render-profile-cdp';
import type { ProfileDebugger } from '../render-profile-debugger';
import { createRenderProfilePins, type RenderProfilePins } from '../render-profile-pins';
import { browserMenuAction } from '../render-menu';

vi.mock('electron', async () => (await import('../../../test/electron-fake')).electronFake());

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const VERSION = '140.0.7339.0';
const PHONE_BOT: RenderProfile = QUICK_RENDER_PROFILES.find((quick) => quick.id === 'googlebot-smartphone')!.profile;
const ids = BROWSER_MENU_IDS;

class FakeProfileDebugger implements ProfileDebugger {
  attached = false;
  sent: CdpCommand[][] = [];
  send = vi.fn(async (commands: readonly CdpCommand[]) => {
    this.attached = true;
    this.sent.push([...commands]);
  });
  sendTopLevel = vi.fn(async (_commands: readonly CdpCommand[]) => undefined);
  detach = vi.fn(() => {
    this.attached = false;
  });
  isAttached = () => this.attached;
  dispose = vi.fn(() => {
    this.attached = false;
  });
}

/** A built popup: what `Menu.buildFromTemplate(template).popup(...)` was asked, and its items by id. */
interface FakePopup extends RenderMenuPopup {
  readonly template: MenuItemConstructorOptions[];
  opened: { window: HostWindow; x: number; y: number; callback: () => void } | null;
  closed: number;
  /** Clicks the item as Electron does: flips a checkbox or radio, then its handler (no window). */
  click(id: string): void;
}

function fakePopup(template: MenuItemConstructorOptions[]): FakePopup {
  const all = (entries: readonly MenuItemConstructorOptions[]): MenuItemConstructorOptions[] => entries.flatMap((entry) => [entry, ...(Array.isArray(entry.submenu) ? all(entry.submenu) : [])]);
  const popup: FakePopup = {
    template,
    opened: null,
    closed: 0,
    popup: vi.fn((options) => {
      popup.opened = options;
    }),
    closePopup: vi.fn(() => {
      popup.closed += 1;
      // Electron calls the callback once the menu is gone.
      const callback = popup.opened?.callback;
      popup.opened = null;
      callback?.();
    }),
    click(id) {
      const entry = all(template).find((item) => item.id === id);
      if (!entry?.click) throw new Error(`no clickable popup item ${id}`);
      (entry.click as unknown as (...args: unknown[]) => void)(entry, undefined, {});
    },
  };
  return popup;
}

let views: FakeTabView[];
let win: FakeHostWindow;
let pins: RenderProfilePins;
let controller: BrowserController;
let popups: FakePopup[];

beforeEach(() => {
  views = [];
  popups = [];
  win = new FakeHostWindow();
  pins = createRenderProfilePins();
  controller = createBrowserController({
    createView: () => {
      const created = new FakeTabView();
      views.push(created);
      return created as unknown as TabView;
    },
    platform: 'linux',
    renderProfiles: { pins, chromeVersion: VERSION, debuggerFor: () => new FakeProfileDebugger() },
    renderMenu: {
      build: (template) => {
        const built = fakePopup(template);
        popups.push(built);
        return built;
      },
    },
  });
  controller.attach(win as unknown as HostWindow);
  controller.setPageBounds({ x: 0, y: 90, width: 1000, height: 700 });
});

const navigateTo = (contents: FakeTabContents, url: string): void => {
  contents.emit('did-start-navigation', fakeEvent({ url, isMainFrame: true, isSameDocument: false }));
  commit(contents, url, 'Page');
};
const tabState = (id: number) => controller.getState().tabs.find((t) => t.id === id)!;
const activeId = () => controller.getState().activeTabId!;

async function openAt(url: string): Promise<{ id: number; contents: FakeTabContents }> {
  controller.navigate(url);
  await settle();
  const contents = views.at(-1)!.contents;
  navigateTo(contents, url);
  return { id: activeId(), contents };
}

/** Clicks an item for `tabId` as a menu built for it would; answers whether it acted. */
const choose = (tabId: number | null, id: BrowserMenuItemId) => controller.runBrowserMenuItem(tabId, id);

function profiled(profile: RenderProfile, extra: Partial<TabRenderProfile> = {}): TabRenderProfile {
  return { profile, source: 'tab', pinned: false, needsReload: false, status: 'active', ...extra };
}

describe('what each item asks for (browserMenuAction)', () => {
  const tab = (renderProfile: TabRenderProfile | null = null, tabOverrides = DEFAULT_TAB_OVERRIDES) => ({ renderProfile, tabOverrides });

  test('profile-items-edit-through-edit-render-profile', () => {
    // Every profile item is `set` with the pin left out, or `clear`, or `none`.
    expect(browserMenuAction(tab(), ids.quick['googlebot-smartphone'])).toEqual({ kind: 'set-profile', profile: PHONE_BOT });
    expect(browserMenuAction(tab(), ids.deviceOption.phone)).toEqual({ kind: 'set-profile', profile: { ...DEFAULT_RENDER_PROFILE, device: 'phone' } });
    expect(browserMenuAction(tab(profiled(PHONE_BOT)), ids.userAgentOption.bingbot)).toEqual({ kind: 'set-profile', profile: { ...PHONE_BOT, userAgent: 'bingbot' } });
    expect(browserMenuAction(tab(), ids.networkOption['slow-3g'])).toEqual({ kind: 'set-profile', profile: { ...DEFAULT_RENDER_PROFILE, network: 'slow-3g' } });
    expect(browserMenuAction(tab(), ids.cacheDisabled)).toEqual({ kind: 'set-profile', profile: { ...DEFAULT_RENDER_PROFILE, cacheDisabled: true } });
    expect(browserMenuAction(tab(profiled({ ...DEFAULT_RENDER_PROFILE, cacheDisabled: true })), ids.cacheDisabled)).toEqual({ kind: 'clear-profile' });
    expect(browserMenuAction(tab(profiled({ ...DEFAULT_RENDER_PROFILE, device: 'phone' })), ids.deviceOption.none)).toEqual({ kind: 'clear-profile' });
    expect(browserMenuAction(tab(profiled(PHONE_BOT)), ids.deviceOption.phone)).toEqual({ kind: 'none' });
    // A custom user agent kept while another field changes.
    const custom = { ...DEFAULT_RENDER_PROFILE, userAgent: 'custom', customUserAgent: 'Frost-Test/1.0' } as const;
    expect(browserMenuAction(tab(profiled(custom)), ids.networkOption.offline)).toEqual({ kind: 'set-profile', profile: { ...custom, network: 'offline' } });
  });

  test('ticked-quick-profile-is-a-no-op', () => {
    expect(browserMenuAction(tab(profiled(PHONE_BOT)), ids.quick['googlebot-smartphone'])).toEqual({ kind: 'none' });
    expect(browserMenuAction(tab(profiled(PHONE_BOT)), ids.quick['googlebot-desktop']).kind).toBe('set-profile');
  });

  test('disable-javascript-edits-one-field', () => {
    expect(browserMenuAction(tab(profiled(PHONE_BOT)), ids.javascriptDisabled)).toEqual({ kind: 'set-profile', profile: { ...PHONE_BOT, javascriptDisabled: true } });
    // The palette's "JavaScript off" replaces the whole profile; the menu's item does not.
    const paletteOff = QUICK_RENDER_PROFILES.find((quick) => quick.id === 'no-javascript')!.profile;
    expect(paletteOff).not.toEqual({ ...PHONE_BOT, javascriptDisabled: true });
  });

  test('pin-and-the-resets', () => {
    expect(browserMenuAction(tab(profiled(PHONE_BOT)), ids.pin)).toEqual({ kind: 'pin', profile: PHONE_BOT, pin: true });
    expect(browserMenuAction(tab(profiled(PHONE_BOT, { pinned: true, source: 'site' })), ids.pin)).toEqual({ kind: 'pin', profile: PHONE_BOT, pin: false });
    expect(browserMenuAction(tab(profiled(PHONE_BOT)), ids.resetProfile)).toEqual({ kind: 'clear-profile' });
    expect(browserMenuAction(tab(null, { ...DEFAULT_TAB_OVERRIDES, cssDisabled: true }), ids.resetOverrides)).toEqual({ kind: 'set-overrides', overrides: DEFAULT_TAB_OVERRIDES });
  });

  test('override-items-set-tab-overrides', () => {
    const london = GEOLOCATION_PRESETS.find((preset) => preset.id === 'london')!.geolocation;
    expect(browserMenuAction(tab(), ids.cssDisabled)).toEqual({ kind: 'set-overrides', overrides: { ...DEFAULT_TAB_OVERRIDES, cssDisabled: true } });
    expect(browserMenuAction(tab(null, { ...DEFAULT_TAB_OVERRIDES, cookiesDisabled: true }), ids.cookiesDisabled)).toEqual({ kind: 'set-overrides', overrides: DEFAULT_TAB_OVERRIDES });
    expect(browserMenuAction(tab(null, { ...DEFAULT_TAB_OVERRIDES, cssDisabled: true }), ids.locationOption.london)).toEqual({ kind: 'set-overrides', overrides: { cssDisabled: true, cookiesDisabled: false, geolocation: london } });
    expect(browserMenuAction(tab(null, { ...DEFAULT_TAB_OVERRIDES, geolocation: london }), ids.locationOption.own)).toEqual({ kind: 'set-overrides', overrides: DEFAULT_TAB_OVERRIDES });
    // The value already set sends nothing.
    expect(browserMenuAction(tab(null, { ...DEFAULT_TAB_OVERRIDES, geolocation: london }), ids.locationOption.london)).toEqual({ kind: 'none' });
    expect(browserMenuAction(tab(), ids.locationOption.own)).toEqual({ kind: 'none' });
  });

  test('custom-items-ask-for-a-field-and-edit-nothing', () => {
    expect(browserMenuAction(tab(profiled(PHONE_BOT)), BROWSER_MENU_CUSTOM_ITEMS['user-agent'])).toEqual({ kind: 'custom', custom: 'user-agent' });
    expect(browserMenuAction(tab(), BROWSER_MENU_CUSTOM_ITEMS.location)).toEqual({ kind: 'custom', custom: 'location' });
  });

  test('headings-and-parents-ask-for-nothing', () => {
    for (const id of [ids.renderAsHeading, ids.tabOnlyHeading, ids.device, ids.userAgent, ids.network, ids.location] as const) expect(browserMenuAction(tab(), id), id).toEqual({ kind: 'none' });
  });
});

describe('the Browser menu in the controller', () => {
  test('menu-state-projects-the-active-tab', async () => {
    // An empty tab: no web page.
    expect(controller.browserMenuState()).toEqual({ windowPresent: true, tab: { id: activeId(), renderProfile: null, tabOverrides: DEFAULT_TAB_OVERRIDES, fullscreen: null, webPage: false } });
    const { id } = await openAt('https://a.example/');
    expect(controller.setRenderProfile(id, PHONE_BOT)).toBe(true);
    const state = controller.browserMenuState();
    expect(state.tab).toMatchObject({ id, webPage: true, fullscreen: null, renderProfile: { profile: PHONE_BOT, pinned: false } });
    expect(state.tab!.renderProfile).toEqual(tabState(id).renderProfile);
    win.emit('closed');
    expect(controller.browserMenuState().windowPresent).toBe(false);
  });

  test('profile-items-edit-through-edit-render-profile (in the controller)', async () => {
    const { id } = await openAt('https://a.example/');
    expect(choose(id, ids.quick['googlebot-smartphone'])).toBe(true);
    expect(tabState(id).renderProfile).toMatchObject({ profile: PHONE_BOT, source: 'tab' });
    expect(choose(id, ids.deviceOption.desktop)).toBe(true);
    expect(tabState(id).renderProfile!.profile).toEqual({ ...PHONE_BOT, device: 'desktop' });
    expect(choose(id, ids.networkOption['fast-3g'])).toBe(true);
    expect(choose(id, ids.cacheDisabled)).toBe(true);
    expect(tabState(id).renderProfile!.profile).toEqual({ ...PHONE_BOT, device: 'desktop', network: 'fast-3g', cacheDisabled: true });
    // Choosing the value already in effect sends nothing.
    const version = controller.getState().version;
    expect(choose(id, ids.networkOption['fast-3g'])).toBe(false);
    expect(controller.getState().version).toBe(version);
    // No site pin was ever written.
    expect(pins.get('https://a.example')).toBeNull();
  });

  test('ticked-quick-profile-is-a-no-op (in the controller)', async () => {
    const { id } = await openAt('https://a.example/');
    choose(id, ids.quick['googlebot-smartphone']);
    const version = controller.getState().version;
    expect(choose(id, ids.quick['googlebot-smartphone'])).toBe(false);
    expect(controller.getState().version).toBe(version);
    expect(browserMenuItems(browserMenuModel(controller.browserMenuState())).find((item) => item.id === ids.quick['googlebot-smartphone'])!.checked).toBe(true);
  });

  test('edit-on-a-pinned-site-leaves-the-stored-pin', async () => {
    const { id } = await openAt('https://a.example/');
    choose(id, ids.quick['googlebot-smartphone']);
    expect(choose(id, ids.pin)).toBe(true);
    expect(pins.get('https://a.example')).toEqual(PHONE_BOT);
    expect(tabState(id).renderProfile).toMatchObject({ source: 'site', pinned: true });
    // An edit: the tab gets its own profile; the stored pin stays; Pin reads unticked.
    expect(choose(id, ids.javascriptDisabled)).toBe(true);
    expect(pins.get('https://a.example')).toEqual(PHONE_BOT);
    expect(tabState(id).renderProfile).toMatchObject({ profile: { ...PHONE_BOT, javascriptDisabled: true }, source: 'tab', pinned: false });
    expect(browserMenuItems(browserMenuModel(controller.browserMenuState())).find((item) => item.id === ids.pin)!.checked).toBe(false);
    // Ticking Pin again pins the edited profile.
    expect(choose(id, ids.pin)).toBe(true);
    expect(pins.get('https://a.example')).toEqual({ ...PHONE_BOT, javascriptDisabled: true });
    expect(tabState(id).renderProfile).toMatchObject({ pinned: true });
  });

  test('pin-ticks-and-unticks', async () => {
    const { id } = await openAt('https://a.example/');
    choose(id, ids.quick['googlebot-desktop']);
    expect(choose(id, ids.pin)).toBe(true);
    expect(tabState(id).renderProfile!.pinned).toBe(true);
    expect(choose(id, ids.pin)).toBe(true);
    expect(pins.get('https://a.example')).toBeNull();
    expect(tabState(id).renderProfile).toMatchObject({ pinned: false, source: 'tab' });
  });

  test('unticking-the-last-field-reloads-at-once', async () => {
    const { id, contents } = await openAt('https://a.example/');
    choose(id, ids.javascriptDisabled);
    // The page loads under it, so the profile is on the page.
    navigateTo(contents, 'https://a.example/');
    expect(tabState(id).renderProfile!.needsReload).toBe(false);
    contents.reload.mockClear();
    expect(choose(id, ids.javascriptDisabled)).toBe(true);
    expect(tabState(id).renderProfile).toBeNull();
    expect(contents.reload).toHaveBeenCalledOnce();
    // Other edits show "Reload to apply" instead.
    choose(id, ids.cacheDisabled);
    expect(contents.reload).toHaveBeenCalledOnce();
    expect(tabState(id).renderProfile!.needsReload).toBe(true);
  });

  test('reset-render-profile-clears', async () => {
    const { id } = await openAt('https://a.example/');
    choose(id, ids.quick['mobile-slow']);
    choose(id, ids.pin);
    choose(id, ids.cssDisabled);
    expect(choose(id, ids.resetProfile)).toBe(true);
    expect(tabState(id).renderProfile).toBeNull();
    expect(pins.get('https://a.example')).toBeNull();
    // Overrides stay: there is no combined reset.
    expect(tabState(id).tabOverrides.cssDisabled).toBe(true);
    // Now disabled: a click does nothing.
    expect(choose(id, ids.resetProfile)).toBe(false);
  });

  test('override-items-set-tab-overrides (in the controller)', async () => {
    const { id } = await openAt('https://a.example/');
    const tokyo = GEOLOCATION_PRESETS.find((preset) => preset.id === 'tokyo')!.geolocation;
    expect(choose(id, ids.cssDisabled)).toBe(true);
    expect(choose(id, ids.locationOption.tokyo)).toBe(true);
    expect(tabState(id).tabOverrides).toEqual({ cssDisabled: true, cookiesDisabled: false, geolocation: tokyo });
    expect(choose(id, ids.locationOption.own)).toBe(true);
    expect(tabState(id).tabOverrides).toEqual({ cssDisabled: true, cookiesDisabled: false, geolocation: null });
    expect(tabState(id).renderProfile).toBeNull();
  });

  test('reset-tab-overrides-sends-the-defaults', async () => {
    const { id } = await openAt('https://a.example/');
    choose(id, ids.cssDisabled);
    choose(id, ids.locationOption.berlin);
    choose(id, ids.quick['googlebot-desktop']);
    expect(choose(id, ids.resetOverrides)).toBe(true);
    expect(tabState(id).tabOverrides).toEqual(DEFAULT_TAB_OVERRIDES);
    expect(tabState(id).renderProfile).not.toBeNull();
    expect(choose(id, ids.resetOverrides)).toBe(false);
  });

  test('custom-item-focuses-the-chrome-and-publishes-a-request', async () => {
    const { id, contents } = await openAt('https://a.example/');
    expect(controller.getState().renderCustomRequest).toBeUndefined();
    win.webContents.focus.mockClear();
    contents.focus.mockClear();
    const version = controller.getState().version;
    expect(choose(id, BROWSER_MENU_CUSTOM_ITEMS['user-agent'])).toBe(true);
    expect(win.webContents.focus).toHaveBeenCalledOnce();
    expect(contents.focus).not.toHaveBeenCalled();
    expect(controller.getState().renderCustomRequest).toEqual({ kind: 'user-agent', tabId: id, seq: 1 });
    expect(controller.getState().version).toBeGreaterThan(version);
    expect(BrowserStateSchema.parse(controller.getState())).toEqual(controller.getState());
    expect(choose(id, BROWSER_MENU_CUSTOM_ITEMS.location)).toBe(true);
    expect(controller.getState().renderCustomRequest).toEqual({ kind: 'location', tabId: id, seq: 2 });
    // Nothing was edited.
    expect(tabState(id).renderProfile).toBeNull();
    expect(tabState(id).tabOverrides).toEqual(DEFAULT_TAB_OVERRIDES);
  });

  test('items-act-only-on-their-tab', async () => {
    const first = await openAt('https://a.example/');
    controller.newTab();
    const second = await openAt('https://b.example/');
    // A model built for the first tab, clicked after the switch: nothing.
    expect(choose(first.id, ids.cssDisabled)).toBe(false);
    expect(choose(first.id, BROWSER_MENU_CUSTOM_ITEMS.location)).toBe(false);
    expect(choose(null, ids.cssDisabled)).toBe(false);
    expect(choose(999, ids.cssDisabled)).toBe(false);
    expect(tabState(first.id).tabOverrides).toEqual(DEFAULT_TAB_OVERRIDES);
    expect(controller.getState().renderCustomRequest).toBeUndefined();
    expect(choose(second.id, ids.cssDisabled)).toBe(true);
    expect(tabState(second.id).tabOverrides.cssDisabled).toBe(true);
  });

  test('disabled-items-do-nothing', async () => {
    // An empty tab: Pin is disabled (no web page), Reset Render Profile too (no profile).
    const empty = activeId();
    expect(choose(empty, ids.pin)).toBe(false);
    expect(choose(empty, ids.resetProfile)).toBe(false);
    // Headings and parents never act.
    expect(choose(empty, ids.renderAsHeading)).toBe(false);
    expect(choose(empty, ids.device)).toBe(false);
    // In HTML fullscreen every item is disabled.
    const { id, contents } = await openAt('https://a.example/');
    win.fullScreen = true;
    contents.emit('enter-html-full-screen');
    expect(tabState(id).fullscreen).not.toBeNull();
    expect(choose(id, ids.cssDisabled)).toBe(false);
    // Without a window, too.
    win.emit('closed');
    expect(choose(activeId(), ids.cssDisabled)).toBe(false);
  });

  test('forget-pins-publishes-a-state-change', async () => {
    const { id } = await openAt('https://a.example/');
    choose(id, ids.quick['googlebot-smartphone']);
    choose(id, ids.pin);
    expect(tabState(id).renderProfile).toMatchObject({ pinned: true, source: 'site' });
    const listener = vi.fn();
    controller.onStateChange(listener);
    const version = controller.getState().version;
    controller.forgetRenderProfilePins();
    expect(listener).toHaveBeenCalled();
    expect(controller.getState().version).toBeGreaterThan(version);
    // Pin follows at once; the profile in effect stays until the tab navigates.
    expect(tabState(id).renderProfile).toMatchObject({ profile: PHONE_BOT, pinned: false });
    expect(browserMenuItems(browserMenuModel(controller.browserMenuState())).find((item) => item.id === ids.pin)!.checked).toBe(false);
  });
});

describe('the popup (browser.popupRenderMenu)', () => {
  const lastPopup = () => {
    const popup = popups.at(-1);
    if (!popup) throw new Error('no popup was built');
    return popup;
  };
  const labelOf = (popup: FakePopup, id: string) => popup.template.find((entry) => entry.id === id)?.label;

  test('popup-clamps-the-point-and-builds-a-fresh-menu', async () => {
    const { id } = await openAt('https://a.example/');
    choose(id, ids.quick['googlebot-smartphone']);
    win.size = [900, 600];
    const pending = controller.popupRenderMenu({ x: 120.6, y: 96.4 });
    const popup = lastPopup();
    expect(popup.opened).toMatchObject({ window: win, x: 121, y: 96 });
    // The popup's labels carry the values; the template is the model's, fresh.
    expect(labelOf(popup, ids.device)).toBe(`Device: ${deviceLabel('phone')}`);
    expect(labelOf(popup, ids.location)).toBe('Location: Your own');
    expect(popup.template.find((entry) => entry.id === ids.quick['googlebot-smartphone'])!.checked).toBe(true);
    popup.opened!.callback();
    await expect(pending).resolves.toEqual({ custom: false });
    // Clamped to the content size; a new menu each time.
    const again = controller.popupRenderMenu({ x: 5000, y: 99_999 });
    expect(lastPopup()).not.toBe(popup);
    expect(lastPopup().opened).toMatchObject({ x: 900, y: 600 });
    lastPopup().opened!.callback();
    await expect(again).resolves.toEqual({ custom: false });
  });

  test('popup-uses-popup-labels-and-acts-on-its-tab', async () => {
    const { id } = await openAt('https://a.example/');
    const pending = controller.popupRenderMenu({ x: 10, y: 10 });
    const popup = lastPopup();
    popup.click(ids.deviceOption.tablet);
    popup.opened!.callback();
    await expect(pending).resolves.toEqual({ custom: false });
    expect(tabState(id).renderProfile!.profile.device).toBe('tablet');
  });

  test('popup-resolves-custom-after-a-late-click', async () => {
    const { id } = await openAt('https://a.example/');
    const pending = controller.popupRenderMenu({ x: 10, y: 10 });
    const popup = lastPopup();
    // The callback first, then (same task) the Custom… click, as some platforms deliver them.
    popup.opened!.callback();
    popup.click(BROWSER_MENU_CUSTOM_ITEMS['user-agent']);
    await expect(pending).resolves.toEqual({ custom: true });
    expect(controller.getState().renderCustomRequest).toEqual({ kind: 'user-agent', tabId: id, seq: 1 });
    // The click first: also custom.
    const next = controller.popupRenderMenu({ x: 10, y: 10 });
    lastPopup().click(BROWSER_MENU_CUSTOM_ITEMS.location);
    lastPopup().opened!.callback();
    await expect(next).resolves.toEqual({ custom: true });
    // Any other item, or none: not custom.
    const plain = controller.popupRenderMenu({ x: 10, y: 10 });
    lastPopup().opened!.callback();
    lastPopup().click(ids.cssDisabled);
    await expect(plain).resolves.toEqual({ custom: false });
  });

  test('popup-call-while-open-resolves-false', async () => {
    await openAt('https://a.example/');
    const first = controller.popupRenderMenu({ x: 10, y: 10 });
    expect(popups).toHaveLength(1);
    await expect(controller.popupRenderMenu({ x: 20, y: 20 })).resolves.toEqual({ custom: false });
    expect(popups).toHaveLength(1);
    lastPopup().opened!.callback();
    await expect(first).resolves.toEqual({ custom: false });
    // Closed: the next call opens again.
    const second = controller.popupRenderMenu({ x: 20, y: 20 });
    expect(popups).toHaveLength(2);
    lastPopup().opened!.callback();
    await second;
  });

  test('popup-settles-on-a-throw', async () => {
    const throwing = createBrowserController({
      createView: () => new FakeTabView() as unknown as TabView,
      platform: 'linux',
      renderMenu: {
        build: () => ({
          popup: () => {
            throw new Error('no native menu');
          },
          closePopup: vi.fn(),
        }),
      },
    });
    throwing.attach(new FakeHostWindow() as unknown as HostWindow);
    await expect(throwing.popupRenderMenu({ x: 1, y: 1 })).resolves.toEqual({ custom: false });
    // The open flag was cleared: a second call tries again (and settles again).
    await expect(throwing.popupRenderMenu({ x: 1, y: 1 })).resolves.toEqual({ custom: false });
  });

  test('popup-closes-on-tab-change-fullscreen-and-window-close', async () => {
    const first = await openAt('https://a.example/');
    controller.newTab();
    const second = await openAt('https://b.example/');
    // A tab change.
    let pending = controller.popupRenderMenu({ x: 10, y: 10 });
    let popup = lastPopup();
    controller.activateTab(first.id);
    expect(popup.closePopup).toHaveBeenCalledWith(win);
    await expect(pending).resolves.toEqual({ custom: false });
    // A late click on its items does nothing (the tab is no longer active).
    popup.click(ids.cssDisabled);
    expect(tabState(second.id).tabOverrides.cssDisabled).toBe(false);
    // HTML fullscreen.
    pending = controller.popupRenderMenu({ x: 10, y: 10 });
    popup = lastPopup();
    win.fullScreen = true;
    first.contents.emit('enter-html-full-screen');
    expect(popup.closePopup).toHaveBeenCalled();
    await expect(pending).resolves.toEqual({ custom: false });
    // ... and no popup opens while fullscreen lasts.
    await expect(controller.popupRenderMenu({ x: 10, y: 10 })).resolves.toEqual({ custom: false });
    expect(lastPopup()).toBe(popup);
    first.contents.emit('leave-html-full-screen');
    await settle();
    // The window closing.
    pending = controller.popupRenderMenu({ x: 10, y: 10 });
    popup = lastPopup();
    win.emit('close');
    win.emit('closed');
    expect(popup.closePopup).toHaveBeenCalled();
    await expect(pending).resolves.toEqual({ custom: false });
  });

  test('popup-refused-without-a-usable-tab', async () => {
    const plain = createBrowserController({ createView: () => new FakeTabView() as unknown as TabView, platform: 'linux' });
    plain.attach(new FakeHostWindow() as unknown as HostWindow);
    // No native menu factory: nothing opens.
    await expect(plain.popupRenderMenu({ x: 1, y: 1 })).resolves.toEqual({ custom: false });
    // No window.
    win.emit('closed');
    await expect(controller.popupRenderMenu({ x: 1, y: 1 })).resolves.toEqual({ custom: false });
    expect(popups).toHaveLength(0);
  });
});
