import type { MenuItemConstructorOptions } from 'electron';
import { BROWSER_MENU_IDS, BROWSER_MENU_LABELS, browserMenuItems, browserMenuModel, type BrowserMenuItem, type BrowserMenuItemId, type BrowserMenuModel, type BrowserMenuState } from '@app/specs/browser-menu.spec';

// The Browser menu as native menus (spec `browser-menu.feature.md`): `browserMenuModel` drawn as a
// menu template (the application menu's "Browser" menu, and the popup the controller builds fresh on
// every open), and the in-place sync that keeps the once-installed application menu true to the
// model. Only Electron *types* are imported: the controller uses the template too, under Vitest.

export interface BrowserMenuTemplateOptions {
  /** The popup's labels (the value on the submenu parents) instead of the application menu's static ones. */
  readonly popup: boolean;
  /** An item was chosen: the model item it was drawn from. The window Electron passes is never read. */
  readonly click: (item: BrowserMenuItem) => void;
}

/**
 * The model's items as a menu template: headings are disabled plain items, each after a separator but
 * the first; checkbox and radio items carry the model's `checked`; every item its `enabled`; no
 * accelerators. Each submenu holds one radio group (Electron groups adjacent radio items).
 */
export function browserMenuTemplate(model: BrowserMenuModel, options: BrowserMenuTemplateOptions): MenuItemConstructorOptions[] {
  const draw = (item: BrowserMenuItem): MenuItemConstructorOptions => {
    const label = options.popup ? item.popupLabel : item.label;
    switch (item.type) {
      case 'heading':
        return { id: item.id, label, enabled: false };
      case 'submenu':
        return { id: item.id, label, enabled: item.enabled, submenu: (item.submenu ?? []).map(draw) };
      case 'checkbox':
      case 'radio':
        return { id: item.id, label, type: item.type, checked: item.checked, enabled: item.enabled, click: () => options.click(item) };
      case 'normal':
        return { id: item.id, label, enabled: item.enabled, click: () => options.click(item) };
    }
  };
  let headings = 0;
  return model.items.flatMap((item): MenuItemConstructorOptions[] => {
    const separator = item.type === 'heading' && headings++ > 0;
    return separator ? [{ type: 'separator' }, draw(item)] : [draw(item)];
  });
}

/**
 * The application menu's top-level "Browser" menu, built once (for no window and no tab, so every item
 * starts disabled until the first sync). `click` receives the item's id; what it acts on is the tab the
 * last sync saw (`createBrowserMenuSync`).
 */
export function browserApplicationMenu(click: (id: BrowserMenuItemId) => void): MenuItemConstructorOptions {
  const model = browserMenuModel({ windowPresent: false, tab: null });
  return { id: BROWSER_MENU_IDS.menu, label: BROWSER_MENU_LABELS.menu, submenu: browserMenuTemplate(model, { popup: false, click: (item) => click(item.id) }) };
}

/** What the sync reads and writes on a native menu item. */
export interface SyncedMenuItem {
  enabled: boolean;
  checked: boolean;
}

/**
 * Brings the installed items (found by id) in line with `model`: `enabled` on every item, `checked` on
 * checkbox items both ways, and on radio items only the chosen one, only `true`. (In Electron 45,
 * assigning `checked` to a radio item selects it whatever the value, so writing `false` to the others
 * would leave the last one written selected.) Labels are never touched: Electron does not read them back.
 */
export function syncBrowserMenu(model: BrowserMenuModel, find: (id: BrowserMenuItemId) => SyncedMenuItem | null | undefined): void {
  for (const item of browserMenuItems(model)) {
    const native = find(item.id);
    if (!native) continue;
    if (native.enabled !== item.enabled) native.enabled = item.enabled;
    if (item.type === 'checkbox') {
      if (native.checked !== item.checked) native.checked = item.checked;
    } else if (item.type === 'radio' && item.checked && !native.checked) {
      native.checked = true;
    }
  }
}

export interface BrowserMenuSyncOptions {
  /** The model's input, now (the controller's `browserMenuState`). */
  readonly state: () => BrowserMenuState;
  /** The installed application menu (`Menu.getApplicationMenu()`), or `null`. */
  readonly menu: () => { getMenuItemById(id: string): SyncedMenuItem | null } | null;
  /** Acts on an application-menu click (the controller's `runBrowserMenuItem`). */
  readonly run: (tabId: number | null, id: BrowserMenuItemId) => unknown;
  /** Subscribes to the controller's state changes (`onStateChange`): each one asks for a sync. */
  readonly changes?: (listener: () => void) => unknown;
  /** Runs a task once the current one ends; defaults to `setImmediate`. */
  readonly schedule?: (task: () => void) => void;
}

/** What the sync reads of a window: the event that says it is gone. */
export interface BrowserMenuWindow {
  once(event: 'closed', listener: () => void): unknown;
}

export interface BrowserMenuSync {
  /** Asks for a sync; several requests before it runs make one. */
  request(): void;
  /** Syncs now. */
  syncNow(): void;
  /** The controller took `window` (which publishes no state change): asks for a sync, and for another once the window is gone. */
  attached(window: BrowserMenuWindow): void;
  /** An application-menu click: acts on the tab the last sync saw, then asks for a sync. */
  clicked(id: BrowserMenuItemId): void;
  /** The tab the last sync saw (`null`: none, or no sync yet). */
  tabId(): number | null;
}

/**
 * The application menu's sync loop: main requests a sync on every controller state change, on window
 * attach and close, and after every Browser-menu click; it runs at most once per tick. The menu is
 * never reinstalled.
 */
export function createBrowserMenuSync(options: BrowserMenuSyncOptions): BrowserMenuSync {
  const schedule = options.schedule ?? ((task: () => void) => void setImmediate(task));
  let pending = false;
  let syncedTabId: number | null = null;
  const syncNow = (): void => {
    const model = browserMenuModel(options.state());
    syncedTabId = model.tabId;
    const menu = options.menu();
    if (menu) syncBrowserMenu(model, (id) => menu.getMenuItemById(id));
  };
  const request = (): void => {
    if (pending) return;
    pending = true;
    schedule(() => {
      pending = false;
      syncNow();
    });
  };
  options.changes?.(request);
  return {
    request,
    syncNow,
    attached(window) {
      request();
      window.once('closed', request);
    },
    clicked(id) {
      try {
        options.run(syncedTabId, id);
      } finally {
        request();
      }
    },
    tabId: () => syncedTabId,
  };
}
