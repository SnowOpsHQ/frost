// Spec: specs/render-profile.spec.ts (RenderControlTab, RENDER_NOTE_KEYS, RENDER_NOTES_THAT_OPEN, RENDER_STATUS_TEXT,
// RENDER_CONTROL_LABEL, RENDER_CONTROL_TITLE)
// Acceptance: specs/render-profile.feature.md (The render control; The notes row; The custom field)
import { describe, expect, test } from 'vitest';
import {
  COOKIES_OFF_HINT,
  CRAWLER_HONESTY_NOTE,
  CSS_OFF_HINT,
  DEFAULT_RENDER_PROFILE,
  DEFAULT_TAB_OVERRIDES,
  GEOLOCATION_FIELD_NOTE,
  GEOLOCATION_HINT,
  GEOLOCATION_PRESETS,
  PINNED_TO_SITE_LABEL,
  PROFILE_FAILED_NOTE,
  RENDER_CONTROL_LABEL,
  RENDER_CONTROL_TITLE,
  RENDER_CHANGE_KEYS,
  RENDER_CHANGE_NOTES,
  RENDER_NOTE_KEYS,
  RENDER_PARTLY_UNCONFIRMED,
  RENDER_STATUS_TEXT,
  RENDER_UNCONFIRMED,
  TAB_OVERRIDES_FAILED_NOTE,
  type RenderControlTab,
  type TabRenderProfile,
} from '@app/specs/render-profile.spec';
import {
  consumeRenderCustomRequest,
  renderChanges,
  renderChip,
  NO_RENDER_NOTES,
  RENDER_CUSTOM_UNSEEN,
  renderControlView,
  renderCustomFieldEnds,
  renderNotes,
  renderNotesOpen,
  setRenderNotesOpen,
  trackRenderNotes,
} from '../render-control-view';

const googlebot = { ...DEFAULT_RENDER_PROFILE, device: 'phone', userAgent: 'googlebot-smartphone' } as const;
const noJs = { ...DEFAULT_RENDER_PROFILE, javascriptDisabled: true };

const profile = (over: Partial<TabRenderProfile> = {}): TabRenderProfile => ({ profile: noJs, source: 'tab', pinned: false, needsReload: false, status: 'active', ...over });

const tab = (over: Partial<RenderControlTab> = {}): RenderControlTab => ({
  id: 1,
  fullscreen: null,
  renderProfile: null,
  tabOverrides: DEFAULT_TAB_OVERRIDES,
  overridesStatus: 'active',
  ...over,
});

const cookiesOff = { ...DEFAULT_TAB_OVERRIDES, cookiesDisabled: true };
const london = GEOLOCATION_PRESETS.find((preset) => preset.id === 'london')!.geolocation;

