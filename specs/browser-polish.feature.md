# Feature: browser polish (find, reopen tab, history, new-tab page, search engines)

Spec: `specs/browser-polish.spec.ts` (Zod-free: the engine table, find, closed tabs, History, "Jump
back in", menu ids) and `specs/browser-polish.schema.ts` (`FindStateSchema`, the `BrowserState`
fields, the `find.*` / `history.*` / `settings.*` inputs). Shortcuts: `RESERVED_TAB_SHORTCUTS` in
`specs/tabs.spec.ts`. Phase 2.5 Task 6. Each line maps to one named test.

## Find in page
- `Mod+F` is reserved (`find-in-page`): taken from every tab's and the chrome's `before-input-event`
  and consumed, so a page that swallows keys can neither see nor block it. It opens the active tab's
  find bar, or focuses it again (`focusSeq`), and moves keyboard focus to it. A tab with no
  page (empty, error or crash panel) gets no bar, nor does one a sheet covers (`floating-view.feature.md`, Focus). (`find-shortcut-opens-bar`, e2e
  `find-shortcuts-beat-a-greedy-page`)
- The bar is drawn in the floating view (`floating-view.feature.md`), over the page's top right corner: the page
  isn't laid out again. Its top row is the field, the count, Match case, previous, next and close; under it the
  sentences (below). It runs `webContents.findInPage` in main: a new session for each new text or case switch, a
  follow-up for next / previous; `''` stops the find. The count is the latest `found-in-page` answer's
  (`findCountLabel`: `n of m`, or `No results`). (`find-search-runs-find-in-page`,
  `find-results-follow-latest-request`, `find-count-label`)
- Next / previous: Enter / Shift+Enter in the bar, and `Mod+G` / `Mod+Shift+G`, reserved only while
  the active tab's bar is open. Esc in the bar (or its close button) closes it with
  `stopFindInPage('clearSelection')` and gives focus back where it was. (`find-step-shortcut-only-while-open`,
  `find-close-clears-selection`, e2e `find-counts-steps-and-clears`)
- Per tab: each tab keeps its own bar (text, case, counts); switching back shows it again. A new
  main-frame document in the tab closes its bar; an in-page (SPA) navigation does not.
  (`find-is-per-tab`, `find-closes-on-navigation`)
- The page's scripts never get the find text and get no event carrying it: Chromium's find runs below their world,
  and the reader (below) gets it in an isolated world, writes nothing to the document and leaves nothing behind. A
  page may still learn *where* a match is: it may notice that it was scrolled to a match, and Chromium fires
  `beforematch` on a `hidden=until-found` element whose content matched (revealing it), so a page can tell which
  element matched. The text is capped (`FIND_TEXT_MAX_CHARS`). (`find-input-is-validated`)

### Matches in their sentences
- For each search and step main runs the **reader** (`main/browser/find-reader.ts`) in the tab's main frame, in the
  isolated world `FIND_WORLD_ID`, and sends `findInPage` once it has answered, or after `FIND_READ_LEAD_MS`: sent together, the find
  can scroll the page before the reader has seen it, and the two no longer agree on a place. So
  both see the same document. A search that the next key replaces is never sent; every step is, in order
  (`find-waits-for-its-reading`). Nothing is read before the user has typed something, in any tab, on any partition;
  what is read is kept in memory with that tab's bar, is dropped when the next answer replaces it, the text is
  emptied, the bar closes, the document goes or the tab does, and is never stored, logged or sent.
