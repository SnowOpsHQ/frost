# Feature: Links, Images and Social panels, and highlight mode

Spec: `specs/seo-sidebar.spec.ts` (panels, `LINK_TYPE_FILTERS`, `LINK_REL_FLAGS`, `LINK_REL_FILTERS`,
`LINKS_CSV_COLUMNS`, `CSV_FORMULA_PREFIXES`, `IMAGE_FILTERS`, `SOCIAL_REMOTE_IMAGES`,
`HIGHLIGHT_MODES`, `HIGHLIGHT_STYLES`), `specs/seo-snapshot.spec.ts` (`LinkSchema.target`,
`ImageSchema` sizes, `SocialSchema`, `LinkFilterSchema`, the `seo.*` inputs), `specs/seo-limits.spec.ts`
(`SOCIAL_TAGS`, `SOCIAL_URL_TAGS`, `HIGHLIGHT_BUDGET_MS`, new caps), `specs/seo-rules.spec.ts` (the
image and social rules: `seo-rules.feature.md`) and `specs/browser.spec.ts` (`TabState.highlight`,
`OpenBackgroundTabInputSchema`). Phase 2 Task 2. Each line maps to one named test.

## Decisions
- **Copy as CSV goes through main.** `seo.copyLinksCsv({ tabId, audit, filter, brokenOnly })`
  (`enforceSender` first, Zod input) filters the tab's ready audit with the same pure `filterLinks`
  the panel uses (and, with `brokenOnly`, keeps only the rows the tab's link check found `broken`,
  as "Broken only" does: `seo-checks.feature.md`), formats it with `linksCsv` and writes it with Electron's `clipboard` in main. The chrome has no
  clipboard access at all (no `navigator.clipboard`, no clipboard permission for `app://app`), and
  what can reach the clipboard is only ever the audit's own rows, never a string the chrome made
  up. "Copy URL" is the same: `seo.copyUrl({ tabId, audit, url })` writes only a URL the ready audit
  lists, as its parsed `href` (`pageUrls`: the page, canonical, og:url, link hrefs, image sources,
  both cards' images; raw tag strings are not admitted). `audit` is the audit the panel rendered
  (`SeoAuditRefSchema`: its `url` and `takenAt`); when main's ready audit is another one, nothing
  is copied. The SEO Sheet header uses the same audit guard and sends `{ currentPage: true }`
  in place of a URL string. Main copies the complete credential-free address it displayed,
  including any newer fragment (`seo-sheet-workflows.feature.md`).
- **Image previews** (`workspace-feedback.feature.md`). Only main requests previews. The shell
  uses bounded data URLs with `img-src 'self' data:`. Missing or blocked images retain a fallback.
- **Opening a page link** is a button, never an `<a href>`: `browser.openBackgroundTab({ url })`
  (`enforceSender` first) opens an `http(s)` URL in a background tab right of the active tab, the
  way a page's own popup would; every other scheme opens nothing. The chrome also disables the
  button for non-`http(s)` URLs.
- **Image file sizes follow `srcset`.** `naturalWidth` is divided by the density the browser picked,
  so the extractor matches `currentSrc` against the `srcset` candidates (the image's own and its
  `<picture>`'s sources) and corrects it: a `w` descriptor is the file's width, an `x` descriptor a
  multiplier. The Images "File" column and `images-oversized` use the corrected size.
- **The overlay never outlives its toggle** (`HIGHLIGHT_PANELS`): the chrome turns it off when the
  sidebar collapses or the user leaves the panel that owns it; main turns it off on navigation,
  errors, crashes and tab changes; and when the page removes the overlay's host, the overlay stops
  and reports it (`watchHighlight` settles with `removed`), so the tab's mode is `off` again.
- **The highlight overlay is CSP-independent.** It is built in the isolated world with DOM APIs
  (`createElement`, `textContent`, `attachShadow`), inside a **closed** shadow root on one host
  element of its own appended to `<html>`, styled only through the CSSOM (`style.setProperty`).
  A page's CSP `style-src` governs stylesheets, `<style>` and `style` attributes parsed from markup
  or set with `setAttribute`, not CSSOM property writes, so the overlay looks the same under
  `style-src 'none'` (no `adoptedStyleSheets`, no `<style>`, no `unsafe-inline` needed). Trusted Types
  do not apply (no HTML or script sinks are used). Limits: the page can see that one host element
  (e.g. a `MutationObserver` on `<html>`) and could remove it (the overlay then stops); it cannot
  look inside it. Boxes are in document coordinates and redraw on layout changes, window resizes
  and any scroll (a passive capture-phase listener on the document, so inner scroll containers and
  fixed elements are followed), at most one pass per frame, measuring at most `HIGHLIGHT_FRAME_MS`
  per frame and reusing the box elements.

## Extraction (`extract-dom.test.ts`)
- **Scenario: extractor-reads-link-targets** — a link's `target` is read trimmed and capped at
  `maxTargetChars`; `null` without the attribute, `''` for an empty one.
- **Scenario: extractor-measures-images** — rendered size from `getBoundingClientRect()` (rounded),
  natural size from `naturalWidth` / `naturalHeight` (`null` while 0), both capped at
  `maxImagePixels`; a hidden image or a box with no area has no rendered size; `inFirstViewport` is
  measured in document coordinates (the scroll offset added), so it holds wherever the page is
  scrolled; a box right of the viewport is not in it.
- **Scenario: extractor-reads-social-tags** — each `SOCIAL_TAGS` value is the first meta whose
  `property` or `name` is the tag (any case); text values normalised and capped at `maxSocialChars`,
  URL values trimmed and capped at `maxUrlChars`; absent tags are `null`; `og:url` stays `ogUrl`.

- **Scenario: extractor-corrects-srcset-density** — `currentSrc` from a `w` candidate gives the
  descriptor as the file's width and the height from the natural aspect (1600w reported as 400 × 200
  is 1600 × 800); an `x` candidate multiplies (3x: 300 × 150 is 900 × 450); a `<picture><source>`
  candidate counts; without `srcset` the natural size is kept; a `data:` candidate with commas is
  parsed whole.
- **Scenario: extractor-reads-css-sizing** — an image without width/height attributes is `cssSized`
  with inline `width` and `height`, a stylesheet rule declaring both (also inside `@media`), or a
  computed `aspect-ratio`; one width alone, `auto`, or `maxSizingSelectors` 0 is not; an image with
  both attributes is not measured (`false`).
- **Scenario: extractor-link-kind-counts-the-port** — the same host name on another port is
  `external`; the default port and `www.` are the same host.

## Snapshot schema (`snapshot.test.ts`)
- `snapshot-caps-strings` covers link targets, social text and URL values, and image sizes at and
  one past their caps; `snapshot-is-strict` rejects fractional or negative sizes, an extra size key,
  a non-boolean `inFirstViewport` or `cssSized`, an unknown or missing social tag and a non-string social value.

## Rules (`packages/seo-core`, `seo-rules.feature.md`, Images and Social)
`images-missing-dimensions`, `images-oversized`, `images-lazy-in-first-viewport`, `og-title-missing`,
`og-description-missing`, `og-image-missing`, `og-image-not-https`, `twitter-card-missing`.

## Panel helpers (`packages/seo-core/src/__tests__/panels.test.ts`)
- **Scenario: link-rel-flags** — `nofollow`, `sponsored` and `ugc` are `rel` tokens (any case), not
  substrings.
- **Scenario: link-filter-by-type-rel-and-query** — the type filter keeps one kind; the rel filter
  one flag, or `followed` (none of them); the query matches the href or the anchor text,
  case-insensitively, trimmed; all three combine.
- **Scenario: link-counts** — counts per kind, per flag and `followed`.
- **Scenario: csv-header-and-columns** — the `LINKS_CSV_COLUMNS` header, one CRLF-ended line per
  row in the given order, `yes` / `no` flags, an empty target cell when there is none.
- **Scenario: csv-escapes-quotes-commas-newlines** — cells with `,`, `"`, CR or LF are quoted, `"`
  doubled.
- **Scenario: csv-guards-formulas** — a cell starting with `=`, `+`, `-`, `@`, tab or CR gets a
  leading `'` (then is quoted if needed); a `=` later in the cell is left alone.
- **Scenario: image-alt-state** — `null` alt is `missing`, `alt=""` `decorative`, else `present`.
- **Scenario: image-filters** — each `IMAGE_FILTERS` value selects exactly the images its rule
  would flag; counts match.
- **Scenario: social-preview-falls-back** — each card has its own chain: the large card's title and
  description come from Open Graph, then the page (never Twitter tags), its image from `og:image`;
  the summary card's from Twitter tags, then Open Graph, then the page, its image from
  `twitter:image`, then `og:image`; each value says where it came from, and with `twitter:title` ≠
  `og:title` the two cards differ; images resolved against the page; the declared size only when
  both are set; the domain from `og:url`, else the page (no `www.`).
- **Scenario: page-urls-are-parsed-hrefs** — `pageUrls` holds parsed `href`s only: a social image as
  written (` /img/share.png `, `HTTPS://Example.com/T.png`) is not in it, its resolved href is.

## Highlight (`highlight.test.ts`, jsdom)
- **Scenario: highlight-plan-is-pure** — `planHighlight` turns item rects into boxes in document
  coordinates (the scroll offset added, rounded) with the kind's colour and label, skips items with
  no finite, non-empty rect, stops at its cap and does not touch its input; every kind has its own
  colour.
- **Scenario: highlight-draws-in-closed-shadow-root** — on: exactly one new element (a `div`, last
  in `<html>`, `aria-hidden`), its shadow root closed (`shadowRoot` is `null` from outside), its
  styles CSSOM-set and `!important`; the body's markup, the stylesheets and the `<style>` / link
  elements are unchanged.
- **Scenario: highlight-kinds-and-labels** — links are `int` / `ext` / `nofollow` / `other` (a
  `nofollow` rel wins over the kind; hidden links are skipped), headings `H1`…`H6`; labels are text
  nodes.
- **Scenario: highlight-link-kind-counts-the-port** — as the extractor: another port is `ext`, the
  default port is `int`.
- **Scenario: highlight-switch-replaces-overlay** — another mode replaces the overlay (still one
  host).
- **Scenario: highlight-off-removes-everything** — off restores `<html>`'s markup exactly, clears
  the state, settles `ended` (`replaced`, then `off`) and removes every listener it added (window
  `resize` and `pagehide`, the document's passive capture-phase `scroll`); off with nothing drawn is
  a no-op.
- **Scenario: highlight-is-bounded** — at most the cap's boxes; past `HIGHLIGHT_BUDGET_MS` it stops
  measuring.
- **Scenario: highlight-measures-across-frames** — slow rect reads are spread over several frames
  (`HIGHLIGHT_FRAME_MS` each) and every box still lands.
- **Scenario: highlight-draws-once-per-toggle** — the `ResizeObserver`'s initial observations (one
  per target, even delivered separately) are skipped: one toggle, one drawing pass.
- **Scenario: highlight-reuses-boxes** — a burst of layout events makes one more pass, on the same
  box elements, rewriting the one that moved.
- **Scenario: highlight-follows-scrolling** — an inner scroll container's (non-bubbling) `scroll`
  and the page's scroll redraw: a box in the pane moves, a fixed element's box moves down the
  document; once off, scrolling draws nothing.
- **Scenario: highlight-stops-when-page-removes-host** — the page removing the host: the next redraw
  stops the overlay, clears its state and settles `ended` with `removed`.
- **Scenario: highlight-ends-with-the-page** — `pagehide` stops it (`gone`).
- **Scenario: highlight-ended-script-answers-the-reason** — `watchHighlight` runs
  `highlightEndedScript` in `SEO_WORLD_ID` and answers its reason.
- **Scenario: highlight-script-is-self-contained** — the script parses, embeds the mode and config,
  and uses no `innerHTML` / `outerHTML` / `insertAdjacentHTML` / `document.write`, no
  `adoptedStyleSheets` / `CSSStyleSheet` / `<style>` / `style` attribute / `cssText`, no `eval`, Node
  or Electron.
- **Scenario: highlight-runs-in-seo-world** — `runHighlight` calls
  `executeJavaScriptInIsolatedWorld` once with `SEO_WORLD_ID`.

### Phase 11 Task 2: internal, external, lazy images, everything (`highlight.test.ts`)
`internal` / `external` outline only the links of that kind with today's styles, and a `nofollow`
link still draws as `nofollow`; `lazy-images` outlines the images with `loading="lazy"` (any case),
`lazy-first-viewport` when the box overlaps the first viewport (the top `innerHeight` × `innerWidth`
of the document), `lazy` otherwise; `all` draws the links, headings and lazy images together, each
capped as its own mode. The Links panel has "Internal" and "External" toggles beside "Highlight on
page", the Images panel "Highlight lazy images", Overview "Highlight everything" (`HIGHLIGHT_PANELS`).
- **Scenario: plan-internal-external-only** — `internal` boxes only the internal links (labels
  `int`), `external` only the external ones (`ext`); `other` links (mail, script) are in neither.
- **Scenario: plan-internal-shows-nofollow-as-nofollow** — an internal `rel="nofollow"` link shows
  under `internal` as `nofollow`, never under `external`; an external nofollow one under `external`.
- **Scenario: plan-lazy-images-marks-first-viewport** — only `loading="lazy"` images are boxed; one
  overlapping the first viewport is `lazy-first-viewport`, one below it `lazy`; eager and hidden
  images are not boxed.
- **Scenario: plan-all-combines** — `all` boxes the links by kind, the headings by level and the lazy
  images together.

## Controller (`apps/desktop/src/main/seo/__tests__/panels.test.ts`, fakes)
- **Scenario: highlight-sets-tab-state** — `seo.setHighlight` on the active tab paints the mode and
  reports it in `TabState.highlight` (the version bumps); another mode replaces it; `off` turns it
  off.
- **Scenario: highlight-only-on-active-web-page** — an empty tab, an unknown id, a background tab
  and a non-`http(s)` page answer `false` and paint nothing.
- **Scenario: highlight-failure-turns-off** — a paint that fails, or answers that it drew nothing,
  leaves the state `off`.
- **Scenario: highlight-removed-by-page-turns-off** — once drawn, main waits for the overlay to end;
  `removed` turns the tab's mode off (the version bumps); an end of a superseded overlay, or
  `replaced`, changes nothing.
- **Scenario: highlight-resets-on-navigation** — a fragment-only change keeps it; an in-page
  navigation to another URL turns it off and removes the overlay; a new document turns it off
  (nothing to remove).
- **Scenario: highlight-late-paint-after-navigation-is-removed** — a paint that lands after the page
  moved on is removed again; a superseded request never removes a newer one's overlay.
- **Scenario: highlight-resets-on-tab-change** — a new tab or activating another tab turns the left
  tab's highlight off and removes its overlay.
- **Scenario: highlight-resets-on-error-and-crash** — a main-frame load error or a crash turns it
  off.
- **Scenario: keyphrase-must-be-an-audit-ngram** (Phase 11 Task 2) — `keyphrase` with a phrase that
  is one of the tab's ready audit's n-grams paints with main's own target (the n-gram's text, its
  terms and the page's declared language) and sets `TabState.highlightPhrase`; the page's stored
  target query is accepted too; any other phrase, no ready audit, or a phrase for another mode answers
  `false` and paints nothing; another mode clears `highlightPhrase`.
- **Scenario: keyphrase-resets-on-navigation** — an in-page navigation to another URL and a new
  document turn `keyphrase` off and `highlightPhrase` back to `null`.
- **Scenario: open-background-tab** — an `http(s)` URL opens right of the active tab (after the tabs
  it opened), which stays active; the URL is loaded as given.
- **Scenario: open-background-tab-is-web-only** — `javascript:`, `file:`, `data:`, `app:`,
  `mailto:`, garbage and `''` open nothing.
- **Scenario: open-background-tab-respects-tab-limit** — at `MAX_TABS` nothing opens and the
  `tab-limit` notice is raised.
- **Scenario: copy-links-csv** — without a ready audit, or for another audit than the one shown
  (another `url` or `takenAt`), nothing is written (`null`); with it, the filtered rows are written
  as `linksCsv` and their count answered; the formula guard is on.
- **Scenario: copy-links-csv-broken-only** — with `brokenOnly`, only the filtered rows whose target
  (fragment aside) the tab's link check found `broken` are written, as "Broken only" lists them; no
  link check, or none broken, writes the header alone (`0`).
- **Scenario: copy-url-only-copies-audit-urls** — the audit's link, image, social image (parsed) and
  page URLs are written; any other string, a raw tag value, another audit than the one shown, or
  another tab's id, writes nothing (`false`).

## Router (`seo-router.test.ts`, `browser-router.test.ts`)
- `seo-procedures-reject-foreign-sender-first`, `seo-procedures-validate-input`,
  `seo-procedures-call-service` and `missing-seo-service-is-internal-error` cover
  `seo.setHighlight`, `seo.copyLinksCsv` and `seo.copyUrl` (unknown modes, filters with unknown
  values, an over-long query, a missing or non-boolean `brokenOnly`, a missing or malformed `audit` reference, extra keys, an empty or
  over-long URL are `BAD_REQUEST`).
- **Scenario: open-background-tab-calls-service** — `browser.openBackgroundTab` passes the URL to the
  service and answers its id or `null`; the browser router tests cover its sender check and input.

## Renderer helpers (`seo-view.test.ts`)
- **Scenario: rail-statuses** — Links, Images and Social dots come from their own categories;
  social findings colour Overview and Social, not On-Page.
- **Scenario: only-web-urls-are-openable** — only `http(s)` URLs get an enabled "Open in new tab".
- **Scenario: image-size-labels** — sizes as `w × h`, declared attributes with `?` for a missing one,
  the oversize ratio.
- **Scenario: highlight-follows-its-panel** — `highlightToClear`: an overlay is kept only while the
  sidebar is open on the panel that owns it (`HIGHLIGHT_PANELS`).
- **Scenario: link-query-is-capped** — the search is cut to `LINK_FILTER_QUERY_MAX_CHARS` without
  splitting a surrogate pair.

## Page panel helpers (`links-view.test.ts`)
- **Scenario: links-group-by-site** — links are grouped by host in the order the page first names each,
  document order kept inside a group; a port is part of the host; a link with no web address is in one
  last group, "Other links"; the heading counts the links it lists by kind ("kitchen.example · 2 internal links").
- **Scenario: open-link-follows-the-link** (`table-performance.test.ts`) — with "Broken only" on while a check
  runs, an open row stays the link that was opened when an earlier link is found broken too.
- **Scenario: same-check-keeps-the-focus** (`table-performance.test.ts`) — pressing the images check that is
  already chosen changes nothing, and no later update moves the focus.
- **Scenario: rel-count-of-a-cut-rel** (`links-view.test.ts`) — a link whose `rel` was cut may say more: the count of a
  flag it does not show ends in "+", and the followed ones are "up to" theirs.
- **Scenario: link-path-not-address** — a web link shows its path with the query and fragment; any
  other shows its address as written, and one with no usable URL says so.
- **Scenario: link-markup-says-what-rules-found** — "OK" only when no markup rule names the link and it
  has a URL; "No text" and "Script URL" when `links-empty-anchor` and `links-javascript-href` do. A link whose markup
  was not read to its end (`truncated`: its text or its rel) is "Not read whole" with an empty mark, and its row says
  "No anchor text read"; its script URL was read and still warns (`link-markup-not-read-whole`, `seo-page-panels.test.ts`).
- **Scenario: empty-filter-is-not-an-empty-page** (`seo-page-panels.test.ts`) — with links found broken and "Internal" leaving
  them out, the list says that no broken link matches the filters, not that none is broken.
- **Scenario: destinations-unchecked-are-counted** — the check bar counts each web target once, as a run
  does (fragment aside; mail and script links are never asked), and says "in the first N" for a list cut at its limit; a page with none says so, for as far as the list goes.
- **Scenario: links-say-what-was-read** (`seo-page-panels.test.ts`) — links in the page that were not read are "not read", never none;
  "Nothing to fix" and the total are scoped to the list.
- **Scenario: open-link-shows-its-whole-text** (`seo-page-panels.test.ts`) — the opened row has the link's text and target whole, wrapping (its
  row cuts them), and says when only the start of the text was kept.
