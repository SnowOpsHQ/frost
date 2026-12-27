# Feature: SEO devtools drawer

Spec: `specs/devtools.spec.ts` (`DEVTOOLS_TOGGLE_SHORTCUT`, `DEVTOOLS_STORAGE_KEYS`,
`DEVTOOLS_HEIGHT`, `DEVTOOLS_TABS`, `NETWORK_LIMITS`, `NETWORK_TYPE_OF`, `CRAWLABLE_TYPES`,
`SECRET_HEADERS`, `REQUEST_HEADER_ALLOWLIST`, `RESPONSE_HEADER_KEEP`, `REDIRECT_KEY_HEADERS`,
`CONSOLE_LIMITS`, `COOKIE_LIMITS`, `CLEAR_SITE_DATA`, `ISSUE_SORT_KEYS`; Phase 11 Task 4:
`NETWORK_EXPORT_FORMATS`, `NETWORK_EXPORT_RESULTS`, `NETWORK_CSV_COLUMNS`, `HAR_NO_BODY_COMMENT`,
`EXPORT_URLS_REDACTED_NOTE`, `EXPORT_URL_PLACES`, `EXPORT_REDACTED_QUERY_PARAMS`,
`EXPORT_REDACT_NAME_FRAGMENTS`, `EXPORT_REDACT_VALUE_PATTERNS`, `REDACTED_VALUE`, `HAR_CREATOR`,
`DEVTOOLS_STORAGE_WORLD_ID`, `WEB_STORAGE_AREAS`, `WEB_STORAGE_LIMITS`, `STORAGE_USAGE_NOTE`),
`specs/devtools.schema.ts` (the `devtools.*` inputs, `RobotsVerdictJobSchema`,
`WebStorageKeysAnswerSchema`, `WebStorageValueAnswerSchema`, `HarLogSchema`) and
`specs/browser.spec.ts` (`BrowserState.devtoolsToggleSeq`). Phase 2.5 Task 5, Phase 11 Task 4. Each
line maps to one named test.

## Decisions
- **A band under the page area.** The tab's view is a native `WebContentsView` drawn above the
  chrome's DOM, so the drawer, like the palette's sheet, takes a band of the chrome: a row under the
  workspace (the page column and the SEO sidebar, since the Batch B integration; a floating sheet
  `WORKSPACE_GAP` under the workspace row since the workspace's layout, `workspace-layout.feature.md`,
  the gap counted in the page's minimum; the page area ends the page sheet's `--space-1` inset above
  the sheet's foot, so one gap plus that inset above the drawer), so the page area above it shrinks, and the chrome reports the smaller area through the existing
  `browser.setPageBounds`. Its height is set by an SVG strut's `height` attribute (never `style=`:
  strict CSP), clamped to `DEVTOOLS_HEIGHT` in the chrome and by `max-height` in the CSS. It is
  resized by dragging its top edge (a `separator`, also Arrow / Page Up and Down). Open, height and
  the last tab are kept per window in the chrome's `localStorage` (`DEVTOOLS_STORAGE_KEYS`).
- **Toggling is main's, the state is the chrome's.** `Mod+Shift+D` is reserved in
  `before-input-event` of every tab and of the chrome (consumed, so a page can neither see nor
  block it); View › SEO Devtools has it as its accelerator; the palette has "Toggle SEO devtools"
  and one "Show devtools: …" action per tab; the status bar has a switch for it
  (`browser-chrome.feature.md`, The status bar). Main bumps `devtoolsToggleSeq`; the chrome toggles.
- **Never edits a page; one read-only script** (Phase 11 Task 4, under its security review). The
  drawer never edits a page's DOM. It runs one script only: the read-only web storage reader, in its
  own isolated world `DEVTOOLS_STORAGE_WORLD_ID` (`1_700`), in the top frame, only when the Storage
  tab is opened or refreshed and for a Reveal, and, while a key is revealed, for each Storage answer
  (reading that key alone); one script at a time per tab (`WEB_STORAGE_LIMITS`). The one write to the page's
  data is "Clear this site's data", which main confirms in its own dialog (Cancel is the default);
  the one file is the network export, which main writes where the user chose in its own save dialog.
- **Data only through `devtools.*`.** Every procedure is `enforceSender`-first and Zod-validated:
  `watch` (a long-poll on the tab's devtools version), `network`, `requestHeaders`, `redirects`,
  `console`, `storage`, `revealCookie`, `clearSiteData`, `setOpen`, `setPreserveLog`, and (Phase 11)
  `exportNetwork` and `revealStorageItem`. A combined
  state long-poll was rejected: the network log is large, so the chrome waits on a small version and
  fetches only the tab it shows (no sooner than `DEVTOOLS_REFRESH_MIN_MS` apart). They serve only
  the active tab (`DEVTOOLS_TAB_SCOPE`): any other id answers `no-tab`.
- **A light list, headers on demand** (review). `devtools.network` answers rows without headers,
  only those changed since the chrome's cursor (`since`), at most `maxRowsPerAnswer` at a time, with
  the keys removed since; the chrome merges them. A row's headers come from `devtools.requestHeaders`
  when the user opens it. A watch evicted by a newer one answers `DEVTOOLS_WATCH_EVICTED`; the
  chrome backs off (`DEVTOOLS_WATCH_BACKOFF_MS`) after any answer without news.
- **Bounded in bytes** (review). Beside the row caps, a tab's log keeps at most `tabBudgetBytes`
  and all logs together `globalBudgetBytes` (2 bytes per kept UTF-16 unit, plus per-entry and
  per-header overheads); what does not fit is not kept and is counted (`overBudget`), and the Network
  tab says so. A response keeps at most `maxHeadersPerMessage` (16) headers.
- **Reset on commit** (review). The network log, the console and the Reveals reset when a
  main-frame navigation commits another document (`did-navigate`), not when one starts: a `204`, a
  download or a cancelled navigation wipes nothing. The committing request's entries (and what was
  sent after its response started) move into the new document. Each Reveal is stamped with the
  committed document it was asked in; a stale stamp shows nothing.
