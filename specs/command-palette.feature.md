# Feature: Command palette

Spec: `specs/command-palette.spec.ts` (`COMMAND_PALETTE_SHORTCUT`, `PALETTE_RETURN_FOCUS`,
`PALETTE_SHEET_HEIGHT`, `PALETTE_GROUPS`, the recent list, `COPY_VALUE_KEYS`, `OPEN_IN_TEMPLATES`,
`SITE_FILES`, the registration API), `specs/command-palette.schema.ts` (`SeoCopyValueInputSchema`,
`PageCommandInputSchema`), `specs/tabs.spec.ts` (`RESERVED_TAB_SHORTCUTS['command-palette']`) and
`specs/browser.spec.ts` (`BrowserState.commandPalette`). Phase 2.5 Task 4. Each line maps to one
named test.

## Decisions
- **Opening is main's.** Mod+K is a reserved tab shortcut: every tab's and the chrome's
  `before-input-event` takes it before the page sees it and consumes it, and View › Command
  Palette… has it as its accelerator (the menu item for the mouse). Main records where focus was
  (`page` if the active tab's page had it, else `chrome`), focuses the chrome and bumps
  `commandPalette.seq`; the chrome opens the palette (or closes it, if it is open). While the active
  tab is in HTML fullscreen nothing opens (its view covers the window; Esc leaves fullscreen first).
- **Not covered by the page: the palette takes a band of the page area.** A tab's view is a native
  `WebContentsView` drawn above the chrome's DOM, so an overlay in the DOM would be hidden behind
  the page. Rejected: hiding the view (the page the commands are about disappears), a second view
  for the palette, and a captured image of
  the page behind a dimmed overlay (moves page pixels into the chrome and needs `img-src blob:`).
  One small view over the page is allowed since `docs/plans/surface-polish.md`, Decision 2: the
  floating view (`floating-view.feature.md`), for the Find Bar and the Permission Prompt Bar only. It
  is safe because it can do so little: eight procedures, no navigation, one tab's search or request.
  The palette can't live there: its actions reach nearly every procedure, so a view that ran them
  would be a second chrome, the very sender this decision refuses. It stays a band.
  Chosen: while open, the palette is a sheet `PALETTE_SHEET_HEIGHT` px high at the top of the page
  column (at least `PALETTE_PAGE_MIN_VISIBLE` px of the page stays in view in a short window), and
  the page area below shrinks. The chrome reports the smaller area through the existing
  `browser.setPageBounds`, exactly as the SEO sidebar does sideways, so main lays the view out
  below the sheet and no part of the view can ever overlap it. The sheet's height does not change
  while typing, so the page is resized once on open and once on close (it sees an ordinary
  viewport resize, as when the sidebar toggles).
- **One action registry.** Every action has an id, a label, a group, keywords, an availability
  predicate (from the active tab, the browser state, the shown audit and the sidebar) and a
  handler that calls existing tRPC procedures or chrome-side commands. Other features register
  their own actions with one call (`registerPaletteActions`, see `command-palette.spec.ts`); the
  built-ins are registered the same way. Unavailable actions are not listed.
- **Search is frost's own fuzzy matcher**: case- and accent-insensitive; every word of the query
  must match the label or a keyword, as a prefix, a substring or a subsequence (consecutive and
  word-start characters score higher, gaps and long labels lower); a word that matches the label
  always outranks one that matches only a keyword (label scores sit in a band above every keyword
  score); the matched characters are highlighted. Recent actions come first with an empty query
  and get a small boost with one. Recents live in the chrome's `localStorage`, capped.
- **Copies are written by main from the shown audit.** `seo.copyValue({ tabId, audit, key })`
  (`enforceSender` first, Zod, `key` from `COPY_VALUE_KEYS`) writes the value main's ready audit
  holds, only if it is the audit the chrome shows; JSON-LD blocks use the Schema panel's
  `seo.copySchemaJson`. A copy action is offered only when its value exists, and its row previews
  the value as inert text.
- **"Open in" is a fixed `https:` table** (`OPEN_IN_TEMPLATES`): fixed origin and path, the page
  URL (without credentials or fragment) only as one URL-encoded query value. Main builds and opens
  it (`browser.openTool({ tool, page, agreed })`): from the table and the active tab's own URL, refusing a
  tab that no longer shows `page`, the page the user was asked about (`page-ref.feature.md`), a yes that was
  for another tool or another site, an address with a query string when the question did not say so (`agreed`), and a page whose main-frame response came from a non-public IP address (the webRequest `ip` the response
  recorder keeps), since a public-looking name can resolve to a LAN host. Offered only for public
  host names (`isPublicHost`, `open-in.spec.ts`). Each row's label ends with the destination host
  (matched, highlighted, read out); the first use of each tool on each site asks once, as an inline palette step,
  which says what a yes covers; the answer is kept in the chrome's `localStorage` (a preference: Clear Browsing Data leaves
  it), once a tool really opened. **A kept answer covers that tool on that site** (host and port), never another tool at
  the same address or another site; answers an older frost kept per host are dropped. **Nor does it cover an address
  with a query string**: that one asks every time, says that the query is sent too, and its yes is not kept. A user name or password never reaches this: a tab's URL has
  none, and the address to send is stripped of them again. The question ends with what it was about: a change of
  tab, document or URL, or of what it would now ask, closes the step. The site's own robots.txt and
  sitemap.xml (`SITE_FILES`) are opened on the active tab's own origin
  (`browser.openBackgroundTab`).
