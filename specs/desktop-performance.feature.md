# Desktop performance

Use the same local fixture and measurement code on both revisions. Report medians for
fresh profiles, first visible score, SEO Sheet interaction and their combined elapsed
time separately from worker or repeated lookup timings. Never use a timing threshold
as a correctness test.

- **Scenario: first-load-audit** — After an active document finishes loading, allow
  100 ms for redirects and immediate route changes before extraction. A main-frame
  route change within that window takes over the timer and uses the existing SPA
  quiet period and maximum wait. No change to manual reruns or background tabs.
- **Scenario: on-demand-axe** — The accessibility engine loads only if requested
  and absent from the isolated world. A document change during loading cancels injection.
- **Scenario: independent-table-rows** — Expanding a link or image updates the
  selected and previously expanded rows. All results remain keyboard accessible.
  Changing a filter resets expansion and keeps original image indices for previews.
- **Scenario: crawl-audit-summary** — Site Crawl computes the same ranked findings,
  score, indexability and canonical as the full audit restricted to the crawl rules.
  It does not build unrelated SEO Sheet reports. Reuse a robots parse only for
  identical successful bodies. A worker must not keep a discarded fetch or its
  parse alive. Reevaluate the path, fetch metadata and agent each time.
- **Scenario: copy-once-per-audit** — Repeated Command Palette previews and
  clipboard reads share expensive formatted output on the same immutable audit.
  A new audit with the same URL and timestamp must never get old values.
- **Scenario: screenshot-opaque-spans** — Copy consecutive opaque pixels together.
  Skip transparent pixels and preserve the existing rounded premultiplied blend
  even for unaligned bitmap slices.
- **Scenario: no-unused-declarations** — TypeScript reports no unused locals,
  imports or parameters in the apps, shared packages and specs with both unused
  checks enabled. Count a diagnostic once across overlapping projects. Do not
  count live code that happens to be exported, or helpers used by tests.
  Remove the unreferenced private schema wrapper and tool input type aliases
  after checking consumers, including namespace imports and barrel exports.
- **Scenario: storage-byte-counts** — Usage, retention and reading limits use
  SQLite's stored byte lengths without loading the JSON payloads to cast them.
  Count all stored bytes including multibyte text and embedded zeroes.
- **Scenario: shared-thumbnails** — The Images panel uses one visibility observer.
  Leaving the viewport releases the thumbnail and a late result cannot restore it.
- **Scenario: shared-robots-fallback** — Crawlers using the same wildcard group
  share rule matching for a path. Explicit groups, including empty groups, still win.
- **Scenario: distant-rows** — Expanding a link never reparses the other
  destinations. During a drag Chromium can defer layout of offscreen rows.
  Keep the DOM, tab order and filter counts complete. When the pointer
  is up, Chromium must expose every listed link and image action by name
  to accessibility clients without requiring a user to scroll to it.
  In a long list of short links or an expanded gallery with tall image
  details, starting a drag must keep the middle row the reader was looking
  at in place. Pressing alone must not change the scroll height. Defer
  distant rows while dragging and check the full list again on release.
  When a row receives keyboard focus, remove paint containment so that the
  focus ring can extend beyond the row.
- **Scenario: robots-rule-candidates** — On consecutive pages under the same
  path prefix, skip rules already excluded by that prefix in large groups. Keep
  root, wildcard and end-anchored rules, preserving group order and Allow ties.
- **Scenario: resize-without-rebuilding-panels** — Dragging a dock updates the
  separator range, dock width and Address Bar alignment immediately. While the
  SEO Rail stays in the same mode, changes to the drawn width alone do not
  render the Chrome Row, SEO Sheet contents or Agent Panel contents again.
- **Scenario: drawer-live-height** — Each pointer move on the SEO Devtools
  Drawer updates its strut and the separator's accessible value together.
  Do not render React components, measure the drawer or write a preference
  for each move. Keep the Page Card bounds reporting active. On release
  save the last changed height once, within the current range. Returning
  to the starting position leaves the preference untouched.
- **Scenario: long-list-repaint** — In the SEO Devtools Drawer, give the
  Console and Network scroll areas the Drawer's opaque background so
  the compositor can repaint them independently. Links keeps the SEO
  Sheet's existing background without painting a second layer when it
  opens. Preserve colours, sticky headings, scroll positions, keyboard
  access and the complete accessibility tree.