- **What it matches** is what Chromium counts: the rendered text of the flat tree in order (open shadow roots,
  slots), one block at a time, with white space collapsed, `&nbsp;` as a space, soft hyphens ignored, and case (unless
  Match case) and accents folded; not across `<br>`, blocks or cells; not `display: none`, `visibility: hidden`,
  `inert`, `content-visibility: hidden` or `<noscript>`; and a text field's value, or its placeholder while empty, and
  a list box's options. For each match it answers the words around it, one sentence (`Intl.Segmenter`), cut to
  `FIND_SENTENCE_LIMITS`, with control and bidi characters taken out, and its place in the viewport. A match in a
  field is `null`: counted, its words never read out (`FIND_IN_FIELD`; a password field isn't searched).
  (`reader-quotes-in-order`, `reader-folds-like-chromium`, `reader-skips-hidden-text`, `reader-never-quotes-fields`)
- **Bounded:** `FIND_READ_BUDGET_MS` in the page, `FIND_READ_MAX_CHARS`, `FIND_READ_MAX` matches with words,
  `FIND_READ_TIMEOUT_MS` in main, and a strict schema on what comes back (another process's words). All of a field's value (its
  line breaks too, once, before it is split) and a list box's options count like any text. The time is looked at by one count of
  the work done, kept through the whole reading and charged by every loop whose length is the page's: folding, white space,
  marks, a heading's runs, lines, options, matches, and an element's children, which are walked one at a time. So many short
  texts are looked at as often as one long one. Over a bound, no list. (`reader-is-bounded`,
  `reader-stops-in-the-middle`, `reader-stops-in-a-long-text`, `reader-counts-its-work-once`, `reader-counts-the-runs-of-a-match`, `reading-is-validated`)
- **It agrees with Chromium or says less.** The list is shown only when the reader counted the same number of matches as
  `found-in-page` and the active match is at the same place (`selectionArea` against its rectangle, scaled by the
  zoom, `FIND_RECT_TOLERANCE_PX`). Chromium may say where the match is before or after the page scrolled to it, so on
  a disagreement the page is read once more, around that match, and that reading is held to the same two checks
  (`quotes-read-again-once-the-page-scrolled`). Then it waits `FIND_SETTLE_MS` for Chromium's next answer, and the
  bar says `FIND_QUOTES_UNAVAILABLE`, with count and steps working as ever. So: matches in frames and closed shadow roots
  (Chromium counts them, the reader can't see them), a page changing under the search, and very long pages give no list
  rather than a wrong one. (`quotes-need-the-same-count-and-place`, `quotes-settle-or-say-so`)
  While a new search runs, the old count and its list stay together; once Chromium has answered it, no sentence or
  place read for another search or count stays under the new one. (`old-sentences-go-with-their-count`)
- The list has at most `FIND_LIST_MAX` rows, a window that holds the active match, and says which
  (`findListLabel`). The match is in bold, the active one marked (`aria-current`; under forced colours by a second line, not by hue alone). Page text is drawn as text,
  bidi-isolated. (`find-panel-lists-sentences`)
- **Clicking a sentence goes to that match** (`floating.goTo`): main steps Chromium's find the shorter way round to it
  and the count follows. The input names the reading its list came from; if the text, the document or the reading has
  changed since, or the active match is not one of the list's, nothing happens: a click is never more than `FIND_LIST_MAX`
  steps, whatever the page's process answers. (`go-to-steps-to-the-match`, `go-to-refuses-a-stale-reading`, `go-to-is-a-few-steps-at-most`)
- **Find makes way for the active match** (`floating-view.feature.md`): its place is `selectionArea`, or, where the page had to
  scroll to it (the reader says whether it was on screen, `seen`), one more reading's (one at a time
  for a tab, however often the answers change). A page with slow frames may be read before it scrolls: while the match isn't on
  screen it is looked for again, after each of `FIND_LOOK_AGAIN_MS` and no more. Not known, Find stays
  where it is. In a form field only Chromium knows where the text is: its `selectionArea` stands if it is on screen, else it has
  moved as far as the field has since; the field's own box says only that the match is in it. Where that second reading has
  nothing on the match (out of time, or the page has changed), Chromium's `selectionArea` stands if it is on screen.
  (`match-under-the-bar-is-uncovered`, `match-in-a-field-is-where-chromium-says`, `no-second-look-keeps-what-chromium-said`, `one-look-for-the-place-at-a-time`, `looked-for-again-until-the-page-has-scrolled`, `reader-says-if-the-match-is-on-screen`)
- **The note** under the list says whether the words are in this document's title, meta description and headings
  (`findPlacesNote`), from the same reading, never from an audit or another page. A heading is what is drawn as one: text
  slotted into a component's `h2` is in it. All of a match must lie in one heading: one that only starts or ends there isn't in it.
  The note never says that the words are in no heading: any element can have a closed shadow root, which draws its text in one
  and which no script can see. Only the first `FIND_PLACE_MAX_CHARS` of a title or description are looked at; if the words
  aren't there and there is more, that is not known, and the note says nothing of it. (`reader-says-where-else-the-words-are`,
  `find-says-nothing-of-what-it-does-not-know`)
- **After an in-page (SPA) navigation** to another address (a plain `#fragment` is a place in the same page; `#/` and
  `#!` are routes) the list and note are taken away and the bar says `FIND_PAGE_MOVED` until the
  next search or step. An answer to an older search is dropped, and no count is shown until that search or step is answered:
  the old one was the last route's. (`quotes-go-when-the-page-moves`, `no-count-for-a-page-that-moved`, `find-says-no-count-before-there-is-one`)
- Not covered: a page changed by script with no navigation keeps the list of the last search until the next step; a
  click steps as many matches as that list says, and the count and list that come back say where it landed.

- Scenarios (`main/browser/__tests__/browser-polish.test.ts`, "matches in their sentences"; `find-reader.test.ts`, jsdom):
  besides those named above, **nothing-is-read-before-a-search**, **list-is-a-window-around-the-match**,
  **reader-says-where-else-the-words-are**, **reader-changes-nothing** (no node, attribute or selection),
  **searched-text-is-data** (quotes, line separators and markup in it run nothing).
- The panel (`renderer/floating/__tests__/floating-page.test.ts`, "the find panel"): **find-panel-lists-sentences**,
  **find-steps-keep-the-focus** (a step that can do nothing is `aria-disabled` and keeps the focus),
  **request-is-asked-under-the-field** (no list or note while a request is asked; answered, focus is in the field), and
  so is a focused sentence's when a request takes the list away), **keys-of-an-input-method-are-its-own** (Enter and Esc while
  composing neither step nor close).
