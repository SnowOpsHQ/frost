import type { RenderCustomKind } from '@app/specs/browser-menu.spec';
import {
  COOKIES_OFF_HINT,
  CRAWLER_HONESTY_NOTE,
  CSS_OFF_BADGE,
  CSS_OFF_HINT,
  deviceLabel,
  GEOLOCATION_HINT,
  geolocationText,
  isCrawlerProfile,
  NETWORK_LABELS,
  NOT_THE_REAL_CRAWLER_LABEL,
  PINNED_TO_SITE_LABEL,
  PROFILE_FAILED_NOTE,
  RELOAD_TO_APPLY_LABEL,
  RENDER_CHANGE_KEYS,
  RENDER_CHANGE_NOTES,
  RENDER_CHANGES_COUNT,
  RENDER_CONTROL_LABEL,
  RENDER_CONTROL_TITLE,
  RENDER_NOTE_KEYS,
  RENDER_NOTES_THAT_OPEN,
  RENDER_PARTLY_UNCONFIRMED,
  RENDER_STATUS_TEXT,
  RENDER_UNCONFIRMED,
  TAB_OVERRIDES_FAILED_NOTE,
  TAB_OVERRIDE_LABELS,
  USER_AGENT_LABELS,
  type RenderChangeKey,
  type RenderControlTab,
  type RenderNoteKey,
} from '@app/specs/render-profile.spec';
import { badgeLabel, overridesChipText, overridesFailedNote } from './render-profile-view';

// What the address bar's render control and the notes row show of the active tab (spec
// `render-profile.feature.md`, The render control, The status bar's render chip; the Browser-menu plan,
// D6, as lane L5 moved it), when the notes row opens by itself, and which Custom… request opens the custom
// field. Pure, so it is unit tested; the components (`components/RenderControl.tsx`) only render it.

// ---- The control ------------------------------------------------------------------------------------

/** The control for one tab: one menu button, at rest, on or failed; it shows no summary. */
export interface RenderControlView {
  /** `rest`: no profile and no overrides; `on`: a profile or any override; `failed`: either failed to apply. */
  readonly state: 'rest' | 'on' | 'failed';
  /** Its accessible name and tooltip: the toggle's at rest, else `badgeLabel` (the pin from `pinned`), then the overrides' text. */
  readonly label: string;
  readonly title: string;
  /** The profile's commands are still unanswered (`aria-busy`). */
  readonly busy: boolean;
  /** What the `role="status"` span says (`''`: nothing). */
  readonly status: string;
}

/** The profile's part of the control's name: `badgeLabel`, whose "(pinned to this site)" follows `pinned` here, not `source`. */
function profileLabel(tab: RenderControlTab): string | null {
  const state = tab.renderProfile;
  return state ? badgeLabel({ ...state, source: state.pinned ? 'site' : 'tab' }) : null;
}

/** The render control for `tab` (`undefined`: no tab, at rest). */
export function renderControlView(tab: RenderControlTab | undefined): RenderControlView {
  const state = tab?.renderProfile ?? null;
  const overrides = tab ? overridesChipText(tab.tabOverrides, tab.overridesStatus) : null;
  if (!tab || (state === null && overrides === null)) return { state: 'rest', label: RENDER_CONTROL_LABEL, title: RENDER_CONTROL_TITLE, busy: false, status: '' };
  const profileFailed = state?.status === 'failed';
  const overridesFailed = overridesFailedNote(tab.tabOverrides, tab.overridesStatus) !== null;
  const crawler = state !== null && isCrawlerProfile(state.profile);
  // Every name begins with `RENDER_CONTROL_LABEL` (`badgeLabel` does), overrides alone included, so the visible "Render" is in it.
  const profile = profileLabel(tab);
  const label = profile === null ? `${RENDER_CONTROL_LABEL}: ${overrides}` : overrides === null ? profile : `${profile} · ${overrides}`;
  const status = [crawler ? RENDER_STATUS_TEXT.crawler : null, profileFailed ? RENDER_STATUS_TEXT.profileFailed : null, overridesFailed ? RENDER_STATUS_TEXT.overridesFailed : null]
    .filter((part) => part !== null)
    .join('. ');
  return { state: profileFailed || overridesFailed ? 'failed' : 'on', label, title: label, busy: state?.status === 'applying', status };
}