- **Scenario: long-list-entry** (Electron `seo-panels.e2e.ts`) — With
  motion enabled, keep the SEO Sheet entrance and the short transition
  when switching ordinary SEO Panels. For a snapshot of 100 or more
  links or images, show the corresponding list in place without also
  animating the entire scrollable body. Filtering down to a short list
  must not restart the transition or move focus away from the filter.
- **Scenario: drawer-resize-takeover** — Resizing the window during a drag
  clamps the live height and updates the range, including when pointer
  capture is unavailable. Losing the pointer commits that clamped value.
  A resize key uses the height on screen and ends the drag so a subsequent
  pointer release cannot undo it. Keep focus on the separator.
- **Scenario: drawer-resize-in-sequence** — If a second drag or resize
  key arrives before React commits the previous height, continue from
  the value just shown and announced. This includes a release outside
  the separator when pointer capture fails. An unmoved press must keep
  that height. Store the final height without saving each movement.
- **Scenario: report-new-page-bounds-only** — When several observers detect
  the same geometry, send the Page Card bounds once. A change to position,
  size, coverage or Address Bar alignment still reaches main immediately.
  After a failed send the next observation can retry.
- **Scenario: measure-busy-workspace** — On the same loopback page, filter
  400 links to 11 and clear the search. Drag the SEO Sheet 96 px, then grow
  the SEO Devtools Drawer by 72 px over 400 Console messages. Report renderer
  task time separately from elapsed drag time and count height saves. Check
  the final row counts and separator values on each run.
- **Scenario: measure-link-prefix** (manual `scripts/bench-desktop.mjs`) — also
  type `http` one key at a time. All 400 links still match. Check the input and
  row count, record the four keystrokes' combined renderer task time in
  milliseconds as `prefixCpu`, and clear the field before dragging.
- **Scenario: long-console-scrolls-in-groups** — For long logs, keep every
  Console entry in table order and isolate layout work by group during
  a resize. The header stays above the first and last messages,
  cells still align, level filters preserve counts, and wrapped messages
  keep all their text. A short log uses the existing table layout.
  Chromium's accessibility tree retains the table, column headers, rows
  and data cells, including messages outside the viewport.
- **Scenario: long-panels-keep-their-edges** — A dock's live width stops at
  the panel frame. Use a component width property. Neither pane writes
  the shared width tokens. Only a list of at least 100 links or images uses strict
  containment. Ordinary panels retain the reference spacing, including
  fractional line heights. Long lists lay themselves out independently of
  the Workspace. The last link remains focusable, expandable and readable
  with the same shortcut order, with the Page Card still in place.

- **Scenario: agent-stream-keeps-the-workspace-still** (renderer
  `agent-state-hook.test.ts`) — The Agent Panel receives every new state
  from the shared watch. Streaming a turn must not re-render the Workspace
  controller with each message update. The collapsed toggle still reflects
  running, approval and idle. Each new approval opens the panel once,
  even if one waiting request replaces another, without taking focus.
  A repeated state for the same request must not reopen a collapsed panel.
  Callers share a single long poll, including after mount and teardown.

- **Scenario: agent-stream-keeps-finished-markdown** (renderer
  `agent-markdown.test.ts`) — When a later reply streams, a completed
  Markdown reply with unchanged text, trailer and draw callback does not
  rebuild its links. Editing the reply still draws the new text and
  validates every new link. No chat text is cached outside the component.

- **Scenario: agent-stream-keeps-chat-history** (renderer `agent-chat.test.ts`) —
  A later streaming reply need not redraw previous prompts, completed
  text replies or their Copy buttons when main sends an unchanged history
  as new objects. Keep the focused control and the live Copy confirmation.
  A changed prompt, skill, response, tool trace, card, chat identity or
  Retry action must still reach the correct row. Keep all messages readable.
- **Scenario: agent-conversation-layout** (Electron `agent.e2e.ts`) —
  Lay out the conversation independently of its surrounding dock. The
  scroll area takes its size from the space between the Agent Header and
  the Agent Composer, regardless of how many replies precede the current
  one. Growing a multiline draft and shrinking it again keep a reader at
  the end if they were there. Earlier text and links remain in the
  document. Keyboard focus can still reveal the first and the last link
  of a long reply without moving or covering the Agent Composer.
