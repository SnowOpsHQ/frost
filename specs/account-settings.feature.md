# Feature: the Settings view (account, plan, telemetry and Search Console)

Spec: `specs/account-settings.spec.ts` (`SETTINGS_SECTIONS`, `SETTINGS_OPTIONAL_SECTIONS`,
`settingsSectionsShown`, `settingsLanding`, `SETTINGS_SCROLL_SPY`, `settingsSectionInView`, `SETTINGS_TITLE`, `SETTINGS_MENU`,
`SETTINGS_PALETTE_ACTIONS`, `FEATURE_LABELS`, `SETTINGS_CONFIRM_ARM_MS`, `SETTINGS_RETRY`,
`SPAN_ATTRIBUTE_WORDS`, `SCRUB_RULE_WORDS`, `ACCOUNT_SETTINGS_TEXT`, `TELEMETRY_SETTINGS_TEXT`,
`GSC_SETTINGS_TEXT`, `MAX_PENDING_SETTINGS_WATCHES`) and `specs/account-settings.schema.ts`
(`SettingsViewWatchInputSchema`, `SettingsViewStateSchema`), driving the main-side contracts
`specs/account-state.schema.ts`, `specs/telemetry-consent.schema.ts`, `specs/telemetry-privacy.spec.ts`
and `specs/gsc.spec.ts`. Phase 4 Task 9. Review focus "Telemetry UI matches behaviour" and "A website or
another app cannot sign the user in to someone else's account" (the in-app confirmation). Each line maps
to one named test.

## Decisions
- **A sheet over the page column, like History.** While Settings shows it fills the page column and the
  page area is laid out zero-high, so the tab's view (drawn above the chrome) never covers it; the floating view
  with the find bar is taken away too (as for History; `floating-view.feature.md`). At most one of History and Settings shows: opening one
  closes the other. It closes on Close, Esc, another tab shown or a new document in this one (as
  History). **While a sign-in waits for its confirmation** page changes and History do not close it
  (History is closed instead), and Close or Esc cancel the sign-in (main revokes the exchanged token)
  before closing: a waiting confirmation is never hidden. When the sheet closes with focus inside it,
  focus goes to the page, else to the address bar, unless another sheet replaced it (that sheet keeps
  focus; `help.feature.md`, `a-replacing-sheet-keeps-focus`).
- **Opening.** The palette ("Settings", "Sign in to frost" while signed out, "Search Console
  settings", "Telemetry settings", each on its section) and the menu item "Settings…" (`SETTINGS_MENU`,
  Mod+,: the macOS app menu, elsewhere the end of Edit). The menu is main's, so main signals the chrome
  through the account's `account.settingsWatch` long-poll: a counter **per app window**
  (`SettingsViewStateSchema`; the window the menu acted on, else the focused one), not `BrowserState`
  (the request belongs to Settings alone, and a field there would change a shared, strictly-validated
  state every feature parses). Main also gives that window's chrome keyboard focus. A sign-in that
  reaches `confirming` opens Settings on Account by itself (main has focused the window) and focuses the
  question, so the confirmation is in view and announced.
- **A visible way in.** The App Settings gear (`SETTINGS_BUTTON`) sits below the scrolling buttons
  at the foot of the SEO Rail. A click is the palette's "Settings": it asks for Account
  (`requestSettings('account')`) and focus moves into the sheet. Clicking it while Settings already shows
  asks again (focus returns to the section); it is not a toggle (no `aria-pressed`), because a sign-in
  waiting for its confirmation may hold the sheet open and that rule lives in one place (`holdsSheet`,
  Close and Esc). It is a `.tool` like the row's other tools and, like them, never a window drag area.
- **Unconfigured sections are left out (UI polish round 2, 2026-11-19).** A build with no account
  service or no Search Console client used to give each its own top section saying only "… isn't
  configured in this build". Such a section has nothing to set, so once main says so (`account.watch`
  answers `unconfigured`; `gsc.watch` answers `configured: false`) it is left out of the section list
  and the sheet (`SETTINGS_OPTIONAL_SECTIONS`, `settingsSectionsShown`). Its "Search Console settings"
  palette action goes too, even from an already open palette. Until main has answered it
  shows, with "Loading…" (the UI never guesses). Rejected: a compact muted "not available" line in
  place (still two headings and two list entries with nothing to do, at the top of the sheet), and
  moving them to the end (the list would reorder itself by build). **Where requests land:** a request
  for a section that is not shown lands on the first shown one, the top of the sheet
  (`settingsLanding`); the reducer keeps the section asked for, and the sheet resolves it as it
  renders, so the gear (`SETTINGS_BUTTON.section` stays `account`), the menu's Settings…, Mod+, and the
  palette's "Settings" all open the sheet at its top in such a build, focused on that section's
  heading. "Search Console settings" is offered in the palette only while its section is shown
  (`whileShown`); "Sign in to frost" already needs `signed-out`. Explore frost also offers Search Console
  only when configured.
