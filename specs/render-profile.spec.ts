/**
 * Per-tab render profiles (Phase 2.5 Task 1; acceptance `render-profile.feature.md`). A profile
 * renders a tab's pages the way another device, user agent or network would: main drives the tab's
 * own `webContents.debugger` (CDP in-process, no remote-debugging port) with an allowlist of CDP
 * methods. Plain values and pure functions with no imports, so the chrome renderer can use them
 * without bundling Zod (strict Trusted Types); the Zod schemas are in `render-profile.schema.spec.ts`.
 *
 * Implemented by `apps/desktop/src/main/browser/render-profile*.ts` (main), the `browser.setRenderProfile`
 * / `browser.clearRenderProfile` procedures, `@app/db` (pins), the Browser menu (`browser-menu.spec.ts`)
 * and the chrome's render control, notes row and custom field, the device outline, the tab badge and
 * the status-bar chips.
 */

// ---- What a profile is -----------------------------------------------------------------------

/**
 * Device presets: the viewport (CSS pixels), device-scale factor, mobile flag (the page's
 * `<meta name="viewport">` applies, scrollbars overlay) and touch. `none` keeps the page area's own
 * size and the machine's display: no device emulation at all.
 */
export const DEVICE_PRESET_IDS = ['none', 'desktop', 'phone', 'tablet'] as const;
export type DevicePresetId = (typeof DEVICE_PRESET_IDS)[number];

export interface DevicePreset {
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly deviceScaleFactor: number;
  readonly mobile: boolean;
  readonly touch: boolean;
}

/**
 * The emulated devices (frost's own choice of common sizes): a laptop-class desktop, a common
 * Android-class phone and a common tablet, in portrait. Touch reports `TOUCH_POINTS` points.
 */
export const DEVICE_PRESETS: Readonly<Record<Exclude<DevicePresetId, 'none'>, DevicePreset>> = {
  desktop: { label: 'Desktop', width: 1366, height: 768, deviceScaleFactor: 1, mobile: false, touch: false },
  phone: { label: 'Phone', width: 412, height: 915, deviceScaleFactor: 2.625, mobile: true, touch: true },
  tablet: { label: 'Tablet', width: 820, height: 1180, deviceScaleFactor: 2, mobile: true, touch: true },
};
export const TOUCH_POINTS = 5;

/**
 * User agents: `browser` is frost's own (no override). The others replace the `User-Agent` header
 * and `navigator.userAgent`, with matching client hints (`navigator.userAgentData`, `Sec-CH-UA-*`)
 * built from the same platform and mobile flag. `custom` is the user's text, sent as is (trimmed),
 * with no client hints (there is nothing to derive them from).
 */
export const USER_AGENT_IDS = ['browser', 'mobile', 'googlebot-smartphone', 'googlebot-desktop', 'bingbot', 'custom'] as const;
export type UserAgentId = (typeof USER_AGENT_IDS)[number];

/** The crawler user agents: each shows `CRAWLER_HONESTY_NOTE`. */
export const CRAWLER_USER_AGENTS = ['googlebot-smartphone', 'googlebot-desktop', 'bingbot'] as const satisfies readonly UserAgentId[];

/**
 * Longest custom user agent (characters); only printable ASCII (`CUSTOM_USER_AGENT_PATTERN`), so it
 * is always a valid header value. Longer or other text is rejected (`BAD_REQUEST`), never cut.
 */
export const MAX_CUSTOM_USER_AGENT_LENGTH = 256;
export const CUSTOM_USER_AGENT_PATTERN = /^[\x20-\x7e]*$/;

/**
 * Network conditions. Throughput in bytes per second, latency the added round-trip time in ms
 * (frost's own round numbers, close to the usual "slow 3G / fast 3G / 4G" profiles). `none` is no
 * throttling; `offline` fails every request.
 */
export const NETWORK_PRESET_IDS = ['none', 'offline', 'slow-3g', 'fast-3g', '4g'] as const;
export type NetworkPresetId = (typeof NETWORK_PRESET_IDS)[number];

export interface NetworkPreset {
  readonly label: string;
  readonly offline: boolean;
  readonly latencyMs: number;
  readonly downloadBytesPerSecond: number;
  readonly uploadBytesPerSecond: number;
  /** CDP's `connectionType` (what `navigator.connection` may report). */
  readonly connectionType: 'none' | 'cellular3g' | 'cellular4g';
}

export const NETWORK_PRESETS: Readonly<Record<Exclude<NetworkPresetId, 'none'>, NetworkPreset>> = {
  offline: { label: 'Offline', offline: true, latencyMs: 0, downloadBytesPerSecond: 0, uploadBytesPerSecond: 0, connectionType: 'none' },
  'slow-3g': { label: 'Slow 3G', offline: false, latencyMs: 2_000, downloadBytesPerSecond: 50_000, uploadBytesPerSecond: 50_000, connectionType: 'cellular3g' },
  'fast-3g': { label: 'Fast 3G', offline: false, latencyMs: 560, downloadBytesPerSecond: 180_000, uploadBytesPerSecond: 84_000, connectionType: 'cellular3g' },
  '4g': { label: '4G', offline: false, latencyMs: 170, downloadBytesPerSecond: 1_125_000, uploadBytesPerSecond: 187_500, connectionType: 'cellular4g' },
};

/**
 * A render profile: one device, one user agent, one network condition and two switches. The
 * all-default profile (`DEFAULT_RENDER_PROFILE`) is no profile: setting it clears the tab's.
 * `customUserAgent` is `''` unless `userAgent` is `custom`, when it is non-blank.
 */