- **The effect is shown before running.** Beside the list a pane says what the selected command does:
  its description (every action has one), the detail its row used to carry (what a check or an "Open in"
  sends), its group and its shortcut. A command with a value shows it now and after: zoom on the scale
  frost steps through (`stepZoom`, the function main zooms by) with how far the change reaches (every
  page on the host, as Chromium keeps zoom; kept for later visits, except in a location tab, whose
  session ends with frost) and the key that undoes it. A copy shows the text it would copy, built by the
  functions main copies with. The pane is the selected option's accessible description. It holds no
  control, and a press in it keeps focus in the search box; Alt+↑/↓ scroll it, a hint in the foot says so while
  it holds more than it shows, and another command or text starts at its top. In a palette too narrow for
  two columns the pane is under the list: every word stays (a command that sends something says so before it runs),
  the name, the scale and the facts go, and its height is the same for every command, so no row moves.
- **Few matches leave no empty list.** Under a query's matches ("Matches"), related commands fill the
  list up to `PALETTE_RELATED_FILL` rows: the ones available now in the best match's group (Page and
  Audit count as one). They never come before a match, the count says matches only, and a query that
  matches nothing still says so.
- **The selection follows the action, not the row.** The active option is kept as an action id and
  found again in each new list (a page can change the list under it: `pushState` toggles "Go
  back"); only when that action is gone does the first row become active. Enter runs exactly the
  action shown selected.
- **It never opens invisible or under the page.** In a page column whose content box (its height
  less its block padding, the page sheet's inset) is shorter than `PALETTE_SHEET_MIN_HEIGHT` it does
  not open (the status line says why). While open it watches the column (a `ResizeObserver`, gone once
  it closes) and closes with the same message when the column stops fitting it, as a band, the
  DevTools drawer or a shorter window can make it: focus goes back where it was, as on Esc. When the
  active tab enters
  HTML fullscreen while it is open, it closes without restoring focus to the hidden chrome. A held
  Mod+K toggles once (auto-repeat ignored).
- **Commands the chrome could not reach before** get small procedures: `browser.pageCommand`
  (zoom in / out / reset, hard reload … exactly as the menu runs them), `browser.focusPage`
  (returns focus to the page) and `browser.clearBrowsingData` (the menu's Clear Browsing Data…,
  which still asks first in main's own dialog). All `enforceSender` first.
- **Keyboard.** ARIA combobox (the search box) controlling a listbox (`aria-activedescendant`), in a
  labelled dialog. ↑/↓ and Tab/Shift+Tab move (wrapping), PageUp/PageDown jump, Alt+↑/↓ scroll the preview, Enter runs, Esc
  closes; focus stays in the search box. Closing (Esc, Mod+K again, a click outside) puts focus back
  where it was; commands that move focus themselves (new tab, close tab, a panel jump) keep theirs. When
  where it was has gone (an error panel's button whose load has since worked), focus goes to the page, else the
  main action of the panel in its place, else the Address Bar (`pageFocus`, the rule `browse-guard.feature.md`
  has for a panel that goes); so it does when a command that was to move focus did nothing or failed.
- **No network.** The palette makes no requests: no web suggestions, no remote icons
  (`PALETTE_WEB_SUGGESTIONS = false`). Icons are frost's own inline SVG; styling is `styles.css`.

## Shortcut and controller (`apps/desktop/src/main/browser/__tests__/command-palette.test.ts`, fakes)
- **Scenario: shortcut-matcher-follows-spec** (`shortcuts.test.ts`) — Mod+K maps to
  `command-palette` on every platform, like every `RESERVED_TAB_SHORTCUTS` entry.
- **Scenario: palette-shortcut-is-reserved** — Mod+K from the chrome's and a tab's
  `before-input-event` is consumed (key-down and key-up), bumps `commandPalette.seq` once per press,
  focuses the chrome, and records `returnFocus`: `page` when the tab's page or the floating view had focus
  (`browser.focusPage` gives it back to either: `floating-view.feature.md`, Focus), else `chrome`.
- **Scenario: palette-shortcut-ignores-auto-repeat** — an auto-repeated Mod+K key-down
  (`isAutoRepeat`) is consumed and changes nothing.
- **Scenario: open-tool-builds-from-the-table-and-the-active-tab** — `openTool(id)` opens
  `openInUrl(template, active tab URL)` in a background tab right of the active one and answers its
  id; no web page → `no-page`; a non-public name → `not-public`; the tab limit → `not-opened`.
- **Scenario: open-tool-refuses-private-addresses** — when the document's recorded response address
  is private, loopback, link-local or otherwise not public → `private-address` and no tab opens; a
  public or unrecorded address opens.
- **Scenario: open-tool-refuses-a-page-that-changed** — after a `pushState` that adds a query, another
  document (a reload of the same URL too) or another active tab, `openTool` with the page agreed to before
  is `page-changed`: no tab opens and nothing loads. A new fragment alone, which is never sent, opens.
- **Scenario: open-in-refuses-a-query-the-user-was-not-told-about** — for the page shown, with a query string,
  `agreed.query: false` is `query-not-shown` and no tab opens; with `true` it opens. An address without a query (a
  bare `?` too) opens either way.
- **Scenario: open-tool-refuses-more-than-was-agreed-to** — a yes for another tool (also one at the same address),
  another site, the parent site or another port is `not-agreed` and no tab opens.
- **Scenario: response-recorder-keeps-the-address** (`command-palette.test.ts`) — the committed
  response keeps its webRequest `ip`, kept across in-page navigations, dropped with a new document
  without one, a forgotten tab or Clear Browsing Data.
- **Scenario: palette-not-opened-in-fullscreen** — while the active tab is in HTML fullscreen the key
  is still consumed, and `seq` does not change.
- **Scenario: palette-menu-item** (`menu.test.ts`) — View › Command Palette… (`COMMAND_PALETTE_MENU_ID`)
  has the `CmdOrCtrl+K` accelerator and opens the palette.
- **Scenario: focus-page-focuses-the-shown-page** — `focusPage` focuses the active tab's page when it
  shows one and answers `true`; an empty tab, an error panel or no window answer `false`.
- **Scenario: page-command-and-clear-data-run-like-the-menu** — `runPageCommand` zooms the active
  tab like the menu; `clearBrowsingData` calls the injected action (the confirming one), and is a
  no-op without it.
- **Scenario: copy-value-only-from-the-shown-audit** — `seo.copyValue` writes `copyValueOf(audit,
  key)` of the tab's ready audit through main's clipboard; nothing for another audit (URL or
  `takenAt`), a pending one, an unknown tab or a key without a value.

## Copy values (`packages/seo-core/src/__tests__/copy-values.test.ts`)
- **Scenario: copy-value-of-each-key** — each `COPY_VALUE_KEYS` key reads its documented value.
- **Scenario: copy-value-missing-is-null** — no title, no description, no H1 (or an empty one), no
  robots meta, no recorded status: `null`; the HTTP `Link` canonical when the HTML has none.
- **Scenario: copy-value-<key>** (Phase 11 Task 1, one per appended key) — each of the seventeen
  appended `COPY_VALUE_KEYS` reads its documented value and format (outline indented by level,
  `name: value` lines, one URL per line), from the audit only.
- **Scenario: copy-value-absent-is-null** — a key whose part of the audit is missing (no headings,
  tags, hreflang, `X-Robots-Tag`, headers, robots.txt sitemaps, JSON-LD or links of that kind) is `null`.
- **Scenario: canonical-html-escaped** — markup values escape `& < > " '` and bidi controls as
  `escapeHtml` does (`content.copySnippetHtml`).
- **Scenario: response-headers-masked** — a `SECRET_HEADERS` header value is written as `MASKED_VALUE`;
  a value over `COPY_VALUE_MAX_CHARS` is cut to it.

## Router (`packages/ipc-contract/src/__tests__/palette-router.test.ts`)
- **Scenario: palette-procedures-reject-foreign-sender-first** — `seo.copyValue`,
  `browser.pageCommand`, `browser.focusPage` and `browser.clearBrowsingData` reject a foreign sender
  before reading input, and call nothing.
- **Scenario: copy-value-validates-input** — a key outside `COPY_VALUE_KEYS`, a missing or malformed
  audit, extra fields, or a text to copy are `BAD_REQUEST`, and call nothing.
- **Scenario: page-command-validates-input** — only `PAGE_COMMANDS`, no extra fields.
- **Scenario: open-tool-validates-input** — only `OPEN_IN_TEMPLATES` ids, with a whole `page` (a positive tab id,
  a document count, a URL of at most `PAGE_REF_URL_MAX_LENGTH` characters) and a whole `agreed` (a tool id, a site, whether the query was mentioned); a URL to open, an extra field, a missing or
  malformed `page` or a site file id is `BAD_REQUEST`; it calls `openTool` and answers its result.
- **Scenario: palette-procedures-call-service** — each calls its service method and answers what it
  answers (`null` for the commands without an answer).

## Registry, matcher and recents (`apps/desktop/src/renderer/palette/__tests__/*.test.ts`)
- **Scenario: registry-registers-and-unregisters** — `register` lists the actions in registration
  order; the function it answers removes exactly them.
- **Scenario: registry-rejects-bad-or-duplicate-ids** — an id that breaks
  `PALETTE_ACTION_ID_PATTERN`, is too long, or is already registered, an unknown group or an empty
  label throws at registration; a dynamic source's bad or duplicate ids are dropped.
- **Scenario: registry-resolves-dynamic-sources** — a function source is asked with the context
  each time.
- **Scenario: registry-signals-changes-in-availability-inputs** — the `invalidate` a watched `start`
  receives calls each `subscribe`d listener and bumps `version` (it is not part of the registry's own
  interface); the first `subscribe` bumps `version` too, so an answer that landed between rendering and
  subscribing is still seen; a `watch`ed input source is started only while a listener
  is subscribed (stopped with the last) and may call `invalidate` to make an open palette resolve again; a `start` or stop that throws is contained,
  and watching the same `start` twice throws.
- **Scenario: availability-filters-and-never-throws** — unavailable actions are left out; a predicate
  or source that throws leaves out only its own actions.
- **Scenario: matcher-prefers-prefix-and-word-starts** — prefix > word-start > substring >
  subsequence; shorter labels win ties.
- **Scenario: matcher-subsequence-and-indices** — a scattered query matches as a subsequence and
  reports the label characters it matched.
- **Scenario: matcher-all-words-must-match** — every word must match the label or a keyword.
- **Scenario: matcher-uses-keywords-below-labels** — a keyword match ranks below a label match and
  highlights nothing.
- **Scenario: matcher-label-always-beats-keyword** — the weakest label match (a scattered
  subsequence in a long label) outranks the strongest keyword match (an exact keyword).
- **Scenario: selection-follows-the-action-id** (`keys.test.ts`) — the active index is the active
  id's place in the new list; an id that is gone (or none) gives the first row; an empty list none.
- **Scenario: matcher-folds-case-and-accents** — `ZOOM`, `zóom` and `zoom` match alike.
- **Scenario: matcher-is-bounded** — a query over `PALETTE_QUERY_MAX_CHARS` is cut; a long label
  scores without blowing up.
- **Scenario: ranking-recents-first-on-empty-query** — with no query, the available recents come
  first (most recent first), then every group in `PALETTE_GROUPS` order.
- **Scenario: ranking-recent-boost** — with a query a recent action gets `PALETTE_RECENT_BOOST`, but a
  clearly better match still ranks first.
- **Scenario: related-commands-fill-a-short-list** — with a query, the matches under
  `PALETTE_MATCHES_LABEL`; fewer than `PALETTE_RELATED_FILL` of them are followed by unmatched actions of
  the best match's group, in registration order, under `PALETTE_RELATED_LABEL`, up to that many rows in
  all; enough matches, or none, add nothing.
- **Scenario: registry-needs-a-description** — an action without a description is rejected like one
  without a label.
- **Scenario: recents-parse-defensively** — malformed JSON, non-arrays, non-strings, bad ids,
  duplicates and entries past `PALETTE_RECENT_MAX` are dropped.
- **Scenario: recents-push-dedupes-and-caps** — running an action moves it to the front, capped.

## Open in (`open-in.test.ts`)
- **Scenario: open-in-templates-are-fixed-https-origins** — every template's origin is `https:` with a
  host and nothing else, its path absolute, and no template text has a placeholder.
- **Scenario: open-in-url-only-in-query-encoded** — the built URL is the template's origin and path,
  its fixed params and the page URL as the one `urlParam` value, percent-encoded in the raw string
  and decoding back to the page URL.
- **Scenario: open-in-host-never-page-controlled** — hostile page URLs (`@` userinfo, `#@`, encoded
  slashes, `?url=` of their own, IDN, IPv6) never change the built URL's origin, path or keys.
- **Scenario: open-in-strips-credentials-and-fragment** — user name, password and fragment are
  removed from the page URL sent.
- **Scenario: open-in-only-for-public-hosts** — `localhost`, loopback, private and link-local
  addresses, single-label and `.local` / `.internal` / `.lan` / `.home.arpa` names, non-`http(s)`
  URLs and results over `ADDRESS_INPUT_MAX_LENGTH` give `null`.
- **Scenario: public-host-probes** — every non-public IPv4 block (`NON_PUBLIC_IPV4_BLOCKS`: its first
  and last address, and both neighbours outside it), IPv6 forms (unspecified, loopback,
  IPv4-compatible, IPv4-mapped and NAT64 of private IPv4 addresses, discard, documentation, unique
  local, link-local, site-local, multicast) and name suffixes (`NON_PUBLIC_NAME_SUFFIXES`) are not
  public; public neighbours are. `isPublicAddress` reads Chromium's `ip` text, bracketed or not.
- **Scenario: open-in-rejects-malformed-templates** — a template whose path or origin would put the
  URL on another host, scheme or path builds nothing.
- **Scenario: open-in-label-names-the-host** — `openInLabel` is the description, ` — ` and the host;
  `sendsQuery` is true exactly when the URL sent has a query string.
- **Scenario: open-in-backlink-entries-are-fixed-https-templates** (Phase 11 Task 1, Decision 2; also
  `main/browser/__tests__/command-palette.test.ts`) — the backlink entries (`backlinks-*`) are fixed
  `https://` origins of their vendor's host, the page URL goes only in their `urlParam`, and a first use
  asks consent like every other entry; main opens them through `browser.openTool`.
- **Scenario: consent-remembers-a-tool-on-a-site** (`consent.test.ts`) — a grant is one tool and one site; no other
  tool, site, parent or port has it. Grants are kept (deduplicated, capped at `OPEN_IN_CONSENT_MAX`, malformed storage
  ignored, storage errors swallowed).
- **Scenario: consent-forgets-the-oldest-past-the-cap-at-once** — there is one list of grants, in storage or, when that
  can't be written, in memory: a site pushed out past `OPEN_IN_CONSENT_MAX` is asked about again at once, not after a restart.
- **Scenario: consent-keeps-every-site-that-can-be-asked-about** — a grant is kept for every site `isPublicHost` lets
  through, in the one form `openInSite` gives (`example.com.` is `example.com`).
- **Scenario: palette-question-fits-the-smallest-palette** (`command-palette.e2e.ts`) — a site with a 63-character label,
  asked about in a palette 300px wide and `PALETTE_SHEET_MIN_HEIGHT` high: no line runs past the edges, and the question's
  first line can be scrolled to.
- **Scenario: consent-drops-the-old-answers-per-host** — `OPEN_IN_OLD_CONSENT_STORAGE_KEY` is removed and grants nothing.
- **Scenario: sheet-sizes-match-styles** (`apps/desktop/src/__tests__/palette-styles.test.ts`) —
  `tokens.css` declares `PALETTE_SHEET_HEIGHT`, `PALETTE_PAGE_MIN_VISIBLE` and
  `PALETTE_SHEET_MIN_HEIGHT`, and the sheet's height in `styles.css` is built from them.
- **Scenario: palette-fits-and-closes-for-fullscreen** (`layout.test.ts`) — `paletteFits` is false
  below `PALETTE_SHEET_MIN_HEIGHT`; `columnContentHeight` is a box's height less its top and bottom
  padding; `closesForFullscreen` is true for a tab in either fullscreen phase.
- **Scenario: palette-closes-when-the-column-gets-too-short** (`renderer/__tests__/palette-too-short.test.ts`)
  — in a page column with `--space-1` of padding at its foot: a content box 1px over, at and 1px under
  `PALETTE_SHEET_MIN_HEIGHT` opens it, opens it, and does not (the status line shows
  `PALETTE_TOO_SHORT_MESSAGE`); once open, the column shrinking to a content box at the minimum keeps it
  open, and 1px under it closes it, shows the message and puts focus back on the control that had it;
  the observer watching the column is disconnected on that close and on Esc.
- **Scenario: site-files-use-the-page-origin** — robots.txt and sitemap.xml are built on the page's
  own origin (scheme and port kept), never another host.

## Built-in actions (`builtins.test.ts`)
- **Scenario: builtins-cover-the-plan** — a jump per `SEO_PANELS` panel (but `FEATURE_PANEL_JUMPS`,
  whose feature registers its own), show / hide the sidebar, the
  highlight modes and off, re-audit, the accessibility check, new / close / next / previous tab,
  reload, hard reload, stop, back, forward, zoom in / out / reset, Clear Browsing Data, a copy per
  `COPY_VALUE_KEYS`, one per JSON-LD block, one per `OPEN_IN_TEMPLATES` and `SITE_FILES` entry.
- **Scenario: availability-follows-state** — back / forward follow `canGoBack` / `canGoForward`;
  stop only while loading; zoom reset only off 100 %; next / previous only with two tabs; page and
  audit actions only for a tab showing a web page with a ready audit; show / hide by the sidebar.
- **Scenario: copy-actions-need-a-value** — a copy action is offered only for a ready audit whose
  value exists. A JSON-LD block's detail names its types (cut to `PALETTE_DETAIL_MAX_CHARS`).
- **Scenario: handlers-call-procedures** — each handler calls its procedure with the active tab and
  the shown audit's ref (copy), the tool's id and the page asked about (open in), the command (page), and
  answers a status line.
- **Scenario: zoom-previews-before-and-after** — zoom in / out / reset preview the percentage now and
  the one `stepZoom` gives, their places on `ZOOM_FACTORS` (none for a factor off the scale), the host
  the change reaches, "remembered" only where Chromium keeps it (not at 100 %, not in a location tab),
  and the opposite step as its undo only from a factor on the scale.
- **Scenario: zoom-ends-by-the-status-bar-tolerance** — at an end of the scale, or a float within
  `ZOOM_TOLERANCE` of it (Chromium answers 4.999999999999999), the step that would not move (`zoomMoves`, as in the
  Status Bar) is not offered and has no undo; Reset is not offered at such a 100 %.
- **Scenario: copies-preview-the-text** — a copy previews what `copyValueOf` gives; a longer text is cut
  to `PALETTE_PREVIEW_MAX_LINES` and `PALETTE_PREVIEW_MAX_CHARS` and says so. "Copy snippet as HTML",
  the CSV exports and the JSON-LD blocks preview the text main's own builder gives.
- **Scenario: palette-json-ld-preview-says-what-the-block-is** (`command-palette-view.test.ts`) — above the text of a
  JSON-LD block the pane names its types and whether it is JSON, invalid JSON or cut short. A long block says that only its
  start is shown and more is copied; one frost read only part of (also inside "Copy the JSON-LD blocks", and there when
  the page has more blocks than frost keeps) says `PALETTE_PREVIEW_PARTIAL_NOTE` instead. No note says all of it is copied.
- **Scenario: open-in-asks-once-per-tool-and-site** — an "Open in" action not yet granted for the page's site has a
  confirmation step (`OPEN_IN_CONSENT_MESSAGE` with its host, `OPEN_IN_REMEMBER_NOTE` with the site); a run after a yes
  grants that tool on that site and only it; a granted one has none.
- **Scenario: open-in-a-query-asks-every-time** — an address with a query string has the step, with
  `OPEN_IN_QUERY_NOTE`, however often the tool was agreed to, and its yes grants nothing. `openTool` gets whether the question the user said
  yes to had that note, not whether the page has a query now: agreeing on a page without one and running on a page
  with one tells main `query: false`.
- **Scenario: open-in-tells-main-what-was-agreed-to** — the site main hears is the one the question named, also when the
  tab shows another by then; a run without any yes is not sent to main at all.
- **Scenario: open-in-keeps-an-answer-only-once-something-was-sent** — a run main refused right after the
  question, or one that failed, grants nothing, so the next one asks again; an earlier grant stays.
- **Scenario: open-in-calls-main-and-reports-refusals** — the handler calls `openTool(id, page, agreed)`, never
  with a URL to open, and says `OPEN_TOOL_REFUSAL_MESSAGES[reason]` for a refusal.
- **Scenario: highlight-opens-the-owning-panel** — a highlight action opens `HIGHLIGHT_PANELS[mode]`
  first, so the chrome does not turn the overlay off again.
- **Scenario: highlight-sentences-action** (Phase 8) — "Highlight difficult sentences"
  (`highlight.sentences`) is offered for a web page with a ready audit, not while it is already on;
  it opens the Content panel, then asks main, which says no (a status line) when the audit has no
  difficult sentence.
- **Scenario: palette-keys** (`keys.test.ts`) — ↑/↓, Tab/Shift+Tab wrap; PageUp/PageDown jump and
  clamp; Alt+↑/↓ scroll the preview; Enter runs the active option; Esc closes; other keys are the search box's.
- **Scenario: shortcut-labels-per-platform** — `Mod+Shift+R` reads `⇧⌘R` on macOS and
  `Ctrl+Shift+R` elsewhere.

## Palette component (`renderer/__tests__/command-palette-view.test.ts`)
- **Scenario: palette-confirmation-ends-with-the-page-it-was-about** — with the "Open in" question open, a new
  URL (a `pushState` that adds a query), a new document or another active tab closes it, says
  `PALETTE_CONFIRM_STALE_MESSAGE` and gives the search box focus, and nothing was sent; a new title or loading state
  leaves it. Asked again, it is about the page now shown (`OPEN_IN_QUERY_NOTE`), and that page is what main is told.
- **Scenario: palette-confirmation-ends-when-it-would-ask-something-else** — on the same page, a question whose words
  or subject (a search) would now differ closes the same way. The run gets the question the user said yes to. A
  question that cannot be put together runs nothing (`PALETTE_FAILED_MESSAGE`).
- **Scenario: palette-gives-focus-back-when-its-origin-is-gone** — opened from an error panel's button whose load works
  while the palette is open, Esc and a command that keeps focus give it to the page, else to the replacement panel's
  main action, else to the Address Bar.
- **Scenario: palette-gives-focus-back-when-a-command-opened-nothing** — a command that was to move focus itself, and
  answers that it did nothing (`refused`) or throws, gives focus back the same way.
- **Scenario: palette-preview-scrolls-by-keyboard-and-starts-at-the-top** — Alt+↓ and Alt+↑ scroll the pane by half
  its height, with the selection and the search box's focus kept; the foot says so (`PALETTE_SCROLL_HINT`) only
  while the pane holds more than it shows. Another command, or the same one with other text, starts at the top; a
  render of the same text keeps its place.

## End to end (`apps/desktop/e2e/command-palette.e2e.ts`)
- **Scenario: palette-opens-with-mod-k-even-from-a-greedy-page** — Mod+K from a page that cancels
  every keydown opens the palette with the search box focused, and the page never sees the key;
  Mod+K again closes it; the menu item opens it too.
- **Scenario: palette-sits-above-the-page-view** — while open, the palette is visible, and the
  attached view's bounds start below it (never overlapping it); closing gives the view back the
  whole page area.
- **Scenario: palette-opens-beside-the-devtools-drawer** — with the DevTools drawer open, the palette
  opens, sits inside the page column (its card within the column's content box) and the view's bounds
  start below it; the drawer then grown until the column cannot hold the palette closes it with
  `PALETTE_TOO_SHORT_MESSAGE` in the status line, and the view takes the page area back.
- **Scenario: palette-search-runs-a-panel-jump** — typing filters to the panel, Enter opens the
  sidebar on it, and the palette is gone.
- **Scenario: palette-copy-writes-main-clipboard** — "Copy title" puts the audit's title on the
  system clipboard (read in main), and a status line says so.
- **Scenario: palette-narrow-says-what-a-command-sends** — in a palette of 540px or less, "Run skill: Audit this page"
  shows under the list, inside the pane, that it sends the AI provider the page's address with its query and its title;
  the pane keeps its height from command to command.
- **Scenario: palette-previews-the-effect** — with "Zoom in" selected the pane shows 100% → 110%, the
  page's host and both keys; running it zooms to 110 %. Moving to "Zoom out" shows 100% → 90%. A press
  in the pane leaves the palette open with the search box focused. The page's bounds never change while
  the list and the pane do.
- **Scenario: palette-open-in-asks-first-and-opens** — on a page with a public name and no recorded
  private address (served in the test by a browse-session protocol handler), the "Open in" row names
  its host; running it asks first (with the query note for a URL with a query); Back sends nothing;
  confirming opens one background tab whose request is the expected `https:` URL (requests to the
  tool's host are cancelled in the test), the active tab staying active; the same host is asked
  again while the address carries a query, and not for one without. The site's robots.txt opens on the page's own origin.
- **Scenario: palette-open-in-refuses-a-private-page** — a public-looking name that resolved to a
  loopback address: confirming opens nothing and the status line says why.
- **Scenario: palette-selection-survives-list-changes** — with "Zoom in" selected, the page's
  `pushState` adds "Go back" above it; the selection stays on "Zoom in" and Enter zooms.
- **Scenario: palette-closes-when-the-page-goes-fullscreen** — the page enters HTML fullscreen
  while the palette is open: the palette closes and nothing in the chrome takes focus.
- **Scenario: palette-clear-browsing-data-asks-once** — with main's message box answering Cancel,
  the palette's Clear Browsing Data… asks exactly once and clears nothing (a site cookie stays);
  answering Clear clears it, and the "Open in" answers are still remembered.
- **Scenario: palette-esc-closes-and-restores-focus** — Esc closes it; focus is back in the page it
  was opened from (or the address bar it was opened from).
- **Scenario: palette-makes-no-network-requests** — typing and browsing the list requests nothing:
  neither the chrome nor the site sees a request.
- **Scenario: palette-runs-a-render-profile** — a feature's registered action: "Render as Googlebot
  smartphone" sets that profile on the active tab (the tab's badge, the status chip with "Reload to
  apply" and the crawler tag, and the address bar's render control "on"; the toolbar's Reload then
  reloads the page, which sees the crawler's user agent); "Reset
  render profile" is offered then, and restores the defaults.

## Feature actions
Features register their own actions with `registerPaletteActions` in their own renderer files:
- render profiles (`render-profile-palette.ts`, from `components/RenderProfile.tsx`;
  `render-profile.feature.md`, Command palette);
- the Content panel (`content-palette.ts`, from `components/seo/Content.tsx`;
  `seo-content.feature.md`, Command palette);
- the JavaScript panel (`javascript-palette.ts`, from `components/seo/JavaScript.tsx`;
  `seo-javascript.feature.md`, Command palette);
- the devtools drawer (`devtools-palette.ts`, from `components/devtools/DevtoolsDrawer.tsx`;
  `devtools.feature.md`);
- browser polish (`browser-polish-palette.ts`, from `components/HistoryView.tsx`;
  `browser-polish.feature.md`);
- the link, sitemap and hreflang checks (`checks-palette.ts`, from `components/seo/LinkChecks.tsx`;
  `seo-checks.feature.md`);
- the Search Console panel (`gsc-palette.ts`, from `components/seo/GscPanel.tsx`;
  `gsc-panel.feature.md`, Palette).
- **Scenario: palette-features-register-together** (`renderer/__tests__/palette-all-features.test.ts`)
  — the built-ins and every feature's sources register in one registry without a duplicate static
  id, and for a web page with a ready audit no action id is offered twice.
- **Scenario: palette-every-command-says-what-it-does** (same file) — every action any source offers has
  a description of its own (not its label), a sentence of at most `PALETTE_DESCRIPTION_MAX_CHARS`
  characters that names no platform.
