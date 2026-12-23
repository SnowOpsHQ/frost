/**
 * The Settings view (Phase 4 Task 9; acceptance `account-settings.feature.md`; review focus "Telemetry UI
 * matches behaviour"). Plain values with no Zod, so the chrome renderer can use them (its strict Trusted
 * Types CSP blocks Zod's eval probe). The Zod schemas of the `account.settingsWatch` procedure are in
 * `account-settings.schema.ts`; the account, telemetry and Search Console states the view shows are
 * main's (`account-state.schema.ts`, `telemetry-consent.schema.ts`, `gsc.spec.ts`).
 *
 * Clean-room: frost's own names and words.
 */
import type { FeatureFlag } from './entitlements-snapshot.spec';
import type { ScrubRuleId, SpanAttributeKey } from './telemetry-privacy.spec';

/** The sheet's heading. */
export const SETTINGS_TITLE = 'Settings' as const;

/** The section list's groups, in order: what anyone can change first, what needs a key or a proxy last. */
export const SETTINGS_GROUPS = [
  { id: 'general', label: 'General' },
  { id: 'privacy', label: 'Privacy' },
  { id: 'search-data', label: 'Search data' },
] as const satisfies readonly { id: string; label: string }[];
export type SettingsGroupId = (typeof SETTINGS_GROUPS)[number]['id'];

/** The sections, in order (each a heading in the sheet and an entry of its section list), group by group. */
export const SETTINGS_SECTIONS = [
  // First, so the gear's request for it lands on the top of the sheet as it does without accounts.
  { id: 'account', label: 'Account', group: 'general' },
  // The theme (`margin.feature.md`, App Settings).
  { id: 'appearance', label: 'Appearance', group: 'general' },
  // Phase 11 Task 10 (`browser-polish.feature.md`, History retention): retention and project pages.
  { id: 'history', label: 'History', group: 'general' },
  { id: 'telemetry', label: 'Telemetry', group: 'privacy' },
  // Phase 9 Task 11 (`ai-checks.feature.md`, UI): the AI checks mode and its cost note.
  { id: 'ai-checks', label: 'AI checks', group: 'privacy' },
  { id: 'search-console', label: 'Search Console', group: 'search-data' },
  // Phase 12 Task 2 (`data-sources.feature.md`, Settings › Data sources): keys, usage and the cost note.
  { id: 'data-sources', label: 'Data sources', group: 'search-data' },
  // Phase 12 Task 10b (`location-profiles.feature.md`): location profiles (the user's own proxies) and their sign-ins.
  { id: 'locations', label: 'Locations', group: 'search-data' },
] as const satisfies readonly { id: string; label: string; group: SettingsGroupId }[];
export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]['id'];

/**
 * The sections a build can leave out (`account-settings.feature.md`, "Unconfigured sections are left
 * out"): Account while main says accounts are `unconfigured`, Search Console while its status is not
 * `configured`. Each is left out of the section list and the sheet only once main has said so; until
 * main answers it shows (with "Loading…"), never a guess.
 */
export const SETTINGS_OPTIONAL_SECTIONS = ['account', 'search-console'] as const satisfies readonly SettingsSectionId[];
export type SettingsOptionalSection = (typeof SETTINGS_OPTIONAL_SECTIONS)[number];

/** The sections the sheet shows, in `SETTINGS_SECTIONS` order: every one but those `leftOut` names. */
export function settingsSectionsShown(leftOut: Readonly<Partial<Record<SettingsOptionalSection, boolean>>>): SettingsSectionId[] {
  const optional: readonly SettingsSectionId[] = SETTINGS_OPTIONAL_SECTIONS;
  return SETTINGS_SECTIONS.map((entry) => entry.id).filter((id) => !optional.includes(id) || leftOut[id as SettingsOptionalSection] !== true);
}

/**
 * Where a request for `requested` lands: that section while it is shown, else the first shown one (the
 * top of the sheet). The gear, the menu's Settings…, Mod+, and the palette's "Settings" ask for Account,
 * so in a build without accounts they open the sheet at its top.
 */
export function settingsLanding(requested: SettingsSectionId, shown: readonly SettingsSectionId[]): SettingsSectionId {
  return shown.includes(requested) ? requested : (shown[0] ?? requested);
}

/**
 * The section list follows the scroll (`account-settings.feature.md`, "The section list follows the
 * scroll"): the current section is the last whose heading is at or above `line` (a fraction of the
 * content's visible height, from its top), the first while none is, and the last once the content is
 * scrolled to its end. A section asked for (a click in the list, or any request) is current until the
 * content is scrolled again.
 */
export const SETTINGS_SCROLL_SPY = { line: 1 / 3 } as const;

/**
 * The current section for headings at `tops` (each heading's offset from the top of the content's
 * scrolled area, in order) and the content's scroll geometry; `null` with no sections.
 */