- **Scenario: agent-panel-height** (Electron `agent.e2e.ts`) — Give the
  Agent Panel sheet the full height of its dock explicitly. This lets the
  layout engine size the conversation and the composer without first
  measuring a content-dependent height as each reply grows. Keep the
  panel edges aligned with the Workspace at wide and narrow sizes. After
  a resize the last reply and focused Agent Composer must remain visible.
- **Scenario: agent-late-scroll-after-resize** — The scroll event from
  following a reply may arrive after the composer grows but before
  Chat View observes its new height. An unchanged scroll position
  still follows that reply. Moving up to read immediately stops following,
  and subsequent replies respect that choice.
- **Scenario: agent-return-to-end** — Returning to the end by hand resumes
  following. The same late scroll rule applies at the new position, even
  for a small adjustment within the end threshold. A deliberate scroll
  back to an older reply then releases following again.

- **Scenario: project-reports-on-first-use** (Electron `projects-load.e2e.ts`) —
  Leave the Rankings and Compare views out of the startup scripts. Load
  their shared module once when the Projects Sheet first opens, alongside
  the project reads. A first Command Palette request for either tab
  shows that tab directly. Reopening or switching tabs reuses the module.
- **Scenario: project-check-before-reports** — Keep the Command Palette's
  search provider lookup and command registration independent of report
  loading. With a project and an available provider, the first listing
  offers the action even before Rankings loads. Activation still queues
  the confirmation for that project and sends no searches.
- **Scenario: project-reports-pending** (Electron `projects-load.e2e.ts`) —
  Keep the project tabs, Overview, Project Settings and close button usable
  during a slow or failed load. Announce loading in the selected report's
  tabpanel and a failure as an alert. Completion shows only the current
  project and tab. Closing the sheet releases its pending updates. A late
  result never changes focus or reopens a closed sheet.
- **Scenario: projects-read-unfiled-with-list** (renderer
  `projects-sheet-focus.test.ts`) — When there is no requested or previous
  project, read the permanent Unfiled project alongside the list. Keep the
  first-visit project list open in the compact layout. An explicit request
  or a previous selection still reads only that project. A late list or
  detail answer must not change a newer selection, its tab or focus.
- **Scenario: projects-first-read-fails** — If neither the list nor the
  default project can be read, keep the first-visit list expanded on
  reopening. Remember Unfiled only when a read confirms the selection
  or the user requests it. A retry can still open the project normally.

- **Scenario: agent-views-on-first-use** (Electron `agent-load.e2e.ts`)
  — The closed Agent Panel does not load the Chats View, Agent Settings
  or the Skill, Model and Effort menus at startup. The active conversation,
  usage notices, draft field, approval handling and Command Palette
  actions remain available without the views module. Opening Agent Settings
  from the Command Palette loads those controls once, focuses the
  requested view and can be followed immediately by switching to chat.
  Reopening the panel reuses the same local module. Keep the stylesheet
  and approval controls available even if the module cannot load.
- **Scenario: agent-views-late** — A slow load must not open a closed
  panel or move focus away from a control the user chose in the meantime.
  A failed load must leave an explanation, the Collapse button and any
  pending approval available, with the rest of the Workspace usable.
- **Scenario: agent-views-on-press** — A primary press on the Agent
  Panel toggle can start loading the views while the button is held.
  A press cancelled outside the button must not open the panel. Merely
  moving the pointer over the toggle must not load the views.
- **Scenario: agent-views-on-key-press** — Tab focus alone does not
  load the views. Start loading on the activating Enter or Space key
  press. Let the native button handle opening. Moving focus away while
  holding Space must not open the panel or steal focus on release.
- **Scenario: agent-first-keystrokes** — When the agent state is already
  available, opening Chat View with Enter shows the active conversation
  and usage notices and focuses the actual message field immediately.
  Typing, pasting or selecting text works in that same field throughout.
  Keep its draft and selection when the menus arrive. Do not steal focus
  from a user who moved on. On failure, leave the draft available to copy,
  with sending disabled. Approval and Stop remain available.