- End to end (`e2e/browser-polish.e2e.ts`): **find-lists-sentences-and-goes-to-them** (real layout: every kind of place,
  in Chromium's order; clicking scrolls the page there; markup is text; the list goes with the route) and
  **find-says-less-when-it-cannot-see-a-match** (a subframe, a closed shadow root: Chromium's count, no list).

## Reopen closed tab
- `Mod+Shift+T` is reserved (`reopen-closed-tab`); File › Reopen Closed Tab and the palette run the
  same command. It reopens the most recently closed tab at its old strip position (clamped), active,
  with its URL and title, its back / forward entries restored with Electron's
  `navigationHistory.restore` (URL and title only, at most `CLOSED_TAB_HISTORY_MAX` around the
  current one; non-`http(s)` entries are dropped), and its own render profile, in effect before the
  first request. (`reopen-restores-url-history-and-profile`)
- The stack is session-local (memory only), holds tabs that showed a page (an empty tab is not
  kept), at most `CLOSED_TABS_MAX` (the oldest drops), and is emptied by Clear Browsing Data and
  "Clear all history". Closing the window does not fill it (the saved session covers that). At
  `MAX_TABS` nothing reopens, the `tab-limit` notice is raised and the entry stays.
  (`closed-tab-stack-caps-and-clears`, `clear-browsing-data-forgets-closed-tabs`,
  `reopen-respects-tab-limit`)
- Limits: page state (scroll position, form contents) is not restored; a tab closed by its own
  `window.close()` reopens at its URL only (its history is already gone). (`reopen-after-page-close`)

## History view
- History › Show All History, `Mod+Y` (a menu accelerator only: Ctrl+Y is redo in text fields on
  Linux / Windows, so it is not reserved) and the palette ask the chrome to open it
  (`historyViewSeq`). (`history-menu-and-palette`)
- It is a sheet filling the page column; the page area below shrinks to nothing (zero-high view),
  so nothing is drawn over the tab's view. Esc, Close, opening a visit here, showing another tab or a
  new document committing in this one closes it, unless the request to open it arrives with that
  change (the request came after it). (e2e `history-lists-searches-deletes-clears`,
  `history-sheet-opens-with-a-new-document`)
- It lists `recent_visits` newest first, grouped by local day, `HISTORY_PAGE_SIZE` per page with
  "Show more" (keyset pagination: `(last_visit_at, url)` after the last row). The search box filters
  by title or URL substring (case-insensitive for ASCII, `%` / `_` literal). Main flushes pending
  visit writes before it reads. Rows read back are checked (a tampered row is skipped, and never ends the
  list). One that can't be a cursor (its time is no whole number in a date's range, or its URL is longer than can
  be stored) is left out before the page is cut, so it never takes a visit's place (`history-times-out-of-range`). While no visit is listed and there is a next page (each one listed was deleted, or a page held
  only skipped rows) the next page is read by itself, so "No history yet" and "No matches" are said only
  once the last page was read. (`history-is-empty-only-at-its-end`)
  (`history-list-newest-first-paginates`, `history-search-escapes-like`, `history-skips-tampered-rows`)
