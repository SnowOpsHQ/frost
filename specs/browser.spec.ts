/**
 * Browser-core contract (design doc §3 "Security model" and §4 Phase 1; Phase 1 Task 1).
 *
 * The app window keeps the chrome (the React UI on `app://app`); each tab is a `WebContentsView`
 * created by the allowlisted factory `createTabView()` (`apps/desktop/src/main/window.ts`) on its
 * own session partition, with no preload. Main owns the browser state (`BrowserController`); the
 * chrome drives it only through the sender-guarded `browser.*` tRPC procedures and long-polls
 * `browser.watch` for changes. Implemented by `apps/desktop/src/main/browser/*` and
 * `packages/ipc-contract/src/router.ts`; acceptance lists: `address-bar.feature.md`,
 * `browser-chrome.feature.md`, `tabs.feature.md` (Task 2), `browse-guard.feature.md` (Task 3).
 */
import { z } from 'zod';
import { MAX_TABS, NOTICE_KINDS } from './tabs.spec';
import { PageAuditSummarySchema } from './audit-summary.schema';
import { MEDIA_TYPES, PROMPTABLE_PERMISSIONS } from './permissions.spec';
import { HIGHLIGHT_MODES } from './seo-sidebar.spec';
import { HIGHLIGHT_PHRASE_MAX_CHARS } from './seo-limits.spec';
import { PALETTE_RETURN_FOCUS } from './command-palette.spec';
import { TabOverridesSchema, TabRenderProfileSchema } from './render-profile.schema.spec';
import { RENDER_PROFILE_STATUSES } from './render-profile.spec';
import { BrowserPolishStateShape } from './browser-polish.schema';
import { DEFAULT_SEARCH_ENGINE, searchEngine } from './browser-polish.spec';
import { TabLocationSchema } from './location-profiles.schema';
import { POPUP_RENDER_MENU_MAX_COORDINATE, RENDER_CUSTOM_KINDS } from './browser-menu.spec';

/**
 * Session partition of every tab view. Separate from the app UI's default session: it has no
 * `app:` protocol handler (so browsed content cannot load `app://`), its own cookies/storage, and
 * deny-by-default permissions with per-origin prompts (`permissions.spec.ts`, Task 4).
 */
export const BROWSE_PARTITION = 'persist:frost-browser' as const;

/**
 * The **browse class** (Phase 12 Task 10a; `browser-chrome.feature.md`, Session classification): the
 * sessions whose WebContents are tabs. "Is this a tab's session?" has one answer, main's registry
 * `apps/desktop/src/main/browser/browse-class.ts` (`isBrowseClassSession`, `browseClassSessions`,
 * `onBrowseClassSession`, `registerBrowseClassSession`), and every consumer asks it:
 * - the app-wide guard's classification (a browse-class WebContents gets the browse guard, anything
 *   else the app pin; `security/register.ts`), main's own tab check, the render-profile debugger,
 *   the devtools Storage tab (the tab's **own** session, from its WebContents), Clear Browsing Data
 *   (every browse-class session) and the cookies-off pair (`cookie-block.ts`, on the tab's own
 *   session, only a browse-class one);
 * - every per-session wiring (the main-frame and request observers, `hardenBrowseSession` with the
 *   permission handlers and the download notice) is one installer, run once on each browse-class
 *   session: the ones present when it is added and every one registered later.
 *
 * Members: the partitions listed here, always (resolved from main once the app is ready), plus the
 * sessions main registers at run time with `registerBrowseClassSession`, which only
 * `apps/desktop/src/main/location/**` may call (Task 10b: one in-memory `frost-location-<profileId>`
 * partition per location profile, registered at first use, before its first tab). An app session (the
 * default session, or the app windows' marked by `registerSecurity`) is never registered. Nothing
 * else is ever browse-class; a session that is missing, throws or is not a member is app content
 * (fail closed). A WebContents is classified once, at its creation, for its life: a tab created on a
 * partition before that partition was registered stays app content. The bounded fetchers (`netHop`, `netResolver`: robots.txt, served HTML, checks,
 * probes, the crawl lane) stay on `BROWSE_PARTITION` alone (Phase 12 Decision 11). No module under
 * `apps/desktop/src/main/` but the registry and that fetcher setup looks a browse session up by
 * partition or compares a session to one (`browse-class-registry-is-the-only-test`).
 */
