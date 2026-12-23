# Feature: parts the surfaces share

Surface polish, row 2 (`docs/plans/surface-polish.md`). The picked designs repeat five parts; each has
one implementation. Styles read Signal tokens only (`design-tokens.feature.md`), and the rules here are
`SIGNAL_SURFACES` entries like any surface's. `apps/desktop/src/renderer/surfaces.css` holds the parts
that belong to no surface; it loads right before `styles.css`, after every feature stylesheet.

## Behaviour
- **Counted filter chips.** `ChipGroup` and `Chip` (`components/Chips.tsx`): a named group of toggle
  buttons (`aria-pressed`), each with its count after its label, inside the button, so the count is part
  of its name. They draw the filter chip the app already had (`.seo-chips`, `.seo-chip-button`): its
  pressed edge is contrast-tested (`PRESSED_EDGES`), so the designs' edgeless pressed chip is not taken.
  First user: Images' filters.
- **Segmented control.** The one the app already had: `.seo-segmented` holding `.seo-segment` toggle
  buttons (`aria-pressed`), or a radio group (`.settings-segmented`). No third one.
- **Row card.** `.row-card`, a list whose rows (`.row-card-row`) share one card, a hairline between them:
  the label (`.row-card-label`) and its help (`.row-card-help`), stacked in `.row-card-text`, on the
  left, the control on the right. A row whose label stands alone puts a control that does not fit under
  the label; a help text wraps beside its control instead. First user: Settings, History.
- **Status mark.** `StatusMark` (`components/StatusMark.tsx`): an 8px mark that says a status by shape as
  well as hue, as the SEO Rail's do: a check for a pass, a filled square for an error, a ring for a
  warning, a hollow diamond for a notice, a dashed ring for not checked. It keeps its colours under forced
  colours, and it is hidden from assistive technology: the words beside it say the same ("3 to fix").
  First user: Overview's checks by category, unchanged to the eye.
- **Sheet header with actions.** `HelpSheetFrame` (`components/ShortcutsView.tsx`), the frame of the Help
  sheets, Site Crawl and AI Answers: the title, then `actions` if the sheet has any, then Close, over a
  hairline that lines up with the text. Tab goes the same way. Users: Keyboard Shortcuts' filter, AI Answers.

## Scenarios (`apps/desktop/src/renderer/__tests__/surface-parts.test.ts`)
- **Scenario: chip-group-names-and-counts** — the group has its name; each chip's name holds its label
  and its count, the chosen one is pressed, and a click reports it; a chip without a count shows none.
- **Scenario: status-mark-is-decoration** — every status is hidden from assistive technology and carries
  its status; only a pass holds the check.
- **Scenario: sheet-header-actions-before-close** — a sheet's actions stand between its title and Close;
  with none, the header holds the title and Close alone.

The row card is covered where it is used (`settings-history`, e2e `settings-fits-default-and-narrow`).
