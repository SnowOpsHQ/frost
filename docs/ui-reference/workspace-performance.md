# Desktop performance after the Workspace review

26 December 2026 UTC · Linux x64 · `663e8d33`

The [next performance and accessibility check](workspace-performance-followup.md)
compares this build with `2cb32321`, including the cost of reporting filtered results
to the Linux accessibility service.

Clearing a filter on 1,000 links took 76.9% less time than in the previous review (127.1 →
29.3 ms). Opening the Agent Panel and its Model menu put focus on a visible option in 91.8 ms,
down from 127.3 ms. With no filter applied, all 1,000 links remained available to assistive
technology. On Linux, the accessibility service took longer to expose the 11 filtered matches
(84.6 → 140.3 ms).

## What changed

- Links and Network reuse rows that were already drawn. Filtering removes nonmatches
  from keyboard navigation and the accessibility tree. Leaving the list releases the rows.
- The Agent Panel loads menu content on demand. Moving focus into the panel ends the
  entrance animation so the focused control is visible immediately. Folding the panel
  closes its More menu and preserves the current view.
- The SEO Devtools Drawer updates its displayed and announced height together. A second
  resize can start before the first one finishes saving. The separator keeps focus.

For the tradeoffs, see [Linux accessibility timing](#when-the-os-receives-the-names),
[memory while filtering](#memory-while-the-filter-is-active) and
[visible resize intervals](#visible-changes-on-the-test-display).

## Reading the comparisons

The [Workspace review](workspace-review.md) compared the original app (`7e608806`) with
the previous build (`4d10b86a`). This follow-up paired each of those builds directly
with the revision above. The previous build already includes the accessibility changes.
The two comparisons ran separately, so their revised values can differ.

All timings below are medians. Each pair ran the same task on both builds with fresh app
profiles, alternating run order. Percentages compare the two medians. **Lower** counts
pairs in which the revised value was smaller. **Paired Δ** is the median of the within-pair
differences. For repeated interactions each launch contributes one value per measure.
Small changes can fall within one display refresh. The observations are descriptive.

## Time to complete a task

| Task | Pairs | Previous → revised (ms) | Change | Lower | Original → revised (ms) | Change | Lower |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Restore 1,000 links | 9 | 127.1 → 29.3 | −76.9% | 9 of 9 | 64.4 → 29.7 | −53.9% | 9 of 9 |
| Narrow 1,000 links to 11 | 9 | 16.5 → 14.1 | −14.5% | 8 of 9 | 14.0 → 14.1 | +0.7% | 4 of 9 |
| Restore 400 links | 9 | 46.0 → 23.9 | −48.0% | 9 of 9 | 38.3 → 23.7 | −38.1% | 9 of 9 |
| Narrow 400 links to 11 directly after a restore | 9 | 14.7 → 23.4 | +59.2% | 0 of 9 | 27.2 → 23.8 | −12.5% | 7 of 9 |
| Open Links with 400 entries · two frames | 9 | 86.5 → 64.3 | −25.7% | 9 of 9 | 60.8 → 64.0 | +5.3% | 2 of 9 |
| First Links table frame with 400 links | 15 | 72.8 → 59.6 | −18.1% | 15 of 15 | 34.6 → 60.2 | +74.0% | 0 of 15 |
| First destination status with 400 links | 15 | 108.5 → 86.9 | −19.9% | 15 of 15 | 72.6 → 84.5 | +16.4% | 2 of 15 |
| Open five SEO Panels in sequence | 15 | 448.9 → 429.6 | −4.3% | 10 of 15 | 415.3 → 435.8 | +4.9% | 6 of 15 |
| Open Links with 1,000 entries · driver time | 9 | 516.2 → 366.5 | −29.0% | 9 of 9 | 369.4 → 354.3 | −4.1% | 5 of 9 |
| Filter Network to one request | 9 | 44.6 → 45.2 | +1.3% | 3 of 9 | 44.6 → 45.0 | +0.9% | 4 of 9 |
| Restore 513 Network requests | 9 | 117.2 → 92.8 | −20.8% | 9 of 9 | 114.0 → 92.6 | −18.7% | 9 of 9 |
| Resize a full Network log, 16 steps | 9 | 500.3 → 500.8 | +0.1% | 4 of 9 | 851.6 → 507.7 | −40.4% | 9 of 9 |
| First Enter to Agent Composer focus | 15 | 12.2 → 9.0 | −26.2% | 15 of 15 | 17.9 → 8.7 | −51.4% | 15 of 15 |
| First Enter to Model button in DOM | 15 | 49.3 → 10.6 | −78.5% | 15 of 15 | 20.1 → 10.3 | −48.8% | 15 of 15 |
| First Enter to visible, focused Model option | 15 | 127.3 → 91.8 | −27.9% | 15 of 15 | 102.2 → 93.9 | −8.1% | 14 of 15 |
| First click to Agent Composer focus | 15 | 19.4 → 8.9 | −54.1% | 15 of 15 | 18.3 → 9.0 | −50.8% | 15 of 15 |
| First click to two frames after focus | 15 | 27.1 → 34.8 | +28.4% | 9 of 15 | 32.6 → 34.0 | +4.3% | 9 of 15 |
| First Enter to two frames after focus | 15 | 54.1 → 49.1 | −9.2% | 10 of 15 | 43.0 → 52.5 | +22.1% | 6 of 15 |
| Reopen with Enter to Agent Composer focus | 15 | 4.9 → 3.8 | −22.4% | 15 of 15 | 4.5 → 3.7 | −17.8% | 14 of 15 |
| Reopen with click to Agent Composer focus | 15 | 5.0 → 3.9 | −22.0% | 15 of 15 | 4.6 → 3.9 | −15.2% | 15 of 15 |
| Enter to Agent Composer on screen, 50 chats | 9 | 49.5 → 12.5 | −74.7% | 9 of 9 | 74.2 → 17.0 | −77.1% | 9 of 9 |
| Open Chats View, 50 chats · first frame | 9 | 25.8 → 13.7 | −46.9% | 9 of 9 | 23.8 → 13.7 | −42.4% | 9 of 9 |
| Open actions for a chat · first focused option | 9 | 33.8 → 21.1 | −37.6% | 9 of 9 | 34.3 → 21.5 | −37.3% | 9 of 9 |
| Reopen Chats View · first valid frame | 9 | 19.9 → 17.5 | −12.1% | 8 of 9 | 18.1 → 17.1 | −5.5% | 6 of 9 |
| Reopen Chats View · second valid frame | 9 | 21.5 → 39.1 | +81.9% | 1 of 9 | 20.0 → 38.4 | +92.0% | 1 of 9 |
| Open Skills View · first frame | 9 | 10.5 → 8.7 | −17.1% | 6 of 9 | 13.9 → 14.2 | +2.2% | 6 of 9 |
| Six replies in Chat View | 15 | 278.2 → 278.1 | 0.0% | 10 of 15 | 361.8 → 278.7 | −23.0% | 15 of 15 |
| Six replies with Links and Console | 9 | 397.4 → 366.3 | −7.8% | 8 of 9 | 460.8 → 365.6 | −20.7% | 9 of 9 |
| Resize SEO Sheet, 24 steps | 15 | 691.1 → 671.1 | −2.9% | 15 of 15 | 701.6 → 673.3 | −4.0% | 13 of 15 |
| Resize SEO Devtools Drawer, 24 steps | 15 | 625.5 → 616.4 | −1.4% | 12 of 15 | 628.3 → 617.9 | −1.7% | 7 of 15 |
| Launch to Address Bar in Workspace test | 15 | 448.6 → 448.7 | 0.0% | 8 of 15 | 455.1 → 450.8 | −1.0% | 10 of 15 |
| Navigate to score in Workspace test | 15 | 413.3 → 355.9 | −13.9% | 11 of 15 | 407.6 → 349.1 | −14.3% | 7 of 15 |
| Launch to Address Bar, repeat sample | 51 | 451.1 → 450.5 | −0.1% | 28 of 51 | 455.1 → 449.3 | −1.3% | 45 of 51 |
| Navigate to score, repeat sample | 51 | 342.5 → 347.3 | +1.4% | 20 of 51 | 349.4 → 343.6 | −1.6% | 31 of 51 |
| Enter to first visible score | 31 | 340.5 → 341.6 | +0.3% | 18 of 31 | 346.7 → 340.0 | −1.9% | 18 of 31 |

The Links filter timer runs from input through two consecutive animation frames with the
expected row count. First-frame checks end at the first matching callback. The Model
button measurement records its presence. A separate keyboard probe activates it as soon
as possible, checks focus and visibility on the expected option, and checks that Escape
returns to the original button. The first destination status means the initial local
answer, which can be “Not checked”. It does not wait for site requests.

## Renderer CPU time

| Task | Pairs | Previous → revised (ms) | Change | Lower | Original → revised (ms) | Change | Lower |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Six replies in Chat View · CPU | 15 | 118.7 → 109.8 | −7.5% | 13 of 15 | 166.3 → 110.1 | −33.8% | 15 of 15 |
| Six replies in Chat View · scripts | 15 | 38.6 → 24.0 | −37.9% | 15 of 15 | 49.5 → 25.4 | −48.7% | 15 of 15 |
| Six replies in Chat View · layout | 15 | 22.4 → 25.0 | +11.8% | 0 of 15 | 57.8 → 25.4 | −56.1% | 15 of 15 |
| Restore 1,000 links | 9 | 130.6 → 33.6 | −74.2% | 9 of 9 | 94.6 → 33.9 | −64.2% | 9 of 9 |
| Restore 400 links | 9 | 49.5 → 17.6 | −64.5% | 9 of 9 | 35.2 → 17.5 | −50.3% | 9 of 9 |
| Narrow 400 links directly after restore | 9 | 11.0 → 9.7 | −12.1% | 9 of 9 | 23.0 → 9.7 | −57.8% | 9 of 9 |
| Open Links with 400 entries | 9 | 116.2 → 83.6 | −28.1% | 9 of 9 | 69.3 → 73.6 | +6.3% | 1 of 9 |
| Restore 400 links in Workspace test | 15 | 49.7 → 19.2 | −61.4% | 15 of 15 | 38.1 → 19.4 | −49.1% | 15 of 15 |
| Type http while all 400 links match | 15 | 15.3 → 9.5 | −38.3% | 15 of 15 | 42.0 → 9.3 | −77.9% | 15 of 15 |
| Restore 513 requests | 9 | 90.5 → 64.6 | −28.7% | 9 of 9 | 85.8 → 64.8 | −24.4% | 9 of 9 |
| Resize SEO Sheet, 24 steps | 15 | 228.4 → 197.3 | −13.6% | 15 of 15 | 415.9 → 201.5 | −51.5% | 15 of 15 |
| Resize SEO Devtools Drawer, 24 steps | 15 | 162.9 → 134.8 | −17.2% | 15 of 15 | 272.3 → 135.6 | −50.2% | 15 of 15 |
| Resize SEO Devtools Drawer, 60 moves | 21 | 267.4 → 211.4 | −20.9% | 21 of 21 | 485.1 → 210.9 | −56.5% | 21 of 21 |
| Open Agent Panel with Enter | 15 | 34.9 → 24.1 | −30.8% | 15 of 15 | 30.1 → 24.0 | −20.3% | 15 of 15 |
| Open Model once settled | 9 | 29.1 → 28.4 | −2.4% | 6 of 9 | 27.7 → 28.8 | +4.0% | 1 of 9 |
| Open Chat View, Model, Skill and Agent Settings | 9 | 93.6 → 77.9 | −16.8% | 9 of 9 | 85.5 → 78.2 | −8.6% | 9 of 9 |
| Open Chats View, 50 chats | 9 | 28.0 → 15.4 | −44.8% | 9 of 9 | 25.5 → 15.6 | −38.7% | 9 of 9 |
| Open Chat View through first chat actions | 9 | 111.3 → 82.1 | −26.2% | 9 of 9 | 100.4 → 82.7 | −17.6% | 9 of 9 |
| Open Skills View | 9 | 9.6 → 8.8 | −8.1% | 6 of 9 | 8.9 → 8.7 | −2.2% | 6 of 9 |
| Open Chat View through first skill actions | 9 | 92.3 → 76.6 | −17.0% | 9 of 9 | 85.4 → 76.1 | −10.9% | 9 of 9 |
| Six replies with Links and Console | 9 | 219.3 → 203.8 | −7.1% | 9 of 9 | 301.7 → 195.9 | −35.0% | 9 of 9 |
| Check destinations for 400 links | 9 | 341.0 → 245.8 | −27.9% | 9 of 9 | 432.6 → 247.4 | −42.8% | 9 of 9 |

The Model button measurement ends when the button joins the document. A separate run moves
focus to the button as soon as it is ready and presses Enter. The time from opening the Agent
Panel to a visible, focused Model option fell from 127.3 to 91.8 ms across all 15 pairs.

Focus and drawing can finish at different times. For example, clicking the toggle to focus the
Agent Composer took 19.4 → 8.9 ms. The time to the second animation callback after focus was
27.1 → 34.8 ms, paired Δ −9.7 ms. It arrived sooner in 9 of 15 pairs despite the higher
median.

The [window capture](#agent-composer-visibility) checks when the text appears. For six replies
in Chat View, scripts took 38.6 → 24.0 ms and layout took 22.4 → 25.0 ms. Total CPU decreased
(118.7 → 109.8 ms) and elapsed time changed little (278.2 → 278.1 ms).

## Filtering and keyboard access

Links and Network can reuse rows already drawn in the current list. Excluded rows
are inert, have zero layout height and drop out of the accessibility tree. A saved
filter on a new document draws only its matches.
When a user expands a link, only the new and previously open rows need to update.
Navigation and fresh snapshots discard stale results.

Timing depends on how quickly the next edit arrives. Restoring 1,000 links improved against
both the previous review (127.1 → 29.3 ms) and the original app (64.4 → 29.7 ms). For 400
links, immediately reapplying the filter took longer in all nine pairs against the previous
review (14.7 → 23.4 ms). The combined filter and restore intervals decreased (61.9 → 47.0 ms).
With a pause before each edit, the first frame with 11 matches and the search field still
focused took 6.9 → 5.1 ms.

The next table measures the first frame with the expected count, a row with height
and the search field still focused. Each launch alternates nine measured edits
and restorations, with pauses from 63 to 154 ms.

| Task | Pairs | Previous (ms) | Revised (ms) | Change | Paired Δ (ms) | Lower |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Narrow 400 links after a short pause | 9 | 6.9 | 5.1 | −26.1% | −1.9 | 9/9 |
| Narrow 1,000 links after a short pause | 9 | 14.5 | 9.8 | −32.4% | −4.8 | 9/9 |
| Type a character, 111 to 11 of 1,000 | 9 | 3.3 | 3.8 | +15.2% | +0.5 | 0/9 |
| Backspace, 11 to 111 of 1,000 | 9 | 12.1 | 5.7 | −52.9% | −6.5 | 9/9 |

### With Chromium’s accessibility tree active

A separate pass enabled the Accessibility domain in Chromium and kept it attached during
each series. Full tree inspections ran outside the measured intervals. They checked the
identity of every button, all three named cells per row and the absence of excluded links
after narrowing to 11 results. The comparisons below use the two builds that expose all
of the controls.

| Task | Pairs | Previous (ms) | Revised (ms) | Change | Paired Δ (ms) | Lower |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Narrow 400 links to 11 · first valid frame | 9 | 12.9 | 7.5 | −41.9% | −5.4 | 9/9 |
| Restore 400 links · first valid frame | 9 | 51.9 | 13.1 | −74.8% | −37.8 | 9/9 |
| Narrow 1,000 links to 11 · first valid frame | 9 | 29.5 | 15.6 | −47.1% | −13.8 | 9/9 |
| Restore 1,000 links · first valid frame | 9 | 129.9 | 26.1 | −79.9% | −103.8 | 9/9 |
| Narrow and restore 400 links · two frames per edit | 9 | 88.2 | 41.1 | −53.4% | −47.1 | 9/9 |
| Narrow 1,000 links to 11 · second valid frame | 9 | 31.1 | 18.2 | −41.5% | −12.9 | 9/9 |
| Restore 1,000 links · second valid frame | 9 | 183.5 | 63.4 | −65.4% | −120.2 | 9/9 |
| Narrow and restore 1,000 links · CPU | 9 | 224.1 | 90.7 | −59.5% | −133.1 | 9/9 |

### Through the Linux accessibility service

A separate Linux client read Frost through AT-SPI with renderer accessibility enabled from
launch. On each of the three builds it found all 1,000 named link actions and 3,000 cells,
then 11, zero and 1,000 actions as the filter changed. It activated the offscreen “External
499” result through AT-SPI and verified that the correct details opened.

The original app returned fewer named controls in the on-demand Chromium snapshot. The two
checks used different activation modes and fixtures.

The filter status was quiet on entry. Both accessible builds reported “11 of 1,000 links
match”, “0 of 1,000 links match” and “1,000 links” to the operating system as the query
changed. AT-SPI also reported the drawer separator at 140 px and then 164 px after ArrowUp. It
identified the focused Model option and the button after Escape. In a 780 × 600 window,
folding the Agent Panel previously left the Import action focused in a floating popup. The
revised build closed the popup and moved focus to the Agent Panel toggle.

Both timing comparisons below use nine pairs with the Linux accessibility bridge active from
launch. The opening test uses 400 links. An AT-SPI client verifies names, cell counts and
search focus outside the timing intervals. These timings exclude the time a screen reader
takes to speak a result.

| Task | Previous → revised, ms | Lower | Original → revised, ms | Lower |
| --- | ---: | ---: | ---: | ---: |
| First row of 400 | 85.6 → 69.8 | 9 of 9 | 60.5 → 71.0 | 0 of 9 |
| First local destination status | 202.4 → 174.3 | 9 of 9 | 167.0 → 178.3 | 0 of 9 |
| Open Links · CPU | 218.4 → 183.0 | 9 of 9 | 202.6 → 185.7 | 8 of 9 |
| Narrow 400 links to 11 · first frame | 13.6 → 8.2 | 9 of 9 | 13.9 → 8.3 | 9 of 9 |
| Restore 400 links · first frame | 49.1 → 14.0 | 9 of 9 | 36.0 → 14.1 | 9 of 9 |
| Narrow and restore · two frames per edit | 73.7 → 59.5 | 5 of 9 | 62.1 → 110.4 | 4 of 9 |
| Narrow and restore · CPU to second frame | 79.1 → 119.3 | 0 of 9 | 153.9 → 119.9 | 6 of 9 |

### When the OS receives the names

A second run checked how soon a Linux client could read the expected row count and the names
at both ends of the filtered table. Times include polling and IPC.

The CPU sample covered each edit through a timer 350 ms after input for 400 links and 1,100 ms
for 1,000 links. This captures work that can finish after the first two frames. Each of nine
paired launches per comparison contributes the median of five cycles. A combined observation
adds both edits within one cycle.

| Task | Previous → revised, ms | Lower | Original → revised, ms | Lower |
| --- | ---: | ---: | ---: | ---: |
| Narrow 400 to 11 · names available | 34.9 → 55.8 | 0 of 9 | 35.3 → 56.3 | 0 of 9 |
| Restore 400 · names available | 195.2 → 143.1 | 9 of 9 | 187.0 → 143.8 | 9 of 9 |
| Sum of both edits · names available | 231.2 → 197.9 | 9 of 9 | 222.1 → 200.3 | 9 of 9 |
| Narrow to 11 · CPU through 350 ms | 21.0 → 32.8 | 0 of 9 | 31.8 → 33.0 | 1 of 9 |
| Restore 400 · CPU through 350 ms | 131.1 → 88.5 | 9 of 9 | 138.9 → 89.3 | 9 of 9 |
| Sum of both edits · CPU through 350 ms each | 153.2 → 121.6 | 9 of 9 | 171.8 → 122.3 | 9 of 9 |
| Narrow 1,000 to 11 · names available | 84.6 → 140.3 | 0 of 9 | 84.5 → 141.0 | 0 of 9 |
| Restore 1,000 · names available | 510.3 → 365.1 | 9 of 9 | 448.9 → 364.8 | 9 of 9 |
| Sum of both edits · 1,000 links | 595.2 → 509.1 | 9 of 9 | 533.2 → 505.0 | 9 of 9 |
| Narrow to 11 · CPU through 1,100 ms | 44.6 → 78.0 | 0 of 9 | 60.5 → 77.9 | 0 of 9 |
| Restore 1,000 · CPU through 1,100 ms | 338.3 → 233.0 | 9 of 9 | 307.4 → 229.0 | 9 of 9 |
| Sum of both edits · CPU through 1,100 ms each | 387.0 → 311.9 | 9 of 9 | 367.9 → 307.3 | 9 of 9 |

The time to read the names for 11 matches changed from 34.9 to 55.8 ms for 400 links and from
84.6 to 140.3 ms for 1,000. Restoring all the names took 195.2 → 143.1 ms and 510.3 → 365.1
ms, respectively. For the 400-link cycle CPU through the second frame of each edit was 79.1 →
119.3 ms.

In the longer measurement, CPU for both edits was 153.2 → 121.6 ms for 400 links and 387.0 →
311.9 ms for 1,000. The combined time to read both sets of names for 1,000 links was 595.2 →
509.1 ms, lower in 9 of 9 pairs.

The narrower list took longer to reach the Linux client on every trial. A quicker renderer
update can still leave an assistive application waiting for the result.

### Agent Composer visibility

The Agent Panel now finishes its entrance on first focus. Before this change the input could
receive focus while its parent was transparent and eight pixels away from its final position.

The new Electron test checks opacity, position and focus together. A separate nine-pair test
uses Electron’s window frames to compare the text in an empty Agent Composer against its
settled appearance. It starts on the click triggered by Enter and requires at least 80%
similarity, first allowing the entrance offset and then requiring alignment. The callback
includes capture overhead. Use this comparison separately from the lighter keyboard timings.

| Task | Pairs | Previous (ms) | Revised (ms) | Change | Paired Δ (ms) | Lower |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Enter activation to focus | 9 | 10.5 | 8.3 | −21.0% | −2.1 | 9/9 |
| Text visible during entrance | 9 | 286.9 | 179.2 | −37.6% | −109.4 | 9/9 |
| Text visible at its final position | 9 | 286.9 | 179.2 | −37.6% | −109.4 | 9/9 |

### When the chat titles appear

With 50 saved chats the first valid frame after reopening Chats View arrived in 19.9 → 17.5
ms. The second callback took 21.5 → 39.1 ms.

A separate 15-pair capture requires all three sample titles to match at least 80% of their
settled appearance. Window frames with those titles arrived in 73.7 → 71.3 ms on first opening
and 92.0 → 91.6 ms, lower in 10 of 15 pairs on reopening. Against the original app the
corresponding figures were 71.7 → 71.5 ms and 93.1 → 91.4 ms. These timings include capture
overhead.

### Memory while the filter is active

The faster restoration keeps rows already seen in this list, including currently excluded
rows. The memory probe samples the renderer after garbage collection. It measures used
JavaScript heap and row counts. Native allocations, graphics memory and the other processes
are outside this reading. Each launch restores the list and repeats the filter cycle ten more
times, then leaves the panel.

While filtered, the revised app used 5.95 MiB more JavaScript heap for Links and 2.56 MiB more
for Network. Both tests found zero list rows after leaving. Both tests used seven fresh pairs.
The Links filter shows 11 of 1,000 rows. Network shows one of 513. The row counts
include retained, inert nodes. A zero-row measurement after leaving checks the DOM.

| State | Previous JS (MiB) | Revised JS (MiB) | Previous rows | Revised rows |
| --- | ---: | ---: | ---: | ---: |
| Links · first open | 16.2 | 13.5 | 1000 | 1000 |
| Links · filtered | 7.7 | 13.6 | 11 | 1000 |
| Links · ten additional cycles | 12.4 | 13.9 | 1000 | 1000 |
| Links · after leaving | 7.6 | 7.6 | 0 | 0 |
| Network · first open | 10.5 | 8.4 | 513 | 513 |
| Network · filtered | 6.4 | 9.0 | 1 | 513 |
| Network · ten additional cycles | 8.8 | 9.1 | 513 | 513 |
| Network · after leaving | 6.3 | 6.3 | 0 | 0 |

## Resizing

The 24-move probe waits for each move. The 60-move probe sends moves over one second. At each
rate, the p95 is computed per gesture first, then the median is taken. The counts pool
intervals and can move differently from that median. A separate run records changes to the
native page bounds during the 60-move schedule. None of these measurements captures physical
display presentation.

| Gesture | Pairs | Typical p95 (ms) | Previous gaps > 25 ms | Revised gaps > 25 ms | Distinct sizes |
| --- | ---: | ---: | ---: | ---: | ---: |
| SEO Sheet · 24 moves | 15 | 33.4 → 33.4 | 217/436 (49.8%) | 228/423 (53.9%) | 24 → 24 |
| SEO Devtools Drawer · 24 moves | 15 | 33.3 → 33.3 | 56/545 (10.3%) | 69/524 (13.2%) | 24 → 24 |
| SEO Sheet · 60 moves | 21 | 33.4 → 33.4 | 495/886 (55.9%) | 492/860 (57.2%) | 38 → 39 |
| SEO Devtools Drawer · 60 moves | 21 | 33.4 → 33.4 | 210/1121 (18.7%) | 370/967 (38.3%) | 41 → 42 |
| SEO Sheet · native page bounds, 60 moves | 15 | 29.7 → 29.1 | 448/563 (79.6%) | 495/560 (88.4%) | 38 → 39 |
| SEO Devtools Drawer · native page bounds, 60 moves | 15 | 27.6 → 26.8 | 246/608 (40.5%) | 191/601 (31.8%) | 42 → 41 |

The earlier Workspace review found a rise from 16.8 to 33.3 ms for p95 frame intervals while
resizing the SEO Devtools Drawer. The 24-move comparison reproduced that result against the
original app (16.8 → 33.3 ms). The comparison with the previous review gave 33.3 → 33.3 ms. In
the 60-move test the share of intervals over 25 ms went from 18.7% to 38.3% against the
previous review and from 26.0% to 36.3% against the original. Drawer CPU fell in 21 of 21
pairs against the previous review. Some callbacks repeat the same size. The p95 gap between
changes to the native page height was 27.6 → 26.8 ms.

### When the size changes

This 15-pair check separates animation callbacks from actual changes to the separator value at
those callbacks. It also records when the app requested a different native Page Card size. The
interval summaries take the median across gestures. The counts pool individual intervals.

| During 60 moves | Count | Median gap (ms) | p95 gap (ms) | Previous > 25 ms | Revised > 25 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| SEO Devtools Drawer · Frame callbacks | 56 → 47 | 16.7 → 16.7 | 33.4 → 33.4 | 137/815 (16.8%) | 230/725 (31.7%) |
| SEO Devtools Drawer · Separator value changes | 42 → 41 | 16.7 → 16.7 | 33.4 → 33.4 | 276/608 (45.4%) | 283/601 (47.1%) |
| SEO Devtools Drawer · New native bounds | 42 → 41 | 24.6 → 24.5 | 27.6 → 26.8 | 246/608 (40.5%) | 191/601 (31.8%) |
| SEO Sheet · Frame callbacks | 43 → 42 | 33.3 → 33.3 | 33.4 → 33.4 | 356/635 (56.1%) | 360/607 (59.3%) |
| SEO Sheet · Separator value changes | 38 → 39 | 33.3 → 33.3 | 33.4 → 33.4 | 320/563 (56.8%) | 332/560 (59.3%) |
| SEO Sheet · New native bounds | 38 → 39 | 25.9 → 26.1 | 29.7 → 29.1 | 448/563 (79.6%) | 495/560 (88.4%) |

A separate check combined rapid pointer releases and ArrowUp before the next React update. The
intermediate build (2dbec07c) saved 150 px in all ten trials, losing the earlier movements.
The revised build saved the expected 212 px in all ten. The drawn height matched the
separator’s accessible value at every step and focus stayed on the separator.

### Visible changes on the test display

A separate experiment tracked the six-pixel resize edge in a one-pixel column of the app
window on Xvfb. Each of 15 pairs per comparison used both input schedules, reversing their
order between pairs. A gap measures time between different edge positions. Wait measures the
time between sending a move and seeing the edge reach or pass that position. One update may
cover several moves. More changes count as more steps shown. The table reports the median of
each per-drag statistic. It covers the virtual display on Linux. It does not measure physical
monitor latency.

| Gesture and measure | Previous → revised | Lower | Original → revised | Lower |
| --- | ---: | ---: | ---: | ---: |
| 24 moves · Changes shown | 24 → 24 | 0 of 15 | 24 → 24 | 0 of 15 |
| 24 moves · Typical gap, ms | 25.3 → 25.2 | 10 of 15 | 26.3 → 24.4 | 13 of 15 |
| 24 moves · p95 gap, ms | 33.8 → 32.7 | 8 of 15 | 27.4 → 32.7 | 2 of 15 |
| 24 moves · Typical wait, ms | 93.8 → 69.5 | 15 of 15 | 93.9 → 68.5 | 15 of 15 |
| 24 moves · p95 wait, ms | 102.8 → 78.4 | 15 of 15 | 97.5 → 77.8 | 15 of 15 |
| 60 moves · Changes shown | 41 → 41 | 7 of 15 | 40 → 41 | 2 of 15 |
| 60 moves · Typical gap, ms | 25.4 → 25.3 | 10 of 15 | 26.2 → 25.3 | 13 of 15 |
| 60 moves · p95 gap, ms | 27.4 → 28.4 | 8 of 15 | 28.4 → 30.6 | 9 of 15 |
| 60 moves · Typical wait, ms | 100.7 → 67.3 | 15 of 15 | 103.0 → 66.8 | 13 of 15 |
| 60 moves · p95 wait, ms | 117.2 → 80.9 | 15 of 15 | 118.8 → 97.0 | 15 of 15 |

Each 24-move drag showed all 24 positions.

The first movement reached the display sooner (68.9 → 48.4 ms against the original app). The
two intervals right after it were longer (26.3 → 33.7 ms and 25.4 → 33.7 ms). The p95 gap went
from 27.4 to 32.7 ms. Against the previous review, the typical wait during the 60-move drag
fell in all 15 pairs (100.7 → 67.3 ms). The 24-move p95 wait was 102.8 → 78.4 ms. With 60
moves, p95 wait was 117.2 → 80.9 ms against the previous review and 118.8 → 97.0 ms against
the original app. Across 120 drags, the largest p95 interval between pixel samples was 1.1 ms.

## Opening a Band or Sheet from the app menu

The 58-action test includes four menu items whose opening times varied by about a frame. The
separate menu check opens History, Explore frost, Export Diagnostics and the Command Palette,
with 31 fresh pairs per comparison. The first command rotates every two pairs. The timer
starts before the menu dispatch. It records the focus event, the first frame with a visible
keyboard target and the next such frame. Every launch checks the search field or heading,
checks that content is available and verifies that Escape returns focus to the page.

| Task | Previous → revised, ms | Lower | Original → revised, ms | Lower |
| --- | ---: | ---: | ---: | ---: |
| History · focus event | 8.2 → 8.1 | 14 of 31 | 7.8 → 8.0 | 8 of 31 |
| History · first focused frame | 29.0 → 30.3 | 16 of 31 | 30.3 → 29.7 | 19 of 31 |
| History · two focused frames | 42.7 → 44.4 | 15 of 31 | 45.8 → 44.4 | 19 of 31 |
| History · CPU to second frame | 17.1 → 18.7 | 16 of 31 | 16.3 → 18.2 | 6 of 31 |
| Explore frost · focus event | 6.4 → 6.5 | 9 of 31 | 6.5 → 6.5 | 15 of 31 |
| Explore frost · first focused frame | 30.3 → 30.6 | 17 of 31 | 30.4 → 31.2 | 15 of 31 |
| Explore frost · two focused frames | 54.7 → 54.7 | 14 of 31 | 55.3 → 54.4 | 16 of 31 |
| Explore frost · CPU to second frame | 9.0 → 9.0 | 11 of 31 | 9.4 → 9.1 | 16 of 31 |
| Export Diagnostics · focus event | 4.3 → 4.3 | 11 of 31 | 4.4 → 4.4 | 10 of 31 |
| Export Diagnostics · first focused frame | 28.7 → 30.2 | 10 of 31 | 28.2 → 29.1 | 13 of 31 |
| Export Diagnostics · two focused frames | 41.3 → 42.2 | 10 of 31 | 41.4 → 42.3 | 11 of 31 |
| Export Diagnostics · CPU to second frame | 13.7 → 14.0 | 17 of 31 | 14.4 → 14.0 | 20 of 31 |
| Command Palette · focus event | 18.2 → 18.3 | 16 of 31 | 18.2 → 18.1 | 17 of 31 |
| Command Palette · first focused frame | 35.5 → 36.0 | 12 of 31 | 42.9 → 38.1 | 20 of 31 |
| Command Palette · two focused frames | 60.3 → 60.8 | 12 of 31 | 73.3 → 61.2 | 18 of 31 |
| Command Palette · CPU to second frame | 24.9 → 24.9 | 16 of 31 | 25.3 → 24.7 | 20 of 31 |

In the longer sequence, History took 41.4 → 62.4 ms, paired Δ −1.4 ms and Explore frost took
38.7 → 56.5 ms, paired Δ +0.6 ms. In the separate test the first focused frames took 29.0 →
30.3 ms, lower in 16 of 31 pairs for History and 30.3 → 30.6 ms, lower in 17 of 31 pairs for
Explore frost. In the separate comparison with the previous review, the median time to the
focus event itself changed by at most 0.1 ms across the four commands.

## Other changes and limits

The sum of 58 opening times per launch fell from 2,987.8 to 2,917.5 ms (9 of 9 pairs). Of
these actions, 53 had median changes within 2 ms. Opening Chat View contributed the largest
consistent gain (105.4 → 47.3 ms).

Opening Links with 400 entries improved in all nine pairs against the previous review (86.5 →
64.3 ms). Against the original app the first matching frame took 34.4 → 60.0 ms and the second
took 60.8 → 64.0 ms.

The 51-pair repeat for navigation to the score gave 342.5 → 347.3 ms, with the revised app
faster in 20 of 51 pairs. The separate first visible score test gave 340.5 → 341.6 ms, lower
in 18 of 31 pairs. The initial scripts and styles grew by 7,617 bytes after the review and
remain 160,177 bytes below the original.

Initial renderer assets are uncompressed bytes loaded directly by the main window,
excluding resources loaded on demand.

| Initial assets | Original | Previous | Revised |
| --- | ---: | ---: | ---: |
| JavaScript | 1,816,492 | 1,638,962 | 1,645,229 |
| CSS | 365,220 | 374,956 | 376,306 |
| Total | 2,181,712 | 2,013,918 | 2,021,535 |

## Verification

- The full build, lint, type checks, workflow lint and 8 packaged Linux checks passed.
- 6,255 unit and integration tests passed. The Windows signing ACL check requires Windows.
- Of 613 Electron cases in 53 files, 611 passed, including 39 visual tests against
  98 existing Ubuntu references. Two cases require macOS fullscreen or Windows caption controls.
- In separate repeated runs, the two drawer resize cases passed six more times each. Both
  Search Console suggestion cases and both new entrance tests passed five more times each.
- Semgrep ran 8 project rules across 1,124 files and reported no findings.
  Electronegativity matched the 9 previously accepted entries.
- Across 327 matched scans in axe-core 4.14.0, flagged node occurrences were
  412 in the original, 0 in the previous build and 0 in this revision. Controls
  can repeat across scans. Incomplete checks in 286 states still need human judgment.
  Each matched state had the same set of incomplete rules as in the previous review.
  Contrast appeared in 284 states and target size in 52.
- The same 1,312 stops in 53 states had 0 visibility, hit-test or hidden-focus warnings.
  Each route starts on a programmatically focused control. All 1,206 subsequent Tab or
  Shift+Tab stops matched `:focus-visible`, in the same order as the previous build.
- At 1,280 × 800, the 1,000-link route from Any rel to Highlight on page still used Tab
  then Enter, down from 1,001 Tab presses originally. From the first expanded request
  to its details, one Tab press replaced 513. Both routes passed twice.

Across 64 states in both themes, a second pass compared the 1,210 individual observations that
axe left for review. The selectors, measurements and reasons agreed between the two builds.
All 874 target-size observations in this subset concerned Overview’s 19 compact Result Strip
marks. The marks are still small, down to 8.7 px wide at a window width of 588 px.

The full-width heading opens the same labeled list. It worked at three click positions on both
builds, in both themes, at 588, 664 and 1,280 px. All 36 pointer checks and 12 keyboard routes
returned to the intended control.

The other frequent review items were the active tab’s label and audit count. Against the most
common background pixel in each captured label area, the lowest estimated ratios were 10.78 to
1 for the title and 4.62 to 1 for the count. These samples were unchanged. Other backgrounds
and the remaining unresolved checks need individual review.

With reduced motion enabled, the focus checks covered seven controls at 1× in light mode, at
2× in dark mode, and at 2× in light and dark forced colors. In each of 56 comparisons across
the previous and revised builds, pixels changed when focus left and changed back when it
returned. The controls stayed in place. This checks for a repeatable visual change. Indicator
size and contrast need separate judgment.

| Chromium check | Original | Previous | Revised | Expected |
| --- | ---: | ---: | ---: | ---: |
| Console · cells | 1608 | 1608 | 1608 | 1608 |
| Network · cells | 3591 | 3591 | 3591 | 3591 |
| Network actions · buttons | 513 | 513 | 513 | 513 |
| Links · buttons | 20 | 1000 | 1000 | 1000 |
| Links after drag · buttons | 55 | 1000 | 1000 | 1000 |
| Images · buttons | 100 | 400 | 400 | 400 |
| Schema · buttons | 62 | 62 | 62 | 62 |

### Independent review

Gemini 4 Neon approved the fixes at 663e8d33 with no blocking findings. Neon independently
passed six production Electron tests and four resize unit tests. All ten rapid resize trials
ended at the requested 212 px, up from zero of ten at 2dbec07c.

A separate check covered reduced motion, focus when the Agent Panel folds, keyboard resizing,
and lists with 99 and 100 entries. Clearing a filter restored 1,000 named link buttons and
3,000 named cells. Across three fresh pairs, the first Links table frame took 73.1 → 60.1 ms
and the first Chats View list frame took 25.6 → 13.9 ms. Neon also reproduced the later second
callback on reopening Chats View and confirmed the Linux accessibility timing tradeoff.

### Test environment

The measurements used production Electron builds, Linux x64, a Ryzen 7 5700X and a 1,280 ×
1,024 Xvfb display at 1×. Fresh profiles, local pages and scripted services keep inputs
comparable. Paired launches alternate which build goes first. A launch contributes one
observation for each metric. The report shows medians. Renderer CPU uses Chromium thread ticks
and excludes work done in other processes. The tabulated examples come from two
comparisons of 471 standard measures each, including 58 opening actions.
Each comparison also includes 37 timings with AT-SPI active, 16 direct menu
measurements, two checks on visible chat titles and 10 measures of visible drawer changes. The
previous review comparison
includes 32 further measurements of immediate filtering and Chromium accessibility,
plus three measures of when the Agent Composer was focused and visible. The [performance
scenarios](../../specs/desktop-performance.feature.md) describe the regression checks.
For the Workspace subset, run `node scripts/bench-desktop.mjs` from a built checkout.

These checks cover Linux and Chromium. They cannot certify accessibility or measure
physical display output. Screen-reader speech, magnification, touch and native macOS
and Windows behavior still need separate checks. The agent and account scenarios used local
fixtures.