export interface RenderProfile {
  readonly device: DevicePresetId;
  readonly userAgent: UserAgentId;
  readonly customUserAgent: string;
  readonly network: NetworkPresetId;
  readonly javascriptDisabled: boolean;
  readonly cacheDisabled: boolean;
}

export const DEFAULT_RENDER_PROFILE: RenderProfile = {
  device: 'none',
  userAgent: 'browser',
  customUserAgent: '',
  network: 'none',
  javascriptDisabled: false,
  cacheDisabled: false,
};

/** Ready-made profiles the chrome offers first (each one click). */
export const QUICK_RENDER_PROFILES = [
  { id: 'googlebot-smartphone', label: 'Googlebot smartphone', profile: { ...DEFAULT_RENDER_PROFILE, device: 'phone', userAgent: 'googlebot-smartphone' } },
  { id: 'googlebot-desktop', label: 'Googlebot desktop', profile: { ...DEFAULT_RENDER_PROFILE, device: 'desktop', userAgent: 'googlebot-desktop' } },
  { id: 'mobile-slow', label: 'Phone on slow 3G', profile: { ...DEFAULT_RENDER_PROFILE, device: 'phone', userAgent: 'mobile', network: 'slow-3g' } },
  { id: 'no-javascript', label: 'JavaScript off', profile: { ...DEFAULT_RENDER_PROFILE, javascriptDisabled: true } },
] as const satisfies readonly { id: string; label: string; profile: RenderProfile }[];

/** Whether `a` and `b` are the same profile. */
export function sameRenderProfile(a: RenderProfile, b: RenderProfile): boolean {
  return (
    a.device === b.device &&
    a.userAgent === b.userAgent &&
    a.customUserAgent === b.customUserAgent &&
    a.network === b.network &&
    a.javascriptDisabled === b.javascriptDisabled &&
    a.cacheDisabled === b.cacheDisabled
  );
}

/** Whether `profile` changes nothing (the default). */
export function isDefaultRenderProfile(profile: RenderProfile): boolean {
  return sameRenderProfile(profile, DEFAULT_RENDER_PROFILE);
}

// ---- User-agent strings and client hints -----------------------------------------------------

/**
 * The user-agent strings. `{version}` is the app's own Chromium version (`process.versions.chrome`),
 * `{major}` its major number: the crawlers' published strings carry the current evergreen version
 * in the same place. Every string is printable ASCII.
 */
export const USER_AGENT_TEMPLATES: Readonly<Record<Exclude<UserAgentId, 'browser' | 'custom'>, string>> = {
  mobile: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{major}.0.0.0 Mobile Safari/537.36',
  'googlebot-smartphone':
    'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{version} Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  'googlebot-desktop': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Googlebot/2.1; +http://www.google.com/bot.html) Chrome/{version} Safari/537.36',
  bingbot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/{version} Safari/537.36',
};

/** The platform each overriding user agent claims, for its client hints and `navigator.platform`. */
export const USER_AGENT_PLATFORMS: Readonly<Record<Exclude<UserAgentId, 'browser' | 'custom'>, { readonly mobile: boolean; readonly platform: 'Android' | 'Linux'; readonly platformVersion: string; readonly navigatorPlatform: string }>> = {
  mobile: { mobile: true, platform: 'Android', platformVersion: '10.0.0', navigatorPlatform: 'Linux armv8l' },
  'googlebot-smartphone': { mobile: true, platform: 'Android', platformVersion: '6.0.1', navigatorPlatform: 'Linux armv8l' },
  'googlebot-desktop': { mobile: false, platform: 'Linux', platformVersion: '', navigatorPlatform: 'Linux x86_64' },
  bingbot: { mobile: false, platform: 'Linux', platformVersion: '', navigatorPlatform: 'Linux x86_64' },
};

/** The client-hints brand for the emulated engine (`Sec-CH-UA`, `navigator.userAgentData.brands`). */
export const CLIENT_HINTS_BRAND = 'Chromium' as const;

/**
 * The GREASE brand the engine itself adds to its client hints ("Not A Brand" with two separator
 * characters and a version picked from the major version), built the way Chromium builds it, so an
 * emulated brand list looks like the engine's own: separators from `GREASE_CHARACTERS` at
 * `major % 11` and `(major + 1) % 11`, version `GREASE_VERSIONS[major % 3]`, and the GREASE brand
 * first for an even major, second for an odd one (verified against Electron 45 / Chromium 156:
 * `Not:A-Brand` version `8`, then `Chromium`).
 */
export const GREASE_CHARACTERS = [' ', '(', ':', '-', '.', '/', ')', ';', '=', '?', '_'] as const;
export const GREASE_VERSIONS = ['8', '99', '24'] as const;

/** The brand list (`major` version, or the full one for `fullVersionList`) the engine reports for `major`. */
export function clientHintsBrands(major: number, version: string, greaseFullVersion = false): { readonly brand: string; readonly version: string }[] {
  const n = Number.isSafeInteger(major) && major >= 0 ? major : 0;
  const greaseVersion = GREASE_VERSIONS[n % GREASE_VERSIONS.length]!;
  const grease = {
    brand: `Not${GREASE_CHARACTERS[n % GREASE_CHARACTERS.length]}A${GREASE_CHARACTERS[(n + 1) % GREASE_CHARACTERS.length]}Brand`,
    version: greaseFullVersion ? `${greaseVersion}.0.0.0` : greaseVersion,
  };
  const engine = { brand: CLIENT_HINTS_BRAND, version };
  return n % 2 === 0 ? [grease, engine] : [engine, grease];
}

