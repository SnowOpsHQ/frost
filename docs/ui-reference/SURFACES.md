# Application Surface Vocabulary

Canonical working vocabulary for every user-facing surface in **frost**. Use these names in issues, PRs, plans, specs, and discussions so layout regions, panes, sheets, and cards are unambiguous.

> **Source of truth in code & specs:** `apps/desktop/src/renderer/App.tsx`, `specs/workspace-layout.feature.md`, `specs/tabs.feature.md`, `specs/seo-sidebar.spec.ts`, `specs/account-settings.spec.ts`, `specs/devtools.spec.ts`, `specs/browser-menu.feature.md`, and `specs/design-tokens.spec.ts` (`SIGNAL_SURFACES`).

---

## 1. Visual Map — Desktop Shell

```text
┌────────────────────────────────────────────────────────────────────────────┐
│ Chrome Row (doubles as titlebar & window drag region on macOS / Windows)   │
│  [SEO Projects ‹ › ↻]   [Render Control | Badge | Address Input]    [AI] │
├────────────────────────────────────────────────────────────────────────────┤
│ Floating View (over the page, when needed): Permission · Find              │
├─────┬─────────────┬──────────────────────────────────────────┬─────────────┤
│ SEO │  SEO Sheet  │ Page Sheet                               │ Agent Panel │
│Rail │ (resizable, │ ┌─ Page Header: [Tab Strip] [+] ───────┐ │ (on-demand, │
│     │ collapsible)│ │  (swaps to Custom Render Field)      │ │  resizable) │
│     │             │ ├─ Page Frame  │ │             │
│     │             │ │  ├─ Render Notes Row (when open)     │ │             │
│     │             │ │  └─ Page Column                      │ │             │
│     │             │ │      ├─ Top Band: Command Palette /  │ │             │
│     │             │ │      │   Projects Capture Run        │ │             │
│     │             │ │      ├─ Page-Column Sheet (if open)  │ │             │
│     │             │ │      └─ Page Card (WebContentsView   │ │             │
│     │             │ │         or Start / Error / Crash)    │ │             │
│     │             │ └──────────────────────────────────────┘ │             │
├─────┴─────────────┴──────────────────────────────────────────┴─────────────┤
│ SEO Devtools Drawer (resizable bottom band under the workspace stack)      │
├────────────────────────────────────────────────────────────────────────────┤
│ Status Bar  [Page audit][Security] [Render Chip]   [Devtools][Zoom][Help]   │
└────────────────────────────────────────────────────────────────────────────┘
```

### Inside the Page Sheet (Vertical Stacking Rules)

```text
Page Sheet (--r-lg, --bg-sheet)
├── Page Header
│   ├── Normal mode: Tab Strip (+ Location / Profile badges) + New Tab (+)
│   └── Custom mode: Custom Render Field (replaces header while editing UA / location)
└── Page Frame (--r-md, --bg-surface)
    ├── Render Notes Row (optional band; shrinks Page Column below)
    └── Page Column
        ├── Page-Column Band (Command Palette or Projects Capture Run Band; shrinks Page Card)
        ├── Page-Column Sheet (mutually exclusive; replaces Page Card at full height)
        └── Page Card (.page-area; main lays active tab's WebContentsView over this exact box)
```

---

## 2. Core Container Primitives