// ---- What this tab pretends --------------------------------------------------------------------------

/** One change in force: its real value, a short line about it, and whether it is what it says. */
export interface RenderChange {
  readonly key: RenderChangeKey;
  readonly title: string;
  readonly note: string;
  /** A custom user agent's own text, after `note`. */
  readonly value?: string;
  /** A crawler's user agent: not the real crawler. */
  readonly crawler: boolean;
  /**
   * Something in the group this belongs to (the profile, or the overrides) failed: this change may or may not
   * be in effect. Main sends the commands together and doesn't say which one was refused.
   */
  readonly unconfirmed: boolean;
}

/** Every change `tab`'s profile and overrides make, in `RENDER_CHANGE_KEYS` order. */
export function renderChanges(tab: RenderControlTab | undefined): readonly RenderChange[] {
  if (!tab) return [];
  const profile = tab.renderProfile?.profile;
  const profileFailed = tab.renderProfile?.status === 'failed';
  const { cssDisabled, cookiesDisabled, geolocation } = tab.tabOverrides;
  const overridesFailed = tab.overridesStatus === 'failed';
  const notes = RENDER_CHANGE_NOTES;
  const of = (key: RenderChangeKey, title: string, note: string, unconfirmed: boolean, more: Partial<RenderChange> = {}): RenderChange => ({ key, title, note, crawler: false, unconfirmed, ...more });
  const userAgent = (): RenderChange | null => {
    if (!profile || profile.userAgent === 'browser') return null;
    if (profile.userAgent === 'custom') return of('user-agent', 'Custom user agent', notes.custom, profileFailed, { value: profile.customUserAgent });
    const crawler = isCrawlerProfile(profile);
    return of('user-agent', USER_AGENT_LABELS[profile.userAgent], crawler ? notes.crawler : notes.mobile, profileFailed, { crawler });
  };
  const all: Readonly<Record<RenderChangeKey, RenderChange | null>> = {
    device: profile && profile.device !== 'none' ? of('device', deviceLabel(profile.device), notes.device, profileFailed) : null,
    'user-agent': userAgent(),
    network: profile && profile.network !== 'none' ? of('network', NETWORK_LABELS[profile.network], profile.network === 'offline' ? notes.offline : notes.network, profileFailed) : null,
    javascript: profile?.javascriptDisabled ? of('javascript', 'JavaScript off', notes.javascript, profileFailed) : null,
    cache: profile?.cacheDisabled ? of('cache', 'Cache off', notes.cache, profileFailed) : null,
    // CSS off is not part of what `overridesStatus` reports (`TAB_OVERRIDES_FAILED_NOTE`).
    css: cssDisabled ? of('css', CSS_OFF_BADGE, notes.css, false) : null,
    cookies: cookiesDisabled ? of('cookies', TAB_OVERRIDE_LABELS.cookiesDisabled, notes.cookies, overridesFailed) : null,
    location: geolocation ? of('location', `${TAB_OVERRIDE_LABELS.geolocation} ${geolocationText(geolocation)}`, notes.location, overridesFailed) : null,
  };
  return RENDER_CHANGE_KEYS.map((key) => all[key]).filter((change) => change !== null);
}

/** Whether the page on screen predates the profile (and the profile is one a reload can apply). */
export function renderNeedsReload(tab: RenderControlTab | undefined): boolean {
  return tab?.renderProfile?.needsReload === true && tab.renderProfile.status !== 'failed';
}

/** The status bar's one render chip (`null`: the tab changes nothing). */
export interface RenderChipView {
  /** One change's name, or how many; it truncates. */
  readonly text: string;
  /** Behind a count, the crawler and its tag for the accessible name: who the tab says it is is never only counted. */
  readonly crawler: string | null;
  /** "unconfirmed" or "some unconfirmed"; it never truncates. */
  readonly problem: string | null;
  /** "Reload to apply"; it never truncates. */
  readonly todo: string | null;
  readonly pinned: boolean;
  /** The whole of it: the control's name, then the crawler tag and the overrides' failure, a line each. */
  readonly title: string;
}

