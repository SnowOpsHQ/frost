# Feature: structured data (Schema panel)

Spec: `specs/schema-types.spec.ts` (syntaxes, `SCHEMA_PARSE_LIMITS`, `SCHEMA_DROPPED_KEYS`,
`SCHEMA_ORG_HOSTS`, the common types and their parents, `SCHEMA_TYPE_RULES`, the URL, date and
duration property sets, `SCHEMA_SINGLETON_TYPES`), `specs/seo-limits.spec.ts` (the JSON-LD and markup
caps in `SNAPSHOT_LIMITS`), `specs/seo-snapshot.spec.ts` (`JsonLdBlockSchema`, `MarkupItemSchema`,
`SeoCopySchemaInputSchema`), `specs/seo-rules.spec.ts` (the `schema` rules) and
`specs/seo-sidebar.spec.ts` (the Schema panel). Phase 2 Task 3. Each line maps to one named test.

## Decisions
- **The page only hands over text.** The extractor (isolated world, the same deadline and caps as
  the rest of the snapshot) reads each JSON-LD block's text with bounded `substringData` reads, never
  `textContent` of a huge block, and never parses it. Microdata and RDFa Lite come as flat item
  lists (a nested item is a property holding a later index), so the snapshot's Zod schema can check
  them without recursion: indices point forward and each item is held once, so the items form a
  forest (no cycle, no shared subtree to blow up).
- **Parsing happens in main, in `@app/seo-core`** (`analyseSchema`, pure, memoised per snapshot so
  the rules and the audit share one pass): `JSON.parse` in `try`/`catch` on a block kept whole; on a
  failure frost's own scanner finds the first error's offset (its line and column) and says what was
  expected there. The parsed value is then read with explicit bounds (`SCHEMA_PARSE_LIMITS`: depth,
  values, entities, text length). Page keys never index a plain object: properties are lists of
  `{ name, values }`, `@id`s go in a `Map`, and `__proto__`, `constructor` and `prototype` keys are
  dropped and counted (`SCHEMA_DROPPED_KEYS`). A block cut by the extractor is not parsed at all.
- **One tree for three syntaxes.** Every node becomes an entity: its types (schema.org IRIs and the
  `schema:` prefix shortened to the term), `@id`, properties (names shortened the same way) whose
  values are text, a nested entity, or a reference; its syntax and block. JSON-LD `@graph`, top-level
  arrays, `@list` / `@set`, `@value` objects and `@type` as a string or an array are read; other `@`
  keywords are skipped; context-defined term aliases are not expanded.
- **`@id` references stay references.** An object holding only `@id` is a reference to the entity
  with that `@id` on the page (any syntax, the first one). It is never copied into the tree, so a
  cycle (`a → b → a`) cannot loop, and since a reference is never an entity, references never chain:
  a check looks through one in one step. The panel opens a reference's target in place unless it is
  already open above it. Required properties count the properties of every entity sharing the
  node's `@id` (a `@graph` often splits one node).
- **Issues belong to nodes.** Each check produces issues tied to an entity (or a block); a rule fails
  when it has any, its finding counting them with their messages as samples. The Schema panel shows
  each issue on its node.
- **Copy JSON goes through main.** `seo.copySchemaJson({ tabId, audit, block })` (`enforceSender`
  first, Zod input) writes block `block` of the tab's ready audit, if that is the audit the panel
  shows: pretty-printed by `formatJson` when it parsed, its text as kept otherwise. The chrome never
  hands main any text to copy.
- **Page text stays inert.** Values, types, names and raw JSON are React text in `<bdi>` / `<pre>`,
  never markup; URL values are text with an "Open in new tab" button (`browser.openBackgroundTab`,
  `http(s)` only, disabled otherwise). The panel draws its own icons (inline SVG), adds no `style=`
  props and loads nothing.

