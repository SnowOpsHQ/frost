import type { createImagePreview } from '../seo/image-preview';
import type { SavedSession } from '@app/db';
import type { BrowserService, SeoService, TabOverridesService } from '@app/ipc-contract';
import { copyValueOf, filterLinks, formatJson, missingAltSource, linkTargetKey, linksCsv, pageUrls, socialPreview } from '@app/seo-core';
import { APP_WINDOW_TITLE, MAX_TABS, WINDOW_TITLE_SEPARATOR, type BrowserState, type Notice, type NoticeKind } from '@app/specs/browser.spec';
import { OPEN_IN_TEMPLATES, type OpenInAgreement, type OpenInTemplateId, type OpenToolResult, type PaletteReturnFocus } from '@app/specs/command-palette.spec';
import { isPublicAddress, openInSite, openInUrl, sendsQuery } from '@app/specs/open-in.spec';
import { FULLSCREEN_BANNER_HEIGHT } from '@app/specs/permissions.spec';
import type { PageCommand } from '@app/specs/page-commands.spec';
import { DEFAULT_TAB_OVERRIDES, type RenderProfile, type TabOverrides, type TabRenderProfile } from '@app/specs/render-profile.spec';
import { isWebUrl, parseWebUrl } from '@app/specs/web-url.spec';
import { browserMenuItems, browserMenuModel, type BrowserMenuItemId, type BrowserMenuState, type RenderCustomKind } from '@app/specs/browser-menu.spec';
import { FLOATING_UNCOVER_MS, type FloatingLayout, type FloatingRect } from '@app/specs/floating-view.spec';
import { pageViewRadius } from '@app/specs/workspace-layout.spec';
import { displayUrl, resolveAddressInput } from './address';
import { createFullscreen } from './fullscreen';
import { createPageCommands } from './page-commands';
import { pageTitle } from './page-title';
import { createTabRenderProfiles, type RenderProfileOptions } from './render-profile';
import { browserMenuAction, createRenderMenuPopup, type RenderMenuOptions } from './render-menu';
import { withAuditProfiles } from './render-profile-audits';
import { createCookieBlock, type CookieBlock } from './cookie-block';
import type { CssOffTarget } from './css-off';
import { createTabOverrides } from './tab-overrides';
import { createSessionSync, restoredStrip, type SessionSink } from './session-sync';
import { createTabA11y, type A11yRunner } from '../seo/a11y-runs';
import { sameAudit } from '../seo/audit-ref';
import { createTabAudits, type TabAuditsOptions } from '../seo/auditor';
import { withKnown } from '../seo/context-source';
import { createTabHighlights, type HighlightPainter } from '../seo/highlights';
import { keyphraseHighlightTarget, sentenceHighlightTargets } from '../seo/highlight-targets';
import { createTabSpeed, type TabSpeedOptions } from '../seo/vitals-tabs';
import { matchDevtoolsShortcut, matchFindStepShortcut, matchPageShortcut, matchSidebarShortcut, matchTabShortcut, type KeyInput, type TabShortcut } from './shortcuts';
import { createStateWatch } from './state-watch';
import { wireTabView, type TabContextMenuRequest } from './tab-events';
import { aliveContents, capTitle, clampPageBounds, createTab, emptyTabState, noop, sameTabState, showsPage, zoomOf, type HostWindow, type PageState, type StripState, type Tab, type TabView } from './tab-model';
import { createTabPrompts, type TabPermissions } from './tab-permissions';
import type { FindService, FloatingService } from '@app/ipc-contract';
import { DEFAULT_SEARCH_ENGINE, type SearchEngineId } from '@app/specs/browser-polish.spec';
import { createTabFinds } from './find';
import { createFloatingViewHost, type FloatingViewFactory } from './floating-view';
import { captureClosedTab, createClosedTabStack, restoreClosedHistory } from './history-closed-tabs';
import { locationPartition } from '@app/specs/location-profiles.spec';
import type { TabLocation } from '@app/specs/location-profiles.schema';
import { pageRefOf, samePage, type PageRef } from '@app/specs/page-ref.spec';

// Main-process owner of all browser state (spec `browser-chrome.feature.md` and `tabs.feature.md`,
// Controller). Only Electron *types* are imported: the view factory and the window are injected, so
// this runs under Vitest with plain fakes. Its parts: the tab model (`tab-model.ts`), each tab
// view's events (`tab-events.ts`), HTML fullscreen (`fullscreen.ts`), the session database's side
// (`session-sync.ts`), state versioning and `watch` (`state-watch.ts`), the permission broker's
// side (`tab-permissions.ts`), the page commands (`page-commands.ts`) and the SEO auditor
// (`../seo/auditor.ts`); this file holds the strip and its commands.
//
// Only the active tab's view is ever attached to the window's `contentView`, and only while it shows
// a page: a tab whose last load failed or whose renderer crashed shows the chrome's error / crash
// panel instead (`browse-guard.feature.md`), so its view is detached. Other tabs' views stay alive
// (each keeps its own page and history) but detached. Tab commands need a window: without one
// (macOS, after the last window closed) they change nothing, and New Tab asks the app to open one.
//
// Session (spec `browser-session-db.feature.md`): the tab strip saved at the last launch replaces
// the initial empty tab before the first window is attached; only the active restored tab loads
// at once, the others when first activated. While a window is attached, every change of the strip
// (each tab's URL and title, the active tab) is handed to the session sink, and committed pages
// are recorded as visits.

export { clampPageBounds, type HostWindow, type TabView } from './tab-model';
export type { SessionSink } from './session-sync';
export type { TabContextMenuRequest } from './tab-events';
export type { TabPermissions } from './tab-permissions';
export type { RenderMenuOptions, RenderMenuPopup } from './render-menu';

