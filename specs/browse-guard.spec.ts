/**
 * Browsed-content guard contract (design doc §3 "Security model"; Phase 1 Task 3). Acceptance:
 * `browse-guard.feature.md`. Implemented by `apps/desktop/src/main/browser/guard.ts` (decisions and
 * per-WebContents wiring), `apps/desktop/src/main/security/{gesture,register}.ts` (the Phase 0
 * external-open flow and the app-wide certificate policy), `browser/controller.ts` (tab error,
 * crash and popup state) and the chrome's page panels (`renderer/page-error.ts`).
 *
 * Plain values with no imports, so the chrome renderer can use them without bundling Zod (whose
 * eval probe the app's strict Trusted Types CSP blocks).
 */

/**
 * `about:` documents a tab may navigate to, compared on the parsed URL's path (so any query or
 * fragment is allowed: `about:blank#x` is `about:blank`, as in Chromium, whose renderer commits it
 * without reporting a `will-frame-navigate` at all). `about:blank` in any frame; besides it, the
 * only `about:` URL a **subframe** may navigate to is `<iframe srcdoc>` (`SUBFRAME_ONLY_URLS`).
 */
export const BLANK_ABOUT_PATH = 'blank' as const;

/**
 * Besides `BROWSABLE_SCHEMES` and `about:blank`, the only URL a **subframe** may navigate to:
 * `<iframe srcdoc>`. Its document is written by the embedding page and inherits that page's
 * origin, so it grants nothing the page cannot already do with an `about:blank` frame. Never a
 * main-frame target. (Electron 45 does not report srcdoc loads through `will-frame-navigate`;
 * the rule pins the decision should it ever do so.)
 *
 * Deliberately **not** allowed, in any frame: `data:` (Chromium already blocks top-level `data:`
 * navigations; frost denies `data:` iframes as well, the simpler rule), `blob:`, `filesystem:`,
 * `javascript:` (never reaches main: Chromium runs it inside the page's own context), `file:`,
 * `app:`, `chrome:`, `devtools:`, and any custom scheme.
 */
export const SUBFRAME_ONLY_URLS = ['about:srcdoc'] as const;

/**
 * Load failures the chrome does not report: `ERR_ABORTED` (a navigation the guard dropped, a stop,
 * a superseded load, a link that turned into a download). `ERR_UNSAFE_REDIRECT` (-311) **is**
 * reported: Chromium refuses a server redirect to `data:`, `file:` or `about:` itself (the guard's
 * `will-redirect` never sees it) and commits an error page, so the chrome shows the generic panel
 * rather than a blank tab.
 */
export const IGNORED_LOAD_ERROR_CODES = [-3] as const;

/**
 * Chromium net error codes the error panel reports as an untrusted certificate (inclusive range;
 * `net/base/net_error_list.h`: the certificate errors are -200…-299), plus `ERR_INSECURE_RESPONSE`
 * (-501). A certificate error is never bypassable: main always refuses it (`certificate-error`
 * answers `callback(false)`) and the panel offers no "proceed" action.
 */
export const CERT_ERROR_CODE_RANGE = { min: -299, max: -200 } as const;
export const INSECURE_RESPONSE_ERROR_CODE = -501;

/**
 * Net errors reported as "can't be reached": the connection could not be made or broke
 * (`ERR_TIMED_OUT` -7, `ERR_CONNECTION_CLOSED` -100, `_RESET` -101, `_REFUSED` -102, `_ABORTED`
 * -103, `_FAILED` -104, `ERR_NAME_NOT_RESOLVED` -105, `ERR_ADDRESS_INVALID` -108,
 * `ERR_ADDRESS_UNREACHABLE` -109, `ERR_CONNECTION_TIMED_OUT` -118, `ERR_NAME_RESOLUTION_FAILED`
 * -137, `ERR_EMPTY_RESPONSE` -324).
 */
export const UNREACHABLE_ERROR_CODES = [-7, -100, -101, -102, -103, -104, -105, -108, -109, -118, -137, -324] as const;
/** `ERR_INTERNET_DISCONNECTED`. */
export const OFFLINE_ERROR_CODES = [-106] as const;

/**
 * Error-panel headline per failure class, when `LOAD_ERROR_STOPS` has no title of its own for the code
 * (the body names the host; see `renderer/page-error.ts`).
 */
