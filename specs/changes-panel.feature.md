# Feature: the Changes panel

Spec: the `changes` entry of `SEO_PANELS` (`specs/seo-sidebar.spec.ts`) and of
`FEATURE_PANEL_JUMPS` (`specs/command-palette.spec.ts`); the answers it reads are
`specs/changes.spec.ts` (`CaptureAnswer`, `HistoryAnswer`, `HistoryVersion`, `DiffAnswer`,
`CAPTURE_REFUSAL_MESSAGES`); the diff's shape and wording are `specs/capture.spec.ts`
(`DIFF_REGIONS`, `DIFF_REGION_LABELS`, `DIFF_FIELD_LABELS`, `CHANGE_KINDS`, `Change`,
`SnapshotDiff`); lane labels use `specs/render-profile.spec.ts` (`QUICK_RENDER_PROFILES`,
`renderProfileSummary`) and `specs/browser-polish.spec.ts` (`searchEngine`). Phase 6 Task 4; the
procedures are `changes-capture.feature.md`, the diff `changes-diff.feature.md`. Implemented by
`apps/desktop/src/renderer/changes-view.ts` (pure helpers), `changes-palette.ts` and
`components/changes/` (`Changes.tsx`, `changes-icons.tsx`).

## Where it lives
- A **Changes** rail item, after Phase 3's panels (SERP, Visibility), with frost's own icon. The
  panel has no rule categories (`categories: []`): it scores nothing, so its rail item has no status
  dot.
- The panel is one per tab and page: a new tab or another URL starts afresh, while an in-page anchor
  (the same URL but its `#fragment`, `pageUrlOf`) is the same page and keeps its state.
- The rail scrolls (no scrollbar drawn) in a window too short for every item.
- **History does not depend on the audit.** The sidebar hands the Changes panel the tab and its
  audit answer before it shows the audit's pending skeleton or its unavailable hint, so a page's
  history shows while its audit is pending or unavailable. Only capturing needs a ready audit.
- Without a web page (an empty tab, a non-`http(s)` page, an error or crash panel) the panel shows a
  hint and nothing else.

