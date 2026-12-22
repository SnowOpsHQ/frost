// Type-only from browser.spec (its Zod schemas must stay out of this bundle: strict Trusted Types).
import type { LoadError } from '@app/specs/browser.spec';
import {
  CERT_ERROR_CODE_RANGE,
  CERT_ERROR_FALLBACK,
  CERT_ERROR_REASONS,
  CERT_ERROR_WARNING,
  CRASH_STEP_NOTE,
  CRASH_TITLE,
  INSECURE_RESPONSE_ERROR_CODE,
  LOAD_ERROR_STOPS,
  LOAD_ERROR_TITLES,
  LOAD_STEP_PASSED_NOTES,
  LOAD_STEP_SKIPPED_NOTES,
  LOAD_STEPS,
  OFFLINE_ERROR_CODES,
  OFFLINE_PRESET_ERROR,
  UNREACHABLE_ERROR_CODES,
  type LoadErrorClass,
  type LoadErrorStop,
  type LoadStep,
  type LoadStepState,
} from '@app/specs/browse-guard.spec';

// The chrome's error and crash panels (spec `browse-guard.feature.md`, Renderer): pure copy and
// actions, so the panel component only renders what this answers.

export type PanelAction = 'edit' | 'retry' | 'back';

/** One step of the path a request takes, and how it went. */
export interface PathStep {
  readonly step: LoadStep;
  readonly state: LoadStepState;
  readonly note: string;
}

export interface LoadErrorView {
  readonly errorClass: LoadErrorClass;
  /** How far the request got; `null` when the code doesn't say (never a guess). */
  readonly path: readonly PathStep[] | null;
  readonly title: string;
  readonly message: string;
  /** Chromium's short error name (`ERR_CONNECTION_REFUSED`), shown small under the actions. */
  readonly detail: string;
  /** In display order, the main one first. A certificate error is never bypassable: there is no "proceed" action. */
  readonly actions: readonly PanelAction[];
}

/** Whether `code` is a certificate failure (`CERT_ERROR_CODE_RANGE`, `INSECURE_RESPONSE_ERROR_CODE`). */
export function isCertificateErrorCode(code: number): boolean {
  return (code >= CERT_ERROR_CODE_RANGE.min && code <= CERT_ERROR_CODE_RANGE.max) || code === INSECURE_RESPONSE_ERROR_CODE;
}

export function loadErrorClass(code: number): LoadErrorClass {
  if (isCertificateErrorCode(code)) return 'certificate';
  if ((OFFLINE_ERROR_CODES as readonly number[]).includes(code)) return 'offline';
  if ((UNREACHABLE_ERROR_CODES as readonly number[]).includes(code)) return 'unreachable';
  return 'generic';
}

/** The host (with port) of `url`, else a neutral stand-in. */
export function panelHost(url: string): string {
  try {
    const host = new URL(url).host;
    if (host !== '') return host;
  } catch {
    // Not a URL: fall through.
  }
  return 'this site';
}

/** The path with `failed` at its step, what came before it passed and what came after not reached. */
function pathTo(failed: { readonly step: LoadStep; readonly note: string }, notes: Pick<LoadErrorStop, 'addressSkipped' | 'pageSkipped'> = {}): PathStep[] {
  const at = LOAD_STEPS.indexOf(failed.step);
  return LOAD_STEPS.map((step, index): PathStep => {
    if (index === at) return { step, state: 'failed', note: failed.note };
    if (index > at) return { step, state: 'skipped', note: (step === 'page' ? notes.pageSkipped : undefined) ?? LOAD_STEP_SKIPPED_NOTES[step] };
    if (step === 'address' && notes.addressSkipped !== undefined) return { step, state: 'skipped', note: notes.addressSkipped };
    return { step, state: 'passed', note: LOAD_STEP_PASSED_NOTES[step] };
  });
}

/** What the code says about this error: its own entry, a certificate's reason, or only general wording. */
function stopOf(errorClass: LoadErrorClass, code: number, offlinePreset: boolean): LoadErrorStop {
  if (errorClass === 'offline' && offlinePreset) return OFFLINE_PRESET_ERROR;
  if (errorClass === 'certificate') {
    const { note, reason } = CERT_ERROR_REASONS[code] ?? CERT_ERROR_FALLBACK;
    return { message: `${reason} ${CERT_ERROR_WARNING}`, failed: { step: 'connection', note }, pageSkipped: 'Not loaded' };
  }
  return LOAD_ERROR_STOPS[code] ?? { message: 'Something went wrong while loading {host}.' };
}

/** `text` with the failed URL's parts in its placeholders. */
function filled(text: string, url: string): string {
  const parsed = URL.canParse(url) ? new URL(url) : null;
  const hostname = parsed !== null && parsed.hostname !== '' ? parsed.hostname : 'this site';
  // The default port is never written in a URL, so a missing one has no number to name.
  const ported = parsed === null || parsed.port === '' ? text.replaceAll('Port {port}', 'This port') : text.replaceAll('{port}', parsed.port);
  const whole = ported.replaceAll('{hostname}', hostname).replaceAll('{host}', panelHost(url));
  return whole.startsWith('this site') ? `T${whole.slice(1)}` : whole;
}

/**
 * What the error panel shows for `error` (`canGoBack`: whether the tab has a page to go back to;
 * `offlinePreset`: the tab's render profile has the network preset Offline).
 */
export function loadErrorView(error: LoadError, canGoBack: boolean, offlinePreset = false): LoadErrorView {
  const errorClass = loadErrorClass(error.code);
  const stop = stopOf(errorClass, error.code, offlinePreset);
  const main: PanelAction[] = stop.editFirst ? ['edit', 'retry'] : stop.editSecond ? ['retry', 'edit'] : ['retry'];
  return {
    errorClass,
    path: stop.failed === undefined ? null : pathTo({ step: stop.failed.step, note: filled(stop.failed.note, error.url) }, stop),
    title: filled(stop.title ?? LOAD_ERROR_TITLES[errorClass], error.url),
    message: filled(stop.message, error.url),
    detail: error.description,
    actions: canGoBack ? [...main, 'back'] : main,
  };
}

/** What the crash panel shows for a tab whose renderer is gone. */
export function crashView(url: string): { readonly path: readonly PathStep[]; readonly title: string; readonly message: string } {
  return { path: pathTo({ step: 'page', note: CRASH_STEP_NOTE }), title: CRASH_TITLE, message: `Something went wrong while showing ${panelHost(url)}. Reload to try again.` };
}
