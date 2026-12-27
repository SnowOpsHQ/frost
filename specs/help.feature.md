# Feature: Help, keyboard shortcuts, What's New and Explore frost

Spec: `specs/help.spec.ts` (`HELP_MENU`, `HELP_URLS`, `KEYBOARD_SHORTCUTS`, `SHORTCUTS_SHORTCUT`,
`WINDOW_SHORTCUTS`, `HELP_SHEETS`, `HELP_OPEN_RESULTS`, `HELP_PALETTE_ACTIONS`,
`WHATS_NEW_SEEN_SETTING_KEY`, `EXPLORE_FROST`) and
`specs/whats-new.schema.ts` (`ReleaseNotesSchema`, the `help.*` procedures' schemas). Phase 11 Task 11
(SL-005, SL-117, SL-118, SL-126; plan Decisions 14–15). Each line maps to one named test.

## Decisions
- **No network.** For its plain links Help opens two fixed pages of frost's repository (`HELP_URLS`: the README and a new
  issue) in the system browser, only through `resolveExternalOpen` (allowlisted `https:`, a user
  gesture: a menu click, or a click or key in the asking window for the palette), with nothing
  attached (no query string, no app or system data). The separate, opt-in Feedback sheet
  (`feedback.feature.md`) can open a reviewed GitHub draft. What's New reads notes bundled into the main
  build. Explore frost is a bundled practice page.
- **One shortcuts table.** `KEYBOARD_SHORTCUTS` is built from the features' own shortcut constants;
  only Close Window and Quit, which no feature names, are new (`WINDOW_SHORTCUTS`). The menu test
  checks it both ways, per platform.
- **Copying goes through main.** The chrome never writes the clipboard: Copy version details hands main
  the text on screen with `help.feedback`'s `copy-body`, on a live gesture. Nothing else is copied.
- **Mod+/ is an accelerator only** (like `HISTORY_SHORTCUT`): not reserved in `before-input-event`,
  so a focused page's own Mod+/ (an editor's comment toggle) keeps it. No other frost shortcut,
  reserved key or chrome key handler uses it.
- **What's New after a version change.** `app_settings` keeps the version last shown
  (`WHATS_NEW_SEEN_SETTING_KEY`). A first run (nothing stored) records the running version and shows
  nothing; a run whose version differs from the stored one, and whose bundled notes list the running
  version, shows What's New once (the first chrome to ask takes it) and records the version.
- **Bundled, schema-checked notes.** `apps/desktop/release-notes.json` is imported into the main
  bundle by Vite (no file read at runtime, so a packaged build needs nothing on disk) and checked with
  `ReleaseNotesSchema` at startup (invalid notes: What's New lists nothing) and in a test. A release
  link, if any, is a page under `https://github.com/SnowOpsHQ/frost/` with no query or fragment; the
  chrome asks for it by version, never by URL.
- **Help's own router.** `help.*` lives in `packages/ipc-contract/src/help-router.ts` (every
  procedure `enforceSender` first, inputs and answers schema-checked), registered with one line.
- **Easy to append.** `HELP_MENU.items` is a list with groups; Task 12 appends Export Diagnostics….

## About frost
- **Scenario: about-engine** — see `engine-updates.feature.md`. About frost uses the existing
  update service and displays runtime versions, including when there is no feed.
- **Scenario: about-version-card** (`renderer/__tests__/about-view.test.ts`) — a card holds the app icon,
  the version, the Chromium and Electron versions and Copy version details, which copies exactly those
  three lines and says so (or that it couldn't). Beside it, In this version shows the running version's
  date, title and first three changes, each cut to its first sentence, and opens What's New for the
  rest. Notes for some readers (`note`) are not changes. With no bundled notes for the running version
  that part is left out. Then Updates: its status and actions, as before.
- **Scenario: about-help-actions** (`about-view.test.ts`) — the sheet ends with Export diagnostics… and
  Send feedback, which open those sheets, beside the line that diagnostics are never sent.

## Menu (`apps/desktop/src/main/__tests__/menu.test.ts`)
- **Scenario: help-menu-items** — on every platform the last top-level menu is Help (`role: 'help'`)
  with `HELP_MENU.items` in order and a separator between groups; Keyboard Shortcuts has
  `CmdOrCtrl+/`; each item's click calls its command (Explore frost, shortcuts, What's New, About frost,
  Feedback, Report an Issue and diagnostics in the window the menu acted on, or a link with its `HelpLink`).
- **Scenario: every-menu-accelerator-is-listed** — every accelerator the template sets (hidden
  alternates included), read in spec notation, is a key of `KEYBOARD_SHORTCUTS` on that platform.
- **Scenario: every-listed-shortcut-exists** — every key `KEYBOARD_SHORTCUTS` lists for a platform is
  an accelerator of that platform's template (macOS Quit: the app menu role's own Cmd+Q), and no two
  listed shortcuts share a key.

