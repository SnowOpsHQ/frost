// The render settings in e2e (specs/render-profile.feature.md, The render control; specs/browser-menu.feature.md):
// inputs go through the Browser menu, its items clicked by id in main as a real click does (native menus cannot be
// driven by a pointer here); outputs are read on the page header's render control, the notes row and the tab's state.
import { expect, type ElectronApplication, type Page } from '@playwright/test';
import type { BrowserState, TabState } from '@app/specs/browser.spec';
import { BROWSER_MENU_IDS, type BrowserMenuLocationChoice } from '@app/specs/browser-menu.spec';
import { RENDER_CONTROL_TEST_IDS, type DevicePresetId, type NetworkPresetId, type UserAgentId } from '@app/specs/render-profile.spec';

const ids = BROWSER_MENU_IDS;
export const RC = RENDER_CONTROL_TEST_IDS;

export interface ProfileOptions {
  readonly device?: DevicePresetId;
  readonly userAgent?: Exclude<UserAgentId, 'custom'>;
  readonly network?: NetworkPresetId;
  readonly js?: boolean;
  readonly cache?: boolean;
  readonly pin?: boolean;
}

export interface OverrideOptions {
  readonly css?: boolean;
  readonly cookies?: boolean;
  /** A Location item: the user's own, or a preset (`off` is the user's own, as the bar's select named it). */
  readonly location?: Exclude<BrowserMenuLocationChoice, 'custom'> | 'off';
}