- **List and details (surface polish, History C).** The visits and the chosen visit's details stand side
  by side; in a narrow sheet the details go under the list. The visits are a listbox grouped by day
  (`history-row`, one Tab stop): click or the arrow keys, Home and End choose a visit; Enter or a double
  click opens it here; Mod+Enter, Mod+click or a middle click opens it in a new background tab. The newest
  listed visit is chosen until another is, and again when the chosen one is no longer listed. A row shows
  the title, the address, the change count, the time, and the page's last audit in a mark with words
  ("3 to fix", "Nothing to fix", as every surface says it: `audit-summary.feature.md`); a page never
  audited shows nothing there. In a list too narrow for the change count, the audit and the time beside a
  readable title (440px of the list's own width: beside the details it is narrow in a wide sheet too), the
  first two go on a line under the address. (`history-hides-nothing-when-narrow`, e2e
  `history-row-keeps-its-title`, measured at each History Sheet width after the SEO Sheet has
  finished collapsing and given up its space)
- The details (`history-details`) show the full address, the last visit (day and time), the projects that
  hold the page (`projects.forPage`, asked for the chosen visit; "Not in a project"; a failed read says so,
  and so does a list that is cut: `PROJECTS_UNREAD_TEXT.cut`, for the project filter too, `history-says-when-projects-are-cut`),
  the saved versions with the changes between them (`versionCount`, `changeCount`; "None": what is stored now) and, only
  when there is one, the last audit with its time. Named buttons: **Open in a new tab** (background),
  **Open here**, **Add to a project…** (the Projects sheet asks which) and **Delete from history**.
  Rows and details render inert: React text, bidi-isolated, no links, no favicons.
  (e2e `history-lists-searches-deletes-clears`, `history-view-chooses-and-acts` in
  `renderer/__tests__/history-sheet.test.ts`)
- The details and their buttons are of one visit: another visit's are other buttons, so a press begun on one
  never acts on the one that took its place. Once the search or the project filter was changed, the visits
  listed for the one before can still be chosen but not opened, added or deleted, until the new ones are
  listed. (`history-press-keeps-its-visit`)
- After a delete the visit that took the deleted one's place is chosen and focused (the search when none
  is left). If another visit was chosen while main deleted it, the choice and focus stay there; focus moved
  meanwhile stays where it is, after a delete and after a clear, and the ways to clear shown again since stay
  shown. (`history-late-delete-keeps-the-choice`, `history-late-answers-leave-focus`)
- What could not be read is said, never shown as empty: the visits (`HISTORY_VIEW_TEXT.unread`), the next
  page (`moreUnread`, with "Show more" still there to try again) and the projects to filter by
  (`projectFailed`). (`history-unread-is-not-empty`)
- "Clear history…" (`history-clear-open`) shows the two ways to clear, and Esc, wherever focus is in the sheet, hides them again: a
  range ("Clear history from", then Clear) and "Clear all history". Both ask in main, worded as before.
- With at most `HISTORY_PROJECT_CHIPS_MAX` projects the project filter is a row of chips, else a select.
- "Delete from history" removes one URL's visit (stored and pending). "Clear all history" asks in main
  (`CLEAR_HISTORY`), then clears the history part of Clear Browsing Data: every visit, stored and
  pending, and the closed-tab stack. (`history-delete-drops-pending`, `history-clear-all-confirms`)