/**
 * `chromeVersion` as a dotted version (`140.0.7339.80`), else `0.0.0.0`: a malformed version never
 * reaches a header.
 */
export function normalChromeVersion(chromeVersion: string): string {
  return /^\d{1,4}(\.\d{1,6}){3}$/.test(chromeVersion) ? chromeVersion : '0.0.0.0';
}

/**
 * The `User-Agent` a profile sends, or `null` for frost's own (`browser`). A custom one is the
 * user's text, trimmed.
 */
export function profileUserAgent(profile: RenderProfile, chromeVersion: string): string | null {
  if (profile.userAgent === 'browser') return null;
  if (profile.userAgent === 'custom') return profile.customUserAgent.trim();
  const version = normalChromeVersion(chromeVersion);
  const major = version.split('.')[0]!;
  return USER_AGENT_TEMPLATES[profile.userAgent].replaceAll('{version}', version).replaceAll('{major}', major);
}

// ---- Applying a profile: the CDP allowlist ----------------------------------------------------

/**
 * The only CDP methods frost ever sends to a tab's debugger (Global Constraints: debugger use is
 * main-only, per tab, allowlisted). Enforced in one module (`render-profile-debugger.ts`), which
 * refuses anything else before it reaches the debugger. No domain that observes the page
 * (`Runtime`, `Debugger`, `DOM`, `Page`, `Log` …) is ever enabled: `Network.enable` only while
 * "cache off" needs it, with no buffers (`NETWORK_ENABLE_PARAMS`), and its events are never read.
 */
export const RENDER_PROFILE_CDP_METHODS = [
  'Emulation.setDeviceMetricsOverride',
  'Emulation.clearDeviceMetricsOverride',
  'Emulation.setTouchEmulationEnabled',
  'Emulation.setScriptExecutionDisabled',
  'Network.setUserAgentOverride',
  'Network.emulateNetworkConditions',
  'Network.setCacheDisabled',
  'Network.enable',
  'Network.disable',
  // Tab overrides (Phase 11 Task 6, `TabOverrides` below): never part of a profile, sent in the same
  // merged list. Browser geolocation, and `document.cookie` (HTTP cookies: `COOKIE_BLOCK`).
  'Emulation.setGeolocationOverride',
  'Emulation.clearGeolocationOverride',
  'Emulation.setDocumentCookieDisabled',
] as const;
export type RenderProfileCdpMethod = (typeof RENDER_PROFILE_CDP_METHODS)[number];

/** Whether `method` is on the allowlist (exact match; never a prefix or domain). */
export function isAllowedCdpMethod(method: unknown): method is RenderProfileCdpMethod {
  return typeof method === 'string' && (RENDER_PROFILE_CDP_METHODS as readonly string[]).includes(method);
}

/**
 * CDP methods frost sends only to manage a tab's child targets (cross-site iframes, which run in
 * their own renderer, and dedicated workers), never as part of a profile:
 * - `Target.setAutoAttach`, only with `TARGET_AUTO_ATTACH_PARAMS` (on the tab and on each child
 *   frame, so nested cross-site frames are reached too), so every new child is paused before it runs
 *   anything;
 * - `Runtime.runIfWaitingForDebugger`, only on a child session the tab announced
 *   (`Target.attachedToTarget`), once its profile commands have answered (or after
 *   `CHILD_RESUME_TIMEOUT_MS`). It resumes the child; it does not enable the Runtime domain.
 * The two `Target` events are the only protocol events frost reads.
 */
export const RENDER_PROFILE_SESSION_METHODS = ['Target.setAutoAttach', 'Runtime.runIfWaitingForDebugger'] as const;
export type RenderProfileSessionMethod = (typeof RENDER_PROFILE_SESSION_METHODS)[number];
export const TARGET_AUTO_ATTACH_PARAMS = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true } as const;

/**
 * A paused child is resumed at the latest this long after it was announced, even if its commands
 * have not all answered: a child can never hold up the tab. (Resuming before its commands answered
 * can leave it paused for good in Electron 45, so frost never resumes earlier than that.)
 */
export const CHILD_RESUME_TIMEOUT_MS = 1_000;

/**
 * The profile commands a child frame gets: all of them but the viewport (`Emulation.*DeviceMetrics*`
 * is refused on anything but the tab's top-level target; a cross-site frame keeps the size its
 * parent lays it out at). A dedicated worker gets only the user agent and the cache switch. The tab
 * overrides' commands (geolocation, `document.cookie`) are in the child frames' share too (they are
 * not top-level only), and in no worker's.
 */
export const TOP_LEVEL_ONLY_METHODS = ['Emulation.setDeviceMetricsOverride', 'Emulation.clearDeviceMetricsOverride'] as const satisfies readonly RenderProfileCdpMethod[];
export const WORKER_METHODS = ['Network.setUserAgentOverride', 'Network.setCacheDisabled', 'Network.enable', 'Network.disable'] as const satisfies readonly RenderProfileCdpMethod[];
export const CHILD_FRAME_TYPES = ['iframe'] as const;
export const CHILD_WORKER_TYPES = ['worker'] as const;

/**
 * Whether frost may send `method` with `params` to a session: a profile method anywhere; a session
 * method only as described above (`child`: the session is an announced child).
 */
