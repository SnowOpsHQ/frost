# Frost desktop workflow review

25 December 2026 · Linux x64 · `7e608806` to `4d10b86a`

The review followed 59 workflows across the [surface inventory](SURFACES.md). It covered the
16 SEO Panels, the five tabs of the SEO Devtools Drawer, the Agent Panel, all Page-Column
Sheets and Bands, the Chrome Row, fallbacks, overlays, menus and account windows.
Thirty-three workflows received changes. The other 26 were exercised and retained.

The [performance follow-up](workspace-performance.md) measures the fixes against both
builds in this review. It covers keyboard access, Linux accessibility timing, memory
while filtering and the time from pointer movement to a visible change in drawer height.

## Where the interface got in the way

| Task | What interrupted it | Behavior to keep |
| --- | --- | --- |
| Navigate and change rendering | At minimum height, a location error and both action buttons could sit below the Page Sheet. | The Custom Render Field scrolls within its space and brings invalid coordinates into view. Permission choices explain how long they apply. |
| Use both docks | A second dock could leave insufficient room for the Page Card. A tall drawer could hide an entire reply. | The requested dock takes priority. Drafts and filters survive folding. Opening a sheet or the Agent Panel makes room above the drawer. Closing it restores the saved height. Menu actions finish an interrupted drag and keep focus reachable. |
| Inspect an audit | Long lists separated the filters, results and return path. A selected Schema node could trigger work across the entire outline. | Links provides shortcuts between results and tools. Long text has named, focusable regions. Schema reuses unchanged labels and identifiers while keeping choices across new audits. |
| Edit a screenshot | Losing capture could leave a mark and an extra undo step. | Interrupted drawing leaves previous work intact. Only the pointer that started an edit can commit it. |
| Return to a visit or project | History selection, project actions and the top of a newly selected view could disappear. | Keyboard selection follows the list. The compact Projects Sheet can fold its list, preserve unfinished names and take the user from Rankings to the site domain in Project Settings. |
| Review a crawl or approve an AI check | Site Pages needed horizontal scrolling at narrow widths. The cost confirmation could appear outside the visible area. | Compact rows keep values with labels. Confirmation receives focus and stays reachable. The cost and submission protections still apply. |
| Write and read a conversation | New replies, drafts, notices and approvals competed for height. Waiting for optional menus could delay input. | The Agent Composer accepts input and sends while menus load. Scrolling up preserves the reader’s place. Jump to latest resumes following. In a short Agent Panel the reply stays clear of the skill refusal. |
| Investigate requests and issues | Repeated tab stops and partly covered buttons slowed inspection. | Arrows move through Network requests. Tab reaches details. Escape returns to the selected row. Focus reveals Issues sort controls. |
| Change preferences or ask for help | Compact controls and long sheets could hide a field or a consequential action. | Keyboard users can examine choices before confirming. Invalid fields regain focus. Help, feedback and App Settings keep a usable scrolling region. |

The largest layout failures combined several normal actions. Keep the SEO Devtools Drawer
open at its tallest requested height while testing the smallest supported desktop window.
At 664 × 540, the App Settings content area grew from 24 to 138 px, the Keyboard Shortcuts
list from 44 to 163 px and the conversation above the Agent Composer from 0 to 94 px.
The Site Pages table previously required 415 px of horizontal travel at 664 px, 355 at 820 px
and 255 at 1024 px. The updated rows fit at all three widths. The trade-off is more vertical
scrolling. Dense tables elsewhere retain intentional horizontal scrolling.

A follow-up review by Gemini 4 Neon prompted two more checks. At the standard width a
long target badge in Links extended 26 px beyond the Link column, even though the list
had no sideways scrolling. The badge now fits the column and the open row gives the
full captured value. At minimum, standard and maximum widths the test checks each label against
its column. Closing the Agent Panel with focus on the resize handle also left a stale
focus target. An approval could reopen the dock in the background and folding it
could take focus away. The revised panel clears that target on close.

## Performance

