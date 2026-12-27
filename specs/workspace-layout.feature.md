# Feature: The workspace's layout (floating sheets)

Spec: `specs/workspace-layout.spec.ts` (`WORKSPACE_GAP`, `SHEET_RADIUS`, `workspaceRowChrome`,
`workspaceRowWidth`, `pageViewRadius`, `RENDER_DEVICE_OUTLINE_RADIUS`, `WORKSPACE_SHEETS`,
`PAGE_AREA_COLLAPSES`, `NARROW_WINDOW`, `SEO_BODY_NARROW_PADDING`, `WORKSPACE_GAP_TIGHT`,
`TIGHT_WORKSPACE_BELOW`, `workspaceGap`, `NARROW_PANEL_WRAPS`, `PAGE_FRAME`). Signal step 3, the last surface: how the pieces sit in the window, not their
interiors (`design-tokens.feature.md`). Source: the approved canvas's light and dark main screens, its
agent, Settings and palette screens, and its token sheet (`--r-lg`: "sheets, rail, page card,
palette"). Code: `apps/desktop/src/renderer/styles.css` (Layout, Workspace, Page area, SEO sidebar,
DevTools drawer, the sheets of the page column), `components/agent/agent.css`, `sidebar-layout.ts`,
`components/devtools/DevtoolsDrawer.tsx`, `render-profile-view.ts`; main:
`apps/desktop/src/main/browser/controller.ts` (`applyBounds`). Each line maps to one named test.