export function isAllowedCdpCommand(method: unknown, params: unknown, session: 'top' | 'child'): boolean {
  if (isAllowedCdpMethod(method)) return true;
  if (method === 'Target.setAutoAttach') {
    if (typeof params !== 'object' || params === null) return false;
    const entries = Object.entries(params);
    return entries.length === 3 && entries.every(([key, value]) => (TARGET_AUTO_ATTACH_PARAMS as Record<string, unknown>)[key] === value);
  }
  if (method === 'Runtime.runIfWaitingForDebugger') return session === 'child' && typeof params === 'object' && params !== null && Object.keys(params).length === 0;
  return false;
}

/**
 * `Network.enable` keeps nothing: request and response bodies are never buffered (Chromium needs the
 * Network domain enabled to bypass its cache, not to keep any of the traffic).
 */
export const NETWORK_ENABLE_PARAMS = { maxTotalBufferSize: 0, maxResourceBufferSize: 0, maxPostDataSize: 0 } as const;

/** The CDP protocol version frost attaches with. */
export const CDP_PROTOCOL_VERSION = '1.3' as const;

// ---- The emulated viewport ------------------------------------------------------------------------

/**
 * How far a device preset's view stays inside the page area on every side (CSS px; the Browser-menu
 * plan, D6): its outline (`RENDER_DEVICE_OUTLINE_RADIUS`, one pixel outside the view) is drawn in that
 * room, so the page card never clips it. Without a device preset the view fills the page area, as with
 * no profile: there is no frame around a profiled tab's view (it was `RENDER_FRAME`, a 30px header and a
 * 4px accent border, before the render control moved what the header said into the page header).
 */
export const DEVICE_FIT_INSET = 4;

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Where the tab's view goes inside the page area, and what the page is told its viewport is. */
export interface RenderFit {
  /** The view, relative to the page area's top-left corner (integers). */
  readonly view: Rect;
  /**
   * The emulated viewport (CSS px) and the scale it is drawn at, or `null` without a device preset
   * (the view's own size).
   */
  readonly emulation: { readonly width: number; readonly height: number; readonly scale: number } | null;
}

/**
 * The fit of `device` in a page area of `area` (`width` × `height`). Without a device the view fills the
 * area. With one the view is `DEVICE_FIT_INSET` in from every edge at most: it keeps the device's width
 * in CSS px (`scale` = the largest ≤ 1 that fits it), centred, and its height up to the device's or the
 * room's, from the top. Never negative.
 */
export function fitRenderViewport(area: { readonly width: number; readonly height: number }, device: DevicePresetId): RenderFit {
  const areaWidth = Math.max(0, Math.floor(area.width));
  const areaHeight = Math.max(0, Math.floor(area.height));
  if (device === 'none') return { view: { x: 0, y: 0, width: areaWidth, height: areaHeight }, emulation: null };
  const innerWidth = Math.max(0, areaWidth - 2 * DEVICE_FIT_INSET);
  const innerHeight = Math.max(0, areaHeight - 2 * DEVICE_FIT_INSET);
  const preset = DEVICE_PRESETS[device];
  const scale = Math.max(0.05, Math.min(1, innerWidth / preset.width));
  const height = Math.max(1, Math.min(preset.height, Math.floor(innerHeight / scale)));
  const width = Math.min(innerWidth, Math.round(preset.width * scale));
  const viewHeight = Math.min(innerHeight, Math.round(height * scale));
  return {
    view: { x: DEVICE_FIT_INSET + Math.floor((innerWidth - width) / 2), y: DEVICE_FIT_INSET, width, height: viewHeight },
    emulation: { width: preset.width, height, scale },
  };
}

// ---- What the chrome sees ----------------------------------------------------------------------

/**
 * Where a tab's profile comes from: set on the tab (`tab`), or this site's pin (`site`). See
 * `render-profile.feature.md`, Scope and lifetime.
 */
export const RENDER_PROFILE_SOURCES = ['tab', 'site'] as const;
export type RenderProfileSource = (typeof RENDER_PROFILE_SOURCES)[number];

/**
 * Whether the profile is in effect: `applying` (commands sent, not all answered), `active`, or
 * `failed` (the debugger could not be attached or refused a command; the page is shown unemulated
 * and the chrome says so).
 */
export const RENDER_PROFILE_STATUSES = ['applying', 'active', 'failed'] as const;
export type RenderProfileStatus = (typeof RENDER_PROFILE_STATUSES)[number];

/** A tab's render profile as `TabState.renderProfile` reports it (`null`: none). */
export interface TabRenderProfile {
  readonly profile: RenderProfile;
  readonly source: RenderProfileSource;
  /** This site's pin is this profile ("Pin to this site" is on). */
  readonly pinned: boolean;
  /** The page on screen loaded before (part of) the profile was in effect: "Reload to apply". */
  readonly needsReload: boolean;
  readonly status: RenderProfileStatus;
}

/**
 * The profile an audit ran under (`seo.getAudit`'s ready answer, `renderProfile`): `null` for none.
 * `partial`: it was set after the page loaded (the audit saw an unreloaded page).
 */
export interface AuditRenderProfile {
  readonly profile: RenderProfile;
  readonly partial: boolean;
}

/** Most sites with a pinned profile kept (`render_profile_pins`); pinning one more drops the oldest. */
export const MAX_RENDER_PROFILE_PINS = 200;

// ---- Wording (frost's own) ---------------------------------------------------------------------

export const USER_AGENT_LABELS: Readonly<Record<UserAgentId, string>> = {
  browser: 'frost (default)',
  mobile: 'Mobile browser',
  'googlebot-smartphone': 'Googlebot smartphone',
  'googlebot-desktop': 'Googlebot desktop',
  bingbot: 'Bingbot',
  custom: 'Custom…',
};

