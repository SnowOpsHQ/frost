import type { MenuItemConstructorOptions } from 'electron';
import {
  BROWSER_MENU_IDS,
  BROWSER_MENU_LOCATION_CHOICES,
  BROWSER_MENU_QUICK_PROFILE_IDS,
  editRenderProfile,
  type BrowserMenuItem,
  type BrowserMenuItemId,
  type BrowserMenuLocationChoice,
  type BrowserMenuModel,
  type RenderCustomKind,
  type RenderProfileChange,
} from '@app/specs/browser-menu.spec';
import type { PopupRenderMenuInput, PopupRenderMenuResult } from '@app/specs/browser.spec';
import {
  DEFAULT_RENDER_PROFILE,
  DEFAULT_TAB_OVERRIDES,
  DEVICE_PRESET_IDS,
  GEOLOCATION_PRESETS,
  NETWORK_PRESET_IDS,
  USER_AGENT_IDS,
  sameTabOverrides,
  type RenderProfile,
  type TabOverrides,
  type TabRenderProfile,
} from '@app/specs/render-profile.spec';
import { browserMenuTemplate } from '../browser-menu';
import type { HostWindow } from './tab-model';

// The Browser menu's side of the browser controller (spec `browser-menu.feature.md`): what each item
// asks the controller to do (`browserMenuAction`, pure), and the popup `browser.popupRenderMenu` opens
// (`createRenderMenuPopup`). Only Electron *types*: the native menu is built by an injected factory.

/**
 * What an item asks for, the calls the render-profile bar and its quick chips make today:
 * `set-profile` → `setRenderProfile(tab, profile)` with `pin` left out; `pin` →
 * `setRenderProfile(tab, profile, pin)`; `clear-profile` → `clearRenderProfile(tab)`; `set-overrides`
 * → `setTabOverrides(tab, overrides)`; `custom` → the chrome's custom field (main publishes
 * `renderCustomRequest`); `none` → nothing.
 */
export type BrowserMenuAction =
  | { readonly kind: 'none' }
  | { readonly kind: 'set-profile'; readonly profile: RenderProfile }
  | { readonly kind: 'pin'; readonly profile: RenderProfile; readonly pin: boolean }
  | { readonly kind: 'clear-profile' }
  | { readonly kind: 'set-overrides'; readonly overrides: TabOverrides }
  | { readonly kind: 'custom'; readonly custom: RenderCustomKind };

/** What an action reads of the tab: its render profile in effect and its overrides. */
export interface BrowserMenuActionTab {
  readonly renderProfile: TabRenderProfile | null;
  readonly tabOverrides: TabOverrides;
}

/** Each item id that edits the profile, and the change it makes (a checkbox's value is filled in from the tab). */
function profileChanges(): Map<string, (profile: RenderProfile) => RenderProfileChange> {
  const ids = BROWSER_MENU_IDS;
  const changes = new Map<string, (profile: RenderProfile) => RenderProfileChange>();
  for (const id of BROWSER_MENU_QUICK_PROFILE_IDS) changes.set(ids.quick[id], () => ({ kind: 'quick', id }));
  for (const device of DEVICE_PRESET_IDS) changes.set(ids.deviceOption[device], () => ({ kind: 'device', device }));
  for (const userAgent of USER_AGENT_IDS) if (userAgent !== 'custom') changes.set(ids.userAgentOption[userAgent], () => ({ kind: 'user-agent', userAgent }));
  for (const network of NETWORK_PRESET_IDS) changes.set(ids.networkOption[network], () => ({ kind: 'network', network }));
  changes.set(ids.javascriptDisabled, (profile) => ({ kind: 'javascript-disabled', value: !profile.javascriptDisabled }));
  changes.set(ids.cacheDisabled, (profile) => ({ kind: 'cache-disabled', value: !profile.cacheDisabled }));
  return changes;
}
const PROFILE_CHANGES = profileChanges();

/** Each Location item id, and the geolocation it sets (`null`: the user's own). */
const LOCATION_ITEMS = new Map<string, TabOverrides['geolocation']>(
  (BROWSER_MENU_LOCATION_CHOICES as readonly BrowserMenuLocationChoice[])
    .filter((choice) => choice !== 'custom')
    .map((choice) => [BROWSER_MENU_IDS.locationOption[choice], choice === 'own' ? null : GEOLOCATION_PRESETS.find((preset) => preset.id === choice)!.geolocation]),
);

