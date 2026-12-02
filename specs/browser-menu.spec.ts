/**
 * The Browser menu (render settings only; acceptance `browser-menu.feature.md`). One projection of the
 * active tab's render state, `browserMenuModel`, feeds two native menus that main builds from it: a
 * top-level "Browser" menu in the application menu, after Tab, and a popup opened from the address
 * bar's render control (`browser.popupRenderMenu`). Every edit of the profile goes through
 * `editRenderProfile`, so both menus (and the chrome's custom field) make the calls the render-profile
 * bar and quick chips make today, and nothing new.
 *
 * Plain values and pure functions, no Zod: the chrome renderer imports this module (Zod in its bundle
 * would trip the strict Trusted Types CSP). Only types come from `browser.spec.ts`. The IPC schemas that
 * use these values (`PopupRenderMenuInputSchema`, `PopupRenderMenuResultSchema`,
 * `BrowserState.renderCustomRequest`) are in `browser.spec.ts`.
 */
import type { TabState } from './browser.spec';
import {
  DEFAULT_RENDER_PROFILE,
  DEFAULT_TAB_OVERRIDES,
  DEVICE_PRESET_IDS,
  GEOLOCATION_PRESETS,
  NETWORK_LABELS,
  NETWORK_PRESET_IDS,
  QUICK_RENDER_PROFILES,
  USER_AGENT_IDS,
  USER_AGENT_LABELS,
  deviceLabel,
  isDefaultRenderProfile,
  isDefaultTabOverrides,
  sameRenderProfile,
  type DevicePresetId,
  type GeolocationOverride,
  type NetworkPresetId,
  type RenderProfile,
  type TabOverrides,
  type TabRenderProfile,
  type UserAgentId,
} from './render-profile.spec';

// ---- Item ids ----------------------------------------------------------------------------------

/**
 * The quick profiles the menu offers (checkbox items under "Render as"): the three device ones of
 * `QUICK_RENDER_PROFILES`. The fourth, `no-javascript`, is the Disable JavaScript checkbox instead,
 * which edits one field where the palette's quick profile replaces the whole profile.
 */
export const BROWSER_MENU_QUICK_PROFILE_IDS = ['googlebot-smartphone', 'googlebot-desktop', 'mobile-slow'] as const satisfies readonly (typeof QUICK_RENDER_PROFILES)[number]['id'][];
export type BrowserMenuQuickProfileId = (typeof BROWSER_MENU_QUICK_PROFILE_IDS)[number];

/** Location's radio items: the user's own location (no override), the presets, and Custom…. */
export const BROWSER_MENU_LOCATION_CHOICES = ['own', ...GEOLOCATION_PRESETS.map((preset) => preset.id), 'custom'] as const;
export type GeolocationPresetId = (typeof GEOLOCATION_PRESETS)[number]['id'];
export type BrowserMenuLocationChoice = 'own' | GeolocationPresetId | 'custom';

/** The Custom… items: choosing one asks the chrome for a field (`BrowserState.renderCustomRequest`). */
export const RENDER_CUSTOM_KINDS = ['user-agent', 'location'] as const;
export type RenderCustomKind = (typeof RENDER_CUSTOM_KINDS)[number];

function optionIds<const P extends string, const K extends string>(prefix: P, keys: readonly K[]): { readonly [Key in K]: `${P}-${Key}` } {
  return Object.fromEntries(keys.map((key) => [key, `${prefix}-${key}`])) as { readonly [Key in K]: `${P}-${Key}` };
}

/**
 * Every item's id: stable strings (main finds the application menu's items by id to sync them, and
 * tests click them by id), unique in the whole application menu (each starts `browser-`).
 */
