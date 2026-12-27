# Feature: faster review in the SEO Sheet

The [design review](../docs/ui-reference/seo-sheet-review/README.md) records the source observations. These selected scenarios supersede earlier presentation details in the individual panel specs, including Margin. Fixture numbers, findings, properties and device sizes are examples. Derive every value from the current tab. Keep the existing bounded, inert text, audit references and explicit consent rules for requests, downloads and local operations. Preserve all keyboard and forced-color access. No automatic external operations on disclosure or navigation.

Acceptance in apps/desktop/e2e/seo-sidebar.e2e.ts (seo-sheet-workflows, rail-manages-pins-at-short-height), the individual panel suites and renderer tests.

## Navigation and evidence

- Keep the current scroll position during background rescoring and over a new audit. Reset for a new panel or document, and restore the exact position when returning to a finding.
- URL Inspection uses the same effective canonical as Indexability. Keep inspection separate during refresh. Return to Indexability when the document changes, without requesting performance data.
- The SEO Sheet address uses main’s credential-free current address, including its fragment and any text beyond the snapshot limit. The copy action requires a matching ready audit. All other URL copies retain their existing allowlist.
- Broken links and internal redirects belong to Destination checks. A partial accessibility check must say Partial in both summaries even if no violations were found.
- A Schema node chosen from another node’s fields moves the focus to its heading. Switching Fields and Raw keeps the chosen node and the toolbar’s focus. Changing After keeps a compatible Before selection.

## Overview

- **Scenario: 01A — Summarize health once** — Lead with one compact summary: the score, its band, the checks passed, and the 19 check areas as one strip with a legend of counts. The fixes follow, split by severity, the first one open with its fix and the button that leads to it. (Surface polish 6 put the summary first; the open finding keeps the work in the first screen.)
- **Scenario: 01B — Make Inspect image the primary action** — Use a filled button for inspection. Keep Show on page secondary and put Copy URL beside the filename.
- **Scenario: 01C — Separate notices from fixes** — Replace “Show all 10” with a disclosure for the seven notices. Keep an all-findings view and never hide a remaining fix.

## On-Page

- **Scenario: 02A — Compare the two addresses** — Show “Self-canonical” only when the addresses match. Expose the full URL once, or show both with the differing segment marked.
- **Scenario: 02B — Distinguish length from fit** — Give each field one line (characters with their range, width with its limit) and one verdict. Mark the words mobile drops in the text itself. Open the matching Content preview.
- **Scenario: 02C — Turn totals into shortcuts** — Answer Content, Links and Images in their own rows; each opens to its totals and a button to its panel. Land on the relevant list with a return path, and return to the open row, every row as it was left and the button in view.

## Content

- **Scenario: 03A — Put the cutoff beside the preview** — Show the device with a cutoff first, with Mobile, Desktop and Both in the preview's head. Keep the dropped words in the preview, marked, and show the text's width once against every limit.
- **Scenario: 03B — Group optional formats** — Keep the formats, the shown parts and the site name in "Preview options" under the evidence, its row naming the format in use. List eligibility reasons there and keep New draft visible.
- **Scenario: 03C — Link directly to writing tools** — Switch between four views: Preview, Query, Phrases and Readability. Keep the local notes and delete action in a dedicated disclosure under every view.

## Links

- **Scenario: 04A — Distinguish markup checks from destination checks** — Give each link a Markup and a Destination column. A destination nobody asked for says “Not checked” in its row, and the bar under the table counts them (“2 destinations not checked”) with Check links and the cookie and logging disclosure. (Surface polish 7.)
- **Scenario: 04B — Use counts as filters** — One row of type chips with their counts, then search and the rel menu, whose options carry the rel counts. Links are grouped by site and show the path; the chosen row opens the full URL and its two actions.
- **Scenario: 04C — Label the scope of each action** — Put highlight modes in one menu. Label the CSV action with the number of visible rows so page highlights and filtered exports stay distinct.

## Images

- **Scenario: 05A — Combine counts and filters** — Lead with the worst check’s result and the images it names, then the rest. Every other check is a line with its result under them; choosing one filters the images. (Surface polish 7.)
- **Scenario: 05B — Lead each row with the filename** — Show the source tail, rendered size and alt text first. Put attributes and natural dimensions in expandable details, with the full URL available.
- **Scenario: 05C — Bring actions to the file** — Give every row its own Open and Copy URL actions. Keep lazy-image highlighting on the line that counts lazy images.