## Decisions
- **Floating sheets.** The workspace (between the chrome row, with any band under it, and the status
  bar) is the window's `--bg-window` holding rounded sheets, left to right: the SEO rail, the SEO
  sheet while the sidebar is open, the page sheet, and the agent panel while it is open. Collapsed,
  the agent takes no room (no rail and no gap: the page sheet reaches the workspace's right inset;
  its toggle is the chrome row's, `agent-panel.feature.md`, Toggle). The
  sheets are `WORKSPACE_GAP` (`--space-3`, 8px) apart and the same in from the window's left and
  right edges (the workspace's inline padding), but in a workspace narrower than
  `TIGHT_WORKSPACE_BELOW` (700px), where they are `--space-1` (A narrow window); none at the top (the chrome row's own room, or a
  band's `--space-3` margin under it) or at the bottom (the status bar's). The gaps replace the rules
  that ruled the pieces off: the workspace's top `--divider`, the sidebar's right edge, the panel's
  left edge, the agent panel's left edge, the status bar's top rule and the DevTools drawer's top
  edge are gone.
- **The page sheet** (plan v4 D1; `tabs.feature.md`, The page header). A `.page-sheet` takes the page
  column's place in the workspace row (its flex rules and `min-width: min(var(--page-min-width), 100%)`)
  and holds, in order, the page header (the tabs and New tab) and the page frame. It is `--bg-sheet`
  with `--e-sheet` and `--r-lg`, clips to its corners, and its forced-colours edge is a 1px transparent
  **outline** (outside the box), so its inset is exactly `PAGE_SHEET_INSET` (`--space-1`, 4px) and the
  frame's and page card's `PAGE_CARD_RADIUS` (`--r-md`, 12px) is concentric with its 16. It declares
  the frame's edge colour (`PAGE_FRAME.edgeProperty`, `--page-edge`), which the frame and the active
  tab both read.
  The page column keeps every child and rule it had (`PAGE_AREA_COLLAPSES`, the bands and the sheets
  that replace the page, the palette's parent) and has no padding: the frame's margin
  (`0 --space-1 --space-1`) is the one inset, in one place, that a collapsed page area cannot double.
  `PAGE_MIN_WIDTH` (320) is the sheet's outer width:
  the page column's minimum is 0 and the page area keeps none of its own, so the view may be 312px
  wide; no sidebar arithmetic and no narrow-window constant moved.
- **The page frame** (`PAGE_FRAME`; Tab Strip, `tabs.feature.md`, The page header). A
  `.page-frame` right under the page header holds, in order, the render notes row while open
  (`render-profile.feature.md`, The notes row: it pushes the page column down) and the page column. It
  is `--bg-surface` at `--r-md`, `PAGE_SHEET_INSET` in from the sheet's sides and foot (its margin), a
  flex column that takes the sheet's height under the header, and its top is a lip: `--space-1`
  (`PAGE_FRAME.lip`) of padding above whatever comes first in it. Its edge is `PAGE_FRAME.ring`, a 1px
  box-shadow of `--page-edge` outside its box (the page card inside keeps the sheet's inset, so no
  bounds moved sideways), with a transparent 1px outline as the edge forced colours draw. `--page-edge`
  is `PAGE_FRAME.edgeColour`, the theme's `--text` at 12% over `--bg-sheet`.
  The Page Frame sits below the Tab Strip with an independent outline. Main measures the
  Page Card inside the frame so the native view follows the inset.
  - **Everything between the tabs and the page is inside the frame.**
    1. **A page** (the default): the lip, then the page card (`.page-area`) filling the frame's width,
       its foot on the frame's foot. The native view's corners stay rounded (`pageViewRadius`, 12):
       behind its top corners is the frame's `--bg-surface`, so lip and page read as one card, on a
       white page and a black one; its bottom corners are the frame's.
    2. **The new-tab view, the error and crash panels**: they fill the page card, as before.
    3. **The render notes row** (`render-profile.feature.md`): the first thing in the frame, under the
       lip, on the frame's `--bg-surface` (its own fill is the same token), `--space-1` in from the
       frame's sides with `--space-1` under it, then the page card. Its 1px border is the frame's edge
       colour (`--page-edge`): the row and the page under it share the frame's fill and the page card
       draws no ring, so without it the browser's notes would read as part of a white page. Its
       `min(30%, 120px)` is now of the frame (the box it is in).
    4. **The command palette's band** (`command-palette.feature.md`): at the top of the page column,
       under the lip (or the notes row), transparent, so it is the frame's `--bg-surface`; its
       `--e-ring` card is now `--space-1` in from the frame's sides too (padding `0 --space-1
       --space-1`), so its ring never lies on the frame's edge.
    5. **The sheets that take the page's place** (History, Projects, the screenshot editor, Settings,
       Help's frame with Crawl and AI answers): they stand where the page card stands, under the same
       lip, filling the frame's width to its foot at `--r-md`, their fills their own (Settings keeps
       its `--bg-sheet`), with no ring of their own. Where a sheet's fill is not the frame's (Settings),
       the lip and the frame behind the sheet's rounded top corners show as `--bg-surface`: the active
       tab joins that band, not the sheet's own fill, as it joins the lip above a page.
    6. **A Projects capture run's band**: a `--bg-surface` sheet under the lip, `--space-1` above the
       page card, inside the frame, with a 1px line in the frame's edge colour under it
       (`box-shadow: 0 1px 0 var(--page-edge)`), which sets the band off a white page as the notes row's
       border does. Its foot is square, so the line is a straight rule from one side of the frame to
       the other.
    7. **The render menu's custom field** (`.page-header[data-mode='custom']`): it takes the header's
       place (wrapping to more rows); there is no tab to attach, and the frame, its lip and its top edge
       stay right under the header, wherever its foot is.
    8. **HTML fullscreen**: the view fills the window (radius 0) and covers the header and the frame;
       nothing changes.
    None needed a new layout track or main-process bounds maths: one wrapper element in `App.tsx`
    around the notes row and the page column.
- **Sheets** (`WORKSPACE_SHEETS`): every one has its `radius` corners and clips its content to them.
  The SEO rail, the SEO sheet, the page sheet, the open agent panel and the DevTools drawer are
  `--r-lg` (`SHEET_RADIUS`); the page frame, the page card and the sheets that fill the page column
  in its place are `--r-md` (`PAGE_CARD_RADIUS`), inside the page sheet. The SEO rail, the SEO sheet, the open agent
  panel and the DevTools drawer are `--bg-sheet` with `--e-sheet` ("rail, sidebar, agent panel")
  and a transparent 1px border inside their own widths (forced colours drop the shadow and repaint
  the fill, and draw the border). The page frame is `--bg-surface` with `PAGE_FRAME.ring`; the page
  card (`.page-area`) is `--bg-surface` with no elevation (the frame's ring is its edge; it had
  `--e-ring`, as on the canvas, before the folder tabs); the sheets that fill the page column in its
  place (History, Projects, the screenshot editor, Settings, and Help's frame, which also holds Crawl
  and AI answers) keep their own fills and take the page card's shape: `--r-md`, no elevation. Their
  forced-colours edge (and the frame's) is a
  transparent 1px **outline** outside the box: the native view covers the page card's whole box,
  border included, and a border would move the sheets' content. The SEO sidebar's and agent panel's
  wrappers (`.seo`, `.agent`) are plain flex boxes with no fill or edge of their own; the SEO sidebar
  holds its rail and sheet `WORKSPACE_GAP` apart. A rail's items keep their place inside its border
  (1px less padding). The collapsed agent has no sheet, as on the canvas, which draws no collapsed
  agent: its toggle and badge are in the chrome row, the badge's halo the row's `--bg-window`.
- **The page card and the native view.** The tab's `WebContentsView` is laid over exactly the page
  card's box (the page area, as before: `setPageBounds`), with no gap and no overlap, and main rounds
  its corners to the card's: `pageViewRadius` through `View.setBorderRadius()` (Electron 45: one
  radius for all four corners, in DIPs, so it matches at 1× and 2×; on Linux, Windows and macOS). Main
  sets it with the view's bounds (`applyBounds`), so it follows every state: `PAGE_CARD_RADIUS` (12;
  `SHEET_RADIUS`, 16, before the page sheet) in the workspace, 0 in HTML fullscreen (the view fills the
  window: no gap, no corner), with or without a render profile: there is no frame around a profiled tab's
  view (the Browser-menu plan, D6; it took 4px off the corner, 8, until the render control replaced it).
  Without a device preset the view fills the card; a device preset's view stays `DEVICE_FIT_INSET` (4px)
  inside it on every side (`fitRenderViewport`), with the card's corner, and its outline, one pixel
  outside it in that room, follows the view's corner: `RENDER_DEVICE_OUTLINE_RADIUS`, derived as the
  view's radius + 1 (13).
  The cut-out corners still take the page's clicks (Electron's note); they lie inside the card's box.
- **The card's box is reported whenever it changes.** The page area reports its box to main on
  every resize, and now also when it moves without changing size: in a window too narrow for the
  panels at their minimums the page is held at `PAGE_MIN_WIDTH`, so opening or collapsing a pane
  moves it sideways at one size. It observes the row's other sheets (the SEO sidebar, the agent
  panel) as well as itself. (Before, the view stayed where the card had been.)
- **Window chrome width.** Inside the workspace's inset the row spends `workspaceRowChrome` on
  anything but the page and the open panels (the SEO rail and the SEO sidebar | page gap, plus the
  rail | sheet gap while the SEO sheet is open and the page | agent gap while the agent panel is). `sidebar-layout.ts` counts it where it counted the two 1px edges, so each panel
  still gives way before the page goes under `PAGE_MIN_WIDTH`, in the same order (the agent panel to
  its minimum, then the SEO sheet). In the tiled 776px window with the SEO sheet open and the agent
  collapsed, the SEO sheet keeps its 360px and the page is 336px (with the collapsed agent's 40px rail
  and its gap the sheet narrowed to 328px beside a 320px page); at the 664px minimum (tight gaps) the
  page keeps 320 and the sheet is 280px, at the 626px and 588px minimums the row had before (which a
  tiling window manager may still impose) 242px and 204px (160 at 588 with the collapsed agent's rail);
  with the sidebar collapsed the page is 704px at 776 and 604px at 664. The gaps never touch the
  chrome row, whose width rules (`tabs.feature.md`) are unchanged, so no control leaves the row.
  `sidebar-layout.ts` and the DevTools drawer count the gap the workspace's width gives
  (`workspaceGap`); main's bounds come from the page card's measured box, so they follow.
- **A narrow window** (`NARROW_WINDOW`). The collapsed agent panel renders nothing in the row, so
  nothing of it can be squeezed (its 40px rail needed `flex: none` on its wrapper, where flex shrink
  had squeezed it to 24px and cut the rail's corner and toggle). Below the panel's
  minimum (`SIDEBAR_PANEL_WIDTH_RANGE.min`, a 298px content box inside its border; only a window too
  narrow for it gets there) the SEO body's padding is `--space-1` (`SEO_BODY_NARROW_PADDING`, a
  container query on the panel), not the canvas's `--space-5`.
  **Tight gaps** (`WORKSPACE_GAP_TIGHT`, the owner's choice on #52, round 2). In a workspace narrower
  than `TIGHT_WORKSPACE_BELOW` (700px: where, with `--space-3` gaps and the agent collapsed, the SEO
  sheet would fall under its minimum beside the page's; 748px while the collapsed agent was a rail),
  every gap and inset of the workspace is
  `--space-1` together: the window's edges, rail | sheet, sheet | page, page | agent, the DevTools
  drawer's gap, and the bands' inset and gap above the workspace, so their edges stay on the sheets'.
  The two gaps inside the page column above the page card (the command palette's band and a Projects
  run's band) are the page sheet's `--space-1` at every width: they cost no width, and Projects' rules keep to its own container's
  queries (`projects-sheet-stacks-by-its-own-width`). One rule:
  `@container chrome (width < 700px)` on `.chrome` (`container: chrome / inline-size`), whose width
  is the workspace's (its stack spans the chrome's one column); the DevTools drawer's section
  (`devtools-styles-are-delimited`) and the agent's stylesheet repeat the same query for the drawer
  and the separator. Corners stay `--r-lg` and the native view's radius is unchanged. At
  the 664px minimum the sheet is 280px and its body's content box 270px, less its vertical
  scrollbar; at 626px and 588px (below the minimum: a tiled window) 242px and 204px, content 232px
  and 194px. Round 1 set the
  rules below at 588px with the collapsed agent's rail, a 160px sheet (content 150px, 140px beside
  the scrollbar): the room was accepted; what costs the text is the parts that
  keep everything on one line, so under the panel's minimum (the same `seo-panel` query) they wrap
  (`NARROW_PANEL_WRAPS`): Overview's score line and its strips wrap (surface polish 6 drew the scores as
  strips, with no ring to stand beside; `seo-sidebar.feature.md`, Overview), the
  Visibility panel's AI-readiness score row puts its ring above its words (`ai-readiness.css`), a section head puts its badge under its title, and the
  panels' toggles and actions wrap a long label onto a second line, their height automatic from
  `--h-chip` up. The bar, agent collapsed at the minimum (set at 588px with the rail, and held at 664,
  626 and 588px without it): Overview's, On-Page's, Links' and Changes' bodies
  don't scroll sideways (as on `main`) and Overview's first card clips no more words than `main`'s
  (1); Page Speed, Content and Visibility scrolled sideways on `main` too. Measured: Overview, On-Page
  and Links no longer scroll and Overview's first card clips no word. Changes' capture card stacks too
  (round 3): its Screenshot row puts the kinds under their label and the kinds run as rows (they were
  three columns, about 26px short, their labels overlapping), their group's corner `--r-lg` in place
  of the shared segmented control's pill (a pill three rows tall was drawn as a disc), and the Project picker puts its select
  under its label (12px short), so Changes doesn't scroll sideways either. None of this applies at a
  width the panel's minimum fits, so nothing changes at 700px and wider.
  Two consequences of the tight layout, deliberate: the SEO separator's 8px hit area covers the
  panel's last 4px, which with classic scrollbars (Linux, Windows) is its border and about 3px of the
  body's scrollbar, so pressing the scrollbar's right edge under 700px starts a resize (the separator
  can't reach under the native view on the other side); and crossing 700px is a step, not a slope:
  the tight gaps free 16px (the two insets and two gaps, the agent collapsed), so at 699px the SEO
  sheet is 15px wider than at 700px and the page card starts 3px further right.
  Options that change behaviour (the sheet opening collapsed, the page giving way) were not needed.
  The window's minimum is 664px with six controls in the Chrome Row (`tabs.feature.md`;
  626px with the agent's toggle alone, 588px before). At the default 1280px window nothing moved but
  the rail: the gaps and inset are `--space-3`, the SEO sheet its 360px, and the page card takes the
  rail's 40px and its gap.
- **Resizing.** A pane's separator (`.pane-separator`) moves from the pane's own edge into the gap
  beside the page, its 2px line in the middle of the gap (still only on hover, drag and focus). It is
  8px wide (`--space-3`) at every width: with `--space-3` gaps it fills the gap; with tight gaps it
  covers the 4px gap and the pane's own 4px edge beside it (never the page card, which the native view
  covers), so its hit area and focus line stay as they were. Drag, keys, ranges and storage are
  unchanged.
- **Over the workspace, not in it.** The Permission Prompt Bar and Find Bar are drawn in the floating view
  (`floating-view.feature.md`): they take no room, and no sheet or page card moves for them. They were bands above
  the workspace that pushed it down.
- **The command palette's band** stays at the top of the page column, pushing the page card down. It
  is transparent (the page frame shows through; the page sheet before Tab Strip, the window's
  fill before that) and its card is `--r-md` with `--e-ring`. Its padding is `0 --space-1 --space-1`
  (the canvas's `--space-3` until the page sheet; `0 0 --space-1` until the folder tabs put it inside
  the frame, whose edge its card's ring would have lain on): the card spans the band's width up to
  `--palette-width`, centred. The band's height (`PALETTE_SHEET_HEIGHT`) and the page's minimum below it
  are unchanged (`command-palette.feature.md`).
- **Sheets in the page column.** History, Projects, the screenshot editor, Settings and Help (and
  Crawl and AI answers in Help's frame) fill the page column as before, as rounded sheets under the
  frame's lip; the page
  area under them is zero-high and hidden (`PAGE_AREA_COLLAPSES`: `visibility: hidden`, so its ring
  and outline do not draw a line at the column's foot). A Projects capture run is a band of
  `--projects-run-band` above the page card, now a sheet with `--space-1` (`PAGE_SHEET_INSET`; it was
  `WORKSPACE_GAP` before the page sheet) under it in place of its `--divider` rule. The error and crash panels and the new-tab view fill the page card and are clipped
  to its corners.
- **The DevTools drawer** is a sheet under the workspace row, `WORKSPACE_GAP` below it and as wide as
  the row; it keeps the page at least `DEVTOOLS_HEIGHT.pageMinVisible` above it, gap counted (its CSS
  `max-height` and the drawer's column both take the gap off). Its resize edge stays its top 6px.
- **Status bar.** Full width under the workspace on the window's fill, with no rule and no fill of its
  own (the body's `--bg-window` shows through), so the sheets' edges and shadows show over it.
- **The workspace clips 1px outside itself.** Each sheet clips its own content. The workspace's stack
  clips its sheets' ink 1px outside its box (`overflow: clip` with `overflow-clip-margin: 1px`, where
  it was `overflow: hidden` at its edge): the sheets' 1px rings show, and their `--e-sheet` shadows
  stop there. Chromium sizes a shadow's ink at about 1.5 times its blur, so unclipped they reached
  about 16px up into the chrome row, over the address bar, which Chromium composites (it overlaps the
  text caret's layer). Anything painted later that overlaps a composited layer is composited too, and
  text in a layer that isn't opaque loses its subpixel (LCD) antialiasing: on CI's 1x renders the
  tab, the SEO header and the agent panel's text turned greyscale. What the clip cuts is under 1%
  opaque above the sheets; below them the canvas's status bar covers the shadows, so the canvas draws
  none there either. The row inside doesn't clip.
- **Entrance animations end.** A sheet's or a card's entrance animation (`seo-panel-in`,
  `agent-panel-in`, `palette-in`, `mark-in`, `panel-in`, `prompt-in`) fills `backwards`, not `both`:
  each ends at the element's own style, so nothing changes on screen, but an animation that stays in
  effect keeps its element composited, and Chromium assumes a composited transform animation overlaps
  what a sheet's shadow now reaches (the new tab's mark composited the agent panel beside the page
  card). The Search Console panel's two (`.gsc` and its calendar `.gsc-cal`, `panel-in`), which waited
  for PR #50's stylesheet to land, fill `backwards` too: neither sets a transform or an opacity of its
  own, so neither needs the animation's end state.
- **Where the canvas and the app differ.** The canvas draws the SEO sheet's body 16px in, and the
  frame's PR left that to this one (the panels' interiors kept their width until their own PRs, all
  now in): the body's padding is `--space-5` (it was `--space-4`), so every panel's content is 8px
  narrower. The canvas also stands Overview's cards 16px apart; each panel's PR decided its own cards
  stand `--space-4` apart (their wrappers' gaps), so they stay, as do the body's and the skeleton's
  gaps. The canvas has no DevTools drawer, render-profile frame, Projects run band or narrow window;
  those follow the rules above.

## Known differences
- **`devtools-drawer-light`'s tab text is greyscale** where the base's had subpixel (LCD)
  antialiasing; dark keeps it. A CI probe (run 43893592708) in that capture found no layer for the
  tab in either theme, light greyscale both before and after dark (so not capture timing), and 16
  other layers composited for overlap in that state (the rail's scroller, the SEO sheet, the page
  card, the agent rail (since removed), the drawer, the separator, the palette's status). The cause wasn't found; the
  baseline keeps the render.

## Scenarios
- **Scenario: workspace-layout-values** (`apps/desktop/src/__tests__/chrome-grid-styles.test.ts`) —
  `WORKSPACE_GAP` and `SHEET_RADIUS` are their tokens' values in `SIGNAL_TOKENS`;
  `workspaceRowChrome` counts the SEO rail and one to three gaps (the page | agent gap only while the
  agent is open, nothing else for the collapsed agent); `workspaceRowWidth` takes the inset off
  both sides; `pageViewRadius` is 12, 0 in fullscreen, with or without a render profile;
  `RENDER_DEVICE_OUTLINE_RADIUS` is that radius + 1, 13, and the outline's `rx` reads it.
- **Scenario: workspace-is-padded-and-gapped** (same file) — `.workspace-stack` has inline padding
  `--space-3` and no block padding, no border, and clips 1px outside itself (`overflow: clip`,
  `overflow-clip-margin: 1px`); `.workspace` and `.seo` have
  `gap: var(--space-3)` and no border, fill or overflow clip; `.agent` has no border or fill; the
  status bar has no border and no fill; no rule in any renderer stylesheet draws a `--divider` edge on
  `.workspace-stack`, `.seo`, `.seo-panel`, `.agent`, `.status-bar` or `.devtools`; the command
  palette's band is padded `0 --space-1 --space-1` and transparent, its card `--r-md`, and a running Projects
  band's bottom margin is `--space-1`; that band has a square foot with a `0 1px 0 var(--page-edge)`
  line under it, and the render notes row a `1px solid var(--page-edge)` border.
- **Scenario: page-sheet-holds-the-header-and-the-page-column** (same file) — `.page-sheet` is a flex
  column, `flex: 1 1 auto`, `min-width: min(var(--page-min-width), 100%)`, `min-height: 0`, and declares
  `--page-edge` as `PAGE_FRAME.edgeColour`; `.page-frame` is a flex column, `flex: 1 1 auto`, `min-width:
  0`, `min-height: 0`, its margin `0 --space-1 --space-1` (`PAGE_SHEET_INSET`) and its top padding
  `PAGE_FRAME.lip`; `.page-column` has no padding, `min-width: 0`, and `.page-area` sets no minimum
  width; `SHEET_RADIUS` less `PAGE_SHEET_INSET` is `PAGE_CARD_RADIUS` (concentric corners); in `App.tsx`
  the page sheet holds the page header, then the page frame with the render notes row and the page
  column with the page area, between the SEO sidebar and the agent panel.
- **Scenario: sheets-are-rounded-and-raised** (same file) — every `WORKSPACE_SHEETS` entry resolves
  (its stylesheet, then `styles.css`, which loads last) its `radius` as its border radius (`--r-lg`
  for the page sheet and the sheets beside it, `--r-md` for the page frame, the page card and the
  sheets that replace it), its `fill` as
  its background, its `elevation` as its box-shadow (`PAGE_FRAME.ring` for the frame, none for what is
  inside it), its edge (`border: 1px solid transparent`, or
  `outline: 1px solid transparent`) and an overflow that clips (`clip`, or the `hidden` / `auto` it
  had).
- **Scenario: page-area-collapses-hide-it** (same file) — every rule that sets the page area's
  `height: 0` is in `PAGE_AREA_COLLAPSES` and sets `visibility: hidden`; the Projects run's rule that
  gives it back its height sets `visibility: visible`.
- **Scenario: narrow-window-styles** (`chrome-grid-styles.test.ts`) — no renderer stylesheet styles a
  collapsed agent (`.agent[data-open='false']`, the retired `.agent-rail`): it renders nothing; `.seo-panel` is the `seo-panel` inline-size container, and only under
  `SIDEBAR_PANEL_WIDTH_RANGE.min` less its 2px of border is `.seo-body`'s padding
  `SEO_BODY_NARROW_PADDING`, and each `NARROW_PANEL_WRAPS` rule wraps there (its stylesheet's
  `seo-panel` query) and nowhere outside it, the query coming after every top-level rule of each
  selector it overrides (at the same weight the later rule wins: written before them, it had no
  effect on the toggles); no rule styles a render-profile frame round the view (`.render-frame`, its
  header, its art or device rect): a device preset's outline (`.render-outline`) is all it draws.
- **Scenario: entrance-animations-end** (same file) — no rule in any renderer stylesheet runs an
  animation with `both` or `forwards` fill.
- **Scenario: narrow-window-keeps-the-sheets-whole** (e2e `workspace.e2e.ts`) — the chrome laid out
  `NARROW_WINDOW.width` (664px) wide, and again at the earlier minimums 626px and 588px, with the SEO sheet open on
  Overview and the agent collapsed: no agent panel is rendered and the page card ends
  `WORKSPACE_GAP_TIGHT` from the chrome's right edge, the gaps between the
  sheets `WORKSPACE_GAP_TIGHT`, the SEO sheet the row less the page's minimum and `workspaceRowChrome`
  (280px; 242 at 626, 204 at 588), the page `PAGE_MIN_WIDTH`. At 664px the SEO Sheet footer keeps
  the audit time and Quick open on one line for both one- and two-digit hours, including seconds and AM or PM.
  The workspace's gap is `WORKSPACE_GAP_TIGHT` at a chrome one pixel
  under `TIGHT_WORKSPACE_BELOW` and `WORKSPACE_GAP` at it and in a 776px chrome; the SEO body's
  padding is `--space-1` (it is `--space-5` at a width the panel's minimum fits); on Overview the
  body doesn't scroll sideways, and neither the score card's text column (and each line in it) nor
  the first toggle or action overflows its own box (`scrollWidth <= clientWidth`: text clipped inside
  its box counts, which comparing boxes with the body's edge missed); the first card holds the
  health score beside its words and a mark for every check area, each at least 8px wide inside the
  card, `--space-4` over the findings, and no text in the card is cut (`cutText`); on Changes the body doesn't
  scroll sideways and neither each screenshot kind (and its label) nor the Project picker (its label
  and select) is cut inside its own box. The visual set's `narrow-window` capture draws Overview.
- **Scenario: default-width-keeps-its-layout** (same file) — the chrome laid out 1280px wide with the
  SEO sheet open: the inset and gaps are `WORKSPACE_GAP`, the SEO sheet `SIDEBAR_PANEL_WIDTH`, and with
  the agent collapsed the page card ends `WORKSPACE_GAP` from the chrome's right edge (the row less
  `workspaceRowChrome` and the sheet); with it open the agent panel is `AGENT_PANEL_WIDTH` wide,
  `WORKSPACE_GAP` past the page card and from the edge, and the page card is as much narrower as the
  panel and its gap.
- **Scenario: separators-sit-in-the-gap** (same file) — `.pane-separator` is `WORKSPACE_GAP` wide
  with its line centred; the SEO separator sits `WORKSPACE_GAP` past the sidebar's right edge, the
  agent's as far past its left.
- **Scenario: tight-gaps-switch-together** (same file) — `.chrome` is the `chrome` inline-size
  container; every `@container chrome` query in the renderer's stylesheets is
  `(width < TIGHT_WORKSPACE_BELOW px)`, and together they set `--space-1` for each gap and inset that is
  `--space-3` outside them: the stack's padding, the row's and the SEO sidebar's gap, the drawer's
  margin and its `max-height`, the four bands' margin, and both separators' offsets, their lines
  centred in the 4px gap.
- **Scenario: pane-room-counts-the-gaps** (`renderer/__tests__/sidebar-layout.test.ts`) —
  `roomForPanes` is the row less `PAGE_MIN_WIDTH` and `workspaceRowChrome` with the layout's gap (the
  tight one in a narrow workspace); the shrink order and `paneMax` follow.
- **Scenario: drawer-keeps-the-page-gap-counted** (`renderer/__tests__/devtools-view.test.ts`) — the
  drawer's column is its parent's height less the workspace's gap (`WORKSPACE_GAP`, or the tight one).
- **Scenario: page-view-is-rounded** (`main/browser/__tests__/controller.test.ts`) — with its bounds
  main sets the view's radius to `pageViewRadius`: 12 in the page area, 0 in HTML fullscreen (notice
  and full), 12 again on leaving it; one radius with each `setBounds`.
- **Scenario: profiled-view-keeps-the-card-corner** (`main/browser/__tests__/render-profile.test.ts`) —
  12 while the tab has a render profile with a device preset (the page area resized too), and once it
  is reset.
- **Scenario: page-view-matches-the-card** (e2e `workspace.e2e.ts`; Linux, Windows and macOS) — in
  each state (the SEO sidebar open and collapsed, at its narrowest and widest; the agent panel open
  and collapsed; the find bar, which leaves the card where it is, and the render notes row; the DevTools
  drawer; the palette's band; two window sizes; a narrow chrome with the page held at its minimum,
  the agent panel opening and collapsing beside the open SEO sheet; with the agent collapsed the card
  reaches the workspace's right inset) the view's bounds equal the page card's box (`x`, `y`,
  `width`, `height` each within 1px), the sheets beside it stand `WORKSPACE_GAP` off it, and the
  radius main last set on the view is `pageViewRadius` of that state, read from a spy the test puts on
  the `View` prototype's `setBorderRadius` (Electron has no getter: this proves the value main passed
  on each OS, not the drawing, which `page-view-corner-is-drawn-rounded` checks); with a render profile and
  no device preset the view still fills the card, and with a device preset it sits `DEVICE_FIT_INSET`
  inside it (`fitRenderViewport`), both with radius 12; in HTML fullscreen it fills the window with
  radius 0, and gets 12 back on leaving. The permission prompt keeps its own e2e
  (`permissions.e2e.ts`: the page's view doesn't move); the Update Notice floats beside the SEO Rail
  without moving the Page Card (`update-client.feature.md`).
- **Scenario: page-view-corner-is-drawn-rounded** (e2e `workspace.e2e.ts`; Linux, Windows and macOS; skipped on
  a Wayland desktop, whose screen capture waits for a person through a portal) — that the corner is drawn
  rounded, not only asked for: a page of one flat colour (`#ff00ff`, the same in an RGBA and a BGRA bitmap) in
  the default state, the window inside its display's work area and in front, the view lined up with the card
  (as above, radius 12). Main captures the screen (`desktopCapturer`, `types: ['screen']`, at the display's
  device pixels) and, at each of the view's four corners, along the diagonal into the view: the pixel one in
  is not the page's colour (a square corner's would be), the pixel half the radius in is, and the first page
  pixel is within two pixels of where the 12px arc crosses the diagonal (`12 × (1 − 1/√2)`, 3.5px, times the
  scale; 16px and 4.7px before the page sheet). The capture of the view and a margin is attached to the report. First run, CI probe 44184038657:
  on the Linux (xvfb), Windows and macOS runners alike, at 1×, the first page pixel is 5px in at every corner
  and one pixel in is the window's background; with the radius forced to 0 under the spy (probe 44184888383),
  it fails on each, one pixel in the page's colour.

## Switching docks on a narrow Workspace

- **Scenario: narrow-docks-preserve-work** — If both minimum dock widths,
  the icon SEO Rail, the minimum Page Sheet and the gaps cannot fit, show
  only the dock the user asks for. Opening a panel from the SEO Rail or
  Command Palette takes the place of the Agent Panel. The Agent toggle or
  a new approval can take it back. A folded dock is hidden and inert.
  Preserve the unsent draft, active SEO Panel and its filter or finding.
  The toggles describe the visible docks and the Page Card still matches
  its native view. Closing the visible dock restores the folded one.
- **Scenario: resizing-keeps-the-focused-dock** — With both open, narrowing
  past the minimum keeps the dock being used (prefer the Agent Panel when
  focus is elsewhere). Restore both when there is room again. Never write
  a preferred width on a window resize. If both minimum widths fit, a user
  may explicitly open both even after automatic folding on Agent Panel open.
- **Scenario: folding-the-active-dock** — When the menu opens the SEO Sheet
  over a focused Agent Panel, return focus to the Agent toggle in the Chrome
  Row. If an approval folds the SEO Sheet while the user is typing there,
  move focus to that panel's SEO Rail item, or More panels if unpinned.
  Keep focus where the user moved it if the new target is visible.
  A folded or closing dock has no live separator. If a drag was under way,
  finish it once and keep its last width. Opening the dock again starts
  with no drag, even if the pointer button is still down.
  Switching with focus on neutral chrome must not focus the Agent toggle.
- **Scenario: a-closed-panel-forgets-focus** — Closing the Agent Panel
  clears its previous focus even if its focused resize handle disappeared
  during the close. When a new approval opens the panel without moving
  focus, folding it from the menu leaves focus on neutral chrome.
- **Scenario: resize-without-pointer-capture** — If a dock separator
  cannot capture its pointer, releasing or cancelling outside the edge
  still ends the drag. A later pointer can start a new drag. Losing window
  focus also ends a drag without capture. Keep the last width once.