## History retention, ranges and projects (Phase 11 Task 10, Decision 13)
Spec: `HISTORY_RETENTIONS`, `DEFAULT_HISTORY_RETENTION`, `HISTORY_RETENTION_SETTING_KEY`,
`HISTORY_KEEP_PROJECT_PAGES_KEY`, `HISTORY_CLEAR_RANGES`, `CLEAR_HISTORY_RANGE`,
`HistoryRetentionSettingsSchema`, `HistoryClearRangeInputSchema`, `history.list`'s `projectId` and each
visit's `changeCount` and `versionCount`. No migration: `app_settings` holds the two settings; project pages and versions
are read from `ci_project_pages` / `ci_versions` in the same database file.
- **Scenario: prune-keeps-project-pages** (`packages/db/src/__tests__/history.test.ts`) — pruning
  before a cut-off removes older visit rows only; with "Keep visits to project pages" a visit to a
  live page of a live project (fragment ignored) stays, one of a deleted page or project goes.
- **Scenario: clear-range-on-last-visit** — clearing since a time removes the rows whose
  `last_visit_at` is at or after it (one row per URL: its earlier visits go with it), nothing older.
- **Scenario: project-filter** — `projectId` lists only visits to that project's live pages (Unfiled
  included; fragment ignored), keeping the newest-first keyset; an unknown project lists nothing.
- **Scenario: change-count-from-versions** — each listed visit's `changeCount` is its page's versions
  less one per capture lane (`0` when never captured) and its `versionCount` those versions (the ones
  the Changes panel lists for it: every version of a lane one of its captures went into, so a search
  captured at two URLs counts the same at both; Test: `change-count-follows-the-lane`), both beside
  the page's audit summary when it has one; the settings read back as stored, tampered
  values as their defaults.
- **Scenario: change-count-once-per-page** — both counts are read once for the whole page of visits, after
  it is read: for its different URLs without fragments, each lane once. A hundred visits to fragments of
  one page cost what one does, however many captures it has.
- **Scenario: retention-applied-at-start-and-daily** (`main/browser/__tests__/browser-polish.test.ts`)
  — main prunes at start with the stored retention and keep-project-pages choice, then once a day
  (injected scheduler, no real time), and at once when the retention changes; `forever` never prunes.
- **Scenario: set-retention-shorter-confirms-in-main** (`main/browser/__tests__/browser-polish.test.ts`)
  — a change that would delete visits (a shorter retention than stored, or keep-project-pages turned
  off while the retention is not `forever`) asks in main's own message box (`CONFIRM_HISTORY_RETENTION`)
  before anything is stored or pruned, so a chrome that skips its own UI cannot delete history; a
  longer retention or turning keep-project-pages on stores at once without asking. Answers `stored`.
- **Scenario: set-retention-cancel-keeps-setting** — Cancel stores nothing and prunes nothing; the
  answer is `cancelled` and the Settings section shows the stored setting again with a note.
- **Scenario: clear-range-confirms-in-main** — `history.clearRange` asks in main's own message box
  (`CLEAR_HISTORY_RANGE`, naming the range); Cancel clears nothing; confirmed, pending visits are
  written first, then the range is cleared and, only once that succeeds, the closed-tab stack
  forgotten (a failed clear answers `false` and keeps the stack; council round 1,
  `clear-range-failure-keeps-closed-tabs`). Two requests for the same range at once ask once; a
  request for another range while one runs answers `false` (council round 1,
  `clear-range-other-range-while-clearing-refused`).
- **Scenario: history view project filter and change counts** (`renderer/__tests__/use-history-view.test.ts`)
  — the view lists with the chosen project and shows a row's change count (and how many versions are saved).
- **Decision (UI polish round 2, 2026-11-19): retention is a segmented control.** The four retentions
  were four full-width radio cards, each a row as tall as a setting with a description. They are now one
  row card, "Keep history for" with a segmented control beside it (Forever, 90 days, 30 days, 7 days),
  above the "Keep visits to project pages" row: still a `radiogroup` (named by that visible label) of
  `radio` buttons with `aria-checked`, each its own Tab stop and test id (`history-retention`,
  `data-retention`), so the keyboard path, the busy state (`aria-disabled`) and main's confirmation are
  unchanged. It is drawn as the canvas's segmented control (`.seo-segmented`): a --bg-subtle pill track,
  the chosen segment raised (--bg-surface, --e-raised, --text), Highlight-edged under forced colours.
  When the sheet is too narrow for the four in one line beside the label, the control
  goes under the label, and in the narrowest sheet it is two by two. Rejected: a select (a choice of
  four short values reads better all at once, and the radio rows elsewhere in Settings are radios too);
  arrow keys that check as they move (each shorter retention asks in main's dialog, so moving through
  the group would ask on every step).
