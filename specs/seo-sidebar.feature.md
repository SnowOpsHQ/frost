# Feature: isolated SEO extraction, the auditor and the SEO sidebar

Spec: `specs/seo-snapshot.spec.ts` (`PageSnapshotSchema`, `SeoTabInputSchema`),
`specs/seo-limits.spec.ts` (`SEO_WORLD_ID`, `EXTRACT_TIMEOUT_MS`, `AUDIT_DEBOUNCE_MS`,
`SNAPSHOT_LIMITS`), `specs/seo-sidebar.spec.ts` (statuses, reasons, panels, toggle, widths) and
`specs/seo-rules.spec.ts` (rules and score: `seo-rules.feature.md`). Phase 2 Task 1. Each line maps
to one named test.

## Snapshot schema (`apps/desktop/src/main/seo/__tests__/snapshot.test.ts`)
- **Scenario: snapshot-schema-accepts-valid** — a full snapshot parses unchanged.
- **Scenario: snapshot-caps-lists** — one entry over any list cap (`maxRepeated`, `maxHeadings`,
  `maxLinks`, `maxImages`) is rejected; exactly at the cap is accepted.
- **Scenario: snapshot-caps-strings** — one character over any string cap (URL, title text, heading,
  anchor, alt, attribute, lang) is rejected; exactly at the cap is accepted.
- **Scenario: snapshot-is-strict** — a non-`http(s)` `url`, a robots meta with a name outside
  `ROBOTS_META_NAMES`, an extra key anywhere, a missing key, a wrong type, a negative,
  fractional or non-finite count, a heading level outside 1–6, an unknown link kind, or a total
  below its list's length is rejected.
- **Scenario: parse-snapshot-never-throws** — `parseSnapshot` answers `invalid-snapshot` for
  `undefined`, `null`, a string, an array, a cyclic object and a getter that throws.

## Extraction (`apps/desktop/src/main/seo/__tests__/extract.test.ts`)
The extractor is one self-contained function in `extract.ts`, serialised with its limits into a
script string and run with `executeJavaScriptInIsolatedWorld(SEO_WORLD_ID, [{ code }])`: never in
the main world, never changing the page's DOM, CSP or globals. It applies every cap while it reads
(lists stop at their cap, strings are cut before they are normalised, an element's text is read
with at most `maxElementTextVisits` node visits, the word count walks text nodes with a node and
character budget, skipping `script`, `style`, `noscript`, `template`, `svg`, `math`, `iframe` and
`object` subtrees and hidden elements exactly as `seo-snapshot.spec.ts` (`wordCount`) lists, and
never reads `innerText`; headings skip the same hidden elements), and one deadline (`EXTRACT_BUDGET_MS`) stops every
list, text read and walk: a huge DOM gives a `partial` snapshot, not a timeout.
- **Scenario: extractor-runs-in-seo-world** — `runExtractor(contents)` calls
  `executeJavaScriptInIsolatedWorld` once, with `SEO_WORLD_ID` and one script, and answers its result.
- **Scenario: extractor-source-is-self-contained** — the script parses as JavaScript, embeds
  `SNAPSHOT_LIMITS` and `EXTRACT_BUDGET_MS`, and names no Node or Electron global.

### Against a DOM (`extract-dom.test.ts`: `extractPage` on jsdom, with small limits)
- **Scenario: extractor-output-parses** — a full page's snapshot parses with `PageSnapshotSchema`
  and has every field the page sets (titles, descriptions, robots with their names, canonical,
  og:url, lang, viewport, headings, links by kind, images and their alt).
- **Scenario: extractor-caps-lists** — titles, descriptions, robots metas, canonicals, headings,
  links and images one past their cap keep exactly the cap, totals report the page's counts.
- **Scenario: extractor-caps-strings** — URL, title, description, heading, anchor, alt, lang,
  attribute and image-attribute values one past their cap are cut to it; measured texts keep their
  full length.
- **Scenario: extractor-element-text-is-bounded** — a link wrapping many more than
  `maxElementTextVisits` empty elements before its text reads no further than that cap.
- **Scenario: extractor-deadline-gives-partial** — with a budget already spent the snapshot is
  `partial`, `textTruncated`, its lists are empty or short, and it still parses; the word count stops
  at `maxTextNodes` and at `maxTextScanChars` too.
- **Scenario: extractor-counts-words-without-spaces** — Japanese and Thai text without spaces counts
  several words per sentence (`Intl.Segmenter`), not one.
