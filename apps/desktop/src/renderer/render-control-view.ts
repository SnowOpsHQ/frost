import type { RenderCustomKind } from '@app/specs/browser-menu.spec';
import {
  COOKIES_OFF_HINT,
  CRAWLER_HONESTY_NOTE,
  CSS_OFF_BADGE,
  CSS_OFF_HINT,
  GEOLOCATION_HINT,
  geolocationText,
  isCrawlerProfile,
  PINNED_TO_SITE_LABEL,
  PROFILE_FAILED_NOTE,
  RENDER_CONTROL_LABEL,
  RENDER_CONTROL_SIZE,
  RENDER_CONTROL_TITLE,
  RENDER_NOTE_KEYS,
  RENDER_NOTES_THAT_OPEN,
  RENDER_RESET_LABELS,
  RENDER_RESET_TITLES,
  RENDER_STATUS_TEXT,
  renderProfileSummary,
  TAB_OVERRIDES_FAILED_NOTE,
  TAB_OVERRIDES_NOT_APPLIED,
  TAB_OVERRIDE_LABELS,
  type RenderControlTab,
  type RenderNoteKey,
} from '@app/specs/render-profile.spec';
import { badgeLabel, overridesChipText, overridesFailedNote } from './render-profile-view';

// What the page header's render control and the notes row show of the active tab (spec
// `render-profile.feature.md`, The render control; the Browser-menu plan, D6), when the notes row opens by
// itself, which Custom… request opens the custom field, and when the chip folds. Pure, so it is unit
// tested; the components (`components/RenderControl.tsx`) only render it and measure.

// ---- The control ------------------------------------------------------------------------------------

/** Reset (×): its name, tooltip and the one call it makes. */
export interface RenderResetView {
  readonly target: 'profile' | 'overrides';
  readonly label: string;
  readonly title: string;
}

/** The control for one tab: an icon button, or a chip and its sibling buttons. */
export type RenderControlView =
  | { readonly kind: 'icon'; readonly label: string; readonly title: string }
  | {
      readonly kind: 'chip';
      /** The chip's accessible name and tooltip: the toggle's (`badgeLabel` with the pin from `pinned`, then the overrides' text). */
      readonly label: string;
      /** What the chip shows: the summary, then the overrides' text, each with "· not applied" when it failed. */
      readonly text: string;
      /** A danger chip: the profile or the overrides failed. */
      readonly failed: boolean;
      /** The profile's commands are still unanswered (`aria-busy`). */
      readonly busy: boolean;
      /** The pin mark: the profile is this site's pin (`pinned`, as the menu's Pin item). */
      readonly pinned: boolean;
      /** The crawler tag: a crawler user agent is in effect. */
      readonly crawler: boolean;
      /** The folded chip's warning mark: a crawler tag or a failure applies. */
      readonly warning: boolean;
      /** "Reload to apply": the page on screen predates the profile and can be reloaded. */
      readonly reload: boolean;
      readonly reset: RenderResetView;
      /** What the `role="status"` span says (`''`: nothing). */
      readonly status: string;
    };

/** The profile's part of the chip's name: `badgeLabel`, whose "(pinned to this site)" follows `pinned` here, not `source`. */
function profileLabel(tab: RenderControlTab): string | null {
  const state = tab.renderProfile;
  return state ? badgeLabel({ ...state, source: state.pinned ? 'site' : 'tab' }) : null;
}

