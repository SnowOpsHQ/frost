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
  buttons (`aria-pressed`), or a radio group (`.settings-segmented`). No third one. In the SEO Sheet
  `.sheet-segments` beside it makes each segment as wide as its word: a panel's views (Content's four), or a choice in a
  section's head (the preview's device).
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
  hairline that lines up with the text. Tab goes the same way. First user: Keyboard Shortcuts' filter.

## The SEO Sheet's frame
Surface polish, row 6 (picks SEO Rail C and SEO Sheet C). All 16 panels stand in this frame; On-Page is the
first whose sections are its rows, and the panels of rows 7 and 8 take the same parts. Their styles are in
`apps/desktop/src/renderer/seo-sheet.css` (`SIGNAL_SURFACES`, "SEO sheet frame"), the components in
`components/seo/SheetSection.tsx`, the words in `sheet-view.ts`.
- **Panel header** (`SeoSidebar.tsx`: `.seo-head`, `.seo-pin`, `.sheet-audit`, `seo-collapse`). The panel's
  name over the page's address, then the pin, Audit and Collapse. Pinned is a filled pin, pressed to
  assistive technology, with no raised fill: it is a state, not a control to reach for. The panel gives no
  header of its own.
- **Footer** (`.seo-foot`). One line of plain text: "Audited 9:53:32 AM in 13 ms", then Quick open. It is not a
  disclosure. Under the panel's minimum the duration goes and the time's tooltip keeps it.
- **Section card** (`SheetCard`, `.sheet-card`). One card that holds a panel's sections as rows, a
  hairline between them, in place of a card each.
- **Section row** (`SheetSection`, `.sheet-section`). A native disclosure: the row (`.sheet-section-head`) has the
  section's name (`h3.sheet-section-title`), its answer (`.sheet-section-answer`) and one chevron; the evidence
  is under it (`.sheet-section-body`). `open` is where it starts; it is the reader's after that, while the
  document shows: a new audit of the page (whose skeleton takes the panel's place meanwhile) and a visit to
  another panel leave it as it was (`SheetKept`, `useKept`). Another document starts anew. `inline` puts a short answer at the row's right instead of under the
  name, for a row of options ("Preview options", "Standard format").
- **One-line answer** (`SectionAnswer`, `sectionAnswer`). What the section says while closed, from the ready
  audit alone. With an error or a warning in the section's categories it is the worst finding's title, "and N
  more" when there are others, led by that severity's status mark and its name for assistive technology.
  Otherwise it is a plain fact the panel gives (`clean`), with no mark, and "N notices" after it if there are
  any. A mark therefore always means something to fix.
- **A check that could not run says so.** The answer never says a thing is fine that frost did not look
  at: words counted up to a limit are "440+ words", a list cut at its limit is "in the first 2,000", and a
  page read in part "in the part read" (`readScope`). Things the page has and frost read none of are counted
  as such: "20 images · alt text not checked", "40 links · not read", "Words not counted". Hidden headings are
  in the page's total and never in the outline: the answer counts the visible ones ("No visible headings" with
  none), and is "in the first 300" only for a full list. A panel whose check waits for the user answers
  "Not run".
- **A cut text never "fits".** Search appearance's answer comes from the measured cuts: a description cut on
  mobile alone, or on desktop and mobile, is said and marked, although no rule reports the first and the second is
  only a notice there (`meta-description-too-wide` keeps that severity in Overview). A cut title is a warning by
  its own rule.