describe('render control view', () => {
  test('rests-without-profile-or-overrides', () => {
    const rest = { state: 'rest', label: RENDER_CONTROL_LABEL, title: RENDER_CONTROL_TITLE, busy: false, status: '' };
    expect(renderControlView(undefined)).toEqual(rest);
    expect(renderControlView(tab())).toEqual(rest);
  });

  test('control-state-matrix', () => {
    // Applying: on, busy.
    expect(renderControlView(tab({ renderProfile: profile({ status: 'applying' }) }))).toMatchObject({ state: 'on', busy: true, status: '' });
    // Applied: on, named as the badge, the name its tooltip too.
    expect(renderControlView(tab({ renderProfile: profile() }))).toEqual({ state: 'on', label: 'Render profile: JavaScript off', title: 'Render profile: JavaScript off', busy: false, status: '' });
    // A page that predates the profile: the name says so.
    expect(renderControlView(tab({ renderProfile: profile({ needsReload: true }) }))).toMatchObject({ state: 'on', label: 'Render profile: JavaScript off · Reload to apply' });
    // Profile and overrides: the badge's name, then the overrides' text.
    expect(renderControlView(tab({ renderProfile: profile(), tabOverrides: cookiesOff }))).toMatchObject({ state: 'on', label: 'Render profile: JavaScript off · Cookies off' });
    // Overrides only: on.
    expect(renderControlView(tab({ tabOverrides: cookiesOff }))).toMatchObject({ state: 'on', label: 'Render profile: Cookies off' });
    // Profile failed: failed (the warning mark), "unconfirmed" in the name, announced.
    expect(renderControlView(tab({ renderProfile: profile({ status: 'failed', needsReload: true }) }))).toMatchObject({
      state: 'failed',
      label: 'Render profile: JavaScript off · unconfirmed',
      status: RENDER_STATUS_TEXT.profileFailed,
    });
    // Overrides failed, with or without a profile.
    expect(renderControlView(tab({ tabOverrides: cookiesOff, overridesStatus: 'failed' }))).toMatchObject({ state: 'failed', label: 'Render profile: Cookies off · unconfirmed', status: RENDER_STATUS_TEXT.overridesFailed });
    expect(renderControlView(tab({ renderProfile: profile({ needsReload: true }), tabOverrides: cookiesOff, overridesStatus: 'failed' }))).toMatchObject({
      state: 'failed',
      label: 'Render profile: JavaScript off · Reload to apply · Cookies off · unconfirmed',
    });
    // Both failures: both announced, each with its own text.
    expect(renderControlView(tab({ renderProfile: profile({ status: 'failed' }), tabOverrides: cookiesOff, overridesStatus: 'failed' }))).toMatchObject({
      status: `${RENDER_STATUS_TEXT.profileFailed}. ${RENDER_STATUS_TEXT.overridesFailed}`,
    });
    expect(RENDER_STATUS_TEXT.profileFailed).not.toBe(RENDER_STATUS_TEXT.overridesFailed);
  });

  test('pin-and-name-follow-pinned', () => {
    // The name follows `pinned`, not `source`: a site's pin set on the tab, unpinned since, is not named pinned.
    expect(renderControlView(tab({ renderProfile: profile({ source: 'tab', pinned: true }) }))).toMatchObject({ label: 'Render profile: JavaScript off (pinned to this site)' });
    expect(renderControlView(tab({ renderProfile: profile({ source: 'site', pinned: false }) }))).toMatchObject({ label: 'Render profile: JavaScript off' });
  });

  test('crawler-and-failures-are-announced-apart', () => {
    // A crawler is announced but is not a failure: the control is on, with no warning.
    expect(renderControlView(tab({ renderProfile: profile({ profile: googlebot }) }))).toMatchObject({ state: 'on', status: RENDER_STATUS_TEXT.crawler });
    expect(renderControlView(tab({ renderProfile: profile({ profile: googlebot, status: 'failed' }) }))).toMatchObject({ state: 'failed', status: `${RENDER_STATUS_TEXT.crawler}. ${RENDER_STATUS_TEXT.profileFailed}` });
  });
});

