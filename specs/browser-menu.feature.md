# Feature: the Browser menu (render settings)

Spec: `specs/browser-menu.spec.ts` (Zod-free: item ids and labels, `browserMenuModel`,
`browserMenuItems`, `editRenderProfile`, `BROWSER_MENU_CUSTOM_ITEMS`), `specs/browser.spec.ts`
(`PopupRenderMenuInputSchema`, `PopupRenderMenuResultSchema`, `BrowserState.renderCustomRequest`).
Main: `main/browser-menu.ts` (the model drawn as a native menu, and the sync), `main/menu.ts` (its
place in the application menu), the controller (`runBrowserMenuItem`, `popupRenderMenu`, the custom
request). Each line maps to one named test: unit tests in `main/__tests__/menu.test.ts`,
`main/__tests__/browser-menu-template.test.ts` and `main/browser/__tests__/browser-menu.test.ts`,
e2e in `e2e/browser-menu.e2e.ts`.

The menu holds the render settings only: File, Edit, View, History and Tab stay as they are. It
replaces the render-profile editor bar's controls with a native menu shown in two places: the
application menu's "Browser" menu, and the same items as a popup from the render control at the
address bar's leading end (`render-profile.feature.md`, The render control; it was in the page header
until lane L5). Both make the calls the bar and its quick chips make today, and nothing new.

## Place and contents
- "Browser" (`BROWSER_MENU_IDS.menu`) is a top-level menu of the application menu, right after Tab
  (before Window on macOS, before Help elsewhere), on every platform. Every other menu, item id and
  accelerator is unchanged, and the accelerators stay unique. (`browser-menu-follows-tab`,
  `existing-accelerators-unchanged-and-unique`)
- No Browser item has an accelerator. (`browser-menu-has-no-accelerators`)
- It is drawn from `browserMenuModel`, in order: "Render as" (a disabled heading), the three device
  quick profiles (checkboxes), Device ▸, User Agent ▸, Network ▸ (radio submenus), Disable JavaScript,
  Disable Cache, Pin Profile to This Site (checkboxes), Reset Render Profile; a separator, "This tab
  only" (heading), Disable CSS, Block Cookies (checkboxes), Location ▸ (radio: Your own, the presets,
  Custom…), Reset Tab Overrides. A separator stands before each heading but the first; headings are
  disabled plain items. (`template-draws-the-model`)
- Labels: the application menu's are static (Electron copies a label when an item is inserted and
  never reads it back): "Device", "User Agent", "Network", "Location", the value being the ticked
  radio item inside. The popup, built fresh on every open, carries the value on the four parents
  ("Device: Window size", "User Agent: Custom", "Location: Your own"). No label holds page-supplied
  text. (`template-draws-the-model`, `popup-uses-popup-labels`)

## What each item does
- Every profile edit goes through `editRenderProfile(current, change)`, `current` being the tab's
  profile in effect: `set` is `setRenderProfile(tab, next)` with `pin` left out (the tab gets its own
  profile; the site's stored pin stays as it is), `clear` is `clearRenderProfile(tab)`, `none` sends
  nothing. This holds for the quick profiles, the three radio groups, Disable JavaScript and Disable
  Cache. (`profile-items-edit-through-edit-render-profile`)
- A quick profile that is already ticked is `none`: nothing is sent, and the sync puts the tick back.
  In `menu-items-follow-the-page`, let the preceding Network change reach the active state
  before comparing the complete profile across this refused action. A menu tick can arrive
  while the prior profile is still applying to the tab.
  (`ticked-quick-profile-is-a-no-op`)
- **Recorded difference from the bar:** an edit on a pinned site gives the tab its own profile and
  leaves the stored pin alone, so `pinned` is false and Pin reads unticked until the owner ticks it
  again, which pins the edited profile. (The bar's Apply with Pin wrote both at once.)
  (`edit-on-a-pinned-site-leaves-the-stored-pin`)
- **Recorded difference from the palette:** Disable JavaScript edits that one field of the current
  profile; the palette's "JavaScript off" quick profile replaces the whole profile.
  (`disable-javascript-edits-one-field`)
- `clear` (unticking the last non-default field, or choosing the default value of the last one) and
  Reset Render Profile are `clearRenderProfile`: as today, this site's pin goes too and a page that
  loaded under the profile reloads at once, where other edits show "Reload to apply" (the bar's Apply
  does the same today). (`unticking-the-last-field-reloads-at-once`, `reset-render-profile-clears`)
- Pin Profile to This Site: ticking is `setRenderProfile(tab, effective, true)`, unticking
  `setRenderProfile(tab, effective, false)`. Enabled only on a web page with a profile.
  (`pin-ticks-and-unticks`)
- This tab only: Disable CSS, Block Cookies and Location are `setTabOverrides` with that one field
  changed (Your own: no geolocation; a preset: its coordinates); choosing the value already set sends
  nothing. Reset Tab Overrides sends the defaults ("Back to normal" today). There is no combined
  reset. (`override-items-set-tab-overrides`, `reset-tab-overrides-sends-the-defaults`)
- Custom… (User Agent, Location) edits nothing itself: main focuses the chrome's WebContents (as it
  does for the address bar, so typing does not reach the page) and publishes
  `BrowserState.renderCustomRequest = { kind, tabId, seq }` with a new `seq`; the chrome opens the
  field for that tab. The radio tick stays on the value in effect until the field sets one.
  (`custom-item-focuses-the-chrome-and-publishes-a-request`)
- An item acts on the tab its model was built for: the popup's items on the tab it opened for, the
  application menu's on the tab the last sync saw (never a value captured at startup). If that tab is
  no longer the active one, or the item is disabled in a model built now, the click does nothing.
  Handlers never read the window Electron passes. (`items-act-only-on-their-tab`,
  `disabled-items-do-nothing`, `app-menu-clicks-act-on-the-last-synced-tab`)

## Keeping the application menu true
- The application menu is installed once; the Browser items are synced in place by id from the
  model, never reinstalled: on every controller state change, when the window is attached and when it
  closes, and after every Browser-menu click (a native click flips `checked` even when the action is
  refused or cancelled). Several requests in one tick sync once. (`sync-runs-at-most-once-per-tick`,
  `sync-follows-state-attach-close-and-clicks`)
- The sync sets `enabled` on every item and `checked` on checkbox items, both ways.
  (`sync-sets-enabled-and-checkboxes-both-ways`)
- Radio items: only the model's chosen item in each group is assigned, and only `true` (in
  Electron 45 assigning `checked` to a radio item selects it whatever the value, so writing `false` to
  the others would leave the last one written selected). Each group follows the model both ways
  (A → B → A), across a tab switch between tabs with different values, after a cancelled Custom… (the
  native click ticked Custom, the model still says the old value) and after a refused action.
  (`sync-radio-groups-assign-only-true`, e2e `menu-items-follow-the-page`)