- **Scenario: extractor-skips-hidden-headings** — an `h1` inside `[hidden]` is not listed (and its
  text is not counted as words) but is in `headingTotal`.
- **Scenario: extractor-reads-through-boxless-wrappers** — with `checkVisibility()` as Chromium
  answers it, text and headings inside a `display: contents` wrapper (nested ones too) are counted
  and listed; a wrapper inside `display: none`, `content-visibility: hidden` or a closed `<details>`
  (but its summary) is not; a `display: none` subtree is still pruned whole.
- **Scenario: extractor-reads-bot-robots** — `GoogleBot`, `bingbot` and `robots` metas are read with
  lowercased names; `otherbot` is not.

## Auditor (`apps/desktop/src/main/seo/__tests__/auditor.test.ts`; the controller with fakes)
- **Scenario: audit-runs-after-load** — `did-finish-load` on the active tab extracts once, after
  `AUDIT_LOAD_DELAY_MS`; `getAudit` is `pending` until then, then `ready` with the audit of the tab's
  URL; `auditVersion` increased at each change, waking `watch`.
- **Scenario: audit-debounced** — A main-frame route change within `AUDIT_LOAD_DELAY_MS`
  replaces the load timer. Subsequent `did-navigate-in-page` events less than `AUDIT_DEBOUNCE_MS` apart extract once; subframe in-page navigations extract nothing.
- **Scenario: audit-max-wait** — route changes every 300 ms without pause (a `replaceState` storm)
  still extract once `AUDIT_MAX_WAIT_MS` after the first.
- **Scenario: audit-ignores-fragment-changes** — a `#fragment`-only in-page navigation keeps the
  ready audit (no extraction, still `ready` for the new URL); a reload of the same URL audits again.
- **Scenario: a-new-document-has-no-audit-yet** — once a document commits (a reload of the same URL too)
  the last one's audit, and one still under way in it, is no answer: `pending` until its own is there. The
  audit summary stays.
- **Scenario: a-load-that-was-stopped-is-audited** — a document that stops loading before its end (Stop, a
  dropped connection) is audited as far as it came; a load that ended is not audited again for it.
- **Scenario: audit-active-tab-only** — Events in a background tab extract nothing. On activation,
  a missing or stale audit waits `AUDIT_DEBOUNCE_MS`, including after a background route change.
  A current audit does not rerun. A tab whose debounce is pending when another tab is activated does not extract
  when its timer fires; it is audited when it is shown again. What a background tab keeps of its last
  audit is its summary (`audit-summary.feature.md`).