## The timeline (surface polish, PR 8)
- The panel starts with one card: the lane's **timeline**, its two compared versions as points on a
  line, **Before** (an open dot) and **After** (a filled one), and **Save version** (Capture now's words)
  as the line's next point. A point shows its version's time to the second, its day, and "First capture"
  when it is one. A version with nothing to compare it with stands alone, as "Version".
- Each point is a button (`aria-expanded`) that opens the lane's versions under the line (History, below)
  to choose that side: After any listed version, Before any listed version older than After. The same
  button, or Escape in the list, closes it and gives focus back to the point.
- The versions are listed only while a point has them open, and at most `VERSIONS_SHOWN` of them are drawn:
  "N newer" above and "N older" under them move on by as many. "Load more" follows the last one listed. The keys
  (History, below) go through all that are listed, and Tab reaches the selected version, or the first one drawn.
- Versions between the two are not compared: when there are some, a line says how many ("2 versions
  between these two are not compared.", `versionsBetween`). Where a version could not be read back
  (`skipped`) it is at least as many: "At least 1 version between these two is not compared.".
- The capture's outcome is announced in the same card, under the line.
- Save version stays focusable while it can't be used (`aria-disabled`), and is one control whatever the line
  shows: the first capture and another lane leave the focus on it.
- A control that goes away with what it asked for leaves its focus to what is still there (`useFocusKept`): the
  comparison's Retry and Load more to that card, the list's Load more to its selected version, the gallery's to
  the gallery, an area selection's Cancel to what starts one (or shows it), a closed preview's to its Preview
  button, and any other, on this page or the next, to the timeline's card (without a web page, the hint). Focus
  the user has moved stays where it is.
- The project a version is saved to and the page's screenshots share the panel's last card, on one row:
  the project picker, "Projects", and "Screenshots · N" (`aria-expanded`), which opens the screenshot
  buttons, the full page's note and the gallery. An area selection's band shows whether it is open or not.

## Capture now
- **Capture now** is enabled only when main would take the capture (`canCapture`): the tab shows a
  web page that has finished loading, its audit is **ready**, taken since that load
  (`auditedSinceLoad`, main's own condition: one taken before the page finished loading stays on screen
  until the next is there) and settled (robots.txt no longer `pending`: that audit is provisional), and no capture is running. Otherwise it is disabled, and a
  line says why. Main's refusal stays the authority; this only keeps the button honest.
- It calls `changes.capture({ tabId, projectId })` (`captureInput`). The project has one source,
  `components/changes/capture-project.ts` (`captureProject` / `setCaptureProject`), read by the
  panel and by the palette alike: `undefined` (Unfiled) until Task 6's project picker sets it.
- The outcome is announced in a polite live region (`captureOutcomeText`):
  - a lane's first version: "Captured the first version of this page.";
  - a new version: "Captured a new version: N changes." (one change: "1 change");
  - an unchanged page: "No change since the last capture.";
  - of a page read only in part, or compared with a version that was (`partial`), only what was seen: "No change
    found since the last capture, but the page was read only in part.", "2 changes in what was read", "the first
    version of this page, read only in part";
  - a refusal: its `CAPTURE_REFUSAL_MESSAGES` text;
  - an IPC failure: "The capture could not be saved."
- After a capture (from the panel or the palette) the history is read again. **Every read** of it (the first,
  one after a capture, a delete or a Retry) goes as far as it was listed (a "Load more" is not undone) and as
  far as each version that must stay on screen: the captured one and both sides of the choice. It follows the
  cursor (`historyReadLimit`, `historyGoalMet`; at most `MAX_HISTORY_READS` pages).
- A chosen version that is still further back than that is never swapped for another: "A version you chose is
  further back." with **Load more**, and no comparison.
- The captured version is then the one shown, unless a lane or a version was chosen since the capture was
  **started**: that choice stays, whole (its lane and both its sides), and the new version is only listed. A
  capture of another page moves nothing here (`PageCapture`: its page and when it was started).

## History
- `changes.history({ url })` for the tab's URL, newest first, one page (`HISTORY_PAGE_SIZE`) at a
  time. **Load more** reads the next page through the answer's cursor, and appends it (a version
  already listed is not listed twice).
- The history is read again when the tab, or the tab's URL, changes.
- Each version shows its time (`toLocaleString`, to the second), its capture count ("1 capture", "N captures") and
  its summary against its parent (`versionSummaryText`):
  - "First capture" when it has no parent;
  - "What changed could not be read" when its stored diff does not read back, or is missing while its
    parent is listed, or may be (more pages to read, or a version not read back);
  - "Earlier versions removed" when it has a parent but no summary (the parent or the diff was
    purged);
  - otherwise each region with changes, in `DIFF_REGIONS` order, `DIFF_REGION_LABELS` and its count
    (`Head 1 · Main content 2`); "No visible changes" when every count is 0. Of a diff of captures cut
    short: "Head 1 in what was read", "No change found in what was read".
- A read the database fails (`failed`) is an error with **Retry**, never an empty history; a version that does
  not read back (`skipped`) is said: "Some versions of this page could not be read back.", and "No captures of
  this page yet" is then not.
- A **Load more** that fails says so beside its own button, in the list and in the comparison.
- The list is keyboard-navigable: each version is a button; Tab reaches the list once (roving
  `tabIndex`, on the selected version); ArrowUp / ArrowDown move between them, Home / End go to the
  first and last; Enter or Space selects.
- A count is of the whole history only when all of it is listed (`listedInPart`: it has more pages, or a version was
  `skipped`). Else the count badges (the saved versions, the lane chips, Screenshots) and "N older" read `N+`, "0+" too,
  and the list says its size is not known (`aria-setsize="-1"`). "N newer" reads `N+` only where one was `skipped`.

## Lanes
- Versions are grouped into lanes by `laneKey` (`groupByLane`), in the order of each lane's newest
  version. A lane's label (`laneLabel`) is its render profile (`null` or the default profile:
  "Default"; a quick profile: its label, e.g. "Googlebot smartphone"; any other:
  `renderProfileSummary`), then its search parameters when it has any (the query in quotes, then the
  engine's label, country, language, location and device), joined with ` · `.
- With more than one lane, chips at the top name each lane (`aria-pressed` on the chosen one); the
  list shows only the chosen lane's versions. Which lane is shown, in order: the one the user chose
  (while it is in the history); else, after a capture, the captured version's lane (also after a
  "no change" capture whose version is not on the first page: the re-read reaches it); else the
  newest version's lane.

