# Feature: tabs

Spec: `specs/tabs.spec.ts` (`MAX_TABS`, `NEW_TAB_LABEL`, `NOTICE_MESSAGES`, `NOTICE_DISPLAY_MS`,
`TAB_SHORTCUT_COUNT`, `RESERVED_TAB_SHORTCUTS`, `CHROME_ROW`, `PAGE_HEADER`, `CHROME_ROW_HEIGHT_PX`,
`PAGE_HEADER_HEIGHT_PX`, `TAB_MIN_WIDTH_PX`, `ACTIVE_TAB_MIN_WIDTH_PX`, `ADDRESS_MIN_WIDTH_PX`, `TYPICAL_ORIGIN`,
`ADDRESS_MAX_WIDTH_PX`, `CHROME_ROW_FIXED_PX`, `CHROME_ROW_MIN_FIT_PX`, `CHROME_MIN_CONTENT_WIDTH_PX`; Zod-free so the chrome can import it),
`specs/title-bar.spec.ts` (`TRAFFIC_LIGHT_POSITION`, `TRAFFIC_LIGHTS_ZONE_PX`, `CAPTION_BUTTONS_WIDTH_PX`,
`WINDOW_DRAG_STRIP_PX`, `TITLE_BAR_OVERLAY_HEIGHT_PX`, `TITLE_BAR_OVERLAY_COLOURS`, `chromeRowInset`,
`titleBarWindowOptions`) and `specs/browser.spec.ts`
(`TabIdInputSchema`, `BrowserStateSchema.focusAddressBarSeq` / `.notice`, `NoticeSchema`).
Builds on `browser-chrome.feature.md` (one tab, its view, the controller).
Phase 1 Task 2. Each scenario maps to one named test.