- **Recording: always on, small while closed** (`NETWORK_LIMITS`). The recorder is a subscriber of
  the browse session's one `webRequest` owner (`browser/web-request.ts`, `observeRequests`), with
  observers only (`onSendHeaders`, `onBeforeRedirect`, `onResponseStarted`, `onCompleted`,
  `onErrorOccurred`; no blocking listener, so no request waits for main). With the drawer open in
  any window (`devtools.setOpen`) each document keeps its first 2,000 requests; with it closed
  everywhere a tab keeps a ring of the newest 100 plus its main-frame request, so opening the drawer
  after a load still shows the document and the latest requests, and says how many it let go.
  Rejected: recording only while open (the load that made you open the drawer would be lost) and a
  full log for every tab (memory for nothing).
- **Secrets never stored.** `SECRET_HEADERS` (`Authorization`, `Proxy-Authorization`, `Cookie`,
  `Set-Cookie`) are kept only as `MASKED_VALUE`, with no Reveal; other headers are allowlisted
  (`REQUEST_HEADER_ALLOWLIST`, `RESPONSE_HEADER_KEEP`), the rest only counted. Bodies are never read
  (`uploadData` is ignored and no response body is reachable from these observers).
- **robots.txt verdicts in the worker.** For the page's own origin, crawlable types only
  (`CRAWLABLE_TYPES`), from the robots.txt fetcher's cache (the file the audit read; fetched through
  it if the cache has none), matched for Googlebot in the analysis worker (`kind: 'robots'` jobs, at
  most `ROBOTS_VERDICT_BATCH` URLs, under its timeout), never on main's thread.
- **Redirects from the response recorder.** The trace is Phase 2's committed main-frame response
  (`seo/responses.ts`): hops, statuses and the final status, with each hop's
  `REDIRECT_KEY_HEADERS` from the drawer's own recorder where it saw them.
- **Console as inert text.** `console-message` events of the current document, deduplicated by
  level, text, source and line with a count, capped (`CONSOLE_LIMITS`).
- **Cookies masked; Reveal per cookie, per document.** Main keeps which cookies were revealed for
  the tab, stamped with its committed document, and forgets that on its next committed cross-document
  navigation, on Clear this site's data and when the tab closes; `devtools.storage` answers `value: null` for every other cookie. Storage usage
  and quota come from the web storage reader's `navigator.storage.estimate()` (`STORAGE_USAGE_NOTE`).
- **Network export: HAR or CSV, written by main, URLs redacted best effort** (Phase 11 Decision 5).
  The chrome sends only the tab and the format (`ExportNetworkInputSchema`); the active tab only.
  Main builds the file from its log as kept (rows and headers as stored, secret headers `•••`),
  asks where in its own save dialog (`NETWORK_EXPORT_DIALOG`), parented to the window that asked
  (the IPC sender's; none or closed: app-modal), and writes it with mode 0600 (narrowed after the
  write when the file existed; not on Windows; a failed narrowing never fails the save), as Export
  Diagnostics does; Cancel writes nothing.
  One export at a time: another asked while the dialog is open answers `cancelled` (no second
  dialog).
  Never a body: each HAR entry has `bodySize: -1`, `content.size: -1`, no `content.text`, and
  `HAR_NO_BODY_COMMENT`. One function, `redactExportUrl` (`main/devtools/url-redact.ts`), runs over
  every URL the file carries (`EXPORT_URL_PLACES`): it drops user info and the fragment; it writes
  `REDACTED_VALUE` for a parameter named on `EXPORT_REDACTED_QUERY_PARAMS` or containing an
  `EXPORT_REDACT_NAME_FRAGMENTS` part (compared without trailing `[…]` and by each bracket's content),
  whatever the value's length, for any value that after percent-decoding matches
  `EXPORT_REDACT_VALUE_PATTERNS` (email, long opaque run, JWT), and for a value whose nested
  parameters (`next=/cb?token=…`, encoded or not) include a sensitive one. It is a
  heuristic (a secret under an unknown name or in a path stays), so frost never says the file holds
  no secret: the HAR `log.comment`, the CSV's first line and the Export menu say
  `EXPORT_URLS_REDACTED_NOTE`, and the menu adds `EXPORT_REDACTION_HINT`. CSV cells go through the
  formula guard (`csvCell`). *Rejected:* reading bodies through the CDP `Network` domain; exporting
  URLs as recorded with only a disclosure; redacting path segments.
- **HAR without bodies (Open question 5).** HAR 1.2 allows `-1` for a size that is unknown
  (`headersSize`, `bodySize`) and leaves `content.text` optional, so a body-less entry is valid HAR;
  the export is checked against `HarLogSchema` (`har-matches-har-log-schema`). Importing a file into
  a browser's devtools or a HAR viewer was not tried in this task's environment; a viewer may show
  such entries with an empty response body.
- **Web storage: keys and sizes, one value on Reveal** (Phase 11 Decision 6). The reader runs in
  `DEVTOOLS_STORAGE_WORLD_ID`, top frame only, when the Storage tab opens or Refresh is pressed
  (`readWebStorage`). By default it answers key names (capped) and value sizes only, per area, and
  the browser's usage estimate; a value crosses into main only for the one key the user reveals (a
  second call reading that key alone), stamped with the tab's committed document like a cookie
  Reveal, and is never kept: each Storage answer reads it again. Main keeps the last read's keys and
  sizes for the tab's current document, never a value. One script at a time per tab: a read in flight
  is shared by the requests made meanwhile, and one overtaken by a commit or a clear saves nothing.
  Every answer is validated
  (`WebStorageKeysAnswerSchema`, `WebStorageValueAnswerSchema`) and capped; a page's own getters or
  `Proxy` on `localStorage` live in its main world, out of the isolated world's reach, but the
  answers are still treated as untrusted. A timeout, an opaque origin or a refused storage answers
  `unavailable` with its reason. Read-only: no edit or delete ("Clear this site's data" exists).
  *Rejected:* CDP `DOMStorage` (an observing domain); returning every value for main to mask;
  editing values.
