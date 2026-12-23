import type { FloatingService } from './floating-service';
import type { LinkFilter, SeoAuditResponse, SpeedResponse } from '@app/seo-core';
import type { BrowserState, PageBounds, PopupRenderMenuInput, PopupRenderMenuResult } from '@app/specs/browser.spec';
import type { CopyValueKey, OpenInAgreement, OpenInTemplateId, OpenToolResult } from '@app/specs/command-palette.spec';
import type { PageRef } from '@app/specs/page-ref.spec';
import type { PageCommand } from '@app/specs/page-commands.spec';
import type { FloatingEntry } from '@app/specs/floating-view.spec';
import type { RenderProfile } from '@app/specs/render-profile.spec';
import type { HighlightMode } from '@app/specs/seo-sidebar.spec';
import type { PreviewInput, SeoCopyUrlInput } from '@app/specs/seo-snapshot.spec';
import type { AccountService } from './account-service';
import type { ChecksService } from './checks-service';
import type { AgentService } from './agent-service';
import type { ContentService } from './content-service';
import type { JavascriptService } from './javascript-router';
import type { DevtoolsService } from './devtools-service';
import type { FindService, HistoryService, SettingsService } from './polish-services';
import type { UpdateService } from './update-router';
import type { SerpService } from './serp-service';
import type { ChangesService, ScreenshotsService } from './changes-service';
import type { ProjectsService } from './projects-router';
import type { InspectorService } from './inspector-router';
import type { TelemetryService } from './telemetry-service';
import type { GscIpcService } from './gsc-service';
import type { AiChecksService } from './ai-checks-service';
import type { RankingsService } from './rankings-service';
import type { SeoExportService } from './seo-export-service';
import type { TabOverridesService } from './tab-overrides-router';
import type { HelpService } from './help-service';
import type { DataSourcesService } from './data-sources-service';
import type { CrawlIpcService } from './crawl-service';
import type { LocationService } from './location-service';
import type { AiAnswersService } from './ai-answers-service';

/** The audit a panel rendered (`SeoAuditRefSchema` in `seo-snapshot.spec.ts`). */
export interface SeoAuditRef {
  readonly url: string;
  readonly takenAt: number;
}

// Main-process services the procedures call (spec `specs/browser.spec.ts`). Main supplies the
// implementations through the IPC context (`IpcHandlerOptions.services`); this package only knows
// the interfaces, so it stays free of Electron.

/**
 * The browser controller as the `browser.*` procedures see it (acceptance: `browser-chrome.feature.md`,
 * `tabs.feature.md`, `permissions.feature.md`). `navigate`, `back`, `forward`, `reload` and `stop` act on the active tab.
 */
export interface BrowserService {
  /**
   * Resolves `input` like the address bar (`resolveAddressInput`) and loads it. `true` if a
   * navigation started; `false` for a no-op (empty input, no tab or window).
   */
  navigate(input: string): boolean;
  /**
   * Opens an empty tab at the end of the strip, activates it and asks the chrome to focus the
   * address bar. Answers its id, or `null` when `MAX_TABS` are open (the `tab-limit` notice is
   * raised instead). Acceptance: `tabs.feature.md`.
   */
  newTab(): number | null;
  /**
   * Closes the tab (its view detached, its WebContents closed); the right neighbour, else the left
   * one, becomes active, and closing the last tab leaves one fresh empty tab. `false` (a no-op)
   * for an id that names no open tab. With `keepFocus` (the tablist's Delete), closing the active tab
   * leaves focus where it is instead of focusing the new active tab's page or the address bar.
   */
  closeTab(tabId: number, keepFocus?: boolean): boolean;
  /** Shows the tab (only the active tab's view is attached). `false` for an id that names no open tab. */
  activateTab(tabId: number): boolean;
  /**
   * Opens the `http(s)` `url` in a new background tab right of the active tab (after the tabs it
   * already opened); the active tab stays active (`browser.spec.ts`, `OpenBackgroundTabInputSchema`).
   * Answers the new tab's id, or `null` for any other URL, no window or tab, or `MAX_TABS` (the
   * `tab-limit` notice is raised).
   */
  openBackgroundTab(url: string, inherit?: boolean): number | null;
  back(): void;
  forward(): void;
  reload(): void;
  stop(): void;
  /** The chrome's page area; main rounds and clamps it to the window before applying it. */
  setPageBounds(bounds: PageBounds): void;
  /**
   * Sends keyboard focus into the floating view, at its start or end (`floating-view.feature.md`, Focus); `false`
   * (focus unchanged) while it isn't on screen. Optional so other services' fakes need not grow.
   */
  enterFloating?(at: FloatingEntry): boolean;
  // The command palette's (`command-palette.feature.md`): commands the chrome could reach only
  // through the menu before.
  /** Runs a page command on the active tab exactly as its menu item does (`page-commands.feature.md`). */
  runPageCommand(command: PageCommand): void;
  /** Gives keyboard focus back to the active tab's page; `false` (focus unchanged) when it shows none. */
  focusPage(): boolean;
  /** The menu's Clear Browsing Data… (which asks first, in main's own dialog). */
  clearBrowsingData(): void;
  /**
   * Opens "Open in" tool `tool` for the active tab (`command-palette.spec.ts`, `OPEN_IN_TEMPLATES`):
   * the URL is built here from the table and the tab's own URL; refused (`OPEN_TOOL_REFUSALS`) for no
   * web page, a non-public name, a page other than `page` (the one the user agreed to send), a yes for another tool
   * or site, a query string the user was not told about (`agreed`), a document whose recorded response address is not public, or no tab.
   * Optional so other services' fakes need not grow; without it the procedure fails closed.
   */
  openTool?(tool: OpenInTemplateId, page: PageRef, agreed: OpenInAgreement): OpenToolResult;
  /**
   * Sets the tab's render profile (`render-profile.feature.md`): its own, or with `pin: true` the pin
   * of the site it shows (`false` also removes that site's pin; left out, the site's pin stays); the
   * default profile is a Reset. `false` (a no-op) for an id that names no open tab, no window, or
   * `pin` on a tab with no web page.
   */
  setRenderProfile(tabId: number, profile: RenderProfile, pin?: boolean): boolean;
  /** Reset: the tab's render profile and this site's pin go. `false` if the tab had none (or names no open tab). */
  clearRenderProfile(tabId: number): boolean;
  /**
   * Opens the Browser menu as a popup at `at` (window content px; `browser-menu.spec.ts`), built fresh from
   * the active tab's state, and resolves when it closes: `custom` is `true` when a Custom… item was chosen.
   * Always resolves; a call while a popup is open resolves `{ custom: false }` at once.
   */
  popupRenderMenu(at: PopupRenderMenuInput): Promise<PopupRenderMenuResult>;
  getState(): BrowserState;
  /**
   * Resolves with the state once its `version` exceeds `sinceVersion` (at once if it already
   * does; a `sinceVersion` above the current version is clamped to it). When `signal` aborts,
   * resolves with the current state and drops the waiter. At most `MAX_PENDING_WATCHES` wait; one
   * more answers the oldest early with the current state.
   */
  watch(sinceVersion: number, signal?: AbortSignal): Promise<BrowserState>;
}