export const NETWORK_LABELS: Readonly<Record<NetworkPresetId, string>> = {
  none: 'No throttling',
  offline: NETWORK_PRESETS.offline.label,
  'slow-3g': NETWORK_PRESETS['slow-3g'].label,
  'fast-3g': NETWORK_PRESETS['fast-3g'].label,
  '4g': NETWORK_PRESETS['4g'].label,
};

export function deviceLabel(device: DevicePresetId): string {
  if (device === 'none') return 'Window size';
  const preset = DEVICE_PRESETS[device];
  return `${preset.label} ${preset.width}×${preset.height}`;
}

/** The profile in a few words (`Phone 412×915 · Googlebot smartphone · Slow 3G · JavaScript off`). */
export function renderProfileSummary(profile: RenderProfile): string {
  const parts: string[] = [];
  if (profile.device !== 'none') parts.push(deviceLabel(profile.device));
  if (profile.userAgent === 'custom') parts.push('Custom user agent');
  else if (profile.userAgent !== 'browser') parts.push(USER_AGENT_LABELS[profile.userAgent]);
  if (profile.network !== 'none') parts.push(NETWORK_LABELS[profile.network]);
  if (profile.javascriptDisabled) parts.push('JavaScript off');
  if (profile.cacheDisabled) parts.push('Cache off');
  return parts.length === 0 ? 'No overrides' : parts.join(' · ');
}

/** Whether the profile sends a crawler's user agent (`CRAWLER_HONESTY_NOTE` applies). */
export function isCrawlerProfile(profile: RenderProfile): boolean {
  return (CRAWLER_USER_AGENTS as readonly string[]).includes(profile.userAgent);
}

/** Shown wherever a crawler user agent is in effect (the render notes row and the audit's Overview). */
export const CRAWLER_HONESTY_NOTE =
  'A crawler user agent only changes what this tab says it is. Requests still come from your network and the page is rendered by frost, so the real crawler may get different responses and render the page differently.';

/** Shown while the page on screen predates the profile. */
export const RELOAD_TO_APPLY_LABEL = 'Reload to apply' as const;

/**
 * The render control's `data-testid`s (the Browser-menu plan, D6, as lane L5 moved it): `control` is the
 * menu button at the address bar's leading end (a `CHROME_ROW` entry, `tabs.spec.ts`), always present,
 * that pops the render menu up; `label` its visible "Render", which drops in a narrow address bar;
 * `warning` its warning mark while the profile or the overrides failed; `status` the visually hidden
 * `role="status"` announcer. The summary is the status bar's alone: its one render chip
 * (`status-render-profile`) toggles the notes row (`notes`, closed by `notesClose`) and carries what is
 * still to do (`reload`) and the pin mark (`pin`); the row's cell for the crawler carries the crawler tag
 * (`crawler`), its foot the full notes' disclosure (`notesLimits`) and Reload to apply (`notesReload`).
 * `customField` is the group that replaces the page header's content for a Custom… request, with its
 * inputs (`customUserAgent`, or `customLatitude` / `customLongitude` / `customAccuracy`), `customSet`
 * and `customCancel`.
 */
export const RENDER_CONTROL_TEST_IDS = {
  control: 'render-control',
  label: 'render-control-label',
  warning: 'render-control-warning',
  status: 'render-control-status',
  crawler: 'render-crawler-tag',
  pin: 'render-pin-mark',
  reload: 'render-reload-mark',
  notes: 'render-notes',
  notesLimits: 'render-notes-limits',
  notesReload: 'render-notes-reload',
  notesClose: 'render-notes-close',
  customField: 'render-custom-field',
  customUserAgent: 'render-custom-user-agent',
  customLatitude: 'render-custom-latitude',
  customLongitude: 'render-custom-longitude',
  customAccuracy: 'render-custom-accuracy',
  customSet: 'render-custom-set',
  customCancel: 'render-custom-cancel',
} as const;

/**
 * Shown when a render command failed while a profile was applied. Main sends a tab's commands as one list and
 * hears only that not all of them worked: some may be in effect, and it does not know which, so this says no
 * more than that (nor does the mark beside each change, `RENDER_UNCONFIRMED`).
 */
export const PROFILE_FAILED_NOTE = 'Part of this render profile may not be applied: a setting failed and frost can’t tell which. The page may still see the others.' as const;

/** The lab-data caveat of page speed under a profile (the Speed panel's `LAB_DATA_NOTE` otherwise). */
export function profileLabDataNote(profile: RenderProfile): string {
  return `Lab data: one visit, measured in this tab on this machine under the render profile “${renderProfileSummary(profile)}” (device, user agent and network are emulated; CPU is not). Real visitors’ experience (field data) can be very different.`;
}

// ---- Tab overrides (Phase 11 Task 6, Decision 8) ------------------------------------------------

/**
 * Tab-local emulation beside the render profile: CSS off, cookies off and a browser geolocation.
 * **Not** part of `RenderProfile` (nor `RenderProfileSchema`, `sameRenderProfile`,
 * `isDefaultRenderProfile`): it never reaches pins, project profiles, lane keys, captures or sync. Main
 * holds it per tab (`TabState.tabOverrides`); it ends when the tab closes, is never pinned to a site,
 * and a tab opened from another does not inherit it. Every audit records the overrides it ran under
 * (`seo.getAudit`'s ready answer, `tabOverrides`; absent: all off), separately from its profile.
 * Acceptance: `render-profile.feature.md`, Tab overrides.
 */
