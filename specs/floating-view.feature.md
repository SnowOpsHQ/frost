# Feature: the floating view (Find Bar and Permission Prompt Bar over the page)

Spec: `specs/floating-view.spec.ts` (Zod-free: `FLOATING_PROCEDURES`, `FLOATING_GEOMETRY`,
`floatingBounds`, `FLOATING_IDLE_MS`) and `specs/floating-view.schema.ts` (`FloatingStateSchema`, the
`floating.*` inputs). `docs/plans/surface-polish.md`, Decision 2. What Find does is in
`browser-polish.feature.md`; what a permission request is and what an answer does is in
`permissions.feature.md`; who may call what is in `ipc-sender.feature.md`. Each scenario maps to one named test.

## Why a view
A tab's page is a native view drawn above the chrome's DOM. Something that lies over the page has to be a
native view too. Decision 2 allows **one**, small, for exactly two surfaces: the Find Bar and the Permission
Prompt Bar. The Command Palette, sheets and menus stay where they are (`command-palette.feature.md`).

## Rules
- **One per window, at most.** Made by `createFloatingView()` (`window.ts`) the first time a tab has something
  to show, reused after that, and closed (`webContents.close()`) once it has had nothing to show for
  `FLOATING_IDLE_MS`, or with its window. Empty, it holds no page text: its state is `{find: null, prompt: null}`
  and its page renders nothing. If its renderer dies while it is needed, a new one is made (at most three times in
  a minute; after that the next thing to show makes one).
- **Hardened like a page, trusted less than the chrome.** `sandbox`, `contextIsolation`, `webSecurity` on,
  `nodeIntegration` off, `disableDialogs`, `focusOnNavigation` off (its loading takes no focus); the default session, so the chrome's CSP, Trusted Types and `app://`
  rules; it loads `FLOATING_VIEW_URL` and nothing else, ever: every navigation, redirect and frame navigation is
  refused, `window.open` is denied without opening anything outside, and a `<webview>` is refused. Its preload is
  its own (`preload/floating.ts`): the bridge sends `FLOATING_PROCEDURES` only. Main's sender guard is the rule;
  the preload is a second fence. "Less" is about what it may call only: it has the chrome's origin, `app://app`, so
  it shares the chrome's storage with it, and nothing keeps one page from reading what the other stores there. (It
  stores nothing itself.) A host of its own would.
- **It shows one tab: the visible one.** Its state is the active tab's, read when asked; a tab in the
  background is never in it. `key` names the tab, request and Find it is about.
- **Its place is main's.** `floatingBounds` computes it from the window's size, the page area and where the
  Address Bar starts, clamped to the window. The view reports one number, the height its content needs, for the
  `key` it was shown; a report for another key is dropped, and the height is clamped to the room there is. The
  chrome can say that something of its own covers the page (`covered`), which can only take the view away, and
  where the Address Bar starts, which is clamped. No page has a say.
  - Find is at the page's top right corner, `inset` from its edges. It makes way for the active match: where that lies
    under it, Find goes to the first of the page's other corners where all of it is clear (top left, bottom right,
    bottom left); in a page too small for that, to the corner with the most room above or below the match, and is as
    high as that. It goes back once the match is elsewhere, so steps between matches it doesn't cover never move it. Where the match is
    is the page's word: it only chooses between these places, and none while a request is in the view.
  - A request alone hangs under the Address Bar at `cardTop`: over the tab strip, where no page can draw.
  - Both at once: Find keeps its place, its field and the focus; the request is asked in the same view right
    under Find's top row, and Find's list is not drawn until it is answered, so nothing the page controls can
    move the answers.
- **Drawn above the page, always.** The view is added after the page's view, and raised again in the same tick
  whenever a page's view is attached. A page can't draw over it, find it, read it, focus it or send it input:
  it is another WebContents in another process and session.
- **Its bounds are what is painted.** The card fills the view edge to edge (its edge is drawn inside, no shadow
  around it), so no transparent margin swallows a click meant for the page and none passes through. Only the
  few pixels outside each rounded corner are neither: they belong to the view and do nothing.