- **Scenario: settings-history** (`renderer/__tests__/settings-history.test.ts`) — the Settings view's
  History section shows main's retention and keep-project-pages choice and sends a change; the
  checked choice is main's answer (a cancelled change reverts, with a note); a failed first read
  shows an error with "Try again", never "Loading…" for ever. The retentions are one radio group named
  by its visible label "Keep history for", in one row card with it (a segmented control).
- **Scenario: settings-history-saved-but-not-read-again** — a change main stored but whose settings could
  not be read back says so (`savedUnread`): what is checked is the last read.
- **Scenario: history-project-filter-and-clear-hour** (e2e `browser-polish.e2e.ts`) — with a project
  holding one visited page, the project filter lists only it; "Last hour" asks in main, Cancel keeps
  the rows, Clear removes them.

## New-tab page
- An empty tab's start view shows "Jump back in": up to `JUMP_BACK_IN_MOST_VISITED` most-visited
  pages, then up to `JUMP_BACK_IN_RECENT` other recent ones, from `recent_visits` only. Each tile is
  the page's title and where it is, as text (no favicon, nothing remote), and opens its page in the tab.
  (`jump-back-in-dedupes`, e2e `new-tab-page-jump-back-in`)
  - **The pages of one site share one heading** (surface polish, row 3): a host with two or more of the
    pages is a group under its name, in the order first listed, and its tiles say the path and query. The
    first group's name stands beside "Jump back in". The sites with one page each follow in one group,
    their tiles saying the host; it is headed `JUMP_OTHER_SITES_TITLE` only after another group.
    (`jump-groups-by-site`)
  - **A tile ends with the page's last audit result** when frost has one (`audit-summary.feature.md`):
    the mark, "3 to fix" or "Nothing to fix", and when it was audited. Without one the tile ends at its
    second line. (`jump-tile-audit-result`)
- **The start view, top to bottom:** the glossy app icon (`brand.feature.md`), the `frost` wordmark, a search field,
  the frost tools (Projects, Site Crawl, AI Answers, History: a button each that opens its sheet,
  `start-view-tools`), "Jump back in"
  (when there are visits) or the optional first audit invitation (`help.feature.md`). The field,
  "Jump back in" and the invitation share one width (`min(640px, 92%)`), so their edges line up.
- **One way to say it (Decision, UI polish round 2).** `ADDRESS_PROMPT` ("Search or enter address") is
  the address bar's placeholder and the search field's placeholder and accessible name; the start view
  has no tagline (it repeated the address bar's placeholder under the wordmark). Rejected: a different
  wording for the field ("Search the web…") — two wordings for one action read as two behaviours; a
  product tagline in its place — the field already says what the page is for.
- **The search field is the address bar's path, not a second one (Decision, UI polish round 2).** Both
  fields take their behaviour from one hook (`renderer/hooks/useAddressInput.ts`) over the address
  field's reducer (`address-field.ts`): Enter hands the text, exactly as typed, to `browser.navigate`
  (main makes the URL-or-search decision, the scheme rules and the validation, `main/browser/address.ts`)
  and moves focus to the page; a blank Enter does nothing; the submitted text stays until the
  navigation commits or fails; Escape drops what was typed and selects the field; a blur drops it; focus
  selects everything, and the click that focused keeps the selection. Only the field's frame differs (a
  larger pill with the search glyph, never a security badge: an empty tab has no page). Rejected: a
  field that hands its focus and text to the address bar — the caret would jump from the middle of the
  page to the row on the first key, and the field would be a picture of a field.
