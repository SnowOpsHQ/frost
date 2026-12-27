# Feature: projects

Spec: `specs/projects.spec.ts` (`PROJECT_RUN_LIMITS`, `RUN_STATES`, `RUN_TARGET_OUTCOMES`, Phase 10's
`RUN_SCOPES`, `normalizeSiteDomain`, `normalizeTag`, `BULK_SEARCH_LIMITS`, `splitBulkSearches`,
`PROJECT_SORTS`, `sortProjects`, Task 8's `RANK_RUN_DISCLOSURE`, `RANK_RUN_DISCLOSURE_SETTING_KEY`,
`RANK_RUN_QUERY_SPACING_MS`, `RUN_BLOCK_REASONS`, `RUN_BLOCK_REASON_LABELS`, `RUN_BLOCKED_NOTE`,
`CHECK_RANKINGS_TEXT`, `DUE_TEXT`),
`specs/capture-schedule.spec.ts` (Task 8: `AUTO_CAPTURE_AVAILABLE`, `RANK_CHECK_AVAILABLE`, `CAPTURE_CADENCE_MS`, `isDue`,
`SCHEDULE_TICK_MS`, `AUTO_CAPTURE_IDLE_S`, `AUTO_CAPTURE_RETRY_MS`, `AUTO_START_SUSPENDED_REASONS`,
`CAPTURE_SCHEDULE_NOTE`, `CADENCE_TEXT`), `specs/projects.spec.ts` (also
`RUN_RETRY_REFUSALS`, `QUERY_DEVICE_PROFILES`, `SavedSearchInput`, `SEARCH_PARAM_URL_RULES`,
`searchLocaleFor`, `searchUrlFor`, `queryLabel`, `PROJECT_REFUSALS`, `RUN_REFUSALS` and their messages,
`CAPTURE_RUN_NOTE`, `SAVED_SEARCH_TEXT`, `QUERY_FIELD_MAX_CHARS`, `DELETE_PROJECT`, the answer types) and
`specs/projects.schema.ts` (the Zod inputs and answers, `SavedSearchInputSchema`). A saved search is
stored as Phase 3's search parameters (`specs/serp-search-params.schema.ts`). Storage: `ci_projects`, `ci_project_pages`, `ci_project_queries` and the purge
path of `specs/capture-db.spec.ts` (caps `MAX_PROJECTS`, `MAX_PROJECT_PAGES`, `MAX_PROJECT_QUERIES`,
`PROJECT_NAME_MAX_CHARS`). Phase 6 Task 6. Implemented by `apps/desktop/src/main/changes/projects.ts`
(the service), `capture-run.ts` (the run), `projects-dialog.ts` and `projects-main.ts` (Electron);
`packages/ipc-contract/src/projects-router.ts` (`projectsRouter`, `ProjectsService`); and the chrome's
`components/changes/Projects.tsx`, `ProjectPicker.tsx`, `projects-sheet.ts`, `projects-view.ts` and
`projects-palette.ts`.

## Projects
- A project is a name, an optional render profile, its pages (`http(s)` URLs, stored without
  userinfo or `#fragment`) and its saved searches (Phase 3's `SearchParams`, with
  `engine`, `engineLabel`, `query`, `gl`, `hl`, `device`, `page`, `offset` and the canonical `url`). **Unfiled** is always there, listed first; it cannot be renamed or deleted.
- Names are trimmed; blank or longer than `PROJECT_NAME_MAX_CHARS` is `invalid-name`. A page that is
  not an `http(s)` URL frost can store is `invalid-url`; past a cap is `limit`. Adding a page or saved search
  the project already holds answers that row.
- "Add the current page" adds the active tab's page; with no web page it is `no-page`.
- A project's render profile is Default (stored as none) or a profile; the sheet offers Default and
  `QUICK_RENDER_PROFILES`.

## Saved searches
- The query form sends a `SavedSearchInput` (engine, query, country, language, device: `desktop`,
  `mobile` or `tablet`), checked by `SavedSearchInputSchema`. There is no location: Phase 3's search
  parameters have none.
- Main builds its URL, `searchUrlFor(search)`: the engine's `SEARCH_ENGINES` URL for the query (lone
  surrogates as U+FFFD, `encodeURIComponent`-encoded, so the query is only ever its parameter's
  value), then the country and language by the bundled selector pack's parameter names
  (`SEARCH_PARAM_URL_RULES`): Google `gl`/`hl`, Bing `cc`/`setlang`, DuckDuckGo `kl` =
  `<country>-<language>` only when both are set; the country first, as in Phase 3's canonical URL.
- Main reads that URL as Phase 3 reads a result page (`apps/desktop/src/main/changes/serp-params.ts`
  `searchParamsForUrl`: Phase 3's `matchSerp` with the bundled selector pack, verified once, and the
  search's device) and stores what it answers, canonical JSON, as the saved search
  (`ci_project_queries.search_params`). A URL it does not read as a result page, or reads with another
  `gl` or `hl` than `searchLocaleFor(search)` (a value Phase 3 does not record), is `invalid-query`;
  so is any search while the bundled pack does not verify.
- A run visits the saved search's canonical `url`, which Phase 3 reads back as the same parameters.
  `device` is not a URL parameter: a `mobile` query is visited with `MOBILE_QUERY_PROFILE` (a phone),
  a `tablet` query with `TABLET_QUERY_PROFILE` (`QUERY_DEVICE_PROFILES`), a `desktop` query with
  frost's default (never the project's profile: its device would file the reading under another
  search key than the saved search's).
- **Reading saved searches:** a row is used only when its JSON parses with Phase 3's
  `SearchParamsSchema` and is what `searchParamsForUrl(params.url, params.device)` answers (so a run
  only ever visits an engine's result page); any other row is skipped, as the repository skips a
  tampered row. Saved searches written in Phase 6's earlier shape (`country`, `language`,
  `location`) exist only in development profiles (nothing was released) and are skipped the same way:
  there is no migration (captured rows are append-only by design).

## Site and competitors (Phase 10 Task 4; plan Decision 7)
- A project has an optional **site domain** and an "include subdomains" switch (on by default), set by
  `projects.setSite` (a domain or URL as typed, or `null` to clear it). Main reads it with
  `normalizeSiteDomain`: a host or an `http(s)` URL becomes its lowercase host (an IDN as punycode, via
  `URL`; port, path and trailing dots dropped); a non-public host (`isPublicHost` of
  `specs/private-address.spec.ts`: `localhost`, a single label, `.local`, `.example`, …), an IP literal,
  a label starting or ending with `-`, another scheme or a host longer than `DOMAIN_MAX_CHARS` is
  `invalid-domain`; so is a bare public suffix with nothing registrable (`co.uk`, `com.au`: main's
  `registrableOwner`, Phase 3's `ownerDomain` over `MULTI_PART_SUFFIXES`; an owner suffix such as
  `medium.com` is its own owner and stays allowed). A leading `www.` is kept (matching drops one `www.`
  when subdomains are off). The answer is the site as stored.
- Up to `MAX_PROJECT_COMPETITORS` **competitors** (`addCompetitor`, read the same way). A competitor is
  stored as its **owner domain** (`ownerDomain`), so `rival.com`, `www.rival.com` and `shop.rival.com`
  are one competitor: adding another host of an owner the project has answers that competitor (also at
  the cap); past the cap is `limit`; `removeCompetitor` tombstones it, `not-found` when it is not a live
  competitor of the project. `get` lists them, oldest first. The rank views match a competitor by its
  owner domain with subdomains on (Task 5).
- Whose positions they are is Phase 3's owner rule: main's `siteMatchOf(domain, subdomains)`
  (`apps/desktop/src/main/changes/workspace.ts`) gives the rank model's `SiteMatch` (`owner` from
  `ownerDomain`, `main/serp/serp-analyse.ts`).
- **Unfiled refuses site and competitors** (`unfiled`): it is where captures land when no project was
  chosen, not a site.
- These are device-local and never change the project's `updated_at` (`workspace-db.feature.md`,
  Sync position).

## Tags (plan Decision 8)
- A page or a saved search carries up to `MAX_TAGS_PER_ENTRY` tags (`projects.setTags`: the entry's
  kind, `page` or `search`, its id, and its tags afterwards); a project holds at most
  `MAX_PROJECT_TAGS` distinct tags (`limit`). Main reads each with `normalizeTag` (NFC, white space runs
  as one space, trimmed, lowercase; 1–`TAG_MAX_CHARS`; no control or bidirectional formatting
  character) and drops repeats (`normalizeTags`); a refused tag, or more than `MAX_TAGS_PER_ENTRY`, is
  `invalid-tag`. An entry that is not a live page or saved search of the live project is `not-found`.
  The answer is the entry's tags, sorted.
