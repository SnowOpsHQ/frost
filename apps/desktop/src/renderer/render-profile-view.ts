import {
  CUSTOM_USER_AGENT_PATTERN,
  DEFAULT_RENDER_PROFILE,
  GEOLOCATION_LIMITS,
  hasGeolocationPrecision,
  isDefaultTabOverrides,
  tabOverridesSummary,
  fitRenderViewport,
  isDefaultRenderProfile,
  MAX_CUSTOM_USER_AGENT_LENGTH,
  RELOAD_TO_APPLY_LABEL,
  RENDER_UNCONFIRMED,
  renderProfileSummary,
  TAB_OVERRIDES_FAILED_NOTE,
  type RenderProfileStatus,
  type DevicePresetId,
  type NetworkPresetId,
  type Rect,
  type RenderProfile,
  type GeolocationOverride,
  type TabOverrides,
  type TabRenderProfile,
  type UserAgentId,
} from '@app/specs/render-profile.spec';

// What the chrome shows of a tab's render profile (spec `render-profile.feature.md`, Visible state):
// the tab badge, the device outline, and the custom field's draft. Pure, so it
// is unit tested; the components only render it.

/** The badge's accessible text and tooltip. */
export function badgeLabel(state: TabRenderProfile): string {
  const where = state.source === 'site' ? ' (pinned to this site)' : '';
  // What its edge says (dashed, solid): failed first.
  const status = state.status === 'failed' ? ` · ${RENDER_UNCONFIRMED}` : state.needsReload ? ` · ${RELOAD_TO_APPLY_LABEL}` : '';
  return `Render profile: ${renderProfileSummary(state.profile)}${where}${status}`;
}

/**
 * The device outline around the tab's view in a page area of `width` × `height`: the view's
 * rectangle (`fitRenderViewport`, as main lays it out) grown by one pixel; `null` without a device
 * (the view fills the page area).
 */
export function outlineRect(state: TabRenderProfile, width: number, height: number): Rect | null {
  if (state.profile.device === 'none') return null;
  const { view } = fitRenderViewport({ width, height }, state.profile.device);
  return { x: view.x - 1, y: view.y - 1, width: view.width + 2, height: view.height + 2 };
}

/** A profile being edited, as typed (the custom field's user agent), and "Pin to this site". */
export interface ProfileDraft {
  readonly device: DevicePresetId;
  readonly userAgent: UserAgentId;
  readonly customUserAgent: string;
  readonly network: NetworkPresetId;
  readonly javascriptDisabled: boolean;
  readonly cacheDisabled: boolean;
  readonly pin: boolean;
}

/** The draft an edit starts from: the tab's profile (and whether it is this site's pin), else the defaults. */
export function draftOf(state: TabRenderProfile | null): ProfileDraft {
  const profile = state?.profile ?? DEFAULT_RENDER_PROFILE;
  return { ...profile, pin: state?.pinned === true };
}

/**
 * The profile a draft stands for, or why it is not one yet (a blank, over-long or non-ASCII custom
 * user agent: the procedure would refuse it). A custom user agent is sent trimmed; other user agents
 * carry no text.
 */
export function profileOfDraft(draft: ProfileDraft): { readonly ok: true; readonly profile: RenderProfile; readonly isDefault: boolean } | { readonly ok: false; readonly error: string } {
  let customUserAgent = '';
  if (draft.userAgent === 'custom') {
    customUserAgent = draft.customUserAgent.trim();
    if (customUserAgent === '') return { ok: false, error: 'Enter a user agent' };
    if (customUserAgent.length > MAX_CUSTOM_USER_AGENT_LENGTH) return { ok: false, error: `At most ${MAX_CUSTOM_USER_AGENT_LENGTH} characters` };
    if (!CUSTOM_USER_AGENT_PATTERN.test(customUserAgent)) return { ok: false, error: 'Use printable ASCII characters only' };
  }
  const profile: RenderProfile = {
    device: draft.device,
    userAgent: draft.userAgent,
    customUserAgent,
    network: draft.network,
    javascriptDisabled: draft.javascriptDisabled,
    cacheDisabled: draft.cacheDisabled,
  };
  return { ok: true, profile, isDefault: isDefaultRenderProfile(profile) };
}

// ---- Tab overrides (Phase 11 Task 6, `render-profile.feature.md`, Tab overrides: Visible state) ----