/**
 * The SEO auditor as the `seo.*` procedures see it (acceptance: `seo-sidebar.feature.md`, Router;
 * statuses and reasons: `seo-sidebar.spec.ts`).
 */
export interface SeoService {
  /**
   * The tab's audit state: `ready` with the audit of exactly its current URL, `pending` while that
   * audit is scheduled or running, `unavailable` with a reason (`no-tab` for an id that names no
   * open tab: never an error).
   */
  getAudit(tabId: number): SeoAuditResponse;
  preview(input: PreviewInput): Promise<string | null>;
  /** Audits the tab again at once; `false` (a no-op) when it shows nothing auditable or names no tab. */
  rerun(tabId: number): boolean;
  /**
   * Sets the tab's highlight overlay (`seo-sidebar.spec.ts`, `HIGHLIGHT_MODES`): only the active
   * tab showing a web page; `false` (a no-op) otherwise. `phrase`: `keyphrase`'s phrase (Phase 11
   * Task 2), boxed only when it is one of the tab's ready audit's n-grams or its stored target query.
   */
  setHighlight(tabId: number, mode: HighlightMode, phrase?: string): boolean;
  /**
   * Writes the links `filter` selects from the tab's ready audit to the system clipboard as CSV
   * (`seo-sidebar.spec.ts`, `LINKS_CSV_COLUMNS`), with `brokenOnly` only those the tab's link check
   * found `broken` (the panel's "Broken only"); answers how many rows, or `null` (nothing
   * written) without a ready audit, or when it is not the audit the panel shows (`audit`).
   */
  copyLinksCsv(tabId: number, audit: SeoAuditRef, filter: LinkFilter, brokenOnly: boolean): number | null;
  /**
   * Writes `url` to the system clipboard if the tab's ready audit is the one the panel shows
   * (`audit`) and lists it (`pageUrls`, parsed hrefs). For `currentPage` main uses the current
   * display address of that same ready audit. Otherwise returns false without writing.
   */
  copyUrl(tabId: number, audit: SeoAuditRef, url: SeoCopyUrlInput['url']): boolean;
  /**
   * Writes JSON-LD block `block` of the tab's ready audit to the system clipboard, if that audit is
   * the one the panel shows (`audit`): pretty-printed (`formatJson`) when it parsed, its text as kept
   * otherwise (`seo-schema.feature.md`). `false`, nothing written, for anything else.
   */
  copySchemaJson(tabId: number, audit: SeoAuditRef, block: number): boolean;
  /**
   * Measures the tab's page speed (`seo-speed.spec.ts`, `SPEED_STATUSES`): `ready` with the report of
   * exactly its current URL, `pending` while it cannot answer yet, `unavailable` with a reason (only
   * the active tab is measured; `no-tab` for an id that names no open tab). At most one collection
   * per tab runs, none sooner than `SPEED_MIN_INTERVAL_MS` after the last. Never rejects.
   */
  measureSpeed(tabId: number): Promise<SpeedResponse>;
  /**
   * Starts the accessibility check on the tab's page (`seo-compliance.feature.md`): only the active
   * tab showing a web page; `true` if a check is running now (one already running is not doubled),
   * `false` (a no-op) otherwise. Its state and results come with the tab's ready audit.
   */
  runAccessibility(tabId: number): boolean;
  /**
   * Writes one value of the tab's ready audit (`copyValueOf`, `command-palette.spec.ts`
   * `COPY_VALUE_KEYS`) to the system clipboard, if that audit is the one the chrome shows (`audit`)
   * and has that value; else `false`, nothing written (`command-palette.feature.md`).
   */
  copyValue(tabId: number, audit: SeoAuditRef, key: CopyValueKey): boolean;
}