- **Cut mark** (`CutText`, `.cut-lost`). A text whose end a search result drops: the words that show, then
  the dropped ones marked on `--warn-soft`, with a rule where the cut falls (On-Page) or struck through
  (`struck`, Content's preview), and "Not shown:" before them for assistive technology alone: it cannot be
  selected (`.cut-said`), so a copy holds the page's own words and nothing else. `cutWords` splits the
  text where frost's own measure cut it.
- **Verdict** (`.sheet-verdict`, `data-tone` `ok`, `warning` or `error`): a pill of one or two words at the right
  of a field's name.
- **Result strip** (`ResultStrip`, `.result-strip`). Many checks as one row of marks in a fixed order, each
  with its own shape: a filled block for an error, a tall ring for a warning, a short ring for a notice, a
  low bar for a pass, a dashed block for a check that did not run. The shapes hold in the compact strip and in
  the legend, so no status is told by its colour alone. With `onPick` it is a toolbar with one tab
  stop, arrow keys, Home and End, and each mark names its check and result; without, it is one image
  whose name lists them.
- **Focus outlives its control.** The Audit button is `aria-disabled` while an audit runs, never disabled. A
  control of the panel that an audit takes away (Retry, a row the reader stood on) hands the focus to it.
- **Panels before their own row.** A panel that still has its own cards (`Section`, `.sheet-details`) keeps
  them unchanged in the frame.

## An answer is of one page
Surface polish, row 8 (SERP, Visibility, Search Console, Changes, Inspector). These panels ask main and wait,
while the tab, the reader's choices and the panel itself go on. Three rules hold in all of them:
- **Only what was seen is said.** An answer that was cut, or read in part, never becomes a claim about the whole:
  its counts, "none" and "the same" are of what was read, in the panel's visible words, not only in a note.
- **The page shown and the last choice win.** An answer is shown only while it is of the tab's present document
  and address (`page-identity.ts`; a fragment is no other page) and of what is chosen now. A late one changes
  neither what is shown nor what the reader chose since.
- **Focus outlives its control** (`hooks/useFocusKept.ts`). When the control that has the focus goes or is
  disabled, focus goes to what stands in its place, else to words that stay; never to a button that sends a
  request. Focus the reader has moved is left alone. A button that is only busy keeps its focus
  (`aria-disabled`).

## Scenarios (`apps/desktop/src/renderer/__tests__/surface-parts.test.ts`)
- **Scenario: chip-group-names-and-counts** — the group has its name; each chip's name holds its label
  and its count, the chosen one is pressed, and a click reports it; a chip without a count shows none.
- **Scenario: status-mark-is-decoration** — every status is hidden from assistive technology and carries
  its status; only a pass holds the check.
- **Scenario: sheet-header-actions-before-close** — a sheet's actions stand between its title and Close;
  with none, the header holds the title and Close alone.
- **Scenario: section-answer-worst-first** (`sheet-view.test.ts`) — an error before a warning before the
  clean fact; "and 1 more"; notices are counted after the clean fact, never marked.
- **Scenario: section-answers-say-what-was-not-read** (`sheet-view.test.ts`) — On-Page's answers for a
  clean page, for a description cut on mobile or on both devices and a cut title, for lists cut at their limit,
  for hidden headings, for a page read in part, and for images, links, headings and words not read at all.
- **Scenario: cut-words** (`sheet-view.test.ts`) — the kept and the dropped words join to the measured
  text, in Latin and Japanese; nothing is dropped when it fits.
- **Scenario: sheet-section-row** — the row names the section and its answer; only an answer with
  something to fix has a mark, and it names its severity; `open` is where it starts, and a new render
  with another answer leaves it as the reader left it.
- **Scenario: sections-stay-as-the-reader-left-them** (`seo-sheet-state.test.ts`) — On-Page's rows keep their
  state over a visit to another panel, whose button is in view and focused on return, and over an audit; another
  page starts anew.
- **Scenario: an-audit-keeps-the-focus** (`seo-sheet-state.test.ts`) — the Audit button keeps the focus while it
  is busy and runs nothing more; a panel's focused control, or Retry, hands it over; focus elsewhere stays.
- **Scenario: show-on-page-keeps-the-focus-when-the-image-is-gone** (`seo-sheet-state.test.ts`) — Overview's
  "Show on page" becomes "Check the page again" in place.
- **Scenario: cut-text-copies-as-the-page-wrote-it** (e2e `seo-content.e2e.ts`) — the title and description
  copied from Content's previews and from On-Page are the page's text, without "Not shown:".
- **Scenario: result-strip** — one tab stop; the arrows, Home and End move along it; each mark names its
  check and result; a click picks it; without `onPick` it is one named image.
- **Scenario: result-marks-differ-without-colour** — in both strips and the legend, no two statuses share a
  height and a fill; a pass is a bar 4px high.

The row card is covered where it is used (`settings-history`, e2e `settings-fits-default-and-narrow`).
- **Scenario: panel-cases** (`panel-cases.ts`, in each panel's own test file) — SERP, Visibility, Search Console,
  Changes and Inspector each answer the same six: a partial answer, a failed one, one for the page before, one
  after another choice, navigation while one is awaited, and the focused control going away
  (`<panel>-partial-answer`, `-failed-answer`, `-answer-for-the-page-before`, `-answer-after-another-choice`,
  `-navigation-while-waiting`, `-focused-control-goes-away`).
