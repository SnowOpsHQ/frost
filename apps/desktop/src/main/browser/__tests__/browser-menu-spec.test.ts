// Spec: specs/browser-menu.spec.ts (BROWSER_MENU_IDS, BROWSER_MENU_LABELS, BROWSER_MENU_CUSTOM_ITEMS, browserMenuModel,
// browserMenuItems, locationChoice, editRenderProfile, normalizeRenderProfile, RENDER_CUSTOM_KINDS), specs/render-profile.spec.ts
// (the labels, QUICK_RENDER_PROFILES, GEOLOCATION_PRESETS), specs/browser.spec.ts (TabState: a tab fits the model's input;
// BrowserState.renderCustomRequest)
// Acceptance: the plan's D5 (Contents, Labels, Semantics); `browser-menu.feature.md` is written with the menu itself.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { BrowserStateSchema, type BrowserState, type TabState } from '@app/specs/browser.spec';
import {
  BROWSER_MENU_CUSTOM_ITEMS,
  BROWSER_MENU_IDS,
  BROWSER_MENU_LABELS,
  BROWSER_MENU_LOCATION_CHOICES,
  BROWSER_MENU_QUICK_PROFILE_IDS,
  browserMenuItems,
  browserMenuModel,
  editRenderProfile,
  locationChoice,
  normalizeRenderProfile,
  RENDER_CUSTOM_KINDS,
  type BrowserMenuItem,
  type BrowserMenuModel,
  type BrowserMenuState,
  type BrowserMenuTab,
} from '@app/specs/browser-menu.spec';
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
  type RenderProfile,
  type TabRenderProfile,
} from '@app/specs/render-profile.spec';

const PHONE_BOT: RenderProfile = { ...DEFAULT_RENDER_PROFILE, device: 'phone', userAgent: 'googlebot-smartphone' };
const SECRET_UA = 'Page-Supplied/1.0 <script>';

function profiled(profile: RenderProfile, extra: Partial<TabRenderProfile> = {}): TabRenderProfile {
  return { profile, source: 'tab', pinned: false, needsReload: false, status: 'active', ...extra };
}

function tab(extra: Partial<BrowserMenuTab> = {}): BrowserMenuTab {
  return { id: 4, renderProfile: null, tabOverrides: DEFAULT_TAB_OVERRIDES, fullscreen: null, webPage: true, ...extra };
}

function model(state: Partial<BrowserMenuState> = {}): BrowserMenuModel {
  return browserMenuModel({ windowPresent: true, tab: tab(), ...state });
}

function byId(m: BrowserMenuModel, id: string): BrowserMenuItem {
  const found = browserMenuItems(m).find((entry) => entry.id === id);
  if (!found) throw new Error(`no item ${id}`);
  return found;
}

function checkedIn(m: BrowserMenuModel, parentId: string): string[] {
  return (byId(m, parentId).submenu ?? []).filter((entry) => entry.checked).map((entry) => entry.id);
}

