# Feature: DOM inspector

Spec: `specs/inspector.spec.ts` (`INSPECTOR_WORLD_ID`, `INSPECTOR_LIMITS`, `DOC_TOKEN_PATTERN`,
`INSPECTOR_REFUSALS`, `INSPECTOR_REFUSAL_MESSAGES`, `INSPECTOR_PICK_HINT`, `INSPECTOR_PICK_NOTE`,
`INSPECTOR_LABELS`, `INSPECTOR_LINK_RELS`, `INSPECTOR_REGION_LABELS`, the input and answer types) and
`specs/inspector.schema.ts` (their Zod schemas). Phase 6 Task 8. Implemented by
`apps/desktop/src/main/inspector/` (`page-script.ts`, `service.ts`), the `inspector` router in
`packages/ipc-contract/src/inspector-router.ts` (`InspectorService` there too), and the Inspector
panel (`components/changes/Inspector.tsx`, `inspector-view.ts`, `inspector-palette.ts`).

## Page scripts
One self-contained function (`inspectPage`), serialised with its request and limits and run with
`executeJavaScriptInIsolatedWorld(INSPECTOR_WORLD_ID, …)`. Nothing the page defines reaches it; its
state lives on the isolated world's own global.
- **Token**: the first call in a document makes a random 32-hex token on that global; every answer
  carries it as `docToken`. A call passing another document's token answers `stale` and does nothing.
  `null` means "whichever document is shown", and is taken only for the first read of a document
  (`<html>`'s children from offset 0) and a pick.
- **Paths**: a node is the list of element-child indices from `document.documentElement`, at most
  `maxPathDepth` long, with the tag the caller expects there (`null` only with a `null` token).
  The inspector's own host is never a child (left out of indices and counts). No element at a path,
  or another tag there (within one document a path can come to name another element): `not-found`.
- **Children** (`children(path, token, offset)`): the node's own row and up to `maxChildren` of its
  element children from `offset`, with `more` past them. A row is the index, the lowercased
  `localName`, the `id`, the first `maxClassNames` class names, the element-child count, its own
  direct text (child text nodes only, whitespace collapsed, at most `maxTextPreviewChars`),
  whether it hosts an open shadow root (shown, not entered) and its **SEO facts**
  (`InspectorRowFacts`). Names are cut at `maxNameChars`.
- **A row's SEO facts**, read with the row, so one answer covers every row it lists: a heading's
  level; for an `a` or `area`, whether it has an address (`href`, or an SVG link's `xlink:href`) and
  which of `INSPECTOR_LINK_RELS` its `rel` holds; an image's `alt` (`null` when it has no such
  attribute, cut at `maxTextPreviewChars`) and its source's file name (`''` for none or a `data:`
  URL, cut at `maxNameChars`; an address there was no room to read is among the `unread`); its own `lang`; and, for `header`, `nav`, `aside` and `footer`, how
  many links with an address are inside. That count walks the nodes under it, at most `maxLinkScan`
  in one answer over all its rows; a row the walk doesn't finish has no count (`null`), never a part
  of one. Nothing is fetched and no layout is asked for.
