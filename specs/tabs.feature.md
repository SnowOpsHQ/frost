# Feature: tabs

Spec: `specs/tabs.spec.ts` (`MAX_TABS`, `NEW_TAB_LABEL`, `NOTICE_MESSAGES`, `NOTICE_DISPLAY_MS`,
`TAB_SHORTCUT_COUNT`, `RESERVED_TAB_SHORTCUTS`, `CHROME_ROW`, `CHROME_ROW_HEIGHT_PX`, `TAB_MIN_WIDTH_PX`,
`ACTIVE_TAB_MIN_WIDTH_PX`, `ADDRESS_BASIS_PX`, `TYPICAL_ORIGIN`, `ADDRESS_MIN_WIDTH_PX`, `CHROME_MIN_CONTENT_WIDTH_PX`; Zod-free so the chrome can import it),
`specs/title-bar.spec.ts` (`TRAFFIC_LIGHT_POSITION`, `TRAFFIC_LIGHTS_ZONE_PX`, `CAPTION_BUTTONS_WIDTH_PX`,
`WINDOW_DRAG_STRIP_PX`, `TITLE_BAR_OVERLAY_HEIGHT_PX`, `TITLE_BAR_OVERLAY_COLOURS`, `chromeRowInset`,
`titleBarWindowOptions`) and `specs/browser.spec.ts`
(`TabIdInputSchema`, `BrowserStateSchema.focusAddressBarSeq` / `.notice`, `NoticeSchema`).
Builds on `browser-chrome.feature.md` (one tab, its view, the controller).
Phase 1 Task 2. Each scenario maps to one named test.

## Behaviour
- The **tab strip** is the tablist in the chrome row (below): one tab per open tab, in order. Each
  tab shows a glyph or the loading indicator, its label and a × (close) button. The "+" (new tab)
  button follows the tabs, as in a browser's strip: right after the last tab while they fit, and at
  the tablist's end, always in view, once the tablist scrolls.
  - **Decision (second polish round): "+" is the tablist's next sibling, not inside its scroller.**
    Inside, it would be a `tablist` child that is not a `tab` (the role holds only tabs), and it would
    scroll out of view with the tabs unless made sticky over them. As the sibling it sits right after
    the last tab whenever the tabs fit (the tablist is as wide as its tabs), at its end when they
    scroll, and it is never covered. Its keyboard place follows: the Tab order is the DOM order
    (`CHROME_ROW`), so New tab now comes after the active tab and before the address bar, where it is
    seen; keeping it after the address bar with CSS `order` would make focus jump back across the
    row. Its label ("New tab"), its tooltip and Mod+T are unchanged.
- **Accessible structure:** a `tablist` of `tab` elements (roving tabindex: only the active tab is
  in the Tab order). Each tab's × is a sibling of the `tab` element, never inside it (a `tab`'s
  children are presentational), and is a mouse affordance only (`aria-hidden`, never focused); the
  keyboard closes a tab with Delete on the focused tab or Cmd/Ctrl+W. In the tablist,
  Left/Right move focus to the previous/next tab (wrapping), Home/End to the first/last; Enter or
  Space activates the focused tab.