export const BROWSER_MENU_IDS = {
  /** The top-level menu (its submenu holds the items below). */
  menu: 'browser-menu',
  renderAsHeading: 'browser-render-as',
  quick: optionIds('browser-quick', BROWSER_MENU_QUICK_PROFILE_IDS),
  device: 'browser-device',
  deviceOption: optionIds('browser-device', DEVICE_PRESET_IDS),
  userAgent: 'browser-user-agent',
  userAgentOption: optionIds('browser-user-agent', USER_AGENT_IDS),
  network: 'browser-network',
  networkOption: optionIds('browser-network', NETWORK_PRESET_IDS),
  javascriptDisabled: 'browser-disable-javascript',
  cacheDisabled: 'browser-disable-cache',
  pin: 'browser-pin-profile',
  resetProfile: 'browser-reset-render-profile',
  tabOnlyHeading: 'browser-this-tab-only',
  cssDisabled: 'browser-disable-css',
  cookiesDisabled: 'browser-block-cookies',
  location: 'browser-location',
  locationOption: optionIds('browser-location', BROWSER_MENU_LOCATION_CHOICES as readonly BrowserMenuLocationChoice[]),
  resetOverrides: 'browser-reset-tab-overrides',
} as const;

/** The two Custom… radio items, by the field each asks for. */
export const BROWSER_MENU_CUSTOM_ITEMS = {
  'user-agent': BROWSER_MENU_IDS.userAgentOption.custom,
  location: BROWSER_MENU_IDS.locationOption.custom,
} as const satisfies Readonly<Record<RenderCustomKind, string>>;

type IdValues<T> = T extends string ? T : { [K in keyof T]: IdValues<T[K]> }[keyof T];
/** Any id in `BROWSER_MENU_IDS` but the top-level menu's own. */
export type BrowserMenuItemId = Exclude<IdValues<typeof BROWSER_MENU_IDS>, typeof BROWSER_MENU_IDS.menu>;

// ---- Labels (frost's own) ----------------------------------------------------------------------

/**
 * The fixed labels. Commands are in Title Case, as the rest of the application menu; values (device
 * sizes, user agents, networks, places, quick profiles) are the spec's own labels, verbatim. No label
 * ever holds page-supplied text (no host, no custom user agent, no coordinates), so none needs escaping.
 */
export const BROWSER_MENU_LABELS = {
  menu: 'Browser',
  renderAsHeading: 'Render as',
  device: 'Device',
  userAgent: 'User Agent',
  network: 'Network',
  javascriptDisabled: 'Disable JavaScript',
  cacheDisabled: 'Disable Cache',
  pin: 'Pin Profile to This Site',
  resetProfile: 'Reset Render Profile',
  tabOnlyHeading: 'This tab only',
  cssDisabled: 'Disable CSS',
  cookiesDisabled: 'Block Cookies',
  location: 'Location',
  locationOwn: 'Your own',
  custom: 'Custom…',
  /** A custom value on a popup parent: "User Agent: Custom", "Location: Custom" (never the value itself). */
  customValue: 'Custom',
  resetOverrides: 'Reset Tab Overrides',
} as const;

/** `parent: value`, the popup's label for a submenu parent (`Device: Window size`). */
export function popupParentLabel(parent: string, value: string): string {
  return `${parent}: ${value}`;
}

// ---- The model ---------------------------------------------------------------------------------

/**
 * What the model reads of the active tab: `TabState`'s own fields (a `TabState` fits, plus `webPage`),
 * and `webPage`: whether the tab's committed page is a web page (`http(s)`), which only main knows
 * for certain (the renderer may use `isWebUrl(tab.url)`); Pin needs one.
 */
export interface BrowserMenuTab {
  readonly id: TabState['id'];
  readonly renderProfile: TabRenderProfile | null;
  readonly tabOverrides: TabOverrides;
  /** HTML fullscreen (`notice` or `full`): every item is disabled. */
  readonly fullscreen: TabState['fullscreen'];
  readonly webPage: boolean;
}

/** `browserMenuModel`'s input. */
export interface BrowserMenuState {
  /** Whether the app window exists; without one every item is disabled. */
  readonly windowPresent: boolean;
  /** The active tab, or `null` (no tab: every item is disabled). */
  readonly tab: BrowserMenuTab | null;
}