| Canonical Term | Definition | Corner / Elevation | Primary File(s) |
|---|---|---|---|
| **Chrome Row** | The single top toolbar (`--h-chrome`) holding navigation controls, the Address Bar, the right-side Toggle Group, and the Loading Line. Doubles as the OS titlebar/drag strip on macOS and Windows. | Flat on `--bg-window` | `apps/desktop/src/renderer/components/ChromeRow.tsx` |
| **Floating View** | The one small native view that floats over the Page Card, at most one per window, for the **Permission Prompt Bar** and the **Find Bar** only. Its own hardened WebContents and page; main decides where it is. | `--r-md`, edge inside, no shadow | `apps/desktop/src/main/browser/floating-view.ts`, `apps/desktop/src/renderer/floating/`, `specs/floating-view.feature.md` |
| **Workspace** | The horizontal row of floating **Workspace Sheets** sitting on `--bg-window`, separated by `WORKSPACE_GAP`: **SEO Rail**, **SEO Sheet**, **Page Sheet**, and **Agent Panel**. | `--bg-window` canvas | `specs/workspace-layout.feature.md` |
| **Workspace Sheet** | Any top-level rounded container in the Workspace row (**SEO Rail**, **SEO Sheet**, **Page Sheet**, **Agent Panel**). | `--r-lg`, `--e-sheet` | `specs/workspace-layout.feature.md` |
| **Page Sheet** | The center Workspace Sheet containing the **Page Header** and **Page Frame**. | `--r-lg`, `--bg-sheet` | `apps/desktop/src/renderer/App.tsx`, `PageHeader.tsx` |
| **Page Frame** | The `--bg-surface` surface inside the Page Sheet; holds the **Render Notes Row** and the **Page Column**. | `--r-md`, `--page-edge` | `specs/workspace-layout.feature.md` |
| **Page Card** (`.page-area`) | The rectangle inside the Page Column over which main positions the active tab’s native `WebContentsView` (clipped to `--r-md`), or where frost draws a **Page Fallback**. | `--r-md`, `--bg-surface` | `apps/desktop/src/renderer/components/PagePanels.tsx` |
| **Page-Column Band** | A surface that shares vertical height *above* the Page Card (shrinking the native view rather than overlaying it): **Command Palette**, **Render Notes Row**, **Projects Capture Run Band**. | Inside Page Frame | `CommandPalette.tsx`, `RenderControl.tsx`, `Projects.tsx` |
| **Page-Column Sheet** | A full-height view that replaces the Page Card inside the Page Column (one open at a time): History, Projects, Screenshot Editor, App Settings, Site Crawl, AI Answers, and the Help sheets. | `--r-md`, no ring | `apps/desktop/src/renderer/App.tsx` |
| **Drawer** | The resizable horizontal band docked beneath the entire Workspace stack (**SEO Devtools Drawer**). | `--r-lg`, `--e-sheet` | `apps/desktop/src/renderer/components/devtools/DevtoolsDrawer.tsx` |
| **Status Bar** | The bottom footer row of grouped pills: the page's audit result and security (or a status/notice text in their place), a clickable **Render Chip**, the SEO Devtools switch, page zoom, **Feedback** and main-process connection state. | Flat on `--bg-window`, `--bg-sheet` pills | `apps/desktop/src/renderer/components/StatusBar.tsx` |

---

## 3. Complete Surface Inventory by Layer

### Layer 1 — Window Chrome & Transient Surfaces

| Surface | Role & Contents | File(s) / Spec |
|---|---|---|
| **Navigation Group** | SEO Sheet toggle and Projects, then Back, Forward and Reload / Stop: two groups at the leading end of the Chrome Row, reaching to where the page starts. | `ChromeRow.tsx` · `tabs.feature.md` |
| **Address Bar** | Leading **Render Control**, security badge (lock / "Not secure" / search), URL/search input, and the page's audit result (opens Overview). | `AddressBar.tsx` · `browser-chrome.feature.md` |
| **Render Control** | Leading button inside the Address Bar that opens the native **Render Popup Menu** for per-tab profiles and overrides. | `RenderControl.tsx` · `render-profile.feature.md` |
| **Toggle Group** | Right-end Chrome Row controls (`.chrome-tools`): Agent Panel toggle with status/approval badge. | `ChromeRow.tsx`, `AgentToggle.tsx` |
| **Loading Line** | Indeterminate/active progress bar along the bottom edge of the Chrome Row. | `ChromeRow.tsx` |
| **Permission Prompt Bar** | Card in the **Floating View** under the Address Bar asking per-origin Allow / Block / Not now for notifications, geolocation, camera/mic, or clipboard-read, each with how long it lasts. | `floating/PermissionCard.tsx` · `permissions.feature.md` |
| **Find Bar** | Panel in the **Floating View** at the page's top right corner for active-tab in-page search (`Mod+F`, next/prev, match count, the sentence around each match, whether the words are in the title, description or headings). | `floating/FindPanel.tsx` · `browser-polish.feature.md` |
| **Status Bar** | Page audit result (opens Overview, runs the audit again) and security, or a status / ephemeral notice; the **Render Chip** (what the tab changes, named or counted; toggles the Render Notes Row), SEO Devtools switch, zoom steps, **Feedback**, and main-process Connection indicator. | `StatusBar.tsx` · `browser-chrome.feature.md` |
| **Fullscreen Notice** | Floating Esc hint rendered over HTML fullscreen pages. | `FullscreenNotice.tsx` · `permissions.feature.md` |

---

### Layer 2 — Workspace Docks

