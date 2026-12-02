/**
 * Tab constants (Phase 1 Task 2; acceptance: `tabs.feature.md`). Plain values with no imports, so
 * the chrome renderer can use them without bundling Zod (whose eval probe the app's strict Trusted
 * Types CSP blocks; e2e `boots-under-strict-csp-without-violations`). The schemas that use them
 * are in `browser.spec.ts`, which re-exports this module.
 */

/**
 * Most tabs the window holds at once (`tabs.feature.md`, `max-tabs-enforced`). A new-tab request
 * at the limit is refused (no tab is opened) and raises the `tab-limit` notice.
 */
export const MAX_TABS = 50;

/**
 * A tab's strip label is its page title (trimmed), else its URL's host (with port), else
 * `NEW_TAB_LABEL` (an empty tab, or a URL without a host). Implemented by `tabLabel` in
 * `apps/desktop/src/renderer/tab-label.ts`. Labels never show a favicon: the chrome fetches no
 * page-supplied images (the strip shows a frost-drawn glyph or the loading indicator instead).
 */
export const NEW_TAB_LABEL = 'New Tab' as const;

/**
 * Status-bar notices main raises for things the user asked for but did not get: the tab limit
 * (Task 2) and a cancelled download (Task 3, `browse-guard.feature.md`). The chrome shows
 * `NOTICE_MESSAGES[kind]` for `NOTICE_DISPLAY_MS` after a notice with a new `seq` arrives.
 */
export const NOTICE_KINDS = ['tab-limit', 'download-blocked'] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];
export const NOTICE_MESSAGES: Readonly<Record<NoticeKind, string>> = {
  'tab-limit': `Tab limit reached: at most ${MAX_TABS} tabs can be open`,
  'download-blocked': 'Downloads aren\u2019t supported yet',
};

/**
 * Status-bar text while the **active** tab's page is unresponsive (`TabState.unresponsive`, Task 3):
 * shown for as long as it lasts (not a timed notice), and gone once the page responds again, its
 * renderer is gone, or another tab is shown.
 */
export const UNRESPONSIVE_STATUS = 'This page isn\u2019t responding' as const;
export const NOTICE_DISPLAY_MS = 6_000;

/** Number keys of the tab-switching shortcuts: Cmd/Ctrl+1…8 select that tab, 9 the last tab. */
export const TAB_SHORTCUT_COUNT = 9;

/**
 * Tab shortcuts main reserves (`tabs.feature.md`, Keyboard shortcuts). `Mod` is Cmd on macOS and
 * Ctrl elsewhere; `Ctrl` is Control everywhere; `mac:` entries exist only on macOS. They are menu
 * accelerators (when the chrome or nothing has focus) **and** are taken from every tab's and the
 * chrome's WebContents in `before-input-event`, before the page sees the key, so a page cannot
 * block them; the key is then consumed (`preventDefault`, which also stops the menu accelerator),
 * so one press runs its command once. `Mod+1`…`Mod+8` select that tab, `Mod+9` the last one.
 * The page commands' reserved keys (reload, back / forward, zoom) are `RESERVED_PAGE_SHORTCUTS` in
 * `page-commands.spec.ts`.
 */
export const RESERVED_TAB_SHORTCUTS = {
  'new-tab': ['Mod+T'],
  'close-tab': ['Mod+W'],
  'focus-address-bar': ['Mod+L'],
  'select-tab': ['Mod+1', 'Mod+2', 'Mod+3', 'Mod+4', 'Mod+5', 'Mod+6', 'Mod+7', 'Mod+8'],
  'select-last-tab': ['Mod+9'],
  'next-tab': ['Ctrl+Tab', 'mac:Mod+Shift+]'],
  'previous-tab': ['Ctrl+Shift+Tab', 'mac:Mod+Shift+['],
  // The command palette (Phase 2.5 Task 4, `command-palette.spec.ts`): opens or closes it.
  'command-palette': ['Mod+K'],
  // Browser polish (Phase 2.5 Task 6, `browser-polish.spec.ts`): the active tab's find bar, and
  // Reopen Closed Tab.
  'find-in-page': ['Mod+F'],
  'reopen-closed-tab': ['Mod+Shift+T'],
} as const;
export type TabCommand = keyof typeof RESERVED_TAB_SHORTCUTS;