## Diff
- Selecting a version shows its diff against the previous version **of its lane**
  (`changes.diff({ fromVersionId, toVersionId })`). At first the lane's newest version is selected,
  so the latest pair is shown. The Before point chooses any older version of the lane that is listed;
  each reads its time to the second, its capture count and its summary.
- With no older version listed: "First capture: there is nothing to compare it with yet." when the
  version has no parent; "Earlier versions removed" when it has one but it is gone (or Load more, when
  the history has more pages; "could not be read back" when one was `skipped`).
- The diff's heading is its number of changes ("5 changes"), all of them, also when not all are listed.
- The diff is one list, by region in `DIFF_REGIONS` order (`groupChangesByRegion`; each region has a
  heading with its count, for screen readers). Each change is one row:
  - its field (`DIFF_FIELD_LABELS`) over its region (`DIFF_REGION_LABELS`);
  - its kind as text, never colour alone (`CHANGE_KIND_LABELS`: "Added" and "Removed" beside the region;
    "Changed", which both words in the row show, for screen readers);
  - what changed, once (`changeParts`): prose (`INLINE_FIELDS`: titles, descriptions, headings, link text)
    and an edited text block as one sentence that holds the old and the new words; any other value as
    `old → new`; an `added` change only its new value, a `removed` one only its old;
  - removed words are struck through and added words underlined, all as text, and "removed" / "added"
    said to screen readers. Without the added words the row reads the old text, without the removed ones the new;
  - its context line, when it has one, labelled by what it names (`contextLabel`: a text change's
    is the unchanged block it **follows**, a link's its URL, a heading's its tag).
