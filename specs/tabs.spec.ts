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
 * order, which is also the Tab order, the navigation tools, the tablist, the new-tab button right after
 * it (it follows the last tab, and stays at the tablist's end once the tablist scrolls: it is the
 * tablist's sibling, never inside it, since a `tablist` holds only `tab`s and a scroller would scroll
 * it away), the address bar, the toolbar's toggles, the AI agent's (its panel
 * opens at the window's right edge, near it; `agent-panel.feature.md`, Toggle) and, last, the Settings button
 * (`SETTINGS_BUTTON`, `account-settings.spec.ts`). Each entry is the control's
 * `data-testid`; the tablist contributes only its active tab to the Tab order (roving tabindex), and a
 * disabled tool (Back or Forward with nowhere to go, Reload on an empty tab) is skipped. The canvas
 * also draws an "Ask frost" button, a score on the SEO sidebar toggle and a "More tabs" menu: none of
 * them is part of merging the rows, so none is here yet. New tab followed the address bar until the
 * second polish round.
 */
export const CHROME_ROW = ['back', 'forward', 'reload', 'tab-strip', 'new-tab', 'address', 'seo-toggle', 'render-profile-toggle', 'agent-toggle', 'settings-open'] as const;
export type ChromeRowControl = (typeof CHROME_ROW)[number];

/**
 * The page header (the Browser-menu plan, D1–D2): the header on the page's own sheet that the tab
 * strip moves to, holding, in this DOM order (also the Tab order), the tablist, the new-tab button
 * right after it (its sibling, never inside it, as in the chrome row) and the render control at its
 * end. Each entry is the control's `data-testid`, today's ids: the render control is the existing
 * render-profile toggle until it is replaced (`RENDER_CONTROL_TEST_IDS.control`). The three leave
 * `CHROME_ROW` when the header is built.
 */
export const PAGE_HEADER = ['tab-strip', 'new-tab', 'render-profile-toggle'] as const;
export type PageHeaderControl = (typeof PAGE_HEADER)[number];

/** The chrome row's height in CSS px: Signal's `--h-chrome` (`design-tokens.spec.ts`). */
export const CHROME_ROW_HEIGHT_PX = 56;

/**
 * Narrowest a background (inactive) tab gets before the tablist scrolls sideways (CSS px). frost draws
 * no favicons, so a glyph-only tab (the canvas's 34px) could not be told from its neighbours: at 84px a
 * background tab, which shows no × until hovered, keeps its glyph and the first few characters of its
 * label.
 */
export const TAB_MIN_WIDTH_PX = 84;

/**
 * Narrowest the active tab gets at or above the window's minimum (CSS px): its glyph, its × and a
 * readable label between them: 56px of label (the tab's padding, glyph, gaps and × take 66), the whole
 * of `NEW_TAB_LABEL` (52px) or about eight characters of a title. So a tab alone in a narrow window
 * keeps a title (at 84px the active tab, its × shown, had 14px: "C.."). With many tabs the background ones shrink on to `TAB_MIN_WIDTH_PX` and then the
 * tablist scrolls, as browsers keep the active tab wider than the rest. Below the window's minimum (a
 * tiled window) it gives way to `TAB_MIN_WIDTH_PX` before the address bar goes under
 * `ADDRESS_MIN_WIDTH_PX`.
 */
export const ACTIVE_TAB_MIN_WIDTH_PX = 122;

/**
 * Narrowest the address bar gets at or above the window's minimum, however many tabs are open (CSS
 * px): room, beside the security badge (its padding, border, badge and gap take 46), for 156px of text,
 * the scheme and host of a typical URL (`TYPICAL_ORIGIN`). It was 240 until the second polish round,
 * which left the one tab of a narrow window at 84px; 38px went to that tab (`ACTIVE_TAB_MIN_WIDTH_PX`).
 * The tablist gives way first: its tabs shrink, then it scrolls. Below the window's minimum (a tiled
 * window) the active tab gives way to `TAB_MIN_WIDTH_PX`, and then the address bar on down to its own
 * padding, before the tools.
 */
export const ADDRESS_MIN_WIDTH_PX = 202;

/**
 * The yardstick for "a typical URL's scheme and host" (`ADDRESS_MIN_WIDTH_PX`): 24 characters, 140px of
 * `--text-body`. Hosts with many wide letters run longer (`https://www.example.com` is 157px, 1px over);
 * the visual baseline's `http://visual.frost-e2e.net` (153px) fits too.
 */
export const TYPICAL_ORIGIN = 'https://en.wikipedia.org' as const;

/**
 * The address bar's preferred width (CSS px): it keeps this while the tabs shrink and then scroll, and
 * gives way (down to `ADDRESS_MIN_WIDTH_PX`) only once the tablist is down to the active tab, whole, at
 * `ACTIVE_TAB_MIN_WIDTH_PX`.
 */
export const ADDRESS_BASIS_PX = 360;

/**
 * The window's minimum content width (CSS px; the window's minimum size adds its frame, and tiling
 * window managers may ignore it): what the chrome row
 * needs to fit whole, from the tokens: its padding (2 × `--space-4` = 24), eight `--h-control` tools
 * (Back, Forward, Reload, New tab, the SEO, render-profile and AI agent toggles and Settings: 272), nine
 * `--space-1` gaps (36), the active tab with its ring room (`ACTIVE_TAB_MIN_WIDTH_PX` + 2 × `--space-1` =
 * 130) and `ADDRESS_MIN_WIDTH_PX` (202). It was 626 before the Settings button joined the row, and 588
 * before the AI agent's toggle did; the second polish round kept it (the narrow window's SEO sheet,
 * `NARROW_WINDOW` in `workspace-layout.spec.ts`, is derived from it), moving 38px from the address
 * bar's minimum to the tab's and taking 6px from their gaps.
 */
export const CHROME_MIN_CONTENT_WIDTH_PX = 664;