- **Scenario: open-link-is-known-by-its-address** (`seo-page-panels.test.ts`) — as for images; when the open row goes, the
  focus it held goes to the filter that is on.
- **Scenario: broken-highlight-can-be-turned-off** (`seo-page-panels.test.ts`) — while a new check has found none yet.

- **Scenario: images-lead-with-the-worst-check** (`images-view.test.ts`) — the check shown first is the worst
  one that names an image (severity, then the list's order), or none.
- **Scenario: images-say-each-result** — each check's heading and line in the page's numbers, singular and
  plural, "in the first 500" for a cut list; an image with no size to judge by is "not measured", and a check
  has its pass mark only when every image of the page was read and measured. What the extractor marks `unread` is
  not measured, for the checks that ask for it.
  A check's heading claims no more than its line: "…, 1 not measured", or only "1 image not measured".
- **Scenario: image-row-says-what-was-not-measured** (`seo-page-panels.test.ts`) — "Size not read" and "not read", apart
  from "No layout size" and "not loaded".
- **Scenario: images-keep-findings-no-check-has** (also `seo-page-panels.test.ts`) — an image finding no check line is
  about ("Alt text is very long") is listed with its numbers, why and fix: in the first card when no check found
  anything, which then says "1 notice for 2 images" and not "No problems found"; else in a card of its own.
- **Scenario: images-total-of-a-cut-list** (`seo-page-panels.test.ts`) — "All images 500 of 900".
- **Scenario: open-image-is-known-by-its-address** (`seo-page-panels.test.ts`) — the open row stays the image that was
  opened when a later audit has another image before it; two images with one address are two rows.
- **Scenario: open-row-is-known-by-all-it-says** (`seo-page-panels.test.ts`) — rows that share an address are told apart by
  the rest of their markup (a link's text, rel and target; an image's alt text and attributes, then its measured
  size), so turned round the open one is still the one that was opened; one read whole is not the one that was not.
  Only rows alike in all of it go by which of them comes first.
- **Scenario: every-finding-in-every-state** (`page-panels-findings.test.ts`) — every rule of each page panel, in
  each of its states (a page with everything, with nothing, read in part, not read; each mode and check state): its
  title, why it matters and the fix are on the panel, in sight or in a row that opens.
- **Scenario: panel-claims-of-a-page-read-in-part** (`page-panels-findings.test.ts`) — each page panel over the cuts of
  `coverage-every-claim-on-every-cut` (`seo-rules.feature.md`): of a page something was left out of, a panel ticks
  nothing, and says no "none", "no …", "all", "same", "good", "weak" or count, that it would not of the page read whole, unless it
  says in the same words that it speaks of what was read.
- **Scenario: panel-controls-never-lose-the-focus** (`page-panels-focus.test.ts`; each page panel in the SEO Sheet, every
  control in turn with every row open) — the whole audit runs again, a rescoring, a page with nothing left to
  list, an accessibility check that begins and ends, and using the control itself: when the control goes or is
  disabled, the control before it that is still there has the focus, else the panel's first, else the sheet's Audit.
- **Scenario: thumbnail-off-screen-keeps-the-focus** (`seo-page-panels.test.ts`) — a thumbnail whose picture is let go
  keeps the focus and opens nothing until it is back.

- **Scenario: cut-address-is-not-opened-or-copied** (`seo-page-panels.test.ts`) — an address that lost its end is
  another address: every panel shows it, says that only its start was kept, and neither opens nor copies it. A link's
  or an image's says so itself (`hrefTruncated`, `srcTruncated`); where no mark is kept (social tags, structured data,
  the JavaScript lists) one as long as the extractor keeps (`maxUrlChars`) may be cut.