describe('browser menu ids', () => {
  test('every-item-has-a-stable-unique-id', () => {
    const ids = browserMenuItems(model()).map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of [...ids, BROWSER_MENU_IDS.menu]) expect(id).toMatch(/^browser-[a-z0-9-]+$/);
    // The ids other lanes click by, spelled out once.
    expect(BROWSER_MENU_IDS.quick).toEqual({
      'googlebot-smartphone': 'browser-quick-googlebot-smartphone',
      'googlebot-desktop': 'browser-quick-googlebot-desktop',
      'mobile-slow': 'browser-quick-mobile-slow',
    });
    expect(BROWSER_MENU_IDS.deviceOption.phone).toBe('browser-device-phone');
    expect(BROWSER_MENU_IDS.userAgentOption.custom).toBe('browser-user-agent-custom');
    expect(BROWSER_MENU_IDS.networkOption['slow-3g']).toBe('browser-network-slow-3g');
    expect(BROWSER_MENU_IDS.locationOption.own).toBe('browser-location-own');
    expect(BROWSER_MENU_IDS.locationOption['sao-paulo']).toBe('browser-location-sao-paulo');
    expect(BROWSER_MENU_CUSTOM_ITEMS).toEqual({ 'user-agent': 'browser-user-agent-custom', location: 'browser-location-custom' });
  });

  test('the-menu-holds-the-contents-in-order', () => {
    const m = model();
    expect(m.items.map((entry) => [entry.id, entry.type])).toEqual([
      ['browser-render-as', 'heading'],
      ['browser-quick-googlebot-smartphone', 'checkbox'],
      ['browser-quick-googlebot-desktop', 'checkbox'],
      ['browser-quick-mobile-slow', 'checkbox'],
      ['browser-device', 'submenu'],
      ['browser-user-agent', 'submenu'],
      ['browser-network', 'submenu'],
      ['browser-disable-javascript', 'checkbox'],
      ['browser-disable-cache', 'checkbox'],
      ['browser-pin-profile', 'checkbox'],
      ['browser-reset-render-profile', 'normal'],
      ['browser-this-tab-only', 'heading'],
      ['browser-disable-css', 'checkbox'],
      ['browser-block-cookies', 'checkbox'],
      ['browser-location', 'submenu'],
      ['browser-reset-tab-overrides', 'normal'],
    ]);
    // The radio submenus hold every preset, in the spec's order.
    const options = (id: string) => (byId(m, id).submenu ?? []).map((entry) => [entry.id, entry.type, entry.group]);
    expect(options(BROWSER_MENU_IDS.device)).toEqual(DEVICE_PRESET_IDS.map((d) => [`browser-device-${d}`, 'radio', 'device']));
    expect(options(BROWSER_MENU_IDS.userAgent)).toEqual(USER_AGENT_IDS.map((ua) => [`browser-user-agent-${ua}`, 'radio', 'user-agent']));
    expect(options(BROWSER_MENU_IDS.network)).toEqual(NETWORK_PRESET_IDS.map((n) => [`browser-network-${n}`, 'radio', 'network']));
    expect(options(BROWSER_MENU_IDS.location)).toEqual(BROWSER_MENU_LOCATION_CHOICES.map((c) => [`browser-location-${c}`, 'radio', 'location']));
    expect(BROWSER_MENU_LOCATION_CHOICES).toEqual(['own', ...GEOLOCATION_PRESETS.map((p) => p.id), 'custom']);
    // Only the two Custom… items ask for a field.
    expect(browserMenuItems(m).filter((entry) => entry.custom !== undefined).map((entry) => [entry.id, entry.custom])).toEqual([
      ['browser-user-agent-custom', 'user-agent'],
      ['browser-location-custom', 'location'],
    ]);
    // The fourth quick profile is the Disable JavaScript checkbox, not a quick item.
    expect(BROWSER_MENU_QUICK_PROFILE_IDS).toEqual(QUICK_RENDER_PROFILES.filter((q) => q.id !== 'no-javascript').map((q) => q.id));
    // Only checkbox and radio items are ever checked.
    for (const entry of browserMenuItems(model({ tab: tab({ renderProfile: profiled(PHONE_BOT, { pinned: true }) }) }))) {
      if (entry.type !== 'checkbox' && entry.type !== 'radio') expect(entry.checked, entry.id).toBe(false);
    }
  });
});