export interface BrowserController extends BrowserService {
  /**
   * Shows this controller's tabs in `win` (one window in Phase 1). The controller starts with one
   * empty tab; when the window closes its tabs' WebContents are closed and one empty tab remains.
   * Attaching the same window again is a no-op.
   */
  attach(win: HostWindow): void;
  /** How many `watch` calls are waiting (at most `MAX_PENDING_WATCHES`). */
  pendingWatches(): number;
  /**
   * Calls `listener` after every state change (Phase 11 Task 9: the agent's attached-tab chips);
   * answers its unsubscribe. A listener that throws is ignored.
   */
  onStateChange(listener: () => void): () => void;
  /** Closes the active tab (Cmd/Ctrl+W). */
  closeActiveTab(): boolean;
  /** Activates the tab at `index` in strip order (Cmd/Ctrl+1…8); `false` past the end. */
  activateTabAt(index: number): boolean;
  /** Activates the last tab (Cmd/Ctrl+9). */
  activateLastTab(): boolean;
  /** Activates the next tab, wrapping (Ctrl+Tab). */
  activateNextTab(): boolean;
  /** Activates the previous tab, wrapping (Ctrl+Shift+Tab). */
  activatePreviousTab(): boolean;
  /**
   * Runs a page command on the active tab (spec `page-commands.feature.md`): reload, hard reload,
   * stop (only while loading and not fullscreen), back / forward, zoom in / out / reset. No-ops
   * without a page.
   */
  runPageCommand(command: PageCommand): void;
  /** Focuses the chrome and asks it to focus the address bar (Cmd/Ctrl+L): bumps `focusAddressBarSeq`. */
  focusAddressBar(): void;
  /**
   * A gesture-backed popup from the page in `opener` (spec `browse-guard.feature.md`): opens `url`
   * (`http(s)` only) in a new background tab right of the opener's tab, after the tabs it already
   * opened. Answers the new tab's id, or `null` (opener is no tab's WebContents, not a web URL, no
   * window, or `MAX_TABS`, which raises the `tab-limit` notice).
   */
  openTabFromPage(opener: unknown, url: string): number | null;
  /** Raises a status-bar notice (a new `seq`). */
  notify(kind: NoticeKind): void;
  /**
   * Forgets every render-profile pin in memory (Clear Browsing Data; `render-profile.feature.md`), and
   * publishes a state change, so `pinned` (and the Browser menu's Pin) follow at once; a tab's profile
   * in effect stays until it navigates.
   */
  forgetRenderProfilePins(): void;
  /** The Browser menu's input (`browser-menu.spec.ts`, `browserMenuModel`): the window and the active tab. */
  browserMenuState(): BrowserMenuState;
  /**
   * A Browser menu item was chosen in a menu built for tab `tabId` (`browser-menu.feature.md`): acts
   * only while that tab is the active one and the item is enabled in a model built now (a native click
   * reaches a disabled item only from code). Answers whether it acted.
   */
  runBrowserMenuItem(tabId: number | null, id: BrowserMenuItemId): boolean;
  /** Tab overrides (Phase 11 Task 6, `render-profile.feature.md`): any open tab, from the chrome only. */
  readonly tabOverrides: TabOverridesService;
  /**
   * The id of the open tab whose (live) page view's WebContents is `contents`, else `null`: the
   * permission handlers attribute a request to its tab with it (`permissions.feature.md`).
   */
  tabIdOf(contents: unknown): number | null;
  /** The active tab's id, or `null` (what `getState().activeTabId` holds, without building the state). */
  activeTabId(): number | null;
  /** Whether a tab with this id is open (what `getState().tabs` holds, without building the state). */
  hasTab(tabId: number): boolean;
  /** The tab's render profile, or `null` (none in effect, or no such tab): `getState().tabs[..].renderProfile`, without building the state. */
  renderProfileOf(tabId: number): TabRenderProfile | null;
  /** Whether the tab is in HTML fullscreen (its new permission requests are denied). */
  isFullscreen(tabId: number): boolean;
  /**
   * A download from `contents` was cancelled (spec `browse-guard.feature.md`): raises the
   * `download-blocked` notice, and closes the tab of `contents` if it is a popup tab that has
   * committed nothing (a `target=_blank` link to a file would otherwise leave an empty tab).
   */
  downloadBlocked(contents: unknown): void;
  /**
   * Replaces the initial empty tab with the saved strip (`browser-session-db.feature.md`,
   * Restore): non-`http(s)` URLs are skipped, at most `MAX_TABS` tabs, none left → one empty tab.
   * Only before the first window is attached; a no-op afterwards.
   */
  restoreSession(saved: SavedSession): void;
  /**
   * Asks the chrome to toggle the SEO sidebar (its menu item and reserved shortcut,
   * `seo-sidebar.feature.md`): bumps `toggleSidebarSeq`. A no-op without a window.
   */
  toggleSidebar(): void;
  /**
   * Asks the chrome to toggle the SEO devtools drawer (its menu item and reserved shortcut,
   * `devtools.feature.md`): bumps `devtoolsToggleSeq`. A no-op without a window.
   */
  toggleDevtools(): void;
  /**
   * Asks the chrome to open (or close) the command palette (its menu item and reserved shortcut,
   * `command-palette.feature.md`): records where focus was (`page` when the active tab's shown page
   * has it, else `chrome`), focuses the chrome and bumps `commandPalette.seq`. A no-op without a
   * window or while the active tab is in HTML fullscreen.
   */
  openCommandPalette(): void;
  /** "Open in" a tool for the active tab (`BrowserService.openTool`; always present in main). */
  openTool(tool: OpenInTemplateId, page: PageRef, agreed: OpenInAgreement): OpenToolResult;
  // Browser polish (Phase 2.5 Task 6, `browser-polish.feature.md`).
  /** Find in page as the palette's action opens it (`find.open`): closing it goes back to where the palette was opened from. */
  readonly find: FindService;
  /** Find in page on the active tab (Mod+F, Edit › Find): closing it goes back to where the focus is now. Never under something. */
  openFind(): void;
  /** The floating view's own procedures (`floating.*`, `floating-view.feature.md`). */
  readonly floating: FloatingService;
  /** The active tab's next / previous match (Mod+G, Edit › Find Next / Previous); `false` without an open bar. */
  stepFind(forward: boolean): boolean;
  /** Reopens the most recently closed tab (Mod+Shift+T); its id, or `null`. */
  reopenClosedTab(): number | null;
  /**
   * A new, active, empty tab on a location profile's partition (Phase 12 Task 10b,
   * `location-profiles.feature.md`); main prepares the partition (proxy, browse-class) first. Its id,
   * or `null` (no window: never opens one; `MAX_TABS`, which raises the `tab-limit` notice).
   */
  openLocationTab(location: TabLocation): number | null;
  /** The profile was edited or removed: its tabs close and Reopen Closed Tab forgets them. */
  forgetLocation(profileId: string): void;
  /** Asks the chrome to open the History view: bumps `historyViewSeq`. A no-op without a window. */
  showHistory(): void;
  /** Empties the closed-tab stack (Clear Browsing Data, "Clear all history"). */
  forgetClosedTabs(): void;
  /** The search engine changed (`BrowserControllerOptions.searchEngine`): the state reports it. */
  searchEngineChanged(): void;
  /** The content notes' generation went up (`BrowserControllerOptions.contentNotesGeneration`): the state reports it. */
  contentNotesChanged(): void;
  /**
   * The tabs' SEO audits, highlight overlays and copy commands, as the `seo.*` procedures see them
   * (`seo-sidebar.feature.md`, Auditor; `seo-panels.feature.md`).
   */
  readonly seo: SeoService;
  /**
   * Re-scores the tab's audit (Phase 2.5 Task 7, `seo-checks.feature.md`: a link, sitemap or hreflang
   * check finished): the active tab at once, keeping its ready audit on screen until the new one; any
   * other tab when it is next shown. `false` for an id that names no open tab.
   */
  rescoreAudit(tabId: number): boolean;
}

export interface BrowserControllerOptions {
  /**
   * The allowlisted tab-view factory (`createTabView` in `window.ts`). A location tab's view is asked
   * for with its profile's partition (`locationPartition`; the factory sets the WebRTC policy there);
   * every other tab's with none (the browse partition).
   */
  readonly createView: (partition?: string) => TabView;
  /** Whose shortcut modifier applies (Cmd on macOS, Ctrl elsewhere); defaults to `process.platform`. */
  readonly platform?: NodeJS.Platform;
  /**
   * Opens (and attaches) the app window: New Tab with no window open calls it instead of adding a
   * tab nobody can see. Without it, New Tab with no window is a no-op.
   */
  readonly openWindow?: () => void;
  /**
   * Makes the floating view (`createFloatingView`, `floating-view.feature.md`). Without it there is none: find
   * in page and permission requests keep their state, and nothing shows them.
   */
  readonly floatingView?: FloatingViewFactory;
  /** Milliseconds, monotonic (`performance.now`), for how long a permission card has stood still. */
  readonly now?: () => number;
  /**
   * The permission broker whose prompts the tabs show (`permissions.feature.md`). The controller
   * reports each tab's head prompt in its state, answers only the active tab's, and denies a tab's
   * pending prompts when its document goes (close, destroyed, cross-document commit, failed load,
   * crash). Without it no tab ever has a prompt.
   */
  readonly permissions?: TabPermissions;
  /** Receives the tab strip and visits to persist; without it nothing is saved. */
  readonly session?: SessionSink;
  /**
   * Shows the page context menu for a tab's `context-menu` event (`page-commands.feature.md`):
   * main builds it from the params and pops it up on `window`. Without it there is none.
   */
  readonly contextMenu?: (request: TabContextMenuRequest) => void;
  /**
   * The SEO auditor's extractor (`runExtractor` in `../seo/extract.ts`) and timings: the active
   * tab is audited after each load and SPA route change. Without it no tab is ever audited (every
   * page's audit stays `pending`).
   */
  readonly seo?: TabAuditsOptions;
  readonly preview?: ReturnType<typeof createImagePreview>;
  /**
   * Draws or removes the SEO highlight overlay in a tab's page and waits for it to end
   * (`runHighlight` / `watchHighlight` in `../seo/highlight.ts`). Without it `seo.setHighlight` is a
   * no-op answering `false`.
   */
  readonly highlight?: HighlightPainter;
  /**
   * The page's stored target query (the Content panel's notes, as main last read or wrote them for
   * that URL), or `null`: the `keyphrase` highlight accepts it as a phrase (Phase 11 Task 2).
   */
  readonly targetQuery?: (url: string) => string | null;
  /**
   * The page-speed collector and its analysis (`runVitals` in `../seo/vitals.ts`, the worker's
   * `analyseSpeed`): `seo.measureSpeed` measures the active tab (`seo-speed.feature.md`). Without it
   * every measurement stays `pending`.
   */
  readonly speed?: TabSpeedOptions;
  /**
   * Runs the accessibility check in a tab's page (`runAccessibilityCheck` in `../seo/a11y.ts`,
   * Task 6). Without it `seo.runAccessibility` is a no-op answering `false`.
   */
  readonly accessibility?: A11yRunner;
  /**
   * The system clipboard (Electron's `clipboard`, in main): "Copy as CSV" and "Copy URL" write
   * through it, so the chrome never needs clipboard access. Without it they copy nothing.
   */
  readonly clipboard?: { writeText(text: string): void };
  /**
   * The targets the tab's link check found `broken` (main's checks: `seo-checks.feature.md`), as the
   * Links panel's "Broken only" reads them: Copy as CSV with `brokenOnly` keeps only those rows.
   * Without it no link is broken.
   */
  readonly brokenLinks?: (tabId: number) => readonly string[];
  /**
   * The menu's Clear Browsing Data… (`createClearBrowsingData` in `../clear-browsing-data.ts`: it
   * asks first): `browser.clearBrowsingData` from the command palette runs it. Without it, a no-op.
   */
  readonly clearBrowsingData?: () => void;
  /**
   * The IP address a tab's current document came from (the response recorder's `addressFor`), or
   * `null` when unknown: `browser.openTool` refuses a page from a non-public address. Without it,
   * every address is unknown (the name check alone decides).
   */
  readonly pageAddress?: (contents: TabView['webContents']) => string | null;
  /**
   * Per-tab render profiles (`render-profile.feature.md`): the tab debugger factory, the site pins and
   * the app's Chromium version. Without it `browser.setRenderProfile` is a no-op answering `false`.
   */
  readonly renderProfiles?: RenderProfileOptions;
  /**
   * Tab overrides (Phase 11 Task 6): the HTTP cookie block (default: one of its own, logging to the
   * console) and CSS off's runner (default `runCssOff`). Tests replace them.
   */
  readonly tabOverrides?: { readonly cookieBlock?: CookieBlock; readonly cssOff?: (target: CssOffTarget, off: boolean) => Promise<boolean> };
  /** The engine address-bar searches use (`browser-polish.spec.ts`); without it, `DEFAULT_SEARCH_ENGINE`. */
  readonly searchEngine?: () => SearchEngineId;
  /** The content notes' generation (`seo-content.feature.md`; main's content service); without it, `0`. */
  readonly contentNotesGeneration?: () => number;
  /**
   * Builds the Browser menu's popup (`browser.popupRenderMenu`, `browser-menu.feature.md`): main's
   * `Menu.buildFromTemplate`. Without it the popup opens nothing and resolves `{ custom: false }`.
   */
  readonly renderMenu?: RenderMenuOptions;
}

