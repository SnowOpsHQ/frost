# UI direction

frost's interface is its own design. This note records the direction it follows; no UI assets,
screenshots or markup from other products are kept in this repository. The colours, type (Geist,
bundled) and spacing are the tokens in `apps/desktop/src/renderer/tokens.css`
(`specs/design-tokens.feature.md`).

## Surfaces
For the canonical working vocabulary, visual shell map, and disambiguation rules across all surfaces, see [`docs/ui-reference/SURFACES.md`](SURFACES.md).

[Three directions for frost](browser-perspectives/README.md) reviews browser workflows. The
[Margin implementation](../../specs/margin.feature.md) puts actionable findings at the top
of Overview. Use **App Settings → Theme** to choose System, Light or Dark. The choice stays
on this computer and applies to Frost's interface. Websites keep their own appearance.
The agent's message box carries a small [scene for the season](../../specs/agent-scenery.feature.md).
Turn it off, or choose a season, under **App Settings → Appearance**.
See the [desktop design QA report](../../design-qa.md) for both themes and the return path from Images.
The [desktop workflow review](workspace-review.md) covers compact layouts, keyboard navigation,
accessibility checks and paired performance measurements across the app.
The [performance follow-up](workspace-performance.md) checks filter speed, Agent Panel focus
and SEO Devtools Drawer resizing against both earlier builds.
The [performance and accessibility recheck](workspace-performance-followup.md) measures
when results reach the screen and the Linux accessibility service, how much memory the
lists retain, and where opening times still vary.

Summary:
- **Shell:** one **Chrome Row** (back, forward, reload, the **Address Bar** with the leading **Render Control**, and the right-side toolbar toggles) over the Workspace floating sheets (left to right: **SEO Rail**, collapsible/resizable **SEO Sheet**, **Page Sheet** with **Page Header** / **Tab Strip** and **Page Frame**, and the on-demand **Agent Panel** on the right) and the bottom **SEO Devtools Drawer**.
- **SEO Panels (16):** Overview; On-Page; Content; Links; Images; Social; Schema; Indexability; Page Speed; Compliance; JavaScript; SERP; Visibility; Search Console; Changes; Inspector.
- **Page-Column Sheets & Bands:** **Command Palette** (top band), **History**, **Projects**, **Screenshot Editor**, **Site Crawl**, **AI Answers**, **App Settings**, and the **Help** sheets (**Keyboard Shortcuts**, **What's New**, **Feedback**, **Export Diagnostics**).
- **App Settings sections:** Account, Appearance, History, Telemetry, AI checks, Search Console, Data sources and Locations. Account and Search Console appear when configured.

[SEO Sheet UX review](seo-sheet-review/README.md) compares the SEO Rail, More Panels, shared SEO Sheet controls and all 16 SEO Panels. The interactive review lets you shortlist proposals.

## Principles
- A persistent, scannable panel rail showing per-panel status (pass / warn / error) at a glance.
  Panels you do not use can be unpinned into a "More panels" menu, whose dot shows the worst status
  inside it.
- Every panel follows the Overview pattern: health score → ranked issues → how to fix.
- Page-derived content is always shown as inert text.