The clearest gains in elapsed time were in Inspector, resizing a window with a full Network
log and processing replies in Chat View. Clearing a filter to restore 1,000 links got slower.
A drag used less renderer CPU, but the 24-step SEO Devtools Drawer test recorded a higher
95th percentile for the interval between frames. The frame examples below compare two input
schedules. The first score showed substantial variation across trials.

The table compares medians. Each pair used the same procedure on both builds.
Elapsed time includes waits and automation. CPU time covers the renderer thread.
A negative percentage means the revised app used less time. In the drag tests,
p95 is the 95th percentile of the time between animation frames.

| Interaction | Measure | Before | After | Change | Pairs |
| --- | --- | ---: | ---: | ---: | ---: |
| Resize SEO Sheet | CPU | 423.5 ms | 237.9 ms | −43.8% | 15 |
| Resize SEO Devtools Drawer | CPU | 271.8 ms | 162.4 ms | −40.3% | 15 |
| Type “http” with 400 matching links | CPU | 35.4 ms | 14.1 ms | −60.2% | 15 |
| Restore 400 links after filtering | CPU | 40.4 ms | 51.3 ms | +27.1% | 15 |
| Check 400 links to 20 destinations | CPU | 438.9 ms | 345.0 ms | −21.4% | 9 |
| Pan Rankings 32 times at 664 px | CPU | 124.4 ms | 37.5 ms | −69.9% | 9 |
| Select 36 Schema nodes | CPU | 1,094.2 ms | 687.5 ms | −37.2% | 9 |
| Type “http” with 513 matching requests | CPU | 87.7 ms | 6.9 ms | −92.1% | 9 |
| Filter Network to one request | CPU | 24.4 ms | 14.1 ms | −42.2% | 9 |
| Restore all 513 requests | CPU | 80.0 ms | 90.2 ms | +12.7% | 9 |
| Open request details | CPU | 50.7 ms | 29.3 ms | −42.1% | 9 |
| Resize Network in 16 steps | CPU | 771.2 ms | 380.2 ms | −50.7% | 9 |
| Search Inspector with ten characters | CPU | 89.8 ms | 18.5 ms | −79.4% | 9 |
| Receive six agent replies | CPU | 167.5 ms | 117.6 ms | −29.8% | 15 |
| Resize SEO Sheet | Elapsed | 734.4 ms | 729.5 ms | −0.7% | 15 |
| Resize SEO Devtools Drawer | Elapsed | 657.9 ms | 664.0 ms | +0.9% | 15 |
| Resize SEO Sheet | p95 interval | 33.4 ms | 33.4 ms | 0% | 15 |
| Resize SEO Devtools Drawer | p95 interval | 16.8 ms | 33.3 ms | +98.2% | 15 |
| Filter Network to one request | Elapsed | 45.0 ms | 44.6 ms | −0.7% | 9 |
| Type “http” with 513 matching requests | Elapsed | 104.3 ms | 32.6 ms | −68.7% | 9 |
| Restore all 513 requests | Elapsed | 112.7 ms | 117.5 ms | +4.3% | 9 |
| Resize Network in 16 steps | Elapsed | 846.5 ms | 495.6 ms | −41.5% | 9 |
| Receive six agent replies | Elapsed | 362.7 ms | 278.4 ms | −23.2% | 15 |
| Search Inspector with ten characters | Elapsed | 115.5 ms | 33.0 ms | −71.4% | 9 |
| Select 36 Schema nodes | Elapsed | 1,107.0 ms | 873.8 ms | −21.1% | 9 |
| Navigate to score in Workspace test | Elapsed | 432.2 ms | 435.9 ms | +0.9% | 15 |
| Navigate to score in repeat test | Elapsed | 373.7 ms | 345.1 ms | −7.7% | 51 |
| Audit to first frame with a score | Elapsed | 341.6 ms | 340.8 ms | −0.2% | 31 |
| Six replies with Links and Console | CPU | 302.8 ms | 224.4 ms | −25.9% | 9 |
| Six replies with Links and Console | Elapsed | 462.5 ms | 412.4 ms | −10.8% | 9 |
| Filter 1,000 links to 11 | Elapsed | 13.6 ms | 16.6 ms | +22.1% | 9 |
| Restore all 1,000 links | Elapsed | 53.4 ms | 127.5 ms | +138.8% | 9 |
| Launch to Address Bar | Elapsed | 455.2 ms | 447.7 ms | −1.7% | 15 |
| Launch to Address Bar in repeat test | Elapsed | 455.3 ms | 449.9 ms | −1.2% | 51 |
| First Enter to Agent Composer focus | Elapsed | 18.3 ms | 11.6 ms | −36.6% | 15 |
| First Enter to Model button | Elapsed | 20.5 ms | 48.0 ms | +134.1% | 15 |
| Reopen to Agent Composer focus with Enter | Elapsed | 4.4 ms | 4.9 ms | +11.4% | 15 |