export const LOAD_ERROR_TITLES = {
  certificate: 'Your connection to this site isn’t private',
  unreachable: 'This site can’t be reached',
  offline: 'There was no connection',
  generic: 'This page couldn’t be loaded',
} as const;
export type LoadErrorClass = keyof typeof LOAD_ERROR_TITLES;

/**
 * `ERR_INTERNET_DISCONNECTED` of a load that ran with the tab's network preset set to Offline
 * (`LoadError.offlinePreset`): that alone gives the code, on a connected device too, so the panel names the
 * setting. It leaves the cause open: the device can have no connection as well, and Chromium may not have
 * confirmed the preset yet. Without it the code says only that this load had no connection. It speaks of that
 * load, not of how the tab is set now.
 */
export const OFFLINE_PRESET_ERROR = {
  title: 'This tab was set to Offline',
  message: 'This tab’s network was set to Offline, which may be why {host} didn’t load. If it still is, choose another network in the Render menu. Then try again.',
} as const;

/** How far a request can get, in order: the error panel draws these three steps. */
export const LOAD_STEPS = ['address', 'connection', 'page'] as const;
export type LoadStep = (typeof LOAD_STEPS)[number];
export const LOAD_STEP_LABELS = { address: 'Address', connection: 'Connection', page: 'Page' } as const satisfies Record<LoadStep, string>;
/** The path's accessible name, and what each step's state is called for assistive technology. */
export const LOAD_PATH_LABEL = 'How far the request got' as const;
export const LOAD_STEP_STATE_LABELS = { passed: 'passed', failed: 'failed', skipped: 'not reached' } as const;
export type LoadStepState = keyof typeof LOAD_STEP_STATE_LABELS;
/** The line under a step that passed, and under one after the failed step. */
export const LOAD_STEP_PASSED_NOTES = { address: 'Found', connection: 'Connected', page: 'Loaded' } as const satisfies Record<LoadStep, string>;
export const LOAD_STEP_SKIPPED_NOTES = { address: 'Not checked', connection: 'Not tried', page: 'Not requested' } as const satisfies Record<LoadStep, string>;

/**
 * What one net error code says. `{host}`, `{hostname}` (without the port) and `{port}` are the failed
 * URL's. Only what the code itself proves: `failed` is left out when Chromium reports the code from
 * more than one step (no path is drawn), and `address` / `page` name another state or line where the
 * usual one would claim too much (nothing looked the name up; a request may have been sent).
 */
export interface LoadErrorStop {
  readonly title?: string;
  readonly message: string;
  readonly failed?: { readonly step: LoadStep; readonly note: string };
  /** The address step was never checked here (left to a proxy): its line. */
  readonly addressSkipped?: string;
  /** The page step's line after an earlier failure, when "Not requested" is not certain. */
  readonly pageSkipped?: string;
  /** The address itself is the likely cause: Edit address is the main action (else Try again). */
  readonly editFirst?: true;
  /** The address may be the cause (a wrong port, a server that is off): Edit address comes second. */
  readonly editSecond?: true;
}

const NOT_RECEIVED = 'Not received';
const LEFT_TO_PROXY = 'Left to the proxy';
const BROKEN_ANSWER = {
  title: 'The site’s answer can’t be read',
  message: '{host} answered, but the answer was damaged or didn’t follow the web’s rules, so there is no page to show.',
  failed: { step: 'page', note: 'Unreadable answer' },
} as const satisfies LoadErrorStop;
const CLIENT_CERTIFICATE = {
  title: 'This site needs a client certificate',
  message: '{host} asked for a certificate that identifies you. frost never sends one, so the connection ended.',
  failed: { step: 'connection', note: 'Certificate asked for' },
  pageSkipped: NOT_RECEIVED,
} as const satisfies LoadErrorStop;

/**
 * Per net error code (`net/base/net_error_list.h`): where the load stopped and why. A code that is not
 * here, nor a certificate error, gets its class's title, general wording and no path.
 */