export const BROWSER_MENU_ITEM_TYPES = ['normal', 'checkbox', 'radio', 'submenu', 'heading'] as const;
export type BrowserMenuItemType = (typeof BROWSER_MENU_ITEM_TYPES)[number];

/** A radio item's group: the submenu it sits in. Exactly one item of each group is `checked`. */
export const BROWSER_MENU_RADIO_GROUPS = ['device', 'user-agent', 'network', 'location'] as const;
export type BrowserMenuRadioGroup = (typeof BROWSER_MENU_RADIO_GROUPS)[number];

/**
 * One item. `heading` is a disabled label (main draws it as a disabled normal item, after a separator
 * when it is not the first item). `label` is the application menu's (static: Electron copies a label
 * when the item is inserted and never reads it back); `popupLabel` the popup's, which is built fresh on
 * every open and so carries the value on the four submenu parents, and equals `label` on every other
 * item. `checked` is `false` on anything but a checkbox or radio item.
 */
export interface BrowserMenuItem {
  readonly id: BrowserMenuItemId;
  readonly type: BrowserMenuItemType;
  readonly label: string;
  readonly popupLabel: string;
  readonly checked: boolean;
  readonly enabled: boolean;
  /** A radio item's group. */
  readonly group?: BrowserMenuRadioGroup;
  /** A Custom… item: the field it asks the chrome for. */
  readonly custom?: RenderCustomKind;
  /** A submenu's items. */
  readonly submenu?: readonly BrowserMenuItem[];
}

/** The menu for one tab: its items in order, and the tab they were built for (`null`: none). */
export interface BrowserMenuModel {
  readonly tabId: number | null;
  readonly items: readonly BrowserMenuItem[];
}

/** Which Location item a geolocation override is: none, a preset (exactly its coordinates), else Custom…. */
export function locationChoice(geolocation: GeolocationOverride | null): BrowserMenuLocationChoice {
  if (geolocation === null) return 'own';
  const preset = GEOLOCATION_PRESETS.find(
    (p) => p.geolocation.latitude === geolocation.latitude && p.geolocation.longitude === geolocation.longitude && p.geolocation.accuracy === geolocation.accuracy,
  );
  return preset ? preset.id : 'custom';
}

function locationLabel(choice: BrowserMenuLocationChoice): string {
  if (choice === 'own') return BROWSER_MENU_LABELS.locationOwn;
  if (choice === 'custom') return BROWSER_MENU_LABELS.custom;
  return GEOLOCATION_PRESETS.find((preset) => preset.id === choice)!.label;
}

function quickProfile(id: BrowserMenuQuickProfileId): (typeof QUICK_RENDER_PROFILES)[number] {
  return QUICK_RENDER_PROFILES.find((quick) => quick.id === id)!;
}

/**
 * The Browser menu for the active tab, in order:
 * - "Render as" (heading); the three quick profiles (checkbox, checked while the tab's profile is
 *   exactly that one); Device ▸, User Agent ▸, Network ▸ (radio submenus, the profile's value checked);
 *   Disable JavaScript, Disable Cache (checkbox, the profile's fields); Pin Profile to This Site
 *   (checkbox, checked = `pinned`; enabled on a web page with a profile); Reset Render Profile
 *   (enabled with a profile);
 * - "This tab only" (heading): Disable CSS, Block Cookies (checkbox, the overrides' fields);
 *   Location ▸ (radio: Your own, the presets, Custom…); Reset Tab Overrides (enabled while any is on).
 * Without a window, without a tab, or in HTML fullscreen, every item is disabled (and the checks show
 * the defaults when there is no tab). Pure.
 */