- **Away, not hidden under something.** When the view must not be seen it is removed from the window: nothing
  to show; no page on screen (an empty tab, an error or crash panel); the tab in HTML fullscreen; `covered`; the
  page area folded to nothing. A pending request stays pending meanwhile, with its timeout, and the tab strip's
  dot says so, on the active tab too.
- **The chrome knows where it is** (`BrowserState.floatingAt`, its rectangle while it is on screen): what of the chrome's it
  lies over can wait (`agent-panel.feature.md`, The waiting request).
- **A request is shown once it has been measured.** So the card never moves under the pointer on its first
  frame. Find is shown at once at `startHeight` and grows.

## When Allow counts
Main has the last word, the card the first; both must agree (`permissions.feature.md`, When Allow counts).
`placement` is a number main raises whenever the view, or what is around it, changes: it is shown, hidden,
moved, resized or raised; the request changes; the tab changes; the window moves, resizes, is minimised,
restored, hidden, shown, focused or blurred, or enters or leaves fullscreen; the view itself gets or loses the focus. `floating.answerPermission` names
the `placement` it saw. Main takes an Allow only if the view is on screen now, the id is the shown request's and
the active tab's, the `placement` is the current one, and it has stood for `PROMPT_ARMING_DELAY_MS` by main's
own clock. Block and "Not now" need the shown request's id and nothing else.

**The press that brings the focus here never allows.** With the focus in the page or the chrome, pressing the mouse on
Allow first moves the focus to the view, which starts the wait again, in the card and in main: that press is refused, Allow
is drawn waiting and is ready again after one `PROMPT_ARMING_DELAY_MS`, and the next press counts. (The old bar did the same
with the focus in the page.) So a popup of the page's own can't pass its click on to Allow, as the page has the focus
while it is open.

## Focus
- Opening Find focuses the view and its field. A request never moves focus: the chrome announces it (a live
  region) with how to reach it.
- **From the Address Bar.** While the view is on screen the chrome has one more stop right after the Address
  Bar, not drawn; moving on to it sends focus into the view (`browser.enterFloating`). Tab from the view's last
  control goes on to the page, Shift+Tab from its first back to the Address Bar (`floating.leave`). Entering
  with the keyboard puts focus on the card itself, not on an answer, and starts the arming wait again. Entered like
  this, it gives focus back to the Address Bar.
- **Closing gives focus back where it was**, page or chrome, if the view still has it; if the user has moved
  it, it stays there. So too when Find closes and a request stays: the request doesn't get the user's typing. If a
  request is answered while Find is open, focus stays in the view, in Find's field, or on the next request's card.
- **What covers it gives focus back to it.** The palette, a sheet or anything else of the chrome's over the page takes the
  view away and the focus with it. When that closes and asks for the page's focus (`browser.focusPage`), the view
  gets it if the focus was in it as it was covered, and the Find or the request it was in is still
  there: at once, or as soon as it is uncovered (within `FLOATING_UNCOVER_MS`; not after the user has asked for the Address Bar).
  Where focus goes when the view closes stays what it was before. **Only covering keeps this.** Once the user has left the view
  on purpose (past its first or last control, by Mod+L, by a press in the page or in the chrome beside it), or what covered
  it has gone for `FLOATING_UNCOVER_MS` without asking, what is opened and closed later has nothing to give back to it.
- **Find never opens under something, and closes nothing but the palette.** An explicit Find is Mod+F, Edit › Find or the
  palette's "Find in page". With the page in view it opens. With only the command palette over it, the palette closes, as for
  any of its actions, and Find opens once the page is uncovered (within `FLOATING_UNCOVER_MS`). With anything else over it
  (a Page-Column Sheet or the image preview), also under the palette, that stays exactly as it is, with what was typed or
  drawn in it; Find doesn't open, now or later; the palette goes if it was over it; and the focus stays, or goes back to where
  the palette was opened from. The palette's status line says why: `findCoveredMessage`, with the name the sheet shows. (Over the image
  preview, a modal dialog, that line is behind its backdrop and isn't read out.) Main knows only that the page is covered: it
  raises `BrowserState.findAskedSeq`, and the chrome, which knows by what (`covering-sheet.ts`), does the rest.
  A deliberate difference from the Find Bar that was a row of the chrome's: that one opened above a covered page, where there
  was nothing to see it search.