#### Left Dock: SEO Sidebar (`SeoSidebar.tsx` · `specs/seo-sidebar.spec.ts`)
- **SEO Rail**: Persistent vertical list of the panels, each with its icon, name and status (`pass` / `warn` / `error`), in groups by kind. A toggle in its foot, after App Settings, folds it to a 48px icon strip with hover tooltips; it folds by itself in a window too narrow for the names. It has pin/unpin controls, and the **More Panels** popover menu (whose dot reflects the worst status among unpinned panels).
- **Update Notice**: Compact pop-up beside the SEO Rail button above App Settings. It shows both versions, a three-step track (download, check, then restart or show the file) with the size, progress or failure on its step, the action for the current step, and Release notes, which opens About frost. With a live Page Card flush against the SEO Rail, the labelled Update button opens the SEO Sheet for the pop-up (`UpdateNotice.tsx`, `update-client.feature.md`).
- **SEO Sheet**: Collapsible, resizable pane beside the rail hosting **16 SEO Panels** (in rail order):

| # | SEO Panel | Rail Dot? | Key Sub-Surfaces & Embedded Cards | File(s) |
|---|---|---|---|---|
| 1 | **Overview** | Yes | Score line and check-area **Result Strip**, **AI Readiness Row**, Findings (the worst one open on its fix), Checks by Category, Search Preview, **Audit Profile Note**, **Page Type Card** (titled "Page"), **AI Judgment Card** | `seo/Overview.tsx`, `seo/AiChecksCard.tsx`, `seo/AuditProfileNote.tsx` |
| 2 | **On-Page** | Yes | One **Sheet Card** of six one-line sections: Search appearance (title and description, with the words mobile drops), Headings (whole outline, highlight toggle), URL and indexing, Content, Links and Images totals | `seo/OnPage.tsx` |
| 3 | **Content** | Yes | Four views: **Snippet Editor** (previews, width rulers, drafts, Preview options), Target Query checklist with **Content GSC Targets**, phrases (n-grams), readability; the **AI Quality Row** and notes under each | `seo/Content.tsx`, `seo/SnippetEditor.tsx`, `seo/ContentGscTargets.tsx` |
| 4 | **Links** | Yes | Link counts, type/rel/text filters, CSV export, link highlights, on-request **Link Checks** | `seo/Links.tsx`, `seo/LinkChecks.tsx` |
| 5 | **Images** | Yes | Thumbnails, image preview dialog, alt/dimension/file-size/lazy audit list, filters, CSV export, lazy-image highlight | `seo/Images.tsx` |
| 6 | **Social** | Yes | Open Graph & Twitter card image previews and tag tables | `seo/Social.tsx` |
| 7 | **Schema** | Yes | JSON-LD / Microdata / RDFa Lite cards, Tree/Raw views, Copy JSON-LD | `seo/Schema.tsx` |
| 8 | **Indexability** | Yes | Combined verdict, HTTP response/headers, robots directives, canonical, robots.txt, hreflang, **Sitemap Checks**, return-link checks | `seo/Indexability.tsx`, `seo/SitemapChecks.tsx` |
| 9 | **Page Speed** | Yes | Core Web Vitals (Live / At audit time), navigation timing, request/host breakdown, DOM size, Re-measure | `seo/Speed.tsx` |
| 10 | **Compliance** | Yes | Security verdict, mixed content, security header table, on-demand `axe-core` accessibility check | `seo/Compliance.tsx` |
| 11 | **JavaScript** | Yes | Served HTML vs. rendered DOM field-by-field diff and verdict | `seo/JavaScript.tsx` |
| 12 | **SERP** | No | SERP composition, domain ownership, feature outlines toggle, **SERP Param Editor**, **SERP Preview Variants** | `seo/Serp.tsx`, `seo/SerpEditor.tsx`, `seo/SerpPreviewVariants.tsx` |
| 13 | **Visibility** | No | **AI Readiness** section (score ring, checks, assistants), crawler visibility probe comparison, on-device query intent classifier | `seo/Visibility.tsx`, `seo/AiReadiness.tsx` |
| 14 | **Search Console** | No | Page/site GSC performance chart, **GSC Calendar** date picker, country/device filters, **URL Inspection Card** | `seo/GscPanel.tsx`, `seo/GscCalendar.tsx`, `seo/GscInspectionCard.tsx` |
| 15 | **Changes** | No | Immutable page capture history, region-tagged diffs, **Screenshots** list & capture controls | `changes/Changes.tsx`, `changes/Screenshots.tsx` |
| 16 | **Inspector** | No | Read-only DOM tree, element picker trigger, DOM search, rendered vs. served source views | `changes/Inspector.tsx` |

