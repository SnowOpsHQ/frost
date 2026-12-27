# Workspace performance and accessibility recheck

26 December 2026 UTC · Linux x64 · `2cb32321`

A Linux accessibility client read the filtered results and the restored list of 1,000 links
in 408 ms, down from 504 ms. The full list used 19% less JavaScript heap. On the test
display, switching themes with that list open reached its final colours in 130 ms, down
from 288 ms. The sampled label stayed above 4.5∶1 contrast after the fix.

The **previous build** is the [first performance follow-up](workspace-performance.md)
(`663e8d33`). The **first review** is the [Workspace review](workspace-review.md)
(`4d10b86a`). Both already expose all 1,000 links. Each ran in a separate comparison
with `2cb32321`. Use values within the same comparison.

Tables show medians in milliseconds unless labelled otherwise. **Change** compares the
previous and revised medians. **Lower** counts pairs where the revised value fell. Each
pair used fresh profiles. The launches alternated which build ran first. For repeated actions
each launch contributes one observation. Small changes, especially a single callback
interval, can depend on when the action falls in a refresh cycle.

## Links and Network

The Links SEO Panel reuses subscriptions and unchanged cell descriptions. Network
skips unchanged request groups. Clipped labels no longer create individual scrolling
areas. Cells draw their own status marks and keep the status text accessible by name.
In Links the anchor, path and target keep their text direction and native tooltips.
The whole row remains clickable.

| Measurement | Previous → revised | Change | Lower | First review → revised | Lower |
| --- | ---: | ---: | ---: | ---: | ---: |
| First destination status for 400 links with Linux accessibility active | 176.1 → 155.3 | −11.8% | 9/9 | 201.6 → 151.7 | 9/9 |
| Linux client, filter and restore 400 links | 195.5 → 165.9 | −15.1% | 9/9 | 230.8 → 167.2 | 9/9 |
| Linux client, narrow 1,000 links to 11 | 139.7 → 117.2 | −16.1% | 9/9 | 84.5 → 116.4 | 0/9 |
| Linux client, restore all 1,000 links | 364.2 → 290.7 | −20.2% | 9/9 | 511.5 → 290.8 | 9/9 |
| Linux client, both edits | 503.8 → 408.3 | −18.9% | 9/9 | 597.5 → 408.0 | 9/9 |
| Linux client, both edits with 500 new-tab targets | 536.1 → 438.5 | −18.2% | 9/9 | 626.7 → 437.4 | 9/9 |
| Chromium accessibility enabled, both edits to two correct callbacks each | 81.9 → 75.3 | −8.1% | 9/9 | 216.1 → 75.3 | 9/9 |
| Restore 513 Network requests | 93.0 → 79.9 | −14.1% | 9/9 | 118.4 → 81.1 | 9/9 |
| Restore 513 requests, renderer CPU | 64.6 → 53.8 | −16.6% | 9/9 | 91.2 → 57.2 | 9/9 |

The Linux AT-SPI client waited for the correct row count and the names of the first and
last results. The interval includes polling and communication with the app. Combined
times use the sum within each cycle before taking medians. Chromium callbacks, Linux
accessibility updates and visible pixels are separate observations.

Gemini 4 Neon repeated the 1,000-link check in three separate pairs against the
previous build. Filtering fell from 138.4 to 114.7 ms, restoring from 367.8 to
295.2 ms and the combined time from 508.6 to 410.5 ms. All three measures fell
in each pair. These six launches covered 30 cycles and kept search focus and the
expected names and counts. The table above uses only the original nine pairs.

### Memory while filtering

Narrowing to 11 links reached the Linux client 22 ms sooner than in the previous
build and 32 ms later than in the first review. The first review discarded excluded
rows. Reusing them now saves 221 ms when restoring all 1,000 links, compared with
that review. Excluded rows are inert. They take up no height and have no keyboard
stops or accessibility entries.

**Keeping rows has a memory cost.** With 11 matches, the revised build used 3.3 MiB
more JavaScript heap and 18.8 MiB more Blink heap than the first review. With all
1,000 links visible, both heaps were smaller than in that review. Both were also
smaller than in the previous build with either list size. Leaving Links released
the rows. Back in Overview the Blink heap measured 3.37 MiB.

Blink is Chromium’s rendering engine. Its heap includes document objects. The two
heap measurements follow garbage collection and cover only part of process memory.
The search starts with 1,000 links or 513 Network requests. Each cycle filters
the list and restores it.