export interface GeolocationOverride {
  /** Degrees, −90 to 90, at most `GEOLOCATION_LIMITS.decimals` decimals. */
  readonly latitude: number;
  /** Degrees, −180 to 180, at most `GEOLOCATION_LIMITS.decimals` decimals. */
  readonly longitude: number;
  /** Metres, a whole number from `GEOLOCATION_LIMITS.minAccuracy` to `maxAccuracy`. */
  readonly accuracy: number;
}

export interface TabOverrides {
  /** CSS off: the top frame's stylesheets (and adopted sheets) are disabled (`TAB_OVERRIDES_WORLD_ID`). */
  readonly cssDisabled: boolean;
  /** Cookies off: `document.cookie` (CDP) and the HTTP `Cookie` / `Set-Cookie` headers (`COOKIE_BLOCK`). */
  readonly cookiesDisabled: boolean;
  /** What the browser's location API answers (after the page's permission prompt); `null`: no override. */
  readonly geolocation: GeolocationOverride | null;
}

export const DEFAULT_TAB_OVERRIDES: TabOverrides = { cssDisabled: false, cookiesDisabled: false, geolocation: null };

/** Whether `a` and `b` are the same overrides. */
export function sameTabOverrides(a: TabOverrides, b: TabOverrides): boolean {
  const ga = a.geolocation;
  const gb = b.geolocation;
  const sameGeo = ga === gb || (ga !== null && gb !== null && ga.latitude === gb.latitude && ga.longitude === gb.longitude && ga.accuracy === gb.accuracy);
  return a.cssDisabled === b.cssDisabled && a.cookiesDisabled === b.cookiesDisabled && sameGeo;
}

/** Whether `overrides` changes nothing (all off). */
export function isDefaultTabOverrides(overrides: TabOverrides): boolean {
  return sameTabOverrides(overrides, DEFAULT_TAB_OVERRIDES);
}

/** The bounds of a geolocation override (`TabOverridesSchema`): anything else is refused, never clamped or rounded. */
export const GEOLOCATION_LIMITS = { maxLatitude: 90, maxLongitude: 180, minAccuracy: 1, maxAccuracy: 100_000, decimals: 5 } as const;

/** Whether `value` is finite and has at most `GEOLOCATION_LIMITS.decimals` decimals. */
export function hasGeolocationPrecision(value: number): boolean {
  const scale = 10 ** GEOLOCATION_LIMITS.decimals;
  return Number.isFinite(value) && Math.round(value * scale) / scale === value;
}

/** Ready-made locations (frost's own choice of cities; city-centre coordinates rounded to 4 decimals, 100 m accuracy). */
export const GEOLOCATION_PRESETS = [
  { id: 'new-york', label: 'New York', geolocation: { latitude: 40.7128, longitude: -74.006, accuracy: 100 } },
  { id: 'london', label: 'London', geolocation: { latitude: 51.5074, longitude: -0.1278, accuracy: 100 } },
  { id: 'berlin', label: 'Berlin', geolocation: { latitude: 52.52, longitude: 13.405, accuracy: 100 } },
  { id: 'tokyo', label: 'Tokyo', geolocation: { latitude: 35.6762, longitude: 139.6503, accuracy: 100 } },
  { id: 'sydney', label: 'Sydney', geolocation: { latitude: -33.8688, longitude: 151.2093, accuracy: 100 } },
  { id: 'sao-paulo', label: 'São Paulo', geolocation: { latitude: -23.5505, longitude: -46.6333, accuracy: 100 } },
] as const satisfies readonly { id: string; label: string; geolocation: GeolocationOverride }[];

/**
 * The isolated world CSS off runs in (Phase 11 reserves `1_700`–`1_709`, Decision 17). It is in
 * `NON_AGENT_WORLD_IDS` (`agent-page-tools.spec.ts`). Its script is the one emulation that writes to
 * the page: it sets `disabled` on the top frame's stylesheets, on the user's request only.
 */
export const TAB_OVERRIDES_WORLD_ID = 1_701;

/**
 * Cookies off on HTTP (`browser/cookie-block.ts`): a blocking `onBeforeSendHeaders` /
 * `onHeadersReceived` pair on the tab's own session (registered only while a tab of that session has
 * cookies off) removes these headers (any letter case) from the requests and responses of those tabs
 * only (`webContentsId`), subframes and dedicated workers included. A request with no
 * `webContentsId` (a service worker's) is not the tab's and keeps its cookies. A listener that fails
 * passes the request on unchanged and logs one line (fail-open: `COOKIES_OFF_HINT`).
 */
export const COOKIE_BLOCK = {
  requestHeaders: ['cookie'],
  responseHeaders: ['set-cookie'],
  urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'],
} as const;

// ---- Tab overrides: wording (frost's own) -------------------------------------------------------

export const TAB_OVERRIDE_LABELS = { cssDisabled: 'CSS off', cookiesDisabled: 'Cookies off', geolocation: 'Location' } as const;

/** The badge text of CSS off: it disables stylesheets only (inline styles stay). */
export const CSS_OFF_BADGE = 'CSS off (stylesheets)' as const;

export const CSS_OFF_HINT = 'Turns off this page’s stylesheets in this tab: the top page only, while the switch is on. Inline styles, shadow roots and frames keep theirs, and the page can tell.' as const;

/**
 * The cookies-off switch's hint: what it covers, what it costs and when it does not apply. It says
 * plainly that the page's script can still use the Cookie Store API (`cookieStore`): no allowlisted
 * CDP method turns it off (security review).
 */
export const COOKIES_OFF_HINT =
  'Sends no cookies from this tab and keeps none it is sent, as a crawler would. Slightly slows loading in all tabs while on. The page’s script can still read and write cookies through the Cookie Store API, service-worker requests keep their cookies, and if frost cannot apply it to a request, that request is sent as normal.' as const;