#### Right Dock: Agent Panel (`components/agent/AgentPanel.tsx` · `specs/agent-panel.feature.md`)
Open the Agent Panel on demand and resize it with its leading separator. If the Workspace
cannot fit both docks, opening one folds the other. The folded dock keeps its draft or
filter and stays out of the tab order. Closing the visible dock restores the folded one.
See [Switching docks on a narrow Workspace](../../specs/workspace-layout.feature.md#switching-docks-on-a-narrow-workspace).

| Sub-Surface | Role & Contents | File(s) |
|---|---|---|
| **Agent Header** | View title, active chat heading, New Chat, Chats toggle, Agent Settings toggle, Collapse button. | `AgentPanel.tsx` |
| **Chat View** *(default)* | Selected program or lab logo above the starter prompts, message thread, **Jump to latest**, tool activity cards (**Agent Tool Cards**), and A2UI **Agent Result Cards** (`show_surface`, rendered via shadcn/AI Elements). | `AgentChat.tsx`, `AgentToolCard.tsx`, `AgentSurface.tsx` |
| **Chats View** | Search, rename, switch, and archive local chat history. | `AgentChatList.tsx` |
| **Agent Settings View** | Route and model selectors with separate logos (`specs/agent-model-logos.feature.md`), Reasoning level, chat retention, MCP server presets/connections, links to Site Grants & Skills. Routes include Anthropic/OpenAI keys, AI Gateway, the ChatGPT plan and three installed programs. For Claude Code, Antigravity and Pi a **Local program** section replaces the keys (`specs/agent-cli-panel.feature.md`). | `AgentSettings.tsx`, `AgentLogo.tsx`, `AgentMcp.tsx` |
| **Site Grants View** | Per-origin standing permissions and read-tool switch. | `AgentGrants.tsx` |
| **Skills View** | Built-in and imported SEO skills library, search, toggle, export/import, editor. | `AgentSkills.tsx` |
| **Approval Card** | Persistent footer gate showing one pending tool/action confirmation at a time (oldest first). | `AgentApprovalCard.tsx` |
| **ChatGPT Composer Bar** | Route-specific status/controls above the composer when using the ChatGPT plan route. | `AgentChatgpt.tsx` |
| **Agent Composer** | Prompt textarea, skill picker, Model menu with lab logos, Effort menu, attached tabs (up to 3), send/stop, and **Context Meter**. Its message box carries the **Seasonal Scenery**: a small scene for the season that stands on the box, with an off switch in App Settings › Appearance (`specs/agent-scenery.feature.md`). | `AgentComposer.tsx`, `AgentMenus.tsx`, `AgentLogo.tsx`, `AgentContextMeter.tsx`, `scenery/ComposerScenery.tsx` |

---

### Layer 3 — Center: Page Sheet, Bands, Page-Column Sheets & Page Fallbacks

#### Page Header & Frame Controls
- **Tab Strip** (`TabStrip.tsx`): Rounded tabs with favicon, loading spinner, profile indicator, **Location Badge** (`location.css`), last audit result, and close button, on one shared track, followed by the **New Tab** (`+`) button.
- **Custom Render Field** (`RenderControl.tsx` inside `PageHeader.tsx`): Temporarily replaces the Tab Strip inside the Page Header while entering a custom User Agent or geolocation (the latter with a position grid and city chips).
- **Render Notes Row** (`RenderControl.tsx` inside `.page-frame`): Contextual band under the frame lip with a cell per active render change, its full notes under **Limits and exceptions**, and Reload to apply.

#### Page-Column Bands *(shrink the Page Card vertically)*
- **Command Palette** (`CommandPalette.tsx` · `command-palette.feature.md`): `Mod+K` fuzzy launcher for actions, panel jumps, audit copies, and **Open in** external tools, with a preview pane saying what the selected command does.
- **Projects Capture Run Band** (`Projects.tsx` `[data-running]`): Compact top bar shown while a Projects capture run navigates the visible tab.

#### Page-Column Sheets *(mutually exclusive; replace the Page Card)*

| Page-Column Sheet | Internal Structure / Views | File(s) |
|---|---|---|
| **History Sheet** | Search local visits, move between the field and results with the arrow keys and open the selected visit. | `HistoryView.tsx` |
| **Projects Sheet** | Project list (favorites, sort, Unfiled) + selected project tabs: **Overview**, **Rankings**, **Compare**, **Project Settings**; **Bulk Add** opens in Overview and **Retention** is part of Project Settings. | `changes/Projects.tsx`, `ProjectOverview.tsx`, `Rankings.tsx`, `Compare.tsx`, `ProjectSettings.tsx`, `BulkAdd.tsx`, `Retention.tsx` |
| **Screenshot Editor Sheet** | Annotation (arrows, boxes, text) and crop editor for captured screenshots, saved as a copy. | `changes/ScreenshotEditor.tsx` |
| **App Settings Sheet** | Scroll-spied section list in three groups + 8 sections: General (**Account**, **Appearance**, **History**), Privacy (**Telemetry**, **AI checks**), Search data (**Search Console**, **Data sources**, **Locations**) (unconfigured optional sections omitted). | `settings-view.tsx` + `settings-*.tsx` · `account-settings.spec.ts` |
| **Site Crawl Sheet** | One-line start form with its options, one live-polled run at a time (its result, then **Site Pages** or **Site Structure**), rule-set and retention notes (uses `HelpSheetFrame`; gated behind legal review). | `crawl/CrawlSheet.tsx`, `SitePages.tsx`, `SiteStructure.tsx` |
| **AI Answers Sheet** | Saved answers as a table of who gets cited (watched domain marked), each opening in place; ask form at the foot; engine/retention settings as a second view (uses `HelpSheetFrame`; gated behind legal review). | `ai-answers/AiAnswers.tsx`, `AiAnswer.tsx` |
| **Help: Explore frost** | Interactive local sample audit, also available from the Start View. | `Explore.tsx` |
| **Help: Keyboard Shortcuts** | Categorized shortcut reference with a filter in its header (`HelpSheetFrame`). | `ShortcutsView.tsx` |
| **Help: About frost** | Runtime versions (and a way to copy them), what is in this version, update status, automatic checks and actions for the current release, and the ways to Export Diagnostics and Feedback. | `AboutView.tsx` |
| **Help: What’s New** | Release timeline with the latest highlights and expandable Changelog entries (`HelpSheetFrame`). | `WhatsNewView.tsx` |
| **Help: Feedback** | Draft general feedback, a bug report or a feature request and review it before opening a public GitHub issue form (`HelpSheetFrame`). | `FeedbackView.tsx` · `feedback.feature.md` |
| **Help: Export Diagnostics** | Scrubbed local diagnostics preview & manual save (`HelpSheetFrame`). | `DiagnosticsView.tsx` |

#### Page Card Contents (`.page-area` · `PagePanels.tsx`)
- **Live Web View**: Main-process `WebContentsView` matching `.page-area` bounds, with optional **Render Device Outline** (`RenderProfile.tsx`) when a device preset scales the viewport.
- **Page Fallbacks** *(shown instead of a live web view)*:
  - **Start View** (New-Tab view): frost mark/wordmark, **Start Search**, shortcuts to Projects, Site Crawl, AI Answers and History, and either **Jump Back In** tiles by site or an optional invitation to **Explore frost** (`StartView.tsx`).
  - **Error View** (`ErrorPanel` in `PagePanels.tsx`): Load failures with a three-step path (address, connection, page) marking where the request stopped when the error code proves it, a text for that code, and Try Again / Edit Address / Go Back (a certificate error offers no Edit Address).
  - **Crash View** (`CrashPanel` in `PagePanels.tsx`): Crashed tab renderer recovery on the same path, with Reload.

---

### Layer 4 — Bottom Dock: SEO Devtools Drawer

| Surface | Tabs / Contents | File(s) / Spec |
|---|---|---|
| **SEO Devtools Drawer** | Read-only resizable bottom band (`Mod+Shift+D`) with 5 **Devtools Tabs**: **Network** (HAR/CSV export), **Redirects**, **Console**, **Storage** (cookies + local/session storage with per-item Reveal), and **Issues**. | `devtools/DevtoolsDrawer.tsx` + `*Panel.tsx` · `specs/devtools.spec.ts` |

The drawer temporarily gives an open sheet or conversation more height when needed.
It restores the preferred height when space permits. In **Network**, press Down in
Filter requests to enter the list. Enter opens request details, Tab moves into them
and Escape returns to the selected request.

---

### Layer 5 — In-Page Overlays (Injected into Browsed Content)

| Overlay | Purpose | File(s) |
|---|---|---|
| **SEO Highlights** | In-page outlines for headings, internal/external/broken links, lazy images, keyphrase matches, or highlight-all. | `apps/desktop/src/main/seo/highlights.ts`, `highlight.ts` |
| **SERP Feature Outlines** | Bounding outlines drawn over detected SERP features on Google, Bing, or DuckDuckGo. | `apps/desktop/src/main/serp/outline.ts` |
| **Inspector Element Picker** | Interactive hover/selection highlight driven by the Inspector panel. | `apps/desktop/src/main/changes/` / `Inspector.tsx` |

---

### Layer 6 — Native OS & External Surfaces

| Surface | Role | File(s) |
|---|---|---|
| **Application Menu** | Native OS menu bar (File, Edit, View, History, Tab, **Browser**, Window/Help). The **Browser Menu** stays live-synced with the active tab’s render profile and overrides. | `apps/desktop/src/main/menu.ts`, `browser-menu.ts`, `help/menu.ts` |
| **Render Popup Menu** | Native popup anchored to the Address Bar’s Render Control, built fresh from the same model as the Browser Menu (with inline current-value labels). | `apps/desktop/src/main/browser/render-menu.ts` |
| **Page Context Menu** | Native right-click menu on web pages (nav, link/image actions, clipboard, search selection, *Copy SEO Data*). | `apps/desktop/src/main/browser/context-menu.ts` |
| **Main-Process Dialogs** | Native OS confirmation and save dialogs (Clear Browsing Data, purges, CSV/HAR/diagnostics/chat exports). | Main-process handlers |
| **Account Backend Web Surface** | System-browser HTML sign-in flow (`/desktop/authorize`) for PKCE desktop sign-in, plus the backend admin CLI. | `apps/backend/README.md` |

---

## 4. Naming Rules & Disambiguation

Use these distinctions whenever a term is overloaded in the codebase:

1. **“Surface” (3 meanings):**
   - **Application surface** — any UI region/view in this document.
   - **Signal surface** — a CSS/token audit boundary listed in `SIGNAL_SURFACES` (`specs/design-tokens.spec.ts`).
   - **Agent Result Card** — an A2UI card rendered in the Agent Chat view via `show_surface` / `AgentSurface.tsx` (reserve `surface` strictly for the A2UI protocol layer).
2. **“Sheet” (2 nesting levels):**
   - **Workspace Sheet** — an outer `--r-lg` floating container in the Workspace row (*SEO Sheet*, *Page Sheet*, *Agent Panel*, *SEO Rail*).
   - **Page-Column Sheet** — a full-height `--r-md` view inside the Page Column that replaces the Page Card (*History*, *Projects*, *Screenshot Editor*, *App Settings*, *Site Crawl*, *AI Answers*, *Help*).
   - *(Contrast with **Band**, which shares height above the Page Card rather than replacing it.)*
3. **“Panel” (avoid unqualified use):**
   - **SEO Panel** — one of the 16 panels in the SEO Sidebar.
   - **Agent Panel** — the right-docked AI agent Workspace Sheet.
   - **Page Fallbacks (Error View / Crash View)** — avoid calling them “panels” in prose even though the internal React components are `ErrorPanel` / `CrashPanel`.
   - **Devtools Tab** — one of the 5 views inside the SEO Devtools Drawer.
4. **“Settings” (3 distinct scopes — always qualify):**
   - **App Settings** — the Page-Column Sheet (`Mod+,` / SEO Rail gear; 8 sections).
   - **Agent Settings** — the internal view inside the Agent Panel (model routes, including installed programs, reasoning, retention, MCP).
   - **Project Settings** — the tab inside the Projects Sheet (site, competitors, cadence, what to keep, Delete project).
5. **“Page Card” vs. “Page Type Card”:**
   - **Page Card** — `.page-area` inside the Page Frame (holds the native `WebContentsView` or Page Fallback).
   - **Page Type Card** — the card titled “Page” inside the **Overview** SEO Panel (on-device page type + target query intent).
6. **Docking sides (authoritative):**
   - **SEO Sidebar** docks on the **left** (SEO Rail at the left window edge, then SEO Sheet).
   - **Agent Panel** docks on the **right** (summoned on demand).
   - *(Any older doc or comment saying the SEO sidebar docks on the right is stale.)*
