# Feature: SERP and Visibility panels

Spec: `specs/seo-sidebar.spec.ts` (`SEO_PANELS`: `serp`, `visibility`), `specs/command-palette.spec.ts`
(`FEATURE_PANEL_JUMPS`), `specs/serp-service.spec.ts` (`SERP_OUTLINE_STYLES`, `SERP_NOT_SERP_MESSAGE`),
`specs/serp-service.schema.ts` (`SerpTabState`, `PackStatus`; types only in the chrome), `specs/serp.spec.ts`
(`SERP_UNREADABLE_MESSAGES`, `SERP_TRUNCATED_NOTE`, `SERP_DEVICE_LABELS`),
`specs/serp-selector-pack.spec.ts` (`SERP_RESULT_TYPE_LABELS`, `PACK_UPDATE_MESSAGES`, the e2e seams),
`specs/intent-classifier.spec.ts` (`INTENT_LABEL_NAMES`, `INTENT_DEFINITIONS`, `INTENT_STATE_MESSAGES`,
`INTENT_ENABLE_PROMPT`, `INTENT_ENABLE_MESSAGES`, `INTENT_E2E_FAKE_SWITCH`) and
`specs/visibility-probes.spec.ts` (`PROBE_AGENTS`, `PROBE_DISCLOSURE`, `PROBE_STATUS_LABELS`,
`PROBE_OUTCOME_MESSAGES`, `PROBE_ROBOTS_VERDICT_LABELS`, `PROBE_DIFF_FACTS`, `PROBE_TRUNCATED_NOTE`,
`PROBE_MODELLED_DIRECTIVES_NOTE`, `PROBE_ROBOTS_SERVED_NOTE`). Phase 3 Task 6. Each line maps to one
named test.

## Decisions
- **Two panels after JavaScript.** `serp` ("SERP") and `visibility` ("Visibility") are appended to
  `SEO_PANELS` with no audit categories. Neither waits for the audit: the sidebar renders them before
  its audit's pending and unavailable states, from the `serp.*` procedures alone.
- **No rail dot.** A rail dot is an audit verdict over a panel's rule categories (pass / warn / error).
  The SERP reading and the probes are observations, not verdicts, so these two panels have none
  (`railStatuses` leaves out a panel without categories).
- **The chrome only renders.** Every reading, pack, intent answer and probe run lives in main; the
  panels long-poll `serp.watch` and `serp.watchProbes` while mounted (`hooks/useSerp.ts`), as the checks
  do. The view models (`serp-view.ts`, `visibility-view.ts`) are pure and unit tested. No Zod in the
  renderer bundle: values come from `*.spec.ts`, shapes from `*.schema.ts` as types only.
- **Page text stays inert.** Titles, domains, queries, URLs and directives are React text
  (`PageText`, bidi-isolated), never markup and never links.
- **The user acts first.** Nothing in either panel requests anything by being shown: "Check for
  selector updates", "Enable on-device intent" and "Run visibility probes" are buttons (or palette
  actions), and the panels state what each will fetch before the click: the model's size, host and
  licence (`INTENT_ENABLE_PROMPT`), and the probes' disclosure (`PROBE_DISCLOSURE`). The palette asks
  the same questions as an inline confirmation.
- **Outlines follow the panel.** "Outline features on the page" is a toggle; leaving the SERP panel
  (another panel, a collapsed sidebar) turns the tab's outlines off, as the Phase 2 highlight does.
- **Accessible.** Every control has an accessible name; the probes' comparison is real `<table>`
  markup with header cells; the results are one ordered list whose colours only repeat each row's type
  in words, and the counts per type are listed as text above it.