describe('browser menu labels', () => {
  test('application-menu-labels-are-static-and-popup-parents-carry-the-value', () => {
    const plain = model();
    expect(byId(plain, BROWSER_MENU_IDS.device)).toMatchObject({ label: 'Device', popupLabel: 'Device: Window size' });
    expect(byId(plain, BROWSER_MENU_IDS.userAgent)).toMatchObject({ label: 'User Agent', popupLabel: 'User Agent: frost (default)' });
    expect(byId(plain, BROWSER_MENU_IDS.network)).toMatchObject({ label: 'Network', popupLabel: 'Network: No throttling' });
    expect(byId(plain, BROWSER_MENU_IDS.location)).toMatchObject({ label: 'Location', popupLabel: 'Location: Your own' });

    const busy = model({
      tab: tab({
        renderProfile: profiled({ ...DEFAULT_RENDER_PROFILE, device: 'phone', userAgent: 'googlebot-smartphone', network: 'slow-3g' }),
        tabOverrides: { ...DEFAULT_TAB_OVERRIDES, geolocation: GEOLOCATION_PRESETS[1].geolocation },
      }),
    });
    // The application menu's labels never change with the state.
    for (const id of [BROWSER_MENU_IDS.device, BROWSER_MENU_IDS.userAgent, BROWSER_MENU_IDS.network, BROWSER_MENU_IDS.location]) {
      expect(byId(busy, id).label).toBe(byId(plain, id).label);
    }
    expect(byId(busy, BROWSER_MENU_IDS.device).popupLabel).toBe('Device: Phone 412×915');
    expect(byId(busy, BROWSER_MENU_IDS.userAgent).popupLabel).toBe('User Agent: Googlebot smartphone');
    expect(byId(busy, BROWSER_MENU_IDS.network).popupLabel).toBe('Network: Slow 3G');
    expect(byId(busy, BROWSER_MENU_IDS.location).popupLabel).toBe('Location: London');
    // Every other item reads the same in both menus.
    for (const entry of browserMenuItems(busy)) {
      if (entry.type !== 'submenu') expect(entry.popupLabel, entry.id).toBe(entry.label);
    }
  });

  test('labels-are-title-case-commands-and-verbatim-values', () => {
    const m = model();
    expect(m.items.map((entry) => entry.label)).toEqual([
      'Render as',
      'Googlebot smartphone',
      'Googlebot desktop',
      'Phone on slow 3G',
      'Device',
      'User Agent',
      'Network',
      'Disable JavaScript',
      'Disable Cache',
      'Pin Profile to This Site',
      'Reset Render Profile',
      'This tab only',
      'Disable CSS',
      'Block Cookies',
      'Location',
      'Reset Tab Overrides',
    ]);
    expect(byId(m, BROWSER_MENU_IDS.device).submenu?.map((entry) => entry.label)).toEqual(DEVICE_PRESET_IDS.map(deviceLabel));
    expect(byId(m, BROWSER_MENU_IDS.userAgent).submenu?.map((entry) => entry.label)).toEqual(USER_AGENT_IDS.map((ua) => USER_AGENT_LABELS[ua]));
    expect(byId(m, BROWSER_MENU_IDS.network).submenu?.map((entry) => entry.label)).toEqual(NETWORK_PRESET_IDS.map((n) => NETWORK_LABELS[n]));
    expect(byId(m, BROWSER_MENU_IDS.location).submenu?.map((entry) => entry.label)).toEqual(['Your own', ...GEOLOCATION_PRESETS.map((p) => p.label), 'Custom…']);
    expect(BROWSER_MENU_LABELS.menu).toBe('Browser');
  });

  test('a-custom-user-agent-or-location-never-reaches-a-label', () => {
    const custom = model({
      tab: tab({
        renderProfile: profiled({ ...DEFAULT_RENDER_PROFILE, userAgent: 'custom', customUserAgent: SECRET_UA }),
        tabOverrides: { ...DEFAULT_TAB_OVERRIDES, geolocation: { latitude: 48.8566, longitude: 2.3522, accuracy: 100 } },
      }),
    });
    expect(byId(custom, BROWSER_MENU_IDS.userAgent).popupLabel).toBe('User Agent: Custom');
    expect(byId(custom, BROWSER_MENU_IDS.location).popupLabel).toBe('Location: Custom');
    for (const entry of browserMenuItems(custom)) {
      for (const text of [entry.label, entry.popupLabel]) {
        expect(text).not.toContain('Page-Supplied');
        expect(text).not.toMatch(/48\.85|2\.35/);
      }
    }
  });
});