- **The section list follows the scroll (2026-11-19).** The list marks (`aria-current`) the section in
  view, not only the one last asked for: the last whose heading is at or above a third of the content's
  height from its top, the first while none is, and the last once the content is scrolled to its end
  (`SETTINGS_SCROLL_SPY`, `settingsSectionInView`). A section asked for (a click in the list, the gear,
  the palette, the menu) is current at once, even when the content cannot scroll its heading to the
  top, and stays current until the content is scrolled again. The section in view is worked out again,
  without a scroll, when the sections shown change (main's late answer leaves one out) or the content
  is resized, so the list always marks a shown section; a section asked for that is still shown stays
  current through either.
- **What you can change comes first (surface polish, 2026-12-22).** The section list has three captioned
  groups (`SETTINGS_GROUPS`): General (Account, Appearance, History), Privacy (Telemetry, AI checks) and
  Search data (Search Console, Data sources, Locations). The sheet keeps that order, so the choices that
  work in every build lead and the providers a build cannot offer come last; within Data sources a
  provider that is not available goes after the ones that are. Account keeps the first place where a
  build has it, so the gear still lands on the top. The theme leaves the header for Appearance, a
  radio group in a row card. In a narrow sheet the list is one wrapping line and the captions are for
  assistive technology only. Rows of one section share a card.
- **Telemetry says what is sent as a list, and what applies to both once (2026-12-22).** Each switch
  lists its facts by name: Sent and Never sent (usage), Sent and Scrubbed (errors). No item of the
  earlier paragraphs is dropped. The IP address is said once, above both switches so that it is read
  before the first is turned on, and so is the missing endpoint when neither channel has one; when only
  one lacks it, the note stays beside that switch. Each switch's description names its facts, its note and
  that line.
- **Telemetry's "no endpoint" notes are quiet (2026-11-19).** "This build has no endpoint for this, so
  nothing is sent" is information, not a warning (nothing is wrong and nothing is sent): it is muted text
  (still in the switch's description), not an amber notice. The
  run-only notice ("Saved for this run only") stays a notice: it says a choice will not last.
- **The confirmation cannot be clicked by accident.** Its button says "Confirm sign-in" (not "Sign in"),
  sits inside the confirmation card after Cancel (not where Sign in was), and takes no activation for
  `SETTINGS_CONFIRM_ARM_MS` after it appears and again after the window regains focus or becomes
  visible (`aria-disabled`, so it keeps focus; the click handler checks too).
- **The UI shows what main answers, never a guess.** Account and Search Console follow `account.watch`
  and `gsc.watch` (one shared watch each for the whole chrome, retried with `SETTINGS_RETRY` backoff); a
  telemetry switch shows `telemetry.state` and then each `setConsent` answer. Until main has answered the
  section says "Loading…" (no switches); a failed read says so and is retried with backoff. A button
  whose call runs is `aria-disabled` (focus stays on it); nothing changes on screen until main answered.
  A read that fails after a good one keeps what it showed and says it may be out of date (Telemetry, History,
  Data sources, Locations).
- **Focus outlives its control.** A button that goes with what it did (Connect, Cancel, Sign out, Try again)
  gives focus to its section's heading, never to the page's body, out of reach of Esc; focus the user has
  moved stays (`hooks/useFocusKept.ts`).
- **An error says no more than was recorded.** `network` is also a server's 5xx or 429, and `cancelled` any
  error the browser came back with, so neither message names one cause.
- **Telemetry copy is derived from what can be sent.** Usage lists every `SPAN_ATTRIBUTE_ALLOWLIST` key
  in plain words (`SPAN_ATTRIBUTE_WORDS`); errors list what `SCRUB_RULES` remove (`SCRUB_RULE_WORDS`).
  The receiving server seeing the IP address, as with any request, is said once for both.
- **Gestures.** Sign in, the confirmation's button and Connect call `account.signIn`,
  `account.confirmSignIn` and `gsc.connect` from the click itself (main needs a live user gesture in
  the window). A `needs-gesture` answer asks to click again.
- **No secret reaches the chrome**, so none is shown: the account is its email, name and plan; Search
  Console is "Connected" with no Google account name (by design: frost never asks Google for one).
- **Renderer constraints.** Strict CSP and Trusted Types: no `style=` attribute, no Zod (types only from
  `*.schema.ts`; values from this Zod-free spec and `gsc.spec.ts`). Its own stylesheet
  (`settings.css`); the page-area rule uses `:has()` there instead of shared hooks.

## View models (`apps/desktop/src/renderer/__tests__/account-view.test.ts`)
- `account-view-unconfigured` — `unconfigured` says accounts aren't configured in this build and offers no button.
- `account-view-signed-out` — `signed-out` offers Sign in; each `ACCOUNT_ERRORS` value has its own message.
- `account-view-awaiting-browser` — shows the fingerprint with "Your browser should show the same code" and Cancel.
- `account-view-confirming` — asks "Sign in to frost as <email>?" with the fingerprint, Cancel then "Confirm sign-in".
- `account-view-signed-out-says-free` — signed out says frost is free and open source, that the agent and Search Console need no account, and that signing in is only for sync; no copy anywhere in the section mentions Pro or upgrading (2026-10-29).
- `account-view-signed-in-plan` — email, name, plan badge, what the account adds (`ACCOUNT_FEATURES`: sync) in plain words (included or not), Refresh and Sign out; the initial is the name's first character (a whole grapheme).
- `account-view-entitlement-status` — active, grace ("Offline — your account's features stay available until <date and time>"), expired and invalid (sync is off, with a reason that does not claim it is only offline), none (checking); no line names a plan to buy.
- `account-view-keychain-notice` — memory-only shows the no-keychain notice while a sign-in or account exists.
- `account-view-sign-in-results` — each `SignInResult` but `started` has a message.

## Confirmation arming (`apps/desktop/src/renderer/__tests__/settings-arming.test.ts`)
- `confirm-arms-after-delay` — the button arms `SETTINGS_CONFIRM_ARM_MS` after it appears, not before.
- `confirm-disarms-on-focus` — the window regaining focus or becoming visible starts the delay again; dispose stops it.

## Telemetry (`apps/desktop/src/renderer/__tests__/settings-telemetry-view.test.ts`)
- `telemetry-view-two-toggles-default-off` — usage and errors, each with what is sent, off by default; the line above both says once that the server sees the IP address.
- `telemetry-view-copy-follows-allowlist` — the usage copy names every `SPAN_ATTRIBUTE_ALLOWLIST` key's words and the errors copy every `SCRUB_RULE_IDS` value's; the word tables have exactly those keys.
- `telemetry-view-reflects-main` — the switches show `consent` exactly; before main's first answer the section is "Loading…" with no switches.
- `telemetry-view-read-failure` — a failed read shows an error with no switches; retries back off (`settingsRetryDelay`); one after a good read keeps the switches and says they may be out of date.
- `telemetry-view-not-configured` — a channel this build has no endpoint for says nothing is sent (the switch still works, the note describes it); with neither configured the line above both says it once and neither switch does.
- `telemetry-switch-is-described` (`settings-telemetry.test.ts`) — each switch is described by every fact, its own note and the line on both, which stands before the first switch.
- `telemetry-note-is-quiet` (`settings-telemetry.test.ts`) — the "no endpoint" note is muted text in the switch's description, not a notice; the run-only note stays a notice.
- `telemetry-view-run-only` — `persisted: false` says the choice is saved for this run only.

## Search Console (`apps/desktop/src/renderer/__tests__/settings-gsc-view.test.ts`)
- `gsc-view-unconfigured` — not configured in this build, no button.
- `gsc-view-never-needs-an-account` — Search Console is not gated (2026-10-29): whatever `entitled` says, the section offers Connect, Cancel or Disconnect as for any status, never a link to Account, and no copy mentions Pro.
- `gsc-view-connect-disconnect` — not connected offers Connect and explains read-only access; connecting offers Cancel; connected offers Disconnect.
- `gsc-view-errors-and-keychain` — each `GSC_ERRORS` value and each `GscConnectResult` but `started` has a message; memory-only shows the keychain notice only while connected or connecting.

## Shared watches (`apps/desktop/src/renderer/__tests__/settings-store.test.ts`)
- `watch-store-shares-one-poll` — two subscribers share one long-poll; each answer reaches both; the last unsubscribe stops it.
- `watch-store-backs-off` — failed polls are retried after `settingsRetryDelay` delays; a success resets them.

## Sections shown and the section list (`apps/desktop/src/renderer/__tests__/settings-nav.test.ts`)
- `settings-sections-left-out-when-unconfigured` — every section shows while main has not answered or says it is configured; Account is left out once the account is `unconfigured`, Search Console once it is not `configured`, and the rest keep `SETTINGS_SECTIONS` order.
- `settings-sections-are-grouped` — the list has three named groups holding every shown section once, in the sheet's order; a section left out leaves its group, and the captions are its group's name.
- `settings-theme-is-a-choice` — Appearance's Theme is a radio group of System, Light and Dark showing the saved choice; choosing one applies it at once and checks it alone. The header has no theme control.
- `settings-request-lands-on-a-shown-section` — a request for a shown section lands there; one for a left-out section lands on the first shown one.
- `settings-section-in-view` — the last heading at or above a third of the visible height is current, the first while none is, the last at the end of the scroll; content that does not scroll keeps the first.
- `settings-sheet-leaves-out-unconfigured` — with accounts `unconfigured` and Search Console not `configured`, the sheet has no Account or Search Console entry or section; the gear's request lands on Appearance (current, its heading focused); a request for Search Console does too.
- `settings-focus-outlives-its-control` — Connect, Cancel, Disconnect and Sign in, each gone once main answered: focus is on the section's heading; focus moved to the list meanwhile stays there.
- `settings-nav-follows-the-request` — a request marks its section current (`aria-current="true"` on it alone), and a click in the list marks the clicked one.
- `settings-nav-survives-a-section-leaving` — scrolled (not asked) to Search Console while main has not answered, then main says Search Console is not configured: with no scroll, exactly one shown section is current.
- `settings-nav-keeps-a-request-through-layout` — Locations asked for near the end of the content; Search Console then left out (the content shorter, its scroll clamped) and the content resized (clamped again): Locations stays current through both scrolls the layout caused; a scroll by the user afterwards hands the list back to the section in view.
- `settings-nav-keeps-a-request-when-the-clamp-is-seen-first` — the other ordering of the same layout: Locations asked for; the content already shorter and its scroll clamped when the sheet works out the list again for Search Console leaving, the clamp's scroll event only after that; then the content resized with its clamp seen by the resize before its scroll event (a `ResizeObserver` stands in for jsdom's missing one): Locations stays current through both; a scroll by the user to the top hands the list back to Account. The one test guards the scroll handler's clamp branch and `recompute`'s pin together, not either alone.
- `settings-nav-keeps-a-request-through-a-resize-seen-last` — Locations asked for, then the content resized and its scroll clamped, the scroll event before the resize is seen: Locations stays current; a scroll by the user to the top hands the list back to Account.
- `settings-target-survives-async-content` — keep a requested heading in view as sections finish loading above it. A user scroll releases the request.

## Opening and closing (`apps/desktop/src/renderer/__tests__/settings-open.test.ts`)
- `settings-opens-on-request` — a request opens Settings on its section and asks for focus each time.
- `settings-closes` — Close and Esc close it; History opening closes it; opening it closes History.
- `settings-closes-with-the-page` — another tab or a new document closes it, unless a sign-in waits for its confirmation.
- `settings-hold-keeps-confirmation` — while a confirmation waits, History opening does not close it, and Close / Esc cancel the sign-in before closing.
- `settings-opens-for-confirmation` — the account entering `confirming` opens it on Account; staying there does not re-open it.
- `settings-menu-seq` — main's counter opens it on each change after the first value seen.

## The SEO Rail's button (`apps/desktop/src/renderer/__tests__/settings-button.test.ts`)
- `settings-button-requests-account` — the SEO Rail's gear (`SETTINGS_BUTTON`) asks for Account with a click, each time: with Settings closed it opens on Account and focuses the section, and with it open (on another section) it asks again and focus returns to Account; it never closes the sheet.
- `settings-button-is-a-plain-tool` — the gear is a `.tool` button named "Settings" with the title `SETTINGS_BUTTON.title`, first in the SEO Rail's foot (the names toggle alone follows it), and it is not a pressed toggle (no `aria-pressed`).

## Palette (`apps/desktop/src/renderer/__tests__/settings-palette.test.ts`)
- `settings-palette-actions` — the four actions, in the Browser group, each open its section and move focus themselves; "Sign in to frost" is offered only while signed out; "Search Console settings" only while Search Console is shown (not once main says it is not `configured`).
- `settings-palette-follows-main-while-open` (also mounted: `__tests__/palette-settings-live.test.ts`) — while the palette is open, main's answer that Search Console is `configured: false` (or that the account is no longer signed out) re-resolves its list: "Search Console settings" (and "Sign in to frost") drop out without typing or closing; the palette releases its own subscriptions when closed (other consumers, such as the Settings slot, may keep watching).
- `settings-palette-registers-with-others` — they register beside the built-in and browser-polish actions with no duplicate ID.

## Main (`apps/desktop/src/main/account/__tests__/settings-requests.test.ts`)
- `settings-requests-show-bumps-and-focuses` — `show(windowId)` raises that window's counter only, answers its waiting watches and focuses its chrome; without a window ID the focused app window's; no app window, nothing.
- `settings-requests-watch-long-polls` — `watch` answers at once for an older counter, else at the next change; aborting releases it; more than `MAX_PENDING_SETTINGS_WATCHES` answer the oldest early.
- `settings-menu-item` — the menu has "Settings…" with Mod+, (the app menu on macOS, Edit elsewhere) and its click calls `showSettings` with the window it acted on.

## Router (`packages/ipc-contract/src/__tests__/account-router.test.ts`)
- `settings-watch-passes-window-id` — `account.settingsWatch` hands the service the sender's `windowId`; without the account's settings requests it is a masked internal error; it long-polls (`WATCH_TIMEOUT_MS`).
- `settings-watch-output-is-strict` — the answer is exactly `{ seq }`; anything else is a masked internal error; the input is strict.

## End to end (`apps/desktop/e2e/settings.e2e.ts`, fakes `fake-backend.ts`, `fake-telemetry.ts`, `fake-google.ts`)
- `settings-opens-from-palette-and-menu` — the palette's "Settings" and the menu item (its accelerator Mod+,: a synthetic key never reaches the native menu, so the item is clicked) open the sheet on Account with focus there; Esc and Close close it; History and Settings never show together; "Sign in to frost" is offered while signed out.
- `settings-opens-from-the-rail-button` — clicking the SEO Rail's gear opens the sheet on Account with focus there; clicking it again with the sheet open asks again (focus returns to Account after moving to another section) and does not close it; Esc closes it.
- `settings-button-tab-order` — Tab from the preceding SEO Rail control reaches the gear and Shift+Tab returns to it. its name is "Settings" and its title is `SETTINGS_BUTTON.title`.
- `settings-nav-follows-scroll` — scrolled to the end, Locations is the current entry (and Account is not); scrolled to Data sources' heading, Data sources is; a click on Telemetry marks it and focuses its heading.
- `settings-unconfigured-build` (a second launch with no account service or Search Console client) — the sheet lists no Account or Search Console entry or section; the gear opens it at the top (Appearance current and focused); the palette offers "Settings" but not "Search Console settings".
- `settings-sheet-not-covered-by-page` — while Settings shows, the tab's view is zero-high (nothing drawn over the sheet).
- `settings-sign-in-needs-confirmation` — Sign in opens the authorize page; after the browser leg the view asks "Sign in to frost as <email>?" with the fingerprint the browser shows, the question focused; an immediate click and Enter on "Confirm sign-in" do nothing; Esc does not hide it silently (it cancels, tested in the unit tests); a deliberate click after the delay signs in; then the account shows as active.
- `settings-telemetry-toggles-follow-main` — the switches start off, show main's answers, and keep their state across a restart on the same profile.
- `settings-search-console-connect-disconnect` — Connect (no plan needed: on the default `free` plan as on any) opens Google's read-only consent; after the browser leg the view shows Connected; Disconnect revokes and shows Connect again.

## App Settings in a compact Page Column

- **settings-compact-controls** (Electron) — At the smallest window with the
  SEO Sheet open, the section list uses at most two rows for six sections
  or three for eight. The labels fit, and the content owns most of the
  height below the header. All three Theme options share one line. The
  four History retention choices still form two pairs.
- **settings-keyboard-choices** (Electron) — Tab enters Theme at the selected
  option. Unmodified arrow keys move and select, wrapping at either end.
  Home and End reach the first and last option. The rest of the group
  takes no extra Tab stops. In History retention and AI checks the same
  keys move focus **only**, preserving the separate Tab stops, the explicit
  Enter or Space to request a change and main's confirmation. Simply
  exploring the choices must never change consent or request a deletion.
- In **settings-keyboard-choices**, the AI checks radio group contains
  three radios. The wrappers that lay out the rows have no list item role.
