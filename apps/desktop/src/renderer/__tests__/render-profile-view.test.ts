// Spec: specs/render-profile.spec.ts (renderProfileSummary, fitRenderViewport, RELOAD_TO_APPLY_LABEL,
// MAX_CUSTOM_USER_AGENT_LENGTH, CRAWLER_USER_AGENTS)
// Acceptance: specs/render-profile.feature.md (Visible state)
import { describe, expect, test } from 'vitest';
import { DEFAULT_RENDER_PROFILE, fitRenderViewport, MAX_CUSTOM_USER_AGENT_LENGTH, type TabRenderProfile } from '@app/specs/render-profile.spec';
import { DEFAULT_TAB_OVERRIDES, TAB_OVERRIDES_FAILED_NOTE } from '@app/specs/render-profile.spec';
import { badgeLabel, draftOf, draftPosition, geolocationDraftOf, geolocationOfDraft, outlineRect, overridesChipText, overridesFailedNote, positionText, profileOfDraft } from '../render-profile-view';

const state = (over: Partial<TabRenderProfile> = {}): TabRenderProfile => ({
  profile: { ...DEFAULT_RENDER_PROFILE, device: 'phone', userAgent: 'googlebot-smartphone' },
  source: 'tab',
  pinned: false,
  needsReload: false,
  status: 'active',
  ...over,
});

describe('render-profile view', () => {
  test('render-profile-view', () => {
    expect(badgeLabel(state())).toBe('Render profile: Phone 412×915 · Googlebot smartphone');
    expect(badgeLabel(state({ source: 'site', pinned: true }))).toBe('Render profile: Phone 412×915 · Googlebot smartphone (pinned to this site)');
    // The badge's name says what its edge does: needs a reload (dashed), not applied (solid; failed wins).
    expect(badgeLabel(state({ needsReload: true }))).toBe('Render profile: Phone 412×915 · Googlebot smartphone · Reload to apply');
    expect(badgeLabel(state({ status: 'failed' }))).toBe('Render profile: Phone 412×915 · Googlebot smartphone · not applied');
    expect(badgeLabel(state({ status: 'failed', needsReload: true, source: 'site', pinned: true }))).toBe('Render profile: Phone 412×915 · Googlebot smartphone (pinned to this site) · not applied');
  });

  test('outline-follows-the-fit', () => {
    const { view } = fitRenderViewport({ width: 900, height: 700 }, 'phone');
    expect(outlineRect(state(), 900, 700)).toEqual({ x: view.x - 1, y: view.y - 1, width: view.width + 2, height: view.height + 2 });
    expect(outlineRect(state({ profile: { ...DEFAULT_RENDER_PROFILE, javascriptDisabled: true } }), 900, 700)).toBeNull();
  });

  test('draft-round-trip', () => {
    expect(draftOf(null)).toEqual({ ...DEFAULT_RENDER_PROFILE, pin: false });
    const draft = draftOf(state({ pinned: true }));
    expect(draft.pin).toBe(true);
    expect(profileOfDraft(draft)).toEqual({ ok: true, profile: state().profile, isDefault: false });
    expect(profileOfDraft(draftOf(null))).toMatchObject({ ok: true, isDefault: true });
    // A custom user agent: trimmed, required, capped, ASCII; any other keeps no text.
    expect(profileOfDraft({ ...draft, userAgent: 'custom', customUserAgent: '  Bot/1  ' })).toMatchObject({ ok: true, profile: { customUserAgent: 'Bot/1' } });
    expect(profileOfDraft({ ...draft, userAgent: 'custom', customUserAgent: '   ' })).toMatchObject({ ok: false });
    expect(profileOfDraft({ ...draft, userAgent: 'custom', customUserAgent: 'x'.repeat(MAX_CUSTOM_USER_AGENT_LENGTH + 1) })).toMatchObject({ ok: false });
    expect(profileOfDraft({ ...draft, userAgent: 'custom', customUserAgent: 'boté' })).toMatchObject({ ok: false });
    expect(profileOfDraft({ ...draft, userAgent: 'mobile', customUserAgent: 'left over' })).toMatchObject({ ok: true, profile: { customUserAgent: '' } });
  });
});