describe('render changes', () => {
  const everything = tab({
    renderProfile: profile({ profile: { device: 'phone', userAgent: 'googlebot-smartphone', customUserAgent: '', network: 'slow-3g', javascriptDisabled: true, cacheDisabled: true }, needsReload: true }),
    tabOverrides: { cssDisabled: true, cookiesDisabled: true, geolocation: london },
  });

  test('changes-in-order-with-real-values', () => {
    expect(renderChanges(undefined)).toEqual([]);
    expect(renderChanges(tab())).toEqual([]);
    const changes = renderChanges(everything);
    expect(changes.map((change) => change.key)).toEqual([...RENDER_CHANGE_KEYS]);
    expect(changes.map((change) => change.title)).toEqual(['Phone 412×915', 'Googlebot smartphone', 'Slow 3G', 'JavaScript off', 'Cache off', 'CSS off (stylesheets)', 'Cookies off', 'Location 51.50740, -0.12780']);
    expect(changes.filter((change) => change.crawler).map((change) => change.key)).toEqual(['user-agent']);
    expect(changes.some((change) => change.unconfirmed)).toBe(false);
    // Offline is no speed; a custom user agent shows its own text, and only a crawler is called one.
    expect(renderChanges(tab({ renderProfile: profile({ profile: { ...DEFAULT_RENDER_PROFILE, network: 'offline' } }) }))[0]).toMatchObject({ note: RENDER_CHANGE_NOTES.offline });
    expect(renderChanges(tab({ renderProfile: profile({ profile: { ...DEFAULT_RENDER_PROFILE, userAgent: 'custom', customUserAgent: 'Bot/1' } }) }))).toMatchObject([{ title: 'Custom user agent', value: 'Bot/1', crawler: false }]);
    expect(renderChanges(tab({ renderProfile: profile({ profile: { ...DEFAULT_RENDER_PROFILE, userAgent: 'mobile' } }) }))).toMatchObject([{ title: 'Mobile browser', note: RENDER_CHANGE_NOTES.mobile, crawler: false }]);
    // Main knows only that something in the group failed, so each of its changes is unconfirmed, none called
    // failed or unapplied; CSS off is no part of what the overrides' status reports.
    expect(renderChanges({ ...everything, overridesStatus: 'failed' }).filter((change) => change.unconfirmed).map((change) => change.key)).toEqual(['cookies', 'location']);
    expect(renderChanges(tab({ ...everything, renderProfile: { ...everything.renderProfile!, status: 'failed' } })).filter((change) => change.unconfirmed)).toHaveLength(5);
  });

  test('status-chip-names-one-and-counts-more', () => {
    expect(renderChip(undefined)).toBeNull();
    expect(renderChip(tab())).toBeNull();
    // One change is named; a crawler never without its qualifier.
    expect(renderChip(tab({ tabOverrides: cookiesOff }))).toEqual({ text: 'Cookies off', crawler: null, problem: null, todo: null, pinned: false, title: 'Render profile: Cookies off' });
    expect(renderChip(tab({ renderProfile: profile({ profile: { ...DEFAULT_RENDER_PROFILE, userAgent: 'bingbot' } }) }))).toMatchObject({ text: 'Bingbot · Not the real crawler', crawler: null });
    // More are counted, profile and overrides together; the title is the whole of it.
    const three = tab({ renderProfile: profile({ profile: googlebot, needsReload: true, pinned: true }), tabOverrides: cookiesOff });
    expect(renderChip(three)).toEqual({
      text: '3 render changes',
      crawler: 'Googlebot smartphone · Not the real crawler',
      problem: null,
      todo: 'Reload to apply',
      pinned: true,
      title: 'Render profile: Phone 412×915 · Googlebot smartphone (pinned to this site) · Reload to apply · Cookies off\nNot the real crawler',
    });
    // A failure: all of it, or only part; a failed profile asks for no reload.
    expect(renderChip(tab({ tabOverrides: cookiesOff, overridesStatus: 'failed' }))).toMatchObject({ problem: 'unconfirmed', title: `Render profile: Cookies off · unconfirmed\n${TAB_OVERRIDES_FAILED_NOTE}` });
    expect(renderChip({ ...three, overridesStatus: 'failed' })).toMatchObject({ problem: 'some unconfirmed', todo: 'Reload to apply' });
    expect(renderChip({ ...three, renderProfile: { ...three.renderProfile!, status: 'failed' } })).toMatchObject({ problem: 'some unconfirmed', todo: null });
  });
});

describe('render honesty', () => {
  test('a-failed-group-claims-no-single-change', () => {
    // Main sends a tab's commands together and hears one refusal for the lot: the others may be in effect.
    for (const text of [PROFILE_FAILED_NOTE, TAB_OVERRIDES_FAILED_NOTE, RENDER_STATUS_TEXT.profileFailed, RENDER_STATUS_TEXT.overridesFailed]) {
      expect(text).toMatch(/may/);
      expect(text).not.toMatch(/not applied|could not be applied|without it/);
    }
    expect([RENDER_UNCONFIRMED, RENDER_PARTLY_UNCONFIRMED]).toEqual(['unconfirmed', 'some unconfirmed']);
  });

  test('location-texts-promise-only-the-location-api', () => {
    // A search site allowed to read the location may use it for its results.
    for (const text of [GEOLOCATION_HINT, GEOLOCATION_FIELD_NOTE]) {
      expect(text).toContain('location API');
      expect(text).toMatch(/IP address, time zone and language stay the same/);
      expect(text).not.toMatch(/search|result/i);
    }
  });
});