- **Scenario: address-at-the-limit-is-whole** (`seo-page-panels.test.ts`) — a link's or an image's address exactly at
  the limit, with no mark, opens and copies.

- **Scenario: social-cards-say-what-they-borrow** (`social-view.test.ts`) — a card's line names the fields it
  takes from Open Graph or the page, and the ones it has none of; `null` when all are its own. A title or description
  it would take from the page is "not known" while the page's was not read, there, in the card and in its sources.
- **Scenario: social-warning-fits-the-value** — an http: image needs a secure URL; a relative one, or
  another scheme, needs the full https:// address.
- **Scenario: social-tags-set-are-counted** — a blank tag is not set.

## Panels (renderer)
- The rail lists Overview, On-Page, Links, Images, Social, Schema (Task 3: `seo-schema.feature.md`), then the panels
  still to come.
  A panel's issues keep their rule, its why and its fix one step away (surface polish 7: where each sits is
  said below).
- Links: one table (Link, Markup, Destination) under the type chips with their counts, the search box
  and the rel select, whose options carry the rel counts. The links are grouped by site, in the order
  the page first names each, with the anchor text (or "No anchor text") over the path; a link with no
  web address is under "Other links" with its address as written. Markup says "OK", or what the markup
  rules found on that link ("No text", "Script URL"), "No URL" for a link with no usable one. Destination
  says "Not checked" until a check answered for that target, so unchecked never looks like passed
  (`seo-checks.feature.md`). Under the path: the rel flags and the target. The chosen row opens its full
  URL, where a redirect ended, "Open in new tab" (`http(s)` only) and "Copy URL". Under the table:
  "Highlight on page" and Copy CSV with its number of rows ("Broken only" included; disabled when none
  are). The markup rules' issues are one section row over the table, only when there are any. Capped:
  "Showing the first N of M links."
