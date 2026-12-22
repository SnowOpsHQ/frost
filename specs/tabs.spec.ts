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
 * `apps/desktop/src/renderer/tab-label.ts`. Loaded tabs use bounded favicon previews when available.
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

/** The Chrome Row in keyboard and visual order (workspace-feedback.feature.md). */
export const CHROME_ROW = ['seo-toggle', 'projects-open', 'back', 'forward', 'reload', 'render-control', 'address', 'agent-toggle'] as const;
export type ChromeRowControl = (typeof CHROME_ROW)[number];

/**
 * The page's audit result at the address bar's end, between `address` and `agent-toggle` in DOM and Tab
 * order (`tabs.feature.md`, The audit result). Not in `CHROME_ROW`: it is there only while the active tab
 * has an audit summary.
 */
export const ADDRESS_AUDIT = 'address-audit' as const;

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

/** Page Header height, with --space-2 above and below the tabs. */
export const PAGE_HEADER_HEIGHT_PX = 40;

/** Independent rounded tabs with room on both sides for a keyboard focus ring. */
export const TAB_LAYOUT = {
  height: { token: '--h-chip', px: 28 },
  radius: { token: '--r-sm', px: 8 },
  focusRoom: 4,
  listStart: 4,
  listPadding: { token: '--space-1', px: 4 },
  firstTabInset: 8,
} as const;

/**
 * The track the tabs share: drawn on the page header, `inset` in from its top, foot and start, up to New
 * tab. Its fill lies between the header and a tab without a fill of its own.
 */
export const TAB_TRACK = { selector: ".page-header:not([data-mode='custom'])::before", inset: { token: '--space-1', px: 4 }, height: 32, fill: '--bg-hover', edge: '--divider' } as const;

/**
 * A tab's audit result folds with the tab (CSS px of `.tab-main`, the `tab` container): the number goes
 * under `number`, the mark under `mark`, so a narrow tab keeps its label. Main's minimum is 68 in a
 * background tab and 80 in the active one.
 */
export const TAB_AUDIT_MIN_WIDTH = { mark: 100, number: 120 } as const;

/**
 * The name's room (CSS px) a tab's audit result leaves whatever stands beside it: a location badge is as wide
 * as its label, so there the result gives way by the room left, the number first, then the mark.
 */
export const TAB_AUDIT_MIN_LABEL_PX = 32;

/**
 * The status bar's folds (CSS px of the chrome): under `labels` the SEO Devtools, Feedback and "Connected" labels
 * drop to their icons, under `words` the findings', the audit time's and the security's words. Each is what the
 * groups need unfolded (about 930 and 725px, a two-digit count and a dated audit included) plus 270px for the
 * Render Chip, which keeps what is still to do, a failure and the pin whole.
 */
export const STATUS_BAR_FOLD_PX = { labels: 1200, words: 1000 } as const;

/**
 * The page header's least width (CSS px): its padding (`TAB_LAYOUT.listStart` and `--space-1`), the
 * tablist at its least (`ACTIVE_TAB_MIN_WIDTH_PX` + 2 × `TAB_LAYOUT.listPadding`), the `--space-1` gap and
 * New tab (`--h-chip`): 170.
 * At most `PAGE_MIN_WIDTH`.
 */
export const PAGE_HEADER_LEAST_WIDTH_PX = 170;

/**
 * Narrowest a background (inactive) tab gets before the tablist scrolls sideways (CSS px). At 84px a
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
 * and host of a typical URL (`TYPICAL_ORIGIN`), beside the rest of the bar, which takes 139: its border
 * and start padding (5), the render control at its leading end with its label dropped (44,
 * `RENDER_CONTROL_SIZE` in `render-profile.spec.ts`), the hairline divider after it (1) with a gap on
 * either side (12), the security badge (16) with its gap (6), the audit result folded to its mark and
 * number (`ADDRESS_AUDIT_FOLDED_PX`) with its gap (6), and its end padding and border (5). The chrome row's
 * fixed part and this make `CHROME_ROW_MIN_FIT_PX`; the row has more at the window's minimum
 * (`CHROME_MIN_CONTENT_WIDTH_PX`). Below `CHROME_ROW_MIN_FIT_PX` (a tiled window) the address bar gives
 * way, on down to its own padding and border, before the tools.
 */
export const ADDRESS_MIN_WIDTH_PX = 295;

/** Room for the folded audit result (CSS px): its padding, the 8px mark, a gap and two digits. */
export const ADDRESS_AUDIT_FOLDED_PX = 44;

/**
 * The yardstick for "a typical URL's scheme and host" (`ADDRESS_MIN_WIDTH_PX`): 24 characters, 140px of
 * `--text-body`. Hosts with many wide letters run longer (`https://www.example.com` is 157px, 1px over);
 * the visual baseline's `http://visual.frost-e2e.net` (153px) fits too.
 */
export const TYPICAL_ORIGIN = 'https://en.wikipedia.org' as const;

/**
 * The address bar's widest (CSS px). It starts where the page starts and takes the row's room up to this.
 * The cap is kept on purpose: with the tabs gone from the row, it is what leaves a wide window free row to
 * drag by on macOS.
 */
export const ADDRESS_MAX_WIDTH_PX = 880;

/**
 * The chrome row's fixed part (CSS px), from the tokens: its padding (2 × `--space-4` = 24), six
 * `--h-control` tools (the SEO Sheet toggle, Projects, Back, Forward, Reload and the Agent Panel toggle:
 * 204), five `--space-1` gaps (one inside the panel buttons, two inside the page navigation and one on
 * either side of the address bar: 20), the `--space-6` between those two groups (24) and the one before the
 * Agent Panel toggle (24), which are the row's own draggable room however narrow it gets, and the
 * `--space-3` that ends the navigation (8). With `ADDRESS_MIN_WIDTH_PX` it is `CHROME_ROW_MIN_FIT_PX`.
 */
export const CHROME_ROW_FIXED_PX = 304;

/** The row's width at which the address bar is down to `ADDRESS_MIN_WIDTH_PX` (CSS px): below it, it gives way. */
export const CHROME_ROW_MIN_FIT_PX = CHROME_ROW_FIXED_PX + ADDRESS_MIN_WIDTH_PX;

/**
 * The window's minimum content width (CSS px; the window's minimum size adds its frame, and tiling
 * window managers may ignore it). It guards the narrow window's layout (the narrow window's SEO sheet,
 * `NARROW_WINDOW` in `workspace-layout.spec.ts`, is derived from it), which the move of the tabs to the
 * page header kept: the chrome row needs `CHROME_ROW_MIN_FIT_PX` (599) to give the address bar
 * `ADDRESS_MIN_WIDTH_PX`, and has 360px for it here. It was 626 before the Settings button joined the
 * row, and 588 before the AI agent's toggle did; until the tabs moved it was exactly the row with the
 * active tab at its minimum beside the address bar's.
 */
export const CHROME_MIN_CONTENT_WIDTH_PX = 664;
