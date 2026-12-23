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
  hairline that lines up with the text. Tab goes the same way. Users: Keyboard Shortcuts' filter, AI Answers.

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
  another panel leave it as it was (What the reader opened). `inline` puts a short answer at the row's right instead of under the
  name, for a row of options ("Preview options", "Standard format").
- **What the reader opened** (`SheetKept`, `useKept`, `KeptDetails`). Every disclosure of the sheet and every choice
  of what it shows (a filter, a view, a device, a row, "Show all") stays as the reader left it while the document
  shows: over a new audit, whether its skeleton takes the panel away or not, over an audit that fails, and over a
  visit to another panel, also one that ends while an audit is on. Another document starts anew, also when it is
  the same address loaded again and the panel never went away. Where a finding or another panel's button leads (a
  filter, a view, a preview's source, device and format) shows for that visit, also over an audit, and does not replace the reader's own choice. A choice a new audit no longer has (a finding that
  is fixed, a block that is gone, "Broken only" without results) gives way to where the panel starts. Kept
  nowhere: menus (Search Console's dates), forms that take the focus as they open ("Edit search", "Track this
  search"), text typed to ask something, and the Inspector's tree and view, which read the live page afresh. The
  SERP panel's picked domain and open tools also hold on the search's next page, which is another document.
  At most the latest `KEPT_LIMIT` (400) choices of a document are kept, whatever the panel (`kept-is-bounded`,
  `schema-tree-kept.test.ts`): what comes back is never more than a reader opened by hand.
- **Scroll.** The panel is where it was after an audit, also one that failed first. Another panel or document
  starts at its top.
- **One-line answer** (`SectionAnswer`, `sectionAnswer`). What the section says while closed, from the ready
  audit alone. With an error or a warning in the section's categories it is the worst finding's title, "and N
  more" when there are others, led by that severity's status mark and its name for assistive technology.
  Otherwise it is a plain fact the panel gives (`clean`), with no mark, and "N notices" after it if there are
  any. A mark therefore always means something to fix.
- **A check that could not run says so.** The answer never says a thing is fine, or missing, that frost did
  not look at (`auditCoverage`, `seo-rules.feature.md`, What was read): words counted up to a limit are "440+
  words", a list cut at its limit is "in the first 2,000", and a page read in part "in the part read"
  (`readScope`). A title, description or heading cut before its text says "… read in part" or "Text not read", never
  "fit" or "Empty heading"; robots metas with one cut say "Not read to its end", and a count of links with an unread `rel` ends in "+". Things the page has and frost read none of are counted as such: "20 images · alt text not
  checked", "40 links · not read", "5 headings · not read", "Words not counted"; a tag is "Title not read",
  "Canonical not read", "robots not read", and its open row says "Not read" with no length. A total of none is
  "No images" however little time was left. Hidden headings are in the page's total and never in the outline:
  the answer counts the visible ones ("No visible headings" with none), and is "in the first 300" only for a
  full list. A panel whose check waits for the user answers "Not run".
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
  control of the sheet that goes away with the focus on it (a row the reader stood on, Audit itself when the
  audit fails, Retry with its message) hands the focus to the first there is of Retry, Audit and the collapse
  button. Focus anywhere else stays, and nothing takes it when nothing had it. A panel's own button that a
  reload took away (a check refused because the page changed) has it again once the panel is back, or once a card
  or tool that asks main first has the button; in a disclosure the new document has closed, its summary has it. Not when the
  reader moved, ran an audit or opened another panel (`a-refused-check-keeps-its-button`, `seo-sheet-sequences.test.ts`).
- **Back waits.** "Back to On-Page" leads to the button the reader left by, at the scroll position they left.
  While an audit's skeleton or message stands there, Audit (or Retry) holds the focus and the way back is kept
  until the panel is there; the focus then moves on unless the reader took it elsewhere meanwhile, also if it has
  left there again. A pick on the rail or
  another document drops it.
- **Panels before their own row.** A panel that still has its own cards (`Section`, `.sheet-details`) keeps
  them unchanged in the frame.

## An answer is of one page
Surface polish, row 8 (SERP, Visibility, Search Console, Changes, Inspector). These panels ask main and wait,
while the tab, the reader's choices and the panel itself go on. Three rules hold in all of them:
- **Only what was seen is said.** An answer that was cut, or read in part, never becomes a claim about the whole:
  its counts, "none" and "the same" are of what was read, in the panel's visible words, not only in a note.
- **The page shown and the last choice win.** An answer is shown only while it is of the tab's present document
  and address (`page-identity.ts`; a fragment is no other page) and of what is chosen now. A late one changes
  neither what is shown nor what the reader chose since. Addresses are compared whole. Main cuts a very long one
  in an answer, or leaves it out: such an answer cannot say which page it is of, so main is asked anew for every
  address, and it counts only for the address it was asked for.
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
- **Scenario: focus-returns-to-open-in-after-a-reload** (`panel-focus-returns.test.ts`) — "Open in" refused because of a
  reload: its button has the focus again with the new reading, whichever of that and the audit is first; not after
  the reader moved (`focus-the-reader-moved-is-not-taken-back`). Visibility's Run never loses it.
- **Scenario: what-the-reader-opened-stays** (`seo-sheet-sequences.test.ts`) — for each panel of a busy page, with
  every disclosure turned, every group's last choice taken and the filters typed in: the same after an audit, a
  rescoring without a skeleton, an audit that failed first, another panel and back, and back during an audit;
  as at the start after a reload, with a skeleton or without.
- **Scenario: a-finding-filters-images-for-that-visit** (`seo-sheet-sequences.test.ts`) — "Inspect images" shows the
  images without alt text, also after an audit; the next visit shows them all.
- **Scenario: every-disclosure-is-kept** (`seo-sheet-sequences.test.ts`) — no plain `<details>` in the sheet's
  components.
- **Scenario: scroll-outlives-an-audit** (`seo-sheet-sequences.test.ts`; e2e `seo-sidebar.e2e.ts`
  `sheet-stays-put-over-an-audit`) — the same position after an audit and after one that failed first; the top
  for another panel and another document.
- **Scenario: back-to-where-the-button-was** (`seo-sheet-sequences.test.ts`) — at once, after an audit, during one
  (Audit holds the focus) and during one that fails (Retry holds it): the button has the focus and the scroll is
  where it was; a focus moved elsewhere stays, one moved and then lost is not taken back; a rail pick or a reload drops the way back.
- **Scenario: a-failed-audit-hands-the-focus-on** (`seo-sheet-sequences.test.ts`) — from Audit to Retry and back; to the
  collapse button without a Retry, and on to Retry once it is there; from another control, or none, not at all.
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