The initial renderer JavaScript fell from 1,816,492 bytes to 1,638,962 bytes uncompressed.
The stylesheets went from 365,220 bytes to 374,956 bytes. Together the scripts and styles went from
2,181,712 bytes to 2,013,918 bytes. These figures exclude files loaded on demand.
A drag of the SEO Devtools Drawer wrote the preferred height once instead of 24 times.
The 32 Rankings pans stopped toggling the Trend column. While the drawer was closed,
recording 2,000 requests went from 6,004 tab lookups to none.
In the isolated recorder, the time to record the first request after closing a full log
fell from 22.289 ms to 0.232 ms. This isolates the work of maintaining the log from network latency.

The first score varied from run to run. The 51-pair repeat used the same test driver as
the original 15-pair run. The separate frame measurement used observers in the renderer.
The first frame containing an audit score came earlier in 15 of 31 pairs.
The clock starts at the Enter key event and stops on an animation frame with a visible score.
Renderer CPU time went from 58.5 ms to 58.0 ms for this check.

The Agent Panel prioritizes typing and the current conversation. Its secondary menus
can finish loading afterward. In the pointer test the app had 75 ms between press and
click to prepare the menus. Keyboard activation gave it less time.

In the 24-step drag test the SEO Sheet used less CPU in 15 of 15 pairs and the
SEO Devtools Drawer in 15 of 15. The display, timing of input events and work in
other processes all affect elapsed time. Restoring 400 links after filtering used more
CPU, rising from 40.4 ms to 51.3 ms. The full list now stays available to accessibility
clients when the user has finished dragging.

### Frame pacing

The 24-step test holds for two frames after pressing and waits for each move to finish. The frame trace can include idle callbacks before pressing and while confirming the size after two settling frames. In the second test, I scheduled 60 moves over one second, with 21 fresh pairs per dock. Both tests checked the size of the Page Card after release.

| Gesture | Typical p95 (ms) | Before over 25 ms | After over 25 ms | Pooled p95 (ms) |
| --- | --- | --- | --- | --- |
| SEO Sheet · 24 acknowledged moves | 33.4 → 33.4 | 217 / 447 (48.5%) | 217 / 439 (49.4%) | 33.4 → 33.4 |
| Drawer · 24 acknowledged moves | 16.8 → 33.3 | 62 / 534 (11.6%) | 52 / 551 (9.4%) | 33.3 → 33.3 |
| SEO Sheet · 60 scheduled moves | 33.4 → 33.4 | 526 / 813 (64.7%) | 483 / 892 (54.1%) | 33.4 → 33.4 |
| Drawer · 60 scheduled moves | 33.4 → 33.4 | 313 / 1038 (30.2%) | 189 / 1145 (16.5%) | 33.4 → 33.4 |

The two p95 values answer different questions. Typical p95 takes the 95th percentile of the frame intervals for each gesture, then the median of those values. Pooled p95 combines the individual intervals. When a gesture has fewer than 40 intervals, even one extra long frame can move its p95 up by a full refresh cycle.