- **Issues from the shown audit.** The chrome's own audit (the sidebar's), every finding in one
  table sortable by severity, rule and category; the details pane's button opens the SEO sidebar on the
  most specific panel after Overview that covers the finding's category (the one with the fewest
  categories; `ISSUE_FALLBACK_PANEL` otherwise). The Category column and its sort header name a category by
  its label (`SEO_CATEGORY_LABELS` of `specs/seo-rules.spec.ts`: `Meta description`, `Page speed`), never by
  its id (`meta-description`, `performance`); an id with no label shows as it is.

## The five tabs' layout (surface polish, row 12 of `docs/plans/surface-polish.md`)
Picks: Network B, Console B, Issues C, Storage C, Redirects B. Every rule is in `devtools.css`.
- **One header, one toolbar.** The header (the tabs, "Read-only", Close) is the same for every tab.
  Under it each tab has one toolbar row of one height, so changing tab never moves the content: what
  the tab says or filters by on the left, a count or a result after it, the actions at the right edge.
  Issues C was drawn without a toolbar; it takes the shared one, with Console's counted chips.
- **One document at a time.** What Storage shows is stamped with the document (`documentSeq`) it was asked
  for, and its path (cookies are answered by path), and never drawn for another: after a navigation the tab says "Loading…" until the new document
  answers, and that its storage couldn't be read (with Try again) when that call fails. Redirects is stamped
  with the URL shown (its fragment left out), so a route change in place (`pushState`) asks again and never
  shows the old URL's answer. The other tabs, and Redirects at the same URL, keep their rows until the next
  answer, so they never blink (Network may keep them anyway, Preserve log). A result said in passing ("Saved.",
  "This site's data was cleared.") is said only while the tab and document it was asked for are shown.
- **One load at a time.** A tab has one load in flight per document. Updates meanwhile neither drop it nor
  start another: they become one more load after it, so a busy page never starves a slow answer and the last
  update is always followed by a load. Another document (or tab) drops the load in flight and starts its own.