- Images: the first card leads with a check's result in this page's numbers ("1 of 2 images has no alt
  text"), its severity, one line of why, the images it names with their actions, and the rule's full why
  and fix; it takes the place of an Issues card. At first the check is the worst one with something to
  fix; with none it says no problems were found. The images it does not name follow in a quieter group.
  Under them the checks are one list, each with its result ("None", "3 of 9", and how many images could
  not be measured); choosing a line shows only the images that check names, moves the focus to the
  heading that says so, and sets what Copy CSV exports; "All images" goes back. "Lazy-loaded images" is
  a count there with its highlight button. The button is away only when every image was read and none is lazy: past
  the images frost listed the highlighter still finds them, and while it is on it can be turned off
  (`lazy-highlight-reaches-past-the-list`, `seo-page-panels.test.ts`). Each group shows its first
  `IMAGES_SHOWN`, then "Show all"; the focus goes to the first one added. A row: the thumbnail, the file
  name and shown size, the alt text (or "Decorative"), what else is wrong with it, "Open"
  (`http(s)` only) and "Copy URL"; its name opens the full URL, the attributes, the file's size and `loading`.
- Social: the share preview comes first, at the panel's width: Open Graph, Twitter or Both in a
  segmented control, a large-image card (Open Graph) and a summary card (Twitter card tags) drawn from
  the tags (bounded image preview, declared size). When og:image breaks `og-image-not-https`, the
  warning is the bottom of the card that shows the image: what the image needs, its URL as written, the
  fix, why it matters, "Open image" and "Copy URL", and the address those act on stays under each card that uses it when
  it is not the value as written (`social-warning-keeps-the-address`, `seo-page-panels.test.ts`); otherwise
  each card's image URL has its actions under the card. In Twitter mode the summary card has the warning when it
  shows that image, by its own tag or og:image's; when it shows another, the finding is with the other social issues
  (`social-warning-in-every-mode`, `seo-page-panels.test.ts`). A cut address says so and has neither, and two of them are
  never called the same image (`social-cut-images-are-not-the-same`, `seo-page-panels.test.ts`). Under
  the preview: a line per card for what it takes from elsewhere ("The Twitter card takes its title,
  description and image from Open Graph."), and who asks for the preview images. Then the other social
  issues, and the two tag lists, which say how many are set while closed ("4 of 8 set") and hold every
  field ("Not set" when absent) and where each card's title, description and image came from.
- On-Page's Headings section has the headings highlight toggle.
- Everything page-derived is React text inside `<bdi>` (`PageText`): no `<a>`, no `<img>`, no
  `style=` props.

## End to end (`apps/desktop/e2e/seo-panels.e2e.ts`, loopback pages)
- **Scenario: links-table-and-filters** — counts per type and rel, seven rows under their sites in the
  order the page first links to each, a destination nobody checked saying so, the target shown, the
  rail's Links dot; type, rel, `followed` and search filters narrow the rows; a page with more than
  `maxLinks` links says "Showing the first 1,000 of 1,100 links."
- **Scenario: links-copy-csv** — Copy as CSV with the external filter puts exactly the header and
  the two external rows on the system clipboard (read in main), quotes and the formula guard
  applied.
- **Scenario: links-open-in-new-tab** — an open row shows its whole URL, and its "Open in new tab" opens a background tab that loads
  the link while the page's tab stays active; "Copy URL" copies the href; `mailto:` and
  `javascript:` rows cannot be opened; the sidebar has no `<a>`.
- **Scenario: images-table** — an image shown at 100 × 50 from an 800 × 400 file is oversized (8×), a
  lazy image at the top is flagged, one without width/height and one without alt are flagged, a lazy
  image far below is not; `srcset` files are measured as files: a 1600w candidate shown at 400 × 200
  (1,600 × 800, 4×), a 3x candidate (900 × 450, 3×), a `<picture>` source (1,200 × 600, 4×); an image
  CSS sizes without attributes is not flagged; the worst check leads and its images come first, the
  others six at a time ("Show all" hands the focus to the first it adds); each check selects its images
  with its rule and fix; the
  thumbnail opens a modal preview without navigation.
- **Scenario: social-card-previews** — the Open Graph and Twitter fields, both
  cards from their own chains (the summary card's title from `twitter:title`, the large card's from
  `og:title`), the declared size, how many tags are set, the insecure image's warning with its URL and
  the `twitter-card-missing` issue are shown,
  and the correct images load from both URLs through main.
- **Scenario: highlight-links-leaves-no-residue** — on: seven boxes with the right kinds (read in the
  isolated world), one drawing pass for the toggle, nothing visible in the page's own world
  (`window.__frostSeoHighlight` is undefined there), one extra element in the page's `<html>` with a
  closed shadow root and no page element changed; off: `<html>`'s markup is exactly what it was; on
  again then a navigation with the Links panel open: the toggle is off and the new page has no
  overlay; on then a new tab: the overlay is removed from the page it was on.
- **Scenario: highlight-follows-the-sidebar-and-the-page** — collapsing the sidebar, and opening
  another panel, each turn the overlay off and leave the page's `<html>` as it was; the page removing
  the overlay's host stops it and the toggle unpresses.
- **Scenario: highlight-external-only** (Phase 11 Task 2) — the Links panel's "External" toggle
  draws boxes only over the page's external links (`ext`, and `nofollow` for an external nofollow
  one), none over its internal links; off leaves the page's `<html>` as it was.
- **Scenario: highlight-lazy-images** (Phase 11 Task 2) — the Images panel's "Highlight lazy images"
  boxes the lazy image at the top as `lazy, first screen` and the lazy one far below as `lazy`, and
  not the eager images; leaving the panel removes it.
- **Scenario: highlight-headings-on-strict-csp-page** — a page served with `style-src 'none'`,
  `script-src 'none'` and Trusted Types (its own `setAttribute('style')` has no effect) gets three
  heading boxes whose CSSOM styles apply (absolute, solid border in the H1 colour, white 10 px
  labels); links mode too; off leaves no residue.
- **Scenario: page-text-is-inert-in-new-panels** (Review Focus `page-text-is-inert-in-sidebar`,
  extended) — markup, `javascript:` URLs and bidi overrides in anchor text, targets, alt text,
  `loading`, og and twitter values render as literal text in Links, Images and Social with every row
  and issue opened; the SEO Sheet gains no remote `img`, `script`, `a`, `iframe` or `[style]`; nothing ran
  in the chrome; a `javascript:` link or og:image cannot be opened.
- **Scenario: page-panels-hold-long-text** (`apps/desktop/e2e/seo-page-panels.e2e.ts`; surface polish 7) — a page of
  long unbroken words, Japanese and Arabic text, markup and long addresses in every value, its links and
  accessibility checked: Links, Images, Social, Schema, Indexability, Page Speed, Compliance and
  JavaScript, every row open, never scroll sideways and cut no text but a one-line page value (which
  ends in an ellipsis) at the panel's default, narrowest and widest width. A short value
  (`Not set`, a header's value) is never the one that is cut, and a finding's facts never sit in a
  column a few letters wide. In Links the anchor, path, rel flags and
  target badge stay in the Link column at all three widths. Check that
  the measured labels include the long target at each width. It can end
  in an ellipsis but never extends into Markup.

## Working through many links

- **Scenario: links-skip-to-tools** — Above more than 20 matching links,
  a single action after the filters moves focus past the rows to the
  highlighting, CSV and destination tools. Offer the return trip to search.
  Neither jump activates a tool, changes the results or makes a request.
- **Scenario: links-clear-filters** — One Clear filters button resets the
  type, rel, text, Broken only and open row together. Restore focus to
  search and show all the links from the existing audit. No extra button
  with the filters already clear. Distinguish zero matches from a page
  with no links without repeating the zero count.