- **The result page is one map** (surface polish, SERP C). Composition, Who owns page N and Results were
  three cards; now one card reads top to bottom: the query with the engine, device and page under it,
  the country and language ("Country and language not set" when the URL sets neither), and where and when
  the page was read ("From your own connection", or the location the tab asks from; `readAt`); the
  domains; the counts per type (the colours' key); every result in page order, a bar in its type's
  outline colour (`SERP_OUTLINE_STYLES`), its list position, title, domain and type, an organic result
  and an ad with their own position. Everything in it is the captured page's.
  - **The domain switch** (a group, "Who owns page N, organic results only") says first how many domains own its
    organic results ("2 organic domains"), then is a toggle button per
    organic domain with its share and organic positions. Picking one lights every place the domain holds
    on the page, features included; the others keep one line each: title and type, their domain in
    the title's tooltip and for a screen reader. Nothing is picked at first, so every row shows its
    domain. Pressing it again clears the pick. More than four domains fold behind "N more domains";
    the picked one always shows. "Share excludes ads" stays in the card's foot.
  - **A pick holds for its search.** It stays while the tab shows the same query (another page or
    country of it); a picked domain without an organic result there keeps its button, which says
    "No organic result", or "Not found in the N results read" when no row is its (what frost read, never
    a claim that it does not rank); pressing it clears it and moves focus to the next control. Another
    query or tab starts without a pick.
  - "Edit" sits in the card's head and opens the editor under it; "Outline features on the page" is in
    its foot. Tools stay in their own row under the card.
- **The probes compare one agent with the browser at a time** (UI polish round 2; it closes the
  Visibility table's Left-for-later item in `design-tokens.feature.md`). The run's table was eight
  columns (Fact, the browser, seven crawlers) in a panel whose card is about 286px wide (226px at the
  300px minimum): it scrolled about 1,000px sideways at every width and cut each URL by an ellipsis.
  Now a row of chips names the seven crawlers ("Compare with the browser", a group of toggle buttons,
  `.seo-chip-button` as the snippet editor's sources), and under it one real table compares the chosen
  crawler with the browser: Fact, Browser (frost), the crawler; a row per fact, as before. A crawler
  that differs from the browser carries a warning glyph and the number of facts that differ on its chip
  (and "differs from the browser in n facts" for a screen reader), so who differs reads before any
  choice; the table opens on the first crawler that differs (the first crawler when none does), and
  a differing cell stays marked as before (`--warn-ink` on `--warn-soft`, its `--warn` edge, "(differs
  from the browser)" for a screen reader). Every fact for every agent is a chip away; the summary
  line still counts the agents that differ. (Since Visibility B this comparison is behind "All facts,
  one agent at a time": below.) The table is three fixed columns (the fact 30%, each value
  35%): a value wraps inside its column (a URL anywhere, other text between words, a word wider than
  the column inside itself), so nothing scrolls sideways and nothing is cut, at 300px, 360px and wider.
  Its header cells keep their scopes, its caption names the crawler ("Googlebot smartphone compared
  with the browser"), the chips point at it (`aria-controls`), and the chosen chip is `aria-pressed`
  with an `--accent` edge (`PRESSED_EDGES`). The AI crawlers' footnote (`*` on a modelled crawler's
  header) and robots.txt as read stay under the table. Rejected: **a list per agent** (an accordion
  leading with what differs): seven disclosures, each a table of its own, many open at once as long as
  the old table, and the browser's values repeated in each; **the grid transposed** (agents as rows):
  nine facts become the columns, as wide as before; **a summary of differences with the full grid on
  demand**: the grid on demand still scrolls 1,000px, so every fact of every agent would stay out of
  reach at the panel's width; **a select** for the agent: one control, but which crawlers differ hides
  inside its closed list. The view model is unchanged (`probeTable`); the comparison is a view of it
  (`probeComparison`).

- **The differences spelled out** (surface polish, Visibility B). A finished run opens on its answer:
  the summary ("Done: 3 of 7 agents differ from the browser"), then every crawler that differs with only
  the facts that differ, each as the browser's value, an arrow and the crawler's, so nothing has to be
  picked; the crawlers without a difference share one line
  ("No difference in the facts compared": the comparison has a tolerance and does not look at everything). A crawler not compared yet, or
  stopped before its answer, is on its own line, never counted as the same. When the browser's own
  request got no page, that is said first. The comparison above (chips and table: every fact of every
  crawler) and the notes under it stay whole in "All facts, one agent at a time", closed.
  - **The disclosure keeps every word, in the open, and never sits below the button that starts a run.**
    Before a run it is the probes' card with Run under it. After one it follows the differences, and "Run
    again" is under it; the result's own head holds no button that starts anything, only Stop while a
    run goes on.
  - **Focus follows the button.** Pressing Run brings the result into view and moves focus to Stop;
    when the run ends and Stop goes, a focus that was on it moves to the summary. When the page goes with a
    run's result, it moves to the words above Run.
  - **"The same" is only for pages that were compared.** Main compares two pages only when both answers were
    read. A crawler whose answer was not an HTML page or could not be read has no fact that differs, and is
    still not the same: it is under "Page could not be compared", with why. One compared on part of the page is
    under "No difference in the part read". The summary counts both ("Done: no difference found; 2 could not be
    compared, 1 compared in part"), and a crawler that differs says beside its facts what was not compared.
  - **A fact says how much was read.** A page cut at a cap says "Not in the part read" for a directive or a
    canonical it was not seen to have, and its words are "1,234 in the part read"; an error page's body is not
    read, so its facts are "in the headers"; an answer that could not be read has a dash, never "None". A
    robots.txt says how its request ended: only a file that came was "read".
  - **A run is of one page.** Its result goes the moment the tab shows another address or document.
- **The reading shown is the tab's.** The SERP panel draws a reading only while its document and address are the
  tab's (`serpIsCurrent`), and "Open in" stands beside such a reading only: until the next one is there the
  panel says it is reading, and an answer to the last page's "Open in" says nothing beside the new search.

## SERP panel view model (`apps/desktop/src/renderer/__tests__/serp-view.test.ts`)
- **Scenario: serp-params-labels** — the search parameters bar from `SearchParams`: engine label,
  query, country (`gl`), language (`hl`), device (`SERP_DEVICE_LABELS`) and page, a missing `gl` / `hl`
  "Not set"; the parameters of a `pending`, `ready` or `unreadable` state, none for `not-serp` or
  `disabled`.
- **Scenario: serp-search-context** — the head's lines: engine, device and page; the country and the
  language, each "not set" in words when the URL has none, and one phrase when neither is set; the
  location's label, or the user's own connection; the time of the reading, with its date on another day.
- **Scenario: serp-reading-of-the-shown-page** — a state is current only for the tab's document and address
  (a fragment, or a sign-in in the address, is no other page); the search "Open in" stands for.
- **Scenario: serp-composition-segments** — one entry per type with results, in `SERP_RESULT_TYPES`
  order, each with its count and its `SERP_OUTLINE_STYLES` colour; a summary sentence names the list. Of a cut
  page the sentence, the sheet's footer and the note under the results say "N results read · partial": never "the first N", as a cap in one
  block leaves out results above others that were read (50 of 120 products, then all 10 organic results).
- **Scenario: serp-domain-switch** — the first four domains and how many more; all of them once
  expanded; a picked domain past the fourth stays in the short list; a pick is only for its tab and
  query, and one without an organic result in the reading keeps a button that says so ("among those read"
  when organic results were cut).
- **Scenario: domain-labels** — a domain as its labels, each but the last with its dot, joined the domain:
  the domain switch puts a `<wbr>` between them, so it wraps at dots and hyphens, never inside a label
  (`design-tokens.feature.md`, The panels at 300px).
- **Scenario: serp-ownership-rows** — one row per domain in main's order, with its count in words ("2 results"),
  its share as a whole percent and its positions; the title names the page. When `ownership.complete` is false
  the share, the count, the list's name and "no organic results" are all of what was read, beside
  `SERP_TRUNCATED_NOTE`.
- **Scenario: serp-owner-count** — over the domains, how many different ones own an organic result
  (`ownership.domains`): "2 organic domains", "1 known organic domain" where a result's owner is not known, and
  "among the results read" where organic results were cut. A picked domain kept as a button though the page has
  none of its results is not counted; without one owner the line says so, as an empty list does.
- **Scenario: serp-owners-not-known** — an organic result whose redirect could not be read keeps its link and has
  no known owner ("Owner not known", never "No link"); the shares, the list's name and a picked domain's absence
  are of the results whose owner is known, and a note counts the others.
- **Scenario: panel-cases** (`serp-panel.test.ts`, `visibility-panel.test.ts`; `surface-parts.feature.md`, An answer
  is of one page) — also `serp-busy-button-keeps-the-focus` and `serp-tools-stay-open-across-a-page`.
- **Scenario: serp-result-rows** — every result with its rank, its type's name and colour, its own
  position (organic results and ads; `null` for a feature), its title ("No title" when empty) and its
  domain (`null` without a link, or when the link does not say whose it is: which of the two is said).
- **Scenario: serp-intent-chip** — a `ready` answer is its label (`INTENT_LABEL_NAMES`), its definition
  and its confidence as a whole percent; `model-missing`, `downloading` and `unavailable` are their
  `INTENT_STATE_MESSAGES` (the first offers "Enable on-device intent"); `no-query` and `null` show no
  chip.
- **Scenario: serp-state-messages** — `not-serp` says `SERP_NOT_SERP_MESSAGE`; `unreadable` says
  "Couldn't read this layout" with `SERP_UNREADABLE_MESSAGES[reason]` and offers the update check;
  `disabled` says SERP reading is off (`pack-invalid`); `pending` says the page is being read.
- **Scenario: serp-known-state** — the palette reads the last state a panel saw for the tab; it is
  forgotten when the SERP panel unmounts (no panel watches it any more), so a stale state never
  decides what the palette offers.
- **Scenario: serp-pack-status-text** — the pack's version, source and publication date; a disabled
  pack says so; the last update check's outcome is `PACK_UPDATE_MESSAGES`, and a check under way says
  it is checking.

## Visibility panel view model (`apps/desktop/src/renderer/__tests__/visibility-view.test.ts`)
- **Scenario: probe-table-shape** — one column per agent in `PROBE_AGENTS` order (the browser first,
  the AI crawlers marked as frost's model) and one row per fact (status, redirects, robots.txt,
  noindex, nofollow, canonical, words, size, visible text); an `idle` run has no table.
- **Scenario: eight-columns-fit** — a full run of the eight agents (`PROBE_AGENT_IDS`, the two OpenAI
  agents last, marked as frost's model like the other AI crawlers) gives eight columns and eight cells
  in every row, each column headed by the agent's short label (at most 20 characters, so a chip and a
  column header stay short).
- **Scenario: probe-comparison** — `probeComparison(table, agent)` is the browser's column and the
  chosen crawler's, a row per fact with the browser's cell and the crawler's (marked where the table
  marks it), and per crawler the number of rows marked (`differences`, 0 for one that matches); with no
  agent chosen, or one the run doesn't hold (or the browser), it is the first crawler that differs, else
  the first crawler; a run without crawler rows has none.
- **Scenario: probe-differences** — a finished run's crawlers in table order: those that differ with
  their marked facts only, each the browser's text and the crawler's (the text fact is "4% alike", with
  no browser value; redirects that read alike name the final addresses, else say they went through other
  addresses); those that match; those still waited for; those stopped before their answer. A browser
  request without a page says so; a run without crawlers has none.
- **Scenario: probe-pages-not-compared** — `not-html`, `parse-failed` and cut answers with no fact that differs:
  not the same, each with its reason; the summary counts them; a browser request without a page leaves nothing
  compared.
- **Scenario: probe-facts-of-what-was-read** — a cut page, an error page and an answer that could not be read:
  what each cell says of a directive, a canonical and a word count, and of the text's likeness. A fact a row
  names as `unread` is "not in the part read", and its crawler was compared in part: never "the same".
- **Scenario: probe-table-cells** — a row's status, redirect hops, robots.txt verdict, noindex /
  nofollow, canonical, word count, size (with "cut") and text similarity as short text, the longer
  wording (`PROBE_OUTCOME_MESSAGES`, `PROBE_ROBOTS_VERDICT_LABELS`) as the cell's title; a row still
  waiting or with no answer shows a dash.
- **Scenario: probe-diff-marks** — a cell is marked when main's diff for that agent lists its fact
  (`redirects` for `redirects` or `finalUrl`); the browser's column never is; the count of agents that
  differ is in the summary.
- **Scenario: probe-notes** — `PROBE_TRUNCATED_NOTE` when a diff compared cut content,
  `PROBE_MODELLED_DIRECTIVES_NOTE` whenever there are rows, and each robots.txt with
  how its request ended (`ROBOTS_OUTCOME_LABELS`; "read" only for a file that came) and
  `PROBE_ROBOTS_SERVED_NOTE`.
- **Scenario: probes-known-state** — the palette reads the last probes a panel saw for the tab; they
  are forgotten when the Visibility panel unmounts or moves to another tab, so a run that ended
  unseen never leaves only Stop offered.
- **Scenario: classify-query-input** — a typed query is trimmed and cut to the classify input's cap,
  never splitting a surrogate pair; a blank one is not sent.
- **Scenario: query-intent-answer-belongs-to-its-query** (`query-intent.test.ts`) — submitting
  another query clears the shown answer at once; while it is classified no earlier answer shows
  beside the new query, and an earlier request that answers late is dropped.

## Command palette (`apps/desktop/src/renderer/__tests__/serp-palette.test.ts`)
Registered with one `registerPaletteActions` call from `components/seo/Serp.tsx`; both panels' jumps
are this feature's own (`FEATURE_PANEL_JUMPS`), so the built-ins list no second ones.
- **Scenario: serp-palette-jumps** — "Open SERP panel" and "Open Visibility panel" are always offered
  and open their panel with focus on its rail item; the built-ins offer neither again.
- **Scenario: serp-palette-outlines** — "Outline SERP features" on a web page whose last known reading
  is `ready` without outlines (or not known yet), opening the SERP panel with focus on its rail item
  (the palette restores none); "Hide SERP outlines" while they are drawn; neither on a page known
  not to be a result page.
- **Scenario: serp-palette-pack-update** — "Check for selector updates" unless the pack is disabled or
  a check runs; it reports `PACK_UPDATE_MESSAGES[outcome]`.
- **Scenario: serp-palette-intent** — "Enable on-device intent" only while the model is missing (or the
  state is not known yet), asking first with `INTENT_ENABLE_PROMPT`; it reports
  `INTENT_ENABLE_MESSAGES[outcome]` and refreshes what the palette knows of the intent state.
- **Scenario: serp-palette-probes** — "Run visibility probes" on a web page with no run under way,
  asking first with `PROBE_DISCLOSURE` and opening the Visibility panel with focus on its rail item;
  "Stop visibility probes" while one runs.

## Edit search (Phase 10 Task 9; `specs/serp-param-editor.spec.ts`; plan Decisions 4 and 12)
On a result page the parameters bar offers **Edit search** and **Track this search…**. The editor
reloads the tab's search with other settings; it never changes what is tracked (a capture of the page
it lands on is filed under that page's own search key).
- **Closed values only.** Each field is a menu (`SERP_EDITOR_FIELDS`): Google's domain
  (`GOOGLE_EDITOR_HOSTS`, the bundled pack's Google hosts), country, language, time (`tbs`), results
  per page (`num`, with `SERP_NUM_HINT`: the engine may ignore it), SafeSearch (`safe`) and
  personalised results (`pws`); Bing's country and language (`cc`, `setlang`); DuckDuckGo's region
  (`kl`), time (`df`) and SafeSearch (`kp`); any other engine its country and language, by the
  selector pack's names (`SerpTabState.paramNames`). Country, language and region lists are frost's
  own (`EDITOR_COUNTRIES`, `EDITOR_LANGUAGES`, `EDITOR_DDG_REGIONS`), plus the tab's own value when it
  has a saved search's form. Nothing typed reaches a URL: the only text is the tab's own query.
- **DuckDuckGo's region is a search parameter.** `kl` is the pack's `gl` name, so the region is
  `SearchParams.gl` (`us-en`) and part of the search itself, never a filter
  (`SERP_FILTER_PARAMS.duckduckgo` is `df`, `kp`).
- **Apply** loads the built URL (`editedSearchUrl`) through `browser.navigate`, the address bar's
  path with its browse guards; it is disabled while the URL is `null`. No page script runs.
- **Track this search…** picks a project and calls `projects.addSearch` with `trackableSearch`'s saved
  search (Phase 6's validated path: main builds and reads the URL again). It is disabled with the
  reason (`TRACK_REFUSAL_MESSAGES`) for a search a saved search cannot be: another engine, another
  address (`google.de`), a later page, filters, or a query or locale a saved search does not take;
  such a search is tracked by capturing it into a project.
- **Keyboard.** Every field is a labelled `<select>`; Escape closes the editor and gives focus back
  to Edit search.
- **What ends says so of what it was started on** (`focusFrom`): the projects' list, and Edit search after an
  Apply, take the focus only from where it was at the start; an Apply that ends after its editor closed closes
  nothing, and one that fails after other settings were chosen says nothing; "saved" names the project it was
  saved to once another is chosen; a model that finishes downloading classifies the query asked last.
- Projects that cannot be read are said, with **Retry**: never "Create a project first".

### Tools (`apps/desktop/src/renderer/__tests__/serp-editor.test.ts`, `query-intent.test.ts`)
- **Scenario: track-takes-the-focus-it-was-opened-with**, **track-says-which-project-it-saved-to**,
  **track-says-when-projects-cannot-be-read**, **apply-leaves-what-was-done-since**,
  **query-intent-enabled-asks-the-query-shown**: as above.

### View model (`apps/desktop/src/renderer/__tests__/serp-editor-view.test.ts`)
- **Scenario: editor-fields-per-engine** — Google: domain, country, language, time, results per page
  (with `SERP_NUM_HINT`), SafeSearch, personalised results; Bing: country and language; DuckDuckGo:
  region, time, SafeSearch; another engine: country and language only, and only those the pack names.
  Each list is closed; the tab's own country or language is offered when it has a saved search's form.
- **Scenario: editor-starts-from-the-tabs-filters** — the state starts from the tab's `gl`, `hl`, host
  and the filters on its page URL (`serpFiltersOf`); changing the country of a "past week" page keeps
  "past week"; a value the editor does not offer starts as not set and is named as cleared.
- **Scenario: edited-url-keeps-path-and-allowed-host** — the path is the tab's; Google's host is one of
  `GOOGLE_EDITOR_HOSTS` over `https:` (another host, or none chosen: `null`); other engines keep their
  origin; unknown parameters (`ei`, `udm`, tracking) are dropped.
- **Scenario: edited-url-encodes-values** — the query is re-encoded as `searchEngineUrl` does; a query
  or a state value with `&`, `#`, `=`, `%`, a newline, `//evil.com` or `@` can never add a parameter or
  change the host or path (a value outside a field's list gives `null`).
- **Scenario: edited-url-resets-page** — a page-3 search loads page 1 (no offset parameter).
- **Scenario: editor-keeps-the-pages-port** — Phase 3's canonical `params.url` has no port, so Apply
  builds from the page's own origin when it is the same scheme, host and path: an engine served on a
  port (the e2e's synthetic engine) is edited on that port; Google's chosen domain stays `https:`
  without one; a page URL of another host or path changes nothing.
- **Scenario: trackable-search-rules** — only an engine of `SEARCH_ENGINES`, on its default address,
  page 1, no filters, a query and locale a saved search takes; otherwise `null` with the reason; a
  DuckDuckGo region becomes its country and language.
- **Scenario: editor-requests-reach-the-panel** — a palette request opens the editor or the picker in
  the SERP panel of that tab only, once.

### Main (`apps/desktop/src/main/changes/__tests__/serp-params.test.ts`, `apps/desktop/src/main/serp/__tests__/service.test.ts`)
- **Scenario: edited-url-reads-back** — `GOOGLE_EDITOR_HOSTS` are exactly the bundled pack's Google
  hosts; for every one, Phase 3's `matchSerp` with the bundled pack reads an edited URL as the same
  query, `gl` and `hl`, page 1; its filters (`serpFiltersOf`) are the state's; the same for Bing and
  DuckDuckGo.
- **Scenario: serp-service-param-names** — the tab state names the pack's query, country and language
  parameters of a result page's engine, and none for a page that is not one.

### Command palette (`serp-palette.test.ts`)
- **Scenario: serp-palette-edit-and-track** — "Edit search…" on a known result page opens the SERP
  panel with the editor; "Track this search…" opens it with the project picker when the search is
  trackable, and answers the reason when it is not; neither on a page known not to be a result page.

## Open in an AI engine (Phase 10 Task 10; `specs/ai-destinations.spec.ts`; plan Decision 13)
On a result page (a `pending`, `ready` or `unreadable` reading with search parameters) the SERP panel
shows an **Open in** row under the search tools, and the editor shows the same row: one button per
`AI_SEARCH_DESTINATIONS` entry (Perplexity, ChatGPT, Google AI Mode), with `AI_DESTINATION_NOTE`
stated beside it before any click. The palette offers the same, asking first with the note.
- **Scenario: open-in-keeps-focus** (`renderer/__tests__/open-in-ai.test.ts`) — while main answers, the buttons are
  `aria-disabled` and guarded, never `disabled`, so the one pressed keeps focus and nothing is opened twice.
- **The tab's own search, and the one the user saw.** A button or palette action calls `serp.openDestination`
  with the destination id, the page (`page-ref.feature.md`) and the search the button or the question was
  about, all from the reading on screen: `{ tabId, destination, documentSeq, url, engine, query }`. Main only
  compares them with what the tab shows now, and refuses when any differs. The row, the
  editor and the palette send them all; the last four are optional only for the SERP panel change still being
  merged, and one left out is not compared. Main reads the tab's SERP state, takes its `params.query`, builds the URL
  with `aiDestinationUrl` (the table's fixed `https:` origin and path, the query as one encoded value)
  and opens it with the browser controller's `openBackgroundTab(url, false)` (browse guards, tab cap,
  no render profile inherited). Nothing the renderer typed reaches the URL.
- **Only on the user's action.** Nothing opens a destination by itself: no page load, reading, watch
  or panel mount calls `serp.openDestination`.
- **Refusals** (`OPEN_DESTINATION_REFUSALS`): `no-search` for a tab showing no search (not a result
  page, reading off, an unreadable page without parameters, a URL that does not fit); `no-tab` when no
  tab opened (the tab cap, no window, no opener wired); `search-changed` when the tab shows another page or
  another search than the user was shown. The status line says
  `OPEN_DESTINATION_REFUSAL_MESSAGES[reason]`, or that the destination opened in a background tab.
- **Not a result page of frost's.** The destinations' pages are never read as SERPs: the bundled
  pack's `matchSerp` answers `null` for each URL (Google AI Mode's `udm=50` hits the pack's `reject`
  rule). frost runs nothing specific there (the generic audit runs as on any page).

### Main (`apps/desktop/src/main/serp/__tests__/destinations.test.ts`)
- **Scenario: destination-urls-are-fixed-https** — each URL is the table's `https:` origin and path
  with exactly its parameters; a query with `&`, `#`, `/`, `=`, `@`, `//evil.com`, a newline or a lone
  surrogate stays one value; a blank query or one past `OPEN_IN_URL_MAX_LENGTH` gives `null`.
- **Scenario: destination-uses-the-tabs-own-query** — the URL carries the tab's `params.query` (from a
  `pending`, `ready` or `unreadable` state); a tab that is not a SERP (`not-serp`, `disabled`, an
  unreadable page without parameters) is `no-search`, and the opener is never called.
- **Scenario: destination-refuses-another-search** — with another search in the tab than the one passed in (another
  engine, or a difference in case or spaces too) the answer is `search-changed`, and the opener is never called.
- **Scenario: destination-opener-gets-only-table-urls** — the injected opener receives exactly
  `aiDestinationUrl(destination, query)` and nothing else, once per call.
- **Scenario: ai-destinations-are-not-serps** — the bundled pack's `matchSerp` gives `null` for every
  destination URL, on every device.
- **Scenario: destination-no-tab-at-the-cap** — an opener answering `null` (the tab cap) gives
  `no-tab`; so does a service set up without an opener.

### Router (`packages/ipc-contract/src/__tests__/serp-router.test.ts`)
- **Scenario: open-destination-enforces-sender** — `serp.openDestination` refuses a foreign sender
  before the service is touched, takes `{ tabId, destination, documentSeq?, url?, engine?, query? }` strictly (no
  host or URL to open; an empty query or an unknown destination is refused), answers `search-changed` when the
  document or the address, each on its own, is another one, passes the engine and the query on to be compared, fails
  closed without the service and answers `OpenDestinationAnswerSchema`.

### Command palette (`serp-palette.test.ts`)
- **Scenario: serp-palette-ai-destinations** — one action per destination on a known result page
  (none on a page known not to be one, before the chrome has seen one, or without a tab), asking first
  with `AI_DESTINATION_NOTE`; running it calls `openDestination({ page, engine, query }, id)`, with the search the question was about, and reports the
  answer (`openDestinationMessage`).

### End to end (`apps/desktop/e2e/rankings.e2e.ts`)
- **Scenario: serp-editor-applies-country-and-language** — on page 3 of a synthetic search, Edit search
  sets country and language: the tab's URL is the same origin and path with the query and the pack's
  `gl`/`hl` names only (page reset to 1). (`rankings.feature.md`, End to end.)
- **Scenario: serp-open-in-perplexity** — on the synthetic result page, the panel's
  `serp-open-in-perplexity` button opens a new tab whose address is the built URL; the destination
  host resolves to `~NOTFOUND`, so nothing loads.

## End to end (`apps/desktop/e2e/serp.e2e.ts`, `apps/desktop/e2e/visibility.e2e.ts`)
Synthetic result pages (frost's own minimal markup) served by a loopback server under a public-looking
name (`--host-resolver-rules`, `--frost-e2e-public-hosts`). The test makes an ephemeral Ed25519
keypair, signs a pack for that host (version above the bundled one) and serves it with its `.sig`;
`--frost-e2e-serp-pack-url` and `--frost-e2e-serp-pack-key` point the app at them.
- **Scenario: serp-nothing-before-action** — loading result pages and opening both panels requests
  neither the pack nor any probe; the pack is requested only by "Check for selector updates".
- **Scenario: serp-pack-update-installs** — "Check for selector updates" installs the test pack (its
  version and source shown, the outcome message); a result page on the test host is then read.
- **Scenario: serp-composition-and-ownership** — the counts per type, the domain switch (domains,
  counts, shares, positions) and the results in page order for a synthetic page. No domain is picked at
  first; picking one lights its rows, its featured snippet too, and leaves the others one line each;
  picking again clears it. At the default width, 300px, the window's minimum and a 544px chrome nothing
  scrolls sideways and no domain, type or position is cut; long domains wrap at dots and hyphens.
- **Scenario: serp-pick-not-found** — a domain picked on one page of a search is said to be not found in
  the results read on a later page without it, with no row lit; another query starts without a pick.
- **Scenario: serp-params-per-tab** — two tabs with different `gl` / `hl`; switching tabs updates the
  parameters bar.
- **Scenario: serp-outlines-isolated** — the toggle draws the outlines in the SERP world; the page's
  main world sees no new globals and no shadow content (at most a host element with a closed root);
  a navigation removes them and turns the toggle off.
- **Scenario: serp-unreadable-layout** — a result page without the pack's results area says "Couldn't
  read this layout" with its reason, and offers the update check.
- **Scenario: serp-not-a-result-page** — a page that is no result page says "Not a search result
  page".
- **Scenario: serp-intent-fake** — with `--frost-e2e-intent-fake`, the real utility process answers the
  query's intent: a label and a confidence percent in the chip, and the Visibility panel's query box
  classifies a typed query.
- **Scenario: serp-intent-model-missing** — without the fake, the Visibility panel's query box offers
  "Enable on-device intent" with the download size, host and licence shown before any click.
- **Scenario: serp-panel-intent-model-missing** — without the fake, with the test pack installed, the
  SERP panel's chip on a synthetic result page says intent is off and offers "Enable on-device
  intent" with the size, host and licence shown before any click; the state stays `model-missing`
  and no model file appears in the profile (Enable is never clicked).
- **Scenario: serp-pack-requested-only-on-check** — after every other scenario, the pack was requested
  only by the two checks of `serp-pack-update-installs`.
- **Scenario: visibility-probes-per-agent** — on a loopback site whose robots.txt disallows GPTBot and
  which sends `X-Robots-Tag: googlebot: noindex` and a smaller page to one crawler, the disclosure is
  shown before the run; "Run visibility probes" lists the three that differ, each with its own facts (GPTBot's
  robots.txt, Googlebot's noindex, ClaudeBot's size and words) and the four that match on one line, with the
  whole disclosure above "Run again"; "All facts, one agent at a time" holds a chip per crawler in `PROBE_AGENTS` order, the
  three that differ (Googlebot, GPTBot, ClaudeBot) marked with their counts and the others not, and the
  table opens on Googlebot (the first that differs) beside the browser; choosing each chip shows its
  column, with GPTBot's robots.txt and Googlebot's noindex marked as differences, and the notes shown;
  one request per crawler, and robots.txt asked at most once (main's cache).
- **Scenario: visibility-comparison-fits** — after that run, at the default 360px panel, at the 300px
  minimum and in the window's 664px minimum: the comparison table and the panel's body don't scroll
  sideways (`scrollWidth <= clientWidth`), no text in the chips, the table (every header and cell, the
  canonical URL whole on its lines), the notes or robots.txt as read is cut (`cutText`), and the table's
  three columns share its width (the fact 30%, each value 35%, to a pixel); the keyboard reaches each
  chip, Space chooses it (`aria-pressed`, the caption and the column follow), and Chromium's
  accessibility tree holds a table of 3 column headers, 9 row headers and 18 cells.
- **Scenario: visibility-probes-stop** — a run against slow answers shows Stop; Stop ends it
  (`stopped`), keeping what was found (the chosen crawler's status says "Stopped", and it is listed as
  stopped, not as the same). Focus goes from Run to Stop and from Stop to the summary.