/**
 * The chrome row (`tabs.feature.md`, The chrome row): one `--h-chrome` (56px) row holding, in this DOM
 * order, which is also the Tab order, the navigation tools, the render control (at the address bar's
 * leading end, inside its box: `RENDER_CONTROL_TEST_IDS.control`, `render-profile.spec.ts`), the address
 * bar's input, the SEO sidebar's toggle, the AI agent's (its panel opens at the window's right edge, near
 * it; `agent-panel.feature.md`, Toggle) and, last, the Settings button (`SETTINGS_BUTTON`,
 * `account-settings.spec.ts`). Each entry is the control's `data-testid`; a disabled tool (Back or
 * Forward with nowhere to go, Reload on an empty tab) is skipped. The tab strip and New tab left it for
 * the page header (`PAGE_HEADER`) in the Browser-menu plan (layout 1A); the render control went there
 * with them and came back, into the address bar, in lane L5 (the owner's ask: a clean tab strip). New
 * tab followed the address bar until the second polish round. The canvas also draws an "Ask frost"
 * button and a score on the SEO sidebar toggle: neither is here yet.
 */
export const CHROME_ROW = ['back', 'forward', 'reload', 'render-control', 'address', 'seo-toggle', 'agent-toggle', 'settings-open'] as const;
export type ChromeRowControl = (typeof CHROME_ROW)[number];

/**
 * The page header (`tabs.feature.md`, The page header; the Browser-menu plan, D1–D2, as lane L5 revised
 * it): the `PAGE_HEADER_HEIGHT_PX` header at the top of the page's own sheet, holding, in this DOM order
 * (also the Tab order), the tablist (it contributes only its active tab to the Tab order: roving
 * tabindex) and the new-tab button after it (its sibling, never inside it: a `tablist` holds only
 * `tab`s, and a scroller would scroll it away), and nothing else. The tablist takes all the header's
 * width New tab does not, so New tab sits at the header's end however many tabs there are. Each entry is
 * the control's `data-testid`.
 */
export const PAGE_HEADER = ['tab-strip', 'new-tab'] as const;
export type PageHeaderControl = (typeof PAGE_HEADER)[number];

/** The chrome row's height in CSS px: Signal's `--h-chrome` (`design-tokens.spec.ts`). */
export const CHROME_ROW_HEIGHT_PX = 56;

/**
 * The page header's height in CSS px: `--space-2` over the `FOLDER_TAB.height` (34px) tabs, whose feet are
 * the header's foot (the page frame's top edge). The tablist reaches `PAGE_FRAME.lip` below the header
 * (`workspace-layout.spec.ts`), over the frame's lip, so a focused tab's 4px ring is drawn whole.
 */
export const PAGE_HEADER_HEIGHT_PX = 40;

/**
 * The folder tabs (`tabs.feature.md`, The page header; the owner's option A of the attached-tabs
 * mockups): every tab is `height` high, its foot on the header's foot, its top corners `radius`, its foot
 * square. The active tab and the page frame (`PAGE_FRAME`, `workspace-layout.spec.ts`) are one surface
 * with one outline: the tab is `--bg-surface` with the frame's edge (`PAGE_FRAME.edgeProperty`) round its
 * top and sides, covers the frame's edge under its foot, and a concave `flare` (a quarter circle of that
 * radius) on either side of its foot carries the line round onto the frame's top edge. A 2px `--accent`
 * line along its top edge marks it (`TAB_STRIP`). The header starts the tablist `listStart` in from the
 * page sheet's edge, at the frame's top-left corner's end (`PAGE_SHEET_INSET` + `PAGE_CARD_RADIUS`), and
 * the tablist keeps `listPadding` inside each end (also its scroll padding), the flare and room to
 * spare: the first tab starts `firstTabInset` in, so its flare ends on the frame's straight top edge,
 * and a tab scrolled into view at either end keeps its flares and its ring in the tablist.
 */
export const FOLDER_TAB = {
  height: { token: '--h-control', px: 34 },
  radius: { token: '--r-sm', px: 8 },
  flare: { token: '--r-sm', px: 8 },
  listStart: 16,
  listPadding: { token: '--space-4', px: 12 },
  firstTabInset: 28,
  activeLine: 2,
} as const;

/**
 * The page header's least width (CSS px): its padding (`FOLDER_TAB.listStart` and `--space-1`), the
 * tablist at its least (`ACTIVE_TAB_MIN_WIDTH_PX` + 2 × `FOLDER_TAB.listPadding`), the `--space-1` gap and
 * New tab (`--h-chip`): 198 (170 while the tabs were pills with 4px of ring room at the tablist's ends).
 * At most `PAGE_MIN_WIDTH`.
 */
export const PAGE_HEADER_LEAST_WIDTH_PX = 198;