// Phase 11 Task 6 (render-profile.feature.md, Tab overrides: Visible state): the overrides' chip and the location form.
describe('tab overrides view', () => {
  test('tab-overrides-view', () => {
    expect(overridesChipText(DEFAULT_TAB_OVERRIDES)).toBeNull();
    expect(overridesChipText({ cssDisabled: true, cookiesDisabled: true, geolocation: { latitude: 48.8566, longitude: 2.3522, accuracy: 100 } })).toBe('CSS off (stylesheets) · Cookies off · Location 48.85660, 2.35220');
    expect(geolocationDraftOf(null)).toEqual({ latitude: '', longitude: '', accuracy: '100' });
    expect(geolocationOfDraft({ latitude: '48.8566', longitude: '-2.35221', accuracy: '25' })).toEqual({ ok: true, geolocation: { latitude: 48.8566, longitude: -2.35221, accuracy: 25 } });
    for (const bad of [
      { latitude: '', longitude: '0', accuracy: '10' },
      { latitude: '91', longitude: '0', accuracy: '10' },
      { latitude: '0', longitude: '180.5', accuracy: '10' },
      { latitude: '1.123456', longitude: '0', accuracy: '10' },
      { latitude: '1e2', longitude: '0', accuracy: '10' },
      { latitude: '0', longitude: '0', accuracy: '0' },
      { latitude: '0', longitude: '0', accuracy: '1.5' },
      { latitude: '0', longitude: '0', accuracy: '100001' },
    ]) expect(geolocationOfDraft(bad).ok, JSON.stringify(bad)).toBe(false);
  });
});

// Whole-branch review: a failed CDP part of the overrides shows with or without a profile.
describe('tab overrides failure', () => {
  test('tab-overrides-failure-shown', () => {
    const cookies = { ...DEFAULT_TAB_OVERRIDES, cookiesDisabled: true };
    expect(overridesChipText(cookies, 'applying')).toBe('Cookies off');
    expect(overridesChipText(cookies, 'failed')).toBe('Cookies off · not applied');
    expect(overridesChipText(DEFAULT_TAB_OVERRIDES, 'failed')).toBeNull();
    expect(overridesFailedNote(cookies, 'failed')).toBe(TAB_OVERRIDES_FAILED_NOTE);
    expect(overridesFailedNote(cookies, 'active')).toBeNull();
    expect(overridesFailedNote(DEFAULT_TAB_OVERRIDES, 'failed')).toBeNull();
  });
});

// render-profile.feature.md, The custom field: the position grid plots what is typed, and says it in words.
describe('location draft position', () => {
  test('location-draft-position', () => {
    const at = (latitude: string, longitude: string) => draftPosition({ latitude, longitude, accuracy: '' });
    // The accuracy is no part of it, nor the number of decimals.
    expect(at('40.7128', '-74.006')).toEqual({ latitude: 40.7128, longitude: -74.006 });
    expect(at(' 1.1234567 ', '0')).toEqual({ latitude: 1.1234567, longitude: 0 });
    for (const [latitude, longitude] of [['', '0'], ['0', ''], ['91', '0'], ['0', '-181'], ['1e1', '0'], ['+4', '0']] as const) expect(at(latitude, longitude), `${latitude} ${longitude}`).toBeNull();
    expect(positionText({ latitude: 40.7128, longitude: -74.006 })).toBe('40.7° north, 74° west');
    expect(positionText({ latitude: -33.8688, longitude: 151.2093 })).toBe('33.9° south, 151.2° east');
    expect(positionText({ latitude: 0, longitude: -0.01 })).toBe('0°, 0°');
  });
});