- **Scenario: agent-focus-visible-on-entry** (Electron `agent-load.e2e.ts`)
  — The first frame with focus in the Agent Composer must show the field
  at full opacity and in its final position. Stop the entrance when a
  control receives focus. Moving to the Address Bar must not replay it.
  A panel opening in the background can still ease in when motion is
  enabled. Keep the reduced motion preference and the closing transition.
- **Scenario: agent-send-before-menus** — After the conversation and
  message field are available, Enter on a valid message sends it once
  even if the menus are still loading. A refused message stays editable.
  Finishing the import must not initiate or repeat a send.
- **Scenario: agent-toolbar-before-views** — Show the Skill, Model and
  Effort buttons with Chat View on its first render with agent state.
  Keep the popup library in the on-demand module. Use the same names,
  choices, disabled states and tab order while loading. A button already
  focused or pressed stays usable through loading. Carry an early click,
  Enter, Space or menu arrow press through once, show that it is pending
  and give the popup the usual keyboard focus. Down opens on the first
  option, Up on the last. Escape from the popup returns to its button.
  Preserve the draft and selection.
- **Scenario: agent-first-render-classes** — Opening a fresh Chat View,
  with either setup guidance or starter prompts, uses conflict-free
  default classes for the Agent Composer and its controls. Do not
  initialize the utility conflict resolver to draw those defaults.
  Real overrides must still merge correctly. Preserve focus outlines,
  disabled colours, control dimensions and wrapping at narrow widths.
- **Scenario: agent-first-popup-classes** — Opening Model, Effort or Skill
  for the first time must not pay for merging the default classes saved
  on first render. Keep the popup and its options styled as before,
  including selection, hover, text wrapping and keyboard focus.
- **Scenario: agent-more-menu-classes** — A first visit to Skills or a
  populated Chats View can show and open the More menu without initializing
  the utility class merger. Keep the button's accessible name and focus
  outline, the compact popup width and the distinct Delete action. Custom
  class overrides still take precedence.
- **Scenario: chat-list-time-formatters** (renderer `agent-data-components.test.ts`) —
  In Chats View, share a local formatter for each time or date style that
  the current list uses. Fifty chats from today need one time formatter.
  Do not prepare unused styles, hold chat content in a global cache or
  carry yesterday's date boundaries into a new render. Keep the same
  local times, dates and years, including around midnight and New Year.
- **Scenario: chat-list-work** (renderer `agent-data-components.test.ts`) —
  On a first visit to Chats View without a search, read each title once.
  Group by dates without building another set of display titles. Each
  unselected row keeps its named More button with the same three dots in
  one decorative path. Prepare the menu actions only for a menu that opens.
  Keep the latest titles while searching and preserve editing order and focus.
- **Scenario: chat-list-ellipsis** (Electron `agent.e2e.ts`) — Long chat
  titles and search snippets must ellipsize without creating a scroll area
  per label. Keep the full text in the row's accessible name, including
  the marked match, and leave the list and its actions keyboard navigable.
- **Scenario: agent-more-menu-on-demand** — Keep a named, keyboard-operable
  More button for Skills and for each unselected chat. At the 50-chat
  limit, mount no menu roots until requested. Mount only the open menu.
  Its original button identifies it and stays in place through dismissal.
  Down, Enter and Space open on the first enabled action, Up on the last.
  Skip unavailable actions. Escape and Shift+Tab return to the button.
  Tab continues to the next control. An outside press dismisses the popup.
  Rename and Export keep their own focus destinations.
- **Scenario: agent-more-menu-fold** — In a narrow window, opening the SEO
  Sheet from the application menu can fold the Agent Panel without first
  moving focus. Close the More menu in Skills View or Chats View along
  with its backdrop. If the menu had focus, move focus to the Agent Panel
  toggle. Closing the SEO Sheet automatically restores the previous view
  and its search text, with the menu closed and ready to open again.
- **Scenario: agent-menu-on-demand** — Each opening of Chat View uses the
  same lightweight toolbar. Mount only the requested popup. Its button
  stays in place through loading, opening and closing, identifies the
  popup while expanded and accepts a new activation after dismissal.
  Clicking outside or pressing Tab must not trap focus in the menu.
  Tab order for the Skill picker is button, search, visible options,
  then the next control in the toolbar. Going back to the button keeps
  the search available. Clicking the open button dismisses the picker.
