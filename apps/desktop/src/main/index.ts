// Export Diagnostics (specs/diagnostics.feature.md): main's own warnings and errors, scrubbed into a bounded ring, from the first import on.
import './diagnostics/install';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { app, autoUpdater, BrowserWindow, clipboard, ipcMain, Menu, net, safeStorage, session, shell, webContents, type WebContents } from 'electron';
import { appRouter, createSenderPolicy } from '@app/ipc-contract';
import { attachIpcHandler } from '@app/ipc-contract/main';
import { BROWSE_PARTITION } from '@app/specs/browser.spec';
import { WIDE_TRAFFIC_LIGHT_POSITION } from '@app/specs/title-bar.spec';
import { createAccountMain } from './account/main';
import { createWindowRegistry } from './app-windows';
import { createGscMain } from './gsc/main';
import { contextMenuTemplate, copySeoMenuForContents } from './browser/context-menu';
import { createBrowserController, type TabContextMenuRequest } from './browser/controller';
import { isBrowseClassContents, isBrowseClassSession, onBrowseClassSession } from './browser/browse-class';
import { browseSessionInstaller } from './browser/browse-session-wiring';
import { createCookieBlock } from './browser/cookie-block';
import { confirmClearHistory, confirmClearHistoryRange, confirmHistoryRetention } from './browser/history-dialog';
import { createHistoryService, createSearchEngineSetting } from './browser/history-service';
import { createBrowsePermissionHandlers, createPermissionBroker, createPersistentDecisionStore } from './browser/permissions';
import { createProfileDebugger } from './browser/render-profile-debugger';
import { createRenderProfilePins } from './browser/render-profile-pins';
import { clearBrowseStorage, confirmClearBrowsingData, createClearBrowsingData } from './clear-browsing-data';
import { createBrowserMenuSync } from './browser-menu';
import { installAppMenu, nativeRenderMenu, popupContextMenu } from './menu';
import { handleAppProtocol, registerAppScheme } from './protocol/register';
import { restrictAppRequests } from './protocol/requests';
import { runAccessibilityCheck } from './seo/a11y';
import { createAnalyzer } from './seo/analysis';
import { createChecks, type Checks } from './seo/checks';
import { checksTabOf } from './seo/checks-tab';
import { createCheckFetch } from './seo/checks-fetch';
import { CHECKS_ANALYSIS_TIMEOUT_MS } from '@app/specs/seo-checks.spec';
import { profileUserAgent } from '@app/specs/render-profile.spec';
import { createContentService } from './seo/content-notes';
import { createSeoExports } from './seo/exports';
import { confirmClearContentNotes } from './seo/content-notes-dialog';
import { runExtractor } from './seo/extract';
import { runHighlight, watchHighlight } from './seo/highlight';
import { createResponseRecorder } from './seo/responses';
import { createRobotsFetcher, netHop, pendingRobots, type RobotsFetcher } from './seo/robots-fetch';
import { createImagePreview } from './seo/image-preview';
import { createBoundedFetcher, createFetcherLanes, netResolver, withE2ePublicHosts } from './seo/fetcher';
import { E2E_PUBLIC_HOSTS_SWITCH } from '@app/specs/fetcher.spec';
import { SERVED_PARSE_LIMITS } from '@app/specs/seo-javascript.spec';
import { createServedHtml, PENDING_SERVED, type ServedHtml } from './seo/served';
import type { ContextSource } from './seo/auditor';
import { contextSource, knownInput, laterInput } from './seo/context-source';
import { createDevtoolsService } from './devtools/service';
import { confirmClearSiteData, networkExportIo, tabSiteData } from './devtools/site-data';
import { nativeWayland, runVitals, withTimeout, type CollectOptions } from './seo/vitals';
import { createShownTimes } from './seo/vitals-shown';
import { SPEED_MEASURE_TIMEOUT_MS } from '@app/specs/seo-speed.spec';
import { remoteDebuggingRefusal } from './security/policy';
import { runIntentSelfTestIfAsked } from './intent/selftest';
import { setupSerp } from './serp/setup';
import { registerAppWideGuards, registerSecurity, type SecurityOptions } from './security/register';
import { createQuitCleanup } from './quit-cleanup';
import { flushBeforeQuit, loadSavedState, openBrowserSessionStore } from './session-store';
import { claimSingleInstance, createStartup, reopenOnActivate } from './single-instance';
import { relaunchAppImage, revealWindowsUpdate } from './update/install';
import { handleSquirrelEvent } from './update/squirrel-events';
import { startUpdateService } from './update/service';
import { startSyncService } from './sync/service';
import { createTelemetryMain } from './telemetry/main';
import { createFloatingView, createMainWindow, createTabView, loadFloatingView, loadRenderer, setWindowTheme } from './window';
import { createAgentService } from './agent/wire';
import { aiSearchAdapter, gscAdapter, intentAdapter, probesAdapter, serpAdapter } from './agent/ports';
import { setupAiSearch } from './ai-search';
import { setupAiAnswers } from './ai-answers';
import { createMainChanges } from './changes/changes-main';
import { createMainScreenshots } from './screenshots/electron';
import { createMainProjects } from './changes/projects-main';
import { createMainRankings } from './changes/rank-dialogs';
import { lateSearchParams } from './changes/serp-params';
import { createMainInspector } from './inspector/service';
import { createAiChecksMain } from './ai-checks/main';
import { createHelpMain } from './help/main';
import { createDiagnosticsMain } from './diagnostics/main';
import { setupDataSources } from './data-sources';
import { setupCrawl } from './crawl';
import { createMainCrawlIpc } from './crawl/dialogs';
import { setupLocations } from './location';