## Behaviour
- The **tab strip** is the tablist in the page header (below): one tab per open tab, in order. Each
  tab shows a glyph or the loading indicator, its label and a × (close) button. The "+" (new tab)
  button sits at the page header's far end, whatever the number of tabs: the tablist takes all the
  header's width New tab does not.
  - **Decision (second polish round): "+" is the tablist's next sibling, not inside its scroller.**
    Inside, it would be a `tablist` child that is not a `tab` (the role holds only tabs), and it would
    scroll out of view with the tabs unless made sticky over them. As the sibling it is never covered
    and never scrolls. Its keyboard place follows: the Tab order is the DOM order (`PAGE_HEADER`), so
    New tab comes right after the active tab. Its label ("New tab"), its tooltip and Mod+T are
    unchanged.
  - **Decision (lane L5, the owner's ask): the tabs fill the header and "+" is at its end.** Until L5
    the tablist was as wide as its tabs, so "+" followed the last tab and the render control sat at the
    header's end. Now the header holds only the tablist and New tab; the tablist grows into all the
    room, its tabs share it equally up to their 224px and stop there (with few tabs there is free room
    between the last tab and "+"), and "+" stays at the far right. The render control moved to the
    address bar (`render-profile.feature.md`, The render control).
  - **Decision (tabs head the page sheet, plan v4 D1–D2): the tabs left the chrome row.** They head the
    page they switch (the page header, below), and the chrome row keeps the navigation tools, the
    address bar and the toggles. The tabs no longer share their room with the address bar, so the
    width order between them (`ADDRESS_BASIS_PX`, the row's `--row-free` and `--active-tab-room`) is
    gone.
- **Accessible structure:** a `tablist` of `tab` elements (roving tabindex: only the active tab is
  in the Tab order). Each tab's × is a sibling of the `tab` element, never inside it (a `tab`'s
  children are presentational), and is a mouse affordance only (`aria-hidden`, never focused); the
  keyboard closes a tab with Delete on the focused tab or Cmd/Ctrl+W. In the tablist,
  Left/Right move focus to the previous/next tab (wrapping), Home/End to the first/last; Enter or
  Space activates the focused tab.
- **Middle-click** on a tab closes it.
- **The chrome row** (`CHROME_ROW`): the toolbar is one row, `CHROME_ROW_HEIGHT_PX` (Signal's
  `--h-chrome`) high, on `--bg-window`, that never wraps or grows. In DOM order: the navigation group
  (Back, Forward, Reload ⇄ Stop), the address bar (the render control at its leading end, inside its
  box, before the badge and the input: `render-profile.feature.md`, The render control), and the
  toggle group (`.chrome-tools`: the SEO sidebar
  toggle, the AI agent's toggle (`agent-panel.feature.md`, Toggle: over the right edge where its panel
  opens) and the Settings button (`account-settings.feature.md`, Opening: the row's last control, at its
  right end)); the loading line runs along the row's foot. No tab, tablist or New tab is in it: they
  are the page header's. The permission prompt, the find bar and the update
  notice stay bands under the row (the render-profile editor bar that was one is gone: the render
  control's menu and notes row replace it, `render-profile.feature.md`).
  - **Width** (measured on the row's own width, so a window narrower than it asked for gets the same
    order): the tools never shrink (each stays an `--h-control` circle). The address bar is the one item
    that does: at most `ADDRESS_MAX_WIDTH_PX` (720px), centred in the room between the two groups by its
    auto margins (not in the window), which are the row's free space; there are no spacer elements. The
    navigation group ends and the toggle group starts with a fixed `--space-6` (24px) margin, the row's
    own room to drag by however narrow it gets. The row's fixed part is `CHROME_ROW_FIXED_PX` (300px: its
    `--space-4` padding, six 34px tools, six `--space-1` gaps and the two `--space-6` margins).
    1. With room to spare the address bar is 720px wide and the rest is its margins (the 720px cap is
       kept on purpose: it leaves a wide window something to drag on macOS);
    2. as the row narrows the margins go first, then the address bar shrinks, down to
       `ADDRESS_MIN_WIDTH_PX` at `CHROME_ROW_MIN_FIT_PX` (502px). At the window's minimum
       (`CHROME_MIN_CONTENT_WIDTH_PX`) it has 364px. At its minimum it shows 156px of text, the scheme
       and host of a typical URL (`TYPICAL_ORIGIN`);
    3. below 552px, which a tiling window manager may impose (see Minimum window width), the address bar
       gives way under `ADDRESS_MIN_WIDTH_PX`, on down to its own padding and border (24px), its badge
       and input contained (`overflow: hidden`) so they never spill; the tools stay whole down to 324px
       (the fixed 300 plus that 24; 448px when the tabs were in the row). Narrower still, the row clips
       from its right end (the Settings button first).
  - **Never scrolled itself:** the row clips what does not fit (`overflow: clip`), so focusing a
    control cannot scroll the row and move Back off the window's edge.
  - **Minimum window width:** the window asks for content at least `CHROME_MIN_CONTENT_WIDTH_PX` wide,
    plus on macOS and Windows the room the row gives the window controls (`chromeRowInset`, below)
    (its minimum size is that plus the frame's width, so it counts the page and not the frame). It stays
    664px, the narrow-window layout every width guard already pins: at or above it the row fits whole
    with the address bar over its minimum (`CHROME_ROW_MIN_FIT_PX` ≤ 664), and the page header's least
    width fits the page's minimum (`PAGE_MIN_WIDTH`). It is a hint: a floating window's manager keeps a
    user's resize at or above it, but tiling window managers (Hyprland, sway, i3) ignore it for tiled
    windows, and Electron does not clamp a program's own `setContentSize`; below it the address bar
    gives way (Width, step 3). frost saves and restores no window size and never sizes its window below
    the minimum.
  - **The row is the window's title bar** (`title-bar.spec.ts`; reverses the earlier "window controls
    and dragging stay the OS's", on the user's request): on macOS and Windows the window draws no title
    bar strip of its own above the row, and the OS's window controls are drawn over the row's ends.
    - **macOS:** `titleBarStyle: 'hidden'` keeps the traffic lights, placed at `TRAFFIC_LIGHT_POSITION`
      so they sit vertically centred in the row. On a measured 100 × 54 zone, use
      `WIDE_TRAFFIC_LIGHT_POSITION` for the wider native controls. Back starts right of their zone
      (`TRAFFIC_LIGHTS_ZONE_PX`, as much room after the lights as before them). In native fullscreen,
      where the lights are gone, the row starts at its `--space-4` again.
    - **Windows:** `titleBarStyle: 'hidden'` with a title bar overlay: the minimise, maximise and close
      buttons are drawn over the row's right end, `TITLE_BAR_OVERLAY_HEIGHT_PX` (the row's height) high,
      in the row's own colours (`TITLE_BAR_OVERLAY_COLOURS`: the row's `--bg-window` behind and the
      tools' `--text-muted` for the symbols). The App Settings theme applies here too. Only
      System follows `nativeTheme`'s `updated`. The row's last tool ends `WINDOW_DRAG_STRIP_PX` left of the buttons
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
      macOS fullscreen, and are absent on Linux, where the row keeps `--space-4` at both ends. The width
      rules above hold on the row's content box, so the order is the same with the insets in place.
    - **Dragging:** the row is the window's drag area (`app-region: drag`): its free space above and
      below the 34px controls, the traffic lights' zone, the gaps, the two groups' `--space-6` margins,
      the address bar's auto margins, and the strip beside the caption buttons. Every control in it is
      `no-drag`: each child of the row but the loading line (the navigation group, the address bar, the
      toggle group and any tool added later). The page header never drags, nor anything in the
      workspace: no rule outside the chrome row's sets `app-region`. On Linux, with its native frame,
      the drag area does nothing.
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
- **The page header** (`PAGE_HEADER`): the top of the page sheet (`workspace-layout.feature.md`, The
  page sheet), `PAGE_HEADER_HEIGHT_PX` (40px) high, on the sheet's `--bg-sheet`, right above the page
  frame (`PAGE_FRAME`). It holds the tablist and New tab (its next sibling, never inside it: a `tablist`
  holds only `tab`s), and nothing else (the render menu's custom field takes its place while open,
  `render-profile.feature.md`). The tablist takes all the header's width New tab does not, so New tab
  is at the header's end, `--space-1` in from the sheet's side and centred in the header. Tabs are
  folder tabs (`FOLDER_TAB`, below) that share the tablist's width equally up to 224px each and stop
  there; New tab is `--h-chip`, so its focus ring fits the header.
  - **Decision (the owner's option A of the attached-tabs mockups): folder tabs.** The active tab and
    the frame around the page are one surface with one outline. Every tab is `FOLDER_TAB.height`
    (`--h-control`, 34px) high with its foot on the header's foot, its top corners `--r-sm`, its foot
    square, and a 1px border: transparent on a background tab, the frame's edge colour
    (`PAGE_FRAME.edgeProperty`) round the active tab's top and sides. The active tab's foot has no
    border, 1px of padding in its place: a border's width snaps to whole device pixels and an offset
    does not, so at a fractional scale factor flares placed past a border would miss the foot. The
    active tab is `--bg-surface`
    (the frame's fill) and covers the frame's top edge under its foot, so nothing lies between them; a
    concave flare (a quarter circle of `--r-sm`, drawn in the same edge colour, filled with
    `--bg-surface` outside its curve) on either side of its foot carries the line round from the
    tab's side onto the frame's top edge. One line, one strength: up the frame's edge, round the
    flare, over the tab, down the other flare, on along the frame (an opaque colour, so where two of
    them meet nothing darkens). A 2px `--text-muted` line along its top edge, inside the border, marks it
    active (it replaced the accent line along its foot and `--e-raised`); its label is weight 500. Its
    fill shows at once on a switch, with its outline (only its label's colour eases): an eased fill let
    the frame's edge show through the tab's foot for a moment. The tab that stops being active is a
    background tab again, so its fill eases out as a hover's does (accepted: CSS cannot ease a hover out
    and not this).
    Background tabs have no fill and a `--text-muted` label; hovered, `--bg-hover` inside the border
    (never over the frame's edge under the foot) and a `--text` label. The × shows on the active tab and
    on a hovered one, as before. The header starts the tablist `FOLDER_TAB.listStart` (16px: the sheet's
    inset and the frame's corner) in from the sheet's edge and the tablist pads its ends by
    `--space-4`, so the first tab starts 28px in and its flare ends on the frame's straight top edge,
    clear of its rounded corner; the tablist clips there too, so a tab scrolled partly out of it is cut
    above the frame's straight edge, never over its corner.
    Rejected: a title band of tab cells across the top of the page's card (B) and the active pill
    dropping onto the page's edge (C).
  - **Width, in this order** (measured on the header's own width: it is its own size container, so the
    SEO sheet or the agent panel narrowing the page gets the same order): New tab never shrinks and
    never scrolls. As tabs are added or the page narrows:
    1. the tabs shrink, the background ones down to `TAB_MIN_WIDTH_PX` and the active one down to
       `ACTIVE_TAB_MIN_WIDTH_PX`;
    2. then the tablist scrolls sideways (no scrollbar). It always holds the active tab whole with its
       flares and ring room (`ACTIVE_TAB_MIN_WIDTH_PX` + 2 × `--space-4`), where the tab keeps a readable label
       (56px: `NEW_TAB_LABEL` whole, or about eight characters of a title).
    The header's least width is `PAGE_HEADER_LEAST_WIDTH_PX` (198px: its padding, that tablist and New tab), under the
    page's minimum (`PAGE_MIN_WIDTH`, the sheet's outer width), where one tab at its preferred 224px
    still fits. Narrower (only a test can make it so) it clips from its end. No tab is squeezed under
    its minimum: the tablist's ends clip the tabs scrolled past them.
    - **Decision (second polish round): the active tab, not every tab, keeps a readable width.** Measured
      in `--text-body`, `NEW_TAB_LABEL` is 52px (weight 500): the tab's label sits `--space-1` (was
      `--space-3`) from its ×, at every width. Rejected: a larger minimum for every tab (many tabs would
      scroll sooner at every width, and a background tab hides its × so it already has 44px of label at
      84px). Like a browser's strip, the active tab stays wider than background tabs when many are open.
  - **Fills** (`design-tokens.feature.md`, `TAB_STRIP`): on the `--bg-sheet` header an idle tab has no
    fill, a hovered one is `--bg-hover`, the active one `--bg-surface` (the frame's); the active tab's
    outline and its 2px `--text-muted` top line tell it from a hovered one. Forced colours drop the fills,
    the flares and the active line: the active tab's border (and its transparent outline) is drawn, a
    background tab's border is `Canvas`, so the active tab is the one outlined.
  - **A focused tab is shown whole:** whenever a tab takes focus (the tablist's keys, Tab or Shift+Tab,
    a click, Delete's neighbour), and again once a Delete's closed tab is gone from the strip, the
    whole focused tab, its × included, is scrolled into view with the tablist's
    scroll padding; so is the active tab whenever it changes. A tab opened or closed in the
    background leaves the strip where the user scrolled it. When the tablist narrows (the window, a
    sidebar or the header resized) and that cuts an active tab that was whole in view, its flares
    included, it is scrolled back in whole; one the user had scrolled out of view stays where it was.
  - **Never scrolled itself:** the header clips what does not fit (`overflow: clip`).
  - **Focus ring:** the tablist spans the header's height and reaches `PAGE_FRAME.lip` (4px) below it,
    over the frame's lip (the header lets it: `overflow-clip-margin`), with `--space-2` above its tabs and
    `--space-4` at its ends, also as scroll padding, so a focused tab's `--focus-ring` (4px) is drawn whole
    round the whole tab inside the scrolling tablist, at either end too, its foot's part on the lip. A
    focused active tab shows the ring in place of its active line, and its flares give way to it (they
    would cut the ring's sides at the foot). (The ring's inner gap is `--bg-window` on the `--bg-sheet`
    header: a known, accepted mismatch of one shade.)
  - **Never drags:** nothing in the header, nor any of its ancestors, sets `app-region`.
- **Keyboard contract of the chrome row and the page header.** Nothing a keyboard user could do with
  two rows is lost:
  - **Tab order** is DOM order, which is visual order: the chrome row (`CHROME_ROW`: Back, Forward,
    Reload, each only while enabled, the render control, the address bar, the SEO sidebar toggle, the AI
    agent's toggle, the Settings button), the bands, the SEO sidebar, the page header (`PAGE_HEADER`:
    the active tab, the tablist's one Tab stop, then New tab), the page, the agent panel;
    Shift+Tab walks it back (from New tab to the active tab). Until the tabs headed the page sheet the
    active tab and New tab came between Reload and the address bar.
  - **Known cost:** with the SEO sheet open, reaching the tablist by Tab means passing the sheet's
    controls. Ctrl+Tab, Mod+1…9, Mod+T, Mod+W and Mod+Shift+T need no focus in the tablist. A
    region-cycling key (F6) is a possible follow-up, not part of this change.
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
  holds every `CHROME_ROW` control in that DOM order and no `PAGE_HEADER` control; its children are
  exactly the navigation group, the address bar, the toggle group (`.chrome-tools`) and the loading line;
  the render control is the address bar's first child, before its divider, badge and input.
- **Scenario: page-header-dom-order** (`chrome-row.test.ts`) — with one tab and with three, the page
  header holds every `PAGE_HEADER` control in that DOM order; New tab is the tablist's next sibling and
  the header's last control, a direct child of the header (never inside the tablist); no render control
  is in the header; the tablist holds one `tab` per open tab and no other control; New tab is a
  `button` named and titled "New tab", in the Tab order.

## Window (`apps/desktop/src/main/__tests__/boot.test.ts`)
- **Scenario: menu-bar-auto-hides-off-macos** — `createMainWindow()` sets `autoHideMenuBar: true`
  on Linux/Windows and `false` on macOS; the webPreferences are unchanged.
- **Scenario: window-has-a-minimum-content-width** — `createMainWindow()` sets the window's minimum
  width to `CHROME_MIN_CONTENT_WIDTH_PX` plus `chromeRowInset(process.platform)` plus the frame's width
  (its size less its content size; the minimum height is kept), on macOS, Linux and Windows. From
  `tokens.css` and `CHROME_ROW`, the row's fixed part `CHROME_ROW_FIXED_PX` is `2 × --space-4` (the row's
  padding) + one `--h-control` per tool (`CHROME_ROW` but the address bar and the render control inside
  it: 6) + one `--space-1` per gap (6) + `2 × --space-6` (the groups' margins): 300;
  `CHROME_ROW_MIN_FIT_PX` is that plus `ADDRESS_MIN_WIDTH_PX` (552) and at most
  `CHROME_MIN_CONTENT_WIDTH_PX` (664, which leaves the address bar 364); and the page header's least
  width, `PAGE_HEADER_LEAST_WIDTH_PX`: `FOLDER_TAB.listStart` (`--space-1` + `--r-md`) + `--space-1` +
  `ACTIVE_TAB_MIN_WIDTH_PX + 2 × --space-4` + `--space-1` + New tab (`--h-chip`), 198, is at most
  `PAGE_MIN_WIDTH`.
- **Scenario: window-row-is-the-title-bar** — on macOS `createMainWindow()` sets `titleBarStyle:
  'hidden'`, `trafficLightPosition: TRAFFIC_LIGHT_POSITION` and `titleBarOverlay: true`; on Windows
  `titleBarStyle: 'hidden'` and `titleBarOverlay` of `TITLE_BAR_OVERLAY_HEIGHT_PX` (= `CHROME_ROW_HEIGHT_PX`)
  in the OS theme's `TITLE_BAR_OVERLAY_COLOURS`; on Linux none of `frame`, `titleBarStyle`,
  `titleBarOverlay` and `trafficLightPosition`; never `frame`; `title` is `frost` and the webPreferences
  are unchanged on all three.
- **Scenario: title-bar-overlay-follows-the-theme** — on Windows with System, when `nativeTheme` turns dark and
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
  and its first slot (`App.tsx`) is the chrome row; the row is a flex row that does not wrap and clips
  (`overflow: clip`, never a scroll container); its navigation group, its toggle group, the tools and New
  tab are `flex: none`; the address bar is `flex: 0 1 var(--address-max)` (`ADDRESS_MAX_WIDTH_PX`) with
  `margin-inline: auto`, `min-width: 0` and `overflow: hidden`, its text `--space-2` from its badge; the
  navigation group ends with `margin-inline-end: var(--space-6)` and the toggle group starts with
  `margin-inline-start: var(--space-6)`; `--address-basis`, `--row-free` and `--active-tab-room` are in
  no rule, and the tab-width variables are not the row's; no rule of the chrome names the retired
  `.tabstrip` or `.toolbar`.
- **Scenario: page-header-holds-the-tabs** — `.page-header` is `PAGE_HEADER_HEIGHT_PX` high, `flex:
  none`, an inline-size container and clips, `PAGE_FRAME.lip` below its box too (`overflow-clip-margin`);
  its start padding is `--space-1 + --r-md` (`FOLDER_TAB.listStart`); it holds `--tab-min`
  (`TAB_MIN_WIDTH_PX`), `--active-tab-min` (`ACTIVE_TAB_MIN_WIDTH_PX`) and `--one-tab` (the active tab
  and `2 × --space-4`); `.tab` is `--h-control` (`FOLDER_TAB.height`) high with `--r-sm` top corners and a
  square foot, keeps `--tab-min` and its label `--space-1` from its ×; the active tab keeps
  `--active-tab-min`; the tablist scrolls sideways, is at least `--one-tab` wide, is the header's height
  plus `--space-1`, padded `--space-2 --space-4 --space-1` with `--space-4` of scroll padding, sets its
  tabs on its foot (`align-items: flex-end`), and `--h-control + --space-2` is `PAGE_HEADER_HEIGHT_PX`;
  New tab is `--h-chip` high; the tablist grows into the header's free room (`flex: 1 1 0`) and each tab
  is `flex: 0 1 224px`, so tabs share it equally up to 224px; `FOLDER_TAB` and
  `PAGE_HEADER_LEAST_WIDTH_PX` are those tokens' sums.
- **Scenario: active-tab-is-the-frame** (same file) — the active tab's flares (`::before`, `::after`)
  are `--r-sm` squares on either side of its foot, their curve `--r-sm`, drawn in `var(--page-edge)`
  and filled outside the curve with `--bg-surface`, each with generated `content` (without it nothing
  is drawn) and its foot on the tab's foot (`bottom: 0`: the active tab's foot has no border, 1px of
  padding in its place); the active tab eases only its `color`; a focused tab draws no flares. The
  active tab's border colour (`var(--page-edge)`), and forced colours (the flares not drawn, a
  background tab's border `Canvas`), are `tab-strip-sets-tabs-off-the-strip`'s
  (`design-tokens.test.ts`).
- **Scenario: new-tab-ends-the-header** — the rendered order (the tablist, then New tab) is checked on
  the rendered header, by `page-header-dom-order` (`renderer/__tests__/chrome-row.test.ts`), not on
  source text; `.new-tab` is `flex: none` with no inline margin; no tablist rule is `position: sticky`;
  no rule names `.page-header > .render-control`.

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
  no stylesheet rule but the chrome row's: `.chrome-row` is `drag` and `.chrome-row > :not(.progress)` is
  `no-drag`; nothing else names it (the page header and the tabs included).

## End to end (`apps/desktop/e2e/tabs.e2e.ts`, real Electron, loopback pages)
Row widths below are the row's without the window controls' room: on macOS and Windows a window width
or a test-only row width in these scenarios adds `chromeRowInset(platform)`, so the row's content is the
same on all three platforms. Header widths are a test-only width on the page header (it measures its own
width, as a narrower or wider page sheet would lay it out).
- **Scenario: new-tab-button-opens-empty-tab** — "+" adds a tab at the end labelled `New Tab`,
  active, with the start view shown, the address bar focused and empty, and no view attached.
- **Scenario: new-tab-button-is-at-the-header-end** — in a 1200px header, once the layout has settled
  (two animation frames with the same boxes), with one tab, with three and with 20 (the tablist
  scrolling, scrolled to either end): "+" is 28×28, its right edge the header's content edge (its end
  padding from the header's right), whole inside the header and right of the tablist's box, at the same
  place every time; with one and three tabs each tab is 224px and the room between the last tab and "+"
  is free; with 20 the tabs are narrower than 224px and equal (the active one may be wider).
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
- **Scenario: chrome-row-holds-address-and-tools** — one `CHROME_ROW_HEIGHT_PX` row at the window's top
  holds every `CHROME_ROW` control in that DOM order, each centred in it, the render control inside the
  address bar's box, and no tab, tablist or New tab; the address bar is at most `ADDRESS_MAX_WIDTH_PX`, at least `--space-6` plus
  the gap from either group and centred between them (within a pixel); the bands and the page sheet
  come after the row.
- **Scenario: page-header-heads-the-page-sheet** — the page header is the page sheet's first child, at
  its top and as wide as it, `PAGE_HEADER_HEIGHT_PX` high; it holds every `PAGE_HEADER` control in that
  DOM order, each centred in it; New tab is the tablist's next sibling and the header's last child but
  the hidden render status, no render control is in it, and the tablist holds only tabs; the page frame
  starts right under the header and the page area `PAGE_FRAME.lip` under that (the lip), `--space-1`
  (`PAGE_SHEET_INSET`) in from the sheet's sides and foot; the tab's view starts at the page area's top.
  The tablist is centred in the header with its lip room counted (its top the header's, its foot the
  lip's), New tab in the header.
- **Scenario: active-tab-joins-the-frame** — with three tabs, the second active, in light and dark:
  each tab's foot is the header's foot (the page frame's top), the active tab's computed fill is the
  frame's and its border colour the frame's edge colour (`--page-edge`, opaque); the active tab's
  flares end on the frame's top edge inside the frame's straight part (the first tab's left flare at
  least `--r-md` right of the frame's left edge, so clear of its corner, and inside the page sheet), and
  the first tab starts `FOLDER_TAB.firstTabInset` in from the sheet (read once that tab is the selected
  one). The flares' boxes come from their computed offsets and both have generated content. The active
  tab's sides are the edge colour and its foot has no border, so the tab draws no line between itself
  and the frame (that its fill covers the frame's own edge there is paint order, which only the visual
  captures show). The colour scheme the scenario sets is put back even when it fails. How the join and a hovered
  neighbour look on screen is the visual captures' job, not this scenario's.
- **Scenario: chrome-row-tab-order** — with a page loaded in a background tab and the active one
  (Back and Forward enabled), Tab from Back walks Forward, Reload, the render control, the address bar,
  the SEO sidebar toggle, the AI agent's toggle and the Settings button, in that order, and Shift+Tab
  walks back; from the active tab Tab reaches New tab, and Shift+Tab walks back; the
  tablist's keys still work from the tab Shift+Tab lands on from New tab; the chrome row, the find bar's
  band, the SEO sidebar, the page header and the page area are in that DOM order; Mod+L (via the menu,
  as its accelerator does) focuses the address bar from the page.
- **Scenario: narrow-header-tabs-scroll** — in a 560px header with 12 tabs, every tab is at least
  `TAB_MIN_WIDTH_PX` wide and the tablist scrolls (its scroll width over its client width); the header
  stays `PAGE_HEADER_HEIGHT_PX` high, everything in it inside its box, New tab 28×28;
  the active tab is in view.
- **Scenario: tabs-shrink-then-scroll** — in a 1200px header: with 6 tabs the tabs are narrower than
  224px and the tablist does not scroll; with 20 tabs every background tab is exactly
  `TAB_MIN_WIDTH_PX` and the active one `ACTIVE_TAB_MIN_WIDTH_PX`, the tablist scrolls, New tab stays
  28×28 and inside the header. The row at 1280px keeps the address bar at
  `ADDRESS_MAX_WIDTH_PX`, whatever the tabs.
- **Scenario: narrowest-window-keeps-the-row-whole** — the window's minimum width less its frame's is
  `CHROME_MIN_CONTENT_WIDTH_PX + chromeRowInset(platform)` (a pixel more at a fractional display scale);
  with its content exactly that wide and several tabs, the row holds every `CHROME_ROW` control inside
  its box, the address bar is `CHROME_MIN_CONTENT_WIDTH_PX − CHROME_ROW_FIXED_PX` (364px, over
  `ADDRESS_MIN_WIDTH_PX`) wide and every tool 34×34; the page header is whole and its focused active tab
  whole in the tablist.
- **Scenario: narrowest-page-keeps-the-header-whole** — with the header at `PAGE_MIN_WIDTH` and at its
  least width (`PAGE_HEADER_LEAST_WIDTH_PX`, 198px) and four tabs: everything in it is inside its box,
  the tablist scrolls and is at least the active tab and its flares' and ring's room
  (2 × `FOLDER_TAB.listPadding`) wide, the active tab at least `ACTIVE_TAB_MIN_WIDTH_PX` and,
  focused, whole in the tablist; New tab 28×28.
- **Scenario: narrow-header-keeps-one-tab-readable** — with the header at its least width and one empty
  tab: the tab is `ACTIVE_TAB_MIN_WIDTH_PX` wide and its label `NEW_TAB_LABEL` is whole (`scrollWidth <=
  clientWidth`), "+" 4px after the tablist; after loading a page its title ("Page A") is whole and the header
  holds everything inside its box. At `PAGE_MIN_WIDTH` the one tab is its preferred 224px, its label
  whole.
- **Scenario: narrow-row-keeps-the-address-readable** — with a page loaded and the row at
  `CHROME_ROW_MIN_FIT_PX` (a test-only width): the address bar is `ADDRESS_MIN_WIDTH_PX` wide and
  unscrolled, and the page's scheme and host and `TYPICAL_ORIGIN` each measure, at the field's font, at
  most the input's client width; every tool is 34×34 inside the row. At `CHROME_MIN_CONTENT_WIDTH_PX` the
  address bar is wider than `ADDRESS_MIN_WIDTH_PX`; at 1280px it is `ADDRESS_MAX_WIDTH_PX`.
- **Scenario: focus-never-scrolls-the-row** — with the row made narrower than its contents (a test-only
  width on it), focusing the clipped Settings button (the row's last control) leaves the row's `scrollLeft` at 0 and Back
  at the row's left padding.
- **Scenario: chrome-row-is-the-title-bar** — on macOS and Windows the content starts at the window's
  top (content bounds' top and height equal the window's) and the Window Controls Overlay is visible;
  on macOS Back starts at the overlay's `titlebar-area-x`, which is `TRAFFIC_LIGHTS_ZONE_PX`, the
  overlay's height is the row's (the lights' box) and the lights' position is `TRAFFIC_LIGHT_POSITION`
  or `WIDE_TRAFFIC_LIGHT_POSITION` depending on their native size. On Windows the last tool ends at least `WINDOW_DRAG_STRIP_PX`
  left of the caption buttons (the overlay's titlebar area's right edge, `CAPTION_BUTTONS_WIDTH_PX` from
  the window's right edge) and the overlay is the row's height; on Linux there is no visible
  overlay and the row's padding is `--space-4` at both ends. On all three the row's `app-region` is
  `drag` and every control in it (each `CHROME_ROW` control's element and every focusable element in the
  row) resolves to `no-drag` on itself or an ancestor inside the row; with three tabs open nothing in
  the page header, nor any ancestor of it, resolves to `drag`.
- **Scenario: page-cannot-drag-the-window** — a page whose style sheet and inline style set
  `app-region: drag !important` on its root, body, a button, the button's `::before` and an element in
  a shadow tree: on macOS and Windows all five resolve `none`, and again in the next document the
  tab loads; on Linux they stay `drag` (nothing is inserted; the frame ignores them).
- **Scenario: wide-window-buttons-fit-the-row** — Only a visible native overlay with the measured
  100 × 54 zone requests `settings.fitWindowButtons`. Main takes the window ID from the verified
  sender and supplies the fixed position itself. Never allow a custom coordinate or a different
  window ID. The resulting 94 × 56 zone must not retrigger the adjustment.
- **Scenario: fullscreen-row-takes-the-full-width** (macOS) — in native fullscreen the traffic lights'
  inset is gone: Back starts at the row's `--space-4`; leaving fullscreen brings the inset back.
- **Scenario: arrow-focus-brings-the-whole-tab-in** — in a 1280px window with 20 tabs and the first
  active, ArrowRight from tab to tab past the tablist's visible edge, then ArrowLeft back: after each
  move the whole focused tab (× included) is inside the tablist's box.
- **Scenario: narrowing-keeps-the-active-tab-in-view** — three tabs, the third active and whole in a
  1200px header, focus in the address bar (not in the strip): the header narrowed straight to its least
  width leaves the whole active tab (× included), with its flares, inside the tablist, and focus in the
  address bar. Then with twelve tabs in a 560px header, the last active at the tablist's end: the header
  narrowed by one flare's width (less than the tablist's end padding, so the tab's own box stays in
  view) is scrolled until the tab's right flare is inside the tablist again.
- **Scenario: delete-keeps-focus-on-the-neighbour-tab** — Delete on the active tab whose right
  neighbour is an empty tab, and again on one whose right neighbour shows a page: focus stays on the
  neighbour's `role="tab"` (neither the address bar nor that page's WebContents takes it), and
  ArrowLeft then moves focus within the strip.
- **Scenario: delete-at-the-minimum-keeps-the-survivor-whole** — with the header at `PAGE_MIN_WIDTH` and
  20 tabs, the first active: ArrowRight, then Delete; the whole focused survivor (× included) is
  inside the tablist.
- **Scenario: tab-into-a-half-visible-active-tab** — with the tablist scrolled so the active tab is
  half out of it, Shift+Tab from New tab into the active tab brings
  the whole tab (× included) inside the tablist.
- **Scenario: below-the-minimum-the-address-bar-gives-way** — with the row 480px wide (a test-only
  width, as a tiling window manager may impose), every tool is 34×34 and inside the row and the address
  bar is narrower than `ADDRESS_MIN_WIDTH_PX`; at 324px (`CHROME_ROW_FIXED_PX` + 24) every tool is still
  34×34 and inside the row.
- **Scenario: focused-tab-ring-shows-in-scrolled-tablist** — in the 560px header with 12 tabs, keyboard
  focus moved to the first and to the last tab (Home, End) scrolls it into view with its ring's 4px all
  round inside the tablist's box (its foot's part on the frame's lip).
- **Scenario: background-page-close-closes-tab-e2e** — a background tab whose page calls
  `window.close()` disappears from the strip; the active tab and its view stay.
- **Scenario: max-tabs-shows-notice** — at `MAX_TABS` tabs one more new tab is refused and the
  status bar shows the `tab-limit` message.