describe('browser menu model', () => {
  test('each-radio-group-checks-the-tab-value', () => {
    for (const device of DEVICE_PRESET_IDS) {
      const m = model({ tab: tab({ renderProfile: device === 'none' ? null : profiled({ ...DEFAULT_RENDER_PROFILE, device }) }) });
      expect(checkedIn(m, BROWSER_MENU_IDS.device)).toEqual([BROWSER_MENU_IDS.deviceOption[device]]);
    }
    for (const userAgent of USER_AGENT_IDS) {
      const profile = { ...DEFAULT_RENDER_PROFILE, userAgent, customUserAgent: userAgent === 'custom' ? 'X' : '' };
      const m = model({ tab: tab({ renderProfile: userAgent === 'browser' ? null : profiled(profile) }) });
      expect(checkedIn(m, BROWSER_MENU_IDS.userAgent)).toEqual([BROWSER_MENU_IDS.userAgentOption[userAgent]]);
    }
    for (const network of NETWORK_PRESET_IDS) {
      const m = model({ tab: tab({ renderProfile: network === 'none' ? null : profiled({ ...DEFAULT_RENDER_PROFILE, network }) }) });
      expect(checkedIn(m, BROWSER_MENU_IDS.network)).toEqual([BROWSER_MENU_IDS.networkOption[network]]);
    }
    expect(checkedIn(model(), BROWSER_MENU_IDS.location)).toEqual([BROWSER_MENU_IDS.locationOption.own]);
    for (const preset of GEOLOCATION_PRESETS) {
      const m = model({ tab: tab({ tabOverrides: { ...DEFAULT_TAB_OVERRIDES, geolocation: preset.geolocation } }) });
      expect(checkedIn(m, BROWSER_MENU_IDS.location)).toEqual([BROWSER_MENU_IDS.locationOption[preset.id]]);
    }
    // A preset's coordinates with another accuracy are a custom location.
    const near = { ...GEOLOCATION_PRESETS[0].geolocation, accuracy: 50 };
    expect(locationChoice(near)).toBe('custom');
    expect(checkedIn(model({ tab: tab({ tabOverrides: { ...DEFAULT_TAB_OVERRIDES, geolocation: near } }) }), BROWSER_MENU_IDS.location)).toEqual([BROWSER_MENU_IDS.locationOption.custom]);
  });

  test('checkboxes-follow-the-profile-and-the-overrides', () => {
    const plain = model();
    for (const id of [...Object.values(BROWSER_MENU_IDS.quick), BROWSER_MENU_IDS.javascriptDisabled, BROWSER_MENU_IDS.cacheDisabled, BROWSER_MENU_IDS.pin, BROWSER_MENU_IDS.cssDisabled, BROWSER_MENU_IDS.cookiesDisabled]) {
      expect(byId(plain, id).checked, id).toBe(false);
    }
    // A quick profile is checked only while the profile is exactly that one.
    const bot = model({ tab: tab({ renderProfile: profiled(PHONE_BOT) }) });
    expect(Object.values(BROWSER_MENU_IDS.quick).filter((id) => byId(bot, id).checked)).toEqual([BROWSER_MENU_IDS.quick['googlebot-smartphone']]);
    const botNoJs = model({ tab: tab({ renderProfile: profiled({ ...PHONE_BOT, javascriptDisabled: true }) }) });
    expect(Object.values(BROWSER_MENU_IDS.quick).filter((id) => byId(botNoJs, id).checked)).toEqual([]);
    expect(byId(botNoJs, BROWSER_MENU_IDS.javascriptDisabled).checked).toBe(true);
    expect(byId(model({ tab: tab({ renderProfile: profiled({ ...DEFAULT_RENDER_PROFILE, cacheDisabled: true }) }) }), BROWSER_MENU_IDS.cacheDisabled).checked).toBe(true);
    // Overrides.
    const overrides = model({ tab: tab({ tabOverrides: { cssDisabled: true, cookiesDisabled: true, geolocation: null } }) });
    expect(byId(overrides, BROWSER_MENU_IDS.cssDisabled).checked).toBe(true);
    expect(byId(overrides, BROWSER_MENU_IDS.cookiesDisabled).checked).toBe(true);
  });

  test('pin-and-the-resets-follow-the-state', () => {
    const plain = model();
    expect(byId(plain, BROWSER_MENU_IDS.pin)).toMatchObject({ checked: false, enabled: false });
    expect(byId(plain, BROWSER_MENU_IDS.resetProfile).enabled).toBe(false);
    expect(byId(plain, BROWSER_MENU_IDS.resetOverrides).enabled).toBe(false);
    // A profile on a web page: Pin can be ticked, Reset Render Profile is on.
    const own = model({ tab: tab({ renderProfile: profiled(PHONE_BOT) }) });
    expect(byId(own, BROWSER_MENU_IDS.pin)).toMatchObject({ checked: false, enabled: true });
    expect(byId(own, BROWSER_MENU_IDS.resetProfile).enabled).toBe(true);
    // A pinned site: Pin is ticked.
    const pinned = model({ tab: tab({ renderProfile: profiled(PHONE_BOT, { source: 'site', pinned: true }) }) });
    expect(byId(pinned, BROWSER_MENU_IDS.pin)).toMatchObject({ checked: true, enabled: true });
    // No web page: nothing to pin to.
    expect(byId(model({ tab: tab({ renderProfile: profiled(PHONE_BOT), webPage: false }) }), BROWSER_MENU_IDS.pin).enabled).toBe(false);
    // Any override on: Reset Tab Overrides is on.
    for (const tabOverrides of [
      { ...DEFAULT_TAB_OVERRIDES, cssDisabled: true },
      { ...DEFAULT_TAB_OVERRIDES, cookiesDisabled: true },
      { ...DEFAULT_TAB_OVERRIDES, geolocation: GEOLOCATION_PRESETS[2].geolocation },
    ]) {
      expect(byId(model({ tab: tab({ tabOverrides }) }), BROWSER_MENU_IDS.resetOverrides).enabled).toBe(true);
    }
    // Everything else is enabled with a usable tab, headings never.
    for (const entry of browserMenuItems(plain)) {
      const expected = entry.type !== 'heading' && ![BROWSER_MENU_IDS.pin, BROWSER_MENU_IDS.resetProfile, BROWSER_MENU_IDS.resetOverrides].includes(entry.id as never);
      expect(entry.enabled, entry.id).toBe(expected);
    }
  });

  test('no-window-no-tab-or-fullscreen-disables-every-item', () => {
    const busyTab = tab({ renderProfile: profiled(PHONE_BOT, { pinned: true }), tabOverrides: { cssDisabled: true, cookiesDisabled: true, geolocation: null } });
    for (const [name, m] of [
      ['no window', browserMenuModel({ windowPresent: false, tab: busyTab })],
      ['no tab', browserMenuModel({ windowPresent: true, tab: null })],
      ['fullscreen notice', browserMenuModel({ windowPresent: true, tab: { ...busyTab, fullscreen: 'notice' } })],
      ['fullscreen', browserMenuModel({ windowPresent: true, tab: { ...busyTab, fullscreen: 'full' } })],
    ] as const) {
      for (const entry of browserMenuItems(m)) expect(entry.enabled, `${name}: ${entry.id}`).toBe(false);
    }
    // The checks still follow the tab; without one they show the defaults (one radio item per group).
    expect(byId(browserMenuModel({ windowPresent: false, tab: busyTab }), BROWSER_MENU_IDS.pin).checked).toBe(true);
    const none = browserMenuModel({ windowPresent: true, tab: null });
    expect(none.tabId).toBeNull();
    expect(checkedIn(none, BROWSER_MENU_IDS.device)).toEqual([BROWSER_MENU_IDS.deviceOption.none]);
    expect(checkedIn(none, BROWSER_MENU_IDS.location)).toEqual([BROWSER_MENU_IDS.locationOption.own]);
  });

  test('the-model-names-its-tab-and-a-tab-state-fits-its-input', () => {
    const state: TabState = {
      id: 9,
      url: 'https://example.com/',
      title: 'Example',
      loading: false,
      canGoBack: false,
      canGoForward: false,
      error: null,
      crashed: false,
      unresponsive: false,
      permissionPrompt: null,
      fullscreen: null,
      zoom: 1,
      auditVersion: 0,
      documentSeq: 1,
      highlight: 'off',
      highlightPhrase: null,
      renderProfile: profiled(PHONE_BOT),
      tabOverrides: DEFAULT_TAB_OVERRIDES,
      overridesStatus: 'active',
      loadedUnderOverrides: false,
      overridesRevision: 0,
    };
    const m = browserMenuModel({ windowPresent: true, tab: { ...state, webPage: true } });
    expect(m.tabId).toBe(9);
    expect(byId(m, BROWSER_MENU_IDS.quick['googlebot-smartphone']).checked).toBe(true);
  });
});