- **One focus target (Decision, UI polish round 2).** A new tab still puts the caret in the address bar
  (`tabs.feature.md`, new-tab-focuses-address-bar; Cmd/Ctrl+L), never in the search field: the field
  takes focus only from a click or Tab (its place in the tab order is the page area's). So typing straight after Cmd/Ctrl+T goes where it always went.
- **Scenario: start-search-is-the-address-bar-path** (`renderer/__tests__/start-search.test.ts`) — the
  same keystrokes in the address bar (on an empty tab) and in the search field send the same
  `browser.navigate` inputs (`example.com`, `  two words ` as typed, nothing for a blank Enter) and leave
  the same text in each field after Enter, Escape and a blur; the field is named `ADDRESS_PROMPT`, has it
  as its placeholder, and the start view holds no other text saying it.
- **Scenario: start-search-loads-page** (e2e `browser.e2e.ts`) — on the start view the address bar is
  focused; clicking the search field, typing `127.0.0.1:<port>/a` and Enter loads
  `http://127.0.0.1:<port>/a` in the tab (the address bar shows it, the start view is gone); typing then
  Escape leaves the field empty and focused; non-web input (`javascript:alert(1)`) becomes the search
  URL, as in the address bar.
- **Scenario: start-view-column** (e2e `browser-polish.e2e.ts`) — at the default window, in the window's
  minimum (`NARROW_WINDOW`) with the SEO sidebar open and with it closed: the search field, "Jump back in"
  and the first audit invitation have the same left and right edges, nothing in the start view scrolls sideways, and
  no text in it is cut (`cutText`), but a "Jump back in" site name and a tile's title and second line, which ellipsise by design
  (the tile's tooltip is its full URL).

## Search engines
- `SEARCH_ENGINES` is a typed table of `https:` templates; `{q}` is only ever the encoded query.
  Google is the default; Bing and DuckDuckGo can be chosen. A lone surrogate in the query (typed, or
  a page selection in the context menu) becomes U+FFFD first (`wellFormed`), so encoding never throws.
  (`engine-table-is-https-only`, `engine-url-encodes-query`, `search-url-tolerates-lone-surrogates`)
- The choice is made in the command palette ("Search with …", one action per other engine) and
  stored in `app_settings` (migration `0005_app_settings`); an unknown stored value reads as the
  default. It persists across launches and is a preference (Clear Browsing Data keeps it).
  (`settings-store-search-engine`, e2e `search-engine-persists-across-relaunch`)
- Address-bar prefixes: `g `, `b `, `d ` (lowercase, then whitespace) followed by a non-empty query
  search that engine, whatever the query looks like (`d example.com` is a search). Everything else is
  resolved as before with the chosen engine; non-web input (`javascript:`, `file:`, `data:` …) is
  still a search, never a navigation, with or without a prefix. (`prefix-picks-engine`,
  `prefix-never-navigates`, e2e `d-prefix-searches-duckduckgo`)
- The page context menu's search item names and uses the chosen engine. (`context-menu-uses-engine`)

## Palette
- Registered with `registerPaletteActions` (`browser-polish-palette.ts`): "Find in page" (a tab
  showing a page; refused, with why, while a sheet covers it), "Reopen closed tab" (when the stack is not empty), "Show history" and one
  "Search with <engine>" per engine not in use. (`polish-palette-availability`)

## Router
- `find.open`, `history.list` / `jumpBackIn` / `remove` / `clearAll` /
  `reopenClosedTab` / `show` / `retention` / `setRetention` / `clearRange` (Phase 11) and
  `settings.setSearchEngine` / `setWindowTheme` / `fitWindowButtons` start with
  `enforceSender`, validate their input strictly and fail closed without their service. The engine in
  use reaches the chrome in the browser state, not through a `settings.*` query.
  (`polish-router-guards-and-validates`)

## Returning to History search

- **Scenario: history-with-little-height** — when the SEO Devtools Drawer or the clear
  controls leave too little height, History scrolls to reveal visits and details. The first
  visit comes fully into view on Arrow Down from search and Arrow Up returns to search.
  A short list and the details share the same scroll area. A long list remains bounded so
  details stay reachable. Clear controls remain reachable without clearing anything.

- **Scenario: history-search-to-visit** — Down from Search history moves
  focus to the selected visit without opening it. Up from the first visit
  returns to the field. Leave modified arrows and composing input alone.
  Down does nothing for an empty list, an in-flight read or results for a
  previous search. Enter on a visit keeps its existing behaviour.
- **Scenario: history-empty-recovery** — An empty filtered listing offers
  Clear filters. One activation removes both the project and text filters,
  keeps History open and focuses search. It never clears records. A failed
  first read instead offers Try again, preserving the filters. Neither
  action appears on a genuinely empty history.
