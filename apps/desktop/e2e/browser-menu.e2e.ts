// Specs: specs/browser-menu.spec.ts (BROWSER_MENU_IDS, BROWSER_MENU_CUSTOM_ITEMS, BROWSER_MENU_LABELS, popupParentLabel),
// specs/browser.spec.ts (BrowserState.renderCustomRequest, browser.popupRenderMenu)
// Acceptance: specs/browser-menu.feature.md (Keeping the application menu true: menu-items-follow-the-page; The popup:
// popup-opens-at-the-point-with-fresh-labels). The early gate of the plan's D5: run on Linux, macOS and Windows in CI.
// Native menus cannot be driven by a pointer here: items are clicked by id in main (`MenuItem.click()`, which flips
// `checked` as a real click does), and the popup's `Menu.prototype.popup` is replaced by a spy that answers at once.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import type { BrowserState, PopupRenderMenuResult } from '@app/specs/browser.spec';
import { BROWSER_MENU_CUSTOM_ITEMS, BROWSER_MENU_IDS, BROWSER_MENU_LABELS, popupParentLabel } from '@app/specs/browser-menu.spec';
import { deviceLabel, NETWORK_LABELS, USER_AGENT_LABELS } from '@app/specs/render-profile.spec';
import { closeApp, launchApp } from './harness';
import { chromeHelpers } from './helpers';

const ids = BROWSER_MENU_IDS;

/** Each page request's path and `User-Agent`, in order. */
const requests: { path: string; userAgent: string }[] = [];
let server: Server;
let origin: string;
let app: ElectronApplication;
let page: Page;
const h = chromeHelpers(
  () => app,
  () => page,
);