- **Middle-click** on a tab closes it.
- **The chrome row** (`CHROME_ROW`): the tab strip and the toolbar are one row, `CHROME_ROW_HEIGHT_PX`
  (Signal's `--h-chrome`) high, that never wraps or grows. In DOM order: the navigation tools (Back,
  Forward, Reload ⇄ Stop), the tablist, the new-tab button (the tablist's next sibling, never inside it:
  a `tablist` holds only `tab`s), the address bar, the SEO sidebar toggle, the render-profile
  toggle, the AI agent's toggle (`agent-panel.feature.md`, Toggle: over the right edge where its panel
  opens) and the Settings button (`account-settings.feature.md`, Opening: the row's last control, at its
  right end); the loading line runs along the row's foot. The permission prompt, the render-profile editor
  bar, the find bar and the update notice stay bands under the row.
  - **Width, in this order** (measured on the row's own width, so a window narrower than it asked
    for gets the same order): the tools never shrink (each stays an `--h-control` circle). With room
    to spare the address bar takes it. As tabs are added or the row narrows:
    1. the tabs shrink, the background ones down to `TAB_MIN_WIDTH_PX` and the active one down to
       `ACTIVE_TAB_MIN_WIDTH_PX`, while the address bar keeps `ADDRESS_BASIS_PX`;
    2. then the tablist scrolls sideways (no scrollbar), the address bar still at `ADDRESS_BASIS_PX`;
    3. only once the tablist is down to the active tab, whole (`ACTIVE_TAB_MIN_WIDTH_PX` and its
       focus-ring padding), in a narrow window, does the address bar give way: to `ADDRESS_MIN_WIDTH_PX`
       at the window's minimum (`CHROME_MIN_CONTENT_WIDTH_PX`). There the tab keeps a readable label
       (56px: `NEW_TAB_LABEL` whole, or about eight characters of a title) and the address bar 156px of
       text, the scheme and host of a typical URL (`TYPICAL_ORIGIN`);
    4. below that minimum, which a tiling window manager may impose (see Minimum window width), the
       active tab gives way first, down to `TAB_MIN_WIDTH_PX`, and then the address bar, on down to its
       own padding and border (24px), so the tools and one whole tab stay whole down to
       `CHROME_MIN_CONTENT_WIDTH_PX − ACTIVE_TAB_MIN_WIDTH_PX + TAB_MIN_WIDTH_PX − ADDRESS_MIN_WIDTH_PX`
       + 24 (448px, as before). Narrower still, the row clips from its right end (the Settings button
       first).
    No tab is squeezed under its minimum: the tablist's ends clip the tabs scrolled past them. New tab,
    the tablist's next sibling, never scrolls with it.
    - **Decision (second polish round): the active tab, not every tab, keeps a readable width.** At
      the window's minimum the row has 332px for the tablist and the address bar. They had 92 and 240:
      the one tab, its × shown, kept 14px of label ("C.."). Now 130 and 202: the tab keeps 56px of
      label and the address bar 156px of text, and the window's minimum is unchanged. Measured in
      `--text-body`, `NEW_TAB_LABEL` is 52px (weight 500) and a typical scheme and host 140–157px, which
      the old spacing could not fit in 332px together: the tab's label sits `--space-1` (was
      `--space-3`) from its ×, and the address bar's text `--space-2` (was `--space-3`) from its badge,
      at every width. Rejected: a larger minimum for every tab (many tabs would scroll sooner at
      every width, and a background tab hides its × so it already has 44px of label at 84px); a
      shrinking address basis (the address bar would give way while tabs still had room to scroll); a
      wider window minimum (every guard that pins 664 would move, and the narrow window's SEO sheet
      with it, for a gain a 38px shift and 6px of gaps already give). Like a browser's strip, the active tab stays wider than background tabs when many are
      open.
  - **A focused tab is shown whole:** whenever a tab takes focus (the tablist's keys, Tab or Shift+Tab,
    a click, Delete's neighbour), and again once a Delete's closed tab is gone from the strip, the
    focused tab's whole pill, its × included, is scrolled into view with the tablist's
    scroll padding; so is the active tab whenever it changes. A tab opened or closed in the
    background leaves the strip where the user scrolled it. When the tablist narrows (the window or
    the row resized) and that cuts an active tab that was whole in view, it is scrolled back in whole;
    one the user had scrolled out of view stays where it was.
  - **Never scrolled itself:** the row clips what does not fit (`overflow: clip`), so focusing a
    control cannot scroll the row and move Back off the window's edge.
  - **Minimum window width:** the window asks for content at least `CHROME_MIN_CONTENT_WIDTH_PX` wide,
    plus on macOS and Windows the room the row gives the window controls (`chromeRowInset`, below)
    (its minimum size is that plus the frame's width, so it counts the page and not the frame): exactly
    the row's padding, its tools, the active tab at `ACTIVE_TAB_MIN_WIDTH_PX` with its ring room and
    `ADDRESS_MIN_WIDTH_PX`, so at or above it the row fits whole and shows a readable tab. It is a hint:
    a floating window's manager keeps a user's resize at or above it, but tiling window managers
    (Hyprland, sway, i3) ignore it for tiled windows, and Electron does not clamp a program's own
    `setContentSize`; below it the active tab and then the address bar give way (Width, step 4). frost saves and restores no window size and never sizes its
    window below the minimum.
  - **Focus ring:** the tablist keeps `--space-1` of room around its tabs, also as scroll padding, so a
    focused tab's `--focus-ring` (4px) is drawn whole inside the scrolling tablist, at either end too.
  - **The row is the window's title bar** (`title-bar.spec.ts`; reverses the earlier "window controls
    and dragging stay the OS's", on the user's request): on macOS and Windows the window draws no title
    bar strip of its own above the row, and the OS's window controls are drawn over the row's ends.
    - **macOS:** `titleBarStyle: 'hidden'` keeps the traffic lights, placed at `TRAFFIC_LIGHT_POSITION`
      so they sit vertically centred in the row; Back starts right of their zone
      (`TRAFFIC_LIGHTS_ZONE_PX`, as much room after the lights as before them). In native fullscreen,
      where the lights are gone, the row starts at its `--space-4` again.
    - **Windows:** `titleBarStyle: 'hidden'` with a title bar overlay: the minimise, maximise and close
      buttons are drawn over the row's right end, `TITLE_BAR_OVERLAY_HEIGHT_PX` (the row's height) high,
      in the row's own colours (`TITLE_BAR_OVERLAY_COLOURS`: the row's `--bg-window` behind and the
      tools' `--text-muted` for the symbols, light or dark as the OS theme is, which main follows on
      `nativeTheme`'s `updated`). The row's last tool ends `WINDOW_DRAG_STRIP_PX` left of the buttons
      (`CAPTION_BUTTONS_WIDTH_PX` wide). In fullscreen Windows hides the buttons but the overlay still
      reports their room (Electron 45), so the row keeps its end inset; frost's window is fullscreen on
      Windows only while a page is (HTML fullscreen), and then the page covers the row.
    - **Linux:** unchanged: the window keeps its native frame and title bar (no `frame`, `titleBarStyle`
      or `titleBarOverlay`); tiling window managers such as Hyprland draw none at all.
    - Never `frame: false`. The window's `title` stays `frost` for the taskbar, the Dock and Mission
      Control; on macOS and Windows it is no longer drawn. On Windows the menu bar goes with the title
      bar (Window, above): its accelerators keep working, Alt no longer shows it.
    - **Insets come from the overlay, not from the platform:** the window turns on Chromium's Window
      Controls Overlay (Electron's `titleBarOverlay`) on macOS and Windows, and the row pads itself by
      its CSS variables: the start by `env(titlebar-area-x)` (the traffic lights' zone) where that is
      more than `--space-4`, the end by the window's width less `env(titlebar-area-x)` and
      `env(titlebar-area-width)` (the caption buttons) plus the drag strip. They follow resizing and
      macOS fullscreen, and are absent on Linux, where the row keeps `--space-4` at both ends. The width rules above hold on the row's content box (`100cqw`),
      so the shrink order is the same with the insets in place.
    - **Dragging:** the row is the window's drag area (`app-region: drag`): its free space above and
      below the 34px controls, the traffic lights' zone, the tablist's padding and the gaps between
      tabs, and the strip beside the caption buttons. Every control in it is `no-drag`: each child of
      the row but the tablist and the loading line (the navigation group, New tab, the address bar,
      the toggles and any tool added later), and each tab (its × included). No rule outside the chrome
      row's sets `app-region`. On Linux, with its native frame, the drag area does nothing.
    - **Only the chrome drags, never a page:** without a native title bar Electron takes drag regions
      from every view of the window, a tab's page view included, and has no switch per view. So on
      macOS and Windows (`rowIsTitleBar`) each tab view's document gets `PAGE_NO_DRAG_CSS` as a user
      style sheet on every main-frame navigation (`createTabView`): a page's own `app-region: drag`
      (or `window-drag`), `!important` or not, in a shadow tree or on a pseudo-element with a box
      (`PAGE_NO_DRAG_SELECTORS`), resolves to none, so the page sends no region at all. On Linux,
      where the native frame makes Electron ignore every region, nothing is inserted. The selectors also
      name the built-in controls' parts a page can style (`PAGE_NO_DRAG_CONTROL_PARTS`, such as
      `::-webkit-slider-thumb`). Known limit: a box-making pseudo-element or a control part a later
      Chromium adds is not covered until it is listed (Electron has no switch; a page that drags from
      one only loses its own clicks there). No rule names `::first-letter`: one on every block would
      split its text.
    - **Minimum window width** with the controls: `CHROME_MIN_CONTENT_WIDTH_PX` plus
      `chromeRowInset(platform)`, the room the row gives the window controls (0 on Linux).
- **Keyboard contract of the chrome row.** Nothing a keyboard user could do with two rows is lost:
  - **Tab order** follows `CHROME_ROW`: Back, Forward, Reload (each only while enabled), the active
    tab (the tablist's one Tab stop), New tab, the address bar, the SEO sidebar toggle, the
    render-profile toggle, the AI agent's toggle, the Settings button; Shift+Tab walks it back (from
    New tab to the active tab). With two rows the tab strip came first and the address bar after the
    navigation tools; until the second polish round New tab came after the address bar.
  - **In the tablist** (as above): Left/Right to the previous/next tab, wrapping; Home/End to the
    first/last; Enter or Space activates the focused tab (moving focus never activates); Delete closes
    the focused tab and focus stays in the strip, on the neighbour that remains (right, else left),
    even when the closed tab was the active one: the chrome asks main to keep focus where it is
    (`browser.closeTab`'s `keepFocus`), so neither the neighbour's page nor the address bar takes it,
    and the next arrow key still moves within the strip. Mod+W, the × and middle-click close as
    before: the new active tab's page, or the address bar for an empty tab, takes focus. The × stays
    a mouse affordance.
  - **Address bar:** unchanged (`address-bar.feature.md`, `browser-chrome.feature.md`): focus selects
    everything; Enter navigates and moves focus to the page; Escape reverts the draft and keeps focus
    with the text selected; blur reverts.
  - **Shortcuts:** every reserved shortcut keeps working from the chrome and from the page
    (`RESERVED_TAB_SHORTCUTS`, `page-commands.feature.md`): Mod+L focuses the address bar, Mod+T opens a
    tab, Mod+W closes the active one, Mod+1…8 and Mod+9 select, Ctrl+Tab / Ctrl+Shift+Tab (and
    Cmd+Shift+] / Cmd+Shift+[ on macOS) step, Mod+Shift+T reopens; Mod+Shift+S toggles the SEO sidebar.
  - **Not added:** the canvas's further keys (Enter on the active tab or a click on it opening the
    address in its place, Escape returning focus to the tab, a "More tabs" menu) are new behaviour, not
    part of merging the rows.
- **Labels:** `tabLabel(tab)` (`renderer/tab-label.ts`): the page title, else the URL's host,
  else `NEW_TAB_LABEL`. Long labels are truncated by CSS (ellipsis); the full label is the tab's
  tooltip (`title`).
  **No favicons:** the chrome never fetches page-supplied images (a favicon is attacker-chosen
  content rendered in the trusted chrome); a frost-drawn glyph stands in for it.
- **New tab** ("+", Cmd/Ctrl+T): appends an empty tab at the end of the strip, activates it and
  focuses the address bar.
- **Close tab** (the tab's ×, Cmd/Ctrl+W for the active tab): the tab's view is detached from the
  window and its WebContents closed (`webContents.close()`), so nothing leaks. Closing the active
  tab activates its right neighbour, else its left one; closing another tab keeps the active one.
- **Last tab:** closing the only tab leaves one fresh empty tab (a new id); the window stays open.
- **A page closing itself** (`window.close()`, its WebContents destroyed) closes its tab by the same
  rules: a background tab disappears and the active tab stays; the only tab is replaced by a fresh
  empty one.
- **Switching** (click a tab, Cmd/Ctrl+1…8 = that tab, Cmd/Ctrl+9 = the last tab, Ctrl+Tab /
  Ctrl+Shift+Tab = next/previous tab, wrapping, also Cmd+Shift+] / Cmd+Shift+[ on macOS): exactly one
  view is shown — only the active tab's view is attached to the window's `contentView` (an empty
  tab has none). Every tab keeps its own URL, title, back/forward history and loading state.
  Switching to a page focuses the page; switching to an empty tab focuses the address bar.
- **Cmd/Ctrl+L** focuses (and selects) the address bar.
- Main focuses chrome inputs only through state: `focusAddressBarSeq` increases by one per focus
  request and the chrome focuses the address bar when the value it last saw changes. There is no
  push channel.
- **Keyboard shortcuts** (`RESERVED_TAB_SHORTCUTS`) are handled in main, never by renderer key
  hooks: application-menu accelerators, plus a `before-input-event` handler on every tab's
  WebContents and on the chrome's, which takes a reserved shortcut before the page sees it (a page
  that `preventDefault`s every keydown cannot block it), runs the command once and consumes the key
  (`preventDefault`, which also suppresses the menu accelerator, so one press never runs twice).
  Other keys pass through untouched. Page commands (reload, back / forward, zoom, stop) are
  reserved the same way (`page-commands.feature.md`). The menu keeps the standard Edit roles (undo, redo, cut,
  copy, paste, select all) so the address bar's clipboard works on macOS, and nothing else claims
  Cmd/Ctrl+W. Close Window is Cmd/Ctrl+Shift+W; Quit is Cmd+Q on macOS and Ctrl+Shift+Q elsewhere.
  On Linux the menu bar auto-hides (Alt reveals it). On Windows the hidden title bar (The chrome row,
  below) leaves no menu bar to reveal: Alt shows nothing, while the menu's accelerators still work
  (checked with real key presses on CI's Windows runner: Ctrl+, opens Settings, Ctrl+Y History).
- **No window** (macOS, after the last window closed): tab commands do not touch hidden tabs. New
  Tab opens the window (which starts with one empty tab); the other tab commands are no-ops.
- **`MAX_TABS`:** with `MAX_TABS` tabs open a new-tab request is refused (no tab opens) and raises
  the `tab-limit` notice; the status bar shows `NOTICE_MESSAGES['tab-limit']` for
  `NOTICE_DISPLAY_MS`.
- **Closed tabs stay closed:** late or pending events from a closed tab's WebContents never change
  any tab's state (nor bump the version).
- **Malformed input:** `browser.activateTab` takes `{ tabId }` validated by `TabIdInputSchema`, and
  `browser.closeTab` `{ tabId, keepFocus? }` validated by `CloseTabInputSchema` (`keepFocus` only
  `true`: the tablist's Delete); a malformed input is rejected `BAD_REQUEST`, an id naming no open tab
  is a no-op answering `false`. Nothing crashes.
- **Keeping focus on a close:** `closeTab(id, keepFocus)` with `keepFocus` closes as usual but, when
  the closed tab was active, does not focus the new active tab's page nor request the address bar's
  focus (`focusAddressBarSeq` unchanged); closing the last tab still requests it (the fresh empty tab
  has nothing else to focus). The chrome's empty-tab rule (an empty tab puts the caret in the address
  bar) never takes focus from a focused `role="tab"`.
- `browser.navigate`, `back`, `forward`, `reload`, `stop` keep acting on the **active** tab.

## Controller (`apps/desktop/src/main/browser/__tests__/controller.test.ts`, "tabs")
- **Scenario: new-tab-opens-empty-tab-at-end** — `newTab()` appends an empty tab, makes it active
  and answers its id; no view is created for it and the previous tab's view is detached.
- **Scenario: new-tab-focuses-address-bar** — `newTab()` focuses the chrome's WebContents and
  increases `focusAddressBarSeq` by one.
- **Scenario: close-tab-closes-its-contents** — `closeTab(id)` removes the tab, detaches its view
  (`removeChildView`) and calls its `webContents.close()` exactly once.
- **Scenario: close-activates-right-neighbour-else-left** — closing the active middle tab
  activates the one to its right; closing the active rightmost tab activates the one to its left;
  the newly active tab's view is attached.
- **Scenario: close-inactive-tab-keeps-active** — closing a tab that is not active keeps
  `activeTabId` and the attached view.
- **Scenario: keyboard-close-keeps-focus** — `closeTab(activeId, true)` with a page neighbour does
  not focus that page's WebContents, and with an empty neighbour neither focuses the chrome nor bumps
  `focusAddressBarSeq`; `closeTab(activeId)` (no `keepFocus`) still does both; `closeTab(onlyId, true)`
  still requests address-bar focus for the fresh empty tab.
- **Scenario: close-last-tab-leaves-fresh-empty-tab** — closing the only tab leaves exactly one
  empty tab with a new id, active, and requests address-bar focus; no view is attached.
- **Scenario: only-active-view-is-attached** — across new tab / navigate / activate / close, the
  window's `contentView` holds exactly the active tab's view (none for an empty tab).
- **Scenario: tabs-keep-their-own-state** — each tab's URL, title, history flags and loading state
  follow only its own WebContents; navigate/back/forward/reload/stop act on the active tab only.
- **Scenario: tab-shortcuts-select-by-position** — `activateTabAt(i)` activates the i-th tab (an
  index past the end is a no-op answering `false`); `activateLastTab()` the last one;
  `closeActiveTab()` closes the active tab.
- **Scenario: activate-focuses-page-or-address-bar** — activating a tab with a page focuses that
  page's WebContents; activating an empty tab requests address-bar focus.
- **Scenario: focus-address-bar-request** — `focusAddressBar()` focuses the chrome's WebContents
  and increases `focusAddressBarSeq` (bumping the version).
- **Scenario: max-tabs-enforced** — with `MAX_TABS` tabs, `newTab()` answers `null`, opens nothing
  and sets `notice` to `{ kind: 'tab-limit' }` with a new `seq` (each refusal a new `seq`); after a
  close, `newTab()` works again. The state always parses with `BrowserStateSchema`.
- **Scenario: closed-tab-events-are-ignored** — after `closeTab`, navigation / title / loading /
  crash / `destroyed` / input events from the closed tab's WebContents change no tab's state and do
  not bump the version; none of the controller's listeners (`did-start-loading`, `did-navigate`,
  `did-navigate-in-page`, `did-fail-load`, `page-title-updated`, `did-stop-loading`,
  `render-process-gone`, `destroyed`, `before-input-event`) remain on it.
- **Scenario: background-page-close-closes-its-tab** — a background tab whose WebContents is
  destroyed (the page called `window.close()`) is removed; the active tab and its attached view
  stay.
- **Scenario: next-previous-tab-wraps** — `activateNextTab()` / `activatePreviousTab()` move to the
  neighbour, wrapping at the ends; with one tab they change nothing.
- **Scenario: page-cannot-block-tab-shortcuts-unit** — a reserved shortcut arriving as
  `before-input-event` on a tab's WebContents or the chrome's runs its command once and is
  `preventDefault`ed (its key-up is consumed too, without running again); other keys are not
  touched; a closed tab's WebContents no longer triggers anything.
- **Scenario: no-window-tab-commands** — after the window closed, `newTab()` asks the app to open
  a window (the injected `openWindow`) instead of adding a hidden tab, and answers the new window's
  empty tab; `closeTab` / `activateTab` / `closeActiveTab` / `activateTabAt` / `activateLastTab` /
  next / previous / `focusAddressBar` change nothing.

## Shortcut matching (`apps/desktop/src/main/browser/__tests__/shortcuts.test.ts`)
- **Scenario: shortcut-matcher-follows-spec** — `matchTabShortcut(input, platform)` maps every
  `RESERVED_TAB_SHORTCUTS` entry to its command on macOS (Mod = Meta) and Linux/Windows (Mod =
  Control), and nothing else: other keys, extra modifiers (Alt, the other platform's Mod, Shift on
  Mod+T), and `mac:` entries off macOS answer `null`.
- **Scenario: reserved-shortcuts-never-collide** — on macOS, Linux and Windows each reserved chrome
  shortcut (Mod+K, Mod+F, Mod+Shift+T, Mod+L, Mod+T, Mod+Shift+S, Mod+Shift+D, Mod+G and
  Mod+Shift+G with the find bar open, Mod+R, Mod+Shift+R) is taken by exactly one matcher (tab, page,
  sidebar, devtools or find step), so none runs twice or shadows another.
- **Scenario: untitled-page-has-empty-title** (`page-title.test.ts`) — for a page without a
  <title>, Chromium's `getTitle()` is a display form of the URL (no scheme, no `www.`, no bare
  root `/`, unescaped, Unicode host); `pageTitle` reports it as `''`, so the strip shows the host.
  Real titles are kept.