## Social

- **Scenario: 06A — Put the failing tag first** — Join the warning to the card that shows the image: what it needs, the full address as written, the fix, Open image and Copy URL together. (Surface polish 7.) Don’t assume an HTTPS version exists.
- **Scenario: 06B — Use one preview slot** — Open the panel with the preview at full size. Switch between Open Graph, Twitter and Both instead of stacking the illustrations, and flag a shared image.
- **Scenario: 06C — Show where text came from** — Say in one line per card what it borrows. Say how many tags are set while a list is closed. Expand the original tag rows for missing and overridden fields.

## Schema

- **Scenario: 07A — Label blocks and nodes separately** — Outline every node, nested ones drawn under the node that holds them, a rule between blocks. Count blocks and nodes separately, and show the chosen node’s format and block. (Surface polish 7.)
- **Scenario: 07B — Attach the notice to its property** — Mark the node in the outline (“1 optional”) and list sameAs once, as a field that is not set.
- **Scenario: 07C — Keep one block in focus** — Use one Fields, Raw and Copy toolbar for the block that holds the chosen node. Keep every other node one click away in the outline.

## Indexability

- **Scenario: 08A — Scope the verdict** — Say what the current page permits, over the steps a search engine takes: crawl, fetch, index, canonical, sitemap, Google's index. The last is not known from here; a separate route opens URL Inspection in Search Console for the actual status when available.
- **Scenario: 08B — Connect the sitemap notice to its check** — The sitemap check sits at its place on the path: what robots.txt declares, the fallback path and the on-demand check together. Explain who sees the request before it runs.
- **Scenario: 08C — Turn summary cells into evidence rows** — Each step keeps its raw value beside it and opens in place. Keep redirects, raw headers and agent-specific matches one step away.

## Page Speed

- **Scenario: 09A — Show which reading counts** — The verdict comes first and says how many of the three vitals it rests on. Place Live and At audit time together under it, and say beside the CSV button which reading health, the SEO Rail and CSV use.
- **Scenario: 09B — Use full-width metric rows** — Each vital sits on its scale with both thresholds always written. INP without an interaction shows an empty dashed scale, "Not measured" and what to do. Core vitals are shown; supporting metrics are one row.
- **Scenario: 09C — Bring the live notice forward** — One timeline places first byte, load and first paint in order. Under it a compact diagnostic index shows the issues' count and useful totals at rest, with full timing and request tables on demand.

## Compliance

- **Scenario: 10A — Surface the unchecked test** — Use “Not run” in Overview and in the accessibility row until the test runs. Keep the cost and scoring note next to its button.
- **Scenario: 10B — Split errors from advice** — The HTTPS error is the first fix, open, with frost's own fix text; mixed content and HSTS wait below it. Name the advisory headers in one small block, apart from what is to fix.
- **Scenario: 10C — Unify header evidence** — Combine each notice with the matching header value and remedy. Separate not applicable from missing. Every header frost reads is a click away.

## JavaScript

- **Scenario: 11A — State the comparison precisely** — State a count of matched fields and the two sources, directly over what it means for crawlers. The fetching identity is with the request.
- **Scenario: 11B — Collapse unchanged fields** — Every field shows its value and a match mark on one line; the ones that differ come first, and a filter leaves only those.
- **Scenario: 11C — Align served and rendered values** — Fold the request to its status, size and time. Response details, the explicit cookie-free fetch action and the logging note are together inside.

## SERP

- **Scenario: 12A — Lead with results and ownership** — Put composition and organic share immediately below the query. Keep Edit search and feature outlines near the evidence.
- **Scenario: 12B — Label both rank systems** — Give list position its own column. Label organic position separately and state that ownership excludes ads.
- **Scenario: 12C — Move setup below the results** — Group tracking, external engines, intent and selectors under tools, keeping prerequisites and send disclosures visible before each action.

## Visibility

- **Scenario: 13A — Lead with the number of completed checks** — Lead with “Based on 3 of 4 checks” and mark the score as partial. Name the pending check and keep this score separate from page health.
- **Scenario: 13B — Move the probe entry up** — Link directly to the full request review from the unchecked row. Require an explicit Run after the disclosure. Never probe automatically.
- **Scenario: 13C — Separate evidence from explanation** — Show a short status row for each check. Expand the evidence behind the score (methodology, unscored checks, assistants) and query intent independently. List the differences first after a run.

## Search Console

