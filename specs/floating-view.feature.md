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
  the preload is a second fence.
- **It shows one tab: the visible one.** Its state is the active tab's, read when asked; a tab in the
  background is never in it. `key` names the tab, request and Find it is about.
- **Its place is main's.** `floatingBounds` computes it from the window's size, the page area and where the
  Address Bar starts, clamped to the window. The view reports one number, the height its content needs, for the
  `key` it was shown; a report for another key is dropped, and the height is clamped to the room there is. The
  chrome can say that something of its own covers the page (`covered`), which can only take the view away, and
  where the Address Bar starts, which is clamped. No page has a say.
  - Find is at the page's top right corner, `inset` from its edges.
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
- **A request is shown once it has been measured.** So the card never moves under the pointer on its first
  frame. Find is shown at once at `startHeight` and grows.

## When Allow counts
Main has the last word, the card the first; both must agree (`permissions.feature.md`, When Allow counts).
`placement` is a number main raises whenever the view, or what is around it, changes: it is shown, hidden,
moved, resized or raised; the request changes; the tab changes; the window moves, resizes, is minimised,
restored, hidden, shown, focused or blurred, or enters or leaves fullscreen. `floating.answerPermission` names
the `placement` it saw. Main takes an Allow only if the view is on screen now, the id is the shown request's and
the active tab's, the `placement` is the current one, and it has stood for `PROMPT_ARMING_DELAY_MS` by main's
own clock. Block and "Not now" need the shown request's id and nothing else.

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
- **Focus is never lost in it** (`useFocusKept`): a sentence that goes away with the focus gives it to Find's field.
- **The chrome's shortcuts work in it.** The view's `before-input-event` runs the same matcher as the chrome's.

## Scenarios: place (`apps/desktop/src/main/browser/__tests__/floating-view.test.ts`, "place")
- **Scenario: floating-bounds-stay-in-the-window** — over a grid of window sizes (from 1 × 1), page areas,
  Address Bar positions (negative, huge) and wanted heights, `floatingBounds` is whole numbers inside the
  window, at most `width` wide.
- **Scenario: find-sits-in-the-pages-corner** — Find alone, and with a request, is `inset` from the page's top and
  right edges; its height is at most `findHeight` alone.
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
- **Scenario: page-area-says-when-it-is-covered** — `covered` once a sheet or the palette takes room in the page
  column, not for what is out of its flow; and where the Address Bar starts.

## Scenarios: the view's page (`apps/desktop/src/renderer/floating/__tests__/floating-page.test.ts`)
- **Scenario: floating-page-has-the-strict-csp** — the CSP and Trusted Types are main's header for every
  `app://app` document; `floating.html` is `index.html` with another script, and has nothing inline.
- **Scenario: view-says-how-high-it-is** — once per content drawn, never while empty.
- **Scenario: entry-focuses-the-card-not-an-answer** — or Find's field; past either end focus leaves the view.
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
- **Scenario: keyboard-reaches-the-request** — Tab from the Address Bar, Allow with the keyboard, focus back.
- **Scenario: floating-fits-the-narrow-window** — at the minimum window with both panels open, Find and a request
  each are inside the window and every control can be scrolled to and pressed.