- **Scenario: unknown-tab-id-is-a-no-op** — `closeTab` / `activateTab` with an id that names no
  open tab (never used, or already closed) answer `false` and change nothing.
- **Scenario: document-seq-counts-new-documents** — a tab's `documentSeq` is `0` before its first
  commit and goes up by one with each main-frame `did-navigate` (another URL, or a reload of the same
  one), bumping the state version; an in-page navigation and another tab's commits leave it as it is.

## Router (`packages/ipc-contract/src/__tests__/browser-router.test.ts`)
- **Scenario: tab-procedures-validate-tab-id** — `browser.closeTab` / `browser.activateTab` reject
  a missing, zero, negative, fractional, string, unsafe-integer id or an extra key with
  `BAD_REQUEST`; `closeTab` also a `keepFocus` other than `true`, and `activateTab` any `keepFocus`;
  the service is never called. (They are also covered by
  `browser-procedures-reject-foreign-sender-first`.)
- **Scenario: tab-procedures-call-service** — `browser.newTab` answers the new tab's id (or `null`
  at the limit), `browser.closeTab` / `browser.activateTab` call the service with the id and
  answer its boolean; `closeTab` passes `keepFocus` (`false` when absent).

## Menu (`apps/desktop/src/main/__tests__/menu.test.ts`)
A Browser menu follows Tab and holds the render settings (render profile and tab overrides);
acceptance: `browser-menu.feature.md`, spec `browser-menu.spec.ts`.