- **Scenario: audit-matches-current-url** — a result that settles after the tab moved to another
  URL (`pushState`, or a new page) is dropped; `getAudit` never answers it for the new URL (it is
  `pending` until the new URL's own audit is ready), and a superseded run's late result never
  replaces a newer one. A cross-document commit (`did-navigate`) before the new page's
  `did-finish-load` makes the answer `pending` for the new URL at once, and the old page's result
  is dropped. A snapshot whose own `url` (fragment aside) is not the URL the run was for is dropped.
  The snapshot holds `document.URL` cut to `maxUrlChars`, so a page whose URL is longer than that
  before its fragment is matched by its first `maxUrlChars` characters: its audit is ready (first
  and final analyses alike), and a snapshot that differs within them is still dropped.
- **Scenario: audit-names-its-document** — a ready answer carries the `documentSeq` its extraction read: after a
  reload of the same URL there is none until the new document is audited.
- **Scenario: audit-runs-coalesce** — while an extraction is in flight in a tab (even past its
  timeout), page events and reruns start no second one; it runs once, after the first settles. A
  new document (`did-navigate`) releases the wait.
- **Scenario: audit-timeout-is-unavailable** — an extraction that has not settled after
  `EXTRACT_TIMEOUT_MS` is `unavailable` (`timeout`); its late result is ignored.
- **Scenario: audit-invalid-snapshot-is-unavailable** — garbage, a snapshot over a cap, or one with
  an extra key is `unavailable` (`invalid-snapshot`); a run that throws is `extraction-failed`.
- **Scenario: audit-skips-non-pages** — an empty tab is `unavailable` (`no-page`), a load error
  `load-error`, a crashed tab `crashed`, an unknown id `no-tab`; none of them extracts.
- **Scenario: audit-rerun** — `rerun` extracts again at once (no debounce) and is `pending` until
  it settles; it answers `false` (and does nothing) for a tab that is not auditable or is not the
  active tab (`RERUN_ACTIVE_TAB_ONLY`).
- **Scenario: closed-tab-audit-is-forgotten** — closing a tab clears its pending timer; a late
  result for it changes nothing.

## Router (`packages/ipc-contract/src/__tests__/seo-router.test.ts`)
- **Scenario: seo-procedures-reject-foreign-sender-first** — `seo.getAudit` and `seo.rerun` reject a
  foreign sender with `FORBIDDEN` before parsing input; the service is never called.
- **Scenario: seo-procedures-validate-input** — a missing, non-integer, non-positive or extra-keyed
  `tabId` is `BAD_REQUEST`; the service is never called.
- **Scenario: seo-procedures-call-service** — `getAudit({ tabId })` answers the service's response;
  `rerun({ tabId })` its boolean.
- **Scenario: missing-seo-service-is-internal-error** — without an `seo` service both fail with the
  masked internal error.

## Toggle (`shortcuts.test.ts`, `controller.test.ts`, `menu.test.ts`)
- **Scenario: sidebar-shortcut-matches** — `Mod+Shift+S` (Cmd on macOS, Ctrl elsewhere; key-down and
  key-up) is the sidebar toggle; `Mod+S`, `Mod+Alt+Shift+S` and the other modifier are not.
- **Scenario: sidebar-shortcut-is-reserved** — on a tab's or the chrome's `before-input-event` it is
  consumed (`preventDefault`) and bumps `toggleSidebarSeq` once per press (on key-down).
- **Scenario: menu-toggles-sidebar** — the View menu has `SIDEBAR_TOGGLE_MENU_ID` with accelerator
  `CmdOrCtrl+Shift+S`, calling the controller's `toggleSidebar`.

## Renderer helpers (`apps/desktop/src/renderer/__tests__/seo-view.test.ts`)
- **Scenario: cold-start-docks** — the SEO Sheet starts closed even with a legacy open preference.
- **Scenario: length-indicator** — below the minimum `short`, above the maximum `long`, else `ok`;
  missing `missing`.
- **Scenario: rail-statuses** — each available panel's dot comes from `panelStatus`; unavailable
  panels have none; nothing without a ready audit. A panel with nothing to fix is `unchecked` ("Not fully
  checked", a dashed ring), never a pass, while one of its areas was not read in full (`auditCoverage`):
  Compliance until the accessibility check has run, JavaScript while the served HTML is read, Overview with any.
- **Scenario: tooltip-is-bidi-isolated** — a page value's tooltip is wrapped in U+2068 … U+2069.
- **Scenario: response-matches-tab** — an answer is shown only for the tab it was fetched for, while its `url` is
  the tab's URL and, with an audit, while the tab shows the document it read (`documentSeq`, main's own mark: the same address loaded
  again is another); otherwise the sidebar shows `pending`. When the audit of the same document changed (`auditKey`: `auditVersion`,
  an error, a crash), the last answer stays while the new one is read, so a panel keeps its place, but not once that read is late.
- **Scenario: current-response-is-the-tabs-very-audit** — the Command Palette, whose copies preview what they
  copy, gets what is shown only when it is main's latest answer: never the last one while another is read.
- **Scenario: a-late-audit-read-shows-no-old-audit** (`use-seo-audit.test.ts`) — a read that fails, or has no answer
  after `AUDIT_READ_GRACE_MS`, makes the answer `pending`; a failed one is asked again after as long.
- **Scenario: a-reload-is-not-shown-until-audited** (`use-seo-audit.test.ts`) — after a reload of the same URL the
  panels and the palette are `pending` until the new document is audited.

## Sidebar (renderer)
- Docks left of the page area: the rail (`SIDEBAR_RAIL_WIDTH`) at the window's edge, then the
  panel (`SIDEBAR_PANEL_WIDTH`), two floating sheets `WORKSPACE_GAP` apart and as far off the window's
  edge and the page (`workspace-layout.feature.md`). The page area (and so the tab's view, through `setPageBounds`)
  shrinks and moves right to make room; collapsing hides the panel and keeps the rail. In a narrow
  window the page sheet keeps `PAGE_MIN_WIDTH` (its outer width; the page area inside it 312px) and the
  panel narrows instead
  (`narrow-window-keeps-page-usable`).
- The rail lists the **pinned** panels of `SEO_PANELS` in order (Phase 11 Task 10; every panel is
  pinned until the user unpins it): available panels as buttons with a status dot, the others
  disabled, labelled `COMING_SOON_LABEL`, without a dot. Since Tasks 5 and 6 every panel is available.
  Unpinned panels are in the rail's "More panels" menu (`MORE_PANELS_LABEL`), whose dot is the worst
  status it holds; an open unpinned panel also shows on the rail while it is open.
- **The rail's names** (surface polish 6, pick SEO Rail C). Every panel has its name beside its icon and
  its status at the right, in one column, so the rail reads without a tooltip. A gap with a hairline
  parts the kinds of panel (`RAIL_GROUPS`), between two shown items of different kinds only. The
  rail is then `SIDEBAR_RAIL_NAMED_WIDTH` (152px) wide, 104px more than its icons. Names are the
  default. The toggle at the rail's foot, after App Settings, folds them away and brings them back
  (`RAIL_TOGGLE_LABELS`); frost remembers the choice (`SIDEBAR_RAIL_STORAGE_KEY`).
- **The names fold by themselves in a narrow row.** They show only where the named rail, the open
  docks at their default widths and the page's minimum fit together (`railNamesFit`). At 1280px that
  is every combination of docks; the SEO Sheet alone needs 864px, the Agent Panel alone 884px and both
  1252px. At the 664px minimum window the names show while both docks are closed, and opening either
  dock leaves the 48px icon rail, so there the names never cost a dock any room, nor the page any
  while a dock is open. The
  choice is kept: with room again, the names return. While they have no room the toggle stays in
  its place, `aria-disabled`, and its tooltip says why (`RAIL_NAMES_NO_ROOM`). The SEO Sheet folding for
  the Agent Panel (`margin-lends-room-to-agent`) still counts the icon rail: names go first.
- On the icon rail, an item's label shows as a tooltip within `RAIL_TOOLTIP_DELAY_MS` of hovering or focusing it while the
  panel is open (drawn over the panel; moving to the next item shows its label at once). With the
  panel collapsed the tab's view sits beside the rail and would cover it, so the item keeps the
  native `title` tooltip instead.
- Overview (see `seo-sheet-workflows.feature.md`; surface polish 6, pick Overview C): the summary card
  first. It has the health score at `--text-display`, its band and the count of checks that ran and
  passed (`SeoAudit.passed`, `seo-rules.feature.md`), then the 19 check areas (`SEO_CATEGORIES`) as one
  strip (`ResultStrip`, `surface-parts.feature.md`) with a legend of the counts it has, then the
  AI-readiness row. A mark moves to its row in the Checks list at the end of the panel.
  The strip heading moves to the first row. Back to score or Escape from a row restores focus to
  the originating control.
- An area whose check did not run, or did not read all it needs, is dashed with the reason, and the legend
  counts it apart from the passes: Accessibility until its test ran whole ("Not run", "Checking…", "Partial"),
  Page speed with a vital or a request size missing ("Partial"), a head tag the page has that was not read
  ("Not read") and so on. Which, and why, is `auditCoverage`'s to say (`seo-rules.feature.md`, What was read).
  Findings such an area has already win over that, and both are said.
- "Every on-page check passed." stands only with all 19 areas passed; else, with nothing to fix, it is "No errors
  or warnings." The search preview says a title or description was not read rather than missing.
- Then the findings: every error and warning visible in ranked order, "Highlight" (everything) at the
  right of the "N to fix" line, and the first one open on its fix, its "Open in …" button and "Why and
  evidence" (reason, facts and samples) in one row. An open finding is one card. The notices disclosure
  shows the rest.
- Overview, "Page" card (Phase 9 Task 8, `page-type.feature.md`): the page type worked out on this
  device (`audit.pageType`), its confidence and the signals that decided it; and the intent of the
  page's target query (the Content panel's), classified on this device only when a target is set
  and on-device intent is ready.
- Overview, AI-readiness row (Phase 9 Task 8, `ai-readiness.feature.md`, AI readiness views): the
  AI-readiness score ("100 so far, 3 of 4 run", "100 from all 4 checks", or "No score yet"), separate from the
  health score, its scored checks as a small strip with an empty mark for one not run, and "Open" (named
  "Open AI readiness"), which opens the Visibility panel and moves focus to its rail item.
- Overview's gaps (`margin.feature.md`): 12px between the summary card, the findings and the cards
  after them. Nothing in the summary is cut under the panel's minimum. See
  `margin-prioritises-findings` and `narrow-window-keeps-the-sheets-whole`.
- On-Page (surface polish 6, picks SEO Sheet C and On-Page C): one card of section rows (`SheetSection`), each
  with its one-line answer: Search appearance and Headings, open to start with, then URL and indexing,
  Content, Links and Images. Search appearance has the title (its length against
  `TITLE_MIN_CHARS`…`TITLE_MAX_CHARS`; since Phase 2.5 Task 3 "too long" is the width a result shows,
  `seo-content.feature.md`) and the meta description (likewise), each with its verdict at the right of its
  name, the words a result drops marked in the text (mobile's cut, the shorter one), and one line of
  characters and width. Headings has the levels in use and the whole outline (indented, `H1`…`H6`
  tags), with highlight and Copy as CSV as icons. The rest: URL, canonical, meta robots, lang,
  viewport; word count; link summary (internal, external, nofollow, other); image summary (total, missing
  alt); each of the last three with a button to its panel.
- States: `pending` shows a skeleton; `unavailable` its reason's message and Retry (`seo.rerun`); an
  empty tab a hint. The audit is fetched while the panel is collapsed too, so the rail's dots stay
  current.
- Page-derived strings are React text only: no `innerHTML`, no `dangerouslySetInnerHTML`, no
  `style=` props and no links (page URLs open through `browser.openBackgroundTab`, Task 2:
  `seo-panels.feature.md`). Long values are cut with CSS, the full value in `title`,
  wrapped in U+2068 … U+2069 so a bidi override in it cannot reorder the tooltip.
- A noindexed page's score card says `NOT_INDEXABLE_LABEL` in place of the band and names the tags.
- Collapsing the panel from inside it moves focus to the open panel's rail item. What the reader opened, the
  scroll position and the focus over an audit, a reload and a visit to another panel: `surface-parts.feature.md`,
  The SEO Sheet's frame.
- **Scenario: rail-scroll-hands-the-focus-on** (`seo-rail.test.ts`) — when the window grows until every rail item
  fits, the scroll button goes: focus on it moves to the open panel's item, else the last one in view. Focus
  elsewhere stays.

## End to end (`apps/desktop/e2e/seo-sidebar.e2e.ts`, loopback pages)
- **Scenario: good-page-scores-high** — a well-formed page scores at least 90 (band `good`) with no
  error or warning issues, and On-Page shows its title, length, description, canonical, lang, viewport
  and heading outline; the rail's On-Page dot is `pass`, drawn as a check (design-tokens' `PASS_CHECK`).
- **Scenario: bad-page-shows-issues** — a page with no title, two H1s, images without alt and
  `noindex` lists `title-missing`, `h1-multiple`, `images-missing-alt` and `robots-noindex`, scores
  below 60, and the rail's On-Page dot is `error` (no check); an issue expands to its why and fix.
- **Scenario: sidebar-toggle-resizes-page** — the toolbar button, the menu item and `Ctrl+Shift+S` in
  the page each toggle the panel (collapsing from the panel's own button leaves focus on the rail); the tab's view widens by `SIDEBAR_PANEL_WIDTH` when it closes and
  narrows again when it opens; the state survives a relaunch on the same profile.
- **Scenario: spa-pushstate-reaudits** — `history.pushState` to a new path (with a new title) shows
  `pending` or the new audit, then an audit whose URL is the new one and whose title fact is the new
  title.
- **Scenario: hostile-page-snapshot-is-bounded** — a page with 100 000 links (space-separated: without
  break opportunities Chromium's own layout of them keeps the page busy for seconds, which is the
  `timeout` case below), a 10 MB title and
  `document.querySelectorAll` / `Array.prototype` / `JSON` overridden in its main world gets a
  ready audit within `EXTRACT_TIMEOUT_MS` (plus the debounce): `title-too-wide` (Phase 2.5 Task 3) for the full title,
  at most `maxLinks` links analysed of the 100 000 reported; the page's overrides never ran for the
  extractor, and the chrome stays responsive (a new tab opens and closes).
- **Scenario: page-text-is-inert-in-sidebar** — a title, H1 and alt with `<img src=x onerror=…>`,
  `<script>` and a bidi override render as literal text; the sidebar's DOM gains no `img`, `script`
  or `a` element, and the `onerror` never runs in the chrome.
- **Scenario: busy-page-times-out-then-retries** — a page whose main thread is busy past
  `EXTRACT_TIMEOUT_MS` shows `unavailable` with the timeout message and Retry; Retry after it is
  idle gives a ready audit.
- **Scenario: deep-nested-anchors-is-bounded-not-timeout** — 1000 nested links around many empty
  spans (each link's subtree the whole rest of the page; sized so reading every subtree in full
  would take longer than `EXTRACT_TIMEOUT_MS`) give a ready audit, read well within it thanks to
  `maxElementTextVisits`. (A page that still outruns `EXTRACT_BUDGET_MS` is `partial`:
  `extractor-deadline-gives-partial`.)
- **Scenario: cjk-page-is-not-thin** — a Japanese page of a few hundred words without spaces is not
  `content-thin` (the isolated world has `Intl.Segmenter`).
- **Scenario: wrapped-page-is-not-thin** — a page whose text sits in a `display: contents` wrapper
  (no box of its own in Chromium) has its words counted and is not `content-thin`; the words in a
  wrapper inside `display: none` are not counted.
- **Scenario: noindex-page-is-not-indexable** — a page whose only problem is
  `<meta name="googlebot" content="noindex">` scores at most `NOINDEX_SCORE_CAP` and its score
  card says "Not indexable" and names googlebot.
- **Scenario: empty-tab-shows-hint** — on an empty tab, Overview shows a hint and “No page selected”
  in the SEO Sheet footer. Omit the score and Audit action. Reserve “Audit unavailable” for an
  actual unavailable response. The SEO Rail lists every panel in `SEO_PANELS` with its status.
- **Scenario: narrow-window-keeps-page-usable** — with the chrome 500 px wide the tab's view keeps
  `PAGE_MIN_WIDTH` less the page sheet's inset at both sides (312px), the sidebar narrows (the rail stays), and a click in the page still lands.

## The rail's names (`renderer/__tests__/sidebar-layout.test.ts`, `seo-rail.test.ts`)
- **Scenario: rail-names-fit-the-row** — `railNamesFit` holds from the exact width where the named
  rail, the open docks' defaults, the gaps and the page's minimum fit; at 1280px with both docks, not at
  664px with either; never decided by a dragged width.
- **Scenario: rail-choice-is-remembered** — `names` by default and for an unreadable value; the toggle
  stores `icons` and `names`; a row without room shows icons and stores nothing.
- **Scenario: named-rail-takes-its-room** — with its names the rail takes 152px of the row, and the
  docks' room and maximums follow.
- **Scenario: rail-shows-names-and-groups** — with names, each item shows its panel's name and no
  tooltip, the first shown item of each kind but the first starts a group, and Settings then the toggle
  end the rail; with icons the names stay in the accessible names, the groups go.
- **Scenario: rail-names-fold-and-return** (e2e `seo-sidebar.e2e.ts`) — at 1280px with both docks open
  the rail is 152px with its names; "Show icons only" folds it to 48px and the page takes the 104px; the
  choice survives a reload. At 664px the names show alone, and opening the SEO Sheet or the Agent Panel
  leaves 48px and the page its minimum, with the toggle `aria-disabled`; closing it brings the names back.

## Overview and On-Page (`renderer/__tests__/overview-view.test.ts`, `overview-page-type.test.ts`, `on-page.test.ts`)
- **Scenario: check-areas-worst-first** — each area's worst severity, its counts in words, and the legend:
  only the counts there are, adding up to the 19 areas.
- **Scenario: check-areas-not-run** — an area whose check did not run is `unchecked` with its reason, never
  a pass; findings it has still show, with the reason beside them. A ready JavaScript report on a served page
  cut short is "Partial", and without the response's headers so is what a Link header may add to.
- **Scenario: check-areas-read-in-part** — a list cut at its limit, a page read in part and an unread robots.txt
  are not passes; hidden headings alone are no reason, nor is a head tag that was read.
- **Scenario: all-clear-only-when-every-area-ran** — "Every on-page check passed." needs every area passed.
- **Scenario: preview-does-not-call-an-unread-tag-missing** — "(title not read)", "Meta description not read."
- **Scenario: strip-jumps-to-the-check** — a mark moves focus to its row in the Checks list.
- **Scenario: first-finding-starts-open** — the worst finding is open on its fix, and a click closes it; with
  nothing to fix, or only notices, none is.
- **Scenario: a-late-first-finding-starts-open** (`seo-sheet-sequences.test.ts`) — the page is clean until robots.txt
  answers for the same extraction: its finding is open. A worse one after it leaves the open one open, and one the
  reader closed stays closed.
- **Scenario: on-page-sections-answer** — the six rows in order, the first two open, each with its answer;
  a description cut on mobile has the dropped words marked and the verdict "Cut off on mobile".
- **Scenario: on-page-evidence-says-what-was-not-read** — under the answers too: hidden headings are said to be
  left out, "Showing the first 300 of 900" is only for a full list, and what was not read is not a zero.

## Resize and pins (Phase 11 Task 10, Decision 12; `renderer/__tests__/sidebar-layout.test.ts`)
Spec: `SIDEBAR_PANEL_WIDTH_RANGE`, `SIDEBAR_WIDTH_STORAGE_KEY`, `SIDEBAR_PINS_STORAGE_KEY`,
`ALWAYS_PINNED_PANELS`, `MORE_PANELS_LABEL`, `PIN_PANEL_LABEL`; the agent pane's
`AGENT_PANEL_WIDTH_RANGE` (`agent-panel.spec.ts`). Code: `renderer/sidebar-layout.ts`, `SeoSidebar.tsx`.
- The panel's edge next to the page is a separator (`role="separator"`, `aria-valuenow` / `min` /
  `max`): dragging it or its arrow keys (`keyboardStep`; Home / End) set the panel's width, kept in
  `localStorage`. The page area, and so the tab's view (`setPageBounds`), follows.
- **Scenario: width-clamped-to-page-min** — a width is clamped to the range and so the page keeps
  `PAGE_MIN_WIDTH` beside the agent pane as it is; a stored width out of range reads clamped, an
  unreadable one as the default.
- **Scenario: narrow-window-shrinks-agent-pane-first** — when the window cannot hold both chosen
  widths and the page's minimum, the agent pane gives way to its minimum first, then the sidebar to
  its minimum; past that both are left to narrow as before.
- **Scenario: stuck-drag-ends** — a drag ends (keeping the width it reached) on release, on a move
  with the main button up, on lost pointer capture, and when the pane closes or unmounts; only the
  main button starts one.
- **Scenario: keyboard-resize-steps** — Right / Up widen by `keyboardStep`, Left / Down narrow,
  Home / End go to the ends, other keys do nothing; never past the allowed range.
- **Scenario: pins-persist-overview-stays** — the unpinned list round-trips through storage; unknown
  ids and Overview are ignored; Overview cannot be unpinned.
- **Scenario: more-shows-worst-status** — the More dot is `error` over `warn` over `unchecked` over `pass` among the
  unpinned panels; none when none of them has a status.
- **Scenario: jump-to-unpinned-panel-shows-it** — the open unpinned panel is on the rail in its
  `SEO_PANELS` place; once another panel opens (or the sidebar collapses) it is gone again.
- **Scenario: drag-resize-moves-page-view** (e2e `seo-sidebar.e2e.ts`) — on the icon rail, from the default width
  and again from the panel's minimum (Home), dragging the separator by 100 px moves the tab's view's
  left edge by 100 px and narrows it by as much (the width is stored). The drag from the default
  width is skipped on Windows, for a cause a CI probe confirmed (run 43893592708): the runner parks
  the OS cursor at the screen's centre, (512, 384), which is (504, 353) in the chrome; when the tab
  view's left edge, moving with the drag, crosses it (432 → 532), Windows gives the chrome a
  `lostpointercapture` and a trusted `pointermove` with no button down at exactly that point, and the
  drag ends there (at 435 or 448 of 460), as a release over the tab's view must end it. With the
  cursor moved to (2, 2) first, the same drag reaches 460 three times out of three; from the minimum
  the edge moves 372 → 472 and never crosses it. A user's own drag holds the button down, so the app
  is unaffected;
  ArrowLeft steps it back; in a narrower chrome End stops where the page keeps its minimum and a drag
  takes no more; Home goes to the minimum; that width survives a relaunch on the same profile.
- **Scenario: unpin-into-more** (e2e `seo-sidebar.e2e.ts`) — unpinning the open Links panel keeps it
  on the rail while open; after opening another it is only in "More panels" (with its dot), and
  choosing it there opens it again; Overview has no pin toggle.