describe('editRenderProfile', () => {
  test('a-quick-profile-replaces-the-whole-profile', () => {
    const current: RenderProfile = { ...DEFAULT_RENDER_PROFILE, network: '4g', cacheDisabled: true };
    expect(editRenderProfile(current, { kind: 'quick', id: 'googlebot-desktop' })).toEqual({ kind: 'set', profile: QUICK_RENDER_PROFILES[1].profile });
    expect(editRenderProfile(DEFAULT_RENDER_PROFILE, { kind: 'quick', id: 'mobile-slow' })).toEqual({ kind: 'set', profile: QUICK_RENDER_PROFILES[2].profile });
  });

  test('an-already-ticked-quick-profile-is-none', () => {
    for (const quick of QUICK_RENDER_PROFILES) {
      expect(editRenderProfile(quick.profile, { kind: 'quick', id: quick.id }), quick.id).toEqual({ kind: 'none' });
    }
  });

  test('field-edits-change-one-field', () => {
    expect(editRenderProfile(PHONE_BOT, { kind: 'javascript-disabled', value: true })).toEqual({ kind: 'set', profile: { ...PHONE_BOT, javascriptDisabled: true } });
    expect(editRenderProfile(PHONE_BOT, { kind: 'cache-disabled', value: true })).toEqual({ kind: 'set', profile: { ...PHONE_BOT, cacheDisabled: true } });
    expect(editRenderProfile(PHONE_BOT, { kind: 'device', device: 'tablet' })).toEqual({ kind: 'set', profile: { ...PHONE_BOT, device: 'tablet' } });
    expect(editRenderProfile(PHONE_BOT, { kind: 'network', network: 'offline' })).toEqual({ kind: 'set', profile: { ...PHONE_BOT, network: 'offline' } });
    expect(editRenderProfile(PHONE_BOT, { kind: 'user-agent', userAgent: 'bingbot' })).toEqual({ kind: 'set', profile: { ...PHONE_BOT, userAgent: 'bingbot' } });
    // The value it already has: nothing to send.
    expect(editRenderProfile(PHONE_BOT, { kind: 'device', device: 'phone' })).toEqual({ kind: 'none' });
    expect(editRenderProfile(PHONE_BOT, { kind: 'javascript-disabled', value: false })).toEqual({ kind: 'none' });
  });

  test('back-to-the-default-is-clear', () => {
    expect(editRenderProfile({ ...DEFAULT_RENDER_PROFILE, javascriptDisabled: true }, { kind: 'javascript-disabled', value: false })).toEqual({ kind: 'clear' });
    expect(editRenderProfile({ ...DEFAULT_RENDER_PROFILE, device: 'phone' }, { kind: 'device', device: 'none' })).toEqual({ kind: 'clear' });
    expect(editRenderProfile({ ...DEFAULT_RENDER_PROFILE, userAgent: 'custom', customUserAgent: 'X' }, { kind: 'user-agent', userAgent: 'browser' })).toEqual({ kind: 'clear' });
    // From no profile, the default again is none, not clear.
    expect(editRenderProfile(DEFAULT_RENDER_PROFILE, { kind: 'network', network: 'none' })).toEqual({ kind: 'none' });
  });

  test('custom-user-agent-text-is-normalised', () => {
    // Leaving a custom user agent clears its text.
    expect(editRenderProfile({ ...PHONE_BOT, userAgent: 'custom', customUserAgent: 'X' }, { kind: 'user-agent', userAgent: 'mobile' })).toEqual({
      kind: 'set',
      profile: { ...PHONE_BOT, userAgent: 'mobile', customUserAgent: '' },
    });
    // The custom field's Set: trimmed text.
    expect(editRenderProfile(PHONE_BOT, { kind: 'custom-user-agent', text: '  Agent/1.0  ' })).toEqual({ kind: 'set', profile: { ...PHONE_BOT, userAgent: 'custom', customUserAgent: 'Agent/1.0' } });
    expect(editRenderProfile({ ...PHONE_BOT, userAgent: 'custom', customUserAgent: 'Agent/1.0' }, { kind: 'custom-user-agent', text: 'Agent/1.0 ' })).toEqual({ kind: 'none' });
    // A blank custom user agent is not a profile.
    expect(editRenderProfile(PHONE_BOT, { kind: 'custom-user-agent', text: '   ' })).toEqual({ kind: 'none' });
    expect(normalizeRenderProfile({ ...DEFAULT_RENDER_PROFILE, userAgent: 'bingbot', customUserAgent: 'stale' })).toEqual({ ...DEFAULT_RENDER_PROFILE, userAgent: 'bingbot' });
  });
});