describe('render notes', () => {
  test('notes-in-order-with-tones', () => {
    expect(renderNotes(undefined)).toEqual([]);
    expect(renderNotes(tab())).toEqual([]);
    const all = tab({
      renderProfile: profile({ profile: googlebot, pinned: true, status: 'failed' }),
      tabOverrides: { cssDisabled: true, cookiesDisabled: true, geolocation: london },
      overridesStatus: 'failed',
    });
    const notes = renderNotes(all);
    expect(notes.map((note) => note.key)).toEqual([...RENDER_NOTE_KEYS]);
    expect(notes.map((note) => note.text)).toEqual([
      PINNED_TO_SITE_LABEL,
      CRAWLER_HONESTY_NOTE,
      PROFILE_FAILED_NOTE,
      'CSS off (stylesheets)',
      COOKIES_OFF_HINT,
      'Location 51.50740, -0.12780',
      TAB_OVERRIDES_FAILED_NOTE,
    ]);
    expect(notes.find((note) => note.key === 'css-off')?.detail).toBe(CSS_OFF_HINT);
    expect(notes.find((note) => note.key === 'location')?.detail).toBe(GEOLOCATION_HINT);
    expect(notes.map((note) => note.tone)).toEqual(['info', 'info', 'danger', 'info', 'warn', 'info', 'danger']);
  });

  test('notes-open-rule', () => {
    const plain = tab({ id: 1 });
    const other = tab({ id: 2 });
    let store = trackRenderNotes(NO_RENDER_NOTES, [plain, other]);
    expect(renderNotesOpen(store, 1)).toBe(false);
    // A mark-only note (a crawler) does not open the row.
    store = trackRenderNotes(store, [tab({ id: 1, renderProfile: profile({ profile: googlebot }) }), other]);
    expect(renderNotesOpen(store, 1)).toBe(false);
    // Cookies off opens it, on the transition.
    const tab1 = tab({ id: 1, tabOverrides: cookiesOff });
    store = trackRenderNotes(store, [tab1, other]);
    expect(renderNotesOpen(store, 1)).toBe(true);
    // Closed by the toggle, it stays closed across later states and a tab switch (the store is not per active tab).
    store = setRenderNotesOpen(store, 1, false);
    expect(trackRenderNotes(store, [tab1, other])).toBe(store);
    expect(renderNotesOpen(store, 1)).toBe(false);
    // A new warning opens it again; one that was already there does not.
    store = trackRenderNotes(store, [{ ...tab1, overridesStatus: 'failed' }, other]);
    expect(renderNotesOpen(store, 1)).toBe(true);
  });

  test('notes-open-in-the-background', () => {
    let store = trackRenderNotes(NO_RENDER_NOTES, [tab({ id: 1 }), tab({ id: 2 })]);
    // Tab 2's profile fails while tab 1 is active: its row is open when it is shown.
    store = trackRenderNotes(store, [tab({ id: 1 }), tab({ id: 2, renderProfile: profile({ status: 'failed' }) })]);
    expect(renderNotesOpen(store, 2)).toBe(true);
    expect(renderNotesOpen(store, 1)).toBe(false);
  });

  test('notes-close-when-nothing-is-left', () => {
    let store = trackRenderNotes(NO_RENDER_NOTES, [tab({ tabOverrides: cookiesOff })]);
    expect(renderNotesOpen(store, 1)).toBe(true);
    // Another change left: the row stays as it was.
    expect(renderNotesOpen(trackRenderNotes(store, [tab({ renderProfile: profile() })]), 1)).toBe(true);
    // Nothing left: the row closes, so a later crawler profile alone does not show it.
    store = trackRenderNotes(store, [tab()]);
    expect(renderNotesOpen(store, 1)).toBe(false);
    store = trackRenderNotes(store, [tab({ renderProfile: profile({ profile: googlebot }) })]);
    expect(renderNotesOpen(store, 1)).toBe(false);
    // The toggle opens a row with notes; a tab with none is left alone.
    store = setRenderNotesOpen(store, 1, true);
    expect(renderNotesOpen(store, 1)).toBe(true);
    expect(setRenderNotesOpen(store, 9, true)).toBe(store);
  });

  test('closed-tabs-are-forgotten', () => {
    const store = trackRenderNotes(NO_RENDER_NOTES, [tab({ id: 1, tabOverrides: cookiesOff }), tab({ id: 2 })]);
    const after = trackRenderNotes(store, [tab({ id: 2 })]);
    expect(after.has(1)).toBe(false);
    expect(renderNotesOpen(after, undefined)).toBe(false);
    // A tab already failing when first seen (a restored one) opens: present, absent before.
    expect(renderNotesOpen(trackRenderNotes(after, [tab({ id: 2 }), tab({ id: 3, overridesStatus: 'failed', tabOverrides: cookiesOff })]), 3)).toBe(true);
  });
});