- Without a window, without a tab, or while the active tab is in HTML fullscreen, every item is
  disabled. (`no-window-or-fullscreen-disables-every-item`)
- Clear Browsing Data (`forgetRenderProfilePins`) publishes a state change, so Pin and the chrome's
  `pinned` follow at once; a tab's profile in effect stays as it is until it navigates.
  (`forget-pins-publishes-a-state-change`)

## The popup (`browser.popupRenderMenu`)
- The chrome sends the render control's bottom-left corner in window content px (the unit
  `setPageBounds` uses); main rounds it, clamps it to the window's content size, builds a fresh menu
  from the model (with the popup labels) and pops it up on the window there. Without a window, without
  a tab or in HTML fullscreen it opens nothing and resolves `{ custom: false }`.
  (`popup-clamps-the-point-and-builds-a-fresh-menu`, `popup-refused-without-a-usable-tab`, e2e
  `popup-opens-at-the-point-with-fresh-labels`)
- It resolves `{ custom }` once the menu has closed: `true` when the item chosen was a Custom… item
  that acted. The answer is decided one task after the popup's callback (`setImmediate`), from a flag
  the Custom… click sets, because on some platforms the click is delivered after the callback.
  (`popup-resolves-custom-after-a-late-click`, e2e `popup-opens-at-the-point-with-fresh-labels`)
- It always settles: the callback, a thrown error and each cleanup settle it themselves and clear the
  open flag. Main closes an open popup (`closePopup`) and resolves `{ custom: false }` when the window
  closes, the active tab changes or the tab enters HTML fullscreen. A call while one is open resolves
  `{ custom: false }` at once without opening another. (`popup-settles-on-a-throw`,
  `popup-closes-on-tab-change-fullscreen-and-window-close`, `popup-call-while-open-resolves-false`)

## Proven by hand (macOS, the owner)
Automation clicks items in the main process and reads the properties main holds; it cannot see what
the OS draws or drive a native menu with a pointer. Before the change ships, on macOS:
1. Browser menu in the menu bar after Tab: with a tab on a web page, choose Googlebot smartphone:
   the OS shows its tick, Device ▸ shows Phone ticked, User Agent ▸ Googlebot smartphone ticked.
   Choose Device ▸ Desktop, then Device ▸ Phone: the tick moves each time, and only one item in the
   submenu is ever ticked.
2. Switch to a tab with no profile: the open menu (reopened) shows no quick profile ticked and
   Device ▸ Window size ticked; switch back: the first tab's values return.
3. User Agent ▸ Custom… with a real pointer: the chrome takes focus (typing goes to the chrome, not
   the page); reopen User Agent ▸: the old value is still ticked, not Custom….
4. Pin Profile to This Site on a pinned site after an edit reads unticked; ticking it pins.
5. Popup from the address bar's render control ("Render ▾"): it opens under the control's
   bottom-left corner,
   below the custom title bar (not under the traffic lights or offset by the title bar's height);
   its parents read "Device: …", "User Agent: …", "Network: …", "Location: …".
6. Popup: choose Location ▸ Custom… with the pointer: the custom location field opens and its first
   input has focus (the click-then-callback order behind `{ custom }`).
7. Popup dismissal: Esc, a click outside, and switching tabs with Ctrl+Tab while it is open each
   close it; focus returns to the render control after Esc and a click outside.
8. Enter HTML fullscreen (a page's video) with the popup open: the popup closes; the Browser menu's
   items are all disabled while fullscreen lasts.