export const LOAD_ERROR_STOPS: Readonly<Record<number, LoadErrorStop>> = {
  // ERR_TIMED_OUT: any step can time out with it.
  [-7]: { title: 'The request timed out', message: 'Loading {host} took too long. The site may be busy or off, or this network may be slow.' },
  // ERR_NETWORK_CHANGED
  [-21]: { title: 'Your network changed', message: 'This device’s network connection changed while {host} was loading.' },
  // ERR_CONNECTION_CLOSED, ERR_CONNECTION_RESET, ERR_CONNECTION_ABORTED
  [-100]: { title: 'The connection was closed', message: 'The connection to {host} was closed before the page arrived.', failed: { step: 'connection', note: 'Closed early' }, pageSkipped: NOT_RECEIVED },
  [-101]: { title: 'The connection was cut off', message: 'The connection to {host} was reset before the page arrived.', failed: { step: 'connection', note: 'Reset' }, pageSkipped: NOT_RECEIVED },
  [-103]: { title: 'The connection was cut off', message: 'The connection to {host} ended before the page arrived.', failed: { step: 'connection', note: 'Ended early' }, pageSkipped: NOT_RECEIVED },
  // ERR_CONNECTION_REFUSED
  [-102]: { title: 'The connection was refused', message: '{host} refused to connect. The server may be off, or the port in the address may be wrong.', failed: { step: 'connection', note: 'Refused' }, editSecond: true },
  // ERR_CONNECTION_FAILED
  [-104]: { message: 'The connection to {host} failed.', failed: { step: 'connection', note: 'Failed' }, editSecond: true },
  // ERR_NAME_NOT_RESOLVED
  [-105]: {
    title: 'This address can’t be found',
    message: '{host}’s server address couldn’t be found. Check the spelling. If it is right, the site or this network’s name lookup (DNS) may have a problem.',
    failed: { step: 'address', note: 'Not found' },
    editFirst: true,
  },
  // ERR_INTERNET_DISCONNECTED: a lookup or a connection may have been tried first, so no step is named.
  [-106]: { message: 'frost had no internet connection when it tried to load {host}. Check this device’s network, then try again.' },
  // ERR_SSL_PROTOCOL_ERROR, ERR_SSL_VERSION_OR_CIPHER_MISMATCH: no plain-HTTP advice, a secure connection failed.
  [-107]: {
    title: 'A secure connection couldn’t be made',
    message: 'A secure connection to {host} couldn’t be set up. The site may be set up wrongly, or something on the network may be in the way.',
    failed: { step: 'connection', note: 'Not secure' },
  },
  [-113]: {
    title: 'A secure connection couldn’t be made',
    message: '{host} and frost have no secure connection method in common. The site may only support ones that are no longer safe.',
    failed: { step: 'connection', note: 'Not secure' },
  },
  // ERR_ADDRESS_INVALID
  [-108]: { title: 'This address can’t be used', message: '{host} has an IP address or a port that can’t be connected to. Check the address.', failed: { step: 'address', note: 'Not valid' }, editFirst: true },
  // ERR_ADDRESS_UNREACHABLE: usually, not always, no route.
  [-109]: { message: 'This device couldn’t reach {host}’s IP address. Usually that means there is no network route to it: the server may be off, or on a network this device isn’t on.', failed: { step: 'connection', note: 'Unreachable' }, editSecond: true },
  // ERR_SSL_CLIENT_AUTH_CERT_NEEDED, ERR_BAD_SSL_CLIENT_AUTH_CERT (`select-client-certificate` answers with none)
  [-110]: CLIENT_CERTIFICATE,
  [-117]: CLIENT_CERTIFICATE,
  // ERR_TUNNEL_CONNECTION_FAILED, ERR_PROXY_CONNECTION_FAILED
  [-111]: { title: 'No connection through the proxy', message: 'A connection to {host} couldn’t be set up through the proxy server. The proxy may not allow it, or may not reach the site.', failed: { step: 'connection', note: 'Not through the proxy' }, addressSkipped: LEFT_TO_PROXY },
  [-130]: {
    title: 'The proxy can’t be reached',
    message: 'Requests here go through a proxy server, and frost couldn’t connect to it. Check the proxy settings. Nothing was sent to {host}.',
    failed: { step: 'connection', note: 'No proxy' },
    addressSkipped: LEFT_TO_PROXY,
  },
  // ERR_CONNECTION_TIMED_OUT
  [-118]: { title: 'The connection timed out', message: 'Connecting to {host} took too long. The server may be busy or off.', failed: { step: 'connection', note: 'No answer' }, editSecond: true },
  // ERR_NAME_RESOLUTION_FAILED: the lookup itself failed, which says nothing about the spelling.
  [-137]: { title: 'The address lookup failed', message: '{host}’s server address couldn’t be looked up. This network’s name lookup (DNS) may have a problem.', failed: { step: 'address', note: 'Lookup failed' }, editSecond: true },
  // ERR_INVALID_URL
  [-300]: { title: 'This address isn’t valid', message: 'This isn’t an address frost can open. Check it for a typo.', failed: { step: 'address', note: 'Not valid' }, editFirst: true },
  // ERR_TOO_MANY_REDIRECTS, ERR_UNSAFE_REDIRECT
  [-310]: { title: 'This page redirects too often', message: 'The request for {host} was sent on to another address too many times, so no page was reached.', failed: { step: 'page', note: 'Too many redirects' } },
  [-311]: { title: 'This redirect was blocked', message: 'The site sent the request on to an address that a web page isn’t allowed to open.', failed: { step: 'page', note: 'Blocked redirect' } },
  // ERR_UNSAFE_PORT: Chromium refuses the port before any request.
  [-312]: {
    title: 'Port {port} can’t be opened',
    message: 'Port {port} is reserved for a service that isn’t a website, so the browser blocks it. Nothing was sent to {hostname}. Check the port in the address.',
    failed: { step: 'address', note: 'Port {port} is blocked' },
    editFirst: true,
  },
  // ERR_INVALID_RESPONSE, ERR_INVALID_CHUNKED_ENCODING, ERR_CONTENT_DECODING_FAILED, ERR_INVALID_HTTP_RESPONSE
  [-320]: BROKEN_ANSWER,
  [-321]: BROKEN_ANSWER,
  [-330]: BROKEN_ANSWER,
  [-370]: BROKEN_ANSWER,
  // ERR_HTTP2_PROTOCOL_ERROR: on the connection or on this request, before an answer or during one.
  [-337]: { title: 'The connection broke its protocol', message: 'The HTTP/2 connection to {host} had a protocol error, so the page couldn’t be loaded. The site, or something between it and this device, may be set up wrongly.' },
  // ERR_EMPTY_RESPONSE
  [-324]: { title: 'The site sent nothing back', message: '{host} closed the connection without sending any data.', failed: { step: 'page', note: 'Nothing sent' } },
  // ERR_HTTP_RESPONSE_CODE_FAILURE: a status outside 2xx; it doesn't say whether a body came with it.
  [-379]: { title: 'The site sent an error', message: '{host} answered with an HTTP error, so there is no page to show.', failed: { step: 'page', note: 'Error answer' } },
};

