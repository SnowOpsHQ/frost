import { shell, type WebContents } from 'electron';
import { hasTransientActivation, isActivationInput, parseExternalUrl, resolveExternalOpen } from './policy';

// The Phase 0 external-open flow (spec `security-policy.spec.ts`, acceptance `external-url.feature.md`),
// shared by the app pin (`register.ts`) and the browse guard (`browser/guard.ts`, Task 3) so the
// gesture rules and the scheme allowlist live in one place.

export interface UserGesture {
  /**
   * Whether a trusted activation input arrived within `USER_ACTIVATION_WINDOW_MS`; reading it
   * consumes it (like Chromium's transient activation), so one activation backs at most one open.
   */
  consume(): boolean;
}

/**
 * Tracks trusted activation inputs (`input-event`: OS/browser input only, never page-synthesized)
 * on `contents`. Per WebContents, not per frame (spec known limit: Electron reports neither input
 * nor window-open per frame).
 *
 * An activation belongs to the document it was given to: a main-frame cross-document commit
 * (`did-navigate`) ends it, so the page a click navigated to (directly or through redirects) cannot
 * spend it (`browse-guard.feature.md`, gesture-ends-with-navigation). Not cleared when a navigation
 * starts (a click on a `mailto:` link must still back that navigation) nor on a same-document one.
 */
export function trackUserGesture(contents: WebContents, now: () => number): UserGesture {
  let lastActivationAt: number | undefined;
  contents.on('input-event', (_event, input) => {
    if (isActivationInput(input.type)) lastActivationAt = now();
  });
  contents.on('did-navigate', () => {
    lastActivationAt = undefined;
  });
  return {
    consume() {
      const userGesture = hasTransientActivation(lastActivationAt, now());
      lastActivationAt = undefined;
      return userGesture;
    },
  };
}

/**
 * Opens `url` with `shell.openExternal` if `resolveExternalOpen` allows it (allowlisted scheme,
 * strict string rules, a real gesture), passing the parsed `href`, never the raw input. Returns
 * the OS promise or null if the policy refused the URL.
 */
function externalOpen(url: string, userGesture: boolean): Promise<void> | null {
  const target = parseExternalUrl(url);
  if (!target || resolveExternalOpen(url, { userGesture }) !== 'allow') return null;
  return shell.openExternal(target.href);
}

/** Feedback needs the OS result so a failed launch leaves a retryable draft. */
export async function waitForExternalOpen(url: string, userGesture: boolean): Promise<boolean> {
  const opening = externalOpen(url, userGesture);
  if (!opening) return false;
  await opening;
  return true;
}

export function openExternalIfAllowed(url: string, userGesture: boolean): boolean {
  const opening = externalOpen(url, userGesture);
  if (!opening) return false;
  // A fixed message: the error can carry the URL (a code, a token in a query).
  opening.catch(() => console.error('frost: openExternal failed'));
  return true;
}