/**
 * Narrowest a background (inactive) tab gets before the tablist scrolls sideways (CSS px). frost draws
 * no favicons, so a glyph-only tab (the canvas's 34px) could not be told from its neighbours: at 84px a
 * background tab, which shows no × until hovered, keeps its glyph and the first few characters of its
 * label.
 */
export const TAB_MIN_WIDTH_PX = 84;

/**
 * Narrowest the active tab gets (CSS px): its glyph, its × and a readable label between them: 56px of
 * label (the tab's padding, glyph, gaps and × take 66), the whole of `NEW_TAB_LABEL` (52px) or about
 * eight characters of a title. So a tab alone in the narrowest page sheet keeps a title. With many tabs
 * the background ones shrink on to `TAB_MIN_WIDTH_PX` and then the tablist scrolls, as browsers keep the
 * active tab wider than the rest. The page header holds it, its ring room and New tab at the page
 * sheet's minimum (`PAGE_MIN_WIDTH`, `seo-sidebar.spec.ts`).
 */
export const ACTIVE_TAB_MIN_WIDTH_PX = 122;

/**
 * The address bar's width at the window's minimum and above (CSS px): room for 156px of text, the scheme
 * and host of a typical URL (`TYPICAL_ORIGIN`), beside the rest of the bar, which takes 96: its border
 * and start padding (5), the render control at its leading end with its label dropped (44,
 * `RENDER_CONTROL_SIZE` in `render-profile.spec.ts`), the hairline divider after it (1) with a gap on
 * either side (12), the security badge (16) with its gap (6), and its end padding and border (12). It was
 * 202 (46 beside the text) while the render control was in the page header. The chrome row's fixed part
 * and this make `CHROME_ROW_MIN_FIT_PX`; the row has more at the window's minimum
 * (`CHROME_MIN_CONTENT_WIDTH_PX`). Below `CHROME_ROW_MIN_FIT_PX` (a tiled window) the address bar gives
 * way, on down to its own padding and border, before the tools.
 */
export const ADDRESS_MIN_WIDTH_PX = 252;

/**
 * The yardstick for "a typical URL's scheme and host" (`ADDRESS_MIN_WIDTH_PX`): 24 characters, 140px of
 * `--text-body`. Hosts with many wide letters run longer (`https://www.example.com` is 157px, 1px over);
 * the visual baseline's `http://visual.frost-e2e.net` (153px) fits too.
 */
export const TYPICAL_ORIGIN = 'https://en.wikipedia.org' as const;

/**
 * The address bar's widest (CSS px): it is the row's only item that shrinks, centred in the room
 * between the navigation tools and the toggles (auto inline margins). The cap is kept on purpose: with
 * the tabs gone from the row, it is what leaves a wide window free row to drag by on macOS.
 */
export const ADDRESS_MAX_WIDTH_PX = 720;

/**
 * The chrome row's fixed part (CSS px), from the tokens: its padding (2 × `--space-4` = 24), six
 * `--h-control` tools (Back, Forward, Reload, the SEO sidebar and AI agent toggles, Settings: 204), six
 * `--space-1` gaps (two inside the navigation group, two inside the toggle group and one on either side
 * of the address bar: 24) and the `--space-6` margins that end the navigation group and start the toggle
 * group (48), the row's own draggable room however narrow it gets. With `ADDRESS_MIN_WIDTH_PX` it is
 * `CHROME_ROW_MIN_FIT_PX`.
 */
export const CHROME_ROW_FIXED_PX = 300;

/** The row's width at which the address bar is down to `ADDRESS_MIN_WIDTH_PX` (CSS px): below it, it gives way. */
export const CHROME_ROW_MIN_FIT_PX = CHROME_ROW_FIXED_PX + ADDRESS_MIN_WIDTH_PX;

/**
 * The window's minimum content width (CSS px; the window's minimum size adds its frame, and tiling
 * window managers may ignore it). It guards the narrow window's layout (the narrow window's SEO sheet,
 * `NARROW_WINDOW` in `workspace-layout.spec.ts`, is derived from it), which the move of the tabs to the
 * page header kept: the chrome row needs `CHROME_ROW_MIN_FIT_PX` (552) to give the address bar
 * `ADDRESS_MIN_WIDTH_PX`, and has 364px for it here. It was 626 before the Settings button joined the
 * row, and 588 before the AI agent's toggle did; until the tabs moved it was exactly the row with the
 * active tab at its minimum beside the address bar's.
 */
export const CHROME_MIN_CONTENT_WIDTH_PX = 664;