export function createBrowserController(options: BrowserControllerOptions): BrowserController {
  let nextTabId = 1;
  const strip: StripState = { tabs: [], activeTabId: null, win: null, attached: null, pageBounds: null };
  let focusAddressBarSeq = 0;
  let toggleSidebarSeq = 0;
  // The SEO devtools drawer (`devtools.spec.ts`): main asks the chrome to toggle it, like the sidebar.
  let devtoolsToggleSeq = 0;
  // The command palette (`command-palette.spec.ts`): main asks the chrome to open it, like the sidebar.
  let paletteSeq = 0;
  let paletteReturnFocus: PaletteReturnFocus = 'chrome';
  // Browser polish (`browser-polish.spec.ts`): History view requests and the closed-tab stack.
  let historyViewSeq = 0;
  // The Browser menu's Custom… items (`browser-menu.spec.ts`): main asks the chrome for a field.
  let renderCustomSeq = 0;
  let renderCustomRequest: { kind: RenderCustomKind; tabId: number; seq: number } | null = null;
  const closedTabs = createClosedTabStack();
  const searchEngine = (): SearchEngineId => options.searchEngine?.() ?? DEFAULT_SEARCH_ENGINE;
  let notice: Notice | null = null;
  /** A window was attached once: the restore point has passed. */
  let everAttached = false;
  const platform = options.platform ?? process.platform;

  const summaryOf = (tab: Tab): Pick<BrowserState['tabs'][number], 'auditSummary'> => {
    const auditSummary = audits.summary(tab);
    return auditSummary ? { auditSummary } : {};
  };
  const snapshot = (): BrowserState => ({
    version: stateWatch.version(),
    tabs: strip.tabs.map((tab) => ({ ...tab.state, ...(tab.favicon ? { faviconRevision: tab.favicon.revision } : {}), error: tab.state.error && { ...tab.state.error }, permissionPrompt: prompts.promptFor(tab.id), auditVersion: audits.version(tab.id) + a11y.version(tab.id), ...summaryOf(tab), highlight: tab.highlight, highlightPhrase: tab.highlightPhrase, renderProfile: renderProfiles.state(tab), ...tabOverrides.state(tab), overridesStatus: tabOverrides.cookiesFailed(tab) ? 'failed' : renderProfiles.overridesStatus(tab), ...(tab.location ? { location: { ...tab.location } } : {}) })),
    activeTabId: strip.activeTabId,
    focusAddressBarSeq,
    toggleSidebarSeq,
    devtoolsToggleSeq,
    ...(renderCustomRequest ? { renderCustomRequest: { ...renderCustomRequest } } : {}),
    commandPalette: { seq: paletteSeq, returnFocus: paletteReturnFocus },
    notice: notice && { ...notice },
    contentNotesGeneration: options.contentNotesGeneration?.() ?? 0,
    floating: floating.onScreen(),
    floatingAt: floating.at(),
    findAskedSeq,
    historyViewSeq,
    closedTabCount: closedTabs.size(),
    searchEngine: searchEngine(),
  });
  const stateWatch = createStateWatch(snapshot);

  const activeTab = (): Tab | undefined => strip.tabs.find((tab) => tab.id === strip.activeTabId);
  const hasWindow = (): boolean => strip.win !== null && !strip.win.isDestroyed();
  const sessionSync = createSessionSync(options.session, strip, hasWindow);

  const updateWindowTitle = (): void => {
    const win = strip.win;
    if (!win || win.isDestroyed()) return;
    const tab = activeTab();
    const title = tab && tab.state.url !== '' ? tab.state.title || tab.state.url : '';
    win.setTitle(title === '' ? APP_WINDOW_TITLE : `${capTitle(title)}${WINDOW_TITLE_SEPARATOR}${APP_WINDOW_TITLE}`);
  };

  // The Browser menu's popup, made before `changed`, which closes it; its context is only read on open.
  const renderPopup = createRenderMenuPopup(options.renderMenu, {
    window: () => (hasWindow() ? strip.win : null),
    model: () => {
      const state = browserMenuState();
      return state.windowPresent && state.tab !== null && state.tab.fullscreen === null ? browserMenuModel(state) : null;
    },
    run: (tabId, item) => runBrowserMenuItem(tabId, item.id),
  });

  function closeStalePopup(): void {
    const openFor = renderPopup.openFor();
    if (openFor === undefined) return;
    if (!hasWindow() || openFor !== strip.activeTabId || activeTab()?.fullscreen) renderPopup.close();
  }

  const stateListeners = new Set<() => void>();
  const changed = (): void => {
    // The Browser menu's popup closes when its tab is no longer active, enters HTML fullscreen or the window goes.
    closeStalePopup();
    // The floating view follows first, so this state says what is on screen.
    floating.sync();
    stateWatch.bump();
    updateWindowTitle();
    sessionSync.save();
    stateWatch.wake();
    for (const listener of [...stateListeners]) {
      try {
        listener();
      } catch {
        // A listener's failure never stops the browser's own work.
      }
    }
  };

  // A prompt appeared, was answered or timed out (denials the controller causes are reported by
  // the operation that caused them).
  const prompts = createTabPrompts(options.permissions, changed);

  // The SEO auditor audits only the active tab of an attached window. The accessibility check's
  // answer for the tab's document (Task 6) travels in the page's context, beside what main collects:
  // an input known at once, in the first analysis and the final one alike (`withKnown`).
  // Every audit records the render profile its run's extraction started under, kept with that run
  // (`render-profile.feature.md`, Recorded with audits).
  const auditProfiles =
    options.seo &&
    withAuditProfiles(
      options.seo,
      (contents) => {
        const tab = strip.tabs.find((t) => t.view !== null && aliveContents(t.view) === contents);
        return tab ? renderProfiles.auditProfile(tab) : null;
      },
      // The tab overrides each audit ran under (the stamp, Phase 11 Task 6), with or without a profile.
      (contents) => {
        const tab = strip.tabs.find((t) => t.view !== null && aliveContents(t.view) === contents);
        return tab ? tabOverrides.get(tab) : DEFAULT_TAB_OVERRIDES;
      },
    );
  const seoOptions: TabAuditsOptions | undefined = auditProfiles && {
    ...auditProfiles.options,
    context: (contents) => {
      const base = options.seo!.context?.(contents);
      const tab = strip.tabs.find((t) => t.view !== null && aliveContents(t.view) === contents);
      const answer = tab ? a11y.resultFor(tab, contents.getURL()) : null;
      if (answer === null) return base ?? { now: () => ({ context: undefined, final: true }), later: null };
      return withKnown(base, { accessibility: answer });
    },
  };
  const audits = createTabAudits(seoOptions, {
    isActive: (tab) => hasWindow() && tab.id === strip.activeTabId,
    isOpen: (tab) => strip.tabs.includes(tab),
    changed,
    // Stored beside the page's visit; a location tab has none (Phase 12 Task 10b).
    summarised: (tab, url, summary) => {
      if (!tab.location) options.session?.updateVisitAudit(url, summary);
    },
  });

  // Live page-speed measurements, of the active tab only (dropped with each new document).
  const speeds = createTabSpeed(options.speed, {
    isActive: (tab) => hasWindow() && tab.id === strip.activeTabId,
    isOpen: (tab) => strip.tabs.includes(tab),
  });

  // The accessibility check (Task 6), on request for the active tab; an answer re-scores the audit
  // (at once, keeping the audit on screen, or when the tab is next shown).
  const a11y = createTabA11y({
    runner: options.accessibility,
    isActive: (tab) => hasWindow() && tab.id === strip.activeTabId,
    isOpen: (tab) => strip.tabs.includes(tab),
    changed,
    answered: (tab) => {
      if (hasWindow() && tab.id === strip.activeTabId) audits.rerun(tab, true);
      else audits.schedule(tab, 'load');
    },
  });

  // The SEO highlight overlay, on the active tab only (it goes when the page changes or the tab is left).
  // `sentences` boxes the difficult sentences of the tab's own ready audit (never text from the chrome);
  // `keyphrase` the phrase the chrome names, only if it is one of that audit's n-grams or the page's
  // stored target query (`targetQuery`), as main's own copy.
  const highlights = createTabHighlights({
    painter: options.highlight,
    isActive: (tab) => hasWindow() && tab.id === strip.activeTabId,
    missingAltSource: (tab) => {
      const response = audits.response(tab);
      return response.status === 'ready' ? missingAltSource(response.audit.page) : null;
    },
    textTargets: (tab, mode, phrase) => {
      if (mode !== 'sentences' && mode !== 'keyphrase') return [];
      const response = audits.response(tab);
      if (response.status !== 'ready') return [];
      if (mode === 'sentences') return sentenceHighlightTargets(response.audit);
      const target = phrase === undefined ? null : keyphraseHighlightTarget(response.audit, phrase, options.targetQuery?.(response.audit.url) ?? null);
      return target ? [target] : [];
    },
    changed,
  });

  // Find in page (`browser-polish.feature.md`): each tab's own bar, run in its shown page.
  const finds = createTabFinds({
    changed,
    pageContents: (tab) => {
      const view = tab.view && showsPage(tab) && tab.state.url !== '' ? tab.view : null;
      return view ? (aliveContents(view) ?? null) : null;
    },
  });

  // Render profiles (`render-profile.feature.md`): each tab's own, applied through its own debugger; a
  // change of the frame or the device fit lays the active tab's view out again.
  const renderProfiles = createTabRenderProfiles(options.renderProfiles, {
    changed: () => {
      const tab = activeTab();
      if (tab) applyBounds(tab);
      changed();
    },
    pageArea: () => (strip.pageBounds !== null && hasWindow() ? clampPageBounds(strip.pageBounds, strip.win!.getContentSize() as [number, number]) : null),
  });

  // Tab overrides (Phase 11 Task 6, `render-profile.feature.md`, Tab overrides): each tab's own; the
  // CDP part goes into the tab's merged render-profile list.
  const tabOverrides = createTabOverrides({
    applyCdp: (tab, overrides) => renderProfiles.setTabOverrides(tab, overrides),
    cookieBlock: options.tabOverrides?.cookieBlock ?? createCookieBlock(),
    ...(options.tabOverrides?.cssOff ? { cssOff: options.tabOverrides.cssOff } : {}),
    changed,
  });

  /**
   * Loads `url` in `tab`'s `view`, the tab's render profile for it put into effect first, so the
   * first request already carries it.
   */
  const loadInTab = (tab: Tab, view: TabView, url: string): void => {
    renderProfiles.beforeLoad(tab, url);
    view.webContents.loadURL(url).catch(() => {
      // Failures surface through `did-fail-load` / the tab state.
    });
  };

  /** Appends an empty tab and makes it active (the caller syncs the window and bumps the version). */
  const openEmptyTab = (): number => {
    const tab = createTab(nextTabId++);
    const left = activeTab();
    if (left) highlights.deactivated(left);
    strip.tabs.push(tab);
    strip.activeTabId = tab.id;
    return tab.id;
  };

  const raiseNotice = (kind: NoticeKind): void => {
    notice = { seq: (notice?.seq ?? 0) + 1, kind };
    changed();
  };

  /**
   * Lays `tab`'s view over the page area; in HTML fullscreen over the whole content area, below
   * the chrome's notice banner while it shows (`FULLSCREEN_BANNER_HEIGHT`). With its bounds, its
   * corners: the page card's (`pageViewRadius`, workspace-layout.spec.ts), with or without a render
   * profile, and none in fullscreen.
   */
  const applyBounds = (tab: Tab): void => {
    const win = strip.win;
    if (!tab.view || !win) return;
    const [width = 0, height = 0] = win.getContentSize();
    if (tab.fullscreen) {
      const top = tab.fullscreen === 'notice' ? Math.min(FULLSCREEN_BANNER_HEIGHT, height) : 0;
      tab.view.setBounds({ x: 0, y: top, width, height: height - top });
      tab.view.setBorderRadius(pageViewRadius({ fullscreen: true }));
    } else if (strip.pageBounds !== null) {
      tab.view.setBounds(renderProfiles.viewBounds(tab, clampPageBounds(strip.pageBounds, [width, height])));
      tab.view.setBorderRadius(pageViewRadius({ fullscreen: false }));
    }
  };

  const fullscreen = createFullscreen({ strip, applyBounds, changed });

  // ---- The Browser menu (`browser-menu.feature.md`) ----

  /** The model's input: the window, and the active tab's render state (`webPage`: its committed page is `http(s)`). */
  const browserMenuState = (): BrowserMenuState => {
    const tab = activeTab();
    if (!tab) return { windowPresent: hasWindow(), tab: null };
    const contents = tab.view ? aliveContents(tab.view) : undefined;
    return {
      windowPresent: hasWindow(),
      tab: { id: tab.id, renderProfile: renderProfiles.state(tab), tabOverrides: tabOverrides.get(tab), fullscreen: tab.fullscreen, webPage: contents !== undefined && isWebUrl(contents.getURL()) },
    };
  };

  /** Custom…: the chrome takes focus (typing must not reach the page) and opens the field for `tab`. */
  const requestRenderCustom = (kind: RenderCustomKind, tab: Tab): void => {
    const win = strip.win;
    if (win && !win.isDestroyed()) win.webContents.focus();
    renderCustomSeq += 1;
    renderCustomRequest = { kind, tabId: tab.id, seq: renderCustomSeq };
    changed();
  };

  const runBrowserMenuItem = (tabId: number | null, id: BrowserMenuItemId): boolean => {
    const tab = activeTab();
    if (tabId === null || !tab || tab.id !== tabId) return false;
    const item = browserMenuItems(browserMenuModel(browserMenuState())).find((entry) => entry.id === id);
    if (!item || !item.enabled || item.type === 'heading' || item.type === 'submenu') return false;
    const action = browserMenuAction({ renderProfile: renderProfiles.state(tab), tabOverrides: tabOverrides.get(tab) }, id);
    switch (action.kind) {
      case 'none':
        return false;
      case 'set-profile':
        return renderProfiles.set(tab, action.profile);
      case 'pin':
        return renderProfiles.set(tab, action.profile, action.pin);
      case 'clear-profile':
        return renderProfiles.clear(tab);
      case 'set-overrides':
        tabOverrides.set(tab, action.overrides);
        return true;
      case 'custom':
        requestRenderCustom(action.custom, tab);
        return true;
    }
  };

  const detach = (view: TabView): void => {
    if (strip.attached === view) strip.attached = null;
    const win = strip.win;
    if (!win || win.isDestroyed()) return;
    try {
      win.contentView.removeChildView(view);
    } catch {
      // Already detached by Electron.
    }
  };

  /**
   * Unhooks and forgets `tab`'s view: its listeners are removed (a closed tab's late events can't
   * reach the controller) and it is detached from the window. Answers the view, if there was one.
   */
  const releaseView = (tab: Tab): TabView | null => {
    const view = tab.view;
    tab.unlisten();
    tab.unlisten = noop;
    tab.view = null;
    tab.restored = null;
    tab.crashed = false;
    tab.error = null;
    tab.unresponsive = false;
    tab.exitRequested = false;
    // Its WebContents is going: nothing will leave HTML fullscreen, so the window leaves OS fullscreen.
    if (fullscreen.clear(tab)) fullscreen.leaveWindowFullscreen();
    prompts.deny(tab);
    audits.forget(tab);
    speeds.forget(tab);
    a11y.forget(tab);
    highlights.dropped(tab);
    renderProfiles.released(tab);
    tabOverrides.released(tab);
    finds.released(tab);
    if (view) detach(view);
    return view;
  };

  /** Closes `tab`'s page for good: released, and its WebContents closed (no leak). */
  const closeView = (tab: Tab): void => {
    const view = releaseView(tab);
    if (view) aliveContents(view)?.close();
  };

  /** Forgets `tab`'s view (its WebContents is gone): off the window, and the tab is empty again. */
  const dropView = (tab: Tab): void => {
    if (!releaseView(tab)) return;
    delete tab.favicon;
    tab.state = emptyTabState(tab.id, tab.documentSeq);
    changed();
  };

  /** `tab`'s view if its WebContents is still alive; a destroyed one is dropped, never used. */
  const liveView = (tab: Tab): TabView | null => {
    if (tab.view && !aliveContents(tab.view)) dropView(tab);
    return tab.view;
  };

  /** Loads a restored tab's saved URL the first time it is shown. */
  const loadRestored = (tab: Tab): void => {
    if (!tab.restored || tab.view || !hasWindow()) return;
    const { url } = tab.restored;
    const view = ensureView(tab);
    if (view) loadInTab(tab, view, url);
  };

  /** Makes the window show exactly the active tab's view (none for an empty tab, or behind a panel). */
  const syncAttached = (): void => {
    const tab = activeTab();
    if (tab) loadRestored(tab);
    const live = tab ? liveView(tab) : null;
    const want = tab && showsPage(tab) ? live : null;
    if (strip.attached === want) return;
    const shown = strip.attached;
    const hidden = shown ? strip.tabs.find((t) => t.view === shown) : undefined;
    if (shown) detach(shown);
    // A fullscreen page that is no longer shown leaves fullscreen.
    if (hidden) fullscreen.leave(hidden);
    // Page speed: when a document was first shown and hidden (`seo-speed.feature.md`, Background tabs).
    if (hidden) speeds.hidden(hidden);
    const win = strip.win;
    if (!want || !tab || !win || win.isDestroyed()) return;
    win.contentView.addChildView(want);
    strip.attached = want;
    // Never under a page, not for a frame (`floating-view.feature.md`).
    floating.raise();
    speeds.shown(tab);
    applyBounds(tab);
    want.setVisible(true);
    // Chromium completes a hidden page's exit only once it is shown: ask again (once settled).
    if (tab.exitRequested) fullscreen.schedulePageExits();
  };

  /** Asks the chrome to focus its address bar (it watches `focusAddressBarSeq`). */
  const requestAddressFocus = (): void => {
    focusAddressBarSeq += 1;
    const win = strip.win;
    if (!win || win.isDestroyed()) return;
    // Focus that was on its way into the floating view isn't any more.
    findWanted = null;
    floating.left();
    win.webContents.focus();
  };

  /**
   * After a switch: focus the active tab's page, the chrome for a tab showing a panel (its buttons
   * are there), or the address bar for an empty tab.
   */
  const focusActive = (): void => {
    const tab = activeTab();
    const view = tab ? liveView(tab) : null;
    const win = strip.win;
    if (!view) requestAddressFocus();
    else if (tab && showsPage(tab)) view.webContents.focus();
    else if (win && !win.isDestroyed()) win.webContents.focus();
  };

  /** Re-reads `tab`'s state from its WebContents; bumps the version only on a real change. */
  const refresh = (tab: Tab): void => {
    const contents = tab.view?.webContents;
    if (!contents || contents.isDestroyed()) return;
    // An error or crash panel replaced the page: its overlay went with it.
    if (!showsPage(tab)) {
      highlights.dropped(tab);
      a11y.dropped(tab);
    }
    const url = contents.getURL();
    // A restored tab's first load has no URL until it commits: it keeps showing what was saved.
    const shown = url === '' ? tab.restored : null;
    const next: PageState = {
      id: tab.id,
      url: shown ? shown.url : displayUrl(url),
      title: shown ? shown.title : pageTitle(contents.getTitle(), url),
      loading: !tab.crashed && contents.isLoading(),
      canGoBack: contents.navigationHistory.canGoBack(),
      canGoForward: contents.navigationHistory.canGoForward(),
      error: tab.error && { ...tab.error },
      crashed: tab.crashed,
      unresponsive: tab.unresponsive,
      fullscreen: tab.fullscreen,
      zoom: zoomOf(contents),
      documentSeq: tab.documentSeq,
      loadedAt: tab.loadedAt(),
    };
    if (sameTabState(tab.state, next)) return;
    tab.state = next;
    // A panel appeared or went away: the view is attached only while it shows a page.
    syncAttached();
    changed();
  };

  const ensureView = (tab: Tab): TabView | null => {
    const live = liveView(tab);
    if (live) return live;
    if (!hasWindow()) return null;
    // A location tab's view is made on its profile's partition (in memory, proxied), the others on the browse partition.
    const view = tab.location ? options.createView(locationPartition(tab.location.profileId)) : options.createView();
    tab.view = view;
    tab.unlisten = wireTabView(tab, view, {
      isOpen: (t) => strip.tabs.includes(t),
      window: () => strip.win,
      refresh,
      changed,
      denyPrompts: prompts.deny,
      fullscreen,
      applyBounds,
      // A location tab is never written to history (Phase 12 Task 10b): no visits, no titles.
      session: tab.location ? undefined : options.session,
      stopLoading: (t) => pageCommands.stopLoading(t),
      takeShortcut,
      removeTab,
      contextMenu: options.contextMenu,
      pageSettled: (t, kind) => {
        if (kind === 'in-page') {
          highlights.navigatedInPage(t);
          a11y.navigatedInPage(t);
          finds.navigatedInPage(t);
        }
        audits.schedule(t, kind);
      },
      pageCommitted: (t) => {
        highlights.dropped(t);
        a11y.dropped(t);
        audits.navigated(t);
        speeds.navigated(t);
        finds.navigated(t);
      },
      pageLost: (t) => audits.lost(t),
      loadWasOffline: (t) => renderProfiles.loadWasOffline(t),
    });
    const unlistenEvents = tab.unlisten;
    const unlistenProfile = renderProfiles.wire(tab, view);
    const unlistenFind = finds.wire(tab, view);
    const unlistenOverrides = tabOverrides.wire(tab, view);
    const emitter = view.webContents as unknown as NodeJS.EventEmitter;
    const pageFocused = (): void => floating.focusedOutside('page');
    emitter.on('focus', pageFocused);
    tab.unlisten = () => {
      emitter.off('focus', pageFocused);
      unlistenEvents();
      unlistenProfile();
      unlistenFind();
      unlistenOverrides();
    };
    // Sized now, so a background tab (a popup) lays its page out at the page area's size.
    applyBounds(tab);
    syncAttached();
    return view;
  };

  const pageCommands = createPageCommands({ strip, activeTab, liveView, ensureView, refresh });
  const runPageCommand = pageCommands.run;

  openEmptyTab();

  const closeAll = (): void => {
    // Each view is released before its WebContents closes, so its `destroyed` event finds nothing.
    for (const tab of strip.tabs) closeView(tab);
    strip.tabs = [];
    strip.activeTabId = null;
    strip.attached = null;
  };

  const activateTab = (tabId: number): boolean => {
    const tab = strip.tabs.find((t) => t.id === tabId);
    if (!tab || !hasWindow()) return false;
    if (tab.id === strip.activeTabId) return true;
    // The tab left behind loses its overlay.
    const left = activeTab();
    if (left) highlights.deactivated(left);
    strip.activeTabId = tab.id;
    syncAttached();
    focusActive();
    audits.activated(tab);
    changed();
    return true;
  };

  /**
   * Closes the tab (no window check: also for a page that closed itself). With `keepFocus` (the
   * tablist's Delete, `tabs.feature.md`) a new active tab takes no focus: the chrome keeps it on the
   * neighbour tab. The last tab's fresh empty tab still asks for the address bar.
   */
  function removeTab(tabId: number, keepFocus = false): boolean {
    const index = strip.tabs.findIndex((t) => t.id === tabId);
    const tab = strip.tabs[index];
    if (!tab) return false;
    // Reopen Closed Tab (`browser-polish.feature.md`): what it showed, read before its view goes.
    const closed = captureClosedTab(tab, index);
    if (closed) closedTabs.push(closed);
    closeView(tab);
    strip.tabs.splice(index, 1);
    if (strip.tabs.length === 0) {
      // The window never goes tab-less: a fresh empty tab takes the last one's place.
      openEmptyTab();
      requestAddressFocus();
    } else if (tab.id === strip.activeTabId) {
      // The right neighbour (now at `index`), else the left one.
      const next = strip.tabs[index] ?? strip.tabs[index - 1];
      strip.activeTabId = next ? next.id : null;
      syncAttached();
      if (!keepFocus) focusActive();
      if (next) audits.activated(next);
    }
    changed();
    return true;
  }

  const closeTab = (tabId: number, keepFocus = false): boolean => hasWindow() && removeTab(tabId, keepFocus);

  const newTab = (): number | null => {
    if (!hasWindow()) {
      // Never a hidden tab: open the window (which starts with one empty tab) instead.
      options.openWindow?.();
      return hasWindow() ? strip.activeTabId : null;
    }
    if (strip.tabs.length >= MAX_TABS) {
      raiseNotice('tab-limit');
      return null;
    }
    const id = openEmptyTab();
    syncAttached();
    requestAddressFocus();
    changed();
    return id;
  };

  const activateTabAt = (index: number): boolean => {
    const tab = Number.isInteger(index) ? strip.tabs[index] : undefined;
    return tab ? activateTab(tab.id) : false;
  };

  /** Activates the tab `step` places from the active one, wrapping; a no-op with one tab. */
  const cycle = (step: 1 | -1): boolean => {
    const { tabs } = strip;
    const index = tabs.findIndex((t) => t.id === strip.activeTabId);
    if (index < 0 || tabs.length < 2) return false;
    return activateTabAt((index + step + tabs.length) % tabs.length);
  };

  /** Whether `tab` was opened, directly or through other popups, by the tab `ancestorId`. */
  const descendsFrom = (tab: Tab | undefined, ancestorId: number): boolean => {
    let openerId = tab?.openerId ?? null;
    while (openerId !== null) {
      if (openerId === ancestorId) return true;
      const id: number = openerId;
      openerId = strip.tabs.find((t) => t.id === id)?.openerId ?? null;
    }
    return false;
  };

  /** The open tab whose live view's WebContents is `contents`. */
  const tabOfContents = (contents: unknown): Tab | undefined => strip.tabs.find((tab) => tab.view !== null && aliveContents(tab.view) === contents);

  const downloadBlocked = (contents: unknown): void => {
    const tab = tabOfContents(contents);
    const live = tab?.view ? aliveContents(tab.view) : undefined;
    if (tab && live && tab.openerId !== null && live.getURL() === '') removeTab(tab.id);
    raiseNotice('download-blocked');
  };

  const isFullscreen = (tabId: number): boolean => strip.tabs.some((tab) => tab.id === tabId && tab.fullscreen !== null);

  const tabIdOf = (contents: unknown): number | null => {
    if (contents === null || contents === undefined) return null;
    return tabOfContents(contents)?.id ?? null;
  };

  // ---- The floating view (`floating-view.feature.md`) ----

  /** Find was asked for while something covers the page: the chrome, which knows what, is told (`openFind`). */
  let findAskedSeq = 0;
  /** The palette closed for its Find, and the page is about to be uncovered: it opens then, in this tab, not after `by`. */
  let findWanted: { readonly tabId: number; readonly by: number } | null = null;
  const now = options.now ?? (() => performance.now());

  /** Whether the active tab's page is in the window, and only something of the chrome's lies over its area. */
  const pageCovered = (): boolean => {
    const tab = activeTab();
    return hasWindow() && tab !== undefined && !tab.fullscreen && strip.pageBounds?.covered === true && tab.view !== null && strip.attached === tab.view && showsPage(tab);
  };

  const pageLayout = (): FloatingLayout | null => {
    const win = strip.win;
    const tab = activeTab();
    if (!win || win.isDestroyed() || !tab || tab.fullscreen || !strip.pageBounds || strip.pageBounds.covered === true) return null;
    if (!tab.view || strip.attached !== tab.view || !showsPage(tab)) return null;
    const [width = 0, height = 0] = win.getContentSize();
    const page = clampPageBounds(strip.pageBounds, [width, height]);
    if (page.width === 0 || page.height === 0) return null;
    return { window: [width, height], page, addressX: strip.pageBounds.addressX ?? null };
  };

  /** The part of Find's active match that is in view, in the window. */
  const matchInWindow = (tab: Tab): FloatingRect | null => {
    const at = finds.matchAt(tab);
    const layout = at && pageLayout();
    if (!at || !layout) return null;
    const area = renderProfiles.viewBounds(tab, layout.page);
    const [x, y] = [Math.max(area.x, area.x + at.x), Math.max(area.y, area.y + at.y)];
    const width = Math.min(area.x + area.width, area.x + at.x + at.width) - x;
    const height = Math.min(area.y + area.height, area.y + at.y + at.height) - y;
    return width > 0 && height > 0 ? { x, y, width, height } : null;
  };

  const floating = createFloatingViewHost({
    factory: options.floatingView,
    window: () => (hasWindow() ? strip.win : null),
    content: () => {
      const tab = activeTab();
      if (!tab || !hasWindow()) return null;
      const find = finds.state(tab);
      const prompt = prompts.cardFor(tab.id);
      return find || prompt ? { tabId: tab.id, find, prompt, match: find && matchInWindow(tab) } : null;
    },
    layout: pageLayout,
    covered: pageCovered,
    takeShortcut,
    shownChanged: changed,
    focusPage: () => focusPage(),
    restoreFocus: (outside) => {
      const win = strip.win;
      // A sheet of the chrome's took the view's place: focus is its. A fullscreen page's Esc must reach main.
      if ((outside === 'page' && pageLayout() !== null) || activeTab()?.fullscreen) if (focusPage()) return;
      if (outside === 'address' && pageLayout() !== null) return focusAddressBar();
      if (win && !win.isDestroyed()) win.webContents.focus();
    },
    focusAddressBar: () => focusAddressBar(),
    now,
  });

  /** After a change of the layout alone: the state is new only if the view came, went or moved. */
  const syncFloating = (): void => {
    const [before, at] = [floating.onScreen(), floating.at()];
    floating.sync();
    if (floating.onScreen() !== before || floating.at() !== at) changed();
  };

  const floatingService: FloatingService = {
    getState: () => floating.getState(),
    watch: (sinceVersion, signal) => floating.watch(sinceVersion, signal),
    measured: (key, height) => floating.measured(key, height),
    leave: (to) => floating.leave(to),
    search: (tabId, text, matchCase) => {
      const tab = activeTab();
      return tab !== undefined && tab.id === tabId && hasWindow() && finds.query(tab, text, matchCase);
    },
    step: (tabId, forward) => tabId === strip.activeTabId && stepFind(forward),
    goTo: (tabId, reading, ordinal) => {
      const tab = activeTab();
      return tab !== undefined && tab.id === tabId && hasWindow() && finds.goTo(tab, reading, ordinal);
    },
    // The view gives focus back as it goes, or keeps it for a request that is still there.
    closeFind: (tabId) => {
      const tab = activeTab();
      return tab !== undefined && tab.id === tabId && finds.close(tab);
    },
    // Only the active tab's shown request; an Allow must also have been where it was, for long enough.
    answerPermission: (input) => {
      const tab = activeTab();
      if (!tab || !hasWindow() || !floating.isShownPrompt(input.promptId)) return false;
      if (input.decision === 'allow' && !floating.allowCounts(input)) return false;
      return prompts.answer(tab.id, input.promptId, input.decision);
    },
  };

  const openTabFromPage = (opener: unknown, url: string): number | null => {
    if (!hasWindow() || !isWebUrl(url)) return null;
    const openerTab = strip.tabs.find((tab) => tab.view !== null && aliveContents(tab.view) === opener);
    // A tab the page opens renders as its opener does (`render-profile.feature.md`, Popups).
    // A page's popup stays in its opener's location (Phase 12 Task 10b).
    return openerTab ? openTabRightOf(openerTab, url, true, openerTab.location) : null;
  };

  /**
   * A link from the SEO sidebar or the palette: opened in a background tab right of the active tab (as
   * its popup would be). It starts with the active tab's own render profile only with `inherit` (a
   * page of the audited site); a tool, help page, robots.txt or sitemap does not.
   */
  const openBackgroundTab = (url: string, inherit = false): number | null => {
    const parsed = parseWebUrl(url);
    const opener = activeTab();
    if (!hasWindow() || !parsed || !opener) return null;
    // A link from a location tab's panels (a SERP result, a sidebar link) opens in the same location (Phase 12 Task 10b).
    return openTabRightOf(opener, parsed.href, inherit, opener.location);
  };

  /**
   * Opens the `http(s)` `url` in a new background tab right of `openerTab`, after the tabs it opened;
   * with `inherit` it starts with the opener's own render profile; on `location`'s partition when
   * given (Phase 12 Task 10b).
   */
  const openTabRightOf = (openerTab: Tab, url: string, inherit: boolean, location: TabLocation | null): number | null => {
    const index = strip.tabs.indexOf(openerTab);
    if (index < 0) return null;
    if (strip.tabs.length >= MAX_TABS) {
      raiseNotice('tab-limit');
      return null;
    }
    // Right of the opener, after the run of tabs it opened and their own popups (its descendants).
    let at = index + 1;
    while (descendsFrom(strip.tabs[at], openerTab.id)) at += 1;
    const tab = createTab(nextTabId++, openerTab.id, location);
    strip.tabs.splice(at, 0, tab);
    // It starts with the opener's own render profile, in effect before its first request.
    if (inherit) renderProfiles.inherit(openerTab, tab);
    const view = ensureView(tab);
    // No opener link, referrer or POST body: the new tab loads the URL on its own.
    if (view) loadInTab(tab, view, url);
    changed();
    return tab.id;
  };

  const focusAddressBar = (): void => {
    if (!hasWindow()) return;
    requestAddressFocus();
    changed();
  };

  const toggleSidebar = (): void => {
    if (!hasWindow()) return;
    toggleSidebarSeq += 1;
    changed();
  };

  const toggleDevtools = (): void => {
    if (!hasWindow()) return;
    devtoolsToggleSeq += 1;
    changed();
  };

  /** The active tab's view, if it is attached and shows its page (never a panel or an empty tab). */
  const shownView = (): TabView | null => {
    const tab = activeTab();
    const view = tab ? liveView(tab) : null;
    return tab && view && showsPage(tab) && strip.attached === view ? view : null;
  };

  const openCommandPalette = (): void => {
    const win = strip.win;
    if (!win || win.isDestroyed()) return;
    // A fullscreen page covers the whole window, the palette too: nothing opens.
    if (activeTab()?.fullscreen) return;
    // (The floating view's focus comes back by way of the page's: `browser.focusPage`.)
    paletteReturnFocus = shownView()?.webContents.isFocused() === true || floating.isFocused() ? 'page' : 'chrome';
    findWanted = null;
    paletteSeq += 1;
    win.webContents.focus();
    changed();
  };

  /**
   * "Open in" a tool (`browser.openTool`, `command-palette.spec.ts`): its URL from the table and the
   * active tab's own URL, opened in a background tab right of it; refused for no web page, a
   * non-public name, a page other than `page` (the one the user agreed to send: the tab can have moved
   * on since), a yes for another tool or site, a query string the question did not mention (`agreed`), a document from a non-public
   * address, or no tab opened.
   */
  const openTool = (tool: OpenInTemplateId, page: PageRef, agreed: OpenInAgreement): OpenToolResult => {
    const template = OPEN_IN_TEMPLATES.find((t) => t.id === tool);
    const tab = activeTab();
    const view = tab ? liveView(tab) : null;
    const contents = view ? aliveContents(view) : undefined;
    if (!template || !tab || !contents || !hasWindow() || !showsPage(tab) || !isWebUrl(tab.state.url)) return { status: 'refused', reason: 'no-page' };
    const url = openInUrl(template, tab.state.url);
    if (url === null) return { status: 'refused', reason: 'not-public' };
    if (!samePage(page, pageRefOf(tab.state))) return { status: 'refused', reason: 'page-changed' };
    // One tool, one site: a yes for another never covers this one.
    if (agreed.tool !== tool || agreed.site !== openInSite(tab.state.url)) return { status: 'refused', reason: 'not-agreed' };
    // Read from the tab itself: whatever the chrome thinks it showed, no query goes out that the user was not told about.
    if (!agreed.query && sendsQuery(tab.state.url)) return { status: 'refused', reason: 'query-not-shown' };
    const address = options.pageAddress?.(contents) ?? null;
    if (address !== null && !isPublicAddress(address)) return { status: 'refused', reason: 'private-address' };
    // Tools never inherit the tab's render profile (render-profile.feature.md), nor its location: a third-party tool opens on the user's own connection.
    const id = openTabRightOf(tab, url, false, null);
    return id === null ? { status: 'refused', reason: 'not-opened' } : { status: 'opened', tabId: id };
  };

  /** Keyboard focus to the page on screen. */
  const focusPage = (): boolean => {
    const view = hasWindow() ? shownView() : null;
    if (!view) return false;
    view.webContents.focus();
    return true;
  };

  const runShortcut = (shortcut: TabShortcut): void => {
    switch (shortcut.command) {
      case 'new-tab':
        newTab();
        return;
      case 'close-tab':
        if (strip.activeTabId !== null) closeTab(strip.activeTabId);
        return;
      case 'focus-address-bar':
        focusAddressBar();
        return;
      case 'select-tab':
        activateTabAt(shortcut.index);
        return;
      case 'select-last-tab':
        activateTabAt(strip.tabs.length - 1);
        return;
      case 'next-tab':
        cycle(1);
        return;
      case 'previous-tab':
        cycle(-1);
        return;
      case 'command-palette':
        openCommandPalette();
        return;
      case 'find-in-page':
        openFind();
        return;
      case 'reopen-closed-tab':
        reopenClosedTab();
    }
  };

  /**
   * `before-input-event` of a tab's or the chrome's WebContents: a reserved tab or page shortcut
   * is consumed (`preventDefault` keeps it from the page and from the menu accelerator, so it runs
   * once) and run on key-down; every other key passes through.
   */
  function takeShortcut(event: { preventDefault(): void }, input: KeyInput): void {
    const shortcut = matchTabShortcut(input, platform);
    const page = shortcut ? null : matchPageShortcut(input, platform);
    const sidebar = !shortcut && !page && matchSidebarShortcut(input, platform);
    const devtools = !shortcut && !page && !sidebar && matchDevtoolsShortcut(input, platform);
    // Mod+G / Mod+Shift+G only while the active tab's find bar is open (`browser-polish.spec.ts`).
    const findStep = shortcut || page || sidebar || devtools ? null : matchFindStepShortcut(input, platform, finds.isOpen(activeTab()));
    if (!shortcut && !page && !sidebar && !devtools && findStep === null) return;
    event.preventDefault();
    if (input.type !== 'keyDown') return;
    // A held Mod+K toggles the palette once (`command-palette.spec.ts`), a held Mod+Shift+D the
    // drawer, and a held Mod+Shift+T reopens one tab.
    if ((shortcut?.command === 'command-palette' || shortcut?.command === 'reopen-closed-tab' || devtools) && input.isAutoRepeat === true) return;
    if (shortcut) runShortcut(shortcut);
    else if (page) runPageCommand(page);
    else if (devtools) toggleDevtools();
    else if (findStep !== null) stepFind(findStep === 'next');
    else toggleSidebar();
  }

  // ---- Browser polish (Phase 2.5 Task 6, `browser-polish.feature.md`) ----

  /** The active tab, if Find can be opened in it. */
  const findTab = (): Tab | null => {
    const tab = activeTab();
    return tab && hasWindow() && !tab.fullscreen && finds.canOpen(tab) ? tab : null;
  };

  /**
   * Opens the tab's find bar (or focuses it again) and moves focus to it; closed, it goes back to where it is now. (The
   * palette gives it back before it asks for Find, so that is where this palette was opened from.) From the floating view
   * itself it goes back to where it had come from: asked before Find opens, which can take the view away for a moment.
   */
  const showFind = (tab: Tab): void => {
    const from = floating.cameFrom() ?? (shownView()?.webContents.isFocused() === true ? 'page' : 'chrome');
    if (finds.open(tab)) floating.focusFind(from);
  };

  /**
   * Mod+F and the menu. Find never opens under something: what covers the page is the chrome's to know, so it is told
   * (`findAskedSeq`). It closes the palette and asks for Find (`find.open`), or says what has to be closed first.
   */
  function openFind(): void {
    const tab = findTab();
    if (!tab) return;
    if (!pageCovered()) return showFind(tab);
    findAskedSeq += 1;
    changed();
  }

  /** The page's area was laid out: the palette's Find opens if it waited for the palette to be gone. */
  const openWantedFind = (): void => {
    if (!findWanted || strip.pageBounds?.covered === true) return;
    const { tabId, by } = findWanted;
    findWanted = null;
    const tab = findTab();
    if (tab?.id === tabId && now() <= by) showFind(tab);
  };

  function stepFind(forward: boolean): boolean {
    const tab = activeTab();
    return tab !== undefined && hasWindow() && finds.step(tab, forward);
  }

  // The palette's action. (The palette has closed by now, but its place in the page column may still be to be laid out.)
  const find: FindService = {
    open: () => {
      const tab = findTab();
      if (!tab) return;
      if (pageCovered()) findWanted = { tabId: tab.id, by: now() + FLOATING_UNCOVER_MS };
      else showFind(tab);
    },
  };

  /**
   * Mod+Shift+T: the most recently closed tab comes back at its strip position, active, with its
   * back / forward entries and its own render profile (in effect before its first request).
   */
  function reopenClosedTab(): number | null {
    const closed = closedTabs.peek();
    if (!closed || !hasWindow()) return null;
    if (strip.tabs.length >= MAX_TABS) {
      raiseNotice('tab-limit');
      return null;
    }
    closedTabs.pop();
    // A location tab comes back on its profile (only within the run: the stack is in memory, and a
    // profile edited or removed drops its entries, `forgetLocation`).
    const tab = createTab(nextTabId++, null, closed.profileOf.location);
    const left = activeTab();
    if (left) highlights.deactivated(left);
    strip.tabs.splice(Math.min(closed.index, strip.tabs.length), 0, tab);
    strip.activeTabId = tab.id;
    renderProfiles.inherit(closed.profileOf, tab);
    // Shown (strip label, address bar) as what it was until its page commits.
    tab.restored = { url: closed.url, title: closed.title };
    tab.state = { ...tab.state, url: closed.url, title: closed.title };
    const view = ensureView(tab);
    const contents = view ? aliveContents(view) : undefined;
    if (view && contents) {
      renderProfiles.beforeLoad(tab, closed.url);
      if (!restoreClosedHistory(contents, closed)) loadInTab(tab, view, closed.url);
    }
    focusActive();
    changed();
    return tab.id;
  }

  const openLocationTab = (location: TabLocation): number | null => {
    if (!hasWindow()) return null;
    if (strip.tabs.length >= MAX_TABS) {
      raiseNotice('tab-limit');
      return null;
    }
    const tab = createTab(nextTabId++, null, location);
    const left = activeTab();
    if (left) highlights.deactivated(left);
    strip.tabs.push(tab);
    strip.activeTabId = tab.id;
    syncAttached();
    requestAddressFocus();
    changed();
    return tab.id;
  };

  const forgetLocation = (profileId: string): void => {
    for (const tab of strip.tabs.filter((t) => t.location?.profileId === profileId)) removeTab(tab.id);
    if (closedTabs.drop((closed) => closed.profileOf.location?.profileId === profileId)) changed();
  };

  const showHistory = (): void => {
    const win = strip.win;
    if (!win || win.isDestroyed()) return;
    historyViewSeq += 1;
    win.webContents.focus();
    changed();
  };

  const restoreSession = (saved: SavedSession): void => {
    const [only] = strip.tabs;
    if (everAttached || strip.tabs.length !== 1 || only?.view !== null || only.state.url !== '') return;
    const restored = restoredStrip(saved, () => createTab(nextTabId++));
    if (!restored) return;
    strip.tabs = restored.tabs;
    strip.activeTabId = restored.activeTabId;
    changed();
  };

  return {
    restoreSession,

    attach(target) {
      if (strip.win === target) return;
      if (strip.win !== null) {
        // Another window took over (Phase 1 shows one window): start it on a fresh empty tab.
        floating.close();
        closeAll();
        openEmptyTab();
        changed();
      }
      strip.win = target;
      everAttached = true;
      // What this window starts with is not a change: only later changes are saved.
      sessionSync.resume();
      target.webContents.on('before-input-event', takeShortcut);
      // The chrome page's own <title> must not replace `<page title> — frost`.
      target.on('page-title-updated', (event) => event.preventDefault());
      // The content size changes without the chrome reporting a new page area (a fullscreen view
      // fills the window): lay the shown view out again.
      const relayout = (): void => {
        const tab = activeTab();
        if (strip.win !== target) return;
        if (tab) applyBounds(tab);
        syncFloating();
        floating.disturbed();
      };
      target.on('resize', relayout);
      // Whatever moves or covers the window, or brings it back: an armed Allow is armed no more.
      const disturbed = (): void => {
        if (strip.win === target) floating.disturbed();
      };
      const events = target as unknown as NodeJS.EventEmitter;
      for (const event of ['move', 'focus', 'blur', 'show', 'hide', 'minimize', 'restore', 'maximize', 'unmaximize']) events.on(event, disturbed);
      (target.webContents as unknown as NodeJS.EventEmitter).on('focus', () => {
        if (strip.win === target) floating.focusedOutside('chrome');
      });
      // A press in the chrome beside the floating view leaves it for good; one in what covers it doesn't.
      target.webContents.on('input-event', (_event, { type }) => {
        if ((type === 'mouseDown' || type === 'touchStart') && strip.win === target && !pageCovered()) floating.left();
      });
      // A window fullscreen transition ended: pending page exits wait for the window to settle.
      const transitioned = (): void => {
        relayout();
        if (strip.win === target) fullscreen.schedulePageExits();
      };
      target.on('enter-full-screen', transitioned);
      target.on('leave-full-screen', transitioned);
      // Closing: a last change of the strip is saved; the tear-down and the empty tab left behind
      // are not. A window closed as it started (a macOS window reopened on an empty tab) saves
      // nothing, so the session saved before it is kept.
      target.once('close', () => {
        if (strip.win !== target) return;
        sessionSync.save();
        sessionSync.pause();
      });
      target.once('closed', () => {
        if (strip.win !== target) return;
        fullscreen.cancelPageExits();
        floating.close();
        closeAll();
        strip.win = null;
        strip.pageBounds = null;
        strip.attached = null;
        openEmptyTab();
        changed();
      });
      updateWindowTitle();
      // A restored active tab loads now (the chrome's first state already lists every tab).
      syncAttached();
    },

    navigate(input) {
      const resolved = resolveAddressInput(input, searchEngine());
      const tab = activeTab();
      if (resolved === null || !tab) return false;
      const view = ensureView(tab);
      if (!view) return false;
      // What the user typed replaces a restored tab's saved URL (as shown, and for Reload).
      tab.restored = null;
      loadInTab(tab, view, resolved.url);
      view.webContents.focus();
      return true;
    },

    newTab,

    closeTab,

    activateTab,

    closeActiveTab: () => strip.activeTabId !== null && closeTab(strip.activeTabId),

    activateTabAt,

    activateLastTab: () => activateTabAt(strip.tabs.length - 1),

    activateNextTab: () => cycle(1),

    activatePreviousTab: () => cycle(-1),

    focusAddressBar,

    toggleSidebar,

    toggleDevtools,

    openCommandPalette,

    // What covered the page has closed: focus goes back into the floating view if it was there, else to the page.
    focusPage: () => floating.giveBack() || focusPage(),

    clearBrowsingData: () => options.clearBrowsingData?.(),

    openTool,

    openBackgroundTab,

    // Browser polish (Phase 2.5 Task 6, `browser-polish.feature.md`).
    find,

    openFind,
    floating: floatingService,
    enterFloating: (at) => floating.enter(at),
    stepFind,
    reopenClosedTab,
    openLocationTab,
    forgetLocation,
    showHistory,
    forgetClosedTabs: () => {
      if (closedTabs.clear()) changed();
    },
    searchEngineChanged: changed,
    contentNotesChanged: changed,

    seo: {
      preview: async (input) => {
        const tab = strip.tabs.find((t) => t.id === input.tabId);
        // The preview lane is direct. Never send a proxy location's assets or DNS lookups through it.
        if (!tab || tab.location || !options.preview || !showsPage(tab) || !isWebUrl(tab.state.url)) return null;
        const { documentSeq, favicon } = tab;
        const page = tab.state.url;
        const scope = `${tab.id}:${documentSeq}`;
        const current = () => strip.tabs.includes(tab) && showsPage(tab) && tab.documentSeq === documentSeq;
        if (input.kind === 'favicon') {
          if (input.documentSeq !== documentSeq || input.revision !== (favicon?.revision ?? 0)) return null;
          const candidates = new Set([...(favicon?.urls ?? []), new URL('/favicon.ico', page).href]);
          for (const url of candidates) {
            const result = await options.preview(page, url, true, scope);
            if (!current() || tab.favicon !== favicon) return null;
            if (result) return result;
          }
          return null;
        }
        const shown = () => {
          if (!current() || tab !== activeTab()) return null;
          const response = audits.response(tab);
          return response.status === 'ready' && sameAudit(response.audit, input.audit) ? response.audit : null;
        };
        const audit = shown();
        if (!audit) return null;
        const url = input.kind === 'image' ? audit.page.imageList[input.index]?.src : socialPreview(audit.page)[input.card].image?.resolved;
        if (!url) return null;
        const result = await options.preview(page, url, false, `${scope}:${audit.takenAt}`);
        return shown() ? result : null;
      },
      getAudit: (tabId) => {
        const tab = strip.tabs.find((t) => t.id === tabId);
        const response = audits.response(tab);
        // A ready audit carries the tab's accessibility run (Task 6) and the render profile it ran under.
        return tab && response.status === 'ready'
          ? { ...response, accessibilityRun: a11y.state(tab), renderProfile: auditProfiles?.profileOf(response.audit) ?? null, ...(auditProfiles ? { tabOverrides: auditProfiles.overridesOf(response.audit) } : {}) }
          : response;
      },
      measureSpeed: (tabId) => speeds.measure(strip.tabs.find((tab) => tab.id === tabId)),
      setHighlight: (tabId, mode, phrase) => {
        const tab = strip.tabs.find((t) => t.id === tabId);
        return tab !== undefined && highlights.set(tab, mode, phrase);
      },
      // Main owns the clipboard and verifies the audit shown in the SEO Sheet for every copy.
      copyLinksCsv: (tabId, shown, filter, brokenOnly) => {
        const response = audits.response(strip.tabs.find((tab) => tab.id === tabId));
        if (!options.clipboard || response.status !== 'ready' || !sameAudit(response.audit, shown)) return null;
        const filtered = filterLinks(response.audit.page.linkList, filter);
        // "Broken only": a row's result is looked up by its target as the panel does (`linkResultIndex`).
        const broken = brokenOnly ? new Set(options.brokenLinks?.(tabId) ?? []) : null;
        const rows = broken ? filtered.filter((link) => link.href !== '' && broken.has(linkTargetKey(link.href) ?? link.href)) : filtered;
        options.clipboard.writeText(linksCsv(rows));
        return rows.length;
      },
      copyUrl: (tabId, shown, url) => {
        const response = audits.response(strip.tabs.find((tab) => tab.id === tabId));
        if (!options.clipboard || response.status !== 'ready' || !sameAudit(response.audit, shown)) return false;
        if (typeof url === 'string' && !pageUrls(response.audit.page).has(url)) return false;
        // The displayed address is credential-free and includes the current fragment even when the snapshot is older.
        options.clipboard.writeText(typeof url === 'string' ? url : response.url);
        return true;
      },
      copySchemaJson: (tabId, shown, index) => {
        const response = audits.response(strip.tabs.find((tab) => tab.id === tabId));
        if (!options.clipboard || response.status !== 'ready' || !sameAudit(response.audit, shown)) return false;
        const block = response.audit.schema.blocks.find((b) => b.index === index);
        if (!block || block.text === '') return false;
        options.clipboard.writeText(block.status === 'valid' ? formatJson(block.text).text : block.text);
        return true;
      },
      // The command palette's copies (`command-palette.feature.md`): one allowlisted value, same checks.
      copyValue: (tabId, shown, key) => {
        const response = audits.response(strip.tabs.find((tab) => tab.id === tabId));
        if (!options.clipboard || response.status !== 'ready' || !sameAudit(response.audit, shown)) return false;
        const value = copyValueOf(response.audit, key);
        if (value === null) return false;
        options.clipboard.writeText(value);
        return true;
      },
      // The accessibility check runs on request, for the active tab only (Task 6).
      runAccessibility: (tabId) => {
        const tab = activeTab();
        return tab !== undefined && tab.id === tabId && hasWindow() && a11y.start(tab);
      },
      // Only the active tab is ever audited (`RERUN_ACTIVE_TAB_ONLY`).
      rerun: (tabId) => {
        const tab = activeTab();
        return tab !== undefined && tab.id === tabId && hasWindow() && audits.rerun(tab);
      },
    },

    openTabFromPage,

    rescoreAudit: (tabId) => {
      const tab = strip.tabs.find((t) => t.id === tabId);
      if (!tab) return false;
      if (hasWindow() && tab.id === strip.activeTabId) return audits.rerun(tab, true);
      audits.schedule(tab, 'load');
      return true;
    },

    // Render profiles (`render-profile.feature.md`): any open tab, from the chrome only.
    setRenderProfile: (tabId: number, profile: RenderProfile, pin?: boolean) => {
      const tab = strip.tabs.find((t) => t.id === tabId);
      return tab !== undefined && hasWindow() && renderProfiles.set(tab, profile, pin);
    },
    clearRenderProfile: (tabId: number) => {
      const tab = strip.tabs.find((t) => t.id === tabId);
      return tab !== undefined && hasWindow() && renderProfiles.clear(tab);
    },
    forgetRenderProfilePins: () => renderProfiles.forgetPins(),
    // The Browser menu (`browser-menu.feature.md`): its model's input, its items, and its popup.
    browserMenuState,
    runBrowserMenuItem,
    popupRenderMenu: (at) => renderPopup.open(at),

    // Tab overrides (Phase 11 Task 6): any open tab, from the chrome only.
    tabOverrides: {
      set: (tabId: number, overrides: TabOverrides) => {
        const tab = strip.tabs.find((t) => t.id === tabId);
        if (tab === undefined || !hasWindow()) return false;
        tabOverrides.set(tab, overrides);
        return true;
      },
    },

    notify: raiseNotice,

    tabIdOf,

    activeTabId: () => strip.activeTabId,

    hasTab: (tabId) => strip.tabs.some((tab) => tab.id === tabId),

    renderProfileOf(tabId) {
      const tab = strip.tabs.find((t) => t.id === tabId);
      return tab ? renderProfiles.state(tab) : null;
    },

    isFullscreen,


    downloadBlocked,

    back: pageCommands.back,

    forward: pageCommands.forward,

    reload: () => pageCommands.reload(),

    runPageCommand,

    stop() {
      const tab = activeTab();
      const view = tab ? liveView(tab) : null;
      view?.webContents.stop();
    },

    setPageBounds(bounds) {
      strip.pageBounds = { ...bounds };
      const tab = activeTab();
      if (tab) applyBounds(tab);
      syncFloating();
      openWantedFind();
    },

    getState: snapshot,

    watch: (sinceVersion, signal) => stateWatch.watch(sinceVersion, signal),

    pendingWatches: () => stateWatch.pending(),

    onStateChange(listener) {
      stateListeners.add(listener);
      return () => void stateListeners.delete(listener);
    },
  };
}