| Measurement | Previous → revised | Change | Lower | First review → revised | Lower |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1,000 links, JavaScript heap in MiB | 13.55 → 11.01 | −18.7% | 7/7 | 16.19 → 11.01 | 7/7 |
| 1,000 links, Blink heap in MiB | 24.06 → 22.76 | −5.4% | 7/7 | 32.96 → 22.62 | 7/7 |
| 11 matches, JavaScript heap in MiB | 13.61 → 10.94 | −19.6% | 7/7 | 7.66 → 10.94 | 0/7 |
| 11 matches, Blink heap in MiB | 24.15 → 22.46 | −7.0% | 7/7 | 3.64 → 22.45 | 0/7 |
| No matches, JavaScript heap in MiB | 13.58 → 10.92 | −19.6% | 7/7 | 7.44 → 10.92 | 0/7 |
| No matches, Blink heap in MiB | 24.37 → 22.65 | −7.1% | 7/7 | 2.39 → 22.64 | 0/7 |
| After 10 more cycles, JavaScript heap in MiB | 13.86 → 11.18 | −19.4% | 7/7 | 12.38 → 11.17 | 7/7 |
| After 10 more cycles, Blink heap in MiB | 24.54 → 22.78 | −7.2% | 7/7 | 30.80 → 22.77 | 7/7 |
| Back in Overview, JavaScript heap in MiB | 7.61 → 7.60 | −0.2% | 7/7 | 7.57 → 7.60 | 0/7 |
| Back in Overview, Blink heap in MiB | 3.35 → 3.37 | +0.7% | 0/7 | 3.27 → 3.37 | 1/7 |
| One matching Network request, JavaScript heap in MiB | 8.97 → 8.78 | −2.1% | 7/7 | 6.40 → 8.78 | 0/7 |
| One matching Network request, Blink heap in MiB | 7.56 → 7.20 | −4.9% | 7/7 | 2.75 → 7.20 | 0/7 |

### Rapid edits

| Measurement | Previous → revised | Change | Lower | First review → revised | Lower |
| --- | ---: | ---: | ---: | ---: | ---: |
| Filter 400 links after a pause, first callback | 5.1 → 4.9 | −3.9% | 7/9 | 6.9 → 4.9 | 9/9 |
| Filter immediately after restoring 400, second callback | 23.4 → 24.0 | +2.6% | 5/9 | 19.0 → 24.1 | 0/9 |
| Filter immediately after restoring 400, first label on display | 52.2 → 52.2 | +0.1% | 5/9 | 45.9 → 52.0 | 0/9 |
| Restore 400 and filter again, total time on display | 90.6 → 89.2 | −1.5% | 8/9 | 101.8 → 90.1 | 9/9 |
| Narrow 1,000 and restore, total time on display | 91.4 → 88.9 | −2.7% | 7/9 | 167.9 → 88.3 | 9/9 |
| Type and erase a digit, total time on display | 70.6 → 69.6 | −1.5% | 4/9 | 65.2 → 70.5 | 0/9 |
| Restore 1,000, CPU recalculating styles | 6.5 → 8.4 | +28.8% | 0/9 | 31.3 → 8.6 | 9/9 |
| Restore 1,000, total renderer CPU | 33.4 → 32.5 | −2.7% | 6/9 | 133.9 → 33.0 | 9/9 |

The second edit followed two callbacks showing the right count, first row and search
focus. A separate X11 client sampled the first label from dispatch until the initial
label returned. Each launch repeated each order five times. Across both comparisons,
all 1,080 two-edit bursts showed the intermediate and final labels. The revised build
accounted for 540 of those bursts. The second edit on 400 links appeared
at 52.2 ms on both the previous and revised builds. Against the first review it was
6.1 ms later, though the whole sequence finished 11.7 ms sooner. Typing and erasing
a digit was 5.2 ms slower than in the first review.
Style recalculation took longer during a restore. Total renderer CPU for that edit
fell in six of nine pairs.

## Theme changes

Text and background colours now switch together, including the Floating View and tab
close controls. Hover and focus still provide feedback. A later first callback with
1,000 links open coincided with earlier readability and earlier final colours.

