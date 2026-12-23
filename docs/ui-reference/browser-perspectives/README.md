# Three directions for frost

Design review of `dff9c2f0` · Desktop · December 2026 · Proposals for discussion

**Start with Margin.** Someone browsing a page should be able to select a finding, see the evidence and return to their place. Today the tools to do that are spread across Overview, the individual SEO Panels, Inspector and the SEO Devtools Drawer. The most valuable change is to carry the selection between them.

Each study follows the same case. A coffee guide looks fine, but one of its twelve images lacks an alt attribute. **Where is it? What does the markup say? When did it change?** The three answers suggest different ways to organize the browser. Choose one organizing principle so users can learn a single workflow.

| Direction | First action | What stays still | Main cost |
| --- | --- | --- | --- |
| [Margin](#1--margin) | Choose a finding beside the page | Page Card and reading position | Less width while the SEO Sheet is open |
| [Trace](#2--trace) | Step through findings in Issues | Desktop page width and list position | Less height, especially with a Chrome Band open |
| [Editions](#3--editions) | Choose two saved versions | Earlier version and comparison rows | Requires comparable captures and an explicit return to the live page |

The frames use an invented site and illustrative data. The interaction notes below govern the details, including status, counts and keyboard behavior. Each direction should work in both themes.

## 1 · Margin

![Margin concept. A selected missing-alt finding in Overview identifies the photograph on the page.](margin.webp)

**For the person reading and fixing one page.** Keep the page visually dominant. Use white space and fine rules inside the SEO Sheet, one indigo edge for selection, and the same small identifier beside the affected element. Keep severity separate from selection. Retain the original SEO Rail order, pins, status glyphs and More Panels. Offer a short starter set on a fresh profile and leave existing choices alone.

1. Open a guide. The Address Bar keeps its normal behavior. Overview shows **3 to fix** and **7 notices** separately. Put the highest-priority row before secondary scores. The AI Readiness Tile shows coverage even when the partial score looks perfect.
2. Select **Missing alt text**. Show the actual source filename, an explanation and a single matching SEO Highlight if the element is visible. If it is offscreen, offer **Show on page**. Hover and keyboard navigation through the list never scroll the site.
3. **Inspect image** opens Images with **No alt** active and that row focused. Preserve Overview's scroll, open row and filter. A visible **Back to findings** restores all three without navigating browser history. A missing attribute and a deliberately empty one stay distinct.
4. With no unique element, give the fact and source instead. A missing meta description belongs in Content, an HTTP header in Compliance. If the page changed, clear the old target and offer a fresh check. Never outline a guess.

**Motion.** Paint selection immediately. Reveal the detail from 4 px away over 120 ms. Fade the outline in place as soon as the target resolves. Never hold the text for the highlight. Change SEO Panels inside the existing width. Clear the outline when its owner closes.

**Trade-off.** A 360 px SEO Sheet can change the responsive layout under inspection. At constrained widths keep the SEO Rail available and let an explicit Agent Panel open temporarily fold the SEO Sheet. Preserve the user's preferred width and place. When the goal is to inspect desktop breakpoints, choose Trace.

**First validation.** From Overview, can someone identify the specific image and copy its source without a second search? Test duplicated filenames, missing sources, offscreen images, keyboard-only navigation and a page that replaces the image after load.

## 2 · Trace

![Trace concept. A wide page sits above the SEO Devtools Drawer. The selected issue and its evidence share one horizontal band.](trace.webp)

**For the person checking many findings or comparing markup.** Start with the SEO Sheet collapsed. Let the Issues Devtools Tab own the working list. The left half holds findings, the right half holds evidence. Graphite, a thin mint selection line and aligned mono values help with scanning. Use a light equivalent in light theme. Reserve amber and red for severity.

1. Open Issues from the Command Palette, or return to the last Devtools Tab with Mod+Shift+D. The SEO Devtools Drawer takes its height once. The current viewport width stays intact.
2. While the list has focus, Up and Down change the selected rule. Keep its ID through sorting and late audit updates. The evidence pane shows known facts immediately. Show **1 of 12 images** only for the image rule. The illustration repeats image counts on two unrelated rows. Use the description length and the missing field name there instead. When the view filters out notices, say **3 to fix · 7 notices hidden**.
3. The selected image shows the missing attribute and verified rendered markup as inert text. If no markup is available, show the audit facts. Never synthesize HTML as if the page supplied it. Use Network for a request, Redirects for a hop, Console for a message or Storage for a masked key. Preserve the issue when returning.
4. Enter or **Open in Images** explicitly opens the SEO Sheet at the relevant row. Escape first returns from that drill-down, then closes the drawer when it owns focus. Give the previous focus back. Keep these keys local to the tool.

**Motion.** Move only the selection marker, for at most 120 ms. Replace the evidence as soon as it is valid. Repeated keys retarget the marker from its current position. No queue, stagger, smooth scrolling through intermediate rows or repeated viewport resize.

**Trade-off.** The drawer competes with the Command Palette, Render Notes Row and Projects Capture Run Band for height. On short screens temporarily reduce the drawer to its tab line during a command, restoring the exact tab, height and selection afterward. On narrow screens offer list and evidence in sequence with a visible return path.

**First validation.** Step through ten issues, reverse direction mid-animation, sort and return from Images. Require zero changes to Page Card bounds during row changes and no mismatch between selection and evidence. Count explicit opens separately.

## 3 · Editions

![Editions concept. The Projects Sheet compares two saved states of the guide. The photos look alike but missing alt text increases from zero to one.](editions.webp)

**For the person checking a release or reporting to a client.** Give saved work a full-width reading view. Tinted paper, strong typographic labels, aligned columns and one warm change marker separate historical evidence from the live tab. A photograph can look identical after losing its description. The data change is the headline.

1. In Changes, select a version and choose **Review changes**. Open a proposed page review inside the Projects Sheet. Keep the current Compare tab for search readings. Label the review **Saved**, with the page, project, render profile and times. Keep the live tab in its Tab Strip.
2. Start from consecutive versions of the same page, render profile and search parameters. Pin Before. Step After through more recent versions using a labelled date control. Show a change count and **Missing alt text · 0 → 1** in text. The **Changes only** filter hides unchanged rows in place.
3. Show a screenshot only when explicitly associated with that capture. Otherwise compare facts alone. A saved count cannot establish which historical image was affected. Distinguish a first capture, a purged predecessor, an incomplete read and an unchanged page.
4. **Return to live page** restores the original tab and focus. **Review in Images** checks the current URL, render context and audit again before filtering. If the problem is gone, say so. If the tab moved on, offer to open the saved URL. Never silently change a different tab.

**Motion.** Keep the baseline column fixed. Swap the date label and changed text together. Fade the new row emphasis over 200 ms. Load the two selected previews independently at a reserved size. Scrubbing dates moves the marker, committing the choice requests the comparison.

**Trade-off.** Full-width review replaces the Page Card. It is slower for a first visit and depends on retained evidence. At narrow widths use Before and After values stacked per field. Keep the selected pair visible. A user without prior captures can still inspect the live page immediately.

**First validation.** Ask someone to explain what changed, when, and what can be verified now. Repeat with one screenshot missing, two profiles for the same URL, a purged version and a changed live tab.

## What the current experience reveals

The review used [the six-layer inventory](../SURFACES.md), the renderer, native layout and interaction paths, and fresh Linux Electron captures. The [visual suite](../../../specs/visual-baseline.feature.md) produced 49 states in two themes. The fixtures isolate app behavior. Times and some values are intentionally hidden in those captures. Separate window captures checked the live native view. The following is a review sequence across fixtures. A separate set of 76 targeted Electron checks passed on Linux under X11, covering focus, resize, tab handling, capture, overlays, approvals and recovery. The native menus and external sign-in were reviewed from source and tests only.

| Step | Current behavior | Design response |
| --- | --- | --- |
| 1 · Start View · clear entry, crowded setup | The Address Bar takes focus. Start Search repeats it. The SEO Sheet has a full-width empty state and the Setup Checklist leads with configuring the agent. | Keep immediate typing. Make visiting a page the first useful action. Keep Jump Back In and defer optional setup until needed. |
| 2 · Overview · conflicting priorities | The guide has 3 issues to fix, 10 Top Issues and an AI readiness score of 100 based on 3 of 4 checks. The first issue starts nearly 500 px down the window. | Put the 3 actionable findings first, separate 7 notices and express partial coverage in words. Keep indexability blockers above the score. |
| 3 · Images · evidence is buried | The warning is repeated above four counters and five filters. The first visible image has alt text. The affected row is below the fold. Highlight lazy images answers a different question. | Pass the rule and target into the correct filter. Expose the matching row and source before summary totals. Keep CSV scoped to the shown filter. |
| 4 · Render Control · ambiguous timing | A requested profile can await reload. The Render Notes Row explains the override while the Status Bar carries the summary and can truncate it in a narrow window. | Show pending state beside Render Control and distinguish the profile used for this audit. Preserve the crawler caveat, Reset and Reload to apply. |
| 5 · Projects · ambiguous scope | Changes and the Projects Sheet show **Capture now** at the same time. One acts on a page and the other visits a project’s targets. | Use **Capture this page** and **Capture project · 2 pages** for the pictured case. Include search counts when present. Show the same scope on the running band and Cancel. |
| 6 · Agent Panel · useful context, tight fit | Agent Result Cards and the Agent Composer can share a narrow column. Opening both default docks at 1280 px leaves 444 px inside the Page Card. | Keep the active origin and pending action visible. Offer a temporary single-dock layout. Restore the previous selection when going back. |

**Two accessibility fixes apply to every direction.** In [Overview](../../../apps/desktop/src/renderer/components/seo/Overview.tsx), the issue button has its title and metadata, but [SeverityGlyph](../../../apps/desktop/src/renderer/components/seo/parts.tsx) is hidden from assistive technology. Include the severity as text in the accessible name. In [Agent Panel styles](../../../apps/desktop/src/renderer/components/agent/agent.css), the entrance and streaming caret lack the reduced-motion handling used for the spinner. Disable translation and blinking under reduced motion, keep static progress text, and check forced colors and screen-reader output.

## How the surfaces work together

The following behavior should survive whichever direction is chosen. The layout terms follow [SURFACES.md](../SURFACES.md). Rows describe proposed interaction rules where the current app falls short.

### Browser and task boundaries

| Surface | Interaction rule |
| --- | --- |
| Chrome Row, Navigation Group, Address Bar, Toggle Group, Loading Line | Keep navigation, origin, Stop and focus stationary. Distinguish loading the site from auditing it. Never reassign browser Back to a tool. |
| Page Header, Tab Strip, New Tab, Custom Render Field | Keep the active tab readable in overflow. On custom input, identify the affected tab. Cancel returns focus to Render Control. A tab switch never applies an unfinished change elsewhere. |
| Page Frame, Render Notes Row, Page Column, Render Device Outline, Status Bar | Show which settings produced the visible result. Keep the Render Chip, zoom and connection distinct. Explain that the connection indicator refers to frost itself. |
| Permission Prompt Bar, Find Bar, Update Notice, Fullscreen Notice | Keep the requesting origin and choice visible. Defer an update reminder during a decision. Preserve Find state per tab. Escape leaves fullscreen before hidden controls can act. |
| Command Palette and Projects Capture Run Band | Both take real height. Hold size constant while typing. Prioritize progress and Cancel over secondary details during a run. Escape returns focus to the invoking surface unless the command moved it. |
| Page Card and Page Fallbacks | Keep the native view clear. In Error View let the page explain the failure and offer safe recovery once. In Crash View offer Reload. A matching SEO Sheet should quietly indicate the audit is unavailable. |
| History Sheet, Projects Sheet, Screenshot Editor Sheet | One Page-Column Sheet at a time. Remember the originating visit, project or screenshot. Restore its selection after a detour. The editor saves a copy. Keep Bulk Add, Retention and destructive previews distinct from daily capture work. |
| App Settings Sheet, Project Settings, Agent Settings | Name the scope at entry. App Settings owns Account, Search Console, Data sources, Locations, AI checks, Telemetry and History where configured. Project Settings owns site and cadence. Agent Settings owns routes, reasoning, retention and MCP. Deep links should return to the exact blocked action. |
| Site Crawl Sheet, AI Answers Sheet | State availability, cost and prerequisites before editable fields. For available features keep Site Pages and Site Structure on the same run, and citations tied to the saved answer. Preserve existing gates and explicit starts. |
| Keyboard Shortcuts, What’s New, Export Diagnostics | Reuse the Help frame and return focus. Preserve review before export. Keep the user in control of saving and sharing. |

### All 16 SEO Panels

| SEO Panel | Best handoff |
| --- | --- |
| Overview | Select one rule and carry its severity, target and relevant filter into the owning SEO Panel. Return to the triggering row. |
| On-Page | Connect a heading to an SEO Highlight, or take a title to the Content draft. Keep canonical and robots facts linked to Indexability. |
| Content | Pair the Snippet Editor with one active preview size. Preserve the target query and draft across a Search Console visit. Keep readability and AI judgments distinguishable. |
| Links | Keep text, type and rel filters when inspecting a broken target. Explain external requests before Link Checks. Copy only the filtered set. |
| Images | Keep missing, decorative and present alt values distinct. Use Inspector for a specific verified element. Preserve lazy-loading checks as a separate action. |
| Social | Put missing Open Graph or summary fields beside the text preview. Never fetch remote images into browser chrome. |
| Schema | Open a finding at its node. Preserve selection through Tree and Raw views. Make the scope of Copy JSON-LD clear. |
| Indexability | Lead with the blocking directive and its source. Reveal the matching response or redirect. Keep sitemap and return-link checks explicit. |
| Page Speed | Label Live versus At audit time next to the number. Jump from the largest request to Network when the log still contains it. |
| Compliance | Separate observed security headers from an accessibility check that has yet to run. Never show an unrun check as passing. |
| JavaScript | Pair served and rendered values by field. Take the selected difference to the matching Inspector source. |
| SERP | Keep query, country and device with the result. Connect feature rows to SERP Feature Outlines. Retain the context when saving a search for Rankings. |
| Visibility | Distinguish simulated crawler responses from actual visits. Lead with differences and show coverage. Require an explicit probe run. |
| Search Console | Keep page versus property, dates, country and device attached to metrics. Offer the selected query to Content. Keep URL Inspection separate from frost’s own verdict. |
| Changes | Keep saved history readable during a pending audit. Require a settled audit for a new capture. Distinguish a page capture, project run and screenshot. |
| Inspector | Preserve source mode, search and selected node within a document. Stop the Inspector Element Picker on Escape or navigation. Explain when a target is gone. |

### Assistance, diagnostics and external actions

| Surface | Interaction rule |
| --- | --- |
| Agent Header, Chat View, Chats View | Show the bound tab and origin even when a different tab is active. Restore the right conversation and reading position. Keep Agent Tool Cards inspectable and Agent Result Cards attributable. |
| Agent Composer, ChatGPT Composer Bar, Context Meter | Offer a reviewable draft for a selected finding. Attaching up to three tabs remains explicit. Label changed or closed attachments. Never send evidence just because it was selected. |
| Approval Card, Site Grants, Skills | Keep the oldest request, target, exact action and Deny in stable positions. Preserve per-origin grants. Distinguish editing a skill from running it. Treat pasted text and tool output as untrusted. |
| SEO Devtools Drawer | Keep Network, Redirects, Console, Storage and Issues tied to the active tab. Preserve sort and scroll on local switches. Keep secret values masked and load details on demand. Report missing log data plainly. |
| In-page overlays | Give SEO Highlights, SERP Feature Outlines and Inspector Element Picker a visible owner and exit. Avoid competing outlines. Clear stale targets on document change. A page graphic can never stand in for a trusted control. |
| Application Menu, Browser Menu, Render Popup Menu, Page Context Menu | Use the same action names and enabled states as the Command Palette wherever actions coincide. Keep page commands scoped to the clicked page and revalidate before copy. |
| Main-Process Dialogs and Account Backend Web Surface | Keep native save and destructive confirmations. On return from system-browser sign-in, confirm the actual account in frost before resuming. No automatic export or grant. |

## Motion and speed

**The action takes effect immediately. Animation shows where the result went.** Keep the existing [Signal timing tokens](../../../apps/desktop/src/renderer/tokens.css) and `cubic-bezier(0.2, 0.8, 0.2, 1)` as the starting point. Use the same motion vocabulary across themes.

| Event | Proposed treatment | What must stay responsive |
| --- | --- | --- |
| Press, focus, tab change, drag, Stop, Deny | Immediate state and focus. No easing on pointer tracking. | Next input is accepted in the same turn. |
| Selection, inline explanation, copy feedback | 120 ms. Shift content at most 4 px or fade emphasis in place. | Do not move focused controls or scroll a site on hover. |
| Deliberate dock open or sheet replacement | Commit final geometry once. Ease incoming content 6–8 px over 200 ms, clipped within its own bounds. No exit delay. | Never animate the live view, its bounds or a screenshot stand-in. |
| Fast repeats, cancel, late responses | Interrupt from the current visual state. Ignore stale replies. Avoid animation on streaming tokens and recurring measurements. | Keep row identity and text current. Avoid reordering beneath a pointer. |
| Reduced motion or forced colors | Use immediate state changes, static labels and outline emphasis. | Keep all status and keyboard feedback. Do not rely on color, blinking or motion. |

Reserve 320 ms for infrequent, nonblocking ornament, if used at all. None of the three main paths depends on it. Preserve the intentional 750 ms permission and 500 ms agent approval arming delays. Motion must never change those timers.

### Why geometry matters

The [layout](../../../specs/workspace-layout.spec.ts) puts the native view inside a 4 px Page Sheet inset. In a 1280 px window with 8 px gaps, a 48 px SEO Rail and no device preset, the Page Card is **1200 px** wide with both docks closed, **832 px** with the SEO Sheet, **812 px** with the Agent Panel and **444 px** with both open. At the 664 px minimum with just the SEO Sheet it is **312 px**. These are layout calculations. Each site defines its own breakpoints.

[PageArea](../../../apps/desktop/src/renderer/components/PagePanels.tsx) observes the Page Card and adjacent panes and reports bounds to [main](../../../apps/desktop/src/main/browser/controller.ts). Width animation could turn one action into a stream of native resizes. Compare rounded bounds before sending, coalesce drag updates to one per display frame, flush the final position and include x/y changes even when the width is unchanged. Measure first. Preserve the Command Palette’s fixed height while filtering.

The [existing audit](../../../specs/seo-limits.spec.ts) debounces route changes for 500 ms with a 2 s maximum wait and runs analysis in a worker. Keep active-tab work bounded. Paint a pending state for the new URL immediately. Do not display a previous page’s result or let late checks reset selection. Keep project comparisons, heavy previews and optional tools out of the initial navigation path.

### How to decide

Start with the same cold-brew task in all three directions. Use a fast fixture, a large page, a rapidly changing page and a missing or stale target. Check at 664, 1024, 1280 and 1440 px, normal and reduced motion, both themes, keyboard only and with a screen reader. Compare with the existing browser.

- **Usefulness** — can the participant name the right element, source, live status and affected scope? Record mistakes before counting clicks.
- **Friction** — count actions, searches, reversals, lost selections and time to evidence. Target one selection to expose known evidence and one more action to reach the correct filtered row.
- **Responsiveness** — proposed p95 under 50 ms from input to first visible acknowledgement over 50 warm repetitions. Log cold opens separately. Profile the renderer and native view together at 60 and 120 Hz, with 16.7 and 8.3 ms frame intervals respectively.
- **Continuity** — target zero native resizes while typing, stepping through findings or switching SEO Panels at a fixed width. One effective bounds change per discrete dock toggle. Check that a click at each new page edge lands correctly.
- **Safety** — verify no accidental approvals, silent probes, stale highlights or changed capture scopes. Keep all evidence inert, all privileged intents sender-guarded and the native page outside the renderer’s stacking order.

These are proposed validation targets. The screenshots establish visual hierarchy, and interaction tests exercise existing behavior. Neither establishes user preference, frame rate or accessibility conformance.