describe('render custom request', () => {
  test('a-request-present-at-mount-is-consumed', () => {
    const first = consumeRenderCustomRequest(RENDER_CUSTOM_UNSEEN, { kind: 'user-agent', tabId: 1, seq: 4 }, 1);
    expect(first).toEqual({ seen: { ready: true, seq: 4 }, open: null });
    expect(consumeRenderCustomRequest(first.seen, { kind: 'user-agent', tabId: 1, seq: 4 }, 1).open).toBeNull();
  });

  test('the-first-optional-value-is-new', () => {
    const mounted = consumeRenderCustomRequest(RENDER_CUSTOM_UNSEEN, undefined, 1);
    expect(mounted).toEqual({ seen: { ready: true, seq: 0 }, open: null });
    const first = consumeRenderCustomRequest(mounted.seen, { kind: 'location', tabId: 1, seq: 1 }, 1);
    expect(first).toEqual({ seen: { ready: true, seq: 1 }, open: { kind: 'location', tabId: 1, seq: 1 } });
    // The same request again (every later state carries it) does not reopen.
    expect(consumeRenderCustomRequest(first.seen, { kind: 'location', tabId: 1, seq: 1 }, 1).open).toBeNull();
    expect(consumeRenderCustomRequest(first.seen, { kind: 'user-agent', tabId: 1, seq: 2 }, 1).open).toEqual({ kind: 'user-agent', tabId: 1, seq: 2 });
  });

  test('a-request-for-an-inactive-tab-is-consumed-without-opening', () => {
    const ready = { ready: true, seq: 0 };
    const step = consumeRenderCustomRequest(ready, { kind: 'user-agent', tabId: 2, seq: 1 }, 1);
    expect(step).toEqual({ seen: { ready: true, seq: 1 }, open: null });
    // Switching to tab 2 later does not open it.
    expect(consumeRenderCustomRequest(step.seen, { kind: 'user-agent', tabId: 2, seq: 1 }, 2).open).toBeNull();
  });

  test('the-field-ends-on-tab-change-close-or-fullscreen', () => {
    expect(renderCustomFieldEnds(1, 1, tab())).toBe(false);
    expect(renderCustomFieldEnds(1, 2, tab())).toBe(true);
    expect(renderCustomFieldEnds(1, 1, undefined)).toBe(true);
    expect(renderCustomFieldEnds(1, 1, tab({ fullscreen: 'notice' }))).toBe(true);
    expect(renderCustomFieldEnds(1, 1, tab({ fullscreen: 'full' }))).toBe(true);
  });
});
