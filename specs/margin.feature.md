# Feature: Margin and browser appearance

Design reference: [Margin](../docs/ui-reference/browser-perspectives/README.md#1--margin).
Keep the user's current tab, SEO Rail order, panel pins, saved widths and native page.
The example article belongs to a website. No fixture text, pictures or scores ship as browser UI.

## App Settings

- **Scenario: theme-follows-system-until-overridden** — App Settings › Appearance always offers
  a labelled Theme choice with System (default), Light and Dark, including a signed-out or
  unconfigured installation. Changing it immediately applies the matching Signal tokens and
  native control colour scheme across the chrome, including sheets, without navigating or changing
  a site's preferred colour scheme. System follows subsequent OS changes. A fixed choice ignores them.
- **Scenario: theme-colours-change-together** — The first frame of a changed theme uses its
  foregrounds and backgrounds together. No text, control or focus ring fades through the old
  colour on the new background. This covers system changes, App Settings and the Floating View.
  Keep normal hover feedback, movement and focus. Loading the initial theme or reapplying
  the same colours does no animation work.
- **Scenario: theme-survives-reload** — Read the choice from the chrome's own local storage before
  mounting React. Ignore invalid input, tolerate denied storage and allow a session-only choice.
  Reopening App Settings or the app restores the chosen preference when storage is available.
- **Scenario: theme-matches-window-controls** — On Windows, the Chrome Row and caption
  buttons use the same palette. At startup and on user changes the chrome sends only its
  preference through `settings.setWindowTheme`. Main accepts a validated choice from the
  guarded sender and updates only that window. A fixed choice survives OS updates. System
  immediately resumes following native colors. macOS traffic lights and Linux frames stay native.
- **Scenario: theme-keeps-page-appearance** — Changing the browser theme leaves the active
  site's preferred color scheme, document and reading position intact.
- **Scenario: theme-respects-forced-colors** — When a system contrast theme forces colors,
  use its light or dark palette for the browser and window controls. Keep the user's saved
  choice in App Settings and restore it when forced colors turn off.

- **Scenario: scenery-settings** — Under Theme, Appearance has the message box's seasonal scenery: its
  switch and its Season (`agent-scenery.feature.md`).

## Relief selection

- **Scenario: relief-finding-and-command** — In Light and Dark, raise the active Command Palette
  result on a neutral surface with a fine rim and a shallow shadow. An open Overview finding is one
  card with a fine rim, its details inside it. Retain severity colours and use strong neutral text for
  the next action. Emphasise matches with type. Show the Settings gear on a charcoal tile when active.
  Keep selected text, the active tab line and keyboard focus neutral throughout the Workspace.
  Keyboard focus has a separate two-pixel ring with a gap. Preserve outlines in forced colours.
- **Scenario: relief-settings-menu** — A select in App Settings (the scenery's season, a location's proxy
  type, the search results provider) keeps native select semantics.
  In the open menu, a raised row and trailing check show the saved choice while hover uses a flat
  grey fill. Arrow keys move focus, Enter commits, and Escape cancels without closing App Settings.
  Use the system picker in forced colours. Keep selection changes immediate under reduced motion.

## Overview and Images

- **Scenario: margin-prioritises-findings** — Show the number of fixes split by severity
  above the ranked findings, with Highlight at its right. Keep all actionable rows visible and put
  notices in a separate disclosure. The score and coverage come first, in one compact card
  (`seo-sheet-workflows.feature.md`), and the worst finding starts open. Starting open is not a
  selection: it outlines nothing on the page and reports no lost target until the user acts on it
  (Show on page, or opening the row themselves). Keep the regular and narrow layouts usable.
  Every issue button names its severity. One open Overview row folds
  out its fix and evidence in its card. Details ease in over 120 ms from 4 px with reduced motion respected.
  Selection never animates the Page Card's bounds.
- **Scenario: margin-inspects-and-returns** — Selecting Images without alt text shows a source
  and an action to copy its full URL from that audit when available. Inspect image opens Images
  filtered to No alt, with the first matching row expanded and focused even when Images is
  unpinned from the SEO Rail. Empty alt is decorative.
  Equivalent shortcuts use the existing No size attrs, Oversized and Lazy, first screen filters.
  For findings without an Images filter, such as Alt text is very long, focus the Images item
  on the SEO Rail. Back to findings restores the originating disclosure, scroll position and focus.
  A direct visit to Images starts unfiltered. Leave this path on a different audit, tab or unrelated
  panel jump.
- **Scenario: margin-highlights-only-the-audited-image** — When exactly one image lacks alt and
  its source is known, selecting the finding outlines the matching live image. A user can request
  Show on page to bring the match into view. Selection alone never scrolls the page. Main supplies
  the source from its own current audit. Never guess from a filename. With multiple matches, a
  missing source, a partial list or a changed target, keep inspection of the facts available.
  An image URL at the snapshot length limit may be truncated. Withhold Copy image URL
  and live matching in Overview for that source.
  Clear the outline when its finding closes, the target is lost or the user leaves Overview.
  Highlight lazy images and Highlight everything retain their separate meanings.
- **Scenario: margin-fades-the-outline-once** — At first paint, fade just the verified outline
  and its label in place over 120 ms using the same easing as the finding. Do not delay the
  result, animate the inspected image, restart on scroll or animate with reduced motion.

## Workspace

- **Scenario: margin-opens-the-palette-locally** — Quick open in the Overview footer opens
  the Command Palette. Escape restores focus to the button. Retain inspection timing.
- **Scenario: margin-lends-room-to-agent** — Below the width that fits both default docks and
  the minimum Page Sheet, opening the Agent Panel temporarily folds the SEO Sheet. Leave the
  SEO Rail available, preserve the preference and finding, and restore them on close. An explicit
  request to reopen the SEO Sheet wins. When both minimum widths fit and the user
  has reopened the SEO Sheet, a new approval or Command Palette action on the
  visible Agent Panel keeps both docks visible. A folded Agent Panel still opens
  for a new approval.
- **Scenario: margin-rechecks-on-return** — On Back to findings, revalidate the live target.
  A current match gets its outline back without moving the page, including after Highlight lazy
  images was enabled in Images. Clear a stale outline and offer a fresh audit if the image changes,
  including when a replacement finishes loading at the same dimensions.