function route(request: IncomingMessage, response: ServerResponse): void {
  const url = new URL(request.url ?? '/', 'http://x');
  if (url.pathname === '/favicon.ico') return void response.writeHead(404).end();
  requests.push({ path: url.pathname, userAgent: String(request.headers['user-agent'] ?? '') });
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Menu ${url.pathname}</title></head><body><h1>${url.pathname}</h1></body></html>`);
}

test.beforeAll(async () => {
  server = createServer(route);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test.beforeEach(async () => {
  requests.length = 0;
  ({ app, page } = await launchApp());
});

test.afterEach(async () => {
  await closeApp(app);
});

/** The browser state as the chrome reads it (`browser.watch`, answered at once with the current state). */
async function browserState(): Promise<BrowserState> {
  const envelope = (await page.evaluate(() =>
    (window as unknown as { frostIpc: { invoke(envelope: unknown): Promise<unknown> } }).frostIpc.invoke({ type: 'query', path: 'browser.watch', input: { sinceVersion: 0 } }),
  )) as { result?: { data: BrowserState } };
  if (!envelope.result) throw new Error(`browser.watch failed: ${JSON.stringify(envelope)}`);
  return envelope.result.data;
}

/** `browser.popupRenderMenu` from the chrome, as the render control will call it. */
async function popupFromChrome(at: { x: number; y: number }): Promise<PopupRenderMenuResult> {
  const envelope = (await page.evaluate(
    (input) => (window as unknown as { frostIpc: { invoke(envelope: unknown): Promise<unknown> } }).frostIpc.invoke({ type: 'mutation', path: 'browser.popupRenderMenu', input }),
    at,
  )) as { result?: { data: PopupRenderMenuResult } };
  if (!envelope.result) throw new Error(`browser.popupRenderMenu failed: ${JSON.stringify(envelope)}`);
  return envelope.result.data;
}

/** An application-menu item's `checked` and `enabled`, as main holds them. */
const item = (id: string): Promise<{ checked: boolean; enabled: boolean }> =>
  app.evaluate(({ Menu }, id) => {
    const found = Menu.getApplicationMenu()?.getMenuItemById(id);
    if (!found) throw new Error(`no menu item ${id}`);
    return { checked: found.checked, enabled: found.enabled };
  }, id);

/** The checked items of an application-menu submenu, by id. */
const checkedIn = (parent: string): Promise<string[]> =>
  app.evaluate(({ Menu }, parent) => {
    const found = Menu.getApplicationMenu()?.getMenuItemById(parent);
    if (!found?.submenu) throw new Error(`no submenu ${parent}`);
    return found.submenu.items.filter((entry) => entry.checked).map((entry) => entry.id);
  }, parent);

/** Clicks an item by id and reads its `checked` in the same main-process task: the native flip, before any sync. */
const clickAndReadFlip = (id: string, parent: string): Promise<string[]> =>
  app.evaluate(
    ({ Menu }, { id, parent }) => {
      const menu = Menu.getApplicationMenu()!;
      menu.getMenuItemById(id)!.click();
      return menu.getMenuItemById(parent)!.submenu!.items.filter((entry) => entry.checked).map((entry) => entry.id);
    },
    { id, parent },
  );

/** The active tab's state. */
async function activeTabState() {
  const state = await browserState();
  return state.tabs.find((tab) => tab.id === state.activeTabId)!;
}

/** Opens `path` on the loopback site (`base`: another origin of it) in the active tab and waits for it to load. */
async function openPage(path: string, base = origin): Promise<number> {
  await h.go(`${base}${path}`);
  await expect.poll(async () => (await activeTabState()).url).toBe(`${base}${path}`);
  await expect.poll(async () => (await activeTabState()).loading).toBe(false);
  return (await browserState()).activeTabId!;
}

test('menu-items-follow-the-page', async () => {
  // Before any page: an empty tab. Profile items are enabled, Pin (no web page) and the resets are not.
  await expect.poll(() => item(ids.cacheDisabled)).toEqual({ checked: false, enabled: true });
  expect(await item(ids.pin)).toEqual({ checked: false, enabled: false });
  expect(await item(ids.resetProfile)).toEqual({ checked: false, enabled: false });
  expect(await item(ids.renderAsHeading)).toMatchObject({ enabled: false });

  const first = await openPage('/one');
  // A quick profile: its tick, the radio groups and the page follow.
  await h.menu(ids.quick['googlebot-smartphone']);
  await expect.poll(() => item(ids.quick['googlebot-smartphone'])).toEqual({ checked: true, enabled: true });
  await expect.poll(() => checkedIn(ids.device)).toEqual([ids.deviceOption.phone]);
  expect(await checkedIn(ids.userAgent)).toEqual([ids.userAgentOption['googlebot-smartphone']]);
  expect(await checkedIn(ids.network)).toEqual([ids.networkOption.none]);
  expect(await item(ids.pin)).toEqual({ checked: false, enabled: true });
  expect(await item(ids.resetProfile)).toMatchObject({ enabled: true });
  expect((await activeTabState()).renderProfile).toMatchObject({ profile: { device: 'phone', userAgent: 'googlebot-smartphone' }, source: 'tab' });
  requests.length = 0;
  await h.menu('reload');
  await expect.poll(() => requests.find((request) => request.path === '/one')?.userAgent ?? '').toContain('Googlebot');

  // Radio groups both ways: Device A → B → A (and the quick tick goes and comes back with it).
  await h.menu(ids.deviceOption.desktop);
  await expect.poll(() => checkedIn(ids.device)).toEqual([ids.deviceOption.desktop]);
  await expect.poll(() => item(ids.quick['googlebot-smartphone'])).toMatchObject({ checked: false });
  await h.menu(ids.deviceOption.phone);
  await expect.poll(() => checkedIn(ids.device)).toEqual([ids.deviceOption.phone]);
  await expect.poll(() => item(ids.quick['googlebot-smartphone'])).toMatchObject({ checked: true });
  // Network A → B → A.
  await h.menu(ids.networkOption['fast-3g']);
  await expect.poll(() => checkedIn(ids.network)).toEqual([ids.networkOption['fast-3g']]);
  await h.menu(ids.networkOption.none);
  await expect.poll(() => checkedIn(ids.network)).toEqual([ids.networkOption.none]);
  // The native menu can tick before the previous network change has reached the page.
  await expect.poll(async () => (await activeTabState()).renderProfile).toMatchObject({ status: 'active', profile: { network: 'none' } });

  // A refused action: the ticked quick profile chosen again. The native click unticks it; nothing is sent; the sync re-ticks it.
  // The last choice may still be applying: the profile to compare with is the settled one.
  await expect.poll(async () => (await activeTabState()).renderProfile?.status).not.toBe('applying');
  const before = (await activeTabState()).renderProfile;
  const flipped = await app.evaluate(({ Menu }, id) => {
    const found = Menu.getApplicationMenu()!.getMenuItemById(id)!;
    found.click();
    return found.checked;
  }, ids.quick['googlebot-smartphone']);
  expect(flipped).toBe(false);
  await expect.poll(() => item(ids.quick['googlebot-smartphone'])).toMatchObject({ checked: true });
  expect((await activeTabState()).renderProfile).toEqual(before);

  // A cancelled Custom…: the native click ticks Custom; main asks the chrome for the field; the sync puts the tick back.
  expect(await clickAndReadFlip(BROWSER_MENU_CUSTOM_ITEMS['user-agent'], ids.userAgent)).toEqual([ids.userAgentOption.custom]);
  await expect.poll(() => checkedIn(ids.userAgent)).toEqual([ids.userAgentOption['googlebot-smartphone']]);
  expect((await browserState()).renderCustomRequest).toEqual({ kind: 'user-agent', tabId: first, seq: 1 });
  expect(await clickAndReadFlip(BROWSER_MENU_CUSTOM_ITEMS.location, ids.location)).toEqual([ids.locationOption.custom]);
  await expect.poll(() => checkedIn(ids.location)).toEqual([ids.locationOption.own]);
  expect((await browserState()).renderCustomRequest).toEqual({ kind: 'location', tabId: first, seq: 2 });

  // This tab only: a checkbox, a location preset, and the reset, both ways.
  await h.menu(ids.cssDisabled);
  await expect.poll(() => item(ids.cssDisabled)).toEqual({ checked: true, enabled: true });
  await expect.poll(() => item(ids.resetOverrides)).toMatchObject({ enabled: true });
  await h.menu(ids.locationOption.london);
  await expect.poll(() => checkedIn(ids.location)).toEqual([ids.locationOption.london]);
  await h.menu(ids.resetOverrides);
  await expect.poll(() => item(ids.cssDisabled)).toEqual({ checked: false, enabled: true });
  await expect.poll(() => checkedIn(ids.location)).toEqual([ids.locationOption.own]);
  expect(await item(ids.resetOverrides)).toMatchObject({ enabled: false });

  // Pin, then an edit: the stored pin stays, Pin reads unticked.
  await h.menu(ids.pin);
  await expect.poll(() => item(ids.pin)).toEqual({ checked: true, enabled: true });
  expect((await activeTabState()).renderProfile).toMatchObject({ pinned: true, source: 'site' });
  await h.menu(ids.cacheDisabled);
  await expect.poll(() => item(ids.pin)).toEqual({ checked: false, enabled: true });
  expect(await item(ids.cacheDisabled)).toMatchObject({ checked: true });
  expect((await activeTabState()).renderProfile).toMatchObject({ pinned: false, source: 'tab' });

  // A tab switch between tabs with different values, and back.
  await h.menu('new-tab');
  await expect.poll(async () => (await browserState()).activeTabId).not.toBe(first);
  // Another site (the first one's pin would apply on its own origin).
  const second = await openPage('/two', origin.replace('127.0.0.1', 'localhost'));
  await expect.poll(() => checkedIn(ids.device)).toEqual([ids.deviceOption.none]);
  expect(await checkedIn(ids.userAgent)).toEqual([ids.userAgentOption.browser]);
  expect(await item(ids.cacheDisabled)).toMatchObject({ checked: false });
  expect(await item(ids.pin)).toEqual({ checked: false, enabled: false });
  // Items now act on the second tab only.
  await h.menu(ids.deviceOption.tablet);
  await expect.poll(() => checkedIn(ids.device)).toEqual([ids.deviceOption.tablet]);
  expect((await browserState()).tabs.find((tab) => tab.id === second)!.renderProfile).toMatchObject({ profile: { device: 'tablet' } });
  expect((await browserState()).tabs.find((tab) => tab.id === first)!.renderProfile).toMatchObject({ profile: { device: 'phone', cacheDisabled: true } });
  await h.menu('previous-tab');
  await expect.poll(() => checkedIn(ids.device)).toEqual([ids.deviceOption.phone]);
  expect(await item(ids.cacheDisabled)).toMatchObject({ checked: true });
  await h.menu('next-tab');
  await expect.poll(() => checkedIn(ids.device)).toEqual([ids.deviceOption.tablet]);

  // Reset Render Profile: back to the defaults, Pin and the reset disabled again.
  await h.menu(ids.resetProfile);
  await expect.poll(() => checkedIn(ids.device)).toEqual([ids.deviceOption.none]);
  expect(await item(ids.resetProfile)).toMatchObject({ enabled: false });
  expect(await item(ids.pin)).toEqual({ checked: false, enabled: false });

  // A refused click on a disabled item (Pin with no profile): the native flip is put back, nothing changes.
  await app.evaluate(({ Menu }, id) => Menu.getApplicationMenu()!.getMenuItemById(id)!.click(), ids.pin);
  await expect.poll(() => item(ids.pin)).toEqual({ checked: false, enabled: false });
  expect((await activeTabState()).renderProfile).toBeNull();
});

test('popup-opens-at-the-point-with-fresh-labels', async () => {
  const tabId = await openPage('/popup');
  await h.menu(ids.quick['googlebot-desktop']);
  await expect.poll(() => item(ids.quick['googlebot-desktop'])).toMatchObject({ checked: true });

  // The spy: records the call and the fresh menu's labels; then dismisses it, or chooses an item after the callback.
  await app.evaluate(({ Menu }) => {
    const spy = globalThis as unknown as { __browserMenuPopups: unknown[]; __browserMenuChoose: string | null; __browserMenuPopup: typeof Menu.prototype.popup };
    spy.__browserMenuPopups = [];
    spy.__browserMenuChoose = null;
    spy.__browserMenuPopup = Menu.prototype.popup;
    Menu.prototype.popup = function popup(this: Electron.Menu, options?: Electron.PopupOptions) {
      const parents = this.items.filter((entry) => entry.submenu).map((entry) => entry.label);
      spy.__browserMenuPopups.push({ x: options?.x, y: options?.y, window: options?.window !== undefined, labels: this.items.map((entry) => entry.label), parents, isApplicationMenu: this === Menu.getApplicationMenu() });
      const choose = spy.__browserMenuChoose;
      setTimeout(() => {
        options?.callback?.();
        // Some platforms deliver the click after the callback: do the same.
        if (choose !== null) this.getMenuItemById(choose)?.click();
      }, 10);
    };
  });
  try {
    const popups = () => app.evaluate(() => structuredClone((globalThis as unknown as { __browserMenuPopups: { x: number; y: number; window: boolean; labels: string[]; parents: string[]; isApplicationMenu: boolean }[] }).__browserMenuPopups));

    // Dismissed: not custom. The point is rounded, the menu fresh, its parents carry the values.
    expect(await popupFromChrome({ x: 120.6, y: 96.4 })).toEqual({ custom: false });
    let [opened] = await popups();
    expect(opened).toMatchObject({ x: 121, y: 96, window: true, isApplicationMenu: false });
    expect(opened!.parents).toEqual([
      popupParentLabel(BROWSER_MENU_LABELS.device, deviceLabel('desktop')),
      popupParentLabel(BROWSER_MENU_LABELS.userAgent, USER_AGENT_LABELS['googlebot-desktop']),
      popupParentLabel(BROWSER_MENU_LABELS.network, NETWORK_LABELS.none),
      popupParentLabel(BROWSER_MENU_LABELS.location, BROWSER_MENU_LABELS.locationOwn),
    ]);
    expect(opened!.labels).toContain(BROWSER_MENU_LABELS.resetOverrides);

    // Clamped to the window's content size.
    expect(await popupFromChrome({ x: 99_999, y: 99_999 })).toEqual({ custom: false });
    opened = (await popups()).at(-1);
    const size = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getContentSize());
    expect(opened).toMatchObject({ x: size[0], y: size[1] });

    // A plain item chosen: it acts, and the answer is not custom.
    await app.evaluate((_electron, id) => void ((globalThis as unknown as { __browserMenuChoose: string | null }).__browserMenuChoose = id), ids.networkOption['slow-3g']);
    expect(await popupFromChrome({ x: 10, y: 10 })).toEqual({ custom: false });
    await expect.poll(async () => (await activeTabState()).renderProfile?.profile.network).toBe('slow-3g');
    // The application menu follows the popup's edit.
    await expect.poll(() => checkedIn(ids.network)).toEqual([ids.networkOption['slow-3g']]);
    // Its labels were built fresh: the next popup shows the new value.
    await app.evaluate(() => void ((globalThis as unknown as { __browserMenuChoose: string | null }).__browserMenuChoose = null));
    await popupFromChrome({ x: 10, y: 10 });
    expect((await popups()).at(-1)!.parents[2]).toBe(popupParentLabel(BROWSER_MENU_LABELS.network, NETWORK_LABELS['slow-3g']));

    // Custom… chosen, its click after the callback: custom, and the request names the tab.
    await app.evaluate((_electron, id) => void ((globalThis as unknown as { __browserMenuChoose: string | null }).__browserMenuChoose = id), BROWSER_MENU_CUSTOM_ITEMS.location);
    expect(await popupFromChrome({ x: 10, y: 10 })).toEqual({ custom: true });
    expect((await browserState()).renderCustomRequest).toEqual({ kind: 'location', tabId, seq: 1 });
    // Nothing was edited, and the application menu still shows the old location.
    expect((await activeTabState()).tabOverrides.geolocation).toBeNull();
    await expect.poll(() => checkedIn(ids.location)).toEqual([ids.locationOption.own]);
  } finally {
    await app.evaluate(({ Menu }) => {
      Menu.prototype.popup = (globalThis as unknown as { __browserMenuPopup: typeof Menu.prototype.popup }).__browserMenuPopup;
    });
  }
});
