# UI direction

frost's interface is its own design. This note records the direction it follows; no UI assets,
screenshots or markup from other products are kept in this repository. The colours, type (Geist,
bundled) and spacing are the tokens in `apps/desktop/src/renderer/tokens.css`
(`specs/design-tokens.feature.md`).

## Surfaces
For the canonical working vocabulary, visual shell map, and disambiguation rules across all surfaces, see [`docs/ui-reference/SURFACES.md`](SURFACES.md).

For a review of current workflows and three proposed directions for the desktop browser, see [Three directions for frost](browser-perspectives/README.md).

Summary:
- **Shell:** one **Chrome Row** (back, forward, reload, the **Address Bar** with the leading **Render Control**, and the right-side toolbar toggles) over the Workspace floating sheets (left to right: **SEO Rail**, collapsible/resizable **SEO Sheet**, **Page Sheet** with **Page Header** / **Tab Strip** and **Page Frame**, and the on-demand **Agent Panel** on the right) and the bottom **SEO Devtools Drawer**.
- **SEO Panels (16):** Overview; On-Page; Content; Links; Images; Social; Schema; Indexability; Page Speed; Compliance; JavaScript; SERP; Visibility; Search Console; Changes; Inspector.
- **Page-Column Sheets & Bands:** **Command Palette** (top band), **History**, **Projects**, **Screenshot Editor**, **Site Crawl**, **AI Answers**, **App Settings**, and the **Help** sheets (**Keyboard Shortcuts**, **What's New**, **Export Diagnostics**).
- **App Settings sections:** Account, Search Console, Data sources, Locations, AI checks, Telemetry and History.

## Principles
- A persistent, scannable panel rail showing per-panel status (pass / warn / error) at a glance.
  Panels you do not use can be unpinned into a "More panels" menu, whose dot shows the worst status
  inside it.
- Every panel follows the Overview pattern: health score → ranked issues → how to fix.
- Page-derived content is always shown as inert text.