| Measurement | Previous → revised | Change | Lower |
| --- | ---: | ---: | ---: |
| First callback with 1,000 links | 44.0 → 76.7 | +74.3% | 0/9 |
| First visible colour change with 1,000 links | 131.6 → 130.1 | −1.2% | 5/9 |
| Text at 4.5 to 1 on the display with 1,000 links | 183.2 → 130.1 | −29.0% | 9/9 |
| Final colours on the display with 1,000 links | 287.7 → 130.1 | −54.8% | 9/9 |
| Final colours on the display in Start View | 169.0 → 49.0 | −71.0% | 9/9 |

A fixed column through an SEO Rail label captured six theme changes in each of nine
launches per view. The lowest sampled contrast ratio rose from 2.34∶1 to 7.05∶1. The count
of changes below 4.5∶1 fell from 108 to zero. A separate reproduction caught 21 transient
low-contrast nodes before the fix. Its repeat checks found none.

## Agent Panel and Workspace workflows

Chats View prepares each title once and reuses the local date formatter. Menus prepare
their contents on demand. Completed text responses can stay in place while a new reply
streams. Links and Console remained open during the busy Chat View test.

| Measurement | Previous → revised | Change | Lower | First review → revised | Lower |
| --- | ---: | ---: | ---: | ---: | ---: |
| Open Chats View with 50 saved chats, CPU | 15.5 → 11.3 | −26.7% | 9/9 | 28.0 → 11.9 | 9/9 |
| Reopen Chats View, CPU | 13.0 → 9.9 | −23.6% | 9/9 | 21.7 → 10.6 | 9/9 |
| Reopen Chats View, three titles visible in captured frames | 91.3 → 90.8 | −0.6% | 11/15 | 91.8 → 92.1 | 8/15 |
| Enter to Agent Composer placeholder on display, 50 chats | 177.0 → 183.3 | +3.6% | 15/31 | 246.6 → 175.8 | 31/31 |
| Open Model menu with Arrow Up, last option focused and visible at a callback | 91.3 → 90.9 | −0.4% | 17/31 | 128.3 → 92.1 | 31/31 |
| Stream replies 9–14 with Links and Console, CPU | 203.0 → 180.5 | −11.1% | 9/9 | 226.0 → 181.2 | 9/9 |
| Stream replies 9–14 with Links and Console, elapsed | 378.2 → 364.6 | −3.6% | 9/9 | 409.7 → 362.8 | 9/9 |
| Launch to Address Bar | 449.9 → 446.6 | −0.7% | 41/51 | 449.0 → 448.2 | 30/51 |
| Enter to first visible score callback | 339.5 → 338.8 | −0.2% | 18/31 | 380.4 → 382.2 | 15/31 |
| Launch, navigate and visit five SEO Panels | 1,602.0 → 1,559.1 | −2.7% | 12/15 | 1,664.5 → 1,569.3 | 11/15 |
| Sum of 58 opening times | 2,907.2 → 2,879.4 | −1.0% | 4/9 | 2,999.0 → 2,912.5 | 7/9 |

In the nine-pair check with 50 chats, the first callback showing the focused Agent
Composer rose from 18.5 to 26.9 ms. In 31 independent pairs the first callback moved from
16.1 to 19.6 ms and focus from 8.6 to 8.4 ms. The placeholder appeared earlier in 15 of
31 pairs. The median within-pair change on the display was +1.1 ms.
The time to see three titles on reopening Chats View barely moved. The second
callback took 37.2 → 21.8 ms against the previous build and 21.5 → 39.6 ms against the
first review. The visible result was within 1 ms of both baselines.

Of the 58 opening actions, 57 moved by at most 2 ms between the previous and revised
medians. Their sum fell in four of nine pairs. The sum excludes time between actions.
Keyboard Shortcuts CPU varied from about 10 to 24 ms in the sequence. In 31
independent pairs, rotating the order of Keyboard Shortcuts, What’s New, Feedback
and Report an issue kept the change in each CPU median below 0.4 ms against the
previous build. Escape returned focus to the page after every opening.

## Projects and resizing

Rankings and Compare load together on opening the Projects Sheet. The initial renderer
loaded 29,743 fewer bytes of JavaScript and 505 more bytes of CSS, for a net reduction
of 29,238 uncompressed bytes (2,021,535 → 1,992,297). Project checks remain available
through the Command Palette. Unfiled loads alongside the project list. The first
frames were within 2 ms of the previous build, with 0.4 to 0.7 ms more renderer CPU
on each first visit.