- **One table.** Text starts on one left edge. The first column says the status or severity in words
  beside its mark (`StatusMark`, or the level's glyph), never by colour alone. Columns have fixed
  widths; in a drawer too narrow for them the table scrolls sideways inside its own frame.
- **Details beside the list.** Network, Issues and Redirects open the selected row in the same pane.
- **Network.** Type is a group of counted chips (`ChipGroup`): All, then each type the log holds (and
  the chosen one, though it has none left), counted over the whole log. "Failed" and "Third-party" are
  toggles beside them; Preserve log and Export… stand at the right edge. When the chips can't fit beside
  those (a log of every type at the default window), one select with the same types and counts takes their
  place, so the toolbar is always one row. The count is said only while a filter narrows the list ("2 of 40
  requests"), in a place kept for it. A request still pending has the unchecked mark, whatever its status. A row is status, name, type, size, time, robots.txt and
  waterfall. The name is the path, its last part in full weight and the last to be cut; it starts with
  the host when that is not the page's own, and with the method when that is not GET. "Third-party" and
  "Cached" stand after the name, where they had columns of their own; the method is also in the details.
- **Console.** Counted chips: All, Error, Warning, Info, Debug (distinct messages). A table: the level in
  words, the times it was logged, the message in full, its source. Errors come first, then warnings,
  info and debug; within a level the page's order.
- **Issues.** The list is severity, issue, category, rule; severity, category and rule still sort. The
  selected issue's evidence is in the pane, one fact per line and never cut, then its category and rule,
  then a button naming the SEO Panel it opens. An empty list says "every check passed" only when every check ran on
  the whole page (`auditCoverage`). The worst issue is selected until the user picks one, so
  the pane is never blank; a pick is of the tab's document and ends with it. The pane's Previous and Next buttons, and Up and Down in the list, step
  through the issues as listed (the buttons from the selected issue, the keys from the focused row); the pane says the position ("1 of 10"). At an end the button is
  `aria-disabled`, so it keeps the focus.
- **Storage.** The site and one answer ("Nothing stored", "2 cookies, 3 keys") lead; Refresh and Clear
  this site's data stand at the right edge. "Nothing stored" is said only when all three kinds were read
  and are empty. Cookies, Local storage and Session storage stand side by side, each under its own
  heading and count and scrolling by itself. HttpOnly, Secure and SameSite share the Flags column. A
  revealed value wraps, so all of it is read. In a short drawer everything under the toolbar, the footnote
  too, scrolls as one.
- **Redirects.** A tag (Direct or Redirected) and a sentence give the answer. One row per response: status,
  URL, step (Redirect or Final page), `cache-control` and `x-robots-tag`; a header the response lacked
  says "Not sent", one the drawer never recorded "Not recorded". Opening a row shows the whole URL, where
  it redirected and every key header kept. When no response was recorded (`source` `navigation` or
  `in-page`) there is no tag: the sentence says redirects aren't known, the headers read "Not recorded", and
  a status that is known stays.
- **Narrow** (`DEVTOOLS_NARROW_BELOW`). Under that width Network's type chips give way to one select with
  the same types and counts, and Storage's three kinds stack and scroll together.
  Near the minimum window the count drops the word "requests" and the search field narrows, so the toolbar
  stays one row; only an export's result ("Saved.") may take a second one there.
- **As fast as before.** Nothing here is virtualised (the logs are capped: `NETWORK_LIMITS`,
  `CONSOLE_LIMITS`). A Network row is drawn again only when its own request, bar or selection changes.
- *Not taken:* one switch for the three kinds of storage; a details pane for Network that is always open.

## Request observers (`main/browser/__tests__/web-request-requests.test.ts`)
- **Scenario: request-observers-share-the-session-listeners** — `observeRequests` installs one
  listener per event (`onSendHeaders`, `onBeforeRedirect`, `onResponseStarted`, `onCompleted`,
  `onErrorOccurred`) for every resource type, re-installing the main-frame ones; main-frame
  observers still see only `mainFrame` events; no blocking listener is registered; one observer
  throwing never keeps an event from the others.

## Network log (`main/devtools/__tests__/network-log.test.ts`)
- **Scenario: devtools-masks-secrets** — `Authorization`, `Proxy-Authorization`, `Cookie` and
  `Set-Cookie` are stored only as `MASKED_VALUE` (any case, any value); nothing in the log holds
  their values; `uploadData` and any body-like field of the events are never kept.
- **Scenario: network-headers-allowlisted** — only allowlisted request and response headers keep a
  value (cut to `maxHeaderValueChars`, at most `maxHeadersPerMessage`); the others are counted.
- **Scenario: network-entry-fields** — method, URL cut to `maxUrlChars`, type (`NETWORK_TYPE_OF`),
  status, `Content-Length` size, start and duration, cache flag, redirect target, failure text.
- **Scenario: network-third-party-flag** — a request to another registrable domain than the page's
  is third-party; a subdomain of the page's is not.
- **Scenario: network-log-caps-per-document** — with the drawer open a document keeps its first
  `maxPerDocument` requests and counts the rest.
- **Scenario: network-log-ring-while-closed** — with the drawer closed a tab keeps the newest
  `closedRingSize` requests plus its main-frame request, counting the ones let go.
- **Scenario: network-log-resets-on-commit** — a committed cross-document navigation starts a new
  log, keeping the committing request (and its hops) and what was sent after its response started;
  late events of the old document's requests are not listed.
- **Scenario: network-log-survives-uncommitted-navigation** — a main-frame request that never
  commits (a `204`) leaves the log, and the console, as they were.
- **Scenario: network-log-byte-budgets** — a tab keeps at most `tabBudgetBytes` and all tabs
  `globalBudgetBytes`; requests that do not fit are counted (`overBudget.entries`, `bytes`), headers
  that do not fit are left off (`headersDropped`), and removed entries give their bytes back.
- **Scenario: network-log-hostile-server-bounded** — 2,000 requests, each with long URLs and 32
  long `link` headers (a 98 MB log before the fix), stay within the tab budget, rows and headers
  together.
- **Scenario: network-rows-incremental** — rows carry no headers; a cursor answers only the rows
  changed since and the keys removed since; a cursor from before a reset (or too old) gets a full
  answer, as does any cursor from before the tab's log started over (Clear Browsing Data, the tab
  forgotten or let go past `maxTrackedTabs`), also once new requests are in it; answers are paged at
  `maxRowsPerAnswer`.
- **Scenario: network-headers-on-demand** — one row's headers, masked as stored; `gone` for an
  unknown key.
- **Scenario: network-preserve-log** — with "Preserve log" on for a tab, earlier documents stay (at
  most `maxPreserved`, oldest first out); other tabs are unaffected; it is per tab and session-only.
- **Scenario: network-log-tabs-bounded** — at most `maxTrackedTabs` tabs are recorded; a destroyed
  tab's log is forgotten.

## Robots verdicts (`main/devtools/__tests__/robots-verdicts.test.ts`)
- **Scenario: robots-verdicts-in-worker** — the worker job validates its input
  (`RobotsVerdictJobSchema`), decides each URL for Googlebot (blocked / allowed), treats the
  allow-all outcomes as allowed and the unknown ones as unknown, and answers `invalid` for a bad job.
- **Scenario: robots-verdicts-same-origin-crawlable-only** — the service asks the worker only for
  the page origin's crawlable requests, in one batch at a time; others are `not-checked`; without a
  robots.txt answer they are `unknown`.

## Console (`main/devtools/__tests__/console-log.test.ts`)
- **Scenario: console-dedupes-and-caps** — identical messages are one entry with a count; at most
  `maxEntries` distinct entries (later new ones counted); text and source cut to their caps.
- **Scenario: console-resets-on-commit** — a committed cross-document navigation starts over.

## Storage (`main/devtools/__tests__/storage.test.ts`)
- **Scenario: cookies-masked-by-default** — every cookie of the tab's URL is listed (at most
  `maxCookies`) with its name, domain, path, expiry and flags, and `value: null`.
- **Scenario: cookie-reveal-lifecycle** — Reveal answers `true` and the next `storage` shows that
  cookie's value (capped) only; an unknown cookie or a non-web page answers `false`; the tab's next
  committed cross-document navigation, Clear this site's data and closing the tab mask it again.
- **Scenario: cookie-reveal-stamped-with-commit** — a Reveal asked while a navigation is in flight
  (the commit lands while main reads the cookie store) does not show in the new document.
- **Scenario: clear-site-data-confirms** — main asks first; Cancel clears nothing (`cancelled`);
  confirmed, the origin's data is cleared from the tab's own (browse-class) session
  (`CLEAR_SITE_DATA.dataTypes`, that origin only) and reveals are forgotten (`cleared`); a tab
  without a web page is `refused` without asking.
- **Scenario: clear-site-data-one-dialog-per-origin** — while a dialog is up, a request for the same
  session and origin shares its answer and one for another origin, or the same origin on another
  session, answers `busy` (nothing asked, nothing cleared; Phase 12 Task 10a).
- **Scenario: clear-site-data-failure-is-failed** — confirmed, but clearing throws: the answer is
  `failed` (never `cleared`), reveals are forgotten, and the Storage tab says it could not be cleared
  (Phase 12 Task 10a).

## URL redaction (`main/devtools/__tests__/url-redact.test.ts`, pure)
- **Scenario: denylisted-names** — every `EXPORT_REDACTED_QUERY_PARAMS` name has its value replaced
  by `REDACTED_VALUE`, in any case and percent-encoded.