/** Everything main hands to procedures. Optional so that a context without a service fails closed. */
export interface IpcServices {
  readonly browser?: BrowserService;
  readonly seo?: SeoService;
  /** The Content panel's notes and Copy as HTML (Phase 2.5 Task 3, `content-service.ts`). */
  readonly content?: ContentService;
  /** The JavaScript panel's served-HTML refetch (Phase 2.5 Task 2, `javascript-router.ts`). */
  readonly javascript?: JavascriptService;
  /** The SEO devtools drawer (Phase 2.5 Task 5, `devtools-service.ts`). */
  readonly devtools?: DevtoolsService;
  /** Browser polish (Phase 2.5 Task 6, `polish-services.ts`): find in page, history, settings. */
  readonly find?: FindService;
  /** The floating view's (`floating-view.feature.md`): find in page and the visible tab's permission request. */
  readonly floating?: FloatingService;
  readonly history?: HistoryService;
  readonly settings?: SettingsService;
  /** The link, sitemap and hreflang checks (Phase 2.5 Task 7, `checks-service.ts`). */
  readonly checks?: ChecksService;
  /** The update notice, setting and Show file (Phase 7 Task 5, `update-router.ts`). */
  readonly update?: UpdateService;
  /** The SERP overlay (Phase 3 Task 4, `serp-service.ts`): reading, outlines, pack updates and intent. */
  readonly serp?: SerpService;
  /** The agent panel (Phase 5 Task 6a, `agent-service.ts`). */
  readonly agent?: AgentService;
  /** Change intelligence: captures and their history (Phase 6 Task 3, `changes-service.ts`). */
  readonly changes?: ChangesService;
  /** Change intelligence: screenshots of the active tab and their gallery (Phase 6 Task 5, `changes-service.ts`). */
  readonly screenshots?: ScreenshotsService;
  /** Change intelligence: projects, their capture runs and their retention (Phase 6 Tasks 6–7, `projects-router.ts`). */
  readonly projects?: ProjectsService;
  /** The read-only DOM inspector of the active tab (Phase 6 Task 8, `inspector-router.ts`). */
  readonly inspector?: InspectorService;
  /** The account and its verified entitlements (Phase 4, `account-service.ts`). */
  readonly account?: AccountService;
  /** Telemetry consent and renderer errors (Phase 4 Task 7, `telemetry-service.ts`). */
  readonly telemetry?: TelemetryService;
  /** The read-only Search Console connection and read API (Phase 4 Task 8, `gsc-service.ts`). */
  readonly gsc?: GscIpcService;
  /** AI checks (Phase 9 Task 10, `ai-checks-service.ts`). */
  readonly aiChecks?: AiChecksService;
  /** Rankings: the rank table, series, comparison and CSV export (Phase 10 Task 5, `rankings-service.ts`). */
  readonly rankings?: RankingsService;
  /** SEO table exports as CSV (Phase 11 Task 1, `seo-export-service.ts`). */
  readonly seoExport?: SeoExportService;
  /** Tab overrides: CSS off, cookies off, geolocation (Phase 11 Task 6, `tab-overrides-router.ts`). */
  readonly tabOverrides?: TabOverridesService;
  /** Help, keyboard shortcuts and What's New (Phase 11 Task 11, `help-service.ts`). */
  readonly help?: HelpService;
  /** Data sources' keys: status, set and clear (Phase 12 Task 1, `data-sources-service.ts`). */
  readonly dataSources?: DataSourcesService;
  /** The site crawl: runs, pages, structure and CSV export (Phase 12 Task 7, `crawl-service.ts`). */
  readonly crawl?: CrawlIpcService;
  /** Location profiles and their tabs (Phase 12 Task 10b, `location-service.ts`). */
  readonly locations?: LocationService;
  /** The AI answers view: kept answers, its own run, retention and AI search settings (Phase 12 Task 9, `ai-answers-service.ts`). */
  readonly aiAnswers?: AiAnswersService;
}