| Measurement | Previous → revised | Change | Lower |
| --- | ---: | ---: | ---: |
| Projects Sheet, first Overview frame | 122.5 → 120.6 | −1.6% | 9/15 |
| First Rankings frame | 81.2 → 81.7 | +0.6% | 9/15 |
| First Compare frame | 83.9 → 82.9 | −1.2% | 7/15 |

### SEO Devtools Drawer

| Measurement | Previous → revised | Change | Lower | First review → revised | Lower |
| --- | ---: | ---: | ---: | ---: | ---: |
| Resize SEO Devtools Drawer, renderer CPU for 24 moves | 135.1 → 128.7 | −4.7% | 14/15 | 210.2 → 166.3 | 14/15 |
| 24 moves, callback intervals over 25 ms, count | 3 → 7 | +133.3% | 1/15 | 6 → 8 | 3/15 |
| 60 scheduled moves, callback intervals over 25 ms, count | 18 → 19 | +5.6% | 7/21 | 8 → 18 | 2/21 |
| 60 moves with native size tracking, callback intervals over 25 ms, count | 18 → 18 | 0.0% | 6/15 | 5 → 16 | 2/15 |
| 24 moves, p95 gap between visible changes | 32.8 → 33.8 | +2.8% | 8/15 | 33.8 → 33.7 | 10/15 |
| 60 moves, p95 gap between visible changes | 27.5 → 27.4 | −0.6% | 8/15 | 29.3 → 29.6 | 9/15 |
| 24 moves, p95 wait from input to visible change | 79.0 → 79.4 | +0.5% | 8/15 | 107.9 → 78.1 | 15/15 |
| 60 moves, p95 wait from input to visible change | 97.7 → 79.0 | −19.1% | 8/15 | 113.3 → 78.7 | 14/15 |

**Resize cadence was mixed.** Against the first review, both 60-move tests recorded
more callback gaps over 25 ms. Yet the 95th percentile wait from input to a visible
change fell in 14 of 15 pairs in the separate 60-move display test. Against the
previous build that wait fell in eight of 15 pairs. Both builds showed all 24
positions in the slower gesture and a median of 41 changes for 60 faster moves.
These results do not establish smoother resizing. In ten rapid successive resizes,
displayed and announced heights matched, focus stayed on the separator and the
final height persisted.

## Checks and limits

- 6,272 unit tests and 622 Electron tests passed, including 39 visual tests. One unit
  test and two Electron tests were platform-specific skips. Linux packaging, lint
  and the repository security checks passed.
- Across 327 matched states, axe found zero violations. It left 1,210 items unresolved
  in 286 states, unchanged from the previous build. These include 874 small Overview
  markers. On each build the full-width heading worked in all 18 pointer checks
  and six keyboard routes. The small targets still warrant human review.
- Forward and reverse focus order matched at 1,312 positions across 53 states. All
  1,206 keyboard stops showed focus. A separate reduced-motion check covered 56
  focus samples. The 32 status-mark comparisons matched under light, dark, forced
  colours and fractional scaling.
- Chromium retained 1,000 named Links actions, 400 Images actions, 62 Schema actions,
  513 Network actions, 3,591 Network cells and 1,608 Console cells. Linux AT-SPI
  reached and activated the last offscreen link. Filtering exposed 11, zero and then
  all 1,000 results.
- Gemini 4 Neon reviewed the changes and independently exercised the offscreen link,
  mixed text directions, keyboard input, seven pointer positions and ten native
  tooltips. Its 1,000-link check found no redundant groups inside the buttons.

The [desktop performance scenarios](../../specs/desktop-performance.feature.md) define
the behaviour under test. Run `node scripts/bench-desktop.mjs` from a built checkout
for the Workspace subset. The full study used Electron 45.8.2 on a shared Ryzen 7
5700X, isolated Xvfb displays, synthetic pages and scripted replies. It does not
measure production traffic, a physical display, speech output, human screen-reader
use, or native macOS and Windows behaviour.

## Matching the measured builds

The three reports retain the build IDs used when collecting the measurements.
Rebasing the branch onto `9f3b0cf8` changed the commit IDs. The application source
matches at each pair below. CI and test changes are outside the timed application.

| Stage | Measured build | Rebased commit |
| --- | --- | --- |
| First Workspace review | `4d10b86a` | `6e3f6ba1` |
| Intermediate resize check | `2dbec07c` | `d9da2632` |
| First performance follow-up | `663e8d33` | `cf729c4b` |
| Performance and accessibility recheck | `2cb32321` | `8bddf628` |