- **Scenario: agent-menu-first-navigation** — On a keyboard open, place
  focus on the initial choice as soon as the menu items appear. A fast
  sequence of arrows before the next frame navigates the choices. A
  delayed positioning update cannot reset the user's focus or highlight,
  even when it arrives after several keys. A pointer-opened Model or
  Effort menu accepts Tab and Shift+Tab immediately. The popup closes
  and focus moves to the next control or back to the button, respectively.
- **Scenario: agent-menu-skill-boundary** — Focus the Skill search on
  open. Shift+Tab from the search or from the popup itself (after a
  click on blank space) returns to the picker. Tab re-enters search.
- **Scenario: agent-menu-focus-handoff** — Moving focus from a popup to
  another control dismisses the popup without moving focus back to its
  button. The new control receives the next key even if focus moved
  programmatically. Clicking in the Address Bar or opening the Command
  Palette keeps its field ready to type in. Do not leave a modal
  backdrop over the newly focused control.
- **Scenario: agent-menu-leaves-with-composer** — Opening the Command
  Palette and switching to Agent Settings or folding the Agent Panel
  must dismiss the popup and its backdrop. Showing Chat View again
  cannot re-open it. A late focus change must not steal focus from
  the new view.
- **Scenario: agent-menu-short-window** — The toolbar popups fit the
  space next to their buttons in a short window. The first and last
  choices remain reachable and scroll into view on keyboard focus.
- **Scenario: agent-cancel-early-menu** — Escape, a second press, moving focus away,
  closing the dock, starting a turn or losing the requested choice
  cancels a pending open. A late module must not move focus or open a
  different popup. On failure keep the error, draft and Collapse available
  and leave no enabled control for a popup that cannot load. If a focused
  button disappears on failure, return focus to the editable message field
  or an available composer control. Preserve focus elsewhere.

- **Scenario: filter-before-results** (renderer `page-panels-focus.test.ts`)
  — Typing above a long list must not walk the results to find the previous
  control. A removed or disabled control still falls back to the panel's
  nominated control or the nearest surviving, focusable predecessor.
  In Links, when all rows still match a new query, keep the existing groups
  without parsing their URLs again. A query that drops rows must still
  update groups, counts, clipboard contents and focus correctly.

- **Scenario: restore-link-labels** (Electron `seo-panels.e2e.ts`) —
  Narrow 1,000 Links results to one and clear the filter. Keep focus in
  the search field and expose all 1,000 named buttons again. Stack the
  anchor, path and optional flags in one column within the row. Each of
  the 2,000 status cells contains just its decorative mark and plain
  text. Avoid an extra container inside each cell when rebuilding the
  list. Chromium must still expose all 3,000 named data cells, including
  the markup and destination of each link. Long labels still wrap.

- **Scenario: reuse-filtered-link-rows** (Electron `seo-panels.e2e.ts`) —
  After opening all 1,000 links, narrow the list to one, then to no
  matches. Clearing the filter reuses the same buttons and status cells.
  Keep this work local to the current list. Exclude nonmatches from
  keyboard navigation, the accessibility tree and the height of the results,
  including while resizing. Keep only matching site headings and counts.
  The search field keeps focus and the links become available by name
  again as soon as the results return. A changed audit must not show old
  text, status, actions or expansion for a different link.
- **Scenario: filtered-link-sites** — In a long list with interleaved sites,
  order groups by their first remaining match. Keep only matching counts
  and results in the table, tab order and CSV. Make retained nonmatches
  inert, even for programmatic focus. Opening a result, filtering it out
  and clearing the filter leaves its detail closed. With a filter already
  saved when the panel reopens, create just the matching rows.
- **Scenario: link-status-keeps-markup** — As the first check state arrives
  and pending links settle, update their destination cells without
  recomputing anchor text, paths or markup. A fresh audit replaces all
  changed text and status. Merely expanding a link still leaves every
  other description alone.
- **Scenario: link-table-first-layout** — Give a long result list a stable
  scrollbar gutter before layout. Keep all Link, Markup and Destination
  cells aligned with the appropriate column header, including at the
  narrowest SEO Sheet width. Text and status can wrap. The button still
  opens its entire row and has the same name after resizing.