export function browserMenuModel(state: BrowserMenuState): BrowserMenuModel {
  const tab = state.tab;
  const usable = state.windowPresent && tab !== null && tab.fullscreen === null;
  const tabProfile = tab?.renderProfile ?? null;
  const profile = tabProfile?.profile ?? DEFAULT_RENDER_PROFILE;
  const overrides = tab?.tabOverrides ?? DEFAULT_TAB_OVERRIDES;
  const location = locationChoice(overrides.geolocation);

  const item = (id: BrowserMenuItemId, type: BrowserMenuItemType, label: string, extra: { checked?: boolean; enabled?: boolean } = {}): BrowserMenuItem => ({
    id,
    type,
    label,
    popupLabel: label,
    checked: extra.checked ?? false,
    enabled: type !== 'heading' && usable && (extra.enabled ?? true),
  });
  const radio = <K extends string>(group: BrowserMenuRadioGroup, keys: readonly K[], ids: { readonly [Key in K]: string }, label: (key: K) => string, chosen: K, custom?: RenderCustomKind) =>
    keys.map((key): BrowserMenuItem => ({
      ...item(ids[key] as BrowserMenuItemId, 'radio', label(key), { checked: key === chosen }),
      group,
      ...(custom !== undefined && key === 'custom' ? { custom } : {}),
    }));
  const submenu = (id: BrowserMenuItemId, label: string, value: string, items: readonly BrowserMenuItem[]): BrowserMenuItem => ({
    ...item(id, 'submenu', label),
    popupLabel: popupParentLabel(label, value),
    submenu: items,
  });

  const ids = BROWSER_MENU_IDS;
  const labels = BROWSER_MENU_LABELS;
  const items: BrowserMenuItem[] = [
    item(ids.renderAsHeading, 'heading', labels.renderAsHeading),
    ...BROWSER_MENU_QUICK_PROFILE_IDS.map((id) => {
      const quick = quickProfile(id);
      return item(ids.quick[id], 'checkbox', quick.label, { checked: sameRenderProfile(profile, quick.profile) });
    }),
    submenu(ids.device, labels.device, deviceLabel(profile.device), radio('device', DEVICE_PRESET_IDS, ids.deviceOption, deviceLabel, profile.device)),
    submenu(
      ids.userAgent,
      labels.userAgent,
      profile.userAgent === 'custom' ? labels.customValue : USER_AGENT_LABELS[profile.userAgent],
      radio('user-agent', USER_AGENT_IDS, ids.userAgentOption, (ua) => USER_AGENT_LABELS[ua], profile.userAgent, 'user-agent'),
    ),
    submenu(ids.network, labels.network, NETWORK_LABELS[profile.network], radio('network', NETWORK_PRESET_IDS, ids.networkOption, (network) => NETWORK_LABELS[network], profile.network)),
    item(ids.javascriptDisabled, 'checkbox', labels.javascriptDisabled, { checked: profile.javascriptDisabled }),
    item(ids.cacheDisabled, 'checkbox', labels.cacheDisabled, { checked: profile.cacheDisabled }),
    item(ids.pin, 'checkbox', labels.pin, { checked: tabProfile?.pinned === true, enabled: tabProfile !== null && tab?.webPage === true }),
    item(ids.resetProfile, 'normal', labels.resetProfile, { enabled: tabProfile !== null }),
    item(ids.tabOnlyHeading, 'heading', labels.tabOnlyHeading),
    item(ids.cssDisabled, 'checkbox', labels.cssDisabled, { checked: overrides.cssDisabled }),
    item(ids.cookiesDisabled, 'checkbox', labels.cookiesDisabled, { checked: overrides.cookiesDisabled }),
    submenu(
      ids.location,
      labels.location,
      location === 'custom' ? labels.customValue : locationLabel(location),
      radio('location', BROWSER_MENU_LOCATION_CHOICES as readonly BrowserMenuLocationChoice[], ids.locationOption, locationLabel, location, 'location'),
    ),
    item(ids.resetOverrides, 'normal', labels.resetOverrides, { enabled: !isDefaultTabOverrides(overrides) }),
  ];
  return { tabId: tab?.id ?? null, items };
}