With 60 moves, the median number of different sizes observed at frame callbacks went from 37 to 39 for the SEO Sheet and from 41 to 42 for the drawer. The corresponding renderer CPU times were 852.6 → 428.8 ms and 499.2 → 267.3 ms. Chromium can combine pointer events. Virtual-display callbacks cannot establish how smooth the interaction feels on physical hardware.

### Opening views

In the Workspace test, the time to switch through Links, Images, Schema, Content and Overview
rose from 414.0 ms to 478.3 ms. The separate opening measurements below use a larger
fixture for these five views and a smaller one for the general 58-action sequence.
The clock starts when the click is dispatched or just before the menu command.
Each measurement ends one frame after the view first has a visible layout.
Some data may still be loading then. Each row gives nine pairs.

In 55 of the 58 actions, the two medians were within 2 ms. The exceptions were
Feedback, History and the Command Palette. Their opening times fell into two
clusters a frame apart on the virtual display. Looking at each pair of runs
first gives a different picture. The median within-pair changes were
+0.6 ms, +1.8 ms, −2.5 ms respectively.

<details>
<summary>Five SEO Panels with 400 links and 200 images</summary>

| SEO Panel | Before | After | After lower in |
| --- | ---: | ---: | ---: |
| Links | 62.1 ms | 86.5 ms | 0 of 9 |
| Images | 44.9 ms | 41.0 ms | 9 of 9 |
| Schema | 43.0 ms | 43.5 ms | 4 of 9 |
| Content | 44.2 ms | 44.6 ms | 2 of 9 |
| Overview | 45.0 ms | 44.8 ms | 4 of 9 |

</details>

<details>
<summary>58 actions with 40 links and 20 images</summary>