- Tags are a filter, not a hierarchy. `get` lists each page's and search's tags.
- Removing a page or a saved search tombstones its tags in the same batch; deleting a project
  tombstones its competitors and tags (`workspace-db.feature.md`, Repository).

## Bulk add (plan Decision 8)
- `projects.addSearches` takes `BulkSearchesInput`: the typed text, one engine, 1–`maxLocales`
  distinct country/language pairs and 1–3 distinct devices (`BULK_SEARCH_LIMITS`), and tags for the
  searches it adds. `splitBulkSearches(text)` makes its lines: one query per line or comma-separated,
  white space runs as one space, trimmed, blanks and repeats dropped; 1–`maxLines`
  (`MAX_PROJECT_QUERIES`) lines, else the input is refused.
- Each line makes one saved search per locale and device (`bulkSearchInputs`), each through **the
  Phase 6 path** of Saved searches: `searchUrlFor` → `searchParamsForUrl` (local: nothing is sent to
  any engine), the same check of the country and language read back, stored as `addSearch` stores it.
- Per-line outcomes (`BULK_LINE_OUTCOMES`): a line any of whose searches is not one frost can make is
  `invalid` and stores none of them; otherwise its searches are stored in order: `exists` when every
  one was already saved, `added` (with how many) when at least one was new; when the project reaches
  `MAX_PROJECT_QUERIES` the line is `limit` (what it added before stays) and **every later line is
  `limit` without being tried**.
- The tags (`normalizeTags`, else `invalid-tag` and nothing stored) go on each search the bulk add
  added; a project that would hold more than `MAX_PROJECT_TAGS` distinct tags is `limit` before
  anything is stored. Searches already saved keep their tags.
- Bulk add stores searches only: nothing is sent until a run visits them.

## Favorites and sort
- `projects.setFavorite` stars a project (Unfiled too); `ProjectSummary.favorite`. The summary also has
  `site`, `createdAt` and `lastCapturedAt` (the newest capture filed in it, of any source: one
  read for the whole list, `projectsLastCapturedAt`), and `pageCount` and `searchCount` (its live pages
  and saved searches: one grouped read, `projectEntryCounts`).
- The list sorts in the chrome (view state, not persisted): `sortProjects(projects, sort)` with
  `PROJECT_SORTS` (`name` A–Z; `last-captured` newest `lastCapturedAt` first, never captured last; `created`
  newest first): Unfiled first, then favorites, then the rest, each part by the sort, ties by name.

## Run scope (plan Decision 11)
- `projects.startRun` takes `scope` (`RUN_SCOPES`: `all`, the default when left out, or `searches`).
  With `searches` the run visits only the saved searches ("Check rankings"); a project with none is
  `no-targets`. The caps are unchanged.