- **Scenario: menu-accelerators-call-controller** — New Tab `CmdOrCtrl+T` → `newTab()`, Close Tab
  `CmdOrCtrl+W` → `closeActiveTab()`, Open Location `CmdOrCtrl+L` → `focusAddressBar()`,
  `CmdOrCtrl+1`…`8` → `activateTabAt(0…7)`, `CmdOrCtrl+9` → `activateLastTab()`, Next / Previous
  Tab `Ctrl+Tab` / `Ctrl+Shift+Tab` → `activateNextTab()` / `activatePreviousTab()` (on macOS
  also `Cmd+Shift+]` / `Cmd+Shift+[`, the Ctrl+Tab items hidden but working).
- **Scenario: menu-window-and-quit-items** — Close Window is the `close` role on
  `CmdOrCtrl+Shift+W` on every platform; Quit is the `quit` role, on `Ctrl+Shift+Q` on
  Linux/Windows; on macOS it is the app menu's `quit` role with its own Cmd+Q (the app menu is
  written out, About · Clear Browsing Data… · Services · Hide · Hide Others · Show All · Quit, to
  hold Clear Browsing Data…, `browser-session-db.feature.md`).
- **Scenario: menu-keeps-edit-roles** — an Edit menu with the undo, redo, cut, copy, paste and
  selectAll roles, on every platform.