export function renderHelpers(app: () => ElectronApplication, page: () => Page) {
  /** The browser state as the chrome reads it (`browser.watch`, answered at once with the current state). */
  const browserState = async (): Promise<BrowserState> => {
    const envelope = (await page().evaluate(() =>
      (window as unknown as { frostIpc: { invoke(envelope: unknown): Promise<unknown> } }).frostIpc.invoke({ type: 'query', path: 'browser.watch', input: { sinceVersion: 0 } }),
    )) as { result?: { data: BrowserState } };
    if (!envelope.result) throw new Error(`browser.watch failed: ${JSON.stringify(envelope)}`);
    return envelope.result.data;
  };

  const activeTabState = async (): Promise<TabState> => {
    const state = await browserState();
    return state.tabs.find((tab) => tab.id === state.activeTabId)!;
  };

  /** Clicks a Browser menu item by id in main (`MenuItem.click()`, which flips `checked` as a real click does). */
  const click = async (id: string): Promise<void> => {
    await app().evaluate(({ Menu }, id) => {
      const item = Menu.getApplicationMenu()?.getMenuItemById(id);
      if (!item) throw new Error(`no menu item ${id}`);
      item.click();
    }, id);
  };

  /** Clicks `id` and waits until `read` of the active tab is `want`. */
  const choose = async <T>(id: string, read: (tab: TabState) => T, want: T): Promise<void> => {
    if (read(await activeTabState()) === want) return;
    await click(id);
    await expect.poll(async () => read(await activeTabState())).toBe(want);
  };

  const profileOf = (tab: TabState) => tab.renderProfile?.profile;

  /** Sets the active tab's render profile through the Browser menu, one item at a time, as the user does. */
  const applyProfile = async (options: ProfileOptions): Promise<void> => {
    if (options.device) await choose(ids.deviceOption[options.device], (tab) => profileOf(tab)?.device ?? 'none', options.device);
    if (options.userAgent) await choose(ids.userAgentOption[options.userAgent], (tab) => profileOf(tab)?.userAgent ?? 'browser', options.userAgent);
    if (options.network) await choose(ids.networkOption[options.network], (tab) => profileOf(tab)?.network ?? 'none', options.network);
    if (options.js !== undefined) await choose(ids.javascriptDisabled, (tab) => profileOf(tab)?.javascriptDisabled ?? false, options.js);
    if (options.cache !== undefined) await choose(ids.cacheDisabled, (tab) => profileOf(tab)?.cacheDisabled ?? false, options.cache);
    if (options.pin !== undefined) await choose(ids.pin, (tab) => tab.renderProfile?.pinned ?? false, options.pin);
  };

  /** Sets the active tab's overrides through the Browser menu's "This tab only" items. */
  const setOverrides = async (options: OverrideOptions): Promise<void> => {
    if (options.css !== undefined) await choose(ids.cssDisabled, (tab) => tab.tabOverrides.cssDisabled, options.css);
    if (options.cookies !== undefined) await choose(ids.cookiesDisabled, (tab) => tab.tabOverrides.cookiesDisabled, options.cookies);
    if (options.location !== undefined) {
      const choice = options.location === 'off' ? 'own' : options.location;
      await click(ids.locationOption[choice]);
      await expect.poll(async () => (await activeTabState()).tabOverrides.geolocation === null).toBe(choice === 'own');
    }
  };

  /**
   * Replaces `Menu.prototype.popup` with a spy that records each popup (its point and labels) and answers it
   * soon after: dismissed, or, with `choosePopupItem(id)` set, that item clicked after the callback (as some
   * platforms deliver it).
   */
  const spyOnPopups = async (): Promise<void> => {
    await app().evaluate(({ Menu }) => {
      const g = globalThis as unknown as { __renderPopups: { x: number; y: number; labels: string[] }[]; __renderChoose: string | null };
      g.__renderPopups = [];
      g.__renderChoose = null;
      Menu.prototype.popup = function popup(this: Electron.Menu, options?: Electron.PopupOptions) {
        g.__renderPopups.push({ x: options?.x ?? -1, y: options?.y ?? -1, labels: this.items.map((item) => item.label) });
        const choose = g.__renderChoose;
        g.__renderChoose = null;
        setTimeout(() => {
          options?.callback?.();
          if (choose !== null) this.getMenuItemById(choose)?.click();
        }, 10);
      };
    });
  };

  /** The next popup chooses item `id` (once). */
  const choosePopupItem = (id: string): Promise<void> =>
    app().evaluate((_electron, id) => {
      (globalThis as unknown as { __renderChoose: string | null }).__renderChoose = id;
    }, id);

  /** The popups the spy recorded. */
  const popups = (): Promise<{ x: number; y: number; labels: string[] }[]> =>
    app().evaluate(() => structuredClone((globalThis as unknown as { __renderPopups?: { x: number; y: number; labels: string[] }[] }).__renderPopups ?? []));

  const control = () => page().getByTestId(RC.control);
  const chip = () => page().getByTestId(RC.chip);
  /** The chip's summary text on screen (the part that truncates; absent while the chip is folded). */
  const summary = () => chip().locator('.render-control-text');

  /**
   * The chip's summary: exactly `text`, or containing it, in its `data-summary` and, while the chip is
   * not folded, in the text on screen. The chip folds where the header has no room for its text (D1's
   * order: the summary truncates, then the chip folds, then the tabs shrink): at the default 1280px
   * window that takes several tabs, but a tiled or small window (a tiling window manager gives the test
   * window whatever it likes) folds it with one, so the checks hold either way.
   */
  const expectSummary = async (text: string, match: 'exact' | 'contains' = 'exact'): Promise<void> => {
    const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const wanted = match === 'exact' ? new RegExp(`^${escaped}$`) : new RegExp(escaped);
    await expect(chip()).toHaveAttribute('data-summary', wanted);
    await expect
      .poll(async () => ((await control().getAttribute('data-folded')) === 'true' ? 'folded' : ((await summary().textContent().catch(() => null)) ?? '')), { message: `the chip's text on screen is ${text}` })
      .toMatch(new RegExp(`^folded$|${wanted.source}`));
  };

  /**
   * Gives the page header room for the unfolded chip: the SEO sidebar closed (it shares the row with
   * the page column), and the window as wide as its screen allows up to 1600px.
   */
  const roomy = async (): Promise<void> => {
    const sidebar = page().getByTestId('seo-sidebar');
    if ((await sidebar.getAttribute('data-open')) === 'true') await page().getByTestId('seo-toggle').click();
    await expect(sidebar).not.toHaveAttribute('data-open', 'true');
    await app().evaluate(({ BrowserWindow, screen }) => {
      const win = BrowserWindow.getAllWindows()[0]!;
      const bounds = win.getBounds();
      const area = screen.getDisplayMatching(bounds).workArea;
      const width = Math.max(bounds.width, Math.min(1600, area.width));
      if (width !== bounds.width) win.setBounds({ x: area.x, y: bounds.y, width, height: bounds.height });
    });
  };

  return { browserState, activeTabState, click, applyProfile, setOverrides, spyOnPopups, choosePopupItem, popups, control, chip, summary, expectSummary, roomy };
}