export function renderChip(tab: RenderControlTab | undefined): RenderChipView | null {
  const changes = renderChanges(tab);
  const [only] = changes;
  if (!tab || !only) return null;
  const unconfirmed = changes.filter((change) => change.unconfirmed).length;
  const crawler = changes.find((change) => change.crawler);
  const named = crawler ? `${crawler.title} · ${NOT_THE_REAL_CRAWLER_LABEL}` : null;
  const lines = [renderControlView(tab).title, crawler ? NOT_THE_REAL_CRAWLER_LABEL : null, overridesFailedNote(tab.tabOverrides, tab.overridesStatus)];
  return {
    text: changes.length === 1 ? (named ?? only.title) : RENDER_CHANGES_COUNT.replace('{count}', String(changes.length)),
    crawler: changes.length === 1 ? null : named,
    problem: unconfirmed === 0 ? null : unconfirmed === changes.length ? RENDER_UNCONFIRMED : RENDER_PARTLY_UNCONFIRMED,
    todo: renderNeedsReload(tab) ? RELOAD_TO_APPLY_LABEL : null,
    pinned: tab.renderProfile?.pinned === true,
    title: lines.filter((line) => line !== null).join('\n'),
  };
}

// ---- The notes row ------------------------------------------------------------------------------------

/** One note: its text, an optional detail after it, and its tone (`warn` and `danger` are drawn -ink on -soft). */
export interface RenderNote {
  readonly key: RenderNoteKey;
  readonly text: string;
  readonly detail?: string;
  readonly tone: 'info' | 'warn' | 'danger';
}

/** The notes that apply to `tab`, in `RENDER_NOTE_KEYS` order. */
export function renderNotes(tab: RenderControlTab | undefined): readonly RenderNote[] {
  if (!tab) return [];
  const state = tab.renderProfile;
  const overrides = tab.tabOverrides;
  const geolocation = overrides.geolocation;
  const all: Readonly<Record<RenderNoteKey, RenderNote | null>> = {
    pinned: state?.pinned === true ? { key: 'pinned', text: PINNED_TO_SITE_LABEL, tone: 'info' } : null,
    crawler: state !== null && isCrawlerProfile(state.profile) ? { key: 'crawler', text: CRAWLER_HONESTY_NOTE, tone: 'info' } : null,
    'profile-failed': state?.status === 'failed' ? { key: 'profile-failed', text: PROFILE_FAILED_NOTE, tone: 'danger' } : null,
    'css-off': overrides.cssDisabled ? { key: 'css-off', text: CSS_OFF_BADGE, detail: CSS_OFF_HINT, tone: 'info' } : null,
    'cookies-off': overrides.cookiesDisabled ? { key: 'cookies-off', text: COOKIES_OFF_HINT, tone: 'warn' } : null,
    location: geolocation ? { key: 'location', text: `${TAB_OVERRIDE_LABELS.geolocation} ${geolocationText(geolocation)}`, detail: GEOLOCATION_HINT, tone: 'info' } : null,
    'overrides-failed': overridesFailedNote(overrides, tab.overridesStatus) !== null ? { key: 'overrides-failed', text: TAB_OVERRIDES_FAILED_NOTE, tone: 'danger' } : null,
  };
  return RENDER_NOTE_KEYS.map((key) => all[key]).filter((note) => note !== null);
}

/** Each tab's notes row: open or not, and which of `RENDER_NOTES_THAT_OPEN` applied when last seen. */
export interface RenderNotesEntry {
  readonly open: boolean;
  readonly warnings: readonly RenderNoteKey[];
}

/** The chrome's notes rows, by tab id: kept in the chrome, gone with the tab. */
export type RenderNotesStore = ReadonlyMap<number, RenderNotesEntry>;

export const NO_RENDER_NOTES: RenderNotesStore = new Map();