/** The render control for `tab` (`undefined`: no tab, the icon button). */
export function renderControlView(tab: RenderControlTab | undefined): RenderControlView {
  const state = tab?.renderProfile ?? null;
  const overrides = tab ? overridesChipText(tab.tabOverrides, tab.overridesStatus) : null;
  if (!tab || (state === null && overrides === null)) return { kind: 'icon', label: RENDER_CONTROL_LABEL, title: RENDER_CONTROL_TITLE };
  const profileFailed = state?.status === 'failed';
  const overridesFailed = overridesFailedNote(tab.tabOverrides, tab.overridesStatus) !== null;
  const crawler = state !== null && isCrawlerProfile(state.profile);
  const label = [profileLabel(tab), overrides].filter((part) => part !== null).join(' · ');
  const summary = state ? `${renderProfileSummary(state.profile)}${profileFailed ? ` · ${TAB_OVERRIDES_NOT_APPLIED}` : ''}` : null;
  const page = tab.url !== '' && tab.error === null && !tab.crashed;
  const status = [crawler ? RENDER_STATUS_TEXT.crawler : null, profileFailed ? RENDER_STATUS_TEXT.profileFailed : null, overridesFailed ? RENDER_STATUS_TEXT.overridesFailed : null]
    .filter((part) => part !== null)
    .join('. ');
  return {
    kind: 'chip',
    label,
    text: [summary, overrides].filter((part) => part !== null).join(' · '),
    failed: profileFailed || overridesFailed,
    busy: state?.status === 'applying',
    pinned: state?.pinned === true,
    crawler,
    warning: crawler || profileFailed || overridesFailed,
    // As the frame's: a page that predates the profile, which did not fail (with failed overrides it stays).
    reload: state !== null && state.needsReload && page && !profileFailed,
    reset: state !== null ? { target: 'profile', label: RENDER_RESET_LABELS.profile, title: RENDER_RESET_TITLES.profile } : { target: 'overrides', label: RENDER_RESET_LABELS.overrides, title: RENDER_RESET_TITLES.overrides },
    status,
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
 * as it was otherwise (a tab switch changes nothing), and is closed once the tab has no notes at all, so a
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
    const open = renderNotes(tab).length === 0 ? false : joined || (before?.open ?? false);
    const same = before !== undefined && before.open === open && before.warnings.length === warnings.length && before.warnings.every((key, i) => warnings[i] === key);
    next.set(tab.id, same ? before : { open, warnings });
    if (!same) changed = true;
  }
  if (!changed) for (const id of store.keys()) if (!next.has(id)) changed = true;
  return changed ? next : store;
}

/** The store with `tabId`'s row opened or closed (the notes toggle); a tab not in it is left out. */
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
): { readonly seen: RenderCustomSeen; readonly open: { readonly kind: RenderCustomKind; readonly tabId: number } | null } {
  if (!seen.ready) return { seen: { ready: true, seq: request?.seq ?? 0 }, open: null };
  if (!request || request.seq <= seen.seq) return { seen, open: null };
  return { seen: { ready: true, seq: request.seq }, open: request.tabId === activeTabId ? { kind: request.kind, tabId: request.tabId } : null };
}

/** Whether an open custom field for `tabId` must close without applying: another tab is active, the tab closed, or it is in HTML fullscreen. */
export function renderCustomFieldEnds(tabId: number, activeTabId: number | null, tab: Pick<RenderControlTab, 'fullscreen'> | undefined): boolean {
  return activeTabId !== tabId || tab === undefined || tab.fullscreen !== null;
}

// ---- Folding ---------------------------------------------------------------------------------------------

/** The chip's fold: whether it is folded, and the control's width it needs to unfold (its text at `textMin`). */
export interface RenderFold {
  readonly folded: boolean;
  readonly need: number;
}

export const RENDER_UNFOLDED: RenderFold = { folded: false, need: 0 };

/**
 * One measurement's step (`render-profile.feature.md`, The render control; D1's width order: the chip's text
 * truncates, then the chip folds, then the tabs shrink). Unfolded, the chip folds once its text is cut and
 * narrower than `RENDER_CONTROL_SIZE.textMin` (`textWidth`, `textNatural`: its rendered and natural widths),
 * remembering the control's width with the text at that minimum (or whole, if shorter). Folded, it unfolds
 * once the header's free room before the control (`freeRoom`, its auto margin, which is 0 while the tabs are
 * shrunk or scroll) holds the difference with a pixel to spare, so it does not fold straight back.
 */
export function renderFoldStep(fold: RenderFold, measure: { readonly controlWidth: number; readonly freeRoom: number; readonly textWidth?: number; readonly textNatural?: number }): RenderFold {
  const { textMin } = RENDER_CONTROL_SIZE;
  if (!fold.folded) {
    const { textWidth, textNatural } = measure;
    if (textWidth === undefined || textNatural === undefined) return fold;
    const cut = textNatural - textWidth > 0.5;
    if (!cut || textWidth >= textMin) return fold;
    return { folded: true, need: measure.controlWidth - textWidth + Math.min(textMin, textNatural) };
  }
  return measure.freeRoom >= fold.need - measure.controlWidth + 1 ? RENDER_UNFOLDED : fold;
}