| Area | Action | Before | After | After lower in |
| --- | --- | ---: | ---: | ---: |
| SEO Sheet | On-Page | 43.5 ms | 43.1 ms | 6 of 9 |
| SEO Sheet | Content | 60.2 ms | 58.8 ms | 6 of 9 |
| SEO Sheet | Links | 46.4 ms | 47.0 ms | 4 of 9 |
| SEO Sheet | Images | 45.5 ms | 44.8 ms | 7 of 9 |
| SEO Sheet | Social | 44.0 ms | 43.6 ms | 6 of 9 |
| SEO Sheet | Schema | 43.6 ms | 44.4 ms | 2 of 9 |
| SEO Sheet | Indexability | 45.2 ms | 45.3 ms | 4 of 9 |
| SEO Sheet | Page Speed | 46.9 ms | 46.4 ms | 6 of 9 |
| SEO Sheet | Compliance | 46.1 ms | 44.9 ms | 6 of 9 |
| SEO Sheet | JavaScript | 45.6 ms | 45.7 ms | 4 of 9 |
| SEO Sheet | SERP | 46.7 ms | 47.5 ms | 2 of 9 |
| SEO Sheet | Visibility | 47.0 ms | 46.8 ms | 5 of 9 |
| SEO Sheet | Search Console | 45.8 ms | 46.0 ms | 3 of 9 |
| SEO Sheet | Changes | 47.7 ms | 47.5 ms | 3 of 9 |
| SEO Sheet | Inspector | 49.6 ms | 49.8 ms | 3 of 9 |
| SEO Sheet | Overview | 49.6 ms | 49.6 ms | 4 of 9 |
| SEO Devtools Drawer | Open on Network | 62.3 ms | 62.8 ms | 5 of 9 |
| SEO Devtools Drawer | Redirects | 45.8 ms | 45.4 ms | 6 of 9 |
| SEO Devtools Drawer | Console | 45.9 ms | 45.9 ms | 5 of 9 |
| SEO Devtools Drawer | Storage | 46.0 ms | 46.4 ms | 4 of 9 |
| SEO Devtools Drawer | Issues | 46.4 ms | 46.4 ms | 5 of 9 |
| SEO Devtools Drawer | Network | 46.2 ms | 46.3 ms | 5 of 9 |
| Page Sheet | Command Palette | 79.9 ms | 65.3 ms | 5 of 9 |
| Page Sheet | History Sheet | 44.9 ms | 61.2 ms | 1 of 9 |
| Help | Keyboard Shortcuts | 41.6 ms | 40.9 ms | 3 of 9 |
| Help | What’s New | 56.2 ms | 56.1 ms | 3 of 9 |
| Help | Feedback | 44.8 ms | 65.6 ms | 2 of 9 |
| Help | About frost | 57.0 ms | 56.5 ms | 5 of 9 |
| Help | Export Diagnostics | 41.5 ms | 42.3 ms | 4 of 9 |
| Help | Report an issue | 57.2 ms | 56.1 ms | 7 of 9 |
| Help | Explore frost | 39.0 ms | 39.4 ms | 4 of 9 |
| Page Sheet | App Settings | 97.5 ms | 97.3 ms | 7 of 9 |
| App Settings | Appearance | 67.8 ms | 67.4 ms | 5 of 9 |
| App Settings | History | 46.7 ms | 46.9 ms | 2 of 9 |
| App Settings | Telemetry | 46.7 ms | 46.5 ms | 5 of 9 |
| App Settings | AI checks | 46.7 ms | 46.5 ms | 6 of 9 |
| App Settings | Search Console | 47.4 ms | 47.0 ms | 7 of 9 |
| App Settings | Data sources | 46.9 ms | 47.0 ms | 4 of 9 |
| App Settings | Locations | 46.8 ms | 46.8 ms | 4 of 9 |
| App Settings | Account | 46.9 ms | 46.6 ms | 6 of 9 |
| Page Sheet | Projects Sheet | 104.3 ms | 105.7 ms | 3 of 9 |
| Projects Sheet | Rankings | 47.3 ms | 47.0 ms | 6 of 9 |
| Projects Sheet | Compare | 46.3 ms | 47.1 ms | 2 of 9 |
| Projects Sheet | Project Settings | 47.6 ms | 47.2 ms | 6 of 9 |
| Projects Sheet | Overview | 45.2 ms | 45.7 ms | 3 of 9 |
| Page Sheet | Site Crawl Sheet | 53.8 ms | 53.9 ms | 5 of 9 |
| Page Sheet | AI Answers Sheet | 53.7 ms | 53.8 ms | 3 of 9 |
| Agent Panel | Chat View | 105.4 ms | 105.9 ms | 4 of 9 |
| Agent Panel | Chats View | 46.3 ms | 45.2 ms | 8 of 9 |
| Agent Panel | Agent Settings | 46.3 ms | 46.0 ms | 4 of 9 |
| Agent Panel | Model and route | 30.6 ms | 30.7 ms | 5 of 9 |
| Agent Panel | Keys | 45.9 ms | 47.1 ms | 2 of 9 |
| Agent Panel | Chat history | 46.1 ms | 46.4 ms | 3 of 9 |
| Agent Panel | Agent process | 45.7 ms | 46.3 ms | 4 of 9 |
| Agent Panel | MCP servers | 45.6 ms | 46.1 ms | 2 of 9 |
| Agent Panel | Site Grants View | 47.3 ms | 46.7 ms | 6 of 9 |
| Agent Panel | Skills View | 46.7 ms | 46.6 ms | 4 of 9 |
| Page Sheet | Screenshot Editor Sheet | 65.7 ms | 65.4 ms | 4 of 9 |

</details>

### Method

- Built both revisions with matching dependencies and launched a fresh profile for each side.
  Alternated the order within successive pairs. Each row compares medians, with variation across
  runs expected on a shared machine. No slow observations were excluded.
- Used Electron 45.8.2 with Playwright 1.64.1, Node 26.14.0 and a private Xvfb display at 1× on
  an AMD Ryzen 7 5700X. Device, GPU, network and provider latency can change the outcome.
- Measured renderer work using Chromium’s TaskDuration on the thread clock. It excludes
  most time waiting for frames, the GPU and work in other processes. Elapsed time includes
  scheduling and test inputs. The input schedule sets a lower bound on drag time.