/**
 * Shown in the render notes row and in the status-bar chip's title when the overrides' CDP part could not
 * be applied (`TabState.overridesStatus` `failed`; whole-branch review).
 */
export const TAB_OVERRIDES_FAILED_NOTE = 'frost couldn’t confirm cookies off or the location in this tab: the page may get its cookies or your real location.' as const;

/**
 * The mark of a change whose group (the profile, or the overrides) failed, in its cell, the chip, the badge and
 * the control's name: it may or may not be in effect (`PROFILE_FAILED_NOTE`).
 */
export const RENDER_UNCONFIRMED = 'unconfirmed' as const;

export const GEOLOCATION_HINT = 'Changes only what this tab’s pages get from the browser’s location API, once you allow it. Your IP address, time zone and language stay the same.' as const;

/** The custom location field's line: the same limits, for a value not set yet. */
export const GEOLOCATION_FIELD_NOTE = 'Sets the browser’s location API for this tab, once you allow location. IP address, time zone and language stay the same.' as const;

/** Where a value names the location (`48.85660, 2.35220`): five decimals, as entered. */
export function geolocationText(geolocation: GeolocationOverride): string {
  return `${geolocation.latitude.toFixed(GEOLOCATION_LIMITS.decimals)}, ${geolocation.longitude.toFixed(GEOLOCATION_LIMITS.decimals)}`;
}

/** The overrides in a few words (`CSS off (stylesheets) · Cookies off · Location 48.85660, 2.35220`); `''` when all off. */
export function tabOverridesSummary(overrides: TabOverrides): string {
  const parts: string[] = [];
  if (overrides.cssDisabled) parts.push(CSS_OFF_BADGE);
  if (overrides.cookiesDisabled) parts.push(TAB_OVERRIDE_LABELS.cookiesDisabled);
  if (overrides.geolocation) parts.push(`${TAB_OVERRIDE_LABELS.geolocation} ${geolocationText(overrides.geolocation)}`);
  return parts.join(' · ');
}

// ---- The render control and the notes row (the Browser-menu plan, D6; lane L5) ---------------------------

/**
 * The render control (`render-profile.feature.md`, The render control) is one menu button at the address
 * bar's leading end, in front of the security badge: the render icon, the visible label "Render" and a
 * chevron, then a hairline divider. It pops the render menu up at its bottom-left
 * (`browser.popupRenderMenu`); what the menu does is `browser-menu.spec.ts`'s. It shows no summary: it is
 * "on" (`--accent` on `--accent-soft`) while the tab has a profile or any override, and carries a warning
 * mark while either failed to apply. The status bar's one render chip counts the changes, and opens and
 * closes the notes row that names each.
 *
 * `RenderControlTab` is what it reads of the active tab (a `TabState` fits); `RenderControlProps` its
 * props.
 */
export interface RenderControlTab {
  readonly id: number;
  /** HTML fullscreen: the notes row is not rendered, and the custom field closes. */
  readonly fullscreen: 'notice' | 'full' | null;
  readonly renderProfile: TabRenderProfile | null;
  readonly tabOverrides: TabOverrides;
  readonly overridesStatus: RenderProfileStatus;
}

export interface RenderControlProps {
  readonly tab: RenderControlTab | undefined;
}

/**
 * The notes row's toggle, which the status bar's render chip is (`aria-expanded`, `aria-controls`): whether the
 * active tab's row is open, and the click that opens or closes it. The chrome keeps the open state per tab.
 */
export interface RenderNotesToggle {
  readonly open: boolean;
  readonly toggle: () => void;
}

/** The notes row's DOM id: the status chip's `aria-controls`. */
export const RENDER_NOTES_ID = 'render-notes' as const;

/** The pin mark's accessible text and the notes row's line while the profile is this site's pin (the frame's tag before). */
export const PINNED_TO_SITE_LABEL = 'Pinned to this site' as const;

/**
 * The crawler tag while a crawler user agent is in effect: in the notes row, beside the crawler it
 * qualifies, and after a crawler's name wherever the status chip shows one.
 */
export const NOT_THE_REAL_CRAWLER_LABEL = 'Not the real crawler' as const;

/**
 * What the control's `role="status"` span announces (never a button): the crawler tag's text, and the two
 * failures, each in words of its own so a screen reader can tell them apart.
 */
export const RENDER_STATUS_TEXT = {
  crawler: NOT_THE_REAL_CRAWLER_LABEL,
  profileFailed: 'Part of the render profile may not be applied',
  overridesFailed: 'Tab overrides may not be applied',
} as const;

/**
 * The control's accessible name and tooltip with no profile and no overrides (the toggle's, unchanged);
 * otherwise its name and tooltip are the badge's (`badgeLabel`, then the overrides' text), which begin with
 * it, so the visible label is in the name.
 */
export const RENDER_CONTROL_LABEL = 'Render profile' as const;
export const RENDER_CONTROL_TITLE = 'Render as another device, user agent or network' as const;

/** The control's visible label, after its icon (the reference's "Location ▾"). */
export const RENDER_CONTROL_TEXT = 'Render' as const;

/**
 * The address bar's width (CSS px) below which the control's visible label drops and only its icon and
 * chevron stay (a container query on the address bar). With the label the input keeps at least 335px
 * there, a typical origin and a path as long; below it the label's room is the URL's. At the window's
 * minimum (`CHROME_MIN_CONTENT_WIDTH_PX`) the address bar is 360px, so the label is dropped and the input
 * keeps 221px beside the page's audit result; from a 784px window up (the chrome row's fixed 304 plus
 * this) the label shows.
 */