/** What choosing item `id` asks for, on a tab in state `tab` (pure; whether the item is enabled is the caller's). */
export function browserMenuAction(tab: BrowserMenuActionTab, id: BrowserMenuItemId): BrowserMenuAction {
  const ids = BROWSER_MENU_IDS;
  const current = tab.renderProfile?.profile ?? DEFAULT_RENDER_PROFILE;
  const overrides = (next: TabOverrides): BrowserMenuAction => (sameTabOverrides(next, tab.tabOverrides) ? { kind: 'none' } : { kind: 'set-overrides', overrides: next });

  const change = PROFILE_CHANGES.get(id);
  if (change) {
    const edit = editRenderProfile(current, change(current));
    if (edit.kind === 'set') return { kind: 'set-profile', profile: edit.profile };
    return edit.kind === 'clear' ? { kind: 'clear-profile' } : { kind: 'none' };
  }
  if (LOCATION_ITEMS.has(id)) return overrides({ ...tab.tabOverrides, geolocation: LOCATION_ITEMS.get(id)! });
  switch (id) {
    case ids.pin:
      return tab.renderProfile ? { kind: 'pin', profile: tab.renderProfile.profile, pin: !tab.renderProfile.pinned } : { kind: 'none' };
    case ids.resetProfile:
      return tab.renderProfile ? { kind: 'clear-profile' } : { kind: 'none' };
    case ids.cssDisabled:
      return overrides({ ...tab.tabOverrides, cssDisabled: !tab.tabOverrides.cssDisabled });
    case ids.cookiesDisabled:
      return overrides({ ...tab.tabOverrides, cookiesDisabled: !tab.tabOverrides.cookiesDisabled });
    case ids.resetOverrides:
      return overrides(DEFAULT_TAB_OVERRIDES);
    case ids.userAgentOption.custom:
      return { kind: 'custom', custom: 'user-agent' };
    case ids.locationOption.custom:
      return { kind: 'custom', custom: 'location' };
    default:
      return { kind: 'none' };
  }
}

/** A built native menu, as the popup uses it (`Menu.buildFromTemplate(template)` in main). */
export interface RenderMenuPopup {
  popup(options: { window: HostWindow; x: number; y: number; callback: () => void }): void;
  closePopup(window: HostWindow): void;
}

/** The controller's option: builds the popup's native menu from a template. */
export interface RenderMenuOptions {
  readonly build: (template: MenuItemConstructorOptions[]) => RenderMenuPopup;
}

export interface RenderMenuPopupContext {
  /** The window to open on, or `null`. */
  window(): HostWindow | null;
  /** The model for the active tab now, or `null` when no popup may open (no window, no tab, HTML fullscreen). */
  model(): BrowserMenuModel | null;
  /** Acts on an item chosen for tab `tabId`; answers whether it acted. */
  run(tabId: number | null, item: BrowserMenuItem): boolean;
  /** Runs a task once the current one ends; defaults to `setImmediate`. */
  readonly schedule?: (task: () => void) => void;
}

export interface RenderMenuPopupControl {
  /** `browser.popupRenderMenu`: opens the popup at `at`; resolves once it has closed. */
  open(at: PopupRenderMenuInput): Promise<PopupRenderMenuResult>;
  /** The tab the open popup was built for, or `undefined` when none is open. */
  openFor(): number | null | undefined;
  /** Closes the open popup (`closePopup`) and resolves it `{ custom: false }`; a no-op when none is open. */
  close(): void;
}

const NOT_CUSTOM: PopupRenderMenuResult = { custom: false };

/** The window's content size (window content px = DIP). */
function contentSize(window: HostWindow): readonly [number, number] {
  const [width = 0, height = 0] = window.getContentSize();
  return [width, height];
}

const clamp = (value: number, max: number): number => Math.min(Math.max(Math.round(value), 0), Math.max(0, max));

/**
 * The popup (`browser.popupRenderMenu`): one at a time, built fresh from the model with the popup's
 * labels, opened on the window at the point rounded and clamped to its content size. It resolves
 * `{ custom }` one task after the menu's callback (`setImmediate`), from a flag the Custom… click sets,
 * because on some platforms an item's click is delivered after that callback. The callback, a thrown
 * error and `close` each settle it and clear the open flag; a call while one is open resolves
 * `{ custom: false }` at once.
 */
export function createRenderMenuPopup(options: RenderMenuOptions | undefined, ctx: RenderMenuPopupContext): RenderMenuPopupControl {
  const schedule = ctx.schedule ?? ((task: () => void) => void setImmediate(task));
  let current: { readonly tabId: number | null; readonly cancel: () => void } | null = null;

  return {
    open(at) {
      if (current !== null || !options) return Promise.resolve(NOT_CUSTOM);
      const window = ctx.window();
      const model = ctx.model();
      if (!window || window.isDestroyed() || !model) return Promise.resolve(NOT_CUSTOM);
      const [width, height] = contentSize(window);
      const x = clamp(at.x, width);
      const y = clamp(at.y, height);
      return new Promise<PopupRenderMenuResult>((resolve) => {
        let settled = false;
        let custom = false;
        const settle = (value: boolean): void => {
          if (current === entry) current = null;
          if (settled) return;
          settled = true;
          resolve({ custom: value });
        };
        const template = browserMenuTemplate(model, {
          popup: true,
          click: (item) => {
            if (ctx.run(model.tabId, item) && item.custom !== undefined) custom = true;
          },
        });
        let menu: RenderMenuPopup | null = null;
        const entry = {
          tabId: model.tabId,
          cancel: () => {
            settle(false);
            try {
              if (!window.isDestroyed()) menu?.closePopup(window);
            } catch {
              // Already gone.
            }
          },
        };
        current = entry;
        try {
          menu = options.build(template);
          menu.popup({
            window,
            x,
            y,
            callback: () => {
              // The menu is gone: another may open. A Custom… click may still be on its way.
              if (current === entry) current = null;
              schedule(() => settle(custom));
            },
          });
        } catch {
          settle(false);
        }
      });
    },
    openFor: () => (current === null ? undefined : current.tabId),
    close() {
      current?.cancel();
    },
  };
}