## Searches in a run (Phase 10 Task 8; plan Decision 10)
- **Legal gate (L1, plan Decision 10).** "Check rankings" (the Overview button and the palette's "Check
  rankings now") is offered only when `RANK_CHECK_AVAILABLE` (`capture-schedule.spec.ts`) is `true`,
  and it is `false` until the owner's written L1 note is under `docs/research/` (flipped in the same
  change that adds it). While it is `false` neither is shown, and main refuses `projects.startRun`
  with `scope: 'searches'` (`unavailable`, `RUN_REFUSALS`; nothing asked or started), whatever the
  renderer sends, as it refuses `setCadence`. Everything else in this section holds
  regardless: Capture now on a project with saved searches still asks the disclosure, paces its
  searches and stops at the first challenge (Phase 6's run made safer, not an L1 surface).
- **Disclosure first.** Before the first run with search targets (Capture now on a project whose run
  would visit a saved search, Check rankings) main shows `RANK_RUN_DISCLOSURE` in its own message box,
  parented as `DELETE_PROJECT` is (the focused window, else the app's), Cancel the default: frost loads
  the saved searches in a tab over this computer's connection, one every
  `RANK_RUN_QUERY_SPACING_MS`, so the positions recorded are **as your signed-in browser profile sees
  them**; engines' terms may restrict automated searches and an engine may answer with a consent page
  or a challenge; frost stops at the first one. Cancel answers `declined` (`RUN_REFUSALS`) and starts
  nothing; Continue is remembered once per install (`RANK_RUN_DISCLOSURE_SETTING_KEY` in
  `app_settings`, through main's settings repository) and the run starts. Main asks inside `startRun`
  (and `setCadence`, Cadence): the renderer cannot skip it. One question at a time: a second
  `startRun` while it is open waits for the same answer. A run of pages that are not result pages
  never asks. *Lead rulings of the Task 8 security review (amending plan Decision 10):* a **page
  target whose URL is an engine's result page** (`runSearchOf`: `searchParamsForUrl` reads it) counts
  as a search for the disclosure, the pacing and the stop below (its own parameters are what
  `sameRunSearch` compares); so does a **page target on an engine's result path** (`queriesAnEngine`:
  its host is one of the bundled pack's engine hosts and its path one of that engine's result `paths`
  (Google and Bing `/search`; DuckDuckGo `/`, `/html`, `/html/`), whatever its parameters or the pack's
  `reject` rules, e.g. Google `udm=50` or `tbm=isch`, DuckDuckGo `ia=images`): it is disclosed and
  paced, and the stop below blocks it (`not-a-result-page`: no result page of the search it is not).
  Any other page on an engine's host (Google Maps `/maps/…`, DuckDuckGo `/about`, Bing
  `/images/search`) sends no search: it is a page target as in Phase 6 (not disclosed, paced or
  gated); after a Continue, `startRun` **reads the project and its targets again**
  (a project deleted meanwhile is `not-found`; the run is of what it holds then); an **automatic
  start** (`startAutomaticRun`, the schedule's) never opens the dialog and is `declined` without a
  Continue already given.
- **Pacing.** Search navigations go at least `PROJECT_RUN_LIMITS.querySpacingMs`
  (`RANK_RUN_QUERY_SPACING_MS`, 10 s) apart: the run waits **between** targets, before it navigates the
  next search target. *Ruling (amends "only after a search that landed"):* the wait follows **every
  search navigation that was sent** (`navigate` answered `true`), landed or not, and the run service
  keeps its time **across runs** (Cancel then Check rankings, or a rerun after a blocked run, still
  waits); a navigation the browse guard refused was never sent and adds none. The wait is not part of
  any target's `targetActiveTimeoutMs`; Cancel (or a stop on quit) ends it at once. Page targets that
  are not result pages never wait. A run whose **first** target waits opens its tab only once the wait
  is over (no empty tab in front of the user meanwhile), and only with the tab remembered at Start in
  front, as a later group's tab opens only with the run's last tab in front: a new tab never takes the
  front from the user. A user who moved to another tab meanwhile is waited for (`waiting-for-start-tab`, no
  target's time) until that tab is in front again (the label names both tabs: the run has none yet); if it was closed meanwhile, the run gives way and
  ends `cancelled`, opening no tab; a browser that cannot be asked during that wait ends the run
  `cancelled` too. The first group's tab then opens, in front (a tab limit then is
  `failed`, as for a later group); a run cancelled or stopped during either wait opens no tab. Fixed:
  no jitter, no user-agent change.
- **Stop at the first challenge, checked before capture.** Once a search target has landed:
  1. the landed URL must be a result page of the target's engine (`searchParamsForUrl(landed, device)`
     with the bundled pack): none, or another engine's (a consent page on another host, a `/sorry/`
     challenge path), blocks at once (`not-a-result-page`), before any verdict;
  2. the run waits while `serpVerdictOf(runTab, landed)` is `pending`, up to `serpSettleWaitMs` of
     active time, counted in the target's `targetActiveTimeoutMs`;
  3. it captures only on `ready` whose search is the target's: the tab's parameters are
     `searchParamsOf(runTab, landed)` and `sameRunSearch(tabParams, target.searchParams)` compares
     engine, host, query, `gl`, `hl`, device and page, and the landed URL's filters
     (`serpFiltersOf`) must be the target URL's (none for a saved search), so a reading a run stores
     is always under its search's key (`rankings.feature.md`). Another device (a site's pin, a run
     tab whose profile could not be set) or other filters is `mismatch`, nothing stored. A page target
     that is a result page has no saved search, so it is compared on everything but the device (council
     review: a site's pin on an engine never stops a run there); its reading files under the device in
     effect. An engine's bare home page (`/` with no `q`) is an ordinary page.
     `ready` with no tab parameters is `no-reading`;
  4. otherwise it blocks **without capturing**: `unreadable`, `not-serp` (`not-a-result-page`),
     `disabled` (`serp-off`), `ready` for another search (`mismatch`), still `pending` after the wait
     (`no-reading`), or the target reaching `targetActiveTimeoutMs` before any of this (`timed-out`).
  *Rulings:* a search target whose load fails or whose tab crashes (offline, a reset, a redirect
  loop: it never landed) stops the run (`load-failed`); the landed document (`documentSeq`) is
  recorded, and any other document before the capture or the screenshot (another URL, or a same-URL
  reload) stops it (`not-a-result-page`) without a new check — a capture already made of the checked
  document stays, without its screenshot. *Whole-branch review ruling:* a URL change **within the same
  document** (`pushState` / `replaceState`, `documentSeq` unchanged) stops it only when the new URL is
  not a result page of the target's search (`searchParamsForUrl` reads none, or `sameRunSearch` with
  the target is false); one that keeps the search goes on at the new URL (not captured yet: its verdict
  and the tab's parameters are read again for it).
  A blocked run ends `blocked` (`RUN_STATES`, `RUN_END_STATES`) with `RunState.blockedReason`
  (`RUN_BLOCK_REASONS`); that target is `blocked`, every later one `cancelled`. `changes.capture` and
  the screenshot are never called for it: nothing of a challenge or consent page (no capture,
  version, reading or screenshot) is stored in the project. The next run starts as any run does
  (`blockedReason` `null`).
- Page targets (the user's own site) that are not result pages keep Phase 6's behaviour: no verdict, no
  gate, `timed-out` and the run goes on; they never block. A page target that is an engine's result
  page is a search target (ruling above). Manual captures and screenshots are unchanged.

## Cadence (Phase 10 Task 8; plan Decision 10)
- **Legal gate (L1).** The cadence and its Due notice ship only with the owner's written L1 note
  (`RANK_CHECK_AVAILABLE`, `false` until then). While it is `false`: `projects.setCadence` answers
  `unavailable` in main whatever is asked (nothing stored, no disclosure asked; the renderer cannot
  get past it), `setAutoCapture` answers `unavailable` too, every `ProjectSummary.due` is `false` (so
  the scheduler never sees a due project), and the Settings view has no cadence section and the list
  no "Due". The rest of this section describes the cadence once the flag is `true` (tests inject it).
- A project has a capture cadence (`CAPTURE_CADENCES`: `off`, the default, `daily`, `weekly`), set by
  `projects.setCadence`; device-local, never the project's `updated_at`. **Unfiled refuses a cadence**
  (`unfiled`).
- Before a cadence other than `off` is first set (the disclosure not yet answered Continue on this
  install), main asks `RANK_RUN_DISCLOSURE` as `startRun` does: Cancel is `declined` and nothing is
  stored; Continue is remembered. Setting `off` never asks.
- A cadence is a **due notice only**: `ProjectSummary.due` is `isDue(lastProjectRunAt, cadence, now)`
  (the project's newest `project`-source capture; none is due at once), shown "Due" in the list with
  Capture now, while frost is open. Missed periods are never back-filled: a project is due once.
- `ProjectSummary.autoCapture` and `projects.setAutoCapture` exist for a later phase: while
  `AUTO_CAPTURE_AVAILABLE` is `false`, `setAutoCapture` answers `unavailable` (nothing stored), the
  "Start automatically" switch is not shown, and main's scheduler (`capture-schedule.ts`, a
  `SCHEDULE_TICK_MS` timer started by `projects-main.ts`, stopped on quit) **never starts a run**.
  With the flag injected (tests only): a due project with auto start on starts (`all`, no
  screenshots) only with the system idle ≥ `AUTO_CAPTURE_IDLE_S`, a visible, non-minimised frost
  window, no run under way and (ruling) the disclosure already accepted — it never opens the dialog
  (`startAutomaticRun`); one attempt per project per `AUTO_CAPTURE_RETRY_MS`; cancelled as soon as it
  waits for its tab (it yields to the user); after any `blocked` run, manual or automatic, automatic
  starts are suspended until frost restarts (memory only), heard as the run ends (the run service's
  `onEnded`, ruling: not sampled at a tick). No login item, no background process, no server.

## Checking searches via a data API (Phase 12 Task 4)
Plan: `docs/plans/phase-12-big-bets.md`, Decision 7 and Task 4; the procedure, the confirm and the
legal gate are in `data-sources.feature.md` (Check via API); the readings' storage, retention and
purge in `workspace-db.feature.md` (API readings (Phase 12)) and `retention.feature.md`.
- The project's Rankings view has a **Check via API** button, shown only while main's
  `dataSources.checkPlan` answers anything but `unavailable` (no vendor's legal gate open, as
  shipped: no button). It is enabled only when the plan is `ready`; otherwise it is disabled with the
  reason in words (`DATA_CHECK_REFUSAL_MESSAGES`: "Add a key in Settings › Data sources.", "Choose a
  provider in Settings › Data sources.", no saved searches). Disabled while a capture run is under way.
- Pressing it shows the confirm in the view ("This sends N requests to <provider>." and
  `DATA_SPEND_NOTE`); Send calls `dataSources.checkProjectSearches` with that vendor and count; Cancel
  sends nothing. The outcome is said in the polite live region and the table is read again.
- Each API reading is one point of its saved search's own series (the same search key as its tab
  captures), and each point says where it came from: "Tab capture" or "<Vendor> API"
  (`DATA_CHECK_TEXT`; the vendor named by the reading's `page_url`, `serpApiProviderOfPageUrl`).
- A project with only API readings is no exception: its retention, its deletion and the startup retry
  of a failed deletion all see them (`deletedProjectsWithRows`), and its retention runs after a check
  writes, as after a capture run. Retention applies per search key: Keep N days keeps each search's
  newest API reading whatever its age (as each page keeps its newest version), Keep the last N keeps
  the N newest of each search. A purge of API readings only is not listed in the purge log (no
  `ci_purges` row is written for it; `ci_serp_api_purges` records it on this device).
- The palette offers "Check searches via <provider>" (`apps/desktop/src/renderer/data-sources-palette.ts`)
  for the project last opened, only while main's `dataSources.serpProvider` names a vendor: it opens
  that project's Rankings view on the same confirm (it never sends by itself).
- Scenario: rank-point-shows-source (`apps/desktop/src/renderer/__tests__/rankings-components.test.ts`)
  — the table's latest position and each point of a series are labelled "Tab capture" or "SerpApi API".
- Scenario: api-check-button-follows-main (`rankings-components.test.ts`) — hidden on `unavailable`,
  disabled with the reason on `no-key` / `no-provider`, the confirm before any call, Cancel sends nothing.

## The service
- Every method answers; none rejects. A refusal is typed (`PROJECT_REFUSALS`, `RUN_REFUSALS`); a
  database failure is `store-failed` and one log line with its code, never its message.
- `get` answers the pages and saved searches, each with its last capture **in this project**, how many
  versions of it are stored and the change count of its newest version (`null` for a first version), all
  from the same captures (`entryCaptures`). A page's are those at its URL (a result page's too) and the
  others of their lanes; a saved search's are those the rankings file under its search key (`search-key.ts`),
  with or without a reading: the engine's host, the query, the locale, the device, the page number and the
  page's own filters tell searches apart ("past week" is another search), while a raw offset (`start=0`), the
  engine's tracking parameters and its label do not (Test: `saved-search-is-the-rankings-search`).
  Only what the project holds now is read, never every capture of it.
- `forPage(url)` lists the live projects holding the page, `truncated` when there are more than it lists (as
  `list` is). Test: `list-is-cut-not-deleted`.
- `list` and `forPage` answer `unread` beside their empty list when the store could not be read, so nobody
  takes it for "no projects" (`purgeLog` and `history.list` likewise). `get` answers `null` for both; the
  sheet tells them apart by the list.

## Deleting a project
1. Unfiled is `unfiled`; a project whose run is under way is `running`.
2. Main asks in its own message box (`DELETE_PROJECT`, parented to the focused window, the name quoted
   and bidi-isolated; Cancel is the default; it names all that goes, the API readings included): Cancel is `declined` and nothing changes.
3. The project is tombstoned with its pages and saved searches.
4. `planPurge({ mode: 'all' })` and `executePurge(…, 'project-deleted')`: every capture and screenshot
   of the project goes in one recorded purge; a version another project also captured stays.
5. Each hash of the purge's `unreferencedHashes` is checked again with `isHashReferenced`, and its file
   unlinked only if no row names it.
6. If the purge fails (after the tombstone), the delete still answers `deleted`, with `purged: null`;
   the sheet says `DELETED_NOT_PURGED`. `purgeDeleted` retries every tombstoned project that still has
   captures or screenshots (`deletedProjectsWithRows`), at startup and before each run.

## Capture now
- One run at a time, app-wide (`busy`, reserved as it starts). A project with no pages or queries is
  `no-targets`; the project is checked again as the run starts (`not-found`).
- **Start:** remember the active tab (a run whose first tab opens only after a search's spacing opens it
  with that tab in front again; Pacing).
- **Targets:** each page, then each query's canonical URL (`params.url`), at most `maxRunTargets`
  (the rest are `omitted`, and the progress says so).
- **Render profiles:** the targets are grouped by the profile they need (a `mobile` or `tablet`
  query's `QUERY_DEVICE_PROFILES` profile, a `desktop` query's the default, a page's the project's), groups in the order of their first target, and listed in
  the order they are visited. Each group gets a fresh browse tab through the browser controller (it
  is active; a tab limit is `no-tab`, or `failed` once the run is under way (a later group, or after the first search's spacing)), whose own profile is set once,
  without `pin`, before its first navigation; a group needing the default gets no profile set at all.
  The run never sets the default profile on a tab (a Reset, which also unpins the site the tab shows)
  and never changes a tab's profile after it has loaded, so it never removes a pin. A site's pinned
  profile still applies in a run tab without one of its own (pins are the user's choice); the capture
  records the profile actually in effect (the audit's `renderProfile`). The next group's tab opens
  only with the last one in front.
- **For each target**, only while the run's tab is the active one:
  1. `navigate(url)` (which acts on the active tab);
  2. once a new document has committed and finished loading, the page of that first commit is the
     target's (a redirect is allowed); if the tab moves to another page afterwards (the user navigated
     it), the target fails;
  3. a load that fails is a failed target at once: an error that is new since the navigation (its text
     differs from the one before, or the URL changed), or one after a load was seen;
  4. `changes.capture(runTab, { projectId, source: 'project', searchParams, pageUrl })` (`pageUrl`
     the landed page, which the capture's audit must be of). `searchParams` are **the run tab's own**,
     read from Phase 3's SERP service for the landed page (`searchParamsOf(runTab, pageUrl)`, as a
     manual capture's), so a run's capture and a manual capture of one search share a lane. A **search
     target** is captured only on a matching `ready` reading (Searches in a run: the landed-URL check,
     the verdict wait, `sameRunSearch`), with those parameters; any other page stops the run
     (`blocked`) without a capture. A **page target** takes the tab's parameters when the service has
     them, else none. Asked
     again every `captureRetryMs` while it answers `no-audit`, `busy` or `not-active` (a search
     target's verdict and parameters are checked again before each attempt: a page whose reading
     turned `unreadable`, or another search, meanwhile stops the run, never captured on the earlier
     `ready`); `no-tab` ends the
     run (`tab-closed`), `no-project` ends it (`cancelled`), any other refusal fails the target;
  5. with screenshots asked, a viewport screenshot linked to the capture (`captureId`, the search
     parameters the capture recorded), asked again while it answers `not-active` or `busy` (another screenshot of the tab
     under way) and the target's time lasts; its size is
     the page area's below the sheet's band;
  6. the outcome (`RUN_TARGET_OUTCOMES`), with the capture's change count.
- **Timing:** while its tab is not active the run waits (`waiting-for-tab`, whose label names only the
  run's tab: the tab it started from does not end that wait) and that time does not
  count; a target gives up after `targetActiveTimeoutMs` of active time (`timed-out`). Time counts from
  one look at the tab to the next with it in front at both; time inside a capture or a screenshot
  counts the same way (an approximation).
- **Cancel:** Cancel, or its tab closing (`tab-closed`, also while a capture is under way); the
  remaining targets are `cancelled`. A capture under way when Cancel comes stays, without its screenshot.
- **End:** its tab closes if still open; the remembered tab is activated again only if the run's tab
  was the one in front (else the user's choice of tab stays) and the remembered one is still open.
- **Quit:** a run never leaves its tab in the saved session (the next launch would restore it as one
  of the user's tabs). The session store saves the strip as it changes and when the window closes
  (its `close` event), and flushes on `will-quit` (`flushBeforeQuit`, after both). Phase 6's wiring
  (`projects-main.ts`, `stopRunOnQuit`) stops the run, closing its tab **at once** (not when the run's
  loop next looks), the remembered tab in front again as at its end, on:
  - the app's `before-quit` (Quit from the menu or the dock: it comes before any window closes);
  - each window's `close` (registered from `browser-window-created`, so before the controller's own
    `close` listener saves the strip): closing the last window on Linux and Windows quits the app only
    after the window closed, when `before-quit` is too late.
  The run then ends `cancelled`, as a Cancel would; one stopped while it starts (its project being
  checked again) opens no tab (`no-tab`). Limit: a crash or a killed process saves nothing
  more, so a run tab already in the last saved strip stays there.
- **State:** `RunState`, served by the long-poll `projects.runState(sinceVersion)` (answers at once
  when newer, else on the next change or after `runStateWatchTimeoutMs`; at most
  `maxPendingRunWatches` wait).
- A page target's run captures what it meets; a search target's run stops at a consent page or a
  challenge and captures nothing of it (`CAPTURE_RUN_NOTE`, said beside Capture now; Searches in a
  run). Search targets are paced (`querySpacingMs`).

## Router
- `projects.list`, `get`, `create`, `rename`, `setRenderProfile`, `remove`, `addPage`,
  `addCurrentPage`, `removePage`, `addSearch`, `removeSearch` (a query; no procedure name says
  "query", by `db-only-in-main`), `forPage`, `startRun`, `cancelRun`, `runState`; Phase 10's
  `setFavorite`, `setSite`, `addCompetitor`, `removeCompetitor`, `setTags`, `addSearches`; Task 8's
  `setCadence`, `setAutoCapture`. Each is `enforceSender` first, then `requireProjects` (fails closed without the
  service), with a strict input; the answers are checked against their schemas on the way out.

## The sheet
- Over the page column like History (`data-projects` on the page column; the page area gives way).
  It opens from the palette ("Open projects", "Add this page to a project", "Capture project now"),
  from the Changes panel's "Projects" button; Esc and Close close it.
- It lists the projects (Unfiled first) with create and inline rename, each with how much it holds
  ("2 pages, 1 search", `ProjectSummary.pageCount` and `searchCount`; Unfiled "Not in a project", with
  its pages and searches when it has any), and shows one project in one of its views.
- **Overview** (`ProjectOverview.tsx`, `PROJECT_OVERVIEW_TEXT`):
  - three figures under the views: how many pages ("Pages on example.com" when they share a host), how
    many saved searches (what the project holds, `ProjectSummary`), and the last capture's date ("Never" with
    none). A project synced from two devices can hold more than its limits: then the table says how many of
    them it lists (`PROJECT_OVERVIEW_TEXT.listed`, `projects-entries-truncated`), and the heading names no host;
  - one table of the pages, then the saved searches: the page (its path alone when every page shares a
    host, else host and path; the whole address is its tooltip and names its buttons) or the search (the
    engine's label, the query, `gl`/`hl` and the device); its last capture, a mark beside the date or
    "Not yet", with what the newest version changed; how many versions of it are stored
    (`ProjectEntryCaptures.versionCount`); its tags; and Remove. A click opens it in the active tab. With
    neither, `PROJECT_OVERVIEW_TEXT.empty` in place of the table. A narrow column stacks each row's
    figures under its name, and the versions then say their word;
  - the ways to add: "Add page…" and "Add saved search…" open their form under the buttons (the address;
    the query, engine, country, language and device), "Add the current page" adds at once, "Bulk add…"
    opens its dialog. One is open at a time; its field gets focus; it stays open after adding; pressing
    its button again or Esc, wherever focus is in the sheet, closes it (not the sheet) and gives focus
    back to that button;
  - the run bar at the foot of the view, always in sight: what the next run visits
    (`capturePlanText`: "2 pages, no saved searches"; past `PROJECT_RUN_LIMITS.maxRunTargets`, that only
    the first of them are), Capture now, the render profile, "Viewport screenshots" (off when the sheet
    opens) and the honesty note `CAPTURE_RUN_NOTE`. A run's progress (current of total, each target's
    outcome) and Cancel show above the views. In a narrow sheet, and in the band, the bar scrolls
    with the page instead.
- While a run is under way the sheet is a band of fixed height (`data-running`) so the run's tab is on
  screen, and its pages and saved searches do not open (the run's tab is in front).
- The History sheet and this one never show together: opening one closes the other.
- The page column gives way by `.page-column:has(> .projects-sheet)` (no attribute on `App.tsx`'s column).
- Its retention, disk usage, purge and compact are in Settings (`retention.feature.md`, The project view).
- **Views (Phase 10 Task 6).** One project shows in one of its views (`PROJECT_VIEWS`,
  `PROJECT_VIEW_LABELS`): **Overview** (above),
  **Rankings** (the rank table, a search's chart and readings) and **Compare** (two readings side by side), both
  `rankings.feature.md`'s (The views), and **Settings** (Task 7, below). The switch is a tablist of real buttons
  under the project's name (`data-testid="projects-views"`, each `projects-view-<id>` with
  `aria-selected`; Left/Right/Home/End move between them), and the shown view is a tabpanel
  (`data-view` on `projects-detail`). It opens on Overview; the palette's "Open rankings" and
  "Compare searches" open it on that view. While a run is under way the sheet stays the same band
  (`data-running`) whatever the view, the run's progress and Cancel show above the view (whichever it
  is), and nothing in a view opens a page (the run's tab is in front). Scenario
  `projects-run-progress-on-every-view` (`renderer/__tests__/rankings-components.test.ts`).
- **Star and sort (Phase 10 Task 7).** Each project in the list has a star (`data-testid="projects-star"`,
  a toggle button named `FAVORITE_TEXT.label` with `aria-pressed`) that calls `setFavorite`; Unfiled
  shows no star (it is always first; main still answers `setFavorite` for it). A sort menu above the list (`projects-sort`, a labelled `<select>` of
  `PROJECT_SORTS` with `PROJECT_SORT_LABELS`, `DEFAULT_PROJECT_SORT` when the sheet opens) orders it
  with `sortProjects`: Unfiled first, then favorites, then the rest. The sort is view state, never
  sent to main or kept.
- **Settings (Phase 10 Task 7).** The **Settings** view (`ProjectSettings.tsx`, `PROJECT_SETTINGS_TEXT`)
  is rows with a label and its help left and the control right, in three groups: **Who to track** (the
  site, "Include subdomains", the competitors, the cadence), **What to keep** (`retention.feature.md`, The
  project view) and **Delete project…** (`projects-delete`: main asks; disabled while this project's run
  is under way; the row says what it removes). It holds:
  - the **site**: a domain or address input (`projects-site-input`, bounded to
    `SITE_INPUT_MAX_CHARS`), the "Include subdomains" switch (`projects-site-subdomains`,
    `role="switch"`, on for a project with no site: with a site set, turning it saves at once and leaves
    a domain being typed alone; with none, it is saved with the domain), Save (`projects-site-save`) and Clear (`projects-site-clear`, only with a
    site set). The chrome reads the input with `normalizeSiteDomain` first (a refused one says
    `PROJECT_REFUSAL_MESSAGES['invalid-domain']` and sends nothing); an empty input clears the site.
    Main reads it again and is the authority (e.g. a bare public suffix);
  - the **competitors**: each with Remove (`projects-competitor`, `projects-competitor-remove`), an
    input and Add (`projects-competitor-input`, `projects-competitor-add`, read the same way), "n of
    `MAX_PROJECT_COMPETITORS`", Add disabled at the cap; adding a domain the project has says
    `competitorExists`;
  - the **cadence** (Task 8, `CADENCE_TEXT`): a labelled `<select>` of `CAPTURE_CADENCES`
    (`projects-cadence`, `CAPTURE_CADENCE_LABELS`) that calls `setCadence` (main may ask the
    disclosure first; `declined` says `CADENCE_TEXT.declined` and the menu shows the stored cadence),
    and the note `CAPTURE_SCHEDULE_NOTE` (`projects-cadence-note`). The "Start automatically" switch
    (`projects-auto-capture`) shows only when `AUTO_CAPTURE_AVAILABLE` (never in this phase). The
    whole section shows only when `RANK_CHECK_AVAILABLE` (L1; not while it is `false`).

  For Unfiled the view says `PROJECT_SETTINGS_TEXT.unfiled` and offers only What to keep. The Rankings
  view's "Set your site's domain to see its position" notice carries a button
  (`rankings-open-settings`) that switches to Settings.
- **Due, Check rankings and a blocked run (Phase 10 Task 8).** "Due" and Check rankings show only
  when `RANK_CHECK_AVAILABLE` (L1; neither while it is `false`). A project whose summary is `due` shows
  `DUE_TEXT.label` beside its name in the list (`projects-due`, described by `DUE_TEXT.note`).
  Overview's run bar has **Check rankings** (`projects-check-rankings`, `CHECK_RANKINGS_TEXT`):
  `startRun` with `scope: 'searches'`, without screenshots, disabled with no saved search or while a run
  is under way. A run that ended `blocked` shows `RUN_BLOCKED_NOTE` and its reason's
  `RUN_BLOCK_REASON_LABELS` text (`projects-run-blocked`) under its progress; its target says
  `RUN_TARGET_OUTCOME_LABELS.blocked`. A `declined` start says `RUN_REFUSAL_MESSAGES.declined`.
- **Tags (Phase 10 Task 7).** Each page and saved search row of Overview shows its tags
  (`projects-page-tags`, `projects-query-tags`, each tag `projects-tag`) and an "Edit tags" button
  (`projects-page-tags-edit`, `projects-query-tags-edit`) that opens an inline editor: one text
  input (`projects-tags-input`, named `TAG_EDITOR_TEXT.label`, comma-separated), Save
  (`projects-tags-save`) and Cancel (`projects-tags-cancel`; Esc cancels too, without closing the
  sheet). The chrome reads the text with `normalizeTags` (a refused tag or more than
  `MAX_TAGS_PER_ENTRY` says `PROJECT_REFUSAL_MESSAGES['invalid-tag']` and sends nothing) and sends the
  entry's tags afterwards with `setTags`.
- **Bulk add (Phase 10 Task 7).** "Bulk add…" (`projects-bulk-open`, with Overview's other ways to add)
  opens the Bulk add dialog (`BulkAdd.tsx`, `role="dialog"`, `projects-bulk`) under the buttons; focus goes to its text, Esc or Close (`projects-bulk-close`) closes it and gives focus back
  to "Bulk add…". It has:
  - the queries (`projects-bulk-text`, `BULK_ADD_TEXT.textLabel`, at most
    `BULK_SEARCH_LIMITS.maxTextChars`), one per line or comma-separated (`splitBulkSearches`; at most
    `maxLines`);
  - one engine (`projects-bulk-engine`, `SEARCH_ENGINES`);
  - 1–`BULK_SEARCH_LIMITS.maxLocales` country/language pairs (`projects-bulk-locales`; each row
    `projects-bulk-country`, `projects-bulk-language`, `projects-bulk-locale-remove`; "Add a locale"
    `projects-bulk-locale-add`, disabled at the cap), checked as the query form checks them, a pair
    given twice sent once;
  - devices (`projects-bulk-devices`, a checkbox each `projects-bulk-device-<device>`, at least one);
  - tags for the searches it adds (`projects-bulk-tags`, as the tag editor reads them);
  - a summary of how many searches it makes (`projects-bulk-summary`) and how many more the project
    can hold;
  - the note `BULK_ADD_TEXT.note` (`projects-bulk-note`): it only saves searches, and nothing is sent
    until you run Check rankings (or Capture now); while `RANK_CHECK_AVAILABLE` is `false` (L1) it is
    `BULK_ADD_TEXT.noteWithoutRankCheck` instead, naming Capture now only and no cadence;
  - Add searches (`projects-bulk-submit`), then the per-line outcomes (`projects-bulk-outcomes`, each
    `projects-bulk-outcome` with `data-outcome`, `BULK_LINE_OUTCOME_LABELS`, the query as text). The
    text is cleared once lines were added.
- Every refusal of these (`setFavorite`, `setSite`, `addCompetitor`, `removeCompetitor`, `setTags`,
  `addSearches`) shows its `PROJECT_REFUSAL_MESSAGES` text in the sheet's status line; an IPC failure
  says "Something went wrong. Try again.".
- **Focus stays in the sheet (surface polish).** A control whose call runs, or that has nothing to do, is
  `aria-disabled` and stays focusable (`WaitButton`); "disabled" above means that. When a focused control
  goes (Remove, a form that closes), focus goes to the one nearest to it, the same control of the next
  entry first, else to the sheet (`useKeptFocus`). So Esc is always heard.
- **Esc closes one thing at a time** (`useEscLayer`): the one holding focus of what is open in the sheet (an
  add form, Bulk add, a tag editor, a rename, Rankings' Export options, the "Check via API" confirm), else
  the one opened last, wherever focus is in the sheet, with focus back on what opened it; the sheet only
  when none is open. The hook does this for all of them: none has an Esc handler of its own, and a test
  lists them. A check under way can't be dismissed, so its confirm is not one of them meanwhile.
- **The project shown is the one chosen.** While a newly chosen project is read the last one's figures and
  controls are gone (`PROJECTS_UNREAD_TEXT.reading`, `projects-detail-reading`); a project read again keeps
  what it shows until the answer.
- **What was not read is said.** A list or project the store could not give says `PROJECTS_UNREAD_TEXT`
  (`projects-list-unread`, `projects-detail-unread`), not "no projects". Choosing the project whose read
  failed again, though it is the chosen one, reads it and the list again. An entry with versions and no
  known time says `PROJECT_OVERVIEW_TEXT.notKnown`, and a newest version with nothing before it to compare
  with "No earlier version" ("Changes not known" when there are others).
- **A list may be cut.** It holds `MAX_PROJECTS` projects at most, and a sync can bring more; with any left
  out the answer says so (`truncated`), and so does the sheet (`PROJECTS_UNREAD_TEXT.cut`,
  `projects-list-cut`). A project that is not in a cut list may still exist: the sheet never says it is gone,
  and the picker keeps it. Each listed project's figures are its own, whatever else there is.
- **A last capture whose time cannot be used** (out of a date's range, or no whole number) reads
  `PROJECT_OVERVIEW_TEXT.notKnown`, not "Never" (`lastCaptureUnknown`); the counts stay.
- **Late answers.** An answer about a project that is not the one shown (a star, a rename, Add here, or a
  change made before another was chosen) is said with its project's name in front. It never changes which
  project is shown once another was chosen or focus was moved, takes no focus the user moved, and leaves
  what was typed since: in an add form, a rename, a tag editor (or one opened again), the site and the
  retention. Edits are counted, not compared (`useDraft`): text typed meanwhile stays also when it is the
  text that was sent, or the value stored before; and the refresh after the answer leaves it too. A list read
  that a later one overtook changes nothing, so a deleted project never comes back. A project that moves in the list (starred, renamed) keeps the focus its control had (e2e
  `projects-focus-follows-a-moved-project`). A "Check via API" that ends after its view was left reads the
  project again.
- **Saved is saved.** From the moment main says a change was kept, that is the stored value (`KeptChange`),
  before the project is read again and also when that read fails: the site, "Include subdomains", the
  retention, the cadence, the render profile, the competitors, an entry's tags, a name and a star. What is
  written next, and whether a form is unsaved, go by it, so no control writes the value before it back. A read
  of the project or the list begun before the answer changes nothing. A rename or a tag editor opened before
  the answer, and not edited, shows it too.
- **A write under way is the project's, not the view's.** What waits for main's answer (`useWriting`, by
  project and setting) waits also after another view, another project or the sheet closed and opened again,
  and the answer reaches the sheet that is open then: the site (Save, Clear and "Include subdomains"
  together), the retention (Save and Purge now), a purge, a compact, the cadence, adding a competitor,
  removing one, an entry's tags, a name, Bulk add, a check via the API and Delete project. A control is free
  again only once its form shows what was kept, so a press as the answer arrives never writes the value before
  it. What an answer says about a project is said in the sheet that is open then, by the project's name when
  another one is shown.
- **An answer changes the latest value.** Adding and removing a competitor may both be under way: each
  answer is applied to the list as it is then, never to the one before its write.
- **A button acts on what it showed when it was pressed.** Where the target of an action can change under the
  pointer (the run Cancel stops, the page "Add here" adds, the requests Send sends, the result page
  opened), another target is another button: a press begun on the one before does nothing.

- **Scenario: list-is-cut-not-deleted** — 102 live projects, the oldest inserted last: it is listed with its
  own pages and last capture, the answer is `truncated`, and an unlisted project is not called gone, in the
  sheet or the picker. (`main/changes/__tests__/projects.test.ts`, `projects-sheet-focus.test.ts`,
  `project-picker.test.ts`)
- **Scenario: projects-saved-is-saved** — with the refresh still under way: a site saved, then its
  subdomains switched, keeps the new site; a retention put back to the one before can be saved; and the same
  for each of the others. (`projects-sheet-focus.test.ts`)
- **Scenario: projects-writes-outlive-the-view** — a site and a retention being saved, left by another view,
  another project and a closed sheet: nothing can be written over them, and the answer shows; the other writes
  wait too. (`projects-sheet-focus.test.ts`)
- **Scenario: projects-answers-change-the-latest** — a competitor added while another is removed, answered in
  either order, with a refresh that fails: the added one is listed, the removed one is not.
  (`projects-sheet-focus.test.ts`)
- **Scenario: projects-a-press-keeps-its-target** — Cancel, Send, "Add here" and "Open this result page" are other
  buttons for another target. (`projects-sheet-focus.test.ts`, `rankings-components.test.ts`)
- **Scenario: projects-focus-stays-in-the-sheet**, **projects-unread-is-not-none**, **projects-late-answers**,
  **projects-esc-closes-one-thing**, **projects-esc-layers**, **projects-shows-the-chosen-project** — the rules above, control by control. (`renderer/__tests__/projects-sheet-focus.test.ts`)
- **Scenario: overview-says-what-it-holds** — the figures, the one table (pages, then searches) with each
  one's last capture, version count and tags, a page never captured reading "Not yet" with 0 versions,
  and the project list's counts. (`renderer/__tests__/project-overview.test.ts`)
- **Scenario: add-forms-open-one-at-a-time** — each form opens from its button with focus in its field,
  closes the other, stays open after adding, and Esc closes it (not the sheet) back to its button.
  (`project-overview.test.ts`)
- **Scenario: run-bar-says-the-plan** — `capturePlanText` counts pages and searches, says "no saved
  searches", and past the most a run visits says how many of them it takes. (`projects-view.test.ts`)
- **Scenario: settings-subdomains-switch-saves-at-once** — with a site set the switch saves at once and
  keeps the domain being typed; with none nothing is sent until Save. (`project-overview.test.ts`)
- **Scenario: settings-hold-retention-and-delete** — a project's retention, usage, purge and compact and
  its Delete project… are in Settings; Unfiled has the first and no Delete. (`project-overview.test.ts`)

## Changes panel
- A project picker next to Capture now: it lists the projects, starts on the first project listing the
  page (Unfiled aside), else Unfiled, and drives `setCaptureProject`, the seam the palette's "Capture
  this page" reads too. When the page or panel goes, captures go to Unfiled again. A choice the user made
  is never overridden by the default arriving late; a chosen project that is deleted falls back to the
  default; when the sheet changes the projects or their pages the picker reads them again (and the
  default with them, unless the user chose). "Projects" opens the sheet on the chosen project.
- The projects and the page's own are two answers, and one can be `unread` alone. Without the page's, the projects are still all
  offered and the choice stays; the picker says that the page's own project could not be worked out. Without the list, those known and the page's
  own are offered, and it says that the projects could not be read. Either way it says where saves go, with Retry.
- **Scenario: picker-takes-each-answer-for-itself** — the list read and the page's not, the other way round, and one
  of the two calls failing: what was read is offered, an explicit choice stays, and what was not read is said.
- **Scenario: picker-refresh-never-outlives-the-picker** — a refresh (on focus, or after the sheet
  changed the projects) that answers after the picker left its page or the panel closed changes
  nothing: the capture destination stays as the picker gave it back. Test:
  `apps/desktop/src/renderer/__tests__/project-picker.test.ts`.

## Command palette
- "Open projects" opens the sheet; "Add this page to a project" (a web page in the tab) opens it asking
  which project; "Capture project now" (once a project was opened in the sheet this session) opens the
  sheet on it and starts its run (no screenshots). Deleting that project withdraws the action.
- "Open rankings" and "Compare searches" (Phase 10 Task 6) open the sheet on the Rankings or Compare
  view of the project last opened in the sheet (else the first project, Unfiled).
- "Check rankings now" (Phase 10 Task 8; once a project was opened in the sheet this session, and only
  when `RANK_CHECK_AVAILABLE`: not registered while it is `false`) opens the sheet on it and starts a
  `searches` run (main asks the disclosure first when it must).

## Known limits
- A search target that lands on a consent page on another URL stops the run (`not-a-result-page`):
  nothing of it is captured. A page target that redirects is captured at the URL it ended on.
- Saved searches are read with the **bundled** selector pack, not one installed by "Check for
  selector updates": a pack update that renames an engine's parameters changes what the SERP service
  reads on a run tab (which the capture records), not the saved search's URL.
- A result page's lane follows its canonical search URL (Phase 3's `params.url`), not the URL it was
  reached at, so an engine's own tracking parameters never split one search into two lanes.
- A run waits for its tab with no end while another tab is in front; Cancel or closing the tab ends it.
- A page that redirects itself by script after its first commit is taken as the tab moving away: that
  target fails.
- Two targets of one group at the same URL that fail with the same error: the second is told only
  after a load is seen, else it times out.

## Scenarios
- **Scenario: search-url-for-params** — each engine's URL and parameters, encoding (the query never
  changes the host, path or hash), a lone surrogate as U+FFFD. Test:
  `apps/desktop/src/main/changes/__tests__/projects-spec.test.ts` `search-url-for-params`.
- **Scenario: search-url-reads-back-as-phase-3** — for every engine, with and without a country and
  a language and on each device, Phase 3's `matchSerp` reads `searchUrlFor(search)` with
  `searchLocaleFor(search)` and the search's device, and reads its canonical `url` back as the same
  parameters; `device` never reaches the URL. Test:
  `apps/desktop/src/main/changes/__tests__/serp-params.test.ts` `search-url-reads-back-as-phase-3`.
- **Scenario: saved-search-is-phase-3-params** — adding a search stores what `searchParamsForUrl`
  answers for its URL; a search Phase 3 does not read back is `invalid-query`; a stored row that is
  not Phase 3's parameters of its own URL (Phase 6's old shape, a tampered `url`) is skipped by `get`
  and `startRun`. Test: `projects.test.ts` `saved-search-is-phase-3-params`.
- **Scenario: projects-spec-values** — the long-poll matches `browser.watch`; the mobile and tablet profiles; labels;
  the delete dialog. Test: `projects-spec.test.ts` `projects-spec-values`.
- **Scenario: project-crud-validates** — create, rename, render profile, refusals. Test:
  `apps/desktop/src/main/changes/__tests__/projects.test.ts` `project-crud-validates`.
- **Scenario: project-pages-and-queries** — add (URL, current page, query), remove, `forPage`. Test:
  `projects.test.ts` `project-pages-and-queries`; caps: `project-page-cap`.
- **Scenario: project-detail-shows-last-capture** — last capture in the project and the latest
  version's change count, per lane. Test: `projects.test.ts` `project-detail-shows-last-capture`.
- **Scenario: saved-search-follows-its-landed-urls** — a search captured at its canonical URL, then again
  after the engine added tracking parameters, has both versions, the second's changes and its time; one
  captured only at a tracking URL is not "Not yet"; a page that is a result page has its captures too.
  Test: `projects.test.ts` `saved-search-follows-its-landed-urls`.
- **Scenario: delete-project-purges-and-unlinks** — tombstone, one `project-deleted` purge, shared
  versions kept, only unreferenced files unlinked. Tests: `projects.test.ts`
  `delete-project-purges-and-unlinks`, `delete-project-unlinks-only-unreferenced`,
  `delete-project-asks-first`.
- **Scenario: deleted-project-purge-is-retried** — a failed purge is retried at startup and before a run.
  Tests: `projects.test.ts` `deleted-project-purge-is-retried`; `packages/db/src/change-intel/__tests__/projects.test.ts`
  `deleted-projects-with-rows`.
- **Scenario: unfiled-cannot-be-deleted** — Test: `projects.test.ts` `unfiled-cannot-be-deleted`.
- **Scenario: start-run-plans-pages-then-queries** — Test: `projects.test.ts`
  `start-run-plans-pages-then-queries`; its scope (`searches` with no saved search is `no-targets`):
  `start-run-passes-its-scope`.
- **Scenario: projects-never-reject** — Test: `projects.test.ts` `projects-never-reject`.
- **Scenario: capture run** — Tests in `apps/desktop/src/main/changes/__tests__/capture-run.test.ts`:
  `capture-run-visits-each-target-in-its-own-tab`, `capture-run-says-a-capture-was-partial` (its target reads "read only
  in part"; the project's own list of captures does not say it), `capture-run-waits-for-active-tab`,
  `capture-run-retries-until-settled`, `capture-run-waits-for-its-navigation`,
  `capture-run-refuses-a-moved-tab`, `capture-run-fails-fast-on-a-load-error`,
  `capture-run-records-query-params` (a search target is captured with the run tab's parameters
  from `searchParamsOf` on a matching `ready` reading; a page target with the tab's, else none), `capture-run-retries-a-screenshot-behind-another-tab`,
  `capture-run-applies-profiles`, `capture-run-fails-when-the-browser-throws-between-tabs` (between
  two profile groups the browser throws when asked for its state, or when the last group's tab is
  closed: the run ends `failed`, never `done`, the rest `cancelled`, its tab closed, and the next
  run starts normally; a profile that throws when set is logged like one refused, and the run goes
  on in that tab), `capture-run-never-removes-a-pin`, `capture-run-cancels-on-tab-close`,
  `capture-run-cancels`, `capture-run-cancel-during-a-capture`, `capture-run-times-out-per-target`,
  `capture-run-restores-previous-tab`, `capture-run-keeps-the-users-tab`, `one-run-at-a-time`,
  `capture-run-retries-a-busy-screenshot`, `capture-run-stops-on-quit` (the hook: `before-quit` and a
  window's `close` close the run's tab at once, even during a capture),
  `capture-run-caps-targets`, `run-state-long-polls`; and over the real controller, render profiles and
  pins, `capture-run-pins.test.ts` `capture-run-never-removes-a-pin`. The capture's `pageUrl`:
  `service.test.ts` `capture-records-profile-and-params`.
- **Scenario: searches in a run** (Task 8) — Tests in `capture-run.test.ts`:
  `capture-run-spaces-search-targets` (fake clock; page targets not delayed; the wait is not counted in
  the next target's active time; Cancel during the wait ends the run at once),
  `capture-run-stops-at-a-challenge` (one case per reason: a consent page on another host, a
  `/sorry/` path on the engine host, `unreadable`, `disabled`, `ready` for another search, `pending`
  past `SERP_SETTLE_WAIT_MS`, a page that never finishes loading; each ends `blocked` with that reason,
  the rest `cancelled`, and `changes.capture` never called for the blocked target),
  `capture-run-captures-only-on-ready`, `capture-run-page-targets-never-block`,
  `capture-run-after-blocked-starts-normally`, `capture-run-no-wait-after-a-failed-load` (a
  navigation the guard refused), `capture-run-ready-needs-tab-params`; the review rulings'
  `capture-run-stops-after-a-failed-search-load`, `capture-run-result-page-target-is-gated`,
  `capture-run-blocks-a-reload-after-the-check`, `capture-run-spacing-holds-across-runs`,
  `capture-run-opens-its-tab-after-the-spacing` (a rerun's first search: no tab until the wait is over,
  and none while the user is on another tab; the tab started from closed meanwhile: `cancelled`; Cancel
  or a stop during either wait opens none); the
  whole-branch review's `capture-run-engine-host-page-is-gated` (a page target on an engine's result
  path that the pack refuses, e.g. Google `udm=50`: spaced and blocked `not-a-result-page`, nothing
  captured; the council review: a page off the result paths, e.g. `/maps/…`, is a page target, captured,
  and the run goes on)
  and `capture-run-same-document-url-change` (a `pushState` keeping the search captures; one changing
  the query blocks);
  the council review's `capture-run-files-a-search-under-its-saved-key` (a desktop saved search in a
  project on a phone profile is read on the desktop: its reading's key is the saved row's) and
  `capture-run-blocks-another-device-or-filters` (a site pin forcing mobile, a profile that could not
  be set, a filter on the landed URL: `mismatch`, nothing captured);
  `capture-run-retry-checks-the-verdict-again` (`ready`, a capture refused `no-audit`, the verdict then
  `unreadable`: the retry stops the run `unreadable`, nothing captured);
  `readings-spec.test.ts` `run-search-matches-built-urls`;
  `projects.test.ts` `rank-run-asks-once-before-first-search-run` (Cancel starts nothing; Continue
  remembered; a pages-only run never asks), `rank-run-disclosure-review-rulings` (a result-page page
  asks; targets read again after Continue; an automatic start never asks),
  `rank-run-asks-for-an-engine-host-page` (whole-branch review: a page on an engine's result path that
  the pack refuses, e.g. Google `udm=50`, asks too; a page on another host, or off the engine's result
  paths, never does), `cadence-asks-the-disclosure-first` (with `RANK_CHECK_AVAILABLE`
  injected `true`), `set-cadence-unavailable-until-cleared` (the shipped flag: `setCadence` is
  `unavailable` for every cadence, nothing stored, no disclosure asked; `setAutoCapture` `unavailable`;
  no summary `due`; `startRun` with `scope: 'searches'` `unavailable`, nothing asked or started;
  Capture now with searches still asks and starts).
- **Scenario: cadence** (Task 8) — Tests in `apps/desktop/src/main/changes/__tests__/capture-schedule.test.ts`:
  `due-after-cadence`, `off-is-never-due`, `no-backfill-after-sleep`, `defaults-never-start-a-run` (the
  real `AUTO_CAPTURE_AVAILABLE`: due shows, nothing starts, `setAutoCapture` is `unavailable`); with the
  flag injected: `auto-start-needs-idle-visible-and-free`, `one-auto-attempt-per-retry-window`,
  `auto-run-yields-to-the-user`, `auto-start-suspended-after-blocked`,
  `auto-start-needs-the-disclosure-accepted`, `schedule-stops-on-quit`; the
  chrome: `projects-view.test.ts` `projects-view-due-label`, `projects-view-cadence-settings`,
  `projects-view-blocked-run`, and "Check rankings now" in `projects-palette-actions` (with
  `rankCheckAvailable: true` injected); `rankings-components.test.ts`
  `projects-due-check-rankings-and-cadence` (the flag injected `true`) and
  `rank-check-hidden-until-cleared` (the shipped flag: no Check rankings button, no "Due", no cadence
  section in Settings, no "Check rankings now" in the palette; Capture now still there).
- **Scenario: project workspace** — Tests in `apps/desktop/src/main/changes/__tests__/workspace.test.ts`:
  `site-domain-normalized` (scheme, path, case, IDN, private hosts refused),
  `competitors-capped-and-unique`, `tags-normalized-and-capped`, `bulk-add-lines-and-combinations`
  (devices × locales; per-line outcomes; stops at the cap with `limit`),
  `bulk-add-uses-the-phase-6-path` (each through `searchUrlFor` + `searchParamsForUrl`; no network),
  `favorite-and-sort`, `unfiled-refuses-workspace-fields`, `workspace-never-rejects`; the values:
  `projects-spec.test.ts` `projects-workspace-values`; the run scope: `capture-run.test.ts`
  `run-scope-searches-skips-pages`.
- **Scenario: router** — Tests in `packages/ipc-contract/src/__tests__/projects-router.test.ts`:
  `every-projects-procedure-enforces-sender` (and fail-closed), `projects-inputs-are-validated`,
  `projects-procedures-call-service`, `projects-answers-are-checked`.
- **Scenario: the sheet's helpers and palette** — Tests in
  `apps/desktop/src/renderer/__tests__/projects-view.test.ts`: `projects-view-profile-choice`,
  `projects-view-query-form`, `projects-view-page-input`, `projects-view-wording`,
  `projects-view-picked-project`, `projects-view-default-capture-project`, `projects-palette-actions`
  (with "Open rankings" and "Compare searches"); Phase 10 Task 7's `projects-view-favorites-and-sort`,
  `projects-view-settings-form` (site and competitors), `projects-view-bulk-add-form`,
  `projects-view-tags`; and the wiring in `rankings-components.test.ts`:
  `projects-settings-view-sets-site-and-competitors`, `projects-settings-unfiled-offers-nothing`,
  `projects-bulk-add-shows-outcomes`,
  `projects-star-sort-and-tags`;
  `use-projects-sheet.test.ts` `projects-and-history-sheets-exclude-each-other`; and
  `palette-all-features.test.ts` `palette-features-register-together`.

## End to end (`apps/desktop/e2e/projects.e2e.ts`, two loopback pages)
- **Scenario: projects-create-and-add-pages** — open the sheet (the page area gives way), create a
  project, add two URLs; a non-web address is refused; opening History closes it, and opening it
  closes History; Esc closes it.
- **Scenario: projects-capture-now** — Capture now with screenshots: both targets captured with their
  screenshots, the run's tab closes, the tab in front before is again, and the Changes panel of one of
  the pages starts its picker on the project and shows its version.
- **Scenario: projects-delete-purges** — Cancel in main's dialog keeps it; confirmed, the project, its
  captures and its screenshot files are gone, and the Changes panel shows no captures.
- **Scenario: projects-bulk-add-with-tags** — in `apps/desktop/e2e/rankings.e2e.ts` (`rankings.feature.md`,
  End to end): Bulk add with three lines × two devices and a tag makes six tagged saved searches, the
  Rankings tag filter shows only them, and nothing is requested.
- **Scenario: saved-search-is-named-one-way** — the sheet's list, its form, its toast, the run refusal
  `no-targets` and the delete dialog all say "saved search" (`SAVED_SEARCH_TEXT`); "query" is only the text field's
  word and Bulk add's lines.

## Compact Projects Sheet

- **Scenario: projects-compact-first-visit** — On the first visit from
  Changes with Unfiled selected, show the Project list and New project
  field just as on the first visit from the Chrome Row. Keep Unfiled
  selected. A later visit to the same project, a named project or a
  specific view starts on the project with the list collapsed. The
  Project list button still opens the list for creation or switching.

- **Scenario: projects-compact-switch** — At a sheet width of 640 px or
  less, give the list and current project one scrolling column. Show a
  Project list disclosure so a long list need not compete with the active
  project. Offer creation on a first visit. Selecting or creating a
  project closes the list and leaves focus on the disclosure. Reopening
  the list keeps its draft and the current Project Settings or other
  view. Opening to add a page shows the list. The four tabs fit on one
  row at the minimum supported Page Sheet width, with the whole active
  tab in view. Wide sheets retain both columns and the existing focus rules.
  Narrowing while editing in the list keeps it expanded and focused.
  After moving from the wide list into the current project, narrowing
  keeps that project in view with the list closed. Preserve its draft.
  If widening hides the focused Project list disclosure, move focus to
  the current project in the newly visible list, or its creation field
  if nothing is selected.

- **Scenario: projects-list-request-focus** — A request to show a project
  or one of its views can collapse the compact Project list. If the list
  held focus, return it to its disclosure so Escape still closes the
  Projects Sheet. Otherwise leave focus where the user moved it. Never
  focus the disclosure when both columns fit side by side.

- **Scenario: projects-compact-view-change** — With the list expanded
  above the project, selecting a tab by pointer or keyboard brings the
  start of that view into the same scroll area. At 664 × 540 the active
  tab and the first controls below it are fully visible together. Keep
  focus on the selected tab, the disclosure open and the creation draft
  intact. Do not move the view again when data arrives. The no-site
  notice in Rankings names Project Settings, with a button at least 24 px
  high. Activating it still focuses the field for the site's domain.

- **projects-create-and-add-pages** — Add tags and Edit tags have a
  target at least 24 px tall on the page and search rows. The visible
  action starts its accessible name. Saving tags returns focus to the
  same row's Edit tags button, which stays reachable without a pointer.
  A stacked page with a single line of capture and tag information fits
  within 64 px at default text size. The tags action starts at or below
  the bottom edge of the page and Remove buttons.