export const RENDER_LABEL_MIN_ADDRESS_WIDTH_PX = 480;

/**
 * The control's sizes (CSS px, the tokens' values), which the address bar's minimum sums
 * (`ADDRESS_MIN_WIDTH_PX`, `render-control-styles.test.ts`): an `--h-chip` pill whose inline room on
 * either side is `inline` (`--space-2`, its 1px transparent border included), the icon `--icon-sm`, the
 * chevron `chevron`, `gap` (`--space-1`) between the icon, the label and the chevron, and `inset`
 * (`--space-1` plus the address bar's 1px border) between it and the address bar's start, which is the
 * room its 4px focus ring needs inside the bar's clip. Folded (no label) it is 44 wide.
 */
export const RENDER_CONTROL_SIZE = { height: 28, inline: 6, icon: 16, chevron: 12, gap: 4, inset: 5, folded: 44 } as const;

/** The notes row's name, and its close button's name and tooltip. */
export const RENDER_NOTES_LABEL = 'Render notes' as const;
export const RENDER_NOTES_CLOSE_LABEL = 'Close render notes' as const;

/**
 * What the row answers: what this tab pretends, one cell per change in force, in this order. Each cell is
 * the change's name (its real value) and one short line; the longer limits are the notes below.
 */
export const RENDER_CHANGE_KEYS = ['device', 'user-agent', 'network', 'javascript', 'cache', 'css', 'cookies', 'location'] as const;
export type RenderChangeKey = (typeof RENDER_CHANGE_KEYS)[number];
export const RENDER_CHANGE_NOTES = {
  device: 'The page is laid out at this size.',
  crawler: 'Only the user agent changes. Requests still come from your network and frost renders the page.',
  mobile: 'Pages are told this is a mobile browser.',
  /** Before the custom user agent itself. */
  custom: 'This tab says it is:',
  network: 'Loading is slowed to this speed.',
  offline: 'Pages load as if there were no network.',
  javascript: 'Pages load without running their scripts.',
  cache: 'Files are fetched again, not read from the cache.',
  css: 'The top page’s stylesheets are off. Inline styles and frames keep theirs.',
  cookies: 'This tab sends none and keeps none, with exceptions. Slightly slows loading in all tabs.',
  location: 'Pages get this position once you allow location.',
} as const;

/** The name of the row's scrolling part: the cells and the notes. */
export const RENDER_CHANGES_LABEL = 'What this tab changes' as const;

/** The disclosure in the row's foot that opens the full notes of the changes that have one. */
export const RENDER_NOTES_LIMITS_LABEL = 'Limits and exceptions' as const;

/** The status chip: one change is named, more are counted; the suffix when only some of them are unconfirmed (`RENDER_UNCONFIRMED`). */
export const RENDER_CHANGES_COUNT = '{count} render changes' as const;
export const RENDER_PARTLY_UNCONFIRMED = 'some unconfirmed' as const;

/**
 * The full notes, in this order, whichever apply to the active tab: this site's pin, the crawler
 * caveat, the profile's failure, CSS off (with its hint), cookies off, the location's hint while one is
 * set, and the overrides' failure. The row shows the failures above its cells and the pin in its foot; the
 * others are what `RENDER_NOTES_LIMITS_LABEL` opens. The text wraps; nothing is truncated.
 */
export const RENDER_NOTE_KEYS = ['pinned', 'crawler', 'profile-failed', 'css-off', 'cookies-off', 'location', 'overrides-failed'] as const;
export type RenderNoteKey = (typeof RENDER_NOTE_KEYS)[number];

/**
 * The notes that must not be missed: the row opens by itself each time one of them starts to apply to a
 * tab (absent, then present), also while that tab is in the background (the row is open when it is
 * shown). The others are behind the status bar's chip.
 */
export const RENDER_NOTES_THAT_OPEN = ['profile-failed', 'cookies-off', 'overrides-failed'] as const satisfies readonly RenderNoteKey[];

/** The notes row's tallest: `min(40%, 240px)` of the page frame (the box it is in); it scrolls inside, reachable by keyboard. */
export const RENDER_NOTES_MAX_HEIGHT = { percent: 40, px: 240 } as const;

/**
 * The row's height (CSS px) from which its foot stays in view over what scrolls: the foot (37, or 69 on two lines
 * in a narrow sheet) and at least three lines of notes. A shorter row (46 under a devtools drawer at its tallest,
 * `DEVTOOLS_HEIGHT.pageMinVisible`) starts with the notes, and its foot scrolls with them.
 */
export const RENDER_NOTES_FOOT_STAYS_FROM = 120;

/**
 * The custom field's group name, by the Custom… item that asked for it (`BrowserState.renderCustomRequest`'s
 * `kind`), and its two buttons.
 */
export const RENDER_CUSTOM_FIELD_LABELS = { 'user-agent': 'Custom user agent', location: 'Custom location' } as const;
export const RENDER_CUSTOM_SET_LABELS = { 'user-agent': 'Set', location: 'Set location' } as const;
export const RENDER_CUSTOM_CANCEL_LABEL = 'Cancel' as const;
/** The custom location's city chips (`GEOLOCATION_PRESETS`: a starting point, applied by Set location), and its position grid. */
export const RENDER_CUSTOM_CITIES_LABEL = 'Start from a city' as const;
export const RENDER_CUSTOM_GRID = { width: 120, height: 84, label: 'Position on a latitude and longitude grid', empty: 'no position yet' } as const;
