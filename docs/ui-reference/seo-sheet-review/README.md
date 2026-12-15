# Frost SEO Sheet UX review

[Open the interactive comparison](index.html) in a browser with the adjacent
`captures` folder. **Start here** groups six high-priority changes. **All ideas**
searches all 57 by ID, name or description. **Show** highlights the corresponding
part of a proposal. Check any combination and use **My picks** to copy or save
a plain-text list. Picks are local to that viewer and never apply changes to Frost.

## What to fix first

**Restore navigation.** At 1280 × 600, open Changes, unpin it and switch to Images.
In that state More Panels starts 126 px below the visible SEO Rail. Scrolling the
wheel over the icons leaves the scroll offset at zero. The [rail overflow rule](https://github.com/SnowOpsHQ/frost/blob/d1286ee283f6f04c8e526d5cb59d73098119f95a/apps/desktop/src/renderer/styles.css#L10170-L10178)
only enables scrolling while Changes is present. [17A](index.html#17A) keeps More
Panels reachable regardless of the saved pins. Verify this first with a short window,
then with the SEO Devtools Drawer open.

**Say what has been checked.** Three different states look complete at a glance.
[04A](index.html#04A) separates clean link markup from unchecked destinations.
[13A](index.html#13A) leads with three of four checks in Visibility, keeping the
score of 100 visibly partial. [10A](index.html#10A) reconciles the green
Accessibility check in Overview with Compliance's idle test. Use the same status
terms in summaries and details. Never run a network request or heavy test to
make an empty state go away.

**Put the evidence next to the decision.** [05A](index.html#05A) lets the counts
filter the image list so the affected file appears sooner. [03A](index.html#03A)
shows the 31 px mobile overrun beside the actual cutoff. In the test fixture
the Content body measured 3,032 px inside a 627 px viewport. Visibility measured
3,196 px inside 657 px. Both span nearly five viewports. These measurements
describe the sample pages. They do not predict how much time a change will save.

## Review path

Each row opens a proposal in the local HTML document. The numbers identify
surfaces, and A, B and C identify independent decisions on each one.

| Step | Task | Assessment |
| --- | --- | --- |
| [01 · Overview](index.html#01B) | Pick a finding and return | Strong focus restoration. The two inspection actions compete. |
| [02 · On-Page](index.html#02A) | Compare page facts | Useful outline. The two truncated URLs are hard to compare. |
| [03 · Content](index.html#03A) | Check the mobile snippet | The width warning is separated from the preview. |
| [04 · Links](index.html#04A) | Check destinations | Local and network results need separate status labels. |
| [05 · Images](index.html#05A) | Find missing alt text | The Overview route works well. Direct entry repeats the counts. |
| [06 · Social](index.html#06A) | Trace a preview warning | Safe local previews. The full failing value is far below the warning. |
| [07 · Schema](index.html#07A) | Locate an affected node | Block, node and suggestion counts need a clearer relationship. |
| [08 · Indexability](index.html#08A) | Interpret the verdict | Strong summary. Eligibility and actual index status need separation. |
| [09 · Page Speed](index.html#09A) | Identify the scored reading | The live and audit distinction comes too late. |
| [10 · Compliance](index.html#10A) | Check accessibility coverage | Idle status is buried and conflicts with Overview. |
| [11 · JavaScript](index.html#11A) | Compare served and rendered fields | Good evidence. Fourteen matches repeat the same verdict. |
| [12 · SERP](index.html#12A) | Check result ownership | Setup precedes the results. Organic rank and list position differ. |
| [13 · Visibility](index.html#13A) | Identify missing coverage | A partial score looks complete. The probe entry is hard to find. |
| [14 · Search Console](index.html#14A) | Read a sparse date range | Data freshness is easy to miss. Days without data need labels. |
| [15 · Changes](index.html#15A) | Compare saved versions | Repeated timestamps crowd out the diff. |
| [16 · Inspector](index.html#16A) | Search the tree | The query hint clips even at the default width. |
| [17 · SEO Rail](index.html#17A) | Reach More Panels | Reproduced a scrolling failure with Changes unpinned. |
| [18 · More Panels](index.html#18A) | Restore unpinned tools | Escape returns focus correctly. Pin management takes extra navigation. |
| [19 · SEO Sheet](index.html#19A) | Identify the page and audit | The header hides the path and the footer varies across panels. |

## Evidence and limits

The before images are fresh captures of the Linux Electron build at `d1286ee2`
on December 14, 2026. The [desktop visual fixtures](../../../apps/desktop/e2e/visual.e2e.ts)
provided a local guide, a synthetic results page, two versions of a page, simulated
crawler responses and test Search Console data. The primary captures cover both
themes at 1280 × 800, with separate short-window and narrow Overview checks.
The fixed sample data, clock values and timings are illustrative. No real account
or production site was used.

The after layouts are static studies. The review controls are interactive.
The review covers the left dock defined in the [surface inventory](../SURFACES.md).
It excludes the separate SEO Devtools Drawer and other Workspace Sheets.
Accessibility risks and proposed acceptance checks are listed under each comparison.
A keyboard spot check cannot establish screen-reader, forced-color, zoom or
cross-platform behavior. No participant usability testing was performed.

Run the [document checks](review.test.mjs) from the repository root with
`node --test docs/ui-reference/seo-sheet-review/review.test.mjs`.