export const BROWSE_CLASS_PARTITIONS: readonly [typeof BROWSE_PARTITION] = [BROWSE_PARTITION] as const;

// Schemes a tab may load or navigate to, and the shared `http(s)` checks: Zod-free in `web-url.spec.ts`.
export { BROWSABLE_SCHEMES, type BrowsableScheme } from './web-url.spec';

/**
 * Besides `BROWSABLE_SCHEMES`, the only URL a tab may navigate (or be redirected) to: the empty
 * document. Never a typed address-bar result (`about:` input becomes a search).
 */
export const BROWSE_BLANK_URL = 'about:blank' as const;

/**
 * Address-bar input that is not a web address becomes a search: `{q}` is replaced by the trimmed
 * input, `encodeURIComponent`-encoded. The engine is the user's choice from the typed table
 * `SEARCH_ENGINES` (`browser-polish.spec.ts`, Phase 2.5 Task 6); this is the default engine's template.
 */
export const SEARCH_URL_TEMPLATE: string = searchEngine(DEFAULT_SEARCH_ENGINE).template;

/** Longest address-bar input `browser.navigate` accepts (longer input is rejected, not truncated). */
export const ADDRESS_INPUT_MAX_LENGTH = 8_192;

/**
 * Typed hosts loaded over plain `http:` when no scheme is given: `localhost`, the IPv4 loopback
 * block `127.0.0.0/8` (strict dotted quad), `[::1]` and the unspecified address `0.0.0.0`. Every
 * other scheme-less host gets `https:`.
 *
 * Scheme-less hosts are judged **as typed**, before WHATWG parsing (which would expand shorthand
 * IPv4 such as `42` → `0.0.0.42` or `3.14` → `3.0.0.14`): an IPv4 address must be a strict dotted
 * quad (four decimal octets, each ≤ 255, no leading zeros); a domain needs at least two DNS labels
 * and a letter (or punycode) TLD; one trailing dot is allowed. A scheme-less authority containing
 * `@` (userinfo, e.g. `paypal.com@evil.com`) is a search. Port `0` is never accepted. With an
 * explicit `http://` / `https://` any non-empty host is kept (intranet names such as `http://nas/`
 * are never sent to the search engine).
 */