- **Scenario: menu-accelerators-are-unique** — no two items share an accelerator; no default role
  menu (`fileMenu`, `windowMenu` …, which bring their own) is used and a window-close item never
  takes Cmd/Ctrl+W; nothing reloads or opens DevTools on the chrome page.
- **Scenario: install-app-menu-sets-application-menu** — `installAppMenu` builds the template and
  sets it as the application menu.

## Renderer (`apps/desktop/src/renderer/__tests__/`)
- **Scenario: tab-label-falls-back** — `tabLabel`: title (trimmed), else host, else
  `NEW_TAB_LABEL`.
- **Scenario: address-field-resets-on-tab-switch** — switching tabs drops the draft and the
  submitted text, so the field shows the new tab's URL.
- **Scenario: notice-shows-then-clears** (`notice.test.ts`, fake timers) — the notice tracker
  ignores the notice present when it starts (history), shows a notice with a new `seq` and clears
  it after exactly `NOTICE_DISPLAY_MS`; a newer notice restarts the timer.
- **Scenario: tablist-keys-move-focus** (`tablist-keys.test.ts`) — Left/Right move to the
  previous/next index (wrapping), Home/End to the first/last; other keys answer `null`.
- **Scenario: chrome-row-dom-order** (`chrome-row.test.ts`) — with one tab and with three, the row
  holds every `CHROME_ROW` control in that DOM order; New tab is the tablist's next sibling, a direct
  child of the row (never inside the tablist) and the address bar's box follows it; the tablist holds
  one `tab` per open tab and no other control; New tab is a `button` named and titled "New tab", in
  the Tab order.