- **Scenario: shared-table-check** — In Links and Network, draw each passing
  status with the same bundled check instead of adding a separate SVG tree
  to each cell. Keep the 8 px mark, the 10 px check and its original stroke,
  including under forced colors. Keep the mark decorative. The status text
  next to it supplies the accessible cell name.
- **Scenario: link-pass-claims** — Include passing table cells in the
  page-coverage checks. A complete anchor counts as a positive markup
  claim. The same anchor read only in part makes no such claim.
- **Scenario: network-filter-restores-rows** (Electron `devtools.e2e.ts`)
  — After viewing a long Network log, keep the request buttons and cells
  of this snapshot when filtering and clearing, including after no matches.
  Only matching requests occupy space or appear in the accessibility tree.
  Arrow keys, Home, End and Tab skip excluded rows and groups. Preserve
  selection and the return path from details. Scale the waterfall to the
  matching requests and restore its original positions on reset. A changed
  log replaces the old snapshot and must not retain removed requests.
- **Scenario: network-excluded-groups** — While filtering an already drawn
  log, skip layout for groups with no visible rows. Keep the groups that
  have even one match in the usual fixed table layout. New request data
  invalidates any retained groups, even if a request reuses an old key.
- **Scenario: network-filter-keeps-bars** (renderer `devtools-panels.test.ts`) —
  When a filter hides and then restores a request with unchanged waterfall
  coordinates, reuse its bar and status without rereading the request state.
  Recalculate the visible range for remaining requests, including the
  single match. A replacement request with the same key must update its
  text, failure state and bar even if its coordinates are unchanged.
- **Scenario: network-local-groups** (renderer `devtools-panels.test.ts`) —
  Selecting a request in a long log only visits the waterfall bars in
  groups where the selection changes. When refining a filter, skip bars
  in groups that are still excluded. Restore the same buttons, labels and
  coordinates when clearing the filter. Every request type and robots.txt
  verdict in the contract must have a cell with its full label.
- **Scenario: one-visible-link-detail** — Restoring a document's choices
  with an expanded link makes that the only expanded result. Filtering
  always closes it, even if another document used the same row. A focused
  control that becomes inert falls back to the active filter. A filtered
  site with no results has no accessible group or row. Each remaining
  site starts without a divider and subsequent results keep theirs.
- **Scenario: link-detail-local-update** — Opening, switching or closing
  link details updates only the affected rows. Do not walk the table or
  read unrelated destination results. Store a single link identity for
  this document and keep the other buttons in place.
  Do not rescan hidden siblings to locate the first result.
- **Scenario: link-details-static-state** — Rendering the Links SEO Panel
  without subscribing to changes reads the same expansion state as the
  live table. A new document starts with its row buttons collapsed.
- **Scenario: refine-link-filter** — While narrowing or widening a search
  within the same site, leave groups of results that stay excluded alone.
  Do not reformat their unchanged destination checks on each keystroke.
  Restoring a row shows the latest check, including changes received
  while the row was filtered out. Preserve the row's button.
- **Scenario: link-filter-keeps-checks** (renderer `table-performance.test.ts`) —
  After drawing the full Links table, narrowing the search, clearing it or
  expanding a neighbouring row must not reread a destination's unchanged
  check result. Share expansion subscriptions within each group of rows.
  Even within one group only the selected and previously expanded buttons
  change state. Keep button and cell identity, names and the tab order
  when returning from a search with no results.
- **Scenario: reuse-link-descriptions** (renderer `table-performance.test.ts`) —
  In a long list, opening and closing a result, a filter edit and the first answer about
  checks reuse the audited description, including the markup verdict and
  relation flags. Do not inspect the URL scheme again to draw the same
  markup. Share only the fixed labels and marks across documents. Buttons
  and cells stay distinct and a fresh audit updates the description even
  if the link occupies the same position.
- **Scenario: reuse-link-cells** (renderer `links-view.test.ts` and
  `table-performance.test.ts`) — Links with the same markup outcome share
  its fixed description. Reuse the corresponding cell and rel labels, never
  addresses or user text. Opening, closing or filtering a checked result
  must not recreate its destination cell. A change of status, text, cut
  address or check state must update the displayed result.
