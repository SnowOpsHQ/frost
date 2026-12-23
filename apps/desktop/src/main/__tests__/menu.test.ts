// Spec: specs/browser.spec.ts (TAB_SHORTCUT_COUNT), specs/page-commands.spec.ts
// Acceptance: specs/tabs.feature.md (Menu), specs/page-commands.feature.md (Menu), specs/seo-sidebar.feature.md (Toggle),
// specs/command-palette.feature.md (palette-menu-item), specs/devtools.feature.md (devtools-menu-item),
// specs/help.feature.md (Menu: help-menu-items, every-menu-accelerator-is-listed, every-listed-shortcut-exists; specs/help.spec.ts),
// specs/browser-menu.feature.md (Place and contents: browser-menu-follows-tab, browser-menu-has-no-accelerators,
// existing-accelerators-unchanged-and-unique; specs/browser-menu.spec.ts)
import type { MenuItemConstructorOptions } from 'electron';
import { describe, expect, test, vi } from 'vitest';
import { POLISH_MENU_IDS } from '@app/specs/browser-polish.spec';
import { CLEAR_BROWSING_DATA } from '@app/specs/browser-session-db.spec';
import { TAB_SHORTCUT_COUNT } from '@app/specs/browser.spec';
import { SIDEBAR_TOGGLE_MENU_ID } from '@app/specs/seo-sidebar.spec';
import { COMMAND_PALETTE_MENU_ID, COMMAND_PALETTE_MENU_LABEL } from '@app/specs/command-palette.spec';
import { DEVTOOLS_MENU_ID, DEVTOOLS_MENU_LABEL } from '@app/specs/devtools.spec';
import { BROWSER_MENU_IDS, BROWSER_MENU_LABELS, browserMenuItems, browserMenuModel } from '@app/specs/browser-menu.spec';
import { acceleratorToShortcut, canonicalShortcut, HELP_MENU, KEYBOARD_SHORTCUTS, shortcutKeysFor, shortcutToAccelerator, SHORTCUTS_SHORTCUT } from '@app/specs/help.spec';
import { appMenuTemplate, installAppMenu, type AppMenuCommands } from '../menu';

vi.mock('electron', async () => (await import('../../test/electron-fake')).electronFake());

const PLATFORMS = ['darwin', 'linux', 'win32'] as const;

function fakeCommands() {
  return {
    newTab: vi.fn(),
    closeActiveTab: vi.fn(),
    focusAddressBar: vi.fn(),
    activateTabAt: vi.fn(),
    activateLastTab: vi.fn(),
    activateNextTab: vi.fn(),
    activatePreviousTab: vi.fn(),
    runPageCommand: vi.fn(),
    toggleSidebar: vi.fn(),
    openCommandPalette: vi.fn(),
    toggleDevtools: vi.fn(),
    clearBrowsingData: vi.fn(),
    showExplore: vi.fn(),
    showShortcuts: vi.fn(),
    showWhatsNew: vi.fn(),
    showAbout: vi.fn(),
    openHelpLink: vi.fn(),
    showDiagnostics: vi.fn(),
    showFeedback: vi.fn(),
    openFind: vi.fn(),
  } satisfies AppMenuCommands;
}

/** Every item of the template, depth first. */
function allItems(template: readonly MenuItemConstructorOptions[]): MenuItemConstructorOptions[] {
  return template.flatMap((item) => [item, ...(Array.isArray(item.submenu) ? allItems(item.submenu) : [])]);
}

function itemById(template: readonly MenuItemConstructorOptions[], id: string): MenuItemConstructorOptions {
  const found = allItems(template).find((item) => item.id === id);
  if (!found) throw new Error(`no menu item ${id}`);
  return found;
}

/** Calls the item's click handler as Electron would (item, window, event). */
function click(item: MenuItemConstructorOptions): void {
  const handler = item.click as unknown as ((...args: unknown[]) => void) | undefined;
  if (!handler) throw new Error(`menu item ${item.id ?? item.label} has no click`);
  handler(item, undefined, {});
}