export const LOOPBACK_HTTP_HOSTS = ['localhost', '[::1]', '0.0.0.0'] as const;
export const LOOPBACK_IPV4_PATTERN = /^127(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

/**
 * `browser.watch({ sinceVersion })` resolves as soon as the controller's state `version` exceeds
 * `sinceVersion`, or after this long with the current state (so a long-poll never hangs forever).
 * The IPC transport imposes no shorter timeout (`ipcRenderer.invoke` has none).
 */
export const WATCH_TIMEOUT_MS = 25_000;

/**
 * At most this many `browser.watch` calls wait at once (there is one chrome page; a reload may
 * briefly leave an old poll behind). A new watch beyond the cap resolves the **oldest** pending one
 * early with the current state. A `sinceVersion` above the current version is clamped to it, so a
 * watch never waits for a version that may never come (the timeout bounds it as well).
 */
export const MAX_PENDING_WATCHES = 4;

/**
 * webPreferences of every tab view, set **explicitly** by `createTabView()`: the four hardened
 * values of `HARDENED_WEB_PREFERENCES` plus the browse partition (the default: the caller may name
 * another browse-class partition, `BROWSE_CLASS_PARTITIONS`, and only `partition` changes), **no `preload`** (browsed
 * content never gets the IPC bridge), and `disableDialogs` (a page's `alert` / `confirm` /
 * `prompt` never open a native dialog owned by frost with no origin on it; a deliberate Phase 1
 * limit, `browse-guard.feature.md`). Exactly these keys: nothing that loosens the view
 * (`webviewTag`, `nodeIntegrationInSubFrames`, `allowRunningInsecureContent` …) may be added
 * without changing this spec.
 */
export const TAB_VIEW_WEB_PREFERENCES = {
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  webSecurity: true,
  partition: BROWSE_PARTITION,
  disableDialogs: true,
} as const;

/**
 * Why the tab's last main-frame load failed (`did-fail-load`, `browse-guard.feature.md`): Chromium's
 * net error `code` (negative; never `IGNORED_LOAD_ERROR_CODES`), its short `description`
 * (`ERR_CONNECTION_REFUSED` …) and the URL that failed, without userinfo; `offlinePreset`: whether the
 * tab's render profile had the network preset set to Offline while that load ran (and Chromium had not refused it), recorded with the failure
 * because the setting can change afterwards. Set until a main-frame page commits; while set, the tab's view is hidden and the chrome shows its error panel.
 */
export const LoadErrorSchema = z.strictObject({
  code: z.int().negative(),
  description: z.string(),
  url: z.string(),
  offlinePreset: z.boolean(),
});
export type LoadError = z.infer<typeof LoadErrorSchema>;

/**
 * The permission prompt a tab shows (`permissions.feature.md`): the head of that tab's queue.
 * `id` is an opaque, unguessable, single-use UUID (`crypto.randomUUID`); `origin` is the
 * **requesting** frame's serialized origin (`https://example.com`, never the top-level page's when
 * a subframe asked); `topLevelOrigin` the top-level page's origin when it differs (the requester
 * is embedded; the decision is scoped to that pair), else `null`; `mediaTypes` (only for `media`)
 * the devices still to decide, camera first.
 */
export const PermissionPromptSchema = z.strictObject({
  id: z.uuid(),
  origin: z.string(),
  topLevelOrigin: z.string().nullable(),
  permission: z.enum(PROMPTABLE_PERMISSIONS),
  mediaTypes: z.array(z.enum(MEDIA_TYPES)).min(1).max(MEDIA_TYPES.length).optional(),
});
export type PermissionPrompt = z.infer<typeof PermissionPromptSchema>;

/** One tab as the chrome sees it. An empty tab (nothing loaded yet) has `url === ''`. */
export const TabStateSchema = z.strictObject({
  id: z.int().positive(),
  /** Last committed URL, without userinfo (`user:pass@` is never shown); `''` while the tab is empty. */
  url: z.string(),
  /**
   * Page title (`''` while empty, and for a page without a <title>: Chromium's URL-derived display
   * title is not reported as one).
   */
  title: z.string(),
  loading: z.boolean(),
  canGoBack: z.boolean(),
  canGoForward: z.boolean(),
  /** The last main-frame load failed (error panel); `null` once a page commits. */
  error: LoadErrorSchema.nullable(),
  /**
   * The tab's renderer is gone (`render-process-gone`): the view is hidden and the chrome shows the
   * crash panel until the next load starts (Reload).
   */
  crashed: z.boolean(),
  /**
   * The page stopped responding (`unresponsive`) and has not responded since (`responsive`); the
   * status bar says so while this tab is active (`UNRESPONSIVE_STATUS`).
   */
  unresponsive: z.boolean(),
  /**
   * The permission prompt this tab shows (the head of its queue), or `null`. The chrome shows it
   * only while the tab is active; a background tab with one gets an indicator in the strip.
   */
  permissionPrompt: PermissionPromptSchema.nullable(),
  /**
   * HTML fullscreen (`permissions.spec.ts`, `fullscreen`): `notice` while the chrome's notice
   * banner shows above the page (`FULLSCREEN_NOTICE_MS`), then `full` (the view covers the whole
   * window); `null` when not fullscreen.
   */
  fullscreen: z.enum(['notice', 'full']).nullable(),
  /**
   * The page's zoom factor (`page-commands.spec.ts`, `ZOOM_FACTORS`; `1` is 100 %, also for an
   * empty tab). Per host in Chromium: tabs on the same host share it.
   */
  zoom: z.number().min(0.25).max(5),
  /**
   * Increases each time the tab's SEO audit changes (`seo-sidebar.spec.ts`: it became pending,
   * ready or unavailable); `0` before its first. The chrome asks `seo.getAudit` again whenever the
   * active tab's `auditVersion` (or URL) changes, so `browser.watch` is what wakes the sidebar.
   */
  auditVersion: z.int().nonnegative(),
  /**
   * The last audit of the page the tab shows, in numbers (`audit-summary.spec.ts`), kept while the tab
   * is in the background; absent when there is none (not audited yet, or the tab moved to another URL).
   */
  auditSummary: PageAuditSummarySchema.optional(),
  /**
   * Increases by one each time a new main-frame document commits in the tab (`did-navigate`: a
   * navigation, back / forward to another document, and a reload, also of the same URL); `0` before
   * its first. An in-page navigation (`did-navigate-in-page`) does not change it. The chrome uses it
   * as a document's identity where the URL is not one (the Speed panel's poll session).
   */
  documentSeq: z.int().nonnegative(),
  /**
   * When the tab last loaded (Unix ms; `main/changes/loads.ts`): its document committed or finished
   * loading, or the page moved to another URL in place; absent before its first. An audit taken at or
   * before it is the last load's (`changes.spec.ts`, `auditedSinceLoad`).
   */
  loadedAt: z.number().nonnegative().optional(),
  /** Changes when Chromium supplies new favicon candidates. URLs stay in main. */
  faviconRevision: z.int().positive().optional(),
  /**
   * The SEO highlight overlay shown on the tab's page (`seo-sidebar.spec.ts`, `HIGHLIGHT_MODES`):
   * `off` unless `seo.setHighlight` turned it on, and `off` again once the page changes or the tab
   * is no longer the active one.
   */
  highlight: z.enum(HIGHLIGHT_MODES),
  /**
   * The phrase the `keyphrase` highlight boxes (Phase 11 Task 2; `seo-snapshot.spec.ts`,
   * `SeoHighlightInputSchema`): main's own copy of the phrase it accepted, `null` in every other mode.
   * It goes back to `null` with the mode (navigation, another tab, the page removing the overlay).
   */
  highlightPhrase: z.string().max(HIGHLIGHT_PHRASE_MAX_CHARS).nullable(),
  /**
   * The tab's render profile (`render-profile.spec.ts`, `TabRenderProfile`): its own, or its site's
   * pin; `null` while it renders as frost does by default. Always shown on the tab, in the status bar
   * and around the page area (`render-profile.feature.md`).
   */
  renderProfile: TabRenderProfileSchema.nullable(),
  /**
   * The tab's overrides (Phase 11 Task 6; `render-profile.spec.ts`, `TabOverrides`): CSS off, cookies
   * off and a browser geolocation, beside the render profile and never part of it. All off by
   * default; they end with the tab and are never pinned or inherited.
   */
  tabOverrides: TabOverridesSchema,
  /**
   * Whether the overrides' CDP part (cookies off, a location) is in effect (`RenderProfileStatus`,
   * whole-branch review): `applying` while their commands are unanswered, `failed` when the debugger
   * could not be attached or refused one (the page then runs without them, and the render-profile
   * bar and the status-bar chip say so, with or without a profile), else `active` (also when no
   * override has a CDP part: CSS off is a page script). Also `failed` while cookies are off but the
   * HTTP cookie block refused the tab (its session is not browse-class, or the blocking pair could not
   * be registered: Phase 12 Task 10a), so the UI never claims "cookies off" while cookies flow.
   */
  overridesStatus: z.enum(RENDER_PROFILE_STATUSES),
  /**
   * The document marker (Decision 8): the tab's current main-frame document **loaded** under an
   * override. Set when a main-frame document commits, or is still loading, while any override is on
   * (also one switched on mid-load), and (security-review ruling, stricter than Decision 8's wording)
   * whenever an override turns on while the tab shows a committed document, even one that finished
   * loading; cleared only by a later main-frame navigation to a new document
   * during which no override was on at any point between the navigation's start and its completion.
   * When both rules meet, setting wins. Same-document navigations neither set nor clear it, and
   * turning the overrides off never clears it. Capture and screenshots refuse while it is set.
   */
  loadedUnderOverrides: z.boolean(),
  /**
   * The tab's override revision (Decision 8): raised on every `tabOverrides.set` of the tab and every
   * time the document marker is set; `0` for a tab that never had either. A capture or screenshot
   * records it when it starts and refuses (`tab-emulation-on`, nothing stored) if it moved before
   * the result is stored.
   */
  overridesRevision: z.int().nonnegative(),
  /**
   * The tab's location (Phase 12 Task 10b, `location-profiles.spec.ts`): the location profile whose
   * in-memory partition and proxy the tab runs on, and its label, **set when the tab is created and
   * never changed** (a tab cannot move between partitions). Absent or `null`: the user's own
   * connection (main omits it for such a tab). The tab badge always shows it; the SERP service adds
   * it to a result page's search parameters (`{ via: 'proxy', label }`); Capture and screenshots
   * refuse `location-tab` on any other page; the tab is never written to history or the saved
   * session.
   */
  location: TabLocationSchema.nullable().optional(),
});
export type TabState = z.infer<typeof TabStateSchema>;

// Tab constants the chrome renderer needs at runtime live in the Zod-free `tabs.spec.ts` (Zod in the
// renderer bundle would trip the app's strict Trusted Types CSP); re-exported here for main.
export * from './tabs.spec';

export const NoticeSchema = z.strictObject({
  /** Increases by one with every notice raised (so the same kind twice is two notices). */
  seq: z.int().positive(),
  kind: z.enum(NOTICE_KINDS),
});
export type Notice = z.infer<typeof NoticeSchema>;

/**
 * The whole browser state of the app window. `version` starts at 1 and increases by one on every
 * change, so `watch({ sinceVersion: 0 })` returns the current state at once. `tabs` is in strip
 * order (left to right) and never empty; `activeTabId` is one of their ids.
 *
 * Main cannot focus a renderer input, so it asks the chrome to: `focusAddressBarSeq` increases by
 * one each time the address bar should take focus (new tab, Cmd/Ctrl+L, switching to an empty tab)
 * and the chrome focuses it whenever the value it last saw changes. `notice` is the latest
 * status-bar notice (`null` until one is raised).
 */
export const BrowserStateSchema = z.strictObject({
  version: z.int().positive(),
  tabs: z.array(TabStateSchema).max(MAX_TABS),
  activeTabId: z.int().positive().nullable(),
  focusAddressBarSeq: z.int().nonnegative(),
  /**
   * Increases by one each time the SEO sidebar should be toggled from main (its menu item and
   * reserved shortcut, `seo-sidebar.spec.ts` `SIDEBAR_TOGGLE_SHORTCUT`); the chrome, which owns
   * whether the sidebar is open, toggles whenever the value it last saw changes.
   */
  toggleSidebarSeq: z.int().nonnegative(),
  /**
   * The SEO devtools drawer (`devtools.spec.ts`, `DEVTOOLS_TOGGLE_SHORTCUT`): increases by one each
   * time main is asked to toggle it (its menu item and reserved shortcut); the chrome, which owns
   * open / closed, toggles whenever the value it last saw changes. Main always sends it; optional
   * only so that states built before the drawer existed (test fixtures) stay valid.
   */
  devtoolsToggleSeq: z.int().nonnegative().optional(),
  /**
   * A Browser menu Custom… item was chosen (`browser-menu.spec.ts`, `RENDER_CUSTOM_KINDS`): the chrome
   * opens the custom user-agent or location field for tab `tabId` when `seq` is newer than the last one
   * it consumed, and only while that tab is active (a request for another tab is consumed without
   * opening). Main focuses the chrome first. Absent until the first request; optional, so that states
   * built before the menu existed (test fixtures) stay valid.
   */
  renderCustomRequest: z.strictObject({ kind: z.enum(RENDER_CUSTOM_KINDS), tabId: z.int().positive(), seq: z.int().positive() }).optional(),
  /**
   * The command palette (`command-palette.spec.ts`): `seq` increases by one each time main is asked
   * to open it (its menu item and reserved shortcut); the chrome opens it whenever the value it last
   * saw changes (or closes it, if open). `returnFocus` is where keyboard focus was at that request
   * (`PALETTE_RETURN_FOCUS`), so closing the palette can put it back.
   */
  commandPalette: z.strictObject({ seq: z.int().nonnegative(), returnFocus: z.enum(PALETTE_RETURN_FOCUS) }),
  /**
   * What the floating view shows on screen right now (`floating-view.feature.md`): the visible tab's permission
   * request, its Find Bar, or nothing. All the chrome knows of the view: what is in it stays between main and
   * the view. Main always sends it; optional so that older state fixtures stay valid.
   */
  floating: z.enum(['prompt', 'find']).nullable().optional(),
  /** Where the floating view is on screen, in window content px (as main placed it); `null` while it is away. */
  floatingAt: z.strictObject({ x: z.int(), y: z.int(), width: z.int().positive(), height: z.int().positive() }).nullable().optional(),
  /**
   * Goes up each time Find's shortcut or menu item is used while something of the chrome's covers the page: main opens
   * nothing under it, and the chrome closes the palette for Find, or says what has to be closed first
   * (`floating-view.feature.md`, Focus). Main always sends it; optional so that older state fixtures stay valid.
   */
  findAskedSeq: z.int().nonnegative().optional(),
  notice: NoticeSchema.nullable(),
  /**
   * The content notes' generation (`seo-content.feature.md`): main raises it by one each time every
   * target query and snippet draft is deleted (Clear Browsing Data with its box ticked, or "Delete
   * all notes"); an open Content panel drops its pending edits and reads its notes again whenever it
   * changes. Main always sends it; optional so that older state fixtures stay valid.
   */
  contentNotesGeneration: z.int().nonnegative().optional(),
  // Browser polish (Phase 2.5 Task 6, `browser-polish.schema.ts`): the
  // History view request, the closed-tab count and the search engine.
  ...BrowserPolishStateShape,
});
export type BrowserState = z.infer<typeof BrowserStateSchema>;

/**
 * `browser.closeTab` / `browser.activateTab` input: an existing tab's id (a positive safe integer;
 * an id that names no open tab is a no-op answering `false`, never an error).
 */
export const TabIdInputSchema = z.strictObject({ tabId: z.int().positive() });
export type TabIdInput = z.infer<typeof TabIdInputSchema>;

/**
 * `browser.closeTab` input: the tab's id, and `keepFocus: true` when the close comes from the
 * tablist's Delete (`tabs.feature.md`, Keeping focus on a close): main then leaves focus where it is
 * (on the neighbour tab in the chrome) instead of focusing the new active tab's page or the address
 * bar. Absent for every other close (Mod+W, the ×, middle-click).
 */
export const CloseTabInputSchema = z.strictObject({ tabId: z.int().positive(), keepFocus: z.literal(true).optional() });
export type CloseTabInput = z.infer<typeof CloseTabInputSchema>;


/**
 * `browser.setPageBounds` input: the chrome's page area in window content (CSS = DIP) pixels.
 * Finite numbers only (Zod 4's `z.number()` rejects `NaN`/`Infinity`); main rounds them to integers
 * and clamps the rectangle to the window's content size before applying it to the tab view.
 */
export const PageBoundsSchema = z.strictObject({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
  /**
   * For the floating view (`floating-view.feature.md`, Its place): `covered` while the chrome has something of its
   * own over the page column (a sheet, the command palette, an image preview), so the view goes; `addressX` where the
   * Address Bar starts, which a permission request hangs under (clamped to the window).
   */
  covered: z.boolean().optional(),
  addressX: z.number().optional(),
});
export type PageBounds = z.infer<typeof PageBoundsSchema>;

/**
 * `browser.popupRenderMenu` input (the Browser menu, `browser-menu.spec.ts`): where the render control's
 * popup opens, the control's bottom-left corner in window content px (the unit `setPageBounds` uses),
 * finite and from 0 to `POPUP_RENDER_MENU_MAX_COORDINATE`; main rounds it and clamps it to the window.
 * Only the point: never a tab id or menu content (main builds the menu from the active tab's state).
 */
export const PopupRenderMenuInputSchema = z.strictObject({
  x: z.number().min(0).max(POPUP_RENDER_MENU_MAX_COORDINATE),
  y: z.number().min(0).max(POPUP_RENDER_MENU_MAX_COORDINATE),
});
export type PopupRenderMenuInput = z.infer<typeof PopupRenderMenuInputSchema>;

/**
 * `browser.popupRenderMenu` result, once the popup has closed: `custom` is `true` when the item chosen
 * was a Custom… item (the chrome then focuses the custom field, not the control). A call while a popup
 * is open answers `{ custom: false }` at once.
 */
export const PopupRenderMenuResultSchema = z.strictObject({ custom: z.boolean() });
export type PopupRenderMenuResult = z.infer<typeof PopupRenderMenuResultSchema>;

/**
 * `browser.openBackgroundTab` input (Phase 2 Task 2: a link or image in the SEO sidebar): an
 * `http(s)` URL, opened in a new background tab right of the active tab (after the tabs it already
 * opened), the active tab staying active. Any other scheme, an unparsable URL, no window, or
 * `MAX_TABS` (which raises the `tab-limit` notice) opens nothing and answers `null`; otherwise
 * the new tab's id. The URL is loaded as is (no address-bar resolution, no referrer).
 */
export const OpenBackgroundTabInputSchema = z.strictObject({
  url: z.string().min(1).max(ADDRESS_INPUT_MAX_LENGTH),
  /**
   * Whether the new tab starts with the active tab's own render profile (`render-profile.feature.md`,
   * Popups): only for a page of the audited site; tools, help pages, robots.txt and sitemaps leave it
   * out (no profile).
   */
  inherit: z.boolean().optional(),
});
export type OpenBackgroundTabInput = z.infer<typeof OpenBackgroundTabInputSchema>;

/** Window title while a page is shown: `<page title> — frost`; an empty tab shows `APP_WINDOW_TITLE`. */
export const APP_WINDOW_TITLE = 'frost' as const;
export const WINDOW_TITLE_SEPARATOR = ' — ' as const;
/** A longer page title is cut to this many characters (the last one an ellipsis `…`) in the window title. */
export const WINDOW_TITLE_MAX_PAGE_TITLE_LENGTH = 200;

/**
 * `browser.navigate` input: what the user typed (resolved in main by `resolveAddressInput`). The
 * procedure answers `true` if a navigation started, `false` for a no-op (empty input, no tab).
 */
export const NavigateInputSchema = z.strictObject({ input: z.string().max(ADDRESS_INPUT_MAX_LENGTH) });
export type NavigateInput = z.infer<typeof NavigateInputSchema>;

/** `browser.watch` input: the last `version` the chrome has seen (`0` before the first call). */
export const WatchInputSchema = z.strictObject({ sinceVersion: z.int().nonnegative() });
export type WatchInput = z.infer<typeof WatchInputSchema>;
