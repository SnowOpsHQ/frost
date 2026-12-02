// The render settings in e2e (specs/render-profile.feature.md, The render control; specs/browser-menu.feature.md):
// inputs go through the Browser menu, its items clicked by id in main as a real click does (native menus cannot be
// driven by a pointer here); outputs are read on the address bar's render control, the status bar's render chips, the
// notes row and the tab's state.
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
  /** The status bar's render chips: the profile's and the overrides'. */
  const profileChip = () => page().getByTestId('status-render-profile');
  const overridesChip = () => page().getByTestId('status-tab-overrides');

  /**
   * The render summary, which only the status bar writes: its chips' text (the profile's, then the
   * overrides'), joined by " · ", is exactly `text` or contains it. Each chip's title holds its whole text,
   * so a chip cut by an ellipsis still says it.
   */
  const expectChips = async (text: string, match: 'exact' | 'contains' = 'exact'): Promise<void> => {
    const read = () =>
      page().evaluate(() =>
        ['status-render-profile', 'status-tab-overrides'].flatMap((id) => {
          const chip = document.querySelector(`[data-testid="${id}"]`);
          if (!chip) return [];
          const text = chip.querySelector('.status-render-profile-text')?.textContent ?? '';
          // The title's pin words sit inside the summary ("X (pinned to this site) · Reload to apply"), the text has the pin mark instead.
          return [{ text, titled: (chip.getAttribute('title') ?? '').replace(' (pinned to this site)', '').includes(text) }];
        }),
      );
    const joined = async () => (await read()).map((chip) => chip.text).join(' · ');
    if (match === 'exact') await expect.poll(joined, { message: 'the status bar\'s render chips' }).toBe(text);
    else await expect.poll(joined, { message: 'the status bar\'s render chips' }).toContain(text);
    expect((await read()).every((chip) => chip.titled)).toBe(true);
  };

  return { browserState, activeTabState, click, applyProfile, setOverrides, spyOnPopups, choosePopupItem, popups, control, profileChip, overridesChip, expectChips };
}