- **No page-derived analysis on the main thread.** Main hands the extractor's raw answer to one
  long-lived `worker_threads` Worker (`seo/analysis.ts`, entry `seo/analysis-worker.ts`, bundled by
  the Forge Vite main build as `.vite/build/seo-analysis.cjs`, loaded from the ASAR in a packaged
  app). The worker parses it with `PageSnapshotSchema` and runs `runAudit`; it has no Electron APIs
  and receives nothing but that data. Analyses run one at a time, each with a hard
  `ANALYSIS_TIMEOUT_MS`: on timeout the worker is terminated, that audit is `unavailable`
  (`analysis-timeout`), and the next analysis spawns a fresh worker. A worker that crashes or fails
  to start makes its audit `analysis-failed`.
- **Checks are linear, then budgeted.** Nodes sharing an `@id` are checked once as a group, from a
  `name → values` index built once; references are deduplicated by target and lookups cached per
  group, so every check is linear in nodes plus values. A step budget (`maxWork`) backs that up: past
  it the checks stop, the report is `partial` and `schema-over-limit` names the node it stopped at.
- **Markup text is bounded overall.** Microdata and RDFa values share `maxMarkupTotalChars` (in the
  extractor and the snapshot schema) and count against `maxNodes` when read.

## Analysis off the main thread (`analysis.test.ts`, `auditor.test.ts`)
- **Scenario: analysis-worker-validates-and-audits** — the worker's handler answers `invalid-snapshot`
  for garbage and a snapshot over a cap, and the audit of a valid snapshot; it imports no Electron.
- **Scenario: analysis-runs-in-one-worker** — analyses are posted to one worker, one at a time, in
  order; each answer settles its own request.
- **Scenario: analysis-timeout-terminates-and-respawns** — an analysis not answered within its
  timeout settles `analysis-timeout`, the worker is terminated, and the next analysis runs in a new
  worker and succeeds.
- **Scenario: analysis-worker-failure** — a worker that errors or exits mid-analysis settles it
  `analysis-failed`; the next one respawns.
- **Scenario: audit-analysis-timeout-is-unavailable** (auditor) — an analysis timeout makes the audit
  `unavailable` (`analysis-timeout`); `rerun` then gives a ready audit.

## Extraction (`extract-dom.test.ts`, jsdom)
- **Scenario: extractor-reads-json-ld-text** — each `script[type="application/ld+json" i]` block's
  text as written (whitespace kept), in order; other script types are skipped.
- **Scenario: extractor-caps-json-ld** — a block over `maxJsonLdChars` is cut with its full length;
  once `maxJsonLdTotalChars` are used, later blocks are empty with their length; past
  `maxJsonLdBlocks` blocks are counted only; the snapshot still parses.
- **Scenario: extractor-reads-microdata** — an item's types, `itemid` and properties; values from
  `content`, `href` / `src` (resolved), `datetime`, `value` and the text; a nested `itemscope` with
  `itemprop` is a property holding the nested item's index; an `itemprop` outside any item is
  dropped.
- **Scenario: extractor-reads-rdfa** — `typeof`, `vocab` (inherited), `resource` / `about`,
  `property` values from `content`, `href` and the text; a nested `typeof` with `property` is held
  by its parent.
- **Scenario: extractor-bounds-markup** — items past `maxMarkupItems`, properties past
  `maxItemProperties` and items deeper than `maxMarkupDepth` are dropped (totals still count them),
  and so is a nested item whose holder has no room left (never turned into a top-level item); long
  values are cut; past `maxMarkupElements` nothing more is looked at; the snapshot parses.
- **Scenario: extractor-caps-markup-text** — values of microdata and RDFa items together stop at
  `maxMarkupTotalChars`: later values are kept empty; the snapshot parses.

## Snapshot schema (`snapshot.test.ts`)
- **Scenario: snapshot-validates-structured-data** — blocks, items and properties at their caps
  parse, one over is rejected; a block whose length is below its text, JSON-LD over the total cap,
  a property with both or neither of `value` / `item`, an `item` pointing back, past the list or
  held twice, markup values over `maxMarkupTotalChars` together, and a total below its list are
  rejected.