- **Closed, Find goes back to where the focus was as it opened**, however it was asked for: main looks where that is then, and
  remembers no palette. So the palette, making way for Find, first gives the focus back exactly as closing it does (the
  chrome's control that had it, the page, or this view), and only then asks for Find (`find.open`). Over a Find or request that
  has the focus, or is only getting it back, that is where the focus had come from before.
- **Focus is never lost in it** (`useFocusKept`): a sentence that goes away with the focus gives it to Find's field, a request
  to the next one's card. If that happens while the focus is elsewhere (the palette is over the page), nothing is taken then:
  the field or the card gets it when the view gets the focus back. A control that is still there keeps it, but an answer
  doesn't: back in the view (or in the window), the focus goes from Allow, Block or "Not now" to the card itself, so the next key gives none.
- **The chrome's shortcuts work in it.** The view's `before-input-event` runs the same matcher as the chrome's.

## Scenarios: place (`apps/desktop/src/main/browser/__tests__/floating-view.test.ts`, "place")
- **Scenario: floating-bounds-stay-in-the-window** — over a grid of window sizes (from 1 × 1), page areas,
  Address Bar positions (negative, huge) and wanted heights, `floatingBounds` is whole numbers inside the
  window, at most `width` wide.
- **Scenario: find-sits-in-the-pages-corner** — Find alone, and with a request, is `inset` from the page's top and
  right edges; its height is at most `findHeight` alone.
- **Scenario: find-goes-where-the-match-is-not** — a match under Find sends it to another corner, or makes it lower where the
  page is small; a match beside it, one as large as the page, or a request in the view leaves it in its place.
- **Scenario: request-hangs-under-the-address-bar** — alone, at `cardTop` and the reported x.
- **Scenario: request-has-room-in-a-short-window** — with a request, the height is capped by the window, not the page.

## Scenarios: life (`floating-view.test.ts`, "life")
- **Scenario: made-on-demand-once** — no view until something is to be shown; then one, for both surfaces, reused.
- **Scenario: closed-after-idle** — `FLOATING_IDLE_MS` after it empties its WebContents is closed; showing
  something before that keeps it.
- **Scenario: state-is-the-visible-tabs** — the state has the active tab's find and request; after a tab
  switch it has the new tab's, and never the other's.
- **Scenario: request-waits-for-its-measure** — the view isn't in the window until `floating.measured` for the
  current key; a report for an old key changes nothing.
- **Scenario: chrome-is-told-where-it-is** — `floatingAt` is the view's rectangle while it is on screen, else `null`; every change
  is a new state.
- **Scenario: measure-is-clamped** — a report of the largest height gives a view inside the window.
- **Scenario: raised-above-every-attached-page** — after a tab switch and after a view is attached again, the
  view is the last child of `contentView`, in the same tick.
- **Scenario: away-when-covered** — `covered`, HTML fullscreen, a folded page area, an empty tab and a crash each
  take it out of the window; the request stays pending and comes back with a new `placement`.
- **Scenario: gone-with-the-window** — the window's `close` closes the WebContents.
- **Scenario: remade-after-its-renderer-dies** — `render-process-gone` makes a new one, not without end.

## Scenarios: Allow (`floating-view.test.ts`, "allow")
- **Scenario: allow-needs-a-settled-placement** — refused before `PROMPT_ARMING_DELAY_MS` since the last change,
  taken after.
- **Scenario: allow-refused-after-any-move** — after each kind of change above, the old `placement` is refused and
  the new one waits its own delay.
- **Scenario: allow-refused-while-away** — with the view out of the window, refused.
- **Scenario: allow-needs-the-request-drawn** — a request that comes while Find is on screen: refused, however long the
  wait, until the view has said it laid that request out.
- **Scenario: answer-names-the-shown-request** — an id that was answered, replaced, queued or another tab's is
  refused for every decision.
- **Scenario: block-and-not-now-never-wait** — taken at once, with a stale `placement`.

## Scenarios: focus (`floating-view.test.ts`, "focus")
- **Scenario: find-focuses-the-view** — `find.open` focuses the view's WebContents and bumps `focusSeq`.
- **Scenario: request-before-find-is-drawn-keeps-find** — a request that comes while Find is on screen but not yet
  measured leaves Find there; another tab's is not shown in its place.
- **Scenario: entered-from-the-address-bar-goes-back-to-it**.
- **Scenario: request-never-takes-focus** — a request calls no `focus()` on anything.
- **Scenario: focus-goes-back-where-it-was** — page and chrome, when Find closes or the last request is answered
  with focus in the view; not when the user has moved on.
- **Scenario: focus-comes-back-to-the-view** — after the palette, History and another sheet, uncovered before or after focus is
  asked for; closed then, Find gives focus back to where it was at first. A request the user went into too.
- **Scenario: focus-comes-back-to-the-page-when-it-was-there** — not if the page had the focus since, Find went with its document,
  the user asked for the Address Bar, or the view stayed covered.
- **Scenario: a-focus-return-too-late-is-asked-again** — the view stayed covered past `FLOATING_UNCOVER_MS`: the next time focus is
  asked for counts from then.
- **Scenario: find-never-opens-under-something** — by the shortcut and the menu: the chrome is told, and Find is neither opened nor
  focused again, not even once uncovered; not told with the page in view, or in a tab with no page.
- **Scenario: palette-find-goes-back-to-this-openings-origin** — the page, a control of the chrome's (Overview's Quick open too, of which
  main isn't told) or Find itself, after a palette opened from elsewhere; at once and once the page is uncovered.
- **Scenario: find-from-a-request-goes-back-to-where-its-focus-came-from** — a press in the card, or the keyboard's way into it from
  the Address Bar; then Find by Mod+F or the palette, and closed.
- **Scenario: left-on-purpose-it-is-not-given-back** — each way out, then History opened and closed: the page has the focus. A press
  in the sheet over it is no way out.
- **Scenario: palette-find-waits-for-the-page** — `find.open` before the palette's room is given back: Find opens once it is; not
  later than that, in another tab, or with the palette open again.
- **Scenario: menu-find-goes-back-to-where-the-focus-is** — whatever the palette was last opened from;
  **find-menu-item-uses-the-focus-as-it-is** (`main/__tests__/menu.test.ts`).
- **Scenario: leave-goes-before-or-after** — `before` asks the chrome for its Address Bar, `after` focuses the page.
- **Scenario: shortcuts-work-from-the-view** — a reserved shortcut in the view's `before-input-event` is taken.

## Scenarios: the factory (`apps/desktop/src/main/__tests__/floating-factory.test.ts`)
- **Scenario: floating-view-is-hardened** — the webPreferences are exactly the hardened set, `disableDialogs`,
  `focusOnNavigation: false`, and its own preload; no partition.
- **Scenario: floating-view-never-navigates** — `will-navigate`, `will-frame-navigate`, `will-redirect` and
  `will-attach-webview` are prevented for every URL, and `setWindowOpenHandler` denies without `openExternal`.
- **Scenario: floating-bridge-sends-its-own-procedures-only**
  (`packages/ipc-contract/src/__tests__/floating-bridge.test.ts`) — any other path, a missing one or a
  malformed envelope is refused before `ipcRenderer.invoke`.

- **Scenario: floating-view-loads-one-page** — `FLOATING_VIEW_URL`, or the dev server's copy of it.

## Scenarios: the chrome's part (`apps/desktop/src/renderer/__tests__/floating-chrome.test.ts`)
- **Scenario: stop-after-the-address-bar-enters-the-view** — there only while the view is; from before it at the
  start, from after it at the end; it keeps no focus; if the view has gone, focus goes to the Address Bar.
- **Scenario: request-is-announced-once** — politely, once on screen, with how to reach it.
- **Scenario: tab-says-a-request-is-waiting** — the dot, on every tab whose request isn't on screen.
- **Scenario: palette-makes-way-for-find**, **find-leaves-a-sheet-as-it-is**, **palette-find-is-refused-over-a-sheet**,
  **find-names-what-covers-the-page** (`command-palette-view.test.ts`).
- **Scenario: page-area-says-when-it-is-covered** — `covered` once a sheet or the palette takes room in the page
  column, not for what is out of its flow; and where the Address Bar starts.

## Scenarios: the view's page (`apps/desktop/src/renderer/floating/__tests__/floating-page.test.ts`)
- **Scenario: floating-page-has-the-strict-csp** — the CSP and Trusted Types are main's header for every
  `app://app` document; `floating.html` is `index.html` with another script, and has nothing inline.
- **Scenario: view-says-how-high-it-is** — once per content drawn, never while empty.
- **Scenario: entry-focuses-the-card-not-an-answer** — or Find's field; past either end focus leaves the view.
- **Scenario: focus-comes-back-to-what-is-there**, **focus-never-comes-back-to-an-answer** — a control that went meanwhile gives
  way to the field or the card, one that is there keeps the focus, an answer never does; and Block still works at the first press.
- **Scenario: card-shows-the-request**, **find-panel-lists-sentences**: see `permissions.feature.md` and
  `browser-polish.feature.md`.

## End to end (`apps/desktop/e2e/floating-view.e2e.ts`)
- **Scenario: request-over-a-hostile-page** — a page that fills itself with a fixed element at the top z-index,
  opens a `<dialog>` and takes focus on a timer: the request is drawn above it, the page sees no pointer
  event while the pointer rests on the card and presses Allow, and the painted card is the view's bounds exactly, so
  there is no margin that takes a click meant for the page.
- **Scenario: early-allow-is-refused** — a click on Allow at once doesn't grant; one after the wait does.
- **Scenario: allow-refused-after-the-view-moves** — the window moves in the same tick as the press, which
  the card can't know: main refuses it, the request still waits, and an Allow after a new wait counts.
- **Scenario: floating-view-calls-nothing-else** — from the view's own page, `browser.openTab` and
  `settings.*` answer `FORBIDDEN`; from the chrome's, `floating.answerPermission` does.
- **Scenario: request-leaves-the-typing-alone** — a request while the user types in the page: the page keeps the
  focus and the next key; the chrome announces the request.
- **Scenario: held-escape-answers-one-request** — Esc held through two queued requests denies the first; the second
  still waits until a fresh press.
- **Scenario: covered-and-back** — the palette, then History: the view is out of the window, the active tab has the
  dot; closed, it is back.
- **Scenario: find-opens-at-once** — Mod+F to a focused field, three times, with the times on record; Esc gives the page
  its focus back.
- **Scenario: find-has-the-focus-again-after-the-palette** — typed in, Mod+K, Esc: the next key goes to Find. After History and a
  Help sheet too.
- **Scenario: find-takes-the-place-of-the-palette-only** — Mod+F and the menu with the palette open, and the palette's own action; Esc
  gives the focus back to the page, the Address Bar or Overview's Quick open, where that palette was opened.
- **Scenario: find-left-for-the-chrome-stays-left** — Shift+Tab to the Address Bar, History opened and closed: Find doesn't get the focus.
- **Scenario: a-late-button-of-the-seo-sheet-takes-no-focus** — the page is loaded again with the focus on a button of the SEO Sheet, which
  goes until the new audit is there. Find, opened meanwhile, keeps the focus and what is typed as the button comes back, and
  closed gives the focus back to the sheet; a request shown meanwhile takes none, and the button has its own again.
- **Scenario: find-leaves-a-sheet-as-it-is** — seven sheets, and a filled bulk-add form in Projects: the same fields, the same focus,
  the line that says why, no Find. The screenshot editor (`screenshots.e2e.ts`, `annotate-crop-and-save-a-copy`) and the image
  preview (`seo-panels.e2e.ts`, `preview-images restores the Page Card and focus without opening a tab`) too.
- **Scenario: find-makes-way-for-the-match** — a short page whose only match is in its top right corner: Find isn't over it. In a
  long page, stepping through matches it doesn't cover never moves it. Nor is it over a match in a text area higher than the page.
- **Scenario: keyboard-reaches-the-request** — Tab from the Address Bar, Allow with the keyboard, focus back.
- **Scenario: floating-fits-the-narrow-window** — at the minimum window with both panels open, Find and a request
  each are inside the window and every control can be scrolled to and pressed.