/** Every item of `model`, submenu items right after their parent: what main syncs by id. */
export function browserMenuItems(model: BrowserMenuModel): readonly BrowserMenuItem[] {
  return model.items.flatMap((entry) => [entry, ...(entry.submenu ?? [])]);
}

// ---- Editing the profile -----------------------------------------------------------------------

/**
 * One edit of the tab's render profile. A quick profile replaces the whole profile; the others change
 * one field. `custom-user-agent` is the chrome's custom field's Set (its text checked first, as the
 * bar's `profileOfDraft` checks it): choosing User Agent ▸ Custom… itself edits nothing.
 */
export type RenderProfileChange =
  | { readonly kind: 'quick'; readonly id: (typeof QUICK_RENDER_PROFILES)[number]['id'] }
  | { readonly kind: 'device'; readonly device: DevicePresetId }
  | { readonly kind: 'user-agent'; readonly userAgent: Exclude<UserAgentId, 'custom'> }
  | { readonly kind: 'custom-user-agent'; readonly text: string }
  | { readonly kind: 'network'; readonly network: NetworkPresetId }
  | { readonly kind: 'javascript-disabled'; readonly value: boolean }
  | { readonly kind: 'cache-disabled'; readonly value: boolean };

/**
 * What to send for an edit: `set` → `browser.setRenderProfile(tab, profile)` with `pin` left out (the
 * tab gets its own profile; the site's stored pin stays as it is); `clear` → `clearRenderProfile(tab)`
 * (the result is the default profile: as today, this site's pin goes too and a page that loaded under
 * the profile reloads); `none` → nothing (the result is the current profile, e.g. an already-ticked
 * quick profile chosen again; the menu's sync then puts the tick back).
 */
export type RenderProfileEdit = { readonly kind: 'set'; readonly profile: RenderProfile } | { readonly kind: 'clear' } | { readonly kind: 'none' };

/** `profile` with `customUserAgent` trimmed for a custom user agent, else `''`. */
export function normalizeRenderProfile(profile: RenderProfile): RenderProfile {
  return { ...profile, customUserAgent: profile.userAgent === 'custom' ? profile.customUserAgent.trim() : '' };
}

/**
 * The edit `change` makes to `current` (the tab's profile in effect; `DEFAULT_RENDER_PROFILE` for
 * none): the next profile, normalised (`normalizeRenderProfile`), compared with `current`. A blank
 * custom user agent is not a profile, so it answers `none`. Pure.
 */
export function editRenderProfile(current: RenderProfile, change: RenderProfileChange): RenderProfileEdit {
  let next: RenderProfile;
  switch (change.kind) {
    case 'quick':
      next = QUICK_RENDER_PROFILES.find((quick) => quick.id === change.id)!.profile;
      break;
    case 'device':
      next = { ...current, device: change.device };
      break;
    case 'user-agent':
      next = { ...current, userAgent: change.userAgent };
      break;
    case 'custom-user-agent':
      if (change.text.trim() === '') return { kind: 'none' };
      next = { ...current, userAgent: 'custom', customUserAgent: change.text };
      break;
    case 'network':
      next = { ...current, network: change.network };
      break;
    case 'javascript-disabled':
      next = { ...current, javascriptDisabled: change.value };
      break;
    case 'cache-disabled':
      next = { ...current, cacheDisabled: change.value };
      break;
  }
  next = normalizeRenderProfile(next);
  if (sameRenderProfile(next, current)) return { kind: 'none' };
  if (isDefaultRenderProfile(next)) return { kind: 'clear' };
  return { kind: 'set', profile: next };
}

// ---- The popup (`browser.popupRenderMenu`) -----------------------------------------------------

/**
 * The largest coordinate `browser.popupRenderMenu` accepts (window content px, the unit
 * `browser.setPageBounds` uses: CSS px = DIP). The chrome sends the render control's bottom-left
 * corner; main rounds it and clamps it to the window's content size.
 */
export const POPUP_RENDER_MENU_MAX_COORDINATE = 100_000;