## Parsing (`packages/seo-core/src/__tests__/schema-parse.test.ts`)
- **Scenario: json-error-location** — a trailing comma, a missing comma, an unterminated string, a
  bad token, an empty block and a truncated document each report the offset, line and column of the
  first error; valid JSON reports none.
- **Scenario: json-ld-malformed-is-reported** — a malformed block is `invalid` with its error, the
  page's other blocks still read.
- **Scenario: json-ld-huge-nesting-is-bounded** — 10 000 nested arrays and objects parse and read
  only `maxDepth` levels (`over-limit`), with no stack overflow.
- **Scenario: json-ld-proto-keys-are-dropped** — `__proto__`, `constructor` and `prototype` keys
  (top level and nested) are dropped and counted; `Object.prototype` is untouched and no entity has
  those properties.
- **Scenario: json-ld-graph-and-arrays** — `@graph` members and top-level array entries are
  top-level entities, and so are the members of a `@graph` inside a top-level array entry (with that
  entry's `@context`); `@type` arrays, nested objects, `@list` / `@value` objects and compact or full
  schema.org IRIs are read.
- **Scenario: json-ld-cyclic-ids-terminate** — `a → b → a` and a self-reference resolve as
  references (each to its target's key) without looping; a reference to an unknown `@id` has no
  target.
- **Scenario: json-ld-node-limit** — more than `maxNodes` values stop being read (`over-limit`).
- **Scenario: shared-id-graph-is-linear** — a `@graph` of 1 000 copies of one `@id`ed ListItem
  whose `item` references that `@id` (63 KB, inside every cap) is analysed in well under 100 ms,
  and its issues are reported once, on the group's first node.
- **Scenario: schema-work-budget** — with a small `maxWork` the checks stop: the report is `partial`
  and a `schema-over-limit` issue names the node they stopped at.
- **Scenario: markup-values-count-against-nodes** — markup values past `maxNodes` (together with
  JSON-LD's) are not read, and markup items past `maxEntities` (likewise shared) are not read either;
  `schema-over-limit` says which, on the last node read.
- **Scenario: markup-normalises-to-entities** — microdata and RDFa items become entities of their
  syntax, nested items as nested entities, types and names shortened.
- **Scenario: format-json-is-bounded** — `formatJson` indents two spaces per level up to
  `maxPrettyIndent`, keeps strings (escapes, braces inside) as written, and stops at
  `maxPrettyChars`.

## Rules (`packages/seo-core/src/__tests__/schema-rules.test.ts`, a passing and a failing fixture each)
- **Scenario: schema-none** — fails with no block and no item; passes with any one.
- **Scenario: schema-json-invalid** — fails for a malformed or empty block (facts: block, line and
  column); passes for valid JSON; not reported for a cut block.
- **Scenario: schema-over-limit** — fails for a cut block, nesting past `maxDepth` and too many
  values; passes for an ordinary page.
- **Scenario: schema-context-missing** — fails for a JSON-LD node without `@context` (its own or
  its block's) and an RDFa bare type without `vocab`; passes for `@graph` members under the block's
  context and microdata.
- **Scenario: schema-context-not-schema-org** — fails for another vocabulary in `@context`, a
  microdata `itemtype` or an RDFa `vocab`; passes for http / https / www. / trailing-slash /
  `/docs/jsonldcontext.json` / array / `@vocab` forms.
- **Scenario: schema-type-missing** — fails for an untyped top-level node; passes for typed nodes,
  untyped nested objects, `@id`-only references, and an untyped node adding properties to a typed
  node with the same `@id` (it `extends` it; the panel shows it as such and counts it once).
- **Scenario: schema-type-unknown** — fails for `product` and `Organisation`; passes for common
  types, known subtypes and non-schema.org IRIs.
- **Scenario: schema-required-missing** — fails for each checked type missing a required property
  at the top level (Product without offers, review or aggregateRating; a subtype like
  `Restaurant`); passes when an alternative is present, through `item.name`, and through another
  node with the same `@id`. What a node lacks is known per node and property: a node
  of markup or of a block read in part (the property's own value left out, or more properties than are kept), or
  with an `@id` while a block was not read, may have the rest there.
- **Scenario: schema-lacks-only-what-was-looked-for** — a Product whose `Offer #sale` stands in the block after the
  last one read has no "no price"; an item with every property slot used and more dropped lacks nothing; a
  breadcrumb position that is not a number is reported however many blocks were not read, a missing one only where
  the trail was read whole.
- **Scenario: schema-required-scope** — a ListItem in an ItemList (a carousel) with a position and a
  URL passes, without one of url / item / name fails; a breadcrumb trail's ListItem without a name
  (its own or its item's) fails; a Product a Review is about (`itemReviewed`) passes without offers
  but fails without a name; an FAQ's nested Question and Answer keep their full sets.
- **Scenario: schema-recommended-missing** — fails for a top-level node missing a recommended
  property; passes for a nested node.
- **Scenario: schema-url-not-absolute** — fails for relative, protocol-relative, `javascript:` and
  `data:` values; passes for absolute `http(s)` and for node values.
- **Scenario: schema-date-invalid** — fails for "May 1, 2024", `2024-13-01`, `2024-02-30`, a space
  before the time and `90 minutes`; passes for dates, date-times with zones (a lowercase `t` / `z`
  too) and durations.
- **Scenario: schema-breadcrumb-positions** — fails for a gap, a repeat, a missing or non-integer
  position; passes for 1…n in any listed order, numeric strings and items given by reference.
- **Scenario: schema-price-invalid** — fails for "$19.99", "1,299", a missing price or currency;
  passes for numbers, numeric strings, a priceSpecification and an AggregateOffer's lowPrice.
- **Scenario: schema-entity-conflict** — fails for two Organizations with different names on the
  same host (`www.` aside), or with one of them without a URL; passes for one, for two sharing an
  `@id`, for different names on different hosts (a partner), for the same name, and when a name is
  missing.
- **Scenario: schema-issues-belong-to-nodes** — every issue names its entity or block, and a
  finding's count is its issues'.

## Controller and router
- **Scenario: copy-schema-json** (`panels.test.ts`) — with the shown audit, a valid block is written
  pretty-printed, an invalid one as kept; another audit, a missing block, no ready audit or another
  tab writes nothing (`false`).
- `seo-router.test.ts` covers `seo.copySchemaJson` in `seo-procedures-reject-foreign-sender-first`,
  `seo-procedures-validate-input` (a negative, fractional or too-large block, a missing audit, extra
  keys are `BAD_REQUEST`), `seo-procedures-call-service` and `missing-seo-service-is-internal-error`.

## Renderer helpers (`seo-view.test.ts`)
- **Scenario: rail-statuses** — the Schema dot comes from the `schema` category; schema findings
  colour Overview and Schema, not On-Page.
- **Scenario: schema-type-summary** — top-level entities counted by type, most first, untyped ones
  as "Untyped".
- **Scenario: schema-error-excerpt** — the raw text split around the error offset (before, the
  character at it, after), clamped to the text, never half a surrogate pair.
- **Scenario: schema-entity-index** — every entity of the tree by key, nested ones too (a reference
  is not followed).
- **Scenario: schema-panel-bounds** — a list shows its first step and grows by it up to the total
  (`outlineShown`, `rowsShown`, `valuesShown`).
- **Scenario: schema-outline-nests-every-node** (`schema-view.test.ts`) — one group per JSON-LD block, then
  microdata, then RDFa, each node under the one that holds it, in the page's order; a block that did not
  parse, or holds no node, is a line of its own; a reference is not a child.
- **Scenario: schema-outline-is-bounded** — at most `limit` lines, parents before their children, and how many there are in all.
- **Scenario: schema-outline-starts-at-the-worst** — the line chosen at first is the first of the whole
  page with the worst issue, else the first, however far down it is (`schema-starts-at-the-worst-of-the-page`, `seo-page-panels.test.ts`).
  An issue of a whole block is its first node's, there and in the outline's tag (`schema-block-issue-on-its-first-node`).
- **Scenario: schema-outline-reaches-the-chosen-line** — a chosen node, or a block with none, past the lines
  shown extends the outline to it.
- **Scenario: schema-choice-is-known-by-what-it-says** — a chosen node is known by its format, types and `@id`, else by
  what it says with the nodes in it (`schema-choice-is-known-by-what-is-in-it`: nodes that share an `@id` by what
  they say too, nodes alike by the ones they are in, then by the text of their JSON-LD block), and by which of the equal ones it is: a later audit that numbers its nodes afresh finds the
  same one, and none when the page has it no longer. What a node says includes the JSON type of each value and whether it
  was cut. A block with no node is known by its text (`schema-choice-is-known-by-its-block`).
- **Scenario: schema-optional-properties** — the names a `schema-recommended-missing` issue from the real
  analysis lists, each once.
- **Scenario: schema-verdict-says-what-was-checked** — blocks, nodes and optional properties in this page's
  numbers; a check that stopped early never says the data looks valid, and calls its nodes those read.
- **Scenario: raw-view-marks-controls** — `rawSegments` turns each `RAW_VIEW_MARKED` character into a
  marker segment (`U+202E`, `U+0000` …) and leaves the rest, tab and line feed included, as text,
  in order; text without one is a single segment.

## Panel (renderer)
- The rail's Schema item is a panel like the others, with its status dot.
- First card: the verdict with its mark, one line of counts (blocks, nodes, optional properties to
  consider), then the outline (surface polish 7): every node of the page as a button, its type and name
  ("No name" for a top-level one that has none),
  under the node that holds it with the nesting drawn as lines; one group per JSON-LD block, then
  microdata and RDFa. A node with issues is marked there in words ("1 error", "1 optional"); a block
  that did not parse, or has no node, is a line too. The outline scrolls in its own box, so the chosen
  node's card stays in view. The chosen line has a bar at its start as well as its colour, and following a
  field to a node brings its line into the box (`schema-outline-shows-the-followed-node`, `seo-page-panels.test.ts`).
- **Scenario: schema-outline-reuses-unchanged-nodes** — clicking through an expanded outline
  updates the current line and its fields without rereading unrelated node values to name
  or label them. A fresh audit supplies fresh values and node numbers. Even if lines move,
  keep the choice that describes the same node, with its new label and properties.
- **Scenario: schema-outline-keyboard-after-expanding** — every button in the outline has
  its name in Chromium's accessibility tree, including the ones above and below the
  visible part of the list. When the last Show more nodes button disappears,
  focus and the scroll position move to the first new line. Tab reaches the next line
  without a jump in outline height. Enter selects it and the chosen card matches.
- Second card: the chosen line (at first the worst one, `schema-outline-starts-at-the-worst`): its types,
  its format and block, its issues (severity, title, detail), then its fields: names, text values
  (clamped, full value in the tooltip), URLs on one line with "Open in new tab", nested nodes and
  references as buttons that choose that node (the focus goes to the card's heading), "Not on this page"
  for a reference with no target, and each optional property that could be added as "Not set". A URL cut at
  a limit does not open.
- A page with no structured data says so, over the finding with why it matters and what to add
  (`every-finding-in-every-state`, `seo-panels.feature.md`), and Google's view.
- When the structured data was not read whole, nothing is said to be missing from the page
  unless it is known to be (an optional property the node was read to its end without): a reference's target, a
  block's nodes are "not read" or "not in the part that was read" (`schema-words-for-a-part`, `seo-page-panels.test.ts`), a
  value that was cut ends in "…" and does not open, one of which nothing was kept is "Not read"
  (`schema-value-not-read-to-its-end`), the counts are of what was read ("999 items read", `schema-items-read`), a node
  without one has "No name read", and no format is "only". (The page's blocks
  and items are counted to the end whatever was read of them, so "No structured data" is always true.)
- Over the chosen node's fields its block is named: its number, validity and length, and its own top-level nodes by type
  ("Product ×2 · Offer"), "Read in part" when reading it stopped at a limit (`schema-block-says-its-types`).
- Fields / Raw and "Copy JSON" act on the block that holds the chosen node (for a cut block it says the
  copied text is partial). Raw shows the pretty-printed JSON as text; for an invalid block, the text
  as written with the error's line and column and the character at the error marked. Bidi and
  control characters (`RAW_VIEW_MARKED`) show as visible markers. Microdata and RDFa have no raw text.
- Then the ranked `schema` issues, when there are any besides the optional properties, and "Types and
  formats": entities by type, the counts by syntax and the error, warning and notice counts.
- Rendering is bounded (`SCHEMA_PANEL_LIMITS`): long lists of nodes, properties and values end in "Show more".
- **Detected by Google** (Phase 9 Task 4; `gsc-inspection.feature.md`, Card): a card with the rich
  results Google's URL Inspection detected, read only when the user clicks "Inspect in Search Console"
  (never on load), hidden when Search Console is unconfigured. It changes no rule, score or status here.

## End to end (`apps/desktop/e2e/seo-schema.e2e.ts`, loopback pages)
- **Scenario: schema-valid-page-shows-clean-tree** — Organization, BreadcrumbList and Product
  JSON-LD give no schema issue, a passing dot, the three types, every node in the outline under
  the one that holds it, and the chosen node's values (the breadcrumb's three items, the product's offer); Raw shows the
  pretty-printed JSON, and Copy JSON puts exactly that on the system clipboard (read in main).
- **Scenario: schema-optional-property-is-a-field** — an Organization without `sameAs` is tagged
  "1 optional" in the outline and shows it once, as a field that is not set, never as an issue; Raw
  hides it and Fields brings it back, the focus staying on the view chosen.
- **Scenario: schema-show-more-keeps-the-focus** — "Show more" on a list of `valuesShown` + 2 values shows
  them all; with nothing left to show the button is gone and the focus is on the first value it added. Of properties it is the
  first property added, not the optional ones listed after them (`schema-show-more-lands-on-the-property`, `seo-page-panels.test.ts`).
- **Scenario: schema-syntax-error-shows-location** — a block with a missing comma shows
  `schema-json-invalid` with its line and column, the rail's Schema dot `error`, and its raw view
  marks the character at the error; Copy JSON copies the text as written.
- **Scenario: schema-microdata-product-tree** — a microdata Product with a nested Offer, Brand and
  AggregateRating shows as a microdata outline with those values (the price from `content`, the URL
  resolved).
- **Scenario: schema-hostile-page-is-bounded** — a 5 MB JSON-LD block, 10 000 nested levels, a
  `__proto__` / `constructor` payload, a `@graph` of 600 nodes sharing one `@id`, 400 microdata items
  of long values and 10 000 nested microdata items give a ready audit within
  `EXTRACT_TIMEOUT_MS`: the cut block and the deep one are `schema-over-limit`, the payload block's
  entity has no `__proto__` property, `Object.prototype` is clean in main, in the chrome and in the
  page; main answers `app.evaluate` round trips quickly throughout the audit (it never runs the
  analysis); the outline lists `outlineShown` nodes, then as many more; Copy JSON on the cut block says
  the text is partial; and the chrome stays responsive (a new tab opens and closes).
- **Scenario: schema-values-are-inert** — `<script>`, `<img onerror>`, a bidi override and
  `javascript:` in JSON-LD values, types and names render as literal text, with every node chosen
  and the raw view shown (where the bidi override shows as a `U+202E` marker, never as itself); the
  sidebar gains no `img`, `script`, `a`, `iframe` or `[style]`; the `javascript:` URL cannot be
  opened; nothing ran in the chrome.