- **Scenario: short-values-under-sensitive-names** — `csrf=ab12`, `nonce=7`, `access_key=x` are
  redacted whatever the value's length.
- **Scenario: name-fragments** — `x-api-key`, `client_secret` (an `EXPORT_REDACT_NAME_FRAGMENTS`
  part) are redacted.
- **Scenario: fragment-dropped** — `#access_token=…` never leaves.
- **Scenario: user-info-dropped** — `user:password@` never leaves.
- **Scenario: percent-encoded-email-redacted** — `a%40b.example` (and double-encoded) is redacted
  under any name.
- **Scenario: email-inside-longer-value** — an email inside a longer value is redacted.
- **Scenario: long-opaque-and-jwt-values** — a 32-character hex or base64 run and a JWT-shaped value
  are redacted; a 31-character run is kept.
- **Scenario: nested-url-params-redacted** — `?next=/cb?token=abc`, `?next=%2Fcb%3Fcode%3Dabc%26state%3Dxyz`
  and `?a=1?token=abc` are redacted whole; nested ordinary parameters are kept.
- **Scenario: bracketed-and-session-names** — `token[]`, `token%5B%5D`, `data[sid]` and the session
  and password names (`pwd`, `pw`, `phpsessid`, `jsessionid`, `sessid`, the `sess` fragment) are
  redacted.
- **Scenario: ordinary-params-kept** — `q`, `page`, `utm_source` keep their values; unreadable URLs
  answer `REDACTED_VALUE`.
- **Scenario: path-secrets-not-claimed** — a token in a path segment is kept (the documented gap),
  which is why the file never claims to hold no secret.

## Network export (`main/devtools/__tests__/network-export.test.ts`)
- **Scenario: har-has-no-bodies-and-says-so** — every entry has `bodySize: -1`, `content.size: -1`,
  no `text`, `HAR_NO_BODY_COMMENT`; `log.comment` says bodies are never recorded.
- **Scenario: har-masks-secret-headers** — `SECRET_HEADERS` appear only as `MASKED_VALUE`.
- **Scenario: har-redacts-sensitive-query-params** — `request.url` is redacted.
- **Scenario: har-querystring-array-redacted** — `request.queryString` restates only redacted values.
- **Scenario: har-redirect-url-redacted** — `response.redirectURL` is redacted.
- **Scenario: har-redacts-referer-and-location-headers** — those header values are redacted.
- **Scenario: har-redacts-link-header-urls** — each `<…>` URL of a `link` value is redacted, an
  unclosed one too.
- **Scenario: har-page-url-redacted** — `pages[].title` is redacted.
- **Scenario: csv-redacts-sensitive-query-params** — the CSV's URL and Redirect to are redacted.
- **Scenario: export-says-best-effort-redaction** — the HAR `log.comment` and the CSV's first line
  say `EXPORT_URLS_REDACTED_NOTE` and never claim the file holds no secret.
- **Scenario: har-matches-har-log-schema** — a log with every state (pending, done, redirected,
  failed, preserved documents) is valid `HarLogSchema`.
- **Scenario: har-comment-counts-dropped** — `log.comment` states `dropped`, `notKept` and
  `overBudget`.
- **Scenario: csv-formula-guard** — a cell starting with `=`, `+`, `-`, `@` gets a leading `'`.
- **Scenario: export-active-tab-only** — another tab answers `empty`: no dialog, nothing written.
- **Scenario: one-export-dialog-at-a-time** — a second export while main's save dialog is open
  answers `cancelled` without a second dialog; the next one after it asks again.
- **Scenario: cancelled-writes-nothing** — the save dialog cancelled: `cancelled`, nothing written;
  an empty log is `empty` without a dialog; a write error is `failed`.
- **Scenario: network-export-dialog-parented-to-the-sender-window** (`site-data.test.ts`) — the
  dialog goes to the sender's window even when another has focus; no, an unknown or a closed window:
  app-modal.
- **Scenario: network-export-file-is-private-even-when-overwritten** (`site-data.test.ts`) — the
  HAR / CSV is mode 0600, also over an existing 0644 file (POSIX only).

## Web storage (`main/devtools/__tests__/web-storage.test.ts`)
- **Scenario: reads-in-storage-world-only** — every script runs with
  `executeJavaScriptInIsolatedWorld(DEVTOOLS_STORAGE_WORLD_ID, …)`, never another world, and the
  world is in `NON_AGENT_WORLD_IDS` (with `1_601` and `1_602`); the script is self-contained and
  read-only (it never calls `setItem`, `removeItem` or `clear`).
- **Scenario: refresh-returns-keys-and-sizes-only** — a read answers each area's keys and value sizes
  with `value: null`, and usage and quota; no answer without `readWebStorage` runs the reader; the
  listing is answered again until the next commit.
- **Scenario: reveal-reads-one-key-and-keeps-nothing** — Reveal of a listed key answers `true`; the
  next answer reads that key alone (a second call) and shows its capped value; nothing of the value
  is held by main (each answer reads it again); an unlisted or cut key answers `false`.
- **Scenario: reveal-stale-after-navigation** — a commit forgets the keys and the reveal; a value
  read that a commit overtakes, or that answers for another origin, is dropped.
- **Scenario: answer-validated-and-capped** — a malformed or over-long answer is `invalid`, never
  shown.
- **Scenario: opaque-origin-unavailable** — the script answers `opaque-origin` for a document whose
  origin is opaque; a refused storage is `denied`.
- **Scenario: script-timeout-unavailable** — no answer within `scriptTimeoutMs` is `timeout`.
- **Scenario: reads-coalesced-per-tab** — requests while a keys read is in flight share it (one
  script); answers asking for a revealed value at once share one read; never two scripts at a time on
  a tab.
- **Scenario: clear-during-read-saves-nothing** — a clear while a keys or value read runs leaves
  nothing listed or shown.