- **Scenario: 14B — Consolidate date and filter controls** — Use one range picker with presets and custom dates, on the scope's row. Summarize country and device beside the property, keeping scope and active filters explicit.
- **Scenario: 14C — Make queries readable at 360 px** — Show each query with its clicks, impressions and position without opening a row, and retain a full-table view, with CTR, with persistent headers.

## Changes

- **Scenario: 15A — Separate the two capture types** — Make Save version the primary action, the timeline's next point, and give Screenshots its own disclosure beside the project destination. Disclose scrolling before full-page capture.
- **Scenario: 15B — Show the comparison once** — Show the two compared versions as points on one timeline, each with its complete time and date, and open the other versions from either point.
- **Scenario: 15C — Make edits easy to scan** — Show each change once, the old and new words in the same sentence or as old → new, struck through and underlined. Link the regions of a long list.

## Inspector

- **Scenario: 16A — Give search its own line** — Make the search the first row over the tree: the query field, then Text or CSS selector, then Search. Adapt the example and accessible label to the chosen mode.
- **Scenario: 16B — Shorten the picker briefing** — Say in one line, always in view, that the page can detect a pick, and keep the full event details available under it before picking. Make Cancel occupy the same location while active.
- **Scenario: 16C — Make the tree easier to navigate** — Use taller disclosure rows and more generous targets. Say on each heading, link and image what it means for search ("Level 2", "No alt"). Under the tree, show the path to the selected node, then its SEO facts first. Retain arrow-key behavior.

## SEO Rail

- **Scenario: 17A — Keep More Panels within reach** — Let the icon list scroll regardless of which panels are pinned. Reserve space for More Panels whenever a panel is unpinned.
- **Scenario: 17B — Show when more icons are below** — Show how many panels are below the viewport, with a down control that advances the list. Keep the focused item in view.
- **Scenario: 17C — Label focus and status** — Show every panel's name on the rail while it has room (`seo-sidebar.feature.md`, The rail's names). On the icon rail, show the same concise label on keyboard focus and hover. Include status in the accessible description. Never draw over the native Page Card.

## More Panels

- **Scenario: 18C — Offer pinning in place** — Provide a separate Manage pins mode so a user can restore several panels without opening each. Preserve focus and make changes reversible.

## SEO Sheet

- **Scenario: 19A — Keep the path visible** — Use a second line with the host and a distinctive path tail. Provide a focusable full-address disclosure with safe copy.
- **Scenario: 19B — Name the audit action** — Give the rerun control a visible Audit label when space permits. During a run announce progress, prevent duplicate requests and expose Retry only for recoverable failures.
- **Scenario: 19C — Standardize the footer** — Keep Quick open in a consistent position. Show the audit time and its duration in one line. Use tool-specific status on panels without audit data.

## Reading controls at compact widths

- **relief-finding-and-command** — Quick open in the SEO Sheet footer
  exposes the entire visible legend in its accessible name, including the
  platform shortcut. A shortcut opens the same Command Palette.
- **content-panel-on-article** — In Content, each N-gram's four place marks
  have one accessible text equivalent describing where the phrase appears.
  Absent marks must remain readable, with at least 4.5 to 1 contrast.
  The filled present mark and dotted unknown mark remain distinct.
- **ai-readiness-static-score-before-probes** — In Visibility, Review
  probe requests has at least 24 px in each dimension and remains a
  preview. It focuses the explanation without making a request. When
  last in the checks, its target includes the space to the divider so the
  summary below does not move to accommodate an extra gap.

## Reading the check results

- **overview-checks-round-trip** — The Result Strip stays compact and in
  category order. Its heading is a separate whole-row button at least
  24 px high that reaches the list without aiming at a tiny mark. Start at
  the first check. Picking a mark still goes to its own row. A focused row
  is obvious even on a white card. The full name and the state of every
  category remain readable, including Page speed when it is partial and
  JavaScript when unavailable. No ellipsis or horizontal scrolling.
  Escape from the row or Back to score returns to the exact entry point
  with the score in view. It does not navigate or reopen a finding.
  The same 19 targets are present before and after an audit refresh.
  Completing the Accessibility check changes its state, keeping the
  original mark as the destination for Back to score.
- **serp-intent-model-missing** — Query intent in Visibility has a short
  readable input hint on a narrow SEO Sheet. The query field and Classify
  button remain usable together, even with no model enabled. Expanding the
  disclosure reveals the form directly, without a second heading or card.