function warningsOf(tab: RenderControlTab): readonly RenderNoteKey[] {
  const present = new Set(renderNotes(tab).map((note) => note.key));
  return RENDER_NOTES_THAT_OPEN.filter((key) => present.has(key));
}

/**
 * The store after a browser state with `tabs` (every tab, the background ones too): a tab's row opens when
 * one of `RENDER_NOTES_THAT_OPEN` starts to apply to it (absent when last seen, or the tab is new), stays
 * as it was otherwise (a tab switch changes nothing), and is closed once the tab changes nothing at all, so a
 * later mark-only note does not reopen a row nobody asked for. Closed tabs are forgotten. Returns `store`
 * itself when nothing changed.
 */
export function trackRenderNotes(store: RenderNotesStore, tabs: readonly RenderControlTab[]): RenderNotesStore {
  const next = new Map<number, RenderNotesEntry>();
  let changed = store.size !== tabs.length;
  for (const tab of tabs) {
    const before = store.get(tab.id);
    const warnings = warningsOf(tab);
    const joined = warnings.some((key) => !(before?.warnings ?? []).includes(key));
    const open = renderChanges(tab).length === 0 ? false : joined || (before?.open ?? false);
    const same = before !== undefined && before.open === open && before.warnings.length === warnings.length && before.warnings.every((key, i) => warnings[i] === key);
    next.set(tab.id, same ? before : { open, warnings });
    if (!same) changed = true;
  }
  if (!changed) for (const id of store.keys()) if (!next.has(id)) changed = true;
  return changed ? next : store;
}

/** The store with `tabId`'s row opened or closed (the status chip, the row's close button); a tab not in it is left out. */
export function setRenderNotesOpen(store: RenderNotesStore, tabId: number, open: boolean): RenderNotesStore {
  const entry = store.get(tabId);
  if (!entry || entry.open === open) return store;
  return new Map(store).set(tabId, { ...entry, open });
}

/** Whether `tabId`'s notes row is open. */
export function renderNotesOpen(store: RenderNotesStore, tabId: number | undefined): boolean {
  return tabId !== undefined && store.get(tabId)?.open === true;
}

// ---- The custom field -----------------------------------------------------------------------------------

/** A `BrowserState.renderCustomRequest`. */
export interface RenderCustomRequest {
  readonly kind: RenderCustomKind;
  readonly tabId: number;
  readonly seq: number;
}

/** What the chrome has consumed: nothing until the first browser state (`ready`), then the newest `seq`. */
export interface RenderCustomSeen {
  readonly ready: boolean;
  readonly seq: number;
}

export const RENDER_CUSTOM_UNSEEN: RenderCustomSeen = { ready: false, seq: 0 };

/**
 * The step for one browser state: a request already there in the first state the chrome sees is consumed
 * without opening (it is from before this chrome); after that, a request whose `seq` is newer than the last
 * consumed (the first defined one included: `seq` starts at 1) is consumed, and opens the field only when
 * it is for the active tab; one for another tab is consumed without opening, so it cannot open on return.
 */
export function consumeRenderCustomRequest(
  seen: RenderCustomSeen,
  request: RenderCustomRequest | undefined,
  activeTabId: number | null,
): { readonly seen: RenderCustomSeen; readonly open: { readonly kind: RenderCustomKind; readonly tabId: number; readonly seq: number } | null } {
  if (!seen.ready) return { seen: { ready: true, seq: request?.seq ?? 0 }, open: null };
  if (!request || request.seq <= seen.seq) return { seen, open: null };
  return { seen: { ready: true, seq: request.seq }, open: request.tabId === activeTabId ? { kind: request.kind, tabId: request.tabId, seq: request.seq } : null };
}

/** Whether an open custom field for `tabId` must close without applying: another tab is active, the tab closed, or it is in HTML fullscreen. */
export function renderCustomFieldEnds(tabId: number, activeTabId: number | null, tab: Pick<RenderControlTab, 'fullscreen'> | undefined): boolean {
  return activeTabId !== tabId || tab === undefined || tab.fullscreen !== null;
}