export function settingsSectionInView<Id extends string>(
  tops: readonly { readonly id: Id; readonly top: number }[],
  view: { readonly scrollTop: number; readonly clientHeight: number; readonly scrollHeight: number },
): Id | null {
  if (tops.length === 0) return null;
  const end = view.scrollHeight - view.clientHeight;
  if (end > 1 && view.scrollTop >= end - 1) return tops.at(-1)!.id;
  const line = view.scrollTop + view.clientHeight * SETTINGS_SCROLL_SPY.line;
  let current = tops[0]!.id;
  for (const entry of tops) if (entry.top <= line) current = entry.id;
  return current;
}

/**
 * The menu item (macOS: the app menu, after About; elsewhere: the end of Edit). Its click asks main to
 * open Settings in the window the menu acted on (else the focused app window): that window's
 * `account.settingsWatch` counter goes up and its chrome is focused.
 */
export const SETTINGS_MENU = {
  id: 'settings',
  label: 'Settings…',
  accelerator: 'CmdOrCtrl+,',
} as const;

/**
 * App Settings at the foot of the SEO Rail. A click asks for Account
 * exactly as the palette's "Settings" does (clicking it while Settings shows asks again, so focus returns
 * to the section; it never closes the sheet, and it is not a pressed toggle). `title` names the shortcut as
 * the row's toggles do. In a build without accounts the request lands on the first shown section
 * (`settingsLanding`).
 */
export const SETTINGS_BUTTON = {
  testId: 'settings-open',
  label: 'Settings',
  title: 'Settings (Ctrl/⌘+,)',
  section: 'account',
} as const satisfies { testId: string; label: string; title: string; section: SettingsSectionId };

/**
 * The palette's Settings actions (group `browser`): each opens the sheet on its section; `signedOutOnly`
 * is offered only while signed out, `whileShown` only while its section is shown (not left out:
 * `SETTINGS_OPTIONAL_SECTIONS`). "Settings" is always offered (it lands on the top of the sheet).
 */
export const SETTINGS_PALETTE_ACTIONS = [
  { id: 'settings.open', label: 'Settings', description: 'Opens frost’s settings.', section: 'account', signedOutOnly: false, whileShown: false, keywords: ['preferences', 'options', 'account', 'sync'] },
  { id: 'settings.sign-in', label: 'Sign in to frost', description: 'Opens Settings on your account, where you can sign in.', section: 'account', signedOutOnly: true, whileShown: false, keywords: ['account', 'log in', 'login', 'sync'] },
  { id: 'settings.search-console', label: 'Search Console settings', description: 'Opens Settings on Search Console, where you connect or disconnect Google.', section: 'search-console', signedOutOnly: false, whileShown: true, keywords: ['google', 'gsc', 'connect', 'disconnect'] },
  { id: 'settings.telemetry', label: 'Telemetry settings', description: 'Opens Settings on telemetry, where you choose whether frost sends usage and error reports.', section: 'telemetry', signedOutOnly: false, whileShown: false, keywords: ['privacy', 'usage', 'crash', 'errors', 'reports', 'diagnostics'] },
] as const satisfies readonly { id: string; label: string; description: string; section: SettingsSectionId; signedOutOnly: boolean; whileShown: boolean; keywords: readonly string[] }[];

/** At most this many `account.settingsWatch` calls wait at once; one more answers the oldest early. */
export const MAX_PENDING_SETTINGS_WATCHES = 4;

/**
 * The in-app confirmation's button takes no activation (click, Enter, Space) until it has been on
 * screen this long, counted again whenever the window regains focus or becomes visible: a click or key
 * meant for the Sign in button before it (or for another window) never confirms a sign-in.
 */
export const SETTINGS_CONFIRM_ARM_MS = 1_000;

/** A failed read of main's state (a watch, `telemetry.state`) is tried again after this, doubling up to `maxMs`. */
export const SETTINGS_RETRY = { initialMs: 1_000, maxMs: 30_000 } as const;

/** The retry delay after `failures` failures in a row (1, 2, … ): `initialMs`, doubling, capped at `maxMs`. */
export function settingsRetryDelay(failures: number): number {
  return Math.min(SETTINGS_RETRY.maxMs, SETTINGS_RETRY.initialMs * 2 ** Math.max(0, Math.min(failures - 1, 30)));
}

/**
 * Each feature flag in plain words (every `FEATURE_FLAGS` value). The account section lists only the
 * ones an account adds (`ACCOUNT_FEATURES`: sync); the others are free and need no account (2026-10-29).
 */
export const FEATURE_LABELS: Readonly<Record<FeatureFlag, string>> = Object.freeze({
  'ai-agent': 'AI agent',
  'search-console': 'Search Console performance data',
  sync: 'Sync between devices',
});