describe('BrowserState.renderCustomRequest', () => {
  const base = {
    version: 1,
    tabs: [],
    activeTabId: null,
    focusAddressBarSeq: 0,
    toggleSidebarSeq: 0,
    commandPalette: { seq: 0, returnFocus: 'chrome' },
    notice: null,
    floating: null,
    historyViewSeq: 0,
    closedTabCount: 0,
    searchEngine: 'google',
  } satisfies BrowserState;

  test('render-custom-request-is-optional-and-strict', () => {
    // States built before the menu existed stay valid.
    expect(BrowserStateSchema.safeParse(base).success).toBe(true);
    expect(RENDER_CUSTOM_KINDS).toEqual(['user-agent', 'location']);
    for (const kind of RENDER_CUSTOM_KINDS) {
      const state: BrowserState = { ...base, renderCustomRequest: { kind, tabId: 4, seq: 1 } };
      expect(BrowserStateSchema.parse(state).renderCustomRequest).toEqual({ kind, tabId: 4, seq: 1 });
    }
    for (const bad of [
      { kind: 'network', tabId: 4, seq: 1 },
      { kind: 'location', tabId: 0, seq: 1 },
      { kind: 'location', tabId: 4, seq: 0 },
      { kind: 'location', tabId: 4, seq: 1.5 },
      { kind: 'location', tabId: 4 },
      { kind: 'location', tabId: 4, seq: 1, text: 'x' },
      null,
    ]) {
      expect(BrowserStateSchema.safeParse({ ...base, renderCustomRequest: bad }).success, JSON.stringify(bad)).toBe(false);
    }
  });
});

test('browser-menu-spec-stays-zod-free', () => {
  // The chrome renderer imports the spec: only Zod-free specs for values, Zod ones for types only.
  const source = readFileSync(fileURLToPath(new URL('../../../../../../specs/browser-menu.spec.ts', import.meta.url)), 'utf8');
  expect(source).not.toMatch(/from 'zod'/);
  const valueImports = [...source.matchAll(/^import (?!type )[\s\S]*?from '([^']+)';/gm)].map((match) => match[1]);
  expect(valueImports).toEqual(['./render-profile.spec']);
  expect(readFileSync(fileURLToPath(new URL('../../../../../../specs/render-profile.spec.ts', import.meta.url)), 'utf8')).not.toMatch(/^import /m);
});