- **Around** (`around`, on a node's answer only): the rows of the elements it is in, up to `<html>`, each with its path, read
  in the same run: the details say its language and its region, which are theirs.
- **What is there is decided before anything is cut**: a word is looked for in the whole `rel` (split at the
  spaces HTML splits it at), and a text is cut from its first character that is not a space, so an `alt`, a `lang`
  or a preview is empty only when nothing is written.
- **One answer reads a bounded amount**: the attribute values its facts are looked for in share one budget
  (`maxFactChars`; a short value is always read). A value there is no room left for is not read, and the row says
  which (`unread`): "rel not read", never "no `rel`", "file name not read", never an empty name; in the details such a value is "…". The outline's label
  is made of the element's tag, id and first class, and reads nothing else. A node's details and its row have a
  budget each, so the row says what a listing says.
- **Details** (`node(path, token)`): the tag; the first `maxAttributes` attributes in attribute
  order (names cut at `maxAttributeNameChars`, values at `maxAttributeValueChars`, each marked
  `truncated`), `attributesMore`; `getBoundingClientRect()` and the document offset (plus the
  scroll position); the computed styles of `computedStyleProps`, in order; the landmark region (the
  rules of `changes-diff.feature.md`, Regions, as `changes/regions.ts` applies them, inlined), or
  `head` ("Not in the page body") for `<head>` and what is in it, or `null` ("Not known") where a `role` that
  decides it was not read, each element's being read once an answer; the SEO facts (heading level; a
  link's resolved `href`, `rel` and `target`; an image's source, `null` when it has none, its `alt`
  and natural size; a meta's name or property and content; a `link[rel]`'s `rel` and resolved
  `href`, `''` when it has none: a missing URL is never reported as the page's own; the element's own
  or nearest ancestor's `lang`); and the element-child count. A value cut to `maxValueChars` ends in "…"; a `rel` is
  cut between its words, never in one.
- **Pick** (`pick(token)`): a transparent **cover** in the overlay's closed root
  (`pointer-events: auto`) takes the whole viewport, so no page element and no frame receives the
  pointer. The element under the pointer is found by hit-testing (`document.elementsFromPoint`, the
  overlay's host left out); a hover outline with a small tag label follows it, and the user's click
  picks it and resolves its path (an element deeper than `maxPathDepth` is answered as its ancestor
  at that depth; over a frame, the frame itself). Afterwards a **selection outline** stays on it
  until `clear` or a new pick; the cover goes.
  - Only trusted input (`event.isTrusted`) moves the outline, picks or ends a pick.
  - Every pointer, mouse and touch event, the click and the context menu are stopped in the capture
    phase on `window` (`preventDefault`, `stopPropagation`): nothing later hears them, nothing is
    focused, followed, submitted or opened (Chromium shows no context menu, the page's or frost's,
    for a cancelled `contextmenu`). Touch listeners are not passive, so a tap does not scroll or click.
  - **What the page can see** (`INSPECTOR_PICK_NOTE`): the overlay's host element (not inside its
    closed root), and those events in its own capture listeners on `window` registered before the
    picker's, with the **host** as their target, never the element under the pointer.
  - Esc (the page's, and main's: see the service), `cancelPick`, `pickTimeoutMs`, a trusted
    `pagehide` (the page's own does nothing), a new pick, `clear`, or the page removing the overlay's
    host (seen by an observer, and checked by every handler and redraw) end it with nothing (`null`).
- **Highlight** (`highlight(path, token)`): outlines one node (a tree row hovered or focused);
  `path` `null` takes that outline off. **Clear** ends any pick and takes every outline off.
- **The overlay**: one host element of the inspector's own appended to `<html>`, a closed shadow
  root, styles set through the CSSOM only (`style.setProperty`), `pointer-events: none`; outlines
  follow scrolling and resizing. The host is removed as soon as nothing is outlined; a host the page
  appends again is inert (empty, hidden, no listener). Nothing is ever written to a page element.

## Search and sources (Phase 11 Task 5, SL-047)
Spec: `INSPECTOR_SEARCH_MODES`, `INSPECTOR_SEARCH_LIMITS`, `INSPECTOR_SOURCE_KINDS`,
`INSPECTOR_SOURCE_MAX_CHARS`, `INSPECTOR_SOURCE_VIEW`, `INSPECTOR_SOURCE_NOTES`, the refusal
`invalid-selector`; `seo-javascript.spec.ts` `SERVED_SOURCE_MAX_CHARS`, `SERVED_SOURCE_KEEP`.
- **Search** (`search(token, mode, query)`, in `INSPECTOR_WORLD_ID`, read-only): `text` walks the
  document's elements in document order (the overlay's host left out) and matches an element whose
  own text (its child text nodes) holds the query, case-insensitive; `selector` hands the query to
  `querySelectorAll` (a query it throws on answers `invalid-selector`). It answers each match's path
  and tree row, at most `maxResults`; it looks at no more than `maxNodesVisited` nodes (text mode:
  `<html>` and every child node it walks, of any kind (element, text, comment), each once; selector
  mode: the selector's matches). A full list, or a selector with more matches than are looked at, sets `more`. A page
  not searched whole sets `inPart`: the walk stopped at its cap, or an element's own text was read
  only in part, with no match in that part. A match deeper than
  `maxPathDepth` is left out (its ancestor chain is checked before its path is made) and sets `tooDeep`: the
  panel says that such matches are not listed, never that nothing matches. The query is data in the script's request (JSON), never code; it is
  1–`maxQueryChars` characters, not blank, with no control character.
- **Rendered source** (`source(token)`, in `INSPECTOR_WORLD_ID`, read-only): the doctype (its
  name, public and system ids), a line break, and `<html>`'s `outerHTML`; nodes outside `<html>`
  (comments before or after it) are left out. The overlay's host is left out: while it is in the
  page the top level is serialised child by child, `<html>`'s start tag written from its attributes
  with HTML attribute escaping (`&`, U+00A0, `"`), never by cloning it (a clone of a customised
  built-in would run the page's constructor); the host itself is never touched. Cut at
  `INSPECTOR_SOURCE_MAX_CHARS` without splitting a surrogate pair (`truncated`). Bounded by
  `scriptTimeoutMs` like every inspector call. Main keeps the last rendered source it answered (one,
  over all tabs) under a fresh `ref`.
- **Served source**: main never fetches for it and never decodes. The served HTML the audit fetched
  (`seo-javascript.feature.md`, Fetching) is decoded in the analysis worker with its parse, which
  answers `sourceText` (cut at `SERVED_SOURCE_MAX_CHARS`, `sourceTruncated`); main checks it and
  keeps it for the `SERVED_SOURCE_KEEP` most recent documents, each answer with a serial (`ref`). The
  service reads the tab document's generation (bumped by each new document) and URL, has the page
  confirm its token, and reads both again: the page not the panel's, or either changed meanwhile, is
  `stale`. Then it answers the tab's served state for its URL, user agent and scripting: `pending`,
  `unavailable` (the reason and HTTP status), `not-fetched` when nothing was fetched or its source is
  no longer kept, or the text and its `ref` (`truncated` when the text or the fetched bytes were cut).
- **Copy source** (`copySource(tabId, docToken, kind, ref)`): the chrome names the `ref` of the
  source it shows, never its text. Rendered: main writes the text it kept under that `ref`, if it is
  the last one it answered, for that tab and document, and the page still shows that document.
  Served: main writes the served entry that `ref` names, if it is still the tab's for its current
  document and URL (checked as above). Anything else is `stale` and nothing is written. Main keeps
  one rendered text at a time and drops it on `clear` of its tab, when its tab's WebContents is
  destroyed, and on Clear Browsing Data (whole-branch review).

## The service
`createInspectorService(deps)` (main):
- only the active tab (`not-active`), an open one (`no-tab`), showing an `http(s)` page (`no-page`);
  `clear` works on any open tab (the panel clears the one it leaves);
- every script call has a deadline (`scriptTimeoutMs`; a pick `pickTimeoutMs` more), past which the
  call is `failed` (a pick is then ended in the page too);
- every answer is checked with `inspector.schema.ts` (strict, capped); one for another path,
  offset or document than asked is refused; the page may not answer a refusal of its own;
- one pick per tab (`busy`); a main-frame navigation, the tab closing or leaving the front, Esc
  (`before-input-event`: main hears it before the page, which never gets it, nor its key-up, as
  `browser/tab-events.ts` does for fullscreen), `cancelPick` or `clear` end it (`cancelled`); the
  page gets keyboard focus while picking, so the user's Esc reaches it;
- never rejects; one log line per failure in frost's own words, never page text or a URL.

## Router
`inspector.children`, `inspector.node`, `inspector.search` and `inspector.source` (queries),
`inspector.pick`, `inspector.cancelPick`, `inspector.highlight`, `inspector.clear` and
`inspector.copySource` (mutations). Each starts `enforceSender`, then `requireInspector` (fails
closed without the service), takes a strict input (`tabId`, a path and its expected tag, the
`docToken`, an offset, a search mode and query, a source kind; never a script or page text, and a
selector only as `search`'s capped query; a `null` token or tag only for `children` of `[]` from
offset 0, and a `null` token for `pick`) and checks its answer on the way out.

## The panel
An Inspector rail item after Changes (`SEO_PANELS`, no rules, no status dot).
- A lazily read tree: `<html>` open at first; a row opens on its twisty, → or a pick, reading its
  children then; "Show more" (a tree row of its own, last in its group) reads the next
  `maxChildren`. The ARIA tree-view pattern: `tree`, `treeitem` with `aria-level`, `aria-expanded`
  and `aria-selected`, `group`; ↓/↑, Home/End, → opens or moves in, ← closes or moves up,
  Enter/Space selects (on "Show more": reads more, and focus moves to the first new row if it is still on "Show
  more" then); roving
  `tabIndex`. Tree keys are taken only from a row.
- The panel starts with one row: the views, and Pick element at its end (its place is Cancel's while
  picking), with the note on what the page can detect under it. Then, in one card, the search, the tree, and the selected element's details.
- A row shows `<tag#id.class>` and its text preview (an image's `alt`, else its file name), as inert
  text, and at its end what its SEO facts say, in words (`rowMark`): "Level 2", "Has alt", "Empty
  alt", "No alt" (a warning: its mark beside it), "Link", "No address", "nofollow", "2 links", a
  language. They are the page's as its parent was read; the details are read when it is selected.
  The words are part of the row's name for a screen reader. A long name is cut in the row; selecting
  it shows all of it in the path. Hovering or focusing it outlines
  its node on the page; leaving it, the row going away, or a read of the tree's top take the outline
  off (always sent, whatever the panel is doing).
- "Pick element" shows `INSPECTOR_PICK_HINT` with Cancel in a polite live region; a pick opens the
  tree down to the element (at most 100 pages of children in all; a new pick, a read of the tree, or anything
  the user does in the tree or the search stops it), selects it (the focus goes with it unless the user has moved
  it since the pick or the choice began; an element that is gone is said to be) and shows its details; "Clear outline" takes the selection outline off, and
  the focus it had goes to Pick element. That the page can detect a pick
  (`INSPECTOR_LABELS.pickNote`) is said right under Pick element, however long the tree and the details
  are, and is its description; it opens to `INSPECTOR_PICK_NOTE`.
- **Details**, under the tree in the same card: the path to the element from `<body>` (or `<head>`),
  each step its `tag#id`, the last its whole name; its SEO facts first ("Missing" marked for an
  absent `alt`), then box, document offset, region, child count and tag; "Attributes · N" (`N+` when
  more are not listed) and "Computed styles" open the name/value table and the styles, and stay open
  from one element to the next. All inert text.
- **Readings of different moments.** The tree is read a piece at a time, on a page that can change in between. Readings are
  not compared to find that out; what one could say of another is not shown, or says when it was read:
  - A landmark's link count is shown only while its row is closed with nothing in it chosen, and no answered search is
    on screen. A match's row has none.
  - A search is a statement about its moment. Its rows stay as it read them (the tree takes them over for the rows it has).
    As soon as anything is read after it (a listing, a node, a pick), its count reads "N matches when you searched"
    (without a match, "When you searched: No element matches."), with "Search again" beside it.
  - Choosing a row or a match reads that element, and its details and its row are of that one answer, as are the language
    and the tag of the rows around it. An element is said to be gone only when a reading made for that choice says so: a
    listing read before that lacks it, or has another element there or around it, is read again first, from `<html>` down.
  - All of that is one choice: what had the focus when it was made and the 100 pages are the same for every reading of it, and
    whatever is under way for it ends with the next one. A match or a pick chosen takes the element chosen before it
    away; gone, nothing is chosen, and the status alone says so.
  - A row read again keeps what is listed under it only with the same tag, id and number of children; otherwise it closes. (An
    element around the one chosen is not read for itself: it keeps the listing the choice is in, unless its tag is another.)
  - Where another element (another tag) has the place of the one chosen, nothing is chosen any more: its details, an answer
    still awaited for them, and "Element picked" go. While it is the same one, its details are read again once its row, or the language
    around it, is read differently. Of two elements chosen one after the other, the last one's are shown.
- A focus the tree is asked to take (a pick, a match, "Show more") is given only if it is still where it was when
  it was asked for; another view, another choice or a new search takes the request back.
- A row that goes away while it has the focus (the page changed) leaves the focus on its nearest
  parent still listed, and one row is always the tree's tab stop. Any other control that goes away with the focus
  leaves it to what is still there (`useFocusKept`): a match to the search field, the details' to the tree's row, a
  source's to the source view, anything else to Pick element, or to the hint without a page.
- A new document (`documentSeq`) or a new URL in the same one (`did-navigate-in-page`) reads the
  top of the tree again, without waiting for the page to finish loading. The rows, the details, the matches and a
  source are of the page before, so they go at once (the search field and what is typed in it stay). In the same
  document the panel then opens again what was open, reading each open row's children anew (as many as were
  listed, at most 100 pages in all), and last the row that was chosen, whose details are read again; a row whose
  element is another one (tag or id) stays closed. Whatever the user does in the tree meanwhile stops it. A focus
  that was in the tree waits on it and goes back to its row. A row is the same one only while its element, and each
  one around it, still has its tag (an id may be what the page changed): where another element has its place, the
  focus goes to the nearest parent that is the same, and the row is no longer chosen. Another document starts afresh, with a note; so does
  one that answers `stale`. Another tab starts afresh.
- **Views**: Tree, Rendered and Served (a toggle of pressed buttons). The Tree view has a search
  form (the query, mode Text or CSS selector, Search); its matches are a list of rows
  (`<tag#id.class>` and the text preview, inert text); choosing one opens the tree down to it and
  selects it, as a pick does (with another element at its path by then, it says the match is gone and selects
  nothing). A full list says that only the first matches are there (`searchMore`); a page not searched whole, that they were
  found in the part searched (`searchInPart`), or that none was (`searchNoneInPart`).
  Find in a source cut short says it of the part shown (`findNoneInPart`; with matches, their number has a "+"). A source view reads its source for the panel's document when shown
  (and again on "Read again" or a new document), says what it is (`INSPECTOR_SOURCE_NOTES`), and
  lists it as numbered text rows (`INSPECTOR_SOURCE_VIEW`: long lines wrapped into rows, a page of
  rows rendered at a time, "Show more lines" / "Show earlier lines", never more than `maxRendered`),
  each row React text in `<bdi dir="auto">`, never markup. Find in source searches the source itself
  and marks the rows a match covers (a match across a wrapped row's boundary marks each row it
  covers, overlapping matches included; council rounds 1 and 2, `find-across-row-boundary`), and moves between them (Enter, Previous,
  Next); a match outside the rendered rows renders the
  page of rows around it instead. Copy source asks main with the view's `ref`; a `stale` answer reads
  the source again and says so. A source view reads again on a new URL in the same document (an
  in-page move). The served view says when the served HTML is still being fetched (it reads again
  every second, a few times) or why there is none (`SERVED_UNAVAILABLE_MESSAGES`).
- **Command palette** (`inspector-palette.ts`): "Open Inspector" (its own jump, in
  `FEATURE_PANEL_JUMPS`) and "Pick an element" (on a web page; opens the panel and picks, for
  whichever document is shown: a `null` token).

## Known limits
- Shadow DOM: an open shadow root is marked, not entered; a closed one is invisible. A click inside a
  shadow tree picks its host.
- Frames: the tree and the picker cover the top document only; an iframe is a leaf, and a pick over
  one picks the frame.
- The page can see the overlay's host element, and the pick's events, targeted at that host, in
  capture listeners it registered on `window` before the picker's.

## Scenarios
### Page scripts (`apps/desktop/src/main/inspector/__tests__/page-script.test.ts`)
- `inspector-paths-resolve`: the token is made once per document; children of `<html>`, `<body>`
  and `<main>` resolve by path with their rows (direct text only, classes, open shadow marked); a
  path naming nothing, or another tag than expected, is `not-found`.
- `inspector-answers-are-capped`: children page at `maxChildren` with `more` and `offset`; classes,
  text previews, attribute counts, names and values are capped; a path past `maxPathDepth` names nothing.
- `inspector-rows-carry-seo-facts`: one children answer has the facts of every row it lists: a
  heading's level, a link's address and `rel`, an image's `alt` and file name, `lang`, a landmark's
  links; a search's matches have them too.
- `inspector-row-facts-are-bounded`: a long `alt` or file name is cut, a `data:` source has no name;
  the link walk stops at `maxLinkScan` over the whole answer, and a row it doesn't finish has no count.
- `inspector-facts-share-one-budget`: past `maxFactChars` a long `rel`, `alt` or `lang` is `unread`, and so is the file name
  in a long address; short values after it are read; the details mark such a value.
- `inspector-facts-come-from-whole-values`: `nofollowx` after 292 spaces is not `nofollow`, and `nofollow` after
  5,000 is; an `alt`, a `lang` and a text after hundreds of spaces are there, one of spaces only is empty; the
  details agree, and mark what they cut.
- `inspector-stale-token`: another document's token answers `stale` for children, node, highlight and pick.
- `inspector-node-details`: an H1's tag, attributes, styles, region and SEO facts; a link's, an
  image's, a meta's, a `link[rel]`'s; `lang` inherited; `<head>`'s region; a missing `src` / `href`
  reported missing.
- `inspector-node-and-row-are-one-reading`: a link changed after its parent was read: the node's answer has its
  row as it is now, the same as its parent read again lists; a long value takes nothing from the row's own budget.
- `inspector-node-answers-with-what-is-around`: a node's answer has the rows of what it is in as they are now, up to
  `<html>`; a listing and a search have none.
- `inspector-region-agrees-with-regions`: on the landmark fixtures, every heading and link has the
  region `changes/regions.ts` gives it.
- `inspector-region-not-known`: past `maxFactChars` an element in one whose `role` was not read has no region, one
  in a landmark nearer to it has that one's; loose content has none where the unread one may be the main landmark;
  a role that fits is read once, and decides.
- `inspector-pick-needs-trusted-click`: the page's synthetic click, pointer move and Esc do nothing
  (and are left alone); the user's pointer moves the outline and the user's click picks, with nothing
  after the picker hearing it; the selection outline stays until `clear`; the DOM is as it was.
- `inspector-pick-hit-tests-under-the-cover`: the element under the cover is found by hit-testing
  (a frame picks the frame); a right-click and a touch are cancelled and keep the pick going; no page
  listener hears any of it; the cover is down afterwards.
- `inspector-pick-ends-without-picking`: Esc, `cancelPick`, the timeout, a trusted `pagehide` (not
  the page's own), a second pick and the host's removal (also a click before any observer ran) each
  end it with nothing; a host the page appends again is inert.
- `inspector-outline-lifecycle`: a highlight adds the host (left out of paths and counts); `null`
  removes it once nothing is outlined.
- `inspector-leaves-dom-unchanged`: after reading, outlining, picking and clearing, `outerHTML` is
  as it was and no element has a `style` attribute.
- `inspector-scripts-are-self-contained`: every script compiles and runs in a fresh context; it
  runs in `INSPECTOR_WORLD_ID`.

- `search-text-finds-paths`: text search finds elements by their own text, case-insensitive, in
  document order, with paths that resolve and rows; the overlay's host is never a match.
- `search-selector-invalid-refused`: a selector search answers matching paths; a query
  `querySelectorAll` throws on answers `invalid-selector`.
- `search-capped`: at most `maxResults` matches (`more`), and at most `maxNodesVisited` nodes
  looked at, comments and empty elements included (`inPart`); a selector match deeper than
  `maxPathDepth` is left out and said (`tooDeep`), a text match too; a stale token is `stale`.
- `search-says-what-it-did-not-read`: a long text read only in part, without a match in that part, sets `inPart`, also with a match elsewhere.
- `serialize-capped-and-truncated-flag`: the rendered source is the doctype, a line break and
  `<html>`'s `outerHTML`, the overlay's host left out (`<html>`'s start tag from its attributes,
  escaped, and no node cloned); past the cap it is cut (`truncated`), never splitting a surrogate
  pair; the answer validates.
- `scripts-never-write-dom`: after searches (both modes, an invalid selector included) and source
  reads, with and without an outline showing, `outerHTML` is as it was and no element has a `style`.

### Service (`apps/desktop/src/main/inspector/__tests__/service.test.ts`)
- `inspector-service-refusals`: `no-tab`, `not-active`, `no-page`; `clear` on another open tab.
- `inspector-service-deadlines`: a page that never answers is `failed` after the deadline (the pick
  ended in the page too); a rejecting script is `failed`; no page text in the log.
- `inspector-service-validates-answers`: garbage, over-long, extra-key, wrong-path, wrong-offset,
  wrong-document and self-refusing answers are refused.
- `inspector-one-pick-per-tab`: a second pick is `busy`; `cancelPick`; picked answers are checked.
- `inspector-pick-cancel-paths`: navigation, closing, tab switch, `clear` and main's Esc cancel (its
  key-up kept from the page once); a subframe navigation or another key does not.
- `inspector-tabs-follow-the-browser`.
- `search-stale-doc-refused`: a search or rendered-source answer for another document is `stale`;
  `invalid-selector` passes through for a search only; answers are checked (over-long, extra keys).
- `served-source-unavailable-reason`: the served source is `stale` for another document, or when the
  tab's document generation or URL changed while the page was asked; then `pending`, `unavailable`
  with the reason and status, `not-fetched` without a source, or the text and its `ref`.
- `copy-source-from-main`: Copy source writes the rendered text main kept under the `ref` (not a
  newer reading of the page), or the served entry the `ref` names; another `ref`, document, tab,
  generation or URL, or a served source no longer ready is `stale` and writes nothing.
- `rendered-source-dropped-on-clear-close-and-clear-browsing-data`: the kept rendered text goes on
  `clear` of its tab (not another's), when its WebContents is destroyed (the listener goes too), and
  on Clear Browsing Data (`forget`).

### Router (`packages/ipc-contract/src/__tests__/inspector-router.test.ts`)
- `every-inspector-procedure-enforces-sender` (the new `search`, `source` and `copySource` too),
  `inspector-inputs-are-validated`, `inspector-procedures-call-service`.

### Panel helpers (`apps/desktop/src/renderer/__tests__/inspector-view.test.ts`)
- `inspector-row-marks` (what a row's facts say, one phrase for each), `inspector-path-steps`,
  `inspector-tab-stop` (the row that keeps the tree's tab stop when its own goes away),
  `inspector-same-row` (how far down to a row the elements of two readings are the same),
  `inspector-row-labels`, `inspector-tree-model`, `inspector-tree-keys`, `inspector-details-text`,
  `inspector-palette-actions`, `source-lines-are-text` (a source's rows are plain strings, numbered
  and wrapped, capped, found case-insensitively; the line list renders markup as text, only its
  window), `source-window-bounded` (the first window, a far match's window, and showing more lines
  after or before never render more than `maxRendered` rows).

### Panel (`apps/desktop/src/renderer/__tests__/inspector-panel-cases.test.ts`)
- **Scenario: panel-cases** (`surface-parts.feature.md`) — children, a search and a source read in part; children
  and details that fail; the details and matches of the address before; a match being opened when another row is
  chosen, and two rows chosen in turn; navigation while details and children are awaited; and each control that
  goes away.
- `inspector-reveal-leaves-a-moved-focus`: a match opened while the user goes elsewhere is selected without the focus.
- `inspector-another-page-is-read-anew`: at another address in the same document no row, text or detail of the last
  page stays; what was open and the chosen row are read again in order, once more after a second move, and stop at
  the user's own choice; the focus comes back to its row; another document's rows never stand beside the last one's.
- `inspector-another-element-in-its-place`: where another element has the place of the row that was chosen and had the
  focus, or of one around it, the focus goes to the nearest parent that is the same, and nothing is chosen.
- `inspector-changed-row-shows-one-reading`: a row read again differently takes its details away until they are read.
- `inspector-node-answers-with-its-row`: a link listed, then changed in place, then chosen: the row and every detail
  are of the new one, asked once; a class that changed leaves the row open; another id, or number of children, closes it, and what was under it goes.
- `inspector-another-element-is-not-the-one-chosen`: another tag read where the chosen element was: its details go, an answer
  awaited for them says nothing, and "Element picked" goes; a pick whose element has given its place to another says it is gone.
- `inspector-retry-of-an-earlier-choice-does-nothing`: a link's details that find another element around it, after a match or a
  pick was chosen, read nothing again, and the later one is selected.
- `inspector-retry-keeps-to-who-had-the-focus`: a match or a pick whose tree is read again after the focus went to the search
  field leaves it there; once something is typed, nothing is read again.
- `inspector-match-that-is-gone-leaves-nothing-chosen`: listed or not, its details and the element chosen before go, and the status says it.
- `inspector-says-only-what-is-of-the-choice-now`: that an element is gone is said until another row is chosen, another search is made or another
  page is there; a listing read for an earlier choice that fails says nothing.
- `inspector-retry-has-the-pages-that-are-left`: a choice reads 100 pages in all, the tree read again for it included.
- `inspector-show-more-follows-its-own-listing`: "Show more" on an element that has another number of children by now
  reads its listing from the start to where it was, and on: no two pages of different listings are joined.
- `inspector-focus-asked-for-is-taken-back`: a pick made in Rendered, then Tree, then a search with Enter: the focus stays in
  the search field.
- `inspector-search-is-of-its-moment`: an element listed, changed, then found: the tree's row is the match's. Changed again and
  chosen: the row and the details are the new one's, the match stays as it was found, and the count says when. A match whose element has
  given its place to another one is said to be gone, after the listing was read again, and nothing is chosen.
- `inspector-shows-no-two-moments-as-one` (`inspector-readings.test.ts`, over the page script itself), on a page that changes between readings:

  | What | What changed | What is shown |
  |---|---|---|
  | `header`, `nav`, `aside`, `footer`: the link count | a link in it, or one for another | none while it is open, or closed over the chosen element; the new count once it is read closed |
  | the same | nothing: a count the budget did not finish | none, and what is listed stays |
  | the same, beside a search | a link found by it | none, in the tree and in the matches |
  | what is listed in an element | children added or removed | once the element is read again, it closes; under an element only around the one chosen, it stays |
  | the details: the language, the region | the `lang` of an element around it; another element in its place | the row around it is the new one; the tree is read again down to the one chosen |
  | a search | a match, an element that was none, one that is gone, or nothing | its rows as they were; "when you searched" and "Search again" once anything is read |
  | a match chosen | an element added to a listing read whole; another in the place of one around it | the listing is read again, and the match chosen |
- `inspector-pick-leaves-a-focus-moved-while-picking`: focus moved during a pick stays; else it goes to the row, the
  second time too.
- `inspector-copy-answers-for-its-reading`: a copy that ends after the source was read again says nothing of the new
  reading; one refused as stale says why the source is read again.
- `inspector-source-of-the-address-shown`: a source read for the address before does not replace the one shown;
  "Read again" keeps the focus while it reads.

### End to end (`apps/desktop/e2e/inspector.e2e.ts`, a loopback page)
- `inspector-tree-expands-to-h1`: the keyboard opens `<html>` → `<body>` → `<main>` and selects the H1.
- `inspector-pick-by-mouse`: the trusted mouse on the tab's page picks the H1; its details show
  heading level H1 and the Main content region.
- `inspector-pick-covers-frames-and-menus`: a right-click while picking opens neither the page's
  nor frost's menu; a click over the frame picks the frame, and its link is not followed; afterwards
  the page's right-click is its own again.
- `inspector-ignores-synthetic-click`: the page's own click picks nothing; Esc then cancels.
- `inspector-leaves-page-dom-unchanged`: after a pick and Clear outline, the page's `outerHTML` is as
  it was.
- `inspector-marks-headings-links-and-images`: opening `<main>` once shows each heading's level, each
  link's and image's reading; an image without `alt` says "No alt" with a warning mark, and its details
  put the missing `alt` first. The note on what the page can detect is in view before a pick.
- `inspector-keeps-focus`: Clear outline hands the focus to Pick element; a focused row whose element
  the page removed hands it to a parent.
- `inspector-fits-the-narrowest-sheet`: at the sheet's minimum width nothing overflows it, and a row's
  mark is in view.
- `inspector-stale-after-navigation`: after the tab moves to another page, the tree is read again
  from the top with the note, and shows the new page.
- `inspector-search-selects-node`: a CSS-selector search lists the H1; choosing it opens the tree to it
  and shows its details; a text search finds the link; an invalid selector says so.
- `inspector-search-says-when`: the header closed says "2 links", open or beside a search nothing; a match that is none any more, chosen,
  has its new row in the tree and leaves "1 match when you searched"; "Search again" finds none.
- `rendered-and-served-source`: the Rendered view lists the page's markup as text (the doctype, a
  script's source as text, the H1 after the page's script changed it); the Served view lists the HTML
  as served (the H1 as the server sent it); find marks a row; Copy source writes main's text.

- **inspector-marks-headings-links-and-images** — An expanded tree item's
  name includes its own tag and SEO mark. Child nodes have separate names.
  Give the text or file preview as the item's description so the reader
  can distinguish two similar items without expanding either one.
- **inspector-fits-the-narrowest-sheet** — Keep the Text and CSS selector
  prompts legible at minimum width. Keep an example available for each mode.