- **Scenario: tab-close-discards-only-its-reads** — closing a tab (`forget`) drops its keys or value
  read in flight; another tab's read in flight still lands.
- **Scenario: reader-runs-with-javascript-off** — the reader does not depend on the page's scripting
  (an isolated world runs with JavaScript off, as the extractor's does).

## Service (`main/devtools/__tests__/service.test.ts`)
- **Scenario: devtools-watch-wakes-on-change** — `watch` answers at once for an older version, else
  on the tab's next change (a request, a console message, a reveal), or with the current version when
  aborted; at most `MAX_PENDING_DEVTOOLS_WATCHES` wait.
- **Scenario: devtools-watch-eviction-marker** — a waiter pushed out by a newer one answers
  `DEVTOOLS_WATCH_EVICTED`, never a version.
- **Scenario: devtools-active-tab-only** — every procedure answers `no-tab` (`watch`: version 0,
  `revealCookie` `false`, `clearSiteData` `refused`) for an open tab that is not the active one.
- **Scenario: devtools-redirect-trace** — the trace is the recorder's committed response: hops with
  status, location and their key headers, the final status and headers; `none` without a response.
- **Scenario: devtools-clear-browsing-data** — Clear Browsing Data (`clear`) forgets every tab's
  requests, console and cookie reveals, and moves the version of each tab that had any on, waking its
  `watch`: an open drawer asks again and the cursor it holds gets a full answer (no rows), also after
  the next requests, so nothing cleared stays on screen.
- **Scenario: devtools-open-switches-capture** — `setOpen` from any live window turns full capture
  on; closing it (or the window going away) turns it off.

## Router (`packages/ipc-contract/src/__tests__/devtools-router.test.ts`)
- **Scenario: devtools-procedures-enforce-sender** — every `devtools.*` procedure (with
  `exportNetwork` and `revealStorageItem`) rejects a foreign sender before validation or the
  service, and fails closed without the service.
- **Scenario: devtools-inputs-validated** — unknown keys, bad ids and over-long values are rejected
  before the service is called.
- **Scenario: devtools-procedures-call-the-service** — each procedure (with `requestHeaders`) passes its input (and, for
  `setOpen`, the sender's window) to the service and answers what it answers; `watch` times out
  with the current version.

## Shortcut, menu, controller
- **Scenario: devtools-shortcut-matches** (`shortcuts` tests) — `Mod+Shift+D` (key-down and key-up)
  is the toggle; `Mod+D`, `Mod+Alt+Shift+D` and the other modifier are not.
- **Scenario: devtools-menu-item** (`menu` tests) — View › SEO Devtools, `CmdOrCtrl+Shift+D`, calls
  `toggleDevtools` on every platform.
- **Scenario: controller-toggles-devtools** (`controller` tests) — the shortcut from a tab or the
  chrome is consumed and bumps `devtoolsToggleSeq` once per key-down; the menu's `toggleDevtools`
  too; nothing without a window.

## Chrome helpers (`renderer/__tests__/devtools-view.test.ts`, `devtools-palette.test.ts`)
- **Scenario: drawer-height-clamped** — the stored height parses or falls back to the default;
  dragging and keys clamp it to `[min, column − pageMinVisible]`, and the resize edge states that
  range (`aria-valuemin`, `aria-valuemax`, `aria-valuenow`). `pageMinVisible` (164px) is the page
  sheet's height, its 40px header, the page frame's 4px lip and the 4px foot inset included: the tab's
  view keeps 116px.
- **Scenario: drawer-leaves-room-for-a-sheet** — opening a Page-Column Sheet temporarily
  reserves `DEVTOOLS_HEIGHT.sheetMinVisible` for the Page Sheet, subject to the drawer's
  minimum. Count both the workspace gap and the drawer's two 1px borders outside the strut.
  Without a sheet, an open Agent Panel uses `agentMinVisible`. With neither, the Command
  Palette, Page Card and Custom Render Field continue to use the normal page minimum.
- **Scenario: drawer-leaves-room-for-the-agent** — the sheet takes priority, then the
  visible Agent Panel. Folding or closing the panel restores the ordinary limit. Opening
  or closing a dock does not change the saved preference.
- **Scenario: drawer-and-sheet-restore-height** — even at 664×540, opening History or Help
  alongside a tall drawer leaves room for actual results. The resize separator announces
  the smaller maximum. Leaving a sheet restores the user's height. An attempt to resize
  past the limit without moving the edge must not replace that preference. A resize that
  moves the edge remains a deliberate change. This also works when the drawer opens second.
- **Scenario: drawer-state-from-storage** — open, height and tab read back from storage, with
  defaults for missing or bad values.
- **Scenario: network-filters** — type, third-party only, failed only (a failure or a status from
  400) and a case-insensitive text search over the URL and method, combined.
- **Scenario: watch-backs-off-without-news** — the chrome's watch loop waits
  `DEVTOOLS_WATCH_BACKOFF_MS` after an evicted, unchanged or failed answer and refreshes at once
  (within `DEVTOOLS_REFRESH_MIN_MS`) after a new version.
- **Scenario: network-rows-merge** — the chrome's merge of an incremental answer: a full answer
  replaces, rows replace by key, removed keys go, the order is by key.
- **Scenario: waterfall-geometry** — each row's bar starts and spans in proportion to the log's
  time range (SVG user units), a pending one runs to the end, a zero span is still visible.
- **Scenario: issues-sorted** — by severity (errors first), rule or category, either direction,
  stable.
- **Scenario: issue-jumps-to-panel** — a finding's category opens the most specific covering panel
  after Overview (`seo-sidebar.spec.ts` `SEO_PANELS`), else `ISSUE_FALLBACK_PANEL`.
- **Scenario: request-name-parts** — a request's name splits into host (only when not the page's), folder
  and last part with its query; a root path, a trailing slash and a URL that is not a web address keep a
  name.
- **Scenario: network-type-counts** — All and each type in the log with its count over the whole log; the
  chosen type stays, at 0, when the log has none left.
- **Scenario: request-status-marks** — a failure is an error, a redirect a warning, a pending request not
  checked (also one whose status is known), anything else a pass.
- **Scenario: console-worst-first** — errors, warnings, info, debug, each in the page's order; counts per
  level.
- **Scenario: storage-answer** — "Nothing stored" only when cookies and both areas were read and are empty;
  otherwise what is known, in numbers.
- **Scenario: cookie-flags** — HttpOnly, Secure and SameSite in one text; an unset SameSite is not named.
- **Scenario: devtools-palette-actions** — "Toggle SEO devtools" and one "Show devtools: …" per tab
  are registered and ask the drawer to toggle or open on that tab.
- **Scenario: devtools-styles-are-its-own** (`devtools-styles` test) — every `.devtools` rule lives in
  the drawer's stylesheet, `devtools.css`, and the drawer's components never use `style=`.

## Panels (`renderer/__tests__/devtools-panels.test.ts`, jsdom)
- **Scenario: devtools-tabs-share-one-toolbar** — each of the five tabs, with data, draws exactly one
  toolbar, first, over its content.
- **Scenario: network-row-reads-status-first** — the columns in order; a third-party, cached POST says so
  in its name; chips and toggles are pressed as chosen; the count shows only while the list is narrowed.
- **Scenario: network-rows-redraw-alone** — when one request changes, only its row is drawn again.
- **Scenario: console-levels-named-and-counted** — level words, times, chips with counts, worst first; a
  level with no message says so.
- **Scenario: issue-details-beside-the-list** — the worst issue is selected at first, whatever the sort;
  Next, Previous and the arrow keys step in the list's order with the position said, and stop at the ends
  keeping the focus; the button names its panel and opens it.
- **Scenario: issue-pick-is-the-documents** — the pick stays when the same document is audited again; another
  document with the same rule starts at its worst issue.
- **Scenario: issue-arrow-keys-start-from-the-focus** — Down on the third row, the first selected, goes to the
  fourth; Previous steps from the selection.
- **Scenario: storage-never-shows-another-document** — a revealed value is gone as soon as the tab has another
  document, before that one answers; a failed answer says so and can be asked again; in the same document a
  failed refetch keeps what was shown.
- **Scenario: other-tabs-keep-their-content-while-the-next-document-answers** — Network, Console and Redirects
  keep their rows until the new answer.
- **Scenario: devtools-loads-are-never-starved** — in Network, Console, Storage and Redirects, updates while a
  load runs start no other and keep its answer; one more load follows them, and nothing after that.
- **Scenario: storage-load-dropped-with-its-document** — a new document's load starts at once and the old one's
  late answer is not shown.
- **Scenario: late-answers-go-with-their-document** — the same in Console and Network, whose drawn rows stay.
- **Scenario: storage-follows-the-path** — a route change in place to another path asks again and shows nothing
  of the old one, a revealed cookie included; a new query or fragment asks nothing.
- **Scenario: results-are-said-of-their-document** — a clear's and an export's result go with the document or tab
  they were asked for, also when they come after it is gone.
- **Scenario: redirects-follow-the-url** — a new URL in the same document asks again and shows nothing of the old
  one, the opened row included; a new fragment asks nothing; a failed answer says so.
- **Scenario: storage-kinds-side-by-side** — three headed, counted kinds; empty, unread and refused
  storage each say so, and the answer claims "Nothing stored" for the first only.
- **Scenario: redirect-rows-and-headers** — status, URL, step and the two headers per response, "Not sent"
  told from "Not recorded"; an opened row shows the other key headers and where it redirected; with no
  recorded response, no tag, no claim about redirects or headers, and the status if it is known.

## End to end (`e2e/devtools.e2e.ts`, loopback)
- **Scenario: drawer-toggles-and-page-shrinks** — the shortcut, the menu item, the palette and the
  close button toggle the drawer; while open the tab's view ends where the drawer's band starts (and
  moves with a keyboard resize), and the open state is stored; closed, the view has its height back.
- **Scenario: network-lists-requests-and-filters** — the page's document, script, stylesheet and
  image requests are listed with status and type; the type, third-party and failed filters and the
  search narrow the list; robots.txt marks a disallowed script as blocked.
- **Scenario: network-masks-authorization** — a request sent with an `Authorization` header shows
  it as `•••`, and the secret appears nowhere in the chrome.
- **Scenario: network-log-survives-uncommitted-navigation** (e2e) — navigating to a `204` keeps the
  page, its network log and its console.
- **Scenario: redirects-show-the-chain** — a 301 → 302 → 200 chain lists both hops with their
  status and `Location`, then the final 200; a `pushState` after it shows the new URL, not recorded.
- **Scenario: console-dedupes-messages** — the same message logged three times is one row, 3 times; the
  warning stands above it.
- **Scenario: cookies-masked-reveal-resets** — cookies are listed with masked values; Reveal shows
  one; a navigation masks it again.
- **Scenario: clear-site-data-asks** — with main's dialog answering Cancel the cookies stay; with
  OK they are gone.
- **Scenario: issues-show-category-labels** — each row's Category reads as `SEO_CATEGORY_LABELS` says (an
  unknown id as itself), while the row keeps the id for sorting and for the panel it opens.