## Links (`apps/desktop/src/main/help/__tests__/help-links.test.ts`)
- **Scenario: help-links-go-through-resolve-external-open** — each `HELP_URLS` page is allowlisted
  by `resolveExternalOpen` with a gesture and refused without; `openLink` with a gesture opens exactly
  that URL (`shell.openExternal`), without one opens nothing and answers `needs-gesture`; a release
  link opens only a bundled release's checked page, else `unavailable`; a link the policy refuses is
  never opened; the asking window's gesture is spent only once the request names a page to open.

## Release notes (`apps/desktop/src/main/help/__tests__/release-notes.test.ts`)
- **Scenario: release-notes-valid-and-current-version-present** — the bundled notes pass
  `ReleaseNotesSchema` and list `apps/desktop/package.json`'s version; the schema refuses a link off
  frost's repository, a query string, an item over 200 characters, more than 10 items, 51 releases and
  a repeated version.
- **Scenario: release-note-highlights** — an item can be plain text or a highlight with a short lead
  and supporting text. The joined sentence has the same 200-character limit as a plain item. Older
  entries need no conversion. A highlight marked `note: true` speaks to some readers only ("On alpha.3
  or earlier?"): What's New shows it apart from the changes.
- **Scenario: release-notes-match-current-tag** — the first entry in What's New matches the
  desktop package version and links to its exact `v<version>` GitHub release. Changelog keeps
  prior published releases in order with their original links. Omit tags that never shipped.
  A two-digit prerelease such as `0.1.0-alpha.11` appears ahead of `0.1.0-alpha.9`.
- **Scenario: release-notes-bundled-not-read-from-disk** — `main/help` imports the JSON statically and
  never reads a file (no `fs`, `readFile` or path to the notes at runtime).
- **Scenario: whats-new-once-after-version-change** — first run: records the version, shows nothing;
  same version: nothing; another stored version: shows once, then records the running one; a version
  with no notes: nothing; a failed read: nothing; a stored value that is not a version (read as `''`)
  counts as another version: shown once, the running version recorded; a running version that is not
  a version (`app.getVersion()`) turns What's New off: nothing read, stored or shown, and
  `currentVersion` is `null`.

## Router (`packages/ipc-contract/src/__tests__/help-router.test.ts`)
- **Scenario: help-router-enforces-sender** — every `help.*` procedure refuses a non-app sender
  before its service is called; without the service it fails closed.
- **Scenario: help-router-validates** — `openLink` takes only `help`, `issue` or `release` with a
  version (never a URL); `watch` takes `sinceSeq`; the sender's window is passed to `watch` and
  `openLink`; answers are schema-checked (a service answer outside the schema is refused).

## Chrome
- **Scenario: shortcuts-groups** (`renderer/__tests__/shortcuts-view.test.ts`) — six groups in cards, in
  the table's order: frost, Tabs, Window, Page, Zoom, Find in page; two columns, one when the sheet is
  narrow. Each key has its own cap, as this platform names it. A shortcut's first keys stand on the
  right, its other ones under its label ("Also F5"). The note about focus stands under Page, the group
  it is about.
- **Scenario: shortcuts-filter** (`shortcuts-view.test.ts`) — Find a shortcut, in the sheet's header,
  keeps the shortcuts whose label, group or keys hold every word typed, and drops empty groups. A status
  line says how many are left (heard, not shown) or, in words on screen, that none match. The sheet still
  opens with focus on its title, and Esc closes it from the field too, giving focus back to the page.
  Opened again, the field is empty.
- **Scenario: whats-new-highlights-and-changelog** (`renderer/__tests__/whats-new-view.test.ts`) —
  What’s New features the first bundled release once, with a Latest label, version, date, title and
  highlights visible on open. Changelog lists the remaining releases in order. Each starts collapsed
  with its version, date and title visible. Expanding a row reveals its notes and, only when supplied,
  its GitHub action. Opening a row never opens a link. Link failures appear by the action.
  Dates keep their calendar day in every time zone.
- **Scenario: whats-new-timeline** (`whats-new-view.test.ts`) — the latest release starts a dated
  timeline with an accented marker. Each highlight's lead is emphasized, with no icon. Notes for some
  readers follow the list of changes, in a smaller paragraph each.
  Earlier releases keep their complete text in expandable Changelog rows, with quieter markers. Closed,
  a row is one line: date, version, title. It wraps when the title is long or the Page Column narrow.
  Dates sit left of the line and move beside the version or below it when the Page Column is narrow.
  The year stands with the first date, and again only where it changes.
- **Scenario: whats-new-short-history** (`whats-new-view.test.ts`) — omit Changelog with fewer than
  two releases. Show the running version separately if it differs from the latest. Empty notes and
  an unavailable answer each have a short message.
- **Scenario: whats-new-shown-once-across-remounts** (`renderer/__tests__/whats-new-view.test.ts`) —
  `help.takeWhatsNew` is asked once per chrome (a module-level promise), even when the sheet mounts,
  unmounts and mounts again (StrictMode); a `true` answer shows What's New once, after the active tab
  stopped loading (a restored tab's new document never closes it before it was seen); a later new
  document closes it like the other sheets; a later mount does not show it again.
- **Help sheets, one at a time** (e2e `help-shortcuts-sheet`) — opening a Help sheet closes Settings
  (unless a sign-in waits for its confirmation there: the Help sheet then stays shut), Projects, the
  screenshot editor and History; any of those opening closes it; another tab or a new document in
  this one closes it.
- **The screenshot editor is one of the sheets** (whole-branch review; `screenshot-editor-one-sheet-at-a-time`
  in `renderer/__tests__/screenshot-editor-sheets.test.ts` and `e2e/screenshots.e2e.ts`) — opening it
  closes Settings (unless a sign-in waits there: the editor then stays shut), Projects, History and
  the Help sheets; any of those opening closes it. Projects tells the others on every open request,
  the first one after start included (`onProjectsOpened`; `projects-open-requests-are-told-from-the-first`).
- **Scenario: a-replacing-sheet-keeps-focus** (`renderer/__tests__/sheet-focus.test.ts`) — a Help sheet or
  Settings closed by another sheet opening does not give focus to the page: the new sheet keeps it; closed
  on its own with focus inside, it still does.
- **Focus arrives with the sheet** (e2e `whats-new-after-version-change`) — a Help sheet focuses its title or
  first field in the commit that shows it, so Esc pressed at once closes it instead of reaching the Address Bar.

## Explore frost (supersedes the new-tab checklist in Phase 11, Decision 15)

- **Scenario: start-view-first-audit** (renderer `start-view.test.ts`) — keep Start Search and the
  focused Address Bar available without setup. On a fresh empty tab offer a short explanation and one
  optional sample action, then a quiet dismissal. No checklist, meter, agent or project queries.
  Jump Back In takes priority when visits exist. Remember dismissal (including a prior checklist
  dismissal) or the first successful real audit across launches with a local boolean only. Ignore
  malformed storage, retain the choice in memory if storage fails, and return focus to Start Search
  after dismissal. Sample use, failed loads and pending audits do not count.
- **Scenario: explore-sample-audit** (renderer `start-view.test.ts`, e2e `browser-polish.e2e.ts`) —
  the Start View action, Help › Explore frost and the Command Palette open one Help Page-Column Sheet
  using the existing focus, Escape, sign-in and sheet replacement behavior. Help stays available after
  dismissal. Use a clearly labeled, bundled sample article. No navigation, web view, network contact,
  capture, model use, added history or Jump Back In entry. It never edits the open page.
  A single heading order check uses the same detector as `heading-level-skipped` in `seo-rules.feature.md`.
  Lay it out as frost is: beside the page, a card holds the result, the heading outline, why it matters
  and the fix (above the page when the sheet is narrow). The outline shows the gap where the H2 should be
  ("Missing level"), and the page marks the heading that skips it ("H3, expected H2"). The page shows its
  H1/H3/H2 labels and that mark from the start; Show headings (a toggle) hides and shows them. Users can
  try changing the H3 to H2. Recheck the actual heading sequence, announce
  the result, allow undo and reset on close. On a blank tab with Overview visible, show the matching
  outline there too. Label the SEO Sheet “Sample audit” and its footer “Practice only”. Omit the
  live audit action. The practice page works independently with the SEO Sheet collapsed. Enter a web
  address comes first under the page, then the optional tools as quiet links, with Search Console only
  when configured.
- **Scenario: explore-return** (e2e `browser-polish.e2e.ts`) — exit to the Address Bar, navigate normally,
  and see Jump Back In on the next new tab. Reopen from Help or the palette. A new tab closes the sample.
  The sheet and its controls reflow at the minimum window width.

## End to end (`apps/desktop/e2e/browser-polish.e2e.ts`)
- **Scenario: help-shortcuts-sheet** — Help › Keyboard Shortcuts opens the sheet listing every group,
  with nothing cut at the narrowest window; Esc closes it, from the filter too; the palette's "Keyboard shortcuts" opens it too; History, Settings and a page load
  close it, and it closes History and Settings; Help › frost Help hands exactly
  `HELP_URLS.help` to a stubbed `shell.openExternal`.
- **Scenario: whats-new-after-version-change** — a first launch shows no What's New; after the
  stored version is changed, the next launch shows it with the running version's notes; closed, the
  launch after shows nothing.
- **Scenario: whats-new-changelog** — searching for “changelog” in the Command Palette opens What’s
  New. The latest highlights stay visible while the keyboard opens and closes an earlier release.
  Opening the sheet again starts with earlier releases collapsed.

- **Scenario: shortcuts-compact-header** (Electron) — At the smallest window
  with the SEO Sheet open the Keyboard shortcuts heading fits in one
  line beside Close. Give the filter a full line of its own so its prompt
  is readable. Find and Esc keep their behavior.
- **shortcuts-compact-header** also includes reaching and scrolling the
  shortcut list with the keyboard after the filter and Close. The scroll
  region is named and shows a focus indicator. Esc still closes the sheet.