## Window (`apps/desktop/src/main/__tests__/boot.test.ts`)
- **Scenario: menu-bar-auto-hides-off-macos** — `createMainWindow()` sets `autoHideMenuBar: true`
  on Linux/Windows and `false` on macOS; the webPreferences are unchanged.
- **Scenario: window-has-a-minimum-content-width** — `createMainWindow()` sets the window's minimum
  width to `CHROME_MIN_CONTENT_WIDTH_PX` plus `chromeRowInset(process.platform)` plus the frame's width
  (its size less its content size; the minimum height is kept), on macOS, Linux and Windows, and
  `CHROME_MIN_CONTENT_WIDTH_PX` equals, from `tokens.css` and `CHROME_ROW`,
  `2 × --space-4` (the row's padding) + one `--h-control` per tool (`CHROME_ROW` but the tablist and the
  address bar: 8) + one `--space-1` per gap (between the row's items and inside the navigation group:
  `CHROME_ROW`'s length less one, 9) + `ACTIVE_TAB_MIN_WIDTH_PX + 2 × --space-1` (the active tab, ring
  room) + `ADDRESS_MIN_WIDTH_PX`: 664 (626 before the Settings button joined the row, 588 before the AI
  agent's toggle).
- **Scenario: window-row-is-the-title-bar** — on macOS `createMainWindow()` sets `titleBarStyle:
  'hidden'`, `trafficLightPosition: TRAFFIC_LIGHT_POSITION` and `titleBarOverlay: true`; on Windows
  `titleBarStyle: 'hidden'` and `titleBarOverlay` of `TITLE_BAR_OVERLAY_HEIGHT_PX` (= `CHROME_ROW_HEIGHT_PX`)
  in the OS theme's `TITLE_BAR_OVERLAY_COLOURS`; on Linux none of `frame`, `titleBarStyle`,
  `titleBarOverlay` and `trafficLightPosition`; never `frame`; `title` is `frost` and the webPreferences
  are unchanged on all three.
- **Scenario: title-bar-overlay-follows-the-theme** — on Windows, when `nativeTheme` turns dark and
  emits `updated`, the window's overlay is set to the dark colours, and back to the light ones; once
  the window is closed the theme no longer touches it. On macOS and Linux the theme never sets an
  overlay.
- **Scenario: title-bar-insets** — `chromeRowInset` is 0 on Linux, `TRAFFIC_LIGHTS_ZONE_PX − --space-4` on
  macOS (the traffic lights' zone, `TRAFFIC_LIGHT_POSITION.x` on both sides of the 54px lights) and
  `CAPTION_BUTTONS_WIDTH_PX + WINDOW_DRAG_STRIP_PX − --space-4` on Windows; `CHROME_ROW_PADDING_PX` is
  `--space-4`; `WINDOW_DRAG_STRIP_PX` is at least 40; the traffic lights' box (`y` + 16 + `y`) is
  `CHROME_ROW_HEIGHT_PX` high.

## Chrome row styles (`apps/desktop/src/__tests__/chrome-grid-styles.test.ts`)
- **Scenario: chrome-row-is-one-fixed-track** — the chrome grid's first track is `var(--h-chrome)`
  and its first slot (`App.tsx`) is the chrome row; the row does not wrap and clips
  (`overflow: clip`, never a scroll container); it is an inline-size container, and the room it leaves
  the tablist and the address bar (`--row-free`) is its own width (`100cqw`) less one `--h-control` per
  tool and one `--space-1` per gap, both counted from `CHROME_ROW`; its navigation group, the tools and
  New tab are `flex: none`; `.tab` keeps `TAB_MIN_WIDTH_PX`; the active tab keeps
  `ACTIVE_TAB_MIN_WIDTH_PX` while the room left beside `ADDRESS_MIN_WIDTH_PX` allows, and never less than
  `TAB_MIN_WIDTH_PX`; a tab's label sits `--space-1` from its × and the address bar's text `--space-2`
  from its badge (the widths above count on both); the tablist holds at least the active tab and its `--space-1` padding, and scrolls
  sideways with `--space-1` of padding and of scroll padding; the address bar's basis is
  `ADDRESS_BASIS_PX` and its minimum is `ADDRESS_BASIS_PX` or the room left beside the active tab,
  whichever is less, and never negative; no rule of the chrome names the retired `.tabstrip` or
  `.toolbar`.
- **Scenario: new-tab-follows-the-tablist** — the rendered order (the new-tab button right after the
  tablist, the address bar's box right after it) is checked on the rendered row, by
  `chrome-row-dom-order` (`renderer/__tests__/chrome-row.test.ts`), not on `ChromeRow.tsx`'s source
  text; `.new-tab` is `flex: none` and its inline margins are `-1 × --space-1` before and `--space-1`
  after (it moves 4px toward the tabs and away from the address bar, so the row's width is
  unchanged); no tablist rule is `position: sticky`.

- **Scenario: title-bar-overlay-colours-are-the-row-tokens** — `TITLE_BAR_OVERLAY_COLOURS.light` is
  `tokens.css`'s light `--bg-window` and `--text-muted`, `.dark` its dark ones; the row's background is
  `var(--bg-window)` and the tools' colour `var(--text-muted)`, so the caption buttons cannot drift from
  the row.
- **Scenario: chrome-row-pads-by-the-window-controls** — the row's start padding is the larger of
  `--space-4` and `env(titlebar-area-x, 0px)`, its end padding `--space-4` plus the window's width less
  `env(titlebar-area-x, 0px)` and `env(titlebar-area-width, 100vw)` (never negative), plus
  `WINDOW_DRAG_STRIP_PX − --space-4` once that end inset is not 0; with the variables absent (Linux) both
  come to `--space-4`.
- **Scenario: only-the-chrome-row-sets-app-region** — `app-region` (or `-webkit-app-region`) appears in
  no stylesheet rule but the chrome row's: `.chrome-row` is `drag`, and `.chrome-row > :not(.tabs,
  .progress)` and `.chrome-row .tab` are `no-drag`; nothing else names it.

## End to end (`apps/desktop/e2e/tabs.e2e.ts`, real Electron, loopback pages)
Widths below are the row's without the window controls' room: on macOS and Windows a window width or
a test-only row width in these scenarios adds `chromeRowInset(platform)`, so the row's content (and the
shrink order) is the same on all three platforms.
- **Scenario: new-tab-button-opens-empty-tab** — "+" adds a tab at the end labelled `New Tab`,
  active, with the start view shown, the address bar focused and empty, and no view attached.
- **Scenario: new-tab-button-follows-the-last-tab** — in a 1280px window, with one tab and with three,
  "+" starts `--space-1` (4px: the tablist's padding, its ring room) after the last tab's right
  edge, and the address bar starts `--space-3` (8px) after "+", so "+" reads as the tabs' and not the
  address bar's; with 20 tabs (the tablist scrolling) "+" is whole inside the
  row, right of the tablist's box, and stays put when the tablist is scrolled to either end.
- **Scenario: tabs-keep-own-url-and-history** — two tabs loaded with different pages and
  histories: switching shows each tab's own URL in the address bar and its own back/forward
  state; going back in one does not change the other.
- **Scenario: switching-shows-exactly-one-view** — after every switch exactly one view is attached
  and it is the active tab's WebContents.
- **Scenario: tab-labels-and-tooltip** — a titled page's tab shows its title, an untitled page's
  its host, an empty tab `New Tab`; the tooltip is the full label; a loading tab shows the
  loading indicator.
- **Scenario: close-tab-releases-webcontents** — closing a tab with ×: its WebContents is gone from
  `webContents.getAllWebContents()`, the right (else left) neighbour is active.
- **Scenario: close-last-tab-leaves-empty-tab** — closing the only tab leaves one `New Tab`, the
  window stays open.
- **Scenario: keyboard-shortcuts-drive-tabs** — with a page view focused, the application menu's
  items (clicked in main via `Menu.getApplicationMenu()`, which is what their accelerators do)
  open, switch (1, 2, 8 past the end = no-op, 9 = last, next/previous) and close tabs and focus the
  address bar.
- **Scenario: page-cannot-block-tab-shortcuts** — a page that `preventDefault`s every keydown (in
  the capture phase) has focus; real key input sent to its WebContents (`sendInputEvent`, which
  passes through `before-input-event`) still runs Mod+T (exactly one new tab), Ctrl+Tab and Mod+W;
  the same keys sent to the chrome's WebContents work too; an ordinary key still reaches the page.
- **Scenario: middle-click-closes-tab** — a middle click on an inactive tab closes it (its
  WebContents released); the active tab stays.
- **Scenario: tablist-keyboard-navigation** — with a tab focused, ArrowRight / ArrowLeft / End /
  Home move focus between tabs (only the active tab is in the Tab order), Enter activates the
  focused tab and Delete closes it, focus going to the neighbour that remains; no `button` is inside
  any `role="tab"` element.
- **Scenario: chrome-row-holds-tabs-address-and-tools** — one `CHROME_ROW_HEIGHT_PX` row holds every
  `CHROME_ROW` control in that DOM order, each centred in it; New tab is the tablist's next sibling and
  the address bar the one after (neither inside it) and the tablist holds only tabs; the bands (the permission prompt's, the
  find bar's) and the page area come after the row, and the tab's view starts at the page area's top.
- **Scenario: chrome-row-tab-order** — with a page loaded in a background tab and the active one
  (Back enabled), Tab from Back walks Forward when enabled, Reload, the active tab, New tab, the
  address bar, the SEO sidebar toggle, the render-profile toggle, the AI agent's toggle and the Settings button, in that order, and Shift+Tab walks
  back; Mod+L (via the menu, as its accelerator does) focuses the address bar from the page, and the
  tablist's keys still work from the tab Shift+Tab lands on from New tab.
- **Scenario: narrow-tabs-scroll-and-address-keeps-its-width** — in a 900px wide window (800px until
  the active tab kept `ACTIVE_TAB_MIN_WIDTH_PX`: at 800 the tablist is down to the active tab and the
  address bar has 328px) with many tabs, every tab is at least `TAB_MIN_WIDTH_PX` wide and the tablist scrolls (its scroll width over
  its client width) while the address bar is at least `ADDRESS_BASIS_PX`; the row stays
  `CHROME_ROW_HEIGHT_PX` high; the active tab is in view.
- **Scenario: tabs-give-way-before-the-address-bar** — in a 1280px wide window: with 6 tabs the tabs
  are narrower than 224px and the address bar is at least `ADDRESS_BASIS_PX`; with 20 tabs every
  background tab is exactly `TAB_MIN_WIDTH_PX` and the active one `ACTIVE_TAB_MIN_WIDTH_PX`, the
  tablist scrolls, and the address bar is still at least
  `ADDRESS_BASIS_PX`; every tool (`CHROME_ROW` but the tablist and the address bar) stays
  `--h-control` square (34×34) throughout.
- **Scenario: narrowest-window-keeps-the-row-whole** — the window's minimum width less its frame's is
  `CHROME_MIN_CONTENT_WIDTH_PX + chromeRowInset(platform)` (a pixel more at a fractional display scale); with its content exactly that wide and several tabs, the row holds every `CHROME_ROW` control inside
  its box, the tablist shows the active tab whole (at least `ACTIVE_TAB_MIN_WIDTH_PX`), the address bar is
  `ADDRESS_MIN_WIDTH_PX` wide and every tool 34×34.
- **Scenario: narrow-row-shares-room-with-one-tab** — with the row at `CHROME_MIN_CONTENT_WIDTH_PX` (a
  test-only width, as a tiled window may have) and one empty tab: the tab is `ACTIVE_TAB_MIN_WIDTH_PX`
  wide and its label `NEW_TAB_LABEL` is whole (`scrollWidth <= clientWidth`); after loading a page its
  title ("Page A") is whole, the address bar is `ADDRESS_MIN_WIDTH_PX` wide and unscrolled, and the
  page's scheme and host and `TYPICAL_ORIGIN` each measure, at the field's font, at most the input's
  client width; "+" follows the tab, and every tool
  is 34×34 inside the row. The same at the default 1280px width: the tab is 224px and the address bar
  wider than `ADDRESS_BASIS_PX`.
- **Scenario: focus-never-scrolls-the-row** — with the row made narrower than its contents (a test-only
  width on it), focusing the clipped Settings button (the row's last control) leaves the row's `scrollLeft` at 0 and Back
  at the row's left padding.
- **Scenario: chrome-row-is-the-title-bar** — on macOS and Windows the content starts at the window's
  top (content bounds' top and height equal the window's) and the Window Controls Overlay is visible;
  on macOS Back starts at the overlay's `titlebar-area-x`, which is `TRAFFIC_LIGHTS_ZONE_PX`, the
  overlay's height is the row's (the lights' box) and the lights' position is `TRAFFIC_LIGHT_POSITION`; on Windows the last tool ends at least `WINDOW_DRAG_STRIP_PX`
  left of the caption buttons (the overlay's titlebar area's right edge, `CAPTION_BUTTONS_WIDTH_PX` from
  the window's right edge) and the overlay is the row's height; on Linux there is no visible
  overlay and the row's padding is `--space-4` at both ends. On all three the row's `app-region` is
  `drag` and every control in it (each `CHROME_ROW` control's element, each tab and its ×, and every
  focusable element in the row) resolves to `no-drag` on itself or an ancestor inside the row.
- **Scenario: page-cannot-drag-the-window** — a page whose style sheet and inline style set
  `app-region: drag !important` on its root, body, a button, the button's `::before` and an element in
  a shadow tree: on macOS and Windows all five resolve `none`, and again in the next document the
  tab loads; on Linux they stay `drag` (nothing is inserted; the frame ignores them).
- **Scenario: fullscreen-row-takes-the-full-width** (macOS) — in native fullscreen the traffic lights'
  inset is gone: Back starts at the row's `--space-4`; leaving fullscreen brings the inset back.
- **Scenario: arrow-focus-brings-the-whole-tab-in** — in a 1280px window with 20 tabs and the first
  active, ArrowRight from tab to tab past the tablist's visible edge, then ArrowLeft back: after each
  move the focused tab's whole pill (× included) is inside the tablist's box.
- **Scenario: narrowing-keeps-the-active-tab-in-view** — three tabs, the third active and whole in a
  1280px row, focus in the address bar (not in the strip): the row narrowed to
  `CHROME_MIN_CONTENT_WIDTH_PX` leaves the active tab's whole pill (× included) inside the tablist.
- **Scenario: delete-keeps-focus-on-the-neighbour-tab** — Delete on the active tab whose right
  neighbour is an empty tab, and again on one whose right neighbour shows a page: focus stays on the
  neighbour's `role="tab"` (neither the address bar nor that page's WebContents takes it), and
  ArrowLeft then moves focus within the strip.
- **Scenario: delete-at-the-minimum-keeps-the-survivor-whole** — with the row at
  `CHROME_MIN_CONTENT_WIDTH_PX` (a test-only width, as a tiled window may have) and 20 tabs, the first
  active: ArrowRight, then Delete; the focused survivor's whole pill (× included) is inside the
  tablist.
- **Scenario: tab-into-a-half-visible-active-tab** — with the tablist scrolled so the active tab is
  half out of it, Shift+Tab from the address bar to New tab and on into the active tab brings its
  whole pill (× included) inside the tablist.
- **Scenario: below-the-minimum-the-address-bar-gives-way** — with the row 480px wide (a test-only
  width, as a tiling window manager may impose), every tool is 34×34 and inside the row, the tablist
  shows one whole tab (at least `TAB_MIN_WIDTH_PX`; the active tab is down to it), and the address bar
  is narrower than `ADDRESS_MIN_WIDTH_PX`; at 448px every tool is still inside the row.
- **Scenario: focused-tab-ring-shows-in-scrolled-tablist** — in that window, keyboard focus moved
  to the first and to the last tab (Home, End) scrolls it into view with its ring's 4px all round
  inside the tablist's box.
- **Scenario: background-page-close-closes-tab-e2e** — a background tab whose page calls
  `window.close()` disappears from the strip; the active tab and its view stay.
- **Scenario: max-tabs-shows-notice** — at `MAX_TABS` tabs one more new tab is refused and the
  status bar shows the `tab-limit` message.