/**
 * The overrides in words (the render control's name, the status chip's title), or `null` when every override is off; `· unconfirmed` when their
 * CDP part failed (`TabState.overridesStatus`), as a failed profile's badge says.
 */
export function overridesChipText(overrides: TabOverrides, status: RenderProfileStatus = 'active'): string | null {
  if (isDefaultTabOverrides(overrides)) return null;
  const summary = tabOverridesSummary(overrides);
  return status === 'failed' ? `${summary} · ${RENDER_UNCONFIRMED}` : summary;
}

/** The "This tab only" row's note when the overrides' CDP part failed (`null` otherwise, or when all are off). */
export function overridesFailedNote(overrides: TabOverrides, status: RenderProfileStatus): string | null {
  return status === 'failed' && !isDefaultTabOverrides(overrides) ? TAB_OVERRIDES_FAILED_NOTE : null;
}

/** The custom location form: the three fields as typed. */
export interface GeolocationDraft {
  readonly latitude: string;
  readonly longitude: string;
  readonly accuracy: string;
}

export function geolocationDraftOf(geolocation: GeolocationOverride | null): GeolocationDraft {
  return geolocation ? { latitude: String(geolocation.latitude), longitude: String(geolocation.longitude), accuracy: String(geolocation.accuracy) } : { latitude: '', longitude: '', accuracy: '100' };
}

/** A coordinate as typed, or `NaN` (nothing else: no exponent, no sign but a minus). */
const coordinate = (text: string): number => (/^\s*-?\d+(\.\d+)?\s*$/.test(text) ? Number(text) : Number.NaN);

/** Where the position grid plots the draft: its latitude and longitude, or `null` while either is missing or out of range. */
export function draftPosition(draft: GeolocationDraft): { readonly latitude: number; readonly longitude: number } | null {
  const latitude = coordinate(draft.latitude);
  const longitude = coordinate(draft.longitude);
  return Math.abs(latitude) <= GEOLOCATION_LIMITS.maxLatitude && Math.abs(longitude) <= GEOLOCATION_LIMITS.maxLongitude ? { latitude, longitude } : null;
}

/** The position in words, as the grid's name says it (`40.7° north, 74° west`). */
export function positionText({ latitude, longitude }: { readonly latitude: number; readonly longitude: number }): string {
  const part = (value: number, positive: string, negative: string): string => {
    const degrees = Math.round(Math.abs(value) * 10) / 10;
    return degrees === 0 ? '0°' : `${degrees}° ${value < 0 ? negative : positive}`;
  };
  return `${part(latitude, 'north', 'south')}, ${part(longitude, 'east', 'west')}`;
}

/**
 * The location a custom form stands for, or why not (main would refuse it: `GEOLOCATION_LIMITS`).
 * Never rounded or clamped: the user sees what is wrong.
 */
export function geolocationOfDraft(draft: GeolocationDraft): { readonly ok: true; readonly geolocation: GeolocationOverride } | { readonly ok: false; readonly field: keyof GeolocationDraft; readonly error: string } {
  const latitude = coordinate(draft.latitude);
  const longitude = coordinate(draft.longitude);
  const accuracy = coordinate(draft.accuracy);
  const { maxLatitude, maxLongitude, minAccuracy, maxAccuracy, decimals } = GEOLOCATION_LIMITS;
  if (!Number.isFinite(latitude) || Math.abs(latitude) > maxLatitude) return { ok: false, field: 'latitude', error: `Enter a latitude from −${maxLatitude} to ${maxLatitude}.` };
  if (!hasGeolocationPrecision(latitude)) return { ok: false, field: 'latitude', error: `Use at most ${decimals} decimal places for latitude.` };
  if (!Number.isFinite(longitude) || Math.abs(longitude) > maxLongitude) return { ok: false, field: 'longitude', error: `Enter a longitude from −${maxLongitude} to ${maxLongitude}.` };
  if (!hasGeolocationPrecision(longitude)) return { ok: false, field: 'longitude', error: `Use at most ${decimals} decimal places for longitude.` };
  if (!Number.isInteger(accuracy) || accuracy < minAccuracy || accuracy > maxAccuracy) return { ok: false, field: 'accuracy', error: `Enter accuracy in whole metres from ${minAccuracy} to ${maxAccuracy.toLocaleString('en-US')}.` };
  return { ok: true, geolocation: { latitude, longitude, accuracy } };
}