- All the sentences of one diff share one budget (`diffRows`, `inlineDiffs`: `maxWorkCells` of work and
  `maxInlineSegments` pieces, the diff's own segments included). A change past it is its whole old value and its
  whole new one. The rows are worked out once for a diff, not again when something beside them changes.
- `truncated`: "Showing the first N of M changes." `partial`: "One of these captures was read only
  in part, so some changes and removals may be missing."
- Over `REGION_LINKS_MIN` changes, links above the list go to each region (its name and count).
- **Show unchanged** (a toggle button beside the heading) lists the regions with no change (`unchangedRegions`).
- No change at all: "These versions read the same."
- A `partial` diff says only what was seen: "No changes in what was read" (or "5 changes in what was read"), "What
  was read of both versions is the same. The rest was not compared.", and "Show other regions", listed as "No change
  found, in what was read of".
- A diff answered `null`: "These versions cannot be compared."
- A diff that could not be read: a line and **Retry**.

## States
- loading (`changes-loading`), error with Retry (`changes-error`), empty ("No captures of this page
  yet", `changes-empty`), no web page (`changes-no-page`).

## Inert page text
Everything from the page (titles, headings, link text, `href`s, text blocks, context, segments) is
React text in a `<bdi>`: never `dangerouslySetInnerHTML`, never a link. A link's `href` is shown as
text. No inline `style` attribute anywhere (strict CSP).

## Command palette (`changes-palette.ts`)
- "Open Changes panel" (`panel.changes`: the panel's own jump, `FEATURE_PANEL_JUMPS`).
- "Capture this page" (`changes.capture`): offered on a web page with a ready audit; runs
  `changes.capture` and answers the outcome text; the panel's history is read again.

## Scenarios

### Unit (`apps/desktop/src/renderer/__tests__/changes-view.test.ts`)
- **Scenario: lanes-group-and-label** — versions of two lanes group by `laneKey` in the order of each
  lane's newest version; a `null` or default profile is "Default", a quick profile its label, another
  its summary; search parameters follow the profile.
- **Scenario: version-summary-text** — "First capture", "Earlier versions removed", region counts in
  `DIFF_REGIONS` order with their labels, "No visible changes"; never "removed" of a parent that may only not be listed.
- **Scenario: regions-group-in-order** — changes given out of order group by region in
  `DIFF_REGIONS` order, keeping their order within a region; `unchangedRegions` lists the rest.
- **Scenario: change-kind-labels** — every `CHANGE_KINDS` entry has a label; capture counts are
  worded ("1 capture", "3 captures").
- **Scenario: capture-outcome-text** — a first version, a new version (1 change, N changes), no
  change, each refusal's message.
- **Scenario: capture-needs-a-settled-audit** — `canCapture` only with a ready audit whose robots.txt
  is not `pending`, of a loaded web page.
- **Scenario: history-reads-cover-their-goal** — `pageUrlOf` drops the fragment; a re-read asks for as
  many versions as were listed (in pages of at most `MAX_HISTORY_PAGE`) and runs until the captured
  version and both sides of the choice are listed or the history ends; a text change's context "Follows".
- **Scenario: change-in-one-line** — an edited title is one sentence whose segments rebuild both sides; a
  link's text too; a word count is `old → new`; an added value has no old one, a removed one no new.
- **Scenario: diff-rows-share-one-budget** — of 500 edited links of 200 characters the first are sentences, the
  last whole values, and their segments together stay within `maxInlineSegments`.
- **Scenario: versions-drawn-in-a-window** — `windowStart` moves the window only as far as shows a row, within the list.
- **Scenario: versions-between-are-counted** — the versions between the two compared, none for neighbours
  or when a side is not in the lane.
- **Scenario: compare-candidates** — the older versions of a lane, the default pair, and merging a
  further history page without repeats.

### Unit (`apps/desktop/src/renderer/__tests__/changes-panel-cases.test.ts`)
- **Scenario: panel-cases** (`surface-parts.feature.md`) — a comparison cut short; a history, a comparison and a
  capture that fail; the last page's history, comparison, audit and capture; a capture saved after another
  comparison was chosen; navigation while a capture runs; and each control that goes away.
- **Scenario: changes-chosen-versions-stay** — of 20 versions listed the oldest is chosen as Before while a
  capture runs; the new version pushes it to the next page: it is still the one compared. A panel drawn again
  reads as far as its choice, and a chosen version out of reach is said to be further back.
- **Scenario: changes-load-more-during-a-reload** — what Load more listed while the history was read again
  stays listed.
- **Scenario: changes-failures-are-said** — an answer that says `failed` is an error with Retry for the history,
  the comparison, the screenshots and the projects; a failed Load more is said beside the button pressed.
- **Scenario: changes-screenshot-of-another-page** — a screenshot of the last page that ends on this one is
  neither announced nor counted here.
- **Scenario: changes-counts-of-what-is-listed** — with more pages to read, or a version not read back: the versions'
  set size is -1, the badges, "older" and the saved versions read `N+`, and the versions between are "at least" as
  many where one was skipped, and no parent is said to be removed; a history listed whole has its exact counts. A closed gallery whose every screenshot
  was skipped reads "Screenshots · 0+".
- **Scenario: changes-list-built-when-opened** — no version is drawn before a point is opened; of 110, 50 are,
  and the keys and "older" reach the rest without losing the focus.
- **Scenario: changes-rows-are-worked-out-once** — 500 edited links draw a bounded number of segments, and showing
  the other regions cuts no text again.

### Command palette (`apps/desktop/src/renderer/__tests__/changes-palette.test.ts`)
- **Scenario: changes-palette-actions** — "Open Changes panel" opens the panel focused; "Capture
  this page" is offered only on a web page with a ready audit, calls the capture with the tab's id
  and answers the outcome (and tells the panel, with the answer, the page and when it was started); it is not offered for a provisional
  audit or a loading page; the built-ins leave the panel's jump to it.

### End to end (`apps/desktop/e2e/changes.e2e.ts`, loopback; the page can be switched v1 ↔ v2)
Each comparison starts with its own capture of v1, even in a fresh worker. Wait for the
served HTML comparison to settle before capturing so its final audit cannot replace the
first result during capture.

- **Scenario: changes-capture-first-version** — open the Changes panel, capture: one version,
  "First capture".
- **Scenario: changes-capture-no-change** — capture again with nothing changed: still one version,
  its capture count 2, "No change since the last capture" announced.
- **Scenario: changes-diff-by-region** — switch the page to v2, reload, wait for the new ready
  audit, capture: two versions, the two points of the timeline; the diff shows a Head title change and a
  Main content text change, each one sentence with the old and new words, and a Navigation link change,
  each naming its region. The points open the versions; nothing is cut at the default or narrowest panel.
- **Scenario: changes-history-shows-while-pending** — a captured page, left and then loaded again by a
  load that never finishes (its audit pending), still lists its history while the tab is loading, and Capture now is disabled
  with its reason.
- **Scenario: changes-renders-page-text-inert** — page text holding markup shows as text: no
  element, link or script from it in the panel, and nothing it would run ran.