// First, before any window exists: a packaged build never runs with remote debugging (CDP would
// expose the trusted app page and its IPC bridge). See PACKAGED_FORBIDDEN_SWITCHES in
// specs/security-policy.spec.ts.
const debugRefusal = remoteDebuggingRefusal({
  isPackaged: app.isPackaged,
  hasSwitch: (name) => app.commandLine.hasSwitch(name),
  argv: process.argv,
});
if (debugRefusal !== null) {
  console.error(`frost: ${debugRefusal}`);
  app.exit(1);
} else if (!handleSquirrelEvent(app) && !runIntentSelfTestIfAsked(app)) {
  // Not a Squirrel install event (Windows: those make or remove shortcuts and exit; windows-package.spec.ts),
  // nor `--frost-intent-selftest` (specs/intent-classifier.spec.ts), which runs instead of the app: no window.
  start();
}

/** Everything else main does, for the one instance that runs (never with a refused switch). */
function start(): void {
  // One frost per profile (specs/browser-session-db.feature.md, Single instance): a second launch
  // on the same `userData` shows this instance's window and quits before it opens anything, so
  // two instances never save over each other's session.
  // A second launch, and (macOS) the dock icon, act only once startup is complete (`started`); a
  // failed startup rejects it and quits (`runStartup` below).
  const { started, run: runStartup } = createStartup(app);
  const windowOptions = { windows: () => BrowserWindow.getAllWindows(), openWindow: () => openMainWindow(), started };
  if (!claimSingleInstance(app, windowOptions)) return;

  // Telemetry (specs/telemetry.feature.md, Desktop): its consent read synchronously, before any window
  // (off by default); `telemetryMain.telemetry` is the `span` / `captureException` handle for main.
  const telemetryMain = createTelemetryMain(started);

  // Global backstop: every renderer is sandboxed even if a future WebContents forgets the explicit pref.
  app.enableSandbox();

  // Privileged schemes must be registered before the app is ready.
  registerAppScheme();

  // The Vite dev-server origin is trusted (navigation, IPC sender, renderer source) only when
  // unpackaged under `electron-forge start` (specs/security-policy.spec.ts, ipc-sender.spec.ts).
  const devServerUrl = app.isPackaged ? undefined : MAIN_WINDOW_VITE_DEV_SERVER_URL;

  // The browser-session database (specs/browser-session-db.feature.md): one file in `userData`,
  // opened synchronously here, in main only (a corrupt or unusable file never stops the app). Tab
  // and visit writes are batched; whatever is pending is flushed before the app quits.
  const logSession = (message: string): void => console.warn(`frost: ${message}`);
  const sessionStore = openBrowserSessionStore(app.getPath('userData'), logSession);
  flushBeforeQuit(app, sessionStore);
  const onBrowserQuit = createQuitCleanup(app, logSession);

  // Main owns all browser state; the chrome drives it only through the sender-guarded `browser.*`
  // procedures (specs/browser-chrome.feature.md). Tab views come from the allowlisted factory.
  // New Tab with no window open (macOS) opens the window instead of adding a hidden tab.
  // Tabs' permission requests become per-origin prompts (specs/permissions.feature.md); Blocks are
  // loaded at startup and written through to the session database (an Allow lasts for this run).
  const decisions = createPersistentDecisionStore((decision) => sessionStore.writer.savePermissionDecision(decision));
  const permissions = createPermissionBroker({ store: decisions });
  // A right-click in a tab's page pops up frost's own context menu (specs/page-commands.feature.md),
  // its items bound to that tab's WebContents.
  const showContextMenu = ({ contents, params, window, canGoBack, canGoForward }: TabContextMenuRequest): void => {
    const live = () => !contents.isDestroyed();
    const template = contextMenuTemplate(params, { canGoBack, canGoForward }, {
      back: () => {
        if (live() && contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack();
      },
      forward: () => {
        if (live() && contents.navigationHistory.canGoForward()) contents.navigationHistory.goForward();
      },
      reload: () => {
        if (live()) contents.reload();
      },
      openInNewTab: (url) => void browser.openTabFromPage(contents, url),
      copyText: (text) => clipboard.writeText(text),
      edit: (command) => {
        if (live()) contents[command]();
      },
    }, searchEngine.searchEngine(), copySeoMenuForContents(browser, contents, seoExports));
    popupContextMenu(template, window as BrowserWindow);
  };
  // The active tab is audited after each load and SPA route change (specs/seo-sidebar.feature.md):
  // the extractor runs in the tab's isolated SEO world, and what it answers is validated and audited
  // in the analysis worker, never on this thread (specs/seo-schema.feature.md). The worker is the
  // Forge Vite main build's `seo-analysis` entry, bundled beside main.cjs (in the ASAR when
  // packaged); it gets no Electron APIs, only the extractor's answer, and a capped heap. The
  // highlight overlay is drawn from the same world (specs/seo-panels.feature.md), and the SEO
  // panels' "Copy" commands write through main's clipboard (the chrome has no clipboard access).
  const analyzer = createAnalyzer({
    spawn: () => new Worker(path.join(__dirname, 'seo-analysis.cjs'), { resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32 } }),
  });
  onBrowserQuit(() => analyzer.dispose());
  // Link, sitemap and hreflang checks (specs/seo-checks.feature.md): on request only, through main's
  // bounded fetcher on the browse session (set up once the session exists, below); what servers send
  // is parsed in a worker of the checks' own (the same bundle), so a long sitemap never holds an audit back.
  const checksAnalyzer = createAnalyzer({
    spawn: () => new Worker(path.join(__dirname, 'seo-analysis.cjs'), { resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32 } }),
    timeoutMs: CHECKS_ANALYSIS_TIMEOUT_MS,
  });
  onBrowserQuit(() => checksAnalyzer.dispose());
  // The served HTML's parse (specs/seo-javascript.feature.md) has a worker of its own too, with a
  // shorter deadline: a hostile page that is ended there never restarts the audits' worker.
  const servedAnalyzer = createAnalyzer({
    spawn: () => new Worker(path.join(__dirname, 'seo-analysis.cjs'), { resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32 } }),
    timeoutMs: SERVED_PARSE_LIMITS.timeoutMs,
  });
  onBrowserQuit(() => servedAnalyzer.dispose());
  let checks: Checks | null = null;
  // Indexability (specs/seo-indexability.feature.md): each tab's main-frame response is recorded
  // from the browse session's webRequest events (status, redirects, allowlisted headers, capped as
  // they arrive) and committed on the tab's `did-navigate`; robots.txt is fetched by main through
  // the browse session (cookies off, bounded) once the session exists. Both are handed to the
  // analysis worker beside the extractor's answer, where they are validated and read.
  const responses = createResponseRecorder();
  let robots: RobotsFetcher | null = null;
  // Clear Browsing Data… (the menu's, and the command palette's through `browser.clearBrowsingData`).
  let clearBrowsingData: (() => Promise<boolean>) | null = null;
  // Page speed (specs/seo-speed.feature.md): the collector runs in the tab's own isolated speed world
  // (web-vitals and frost's observers, never the main world); its answer is validated and summarised
  // in the analysis worker. The audit takes one measurement beside the snapshot (the health score's
  // performance rules); the Speed panel polls `seo.measureSpeed` for live values.
  // Main owns "when was this document first shown" (frost's background tabs report `visible`), and
  // knows whether paint timing can arrive at all (native Wayland may never report it).
  const shownTimes = createShownTimes();
  const wayland = nativeWayland(process.platform, app.commandLine.getSwitchValue('ozone-platform'), app.commandLine.getSwitchValue('ozone-platform-hint'), process.env);
  const collect = (contents: WebContents, options: Partial<CollectOptions>): Promise<unknown> => runVitals(contents, { ...shownTimes.of(contents.id), ...options, nativeWayland: wayland });
  const measureForAudit = (contents: WebContents): Promise<unknown> =>
    withTimeout(
      collect(contents, {}).catch(() => null),
      SPEED_MEASURE_TIMEOUT_MS,
      null,
    );
  // The audit never waits for a slow input: it is analysed with what is known now (robots.txt still
  // `pending` the first time an origin is seen, no speed measurement yet), and again once every
  // input has settled (seo/context-source.ts).
  const collectContext = (contents: WebContents): ContextSource => {
    const url = contents.getURL();
    return contextSource({
      response: knownInput(responses.responseFor(contents.id, url)),
      robots: robots ? laterInput(robots.get(url), pendingRobots(url), robots.peek(url)) : knownInput(null),
      performance: laterInput(measureForAudit(contents)),
      served: servedInput(contents, url),
      // The checks that ran on this document and URL (specs/seo-checks.feature.md, Rules).
      checks: knownInput(checks?.contextFor(contents.id, url)),
    });
  };
  // Served HTML vs the rendered DOM (specs/seo-javascript.feature.md): main fetches the page as
  // served through the shared bounded fetcher (cookies omitted, bounded; the tab's render-profile
  // user agent if it has one in effect), the analysis worker parses it; kept per tab document, URL
  // and user agent (a new document drops it). Set up once the browse session exists (below).
  let served: ServedHtml | null = null;
  // The user agent requests made for a tab send: its render profile's while one is in effect, else
  // frost's own (`null`). Shared by the served HTML and the link checks.
  const tabUserAgent = (contents: WebContents): string | null => {
    const tabId = browser.tabIdOf(contents);
    const profile = tabId === null ? null : browser.renderProfileOf(tabId);
    return profile && profile.status !== 'failed' ? profileUserAgent(profile.profile, process.versions.chrome) : null;
  };
  // A render profile with JavaScript off: the served HTML is parsed as that browser parsed it.
  const tabScripting = (contents: WebContents): boolean => {
    const tabId = browser.tabIdOf(contents);
    const profile = tabId === null ? null : browser.renderProfileOf(tabId);
    return !(profile && profile.status !== 'failed' && profile.profile.javascriptDisabled);
  };
  const servedInput = (contents: WebContents, url: string) => {
    if (!served) return knownInput(null);
    const userAgent = tabUserAgent(contents);
    const how = { scripting: tabScripting(contents) };
    return laterInput(served.get(contents.id, url, userAgent, how), PENDING_SERVED, served.peek(contents.id, url, userAgent, how));
  };

  // The SEO devtools drawer (specs/devtools.feature.md): a subscriber of the browse session's
  // webRequest owner (observers only), each tab's console messages and the Storage tab's reveals;
  // read-only but for "Clear this site's data", which main confirms in its own dialog. The robots.txt
  // verdicts are decided in the analysis worker.
  const tabContents = new Map<number, WebContents>();
  const devtools = createDevtoolsService({
    contentsOf: (tabId) => [...tabContents.values()].find((c) => !c.isDestroyed() && browser.tabIdOf(c) === tabId) ?? null,
    // Only the active tab is served (specs/devtools.spec.ts, DEVTOOLS_TAB_SCOPE).
    activeTabId: () => browser.activeTabId(),
    tabIdOf: (contentsId) => browser.tabIdOf(webContents.fromId(contentsId)),
    responses,
    robots: () => robots,
    robotsVerdicts: (job) => analyzer.robotsVerdicts(job),
    // The Storage tab reads and clears the tab's own session (browse-class only; site-data.ts).
    ...tabSiteData((contentsId) => tabContents.get(contentsId)),
    confirmClearSiteData: (origin) => confirmClearSiteData(BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows().find((win) => !win.isDestroyed()) ?? null, origin),
    liveWindow: (id) => BrowserWindow.fromId(id)?.isDestroyed() === false,
    networkExport: { ...networkExportIo, appVersion: app.getVersion() },
    log: logSession,
  });

  app.on('web-contents-created', (_event, contents) => {
    if (!isBrowseContents(contents)) return;
    responses.watch(contents);
    tabContents.set(contents.id, contents);
    devtools.watchContents(contents);
    // The speed collector's observers start at `dom-ready` of the active tab's document, before a
    // page's own scripts can clear the timing buffers for long (seo-speed.feature.md).
    const id = contents.id;
    contents.on('dom-ready', () => {
      const tabId = browser.tabIdOf(contents);
      if (tabId !== null && tabId === browser.activeTabId()) void collect(contents, { prime: true }).catch(() => undefined);
    });
    contents.once('destroyed', () => {
      shownTimes.forget(id);
      tabContents.delete(id);
      served?.forget(id);
      checks?.dropped(id);
    });
    // A new document fetches its served HTML afresh (seo-javascript.feature.md); a new document or
    // an in-page move to another URL cancels the page's checks (seo-checks.feature.md).
    contents.on('did-navigate', () => {
      served?.forget(id);
      checks?.dropped(id);
    });
    contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (isMainFrame) checks?.navigatedInPage(id, url);
    });
  });
  // Per-tab render profiles (specs/render-profile.feature.md): each tab's own debugger, attached
  // only to a browse-session tab's WebContents and only while it has a profile, sending only the
  // allowlisted CDP methods (browser/render-profile-debugger.ts). "Pin to this site" profiles are
  // kept per origin in the session database (written at once), loaded before any tab loads.
  const renderProfilePins = createRenderProfilePins({
    save: (origin, profile) => sessionStore.writer.saveRenderProfilePin(origin, profile),
    remove: (origin) => sessionStore.writer.deleteRenderProfilePin(origin),
  });
  const renderProfiles = {
    pins: renderProfilePins,
    chromeVersion: process.versions.chrome,
    // createProfileDebugger refuses anything but a browse-session tab's WebContents itself.
    debuggerFor: (contents: WebContents, detached: (reason: string) => void) => createProfileDebugger(contents, detached),
  };
  // The search engine choice (specs/browser-polish.feature.md): kept locally in the session database,
  // loaded before the first window opens; the address bar and the context menu search with it.
  const searchEngine = createSearchEngineSetting({ store: sessionStore.settings, changed: () => browser.searchEngineChanged(), log: logSession });
  // The Content panel's notes (local, in the session database) and Copy as HTML (specs/seo-content.feature.md).
  // Its generation, raised whenever every note is deleted, is in the browser state, so open panels reset.
  const content = createContentService({
    notes: sessionStore.contentNotes,
    audit: (tabId) => browser.seo.getAudit(tabId),
    clipboard,
    log: logSession,
    confirmClearAll: () => confirmClearContentNotes(BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows().find((win) => !win.isDestroyed()) ?? null),
    changed: () => browser.contentNotesChanged(),
  });
  // SEO table exports, written by main from the tab's ready audit (specs/seo-exports.feature.md).
  const seoExports = createSeoExports({ audit: (tabId) => browser.seo.getAudit(tabId), clipboard });
  let preview: ReturnType<typeof createImagePreview> | undefined;
  const browser = createBrowserController({
    preview: (...args) => preview?.(...args) ?? Promise.resolve(null),
    createView: createTabView,
    // Cookies off (Phase 11 Task 6): the blocking pair only ever on a browse-class session, the tab's own.
    tabOverrides: { cookieBlock: createCookieBlock({ isBrowseClass: isBrowseClassSession }) },
    openWindow: () => openMainWindow(),
    // The one view over the page (specs/floating-view.feature.md): registered before it loads, so app:// and the sender guard know it.
    floatingView: {
      create: createFloatingView,
      load: (view) => loadFloatingView(view, { devServerUrl }),
      register: (win, view) => windows.trackFloating(win as BrowserWindow, view.webContents),
    },
    permissions,
    session: sessionStore.writer,
    contextMenu: showContextMenu,
    seo: { extract: runExtractor, analyse: (raw, context) => analyzer.analyse(raw, context), context: collectContext },
    // The `broken` mode outlines the link check's broken targets (specs/seo-checks.feature.md).
    highlight: {
      paint: (contents, mode, textTargets, imageSource) => {
        const targets = mode === 'broken' ? (checks?.brokenFor(contents.id) ?? []) : imageSource ? [imageSource] : [];
        return runHighlight(contents, mode, targets, textTargets);
      },
      ended: watchHighlight,
    },
    speed: { measure: collect, analyse: (raw) => analyzer.analyseSpeed(raw), times: shownTimes },
    // The accessibility check (specs/seo-compliance.feature.md): axe-core in the tab's own isolated
    // accessibility world, on request only; its answer is validated in the analysis worker.
    accessibility: runAccessibilityCheck,
    clipboard,
    // Copy as CSV under "Broken only" keeps the rows the panel lists: the link check's broken targets.
    brokenLinks: (tabId) => (checks?.state(tabId).links.results ?? []).filter((result) => result.kind === 'broken').map((result) => result.url),
    // The command palette's Clear Browsing Data… (specs/command-palette.feature.md): the menu's own,
    // confirming action, set up once the app is ready (below).
    clearBrowsingData: () => void clearBrowsingData?.(),
    // "Open in" refuses a page from a non-public address (specs/command-palette.feature.md).
    pageAddress: (contents) => responses.addressFor(contents.id),
    renderProfiles,
    searchEngine: () => searchEngine.searchEngine(),
    contentNotesGeneration: () => content.generation(),
    targetQuery: (url) => content.targetQueryOf(url),
    // The Browser menu's popup (specs/browser-menu.feature.md): a native menu built fresh on every open.
    renderMenu: { build: nativeRenderMenu },
  });
  // The Browser menu in the application menu (specs/browser-menu.feature.md): installed once, its items
  // synced in place from the active tab on every state change, window attach and close, and click.
  const browserMenu = createBrowserMenuSync({
    state: () => browser.browserMenuState(),
    menu: () => Menu.getApplicationMenu(),
    run: (tabId, id) => browser.runBrowserMenuItem(tabId, id),
    changes: (listener) => browser.onStateChange(listener),
  });

  // Change intelligence (specs/changes-capture.feature.md): the active tab's ready audit and its regions, captured into the session database.
  // A SERP tab's search parameters come from Phase 3's read API, bound once setupSerp runs (null until then).
  const serpParams = lateSearchParams();
  const changes = createMainChanges({ store: sessionStore.changeIntel, browser, tabContents, log: logSession, searchParamsOf: serpParams.of, readingOf: serpParams.readingOf });
  // Screenshots (specs/screenshot.feature.md): the active tab's own view, captured by main; PNG files named by their hash under the profile directory.
  const screenshots = createMainScreenshots({ store: sessionStore.changeIntel, userData: app.getPath('userData'), browser, tabContents, log: logSession, searchParamsOf: serpParams.of });
  // The site crawl (specs/site-crawl.feature.md): a worker of its own, start-up recovery, a quit pauses it; fetching bound after ready. Gated (L6).
  const crawl = setupCrawl({ app, onQuit: onBrowserQuit, store: sessionStore, spawnWorker: () => new Worker(path.join(__dirname, 'seo-analysis.cjs'), { resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32 } }), log: logSession });
  // Projects (specs/projects.feature.md): pages and queries, and their capture runs in a tab of their own.
  const projects = createMainProjects({ store: sessionStore.changeIntel, userData: app.getPath('userData'), browser, changes, screenshots, databaseFile: sessionStore.file, log: logSession, searchParamsOf: serpParams.of, serpVerdictOf: serpParams.verdictOf, settings: sessionStore.settings, crawls: crawl.service });
  // The DOM inspector (specs/inspector.feature.md): reads the active tab's page in its own isolated world; never writes to it.
  // Its Served view reads the audit's served HTML as the worker decoded it (never fetched for it); "Copy source" writes main's own text.
  const inspector = createMainInspector({
    browser,
    tabContents,
    log: logSession,
    clipboard,
    served: {
      document: (contents) => ({ generation: served?.generation(contents.id) ?? 0, url: contents.getURL() }),
      source: (contents) => served?.source(contents.id, contents.getURL(), tabUserAgent(contents), { scripting: tabScripting(contents) }),
    },
  });

  // The browse guard turns a tab's gesture-backed popups into background tabs
  // (specs/browse-guard.feature.md); the hooks object is part of the one set of guard options.
  const securityOptions: SecurityOptions = {
    devServerUrl,
    browse: { openTab: (opener, url) => void browser.openTabFromPage(opener, url) },
  };

  // Installed before any WebContents exists, so none is ever left unguarded.
  registerAppWideGuards(securityOptions);

  // IPC is accepted only from the app's own windows (a live set) on an accepted origin; the same
  // registry decides who may load app://.
  const windows = createWindowRegistry();
  const senderPolicy = createSenderPolicy({ knownWindowIds: windows.knownWindowIds, devServerUrl });

  function openMainWindow(): number {
    const win = createMainWindow();
    windows.track(win);
    registerSecurity(session.defaultSession, win, securityOptions);
    browser.attach(win);
    // Attaching publishes no state change: the Browser menu syncs now, and again once the window is gone.
    browserMenu.attached(win);
    // The devtools drawer's full capture lasts only while an open window has it open.
    const windowId = win.id;
    win.once('closed', () => devtools.setOpen(windowId, false));
    loadRenderer(win, { devServerUrl }).catch((err: unknown) => {
      console.error('failed to load renderer', err);
      app.quit();
    });
    return windowId;
  }

  void runStartup(async () => {
    await app.whenReady();
    // Only the app's own windows (and their DevTools) may load app:// (APP_REQUEST_FILTER in
    // specs/app-protocol.spec.ts); this owns the session's single onBeforeRequest listener.
    restrictAppRequests(session.defaultSession, windows.isAppWebContents);
    // Every browse-class session (browser/browse-class.ts: today the browse partition's alone) gets
    // one installer, run on each as it joins: its main-frame observers (the one owner of its
    // onBeforeRedirect / onResponseStarted / onErrorOccurred: browser/web-request.ts) and the devtools
    // drawer's request observers, then no `app:` handler (protocol.handle below is the default
    // session's), per-origin permission prompts (everything not promptable denied), and every
    // download cancelled with a notice.
    onBrowseClassSession(
      browseSessionInstaller({
        mainFrames: responses,
        requests: devtools.observer,
        hooks: {
          onDownloadBlocked: (contents) => browser.downloadBlocked(contents),
          permissions: createBrowsePermissionHandlers({
            broker: permissions,
            tabIdOf: (contents) => browser.tabIdOf(contents),
            isFullscreen: (tabId) => browser.isFullscreen(tabId),
          }),
        },
      }),
    );
    // The bounded fetchers' session: the browse partition's alone (Phase 12 Decision 11), never a
    // class check (browse-class-registry-is-the-only-test).
    const browseSession = session.fromPartition(BROWSE_PARTITION);
    // One bounded fetcher for every request made on the user's behalf (specs/fetcher.spec.ts), in two
    // lanes over one hop: robots.txt and the served HTML share the `audit` lane's per-origin queues;
    // the link, sitemap and hreflang checks have the `checks` lane, so an audit never waits behind one.
    const hop = netHop(net, browseSession);
    // Each hop's host name is resolved on the browse session first, and refused if any address is
    // private (specs/private-address.spec.ts). The e2e seam (unpackaged only: a packaged build refuses
    // the switch at startup) exempts the loopback test sites' public-looking names from that check.
    const e2eHosts = app.isPackaged ? '' : app.commandLine.getSwitchValue(E2E_PUBLIC_HOSTS_SWITCH);
    const resolve = e2eHosts === '' ? netResolver(browseSession) : withE2ePublicHosts(netResolver(browseSession), e2eHosts.split(','));
    const fetchers = createFetcherLanes({ hop, resolve });
    preview = createImagePreview(createBoundedFetcher({ hop, resolve }));
    robots = createRobotsFetcher({ hop, fetcher: fetchers.audit });
    served = createServedHtml({ fetcher: fetchers.audit, parse: (input) => servedAnalyzer.parseServed(input) });
    const robotsFetcher = robots;
    // The crawl lane over this hop and resolver; robots.txt through the audit lane's robots fetcher (never the crawl lane).
    crawl.bindFetching({ hop, resolve, robots: robotsFetcher, userAgent: () => browseSession.getUserAgent() });
    checks = createChecks({
      fetch: createCheckFetch(fetchers.checks),
      analyse: (job) => checksAnalyzer.analyseCheck(job),
      robots: (pageUrl) => robotsFetcher.get(pageUrl),
      tab: (tabId) => {
        const contents = browser.hasTab(tabId) ? webContents.getAllWebContents().find((c) => !c.isDestroyed() && browser.tabIdOf(c) === tabId) : undefined;
        const live = contents ? { contentsId: contents.id, url: contents.getURL(), userAgent: tabUserAgent(contents) } : null;
        return checksTabOf(tabId, browser.getState(), live, browser.seo.getAudit(tabId));
      },
      rescore: (tabId) => void browser.rescoreAudit(tabId),
    });
    // The SERP overlay (specs/serp-overlay.feature.md): selector packs, the SERP worker, on-device
    // intent, the visibility probes (their own fetcher lane over this hop and resolver) and each tab's
    // page events, all wired in serp/setup.ts (disposed on will-quit there).
    const serp = setupSerp({ app, onQuit: onBrowserQuit, browser, isBrowseContents, hop, resolve, robots: (pageUrl) => robotsFetcher.get(pageUrl), userData: app.getPath('userData'), switches: app.commandLine, log: logSession, openBackgroundTab: (url) => browser.openBackgroundTab(url, false) });
    serpParams.bind(serp.readApi);
    // Main and preload are bundled side by side into .vite/build (CJS); the renderer is in .vite/renderer.
    handleAppProtocol(path.join(__dirname, '../renderer', MAIN_WINDOW_VITE_NAME));
    // Packaged builds may stage a verified update. Restart remains a user action (specs/engine-updates.feature.md).
    // Never throws and returns at once (the client is built in the background; a failure leaves updates disabled).
    // The native updater can report an error after staging timed out or while quitting.
    const nativeUpdates = app.isPackaged && (process.platform === 'darwin' || process.platform === 'win32');
    if (nativeUpdates) autoUpdater.on('error', () => logSession('Native update failed'));
    const update = startUpdateService({
      app, net, session, log: logSession,
      shell: app.isPackaged && process.platform === 'win32'
        ? { showItemInFolder: (file) => revealWindowsUpdate(shell, file) }
        : shell,
      ...(nativeUpdates && { updater: autoUpdater }),
      relaunch: (image) => relaunchAppImage(app, image, logSession),
    });
    onBrowserQuit(() => update.dispose());
    // Sync (specs/sync-engine.feature.md): off unless userData/frost-sync.json turns it on; never throws, runs in the background.
    const sync = startSyncService({ app, safeStorage, sessionFile: sessionStore.file, log: logSession, crawls: crawl.service, projects });
    onBrowserQuit(() => void sync.dispose());
    // The account, sign-in and entitlements (specs/account-signin.feature.md): after ready (the keychain
    // check), before the first window (its gestures are tracked from creation).
    const account = await createAccountMain();
    // Turning telemetry on needs a live gesture in the sender's window (specs/telemetry.feature.md).
    telemetryMain.useGestures((windowId) => account.gestures.consume(windowId));
    // Search Console (specs/gsc.feature.md): read-only and not gated (no frost account needed); reuses the account's store and gestures.
    const gsc = await createGscMain(account);
    // Keep these services' cleanup after the account and Search Console quit holds.
    const onQuit = createQuitCleanup(app, logSession);
    // Data sources (specs/data-sources.feature.md): BYO keys and the one data API client, main only; legal gates closed as shipped.
    const dataSources = setupDataSources({ app, session, safeStorage, log: logSession, usage: sessionStore.dataUsage, settings: sessionStore.settings, checks: { store: sessionStore.changeIntel, parse: (job) => serp.analyseApi(job), afterWrite: (projectId) => projects.afterApiCheck(projectId) } });
    // AI search (specs/ai-search.feature.md): run_ai_search through the providers' APIs on the user's key; gated off as shipped.
    const aiSearch = setupAiSearch({ onQuit, dataSources, settings: sessionStore.settings, log: logSession });
    // AI answers (specs/ai-answers.feature.md): every AI answer kept by its own retention, and the view's own run (gated off as shipped).
    const aiAnswers = setupAiAnswers({ onQuit, store: sessionStore.aiAnswers, aiSearch, log: logSession });
    // The AI agent (specs/agent-host.feature.md): its SERP, intent, probe and Search Console tools. Not gated: no
    // entitlements port is passed (it must not be wired to the account; specs/entitlements-client.feature.md).
    const agent = createAgentService({ app, onQuit, browser, webContents, sessionStore, log: logSession, consumeGesture: (windowId) => account.gestures.consume(windowId), aiSearch, ports: { serp: serpAdapter(serp.readApi, aiSearchAdapter(aiSearch)), intent: intentAdapter(serp.readApi), probes: probesAdapter(serp.readApi), gsc: gscAdapter(gsc.service) } });
    // Help, keyboard shortcuts and What's New (specs/help.feature.md): bundled notes, fixed pages opened on a gesture only.
    const help = createHelpMain({ app, onQuit, started, openWindow: openMainWindow, settings: sessionStore.settings, consumeGesture: (windowId) => account.gestures.consume(windowId), log: logSession, diagnostics: createDiagnosticsMain({ app, sessionStore, telemetry: telemetryMain.service, agent, gsc: gsc.service, sync, log: logSession }) });
    // AI checks (specs/ai-checks.feature.md): off by default; only the audit's cookieless served HTML (peeked), on the agent's own route and model.
    // Location profiles (specs/location-profiles.feature.md): the user's own proxies on in-memory, browse-class partitions; the one proxy `login` listener.
    const locations = setupLocations({ app, safeStorage, store: sessionStore.locationProfiles, browser, log: logSession });
    const aiChecks = createAiChecksMain({ onQuit, browser, isBrowseContents, served: () => served, tabUserAgent, tabScripting, agent: agent.checks, sessionStore, log: logSession });
    attachIpcHandler({
      router: appRouter,
      policy: senderPolicy,
      ipcMain,
      fromWebContents: (contents) => BrowserWindow.fromWebContents(contents),
      floatingOwner: (contents) => windows.floatingOwner(contents) as BrowserWindow | null,
      services: {
        browser,
        // The floating view's (specs/floating-view.feature.md): find in page and the visible tab's permission request.
        floating: browser.floating,
        seo: browser.seo,
        // The JavaScript panel's "Fetch again" (specs/seo-javascript.feature.md): the tab's served HTML
        // for its current URL is forgotten and the tab audited again.
        javascript: {
          refetchServed: (tabId) => {
            // Only the active tab (the one the panel shows): another tab's answer is never dropped.
            if (browser.activeTabId() !== tabId) return false;
            const contents = webContents.getAllWebContents().find((c) => !c.isDestroyed() && isBrowseContents(c) && browser.tabIdOf(c) === tabId);
            if (!contents || !served) return false;
            served.drop(contents.id, contents.getURL());
            return browser.seo.rerun(tabId) === true;
          },
        },
        checks,
        // The Content panel's notes (specs/seo-content.feature.md), set up with the browser above.
        content,
        // The SEO devtools drawer (specs/devtools.feature.md).
        devtools,
        // Browser polish (specs/browser-polish.feature.md): opening find in page, the History view (local
        // visits; "Clear all history" asks in main first), Reopen Closed Tab and the search engine.
        find: browser.find,
        history: createHistoryService({
          history: sessionStore.history,
          writer: sessionStore.writer,
          tabs: browser,
          confirmClearAll: () => confirmClearHistory(BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows().find((win) => !win.isDestroyed()) ?? null),
          // Phase 11 Task 10: clear by range (asks in main) and retention (pruned at start, then daily).
          confirmClearRange: (range) => confirmClearHistoryRange(BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows().find((win) => !win.isDestroyed()) ?? null, range),
          confirmRetention: (stored, next) => confirmHistoryRetention(BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows().find((win) => !win.isDestroyed()) ?? null, stored, next),
          settings: sessionStore.settings,
          log: logSession,
        }),
        settings: {
          setSearchEngine: searchEngine.setSearchEngine,
          fitWindowButtons: (windowId) => {
            if (process.platform !== 'darwin') return;
            const win = BrowserWindow.fromId(windowId);
            if (win && !win.isDestroyed() && !win.isFullScreen()) win.setWindowButtonPosition(WIDE_TRAFFIC_LIGHT_POSITION);
          },
          setWindowTheme: (windowId, theme) => {
            const win = BrowserWindow.fromId(windowId);
            if (win && !win.isDestroyed()) setWindowTheme(win, theme);
          },
        },
        update: update.service,
        // The SERP overlay (specs/serp-overlay.feature.md).
        serp: serp.service,
        agent,
        changes,
        screenshots,
        projects,
        inspector,
        account: account.service,
        telemetry: telemetryMain.service,
        gsc: gsc.service,
        aiChecks,
        rankings: createMainRankings({ store: sessionStore.changeIntel, log: logSession }), // specs/rankings.feature.md: rank table, compare, CSV via main's clipboard and save dialog.
        seoExport: seoExports,
        tabOverrides: browser.tabOverrides,
        help: help.service,
        dataSources: dataSources.service,
        crawl: createMainCrawlIpc(crawl, logSession), // specs/site-crawl.feature.md (Task 7): runs, pages, structure, CSV via main's save dialog.
        locations: locations.service, // specs/location-profiles.feature.md (Phase 12 Task 10b): profiles (no secret back) and New tab in location.
        aiAnswers, // specs/ai-answers.feature.md (Phase 12 Task 9): kept AI answers, the view's run, retention and AI search settings.
      },
    });
    // Clear Browsing Data… (specs/browser-session-db.feature.md): asks in a message box parented
    // to the focused window (else the app's), then clears visits, decisions and site storage.
    clearBrowsingData = createClearBrowsingData({
      confirm: () => confirmClearBrowsingData(BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows().find((win) => !win.isDestroyed()) ?? null),
      forgetPermissionDecisions: () => permissions.forgetDecisions(),
      forgetAgentGrants: () => agent.forgetAgentGrants(),
      clearStoredData: () => sessionStore.writer.clearBrowsingData(),
      clearBrowseStorage,
      // The SEO auditor's robots.txt answers and recorded responses (seo-indexability.feature.md).
      forgetSeoCaches: () => {
        robots?.clear();
        responses.clear();
        served?.clear();
        // The Inspector's kept rendered source (inspector.feature.md).
        inspector.forget();
        devtools.clear();
        checks?.clearCache();
        // Running checks go too: nothing they fetch afterwards is kept (seo-checks.feature.md).
        checks?.cancelAll();
        // Pinned render profiles go with the stored ones (specs/render-profile.feature.md).
        browser.forgetRenderProfilePins();
        // The tabs' SERP readings, outlines and intent answers (serp-overlay.feature.md).
        serp.onClearBrowsingData();
      },
      // Only when the dialog's checkbox was ticked (specs/seo-content.feature.md): through the content
      // service, so the notes generation goes up and open Content panels reset.
      clearContentNotes: () => content.deleteAllNotes(),
      // With the visits, the history part: the closed-tab stack (specs/browser-polish.feature.md).
      forgetClosedTabs: () => browser.forgetClosedTabs(),
      forgetAiChecks: () => aiChecks.clear(),
      log: logSession,
    });
    // Tab shortcuts (Cmd/Ctrl+T, W, L, 1…9) and page commands (reload, back, zoom …) are menu
    // accelerators calling the controller directly (specs/tabs.feature.md, page-commands.feature.md).
    installAppMenu({ ...browser, clearBrowsingData: () => void clearBrowsingData?.(), ...account.menu, ...help.menu, browserMenuItem: (id) => browserMenu.clicked(id) });
    browserMenu.request();
    // What the last launch saved, after the sessions are hardened and before any tab or window
    // exists: remembered decisions answer the first requests, and the chrome's first state already
    // has the restored tabs.
    const saved = await loadSavedState(sessionStore, logSession);
    decisions.load(saved.decisions);
    renderProfilePins.load(await sessionStore.repository.loadRenderProfilePins().catch(() => []));
    await searchEngine.load();
    browser.restoreSession(saved.session);
    openMainWindow();
  },
    // A failed startup, caught by `runStartup`, is no longer an unhandled rejection: reported to telemetry as one.
    (error) => telemetryMain.telemetry.captureException(error, { mechanism: 'onunhandledrejection', handled: false }),
  );

  // macOS: re-create a window when the dock icon is clicked and none are open.
  reopenOnActivate(app, windowOptions);

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

/** Whether `contents` is a tab's (its session is browse-class: browser/browse-class.ts); fails closed. */
function isBrowseContents(contents: WebContents): boolean {
  return isBrowseClassContents(contents);
}