/** The sentence every certificate error ends with; before it, what the code says is wrong. Never a way past it. */
export const CERT_ERROR_WARNING = 'The page wasn’t loaded: someone may be impersonating the site.' as const;
export const CERT_ERROR_REASONS: Readonly<Record<number, { readonly note: string; readonly reason: string }>> = {
  // ERR_CERT_COMMON_NAME_INVALID, _DATE_INVALID, _AUTHORITY_INVALID, _REVOKED
  [-200]: { note: 'Wrong certificate', reason: '{host}’s certificate belongs to a different address.' },
  [-201]: { note: 'Certificate out of date', reason: '{host}’s certificate has expired or isn’t valid yet by this device’s clock.' },
  [-202]: { note: 'Unknown issuer', reason: '{host}’s certificate comes from an issuer this device doesn’t trust.' },
  [-206]: { note: 'Certificate revoked', reason: '{host}’s certificate was withdrawn by its issuer.' },
  // ERR_INSECURE_RESPONSE: a certificate error is only an example of its cause.
  [-501]: { note: 'Not secure', reason: 'The answer from {host} wasn’t secure.' },
};
/** Any other certificate error. */
export const CERT_ERROR_FALLBACK = { note: 'Certificate refused', reason: 'frost couldn’t verify the certificate of {host}.' } as const;

/** Crash-panel headline (`render-process-gone`). The panel draws no path: the event says nothing about the request. */
export const CRASH_TITLE = 'This page crashed' as const;

/**
 * Tab placement of a gesture-backed popup (`window.open` / `target=_blank`): a new **background**
 * tab to the right of its opener, after the tabs that opener already opened (so a run of popups
 * keeps its order). The opener stays active.
 */
export const POPUP_TAB_DISPOSITION = 'background' as const;