- **Scenario: issues-jump-to-panel** — an issue's details name its panel and open the SEO sidebar on it.
- **Scenario: devtools-fits-narrow-and-default** — with real rows at the default window and at the minimum
  one, every tab's toolbar is one row of the same height, nothing is wider than the drawer (a table
  scrolls in its frame), and Network's types are chips in the first and a select in the second.
- **Scenario: network-toolbar-one-row-with-every-type** — with a request of every type the log can hold, the
  toolbar is one row at the default, a wide and the minimum window, the list narrowed or not (at the minimum
  also with a full log's numbers): chips where they
  fit, else the select, and nothing in it cut.
- **Scenario: devtools-usable-at-its-shortest** — at `DEVTOOLS_HEIGHT.min`, at the default and the minimum
  window: Network, Redirects and Issues show their head and a whole row, and the export menu's note is
  read to its end by scrolling the menu; Storage scrolls as one, and its first
  cookie, last key and footnote can all be scrolled into view.
- **Scenario: devtools-shortcut-not-swallowed** — a page that cancels every key still cannot keep
  `Mod+Shift+D` from toggling the drawer, and never sees it.
- **Scenario: network-export-har-without-bodies-and-redacted** — with main's save dialog stubbed,
  Export HAR writes a file that matches `HarLogSchema`, has no body, says
  `EXPORT_URLS_REDACTED_NOTE`, and holds no sensitive query value, fragment or email the page sent;
  the menu shows the note and the hint.
- **Scenario: storage-shows-local-and-session-keys-masked** — the Storage tab lists the page's local
  and session keys with sizes and masked values (no value in the chrome); Reveal shows one; a
  navigation masks it again.

## Resizing and returning to the page

- **Scenario: drawer-resize-keeps-up** — A drag changes the visible height
  and accessible range as it moves. Save the result once when the pointer
  is released, cancelled or lost. Do not rebuild the selected tab for
  every movement. Resizing the window reclamps the range without replacing
  the preferred height. Both keys and drags start at the visible height.
- **Scenario: drawer-interrupted-drag** — Closing with the menu before
  releasing the pointer saves the last height once. Reopening while still
  holding the button does not resume the drag. A menu close from inside
  the SEO Devtools Drawer returns focus to SEO Devtools in the Status Bar.
  Preserve focus elsewhere when the drawer was in the background.
- **Scenario: drawer-release-without-capture** — If pointer capture fails,
  allow movement over the separator and stop when the primary button is
  up, even if its release happened elsewhere. Release any remaining capture.
  Losing capture again or releasing the pointer must not change the result.
  With no capture, accept a release or cancellation elsewhere in the
  window. A window blur or the next primary press also ends a stale drag.
  Keep the last shown height. The new pointer can resize immediately.
- **Scenario: drawer-navigation-and-return** — In the SEO Devtools Drawer
  tablist, Home and End select and focus the first and last tabs. Closing
  from its Close button returns focus to SEO Devtools in the Status Bar.
- **Scenario: console-message-count** — One Console message reads “1 message”.
  Distinct and dropped counts keep their existing meanings. The single-message
  and long-log test pages must emit only their scripted entries, even with
  Electron security warnings enabled. Count every row the Console receives.

### Network recording between views

- **devtools-version-without-listeners** — Request and console events
  still advance the per-tab version while the SEO Devtools Drawer is
  closed. When no watch is pending, they do not look a tab up from the
  WebContents ID. A late reader sees all the changes and an active watch
  still wakes on its own tab.
- **network-log-shrinks-a-full-ring-once** — The first request after
  closing a full log trims to the newest `closedRingSize` unpinned
  requests in the current document. Keep every pinned redirect hop
  and previous documents kept by Preserve log. Do not build a filtered
  list for each row discarded. Incremental removals stay oldest first,
  and the byte budget and count agree with the retained requests.
- **network-batches-parse-only-what-they-need** — Reading a snapshot
  parses each returned URL once and shares the parsed page URL within
  that response. Preserve log still uses each request's own document.
  Third-party remains a domain comparison, while a robots.txt verdict
  requires an exact HTTP(S) origin. The worker queue stops at the first
  `ROBOTS_VERDICT_BATCH` eligible entries, continuing on subsequent
  reads. No extra URL objects are retained between reads.

### Following a Network request

- **network-details-and-filter-recovery** — Filtering out the selected
  request hides its details. Show which filters resulted in an empty list
  through the active controls and a no-match message. A single Clear
  filters action resets type, failed, third-party and text together. Focus
  returns to Filter requests. Restore the selection only if its request
  is still present. Preserve log is independent of filters.
- **network-keyboard-details** — Tab from the expanded request goes to
  its named, scrollable details. Shift+Tab there returns to the request.
  Escape within the details or Close request details closes only that
  pane and returns to the request, leaving the drawer and filters intact.
- **network-long-log** — 512 local fetches retain all their buttons
  and seven aligned columns, including at the bottom of the list.
  Keep every row in the native table with the headers sticky and no
  lost keyboard focus. All request buttons and cells must remain in
  Chromium's accessibility tree, even far outside the viewport.
  Use the same fixed column widths in the header, in each group of
  table rows and in the short list left after filtering to one name.
  Clearing the filter restores the groups without setting up a separate
  grid for every request. Long paths cannot shift the next columns.
  Check with a narrow window as well as the starting width.
- **network-filter-keeps-identical-results** — When filtering keeps
  every entry, keep the same array to reuse the waterfall and rows.
- **network-type-controls-stay-put** — Updating a request's status or
  replacing one tabular count with another of the same length does not
  toggle the measurement mode for the type chips again. A new type or a
  count that needs another digit is measured. Width changes still use
  the existing resize observer.
- **network-move-through-requests** — Down from Filter requests focuses
  the first result. Up from there returns to the filter. Up, Down, Home
  and End on names move focus across the filtered requests, including
  across row groups, without changing the open headers. Enter chooses a
  request. Modified keys and text composition remain the input's.
- **network-request-targets** — Give each request name at least a
  24 by 24 CSS pixel target, including short paths and names beside
  a Third-party note. Keep the text aligned with the other cells and
  the one-line rows compact, including when the details pane is open.
  Show the whole focus ring and keep neighbouring targets separate.

### Issues keyboard navigation

- **issue-sort-stays-visible** (Electron) — With the details open at the
  minimum window width, Tab and Shift+Tab through Severity, Category and
  Rule and back to the issue rows. Each focused button must fit across
  the visible part of the list, even when only its edge was visible.
  Scrolling the header into view leaves the selected issue unchanged.