/** The account section's fixed words. */
export const ACCOUNT_SETTINGS_TEXT = {
  unconfigured: "Accounts aren't configured in this build",
  signedOut: 'frost is free and open source: the AI agent, Search Console and everything else work without an account. Sign in only to sync between devices.',
  awaitingBrowser: 'Finish signing in in your browser.',
  fingerprintHint: 'Your browser should show the same code',
  confirmQuestion: (email: string) => `Sign in to frost as ${email}?`,
  confirmHint: 'Check that this code matches the one your browser showed. Sign in only if you started this.',
  /** The confirmation's button (never the words of the Sign in button it replaces). */
  confirmLabel: 'Confirm sign-in',
  /** Close or Esc while a confirmation waits cancels the sign-in (the close button says so). */
  closeCancels: 'Cancel sign-in and close',
  keychain: "This system has no keychain; you'll be signed out when frost quits",
  /** The signed-in card's list of what the account adds (`ACCOUNT_FEATURES`), as its accessible name. */
  featuresLabel: 'What your account adds',
  /** The account's snapshot as one line (never a plan to buy: every plan has every feature). */
  status: {
    active: 'Your account is active.',
    grace: (until: string) => `Offline — your account's features stay available until ${until}`,
    expired: "Your account's last check has run out and no newer one was confirmed, so sync is off. Refresh to check again.",
    invalid: "Your account couldn't be verified, so sync is off for now. Refresh to try again.",
    none: 'Checking your account…',
  },
} as const;

/**
 * What each span attribute a usage report may carry is, in plain words: every key of
 * `SPAN_ATTRIBUTE_ALLOWLIST` (`telemetry-privacy.spec.ts`), and only those (a key added or removed
 * there fails the type check here and the copy's test).
 */
export const SPAN_ATTRIBUTE_WORDS: Readonly<Record<SpanAttributeKey, string>> = Object.freeze({
  duration_ms: 'how long an operation took (such as starting up)',
  rule_count: 'how many SEO rules ran',
  outcome: 'whether it worked',
  panel: 'which SEO panel was used',
  platform: 'your operating system',
  'app.version': "frost's version",
  command: 'which command was run',
  cached: 'whether an answer came from a cache',
});

/**
 * What each scrub rule removes from an error report, in plain words: every `SCRUB_RULE_IDS` value
 * (`telemetry-privacy.spec.ts`). Rules that remove the same kind of thing share their words.
 */
export const SCRUB_RULE_WORDS: Readonly<Record<ScrubRuleId, string>> = Object.freeze({
  'desktop-token': 'tokens and keys',
  'google-access-token': 'tokens and keys',
  'google-refresh-token': 'tokens and keys',
  'google-auth-code': 'tokens and keys',
  'google-client-secret': 'tokens and keys',
  'pkce-code': 'tokens and keys',
  'auth-header': 'tokens and keys',
  'secret-assignment': 'tokens and keys',
  jwt: 'tokens and keys',
  url: 'URLs',
  email: 'email addresses',
  'home-path': 'file paths',
  'abs-path': 'file paths',
  host: 'host names',
  uuid: 'IDs',
  ipv4: 'IP addresses',
  ipv6: 'IP addresses',
  'query-string': 'URLs',
  'hex-token': 'tokens and keys',
  'base64-token': 'tokens and keys',
});

/** `items` as an English list ("a, b and c"), each once, in order. */
export function wordList(items: readonly string[]): string {
  const once = [...new Set(items)];
  return once.length <= 1 ? (once[0] ?? '') : `${once.slice(0, -1).join(', ')} and ${once.at(-1)}`;
}

/** The telemetry section's fixed words. */
export const TELEMETRY_SETTINGS_TEXT = {
  intro: 'Both are off until you turn them on. Turning one off stops sending at once and drops anything not yet sent.',
  /** What each fact in a switch's description is about. */
  facts: { sent: 'Sent', never: 'Never sent', scrubbed: 'Scrubbed' },
  notConfigured: 'This build has no endpoint for this, so nothing is sent',
  /** Instead of the note above on each switch, once before both. */
  neitherConfigured: 'This build has no endpoint for either, so nothing is sent.',
  runOnly: 'Saved for this run only',
  loading: 'Loading…',
  failed: "frost couldn't read the telemetry settings. Trying again…",
  /** A change main did not confirm, and the read after it failed: the switches are the last ones read. */
  stale: "frost couldn't read the telemetry settings again, so these switches may be out of date. Trying again…",
  /** Like any request, a report reaches the server from this computer's network address. Said once, before both switches. */
  ipAddress: 'The server that receives a report sees your IP address, as with any request.',
} as const;

/** The Search Console section's fixed words. */
export const GSC_SETTINGS_TEXT = {
  unconfigured: "Search Console isn't configured in this build",
  readOnly: "frost asks Google for read-only access: it can read your Search Console data, never change it.",
  connecting: 'Finish connecting in your browser.',
  connected: 'Connected',
  /** Shown only while a connection (or a connect) exists. */
  keychain: 'This system has no keychain; Search Console will be disconnected when frost quits',
} as const;