- Used a local page with 400 links, 200 sections, 200 images and 3,000 robots rules. The two
  drags use 24 steps each and the Console contains 400 messages. The separate Inspector,
  Network and Schema checks use 600 elements, 513 requests and 300 microdata nodes respectively.
  The Network window-width test moves from 1280 px to 896 px and back in 16 steps. Each
  of nine paired observations uses the median of five repetitions after one warm-up.
  Chat uses the last six replies of a scripted 14-turn conversation.
- Timed the full 24-step drag from press to two frames after release, including a two-frame
  hold before travel. The separate trace includes the initial frame and can include callbacks
  during the final CPU and separator readback. A second schedule requested 60 moves over a
  second without the hold. Recorded native view bounds changes in main. The per-launch p95 of
  animation-frame intervals describes scheduling on the virtual display. It cannot measure
  the final physical screen refresh or the latency of real pointer input.
- In a separate nine-pair experiment, timed 58 actions across the Workspace, including
  all 16 SEO Panels, five drawer tabs, ten Agent Panel views, all eight App Settings sections,
  Projects, Help and other sheets. Each action ended one frame after the target first had
  a visible layout. This measures opening a view. Data can continue loading afterward.
  The CPU window also covers input preparation and post-frame readback.
  A second chat test kept Links and Console open with 400 entries in each list.
- The independent Gemini 4 Neon review identified repeated drag work, streaming costs, requests
  while the drawer is closed, list layout and eager startup work. Changes preserve typed IPC,
  sender checks, data validation and credential initialization. The isolated recorder replay
  compared 17,392 requests over 80 checkpoints, 24 documents and three tabs.
- The [desktop benchmark](../../scripts/bench-desktop.mjs) covers the Workspace subset.
  From a built checkout with a display, run `node scripts/bench-desktop.mjs`. See
  [the performance scenarios](../../specs/desktop-performance.feature.md) for regression checks.

## Verification and remaining limits

All 582 Electron cases are accounted for. 580 passed including 39 visual cases
against the original 98 reference images. Two require macOS fullscreen or the Windows
caption overlay. 6,233 unit and integration tests passed with the Windows ACL check skipped.
An earlier build hit a parser timing limit while tests were competing for CPU.
The one-second limit was unchanged. Builds, type checking, lint and the eight packaged
Linux checks passed. The security checks found no new issues. Nine existing Electron
findings remain in the accepted baseline.

The 327 matched axe-core scans went from 412 flagged node occurrences to zero.
Repeated controls are counted in every state. Automated tests can leave checks unresolved.
Screen-reader and other manual checks remain necessary. In 53 states checked with
Tab and Shift+Tab, the original had 18 clipping or hit-test warnings across 1,357 stops.
The new build had zero across 1,312 stops. Compact lists fold and groups can use one
tab stop. The comparison flags less than 92% visibility or fewer than six successful
hits out of nine sample points.

The accessibility tree check in Chromium found a separate problem. The original 1,000-link
page exposed only 20 named buttons when first opened, and the expanded 100-image list exposed
100 of 400 controls. The updated app exposes all of them without scrolling. Restoring the 1,000-link
list also preserves all 3,000 cell names. Each status goes directly in its cell, saving
two elements per link. Partial counts vary with the viewport and what has been drawn.
Early optimizations hid offscreen table
cells and Schema names from this tree. The revised layout exposes every tested cell in Console
and Network and all 62 Schema names. Automated tests check the tree as well as visible content.

Two forward routes at 1280 × 800 illustrate the difference. With 1,000 links, reaching Highlight on page
from Any rel took 1,001 Tab presses. The new route is Tab to Jump to link tools, then Enter.
With 513 Network requests, moving from the first expanded request to its details took
513 Tab presses. Now it takes one. Both routes were repeated in Electron with the same
results. Counts start with focus already on the indicated control and assume an unfiltered list.

Separate human checks remain for screen readers, magnification, touch input and native behavior
on macOS and Windows. The compact Overview Result Strip still has small targets. The group heading
also opens the labelled list. Search Console, account and agent paths used controlled fixtures.
Live third-party sign-in, customer data, charges and outbound messages were outside this test.