- **Scenario: link-button-text** (renderer `table-performance.test.ts` and
  Electron `seo-panels.e2e.ts`) — The anchor, path and optional target
  are text in the result button. Avoid a separate accessible object for
  each directional wrapper that repeats the same text as a tooltip.
  Preserve all text nodes, automatic direction, full isolated tooltips
  and the button's complete name. After narrowing 1,000 links to one
  and restoring the list, keep every button and all three cells per link
  available by name.
  Site headings and other page text keep their own semantics.
- **Scenario: link-selection-regroup** (renderer `links-view.test.ts`) —
  When grouping changes, the listener for a row can be replaced before
  the previous group finishes unsubscribing. Keep the replacement live,
  notify each affected group once, and stop notifying it on unmount.
- **Scenario: link-filter-style-scope** — Narrow 111 matches to 11 in a
  table of 1,000 Links results. Crossing the threshold for deferring
  distant rows during a drag must not invalidate styles on the other
  889 rows. Count affected rows in Chromium regardless of elapsed time.
  Dragging still defers only long lists and keeps focused rows available.
- **Scenario: shared-check-zoom** — The local table mark draws exactly one
  centered check in the available space at fractional scale factors.
- **Scenario: single-box-table-check** (Electron `seo-panels.e2e.ts` and
  `devtools.e2e.ts`) — In Links and Network draw the check on the decorative
  mark itself. Give its 10 px glyph the same 8 px space in the line as the
  other marks. Do not add a second box, move the adjacent text or crop the
  stroke. Preserve the check and its colour under forced colours, the cell's
  accessible name and the button's hit area.
- **Scenario: table-check-direction** (Electron `seo-panels.e2e.ts` and
  `devtools.e2e.ts`) — In Links and Network the status text follows the
  check with the same spacing in either direction. The shared mark takes
  8 px of inline space. Only its table supplies the gap before the label
  and, in Links, the hanging indent.
- **Scenario: table-status-text** (Electron `seo-panels.e2e.ts` and
  `devtools.e2e.ts`) — Each Links and Network status cell contains just
  its text. Paint the mark as a single decorative box with an explicitly
  empty text alternative. Keep its existing shape, baseline and colour.
  Only the mark may opt out of forced colours. Expose exactly the visible
  words as the cell name, including for distant and restored results.
- **Scenario: clipped-table-names** (Electron `seo-panels.e2e.ts` and
  `devtools.e2e.ts`) — A long anchor, path or request name can end in an
  ellipsis without becoming a nested scroll area. Keep the text, tooltip,
  directional isolation, accessible name and focus target intact. In Links,
  a pointer over the anchor, path or target must reach the element with
  the tooltip. Clicking either the text or a status cell still opens the
  row. The outer table still scrolls to focused results.
- **Scenario: clipped-log-cells** (Electron `devtools.e2e.ts`) — In long
  Network and Console logs, clip overflowing cells without giving every
  cell its own scroll area. The log keeps scrolling as a unit under the
  sticky header. Keep all column positions, wrapped Console messages,
  button focus rings and accessible names through the last row.

- **Scenario: link-progress-keeps-settled-rows** (renderer
  `table-performance.test.ts`) — Main sends a fresh snapshot as link
  checks settle. A later answer for a different destination must not
  reparse an unchanged link's address or redraw its settled row. Apply
  results by destination, including for multiple anchors on the same
  URL. An updated status, reason or redirect must reach the row and
  its open details. A new check clears obsolete answers.

### Rankings in Projects

- **rankings-scroll-leaves-columns-alone** — With ten competitors on
  a narrow Rankings tab, scrolling between the two ends only updates the
  edge indicators. The Trend column stays hidden throughout. No temporary
  column changes on scroll, or when opening the export options. A new
  table answer or resized container recalculates what fits, keeps the
  horizontal position when possible and preserves keyboard focus.

### Inspector

- **inspector-keeps-unrelated-rows** — Typing in the Inspector search
  field and stepping between two tree items must not rebuild the labels
  and descriptions of unchanged siblings. When there are no search
  results to clear, editing the query must not walk the expanded tree.
  Keep one tree tab stop, reveal the selected element and update its
  preview when the document is read again. Opening a branch, showing
  search results or selecting a descendant still hides counts from an
  earlier reading.