describe('application menu', () => {
  // Acceptance: specs/floating-view.feature.md (Focus): the menu's Find is its own, not the palette's (`find.open`).
  test('find-menu-item-uses-the-focus-as-it-is', () => {
    const commands = { ...fakeCommands(), find: { open: vi.fn() } };
    click(itemById(appMenuTemplate(commands, 'linux'), POLISH_MENU_IDS.find));
    expect(commands.openFind).toHaveBeenCalledTimes(1);
    expect(commands.find.open).not.toHaveBeenCalled();
  });

  test.each(PLATFORMS)('palette-menu-item (%s)', (platform) => {
    const commands = fakeCommands();
    const template = appMenuTemplate(commands, platform);
    const item = itemById(template, COMMAND_PALETTE_MENU_ID);
    expect(item.accelerator).toBe('CmdOrCtrl+K');
    expect(item.label).toBe(COMMAND_PALETTE_MENU_LABEL);
    const view = template.find((menu) => menu.label === 'View')!;
    expect(allItems(view.submenu as MenuItemConstructorOptions[])).toContain(item);
    click(item);
    expect(commands.openCommandPalette).toHaveBeenCalledTimes(1);
    for (const [name, fn] of Object.entries(commands)) if (name !== 'openCommandPalette') expect(fn, name).not.toHaveBeenCalled();
  });

  test.each(PLATFORMS)('devtools-menu-item (%s)', (platform) => {
    const commands = fakeCommands();
    const template = appMenuTemplate(commands, platform);
    const item = itemById(template, DEVTOOLS_MENU_ID);
    expect(item.accelerator).toBe('CmdOrCtrl+Shift+D');
    expect(item.label).toBe(DEVTOOLS_MENU_LABEL);
    const view = template.find((menu) => menu.label === 'View')!;
    expect(allItems(view.submenu as MenuItemConstructorOptions[])).toContain(item);
    click(item);
    expect(commands.toggleDevtools).toHaveBeenCalledTimes(1);
    for (const [name, fn] of Object.entries(commands)) if (name !== 'toggleDevtools') expect(fn, name).not.toHaveBeenCalled();
  });

  test.each(PLATFORMS)('menu-toggles-sidebar (%s)', (platform) => {
    const commands = fakeCommands();
    const template = appMenuTemplate(commands, platform);
    const item = itemById(template, SIDEBAR_TOGGLE_MENU_ID);
    expect(item.accelerator).toBe('CmdOrCtrl+Shift+S');
    expect(item.label).toBe('SEO Sidebar');
    // In the View menu.
    const view = template.find((menu) => menu.label === 'View')!;
    expect(allItems(view.submenu as MenuItemConstructorOptions[])).toContain(item);
    click(item);
    expect(commands.toggleSidebar).toHaveBeenCalledTimes(1);
    for (const [name, fn] of Object.entries(commands)) if (name !== 'toggleSidebar') expect(fn, name).not.toHaveBeenCalled();
  });

  test.each(PLATFORMS)('clear-browsing-data-menu-item (%s)', (platform) => {
    const commands = fakeCommands();
    const template = appMenuTemplate(commands, platform);
    const item = itemById(template, CLEAR_BROWSING_DATA.menuItemId);
    expect(item.label).toBe(CLEAR_BROWSING_DATA.menuLabel);
    expect(item.label).toBe('Clear Browsing Data\u2026');
    expect(item.accelerator).toBeUndefined();
    // In the File menu, or the app menu on macOS (which keeps its standard items).
    const host = template.find((menu) => Array.isArray(menu.submenu) && menu.submenu.includes(item))!;
    if (platform === 'darwin') {
      expect(host.role).toBe('appMenu');
      expect((host.submenu as MenuItemConstructorOptions[]).map((entry) => entry.role).filter(Boolean)).toEqual(['services', 'hide', 'hideOthers', 'unhide', 'quit']);
    } else {
      expect(host.label).toBe('File');
    }
    expect(allItems(template).filter((entry) => entry.id === CLEAR_BROWSING_DATA.menuItemId)).toHaveLength(1);
    click(item);
    expect(commands.clearBrowsingData).toHaveBeenCalledOnce();
  });

  test.each(PLATFORMS)('menu-accelerators-call-controller (%s)', (platform) => {
    const commands = fakeCommands();
    const template = appMenuTemplate(commands, platform);

    const expectations: [id: string, accelerator: string, called: () => void][] = [
      ['new-tab', 'CmdOrCtrl+T', () => expect(commands.newTab).toHaveBeenCalledTimes(1)],
      ['close-tab', 'CmdOrCtrl+W', () => expect(commands.closeActiveTab).toHaveBeenCalledTimes(1)],
      ['focus-address-bar', 'CmdOrCtrl+L', () => expect(commands.focusAddressBar).toHaveBeenCalledTimes(1)],
      ['select-last-tab', `CmdOrCtrl+${TAB_SHORTCUT_COUNT}`, () => expect(commands.activateLastTab).toHaveBeenCalledTimes(1)],
    ];
    for (const [id, accelerator, called] of expectations) {
      const item = itemById(template, id);
      expect(item.accelerator, id).toBe(accelerator);
      click(item);
      called();
    }

    for (let n = 1; n < TAB_SHORTCUT_COUNT; n++) {
      const item = itemById(template, `select-tab-${n}`);
      expect(item.accelerator).toBe(`CmdOrCtrl+${n}`);
      click(item);
      expect(commands.activateTabAt).toHaveBeenLastCalledWith(n - 1);
    }
    expect(commands.activateTabAt).toHaveBeenCalledTimes(TAB_SHORTCUT_COUNT - 1);

    // Next / previous tab: Ctrl+Tab everywhere (hidden on macOS, where Cmd+Shift+] / [ are shown).
    const cycle: [id: string, accelerator: string, visible: boolean, fn: 'activateNextTab' | 'activatePreviousTab'][] =
      platform === 'darwin'
        ? [
            ['next-tab', 'Cmd+Shift+]', true, 'activateNextTab'],
            ['previous-tab', 'Cmd+Shift+[', true, 'activatePreviousTab'],
            ['next-tab-ctrl', 'Ctrl+Tab', false, 'activateNextTab'],
            ['previous-tab-ctrl', 'Ctrl+Shift+Tab', false, 'activatePreviousTab'],
          ]
        : [
            ['next-tab', 'Ctrl+Tab', true, 'activateNextTab'],
            ['previous-tab', 'Ctrl+Shift+Tab', true, 'activatePreviousTab'],
          ];
    for (const [id, accelerator, visible, fn] of cycle) {
      const item = itemById(template, id);
      expect(item.accelerator, id).toBe(accelerator);
      expect(item.visible ?? true, id).toBe(visible);
      if (!visible) expect(item.acceleratorWorksWhenHidden ?? true, id).toBe(true);
      commands[fn].mockClear();
      click(item);
      expect(commands[fn], id).toHaveBeenCalledTimes(1);
    }
  });

  test.each(PLATFORMS)('menu-window-and-quit-items (%s)', (platform) => {
    const items = allItems(appMenuTemplate(fakeCommands(), platform));
    const close = items.filter((item) => item.role === 'close');
    expect(close).toHaveLength(1);
    expect(close[0]!.accelerator).toBe('CmdOrCtrl+Shift+W');
    const quit = items.filter((item) => item.role === 'quit');
    if (platform === 'darwin') {
      // The app menu carries Quit, on the role's own Cmd+Q.
      expect(quit).toHaveLength(1);
      expect(quit[0]!.accelerator).toBeUndefined();
      const appMenu = items.find((item) => item.role === 'appMenu');
      expect((appMenu?.submenu as MenuItemConstructorOptions[]).includes(quit[0]!)).toBe(true);
    } else {
      expect(quit).toHaveLength(1);
      expect(quit[0]!.accelerator).toBe('Ctrl+Shift+Q');
    }
  });

  test.each(PLATFORMS)('menu-keeps-edit-roles (%s)', (platform) => {
    const template = appMenuTemplate(fakeCommands(), platform);
    const edit = template.find((item) => item.label === 'Edit');
    expect(edit).toBeDefined();
    const roles = (edit!.submenu as MenuItemConstructorOptions[]).map((item) => item.role).filter(Boolean);
    expect(roles).toEqual(expect.arrayContaining(['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll']));
  });

  test.each(PLATFORMS)('menu-accelerators-are-unique (%s)', (platform) => {
    const items = allItems(appMenuTemplate(fakeCommands(), platform));
    // Default role menus bring their own accelerators (the window menu's close is Cmd/Ctrl+W).
    const roles = items.map((item) => item.role);
    for (const role of ['fileMenu', 'windowMenu', 'viewMenu', 'editMenu', 'defaultMenu'] as const) expect(roles).not.toContain(role);
    // A window-close item must not take Cmd/Ctrl+W (Close Tab's).
    for (const item of items.filter((i) => i.role === 'close')) {
      expect(item.accelerator).toBeDefined();
      expect(item.accelerator).not.toBe('CmdOrCtrl+W');
    }
    const accelerators = items.map((item) => item.accelerator).filter((a): a is string => typeof a === 'string');
    expect(new Set(accelerators).size).toBe(accelerators.length);
    // Nothing reloads or inspects the chrome page itself.
    for (const role of ['reload', 'forceReload', 'toggleDevTools'] as const) expect(roles).not.toContain(role);
  });

  test.each(PLATFORMS)('menu-page-commands (%s)', (platform) => {
    const mac = platform === 'darwin';
    const commands = fakeCommands();
    const template = appMenuTemplate(commands, platform);
    // [id, accelerator, visible, command]
    const items: [string, string, boolean, string][] = [
      ['reload', 'CmdOrCtrl+R', true, 'reload'],
      ['reload-f5', 'F5', false, 'reload'],
      ['hard-reload', 'CmdOrCtrl+Shift+R', true, 'hard-reload'],
      ['stop', 'Escape', true, 'stop'],
      ['zoom-in', 'CmdOrCtrl+=', true, 'zoom-in'],
      ['zoom-in-plus', 'CmdOrCtrl+Plus', false, 'zoom-in'],
      ['zoom-in-keypad', 'CmdOrCtrl+numadd', false, 'zoom-in'],
      ['zoom-out', 'CmdOrCtrl+-', true, 'zoom-out'],
      ['zoom-out-keypad', 'CmdOrCtrl+numsub', false, 'zoom-out'],
      ['zoom-reset', 'CmdOrCtrl+0', true, 'zoom-reset'],
      ['zoom-reset-keypad', 'CmdOrCtrl+num0', false, 'zoom-reset'],
      ['back', mac ? 'Cmd+[' : 'Alt+Left', true, 'back'],
      ['forward', mac ? 'Cmd+]' : 'Alt+Right', true, 'forward'],
      ...(mac
        ? ([
            ['back-arrow', 'Cmd+Left', false, 'back'],
            ['forward-arrow', 'Cmd+Right', false, 'forward'],
          ] as [string, string, boolean, string][])
        : []),
    ];
    for (const [id, accelerator, visible, command] of items) {
      const item = itemById(template, id);
      expect(item.accelerator, id).toBe(accelerator);
      expect(item.visible ?? true, id).toBe(visible);
      if (!visible) expect(item.acceleratorWorksWhenHidden ?? true, id).toBe(true);
      expect(item.role, id).toBeUndefined();
      commands.runPageCommand.mockClear();
      click(item);
      expect(commands.runPageCommand, id).toHaveBeenCalledExactlyOnceWith(command);
    }
    // Esc is shown on Stop but never registered (the chrome and the page keep their own Esc).
    expect(itemById(template, 'stop').registerAccelerator).toBe(false);
    for (const item of allItems(template)) {
      if (item.id !== 'stop') expect(item.registerAccelerator ?? true, item.id ?? item.label).toBe(true);
    }
    expect(allItems(template).some((item) => item.id === 'back-arrow')).toBe(mac);
    const view = template.find((item) => item.label === 'View');
    const history = template.find((item) => item.label === 'History');
    expect(allItems(view?.submenu as MenuItemConstructorOptions[]).map((item) => item.id).filter(Boolean)).toEqual(expect.arrayContaining(['reload', 'hard-reload', 'stop', 'zoom-in', 'zoom-out', 'zoom-reset']));
    expect(allItems(history?.submenu as MenuItemConstructorOptions[]).map((item) => item.id).filter(Boolean)).toEqual(expect.arrayContaining(['back', 'forward']));
  });

  test.each(PLATFORMS)('help-menu-items (%s)', (platform) => {
    const commands = fakeCommands();
    const template = appMenuTemplate(commands, platform);
    // Last in the menu bar, with the help role (macOS adds its search field).
    const help = template[template.length - 1]!;
    expect(help.role).toBe('help');
    expect(help.label).toBe(HELP_MENU.label);
    const submenu = help.submenu as MenuItemConstructorOptions[];
    // The items in order, a separator between groups (and nowhere else).
    const expected: string[] = [];
    HELP_MENU.items.forEach((item, i) => {
      if (i > 0 && HELP_MENU.items[i - 1]!.group !== item.group) expected.push('separator');
      expected.push(item.id);
    });
    expect(submenu.map((item) => (item.type === 'separator' ? 'separator' : item.id))).toEqual(expected);
    for (const spec of HELP_MENU.items) {
      const item = itemById(template, spec.id);
      expect(item.label, spec.id).toBe(spec.label);
      expect(item.accelerator, spec.id).toBe(spec.shortcut === undefined ? undefined : shortcutToAccelerator(spec.shortcut));
    }
    expect(itemById(template, 'help-shortcuts').accelerator).toBe('CmdOrCtrl+/');
    expect(shortcutToAccelerator(SHORTCUTS_SHORTCUT)).toBe('CmdOrCtrl+/');
    // Each click calls its own command, with the window the menu acted on.
    const window = { id: 41 };
    const clickIn = (id: string) => (itemById(template, id).click as unknown as (...args: unknown[]) => void)(itemById(template, id), window, {});
    clickIn('help-explore');
    expect(commands.showExplore).toHaveBeenCalledExactlyOnceWith(41);
    clickIn('help-shortcuts');
    expect(commands.showShortcuts).toHaveBeenCalledExactlyOnceWith(41);
    clickIn('help-whats-new');
    expect(commands.showWhatsNew).toHaveBeenCalledExactlyOnceWith(41);
    clickIn('help-about');
    expect(commands.showAbout).toHaveBeenCalledExactlyOnceWith(41);
    if (platform === 'darwin') {
      clickIn('app-about');
      expect(commands.showAbout).toHaveBeenCalledTimes(2);
    }
    clickIn('help-frost');
    expect(commands.openHelpLink).toHaveBeenLastCalledWith('help');
    // specs/feedback.feature.md: both open the local composer in this window.
    clickIn('help-feedback');
    clickIn('help-report-issue');
    expect(commands.showFeedback.mock.calls).toEqual([[41, 'feedback'], [41, 'report-issue']]);
    expect(commands.openHelpLink).toHaveBeenCalledTimes(1);
    // Export Diagnostics… (Phase 11 Task 12, specs/diagnostics.feature.md): last, in its own group, opens its sheet there.
    expect(submenu.at(-1)!.id).toBe('help-diagnostics');
    expect(submenu.at(-2)!.type).toBe('separator');
    expect(itemById(template, 'help-diagnostics').label).toBe('Export Diagnostics…');
    clickIn('help-diagnostics');
    expect(commands.showDiagnostics).toHaveBeenCalledExactlyOnceWith(41);
    for (const [name, fn] of Object.entries(commands)) if (!['showExplore', 'showShortcuts', 'showWhatsNew', 'showAbout', 'openHelpLink', 'showDiagnostics', 'showFeedback'].includes(name)) expect(fn, name).not.toHaveBeenCalled();
    // No other item takes Mod+/ (nor any key the shortcuts screen lists twice: see every-listed-shortcut-exists).
    expect(allItems(template).filter((item) => item.accelerator === 'CmdOrCtrl+/')).toHaveLength(1);
  });

  /** The shortcuts `KEYBOARD_SHORTCUTS` lists for `platform`, canonical (each with its entry id). */
  function listedShortcuts(platform: (typeof PLATFORMS)[number]): Map<string, string> {
    const mac = platform === 'darwin';
    const listed = new Map<string, string>();
    for (const group of KEYBOARD_SHORTCUTS) {
      for (const shortcut of group.shortcuts) {
        for (const key of shortcutKeysFor(shortcut.keys, mac)) {
          const canonical = canonicalShortcut(key, mac);
          expect(canonical, `${shortcut.id}: ${key}`).not.toBe('');
          expect(listed.get(canonical), `${canonical} is listed by ${listed.get(canonical)} and ${shortcut.id}`).toBeUndefined();
          listed.set(canonical, shortcut.id);
        }
      }
    }
    return listed;
  }

  /** The accelerators `platform`'s template sets, canonical: every explicit one, hidden ones included. */
  function menuAccelerators(platform: (typeof PLATFORMS)[number]): Set<string> {
    const mac = platform === 'darwin';
    const out = new Set<string>();
    for (const item of allItems(appMenuTemplate(fakeCommands(), platform))) {
      if (typeof item.accelerator === 'string') {
        const canonical = acceleratorToShortcut(item.accelerator, mac);
        expect(canonical, `${item.id ?? item.role}: ${item.accelerator}`).not.toBe('');
        out.add(canonical);
      }
      // The macOS app menu's Quit keeps its role's own Cmd+Q (no accelerator in the template).
      if (mac && item.role === 'quit' && item.accelerator === undefined) out.add(acceleratorToShortcut('Cmd+Q', true));
    }
    return out;
  }

  test.each(PLATFORMS)('every-menu-accelerator-is-listed (%s)', (platform) => {
    const listed = listedShortcuts(platform);
    const accelerators = menuAccelerators(platform);
    expect(accelerators.size).toBeGreaterThan(30);
    for (const accelerator of accelerators) expect(listed.has(accelerator), `${accelerator} (${platform}) is not on the shortcuts screen`).toBe(true);
  });

  test.each(PLATFORMS)('every-listed-shortcut-exists (%s)', (platform) => {
    const accelerators = menuAccelerators(platform);
    for (const [shortcut, id] of listedShortcuts(platform)) expect(accelerators.has(shortcut), `${id}: ${shortcut} (${platform}) is no menu accelerator`).toBe(true);
    // Spot checks of the notation.
    const mac = platform === 'darwin';
    expect(acceleratorToShortcut('CmdOrCtrl+Plus', mac)).toBe('Mod+Shift+=');
    expect(acceleratorToShortcut('CmdOrCtrl+numadd', mac)).toBe('Mod+NumpadAdd');
    expect(acceleratorToShortcut('Ctrl+Tab', mac)).toBe(mac ? 'Ctrl+Tab' : 'Mod+Tab');
    expect(acceleratorToShortcut('Cmd+[', mac)).toBe(mac ? 'Mod+[' : '');
  });

  test.each(PLATFORMS)('browser-menu-follows-tab (%s)', (platform) => {
    const template = appMenuTemplate(fakeCommands(), platform);
    const tops = template.map((menu) => menu.role ?? menu.label);
    // Right after Tab; every other top-level menu in its old place.
    expect(tops).toEqual(platform === 'darwin' ? ['appMenu', 'File', 'Edit', 'View', 'History', 'Tab', 'Browser', 'Window', 'help'] : ['File', 'Edit', 'View', 'History', 'Tab', 'Browser', 'help']);
    const browser = template.find((menu) => menu.label === BROWSER_MENU_LABELS.menu)!;
    expect(browser.id).toBe(BROWSER_MENU_IDS.menu);
    // It holds the model's items, and no other menu holds a Browser id.
    const inBrowser = allItems(browser.submenu as MenuItemConstructorOptions[]).flatMap((item) => (item.id ? [item.id] : []));
    expect(inBrowser).toEqual(browserMenuItems(browserMenuModel({ windowPresent: false, tab: null })).map((item) => item.id));
    const elsewhere = template.filter((menu) => menu !== browser).flatMap((menu) => allItems([menu]));
    expect(elsewhere.filter((item) => item.id?.startsWith('browser-'))).toEqual([]);
  });

  test.each(PLATFORMS)('browser-menu-has-no-accelerators (%s)', (platform) => {
    const browser = itemById(appMenuTemplate(fakeCommands(), platform), BROWSER_MENU_IDS.menu);
    for (const item of allItems(browser.submenu as MenuItemConstructorOptions[])) {
      expect(item.accelerator, item.id).toBeUndefined();
      expect(item.role, item.id).toBeUndefined();
    }
  });

  // Every accelerator outside Browser is pinned both ways to the shortcuts screen (every-menu-accelerator-is-listed,
  // every-listed-shortcut-exists) and by the tests above; here: the Browser menu adds none, and they stay unique.
  test.each(PLATFORMS)('existing-accelerators-unchanged-and-unique (%s)', (platform) => {
    const template = appMenuTemplate(fakeCommands(), platform);
    const accelerators = allItems(template).map((item) => item.accelerator).filter((a): a is string => typeof a === 'string');
    expect(new Set(accelerators).size).toBe(accelerators.length);
    const withoutBrowser = allItems(template.filter((menu) => menu.id !== BROWSER_MENU_IDS.menu)).map((item) => item.accelerator).filter((a): a is string => typeof a === 'string');
    expect(accelerators).toEqual(withoutBrowser);
  });

  test.each(PLATFORMS)('browser-menu-items-call-one-command (%s)', (platform) => {
    const browserMenuItem = vi.fn();
    const commands = { ...fakeCommands(), browserMenuItem };
    const template = appMenuTemplate(commands, platform);
    const browser = itemById(template, BROWSER_MENU_IDS.menu);
    const clickable = allItems(browser.submenu as MenuItemConstructorOptions[]).filter((item) => item.click);
    expect(clickable.length).toBeGreaterThan(30);
    for (const item of clickable) {
      click(item);
      expect(browserMenuItem, item.id).toHaveBeenLastCalledWith(item.id);
    }
    expect(browserMenuItem).toHaveBeenCalledTimes(clickable.length);
    // Optional: a command set without it builds the menu, and a click does nothing.
    const plain = appMenuTemplate(fakeCommands(), platform);
    expect(() => click(itemById(plain, BROWSER_MENU_IDS.cacheDisabled))).not.toThrow();
  });

  test('install-app-menu-sets-application-menu', async () => {
    const { Menu } = await import('electron');
    installAppMenu(fakeCommands());
    expect(Menu.setApplicationMenu).toHaveBeenCalledTimes(1);
    expect(Menu.getApplicationMenu()).not.toBeNull();
  });
});
