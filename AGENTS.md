# frost — Repository Context for Agents

Read this file before designing, naming, or modifying UI surfaces, specs, or code in this repository.

## Canonical Application Surface Vocabulary

**Always use the canonical surface names defined in [`docs/ui-reference/SURFACES.md`](docs/ui-reference/SURFACES.md)** when discussing UI layout, writing specs/plans, or naming components, PRs, and docs.

Quick reference (see [`docs/ui-reference/SURFACES.md`](docs/ui-reference/SURFACES.md) for the full visual map and complete 6-layer inventory):

- **Left → Right Workspace layout:** **SEO Rail** → **SEO Sheet** *(left dock, collapsible/resizable)* → **Page Sheet** *(center)* → **Agent Panel** *(right dock, on-demand/resizable)*, with the **SEO Devtools Drawer** as a bottom band under the Workspace stack. *(Older notes saying the SEO sidebar docks on the right are stale.)*
- **Top Chrome & Bands:** **Chrome Row** (Navigation Group, **Address Bar** with leading **Render Control**, right-side Toggle Group, Loading Line) + the transient **Floating View** over the page (Permission Prompt Bar, Find Bar; the only view that may float over it). The **Update Notice** opens beside the **SEO Rail** above App Settings.
- **Inside the Page Sheet:** **Page Header** (Tab Strip + New Tab, or **Custom Render Field**) over **Page Frame** (optional **Render Notes Row** + **Page Column**).
- **Inside the Page Column:**
  - **Page-Column Bands** *(shrink the Page Card vertically)*: Command Palette, Projects Capture Run Band.
  - **Page-Column Sheets** *(mutually exclusive; replace the Page Card)*: History, Projects, Screenshot Editor, **App Settings**, Site Crawl, AI Answers, and the Help sheets (Keyboard Shortcuts, What’s New, Export Diagnostics).
  - **Page Card** (`.page-area`): active tab’s native `WebContentsView` (plus optional Render Device Outline) or **Page Fallbacks** (Start View, Error View, Crash View).
- **Disambiguation rules:**
  - Qualify **Settings**: **App Settings** (Page-Column Sheet) vs. **Agent Settings** (view in Agent Panel) vs. **Project Settings** (tab in Projects Sheet).
  - Distinguish **Workspace Sheet** (`--r-lg` outer container) from **Page-Column Sheet** (`--r-md` page-replacing view) and **Band** (height-sharing strip).
  - Call A2UI cards in the Agent Chat view **Agent Result Cards** in product/UX prose (reserving `surface` for the A2UI `show_surface` protocol layer, and **Signal surface** for `SIGNAL_SURFACES` in `specs/design-tokens.spec.ts`).
  - Distinguish **Page Card** (`.page-area`) from Overview’s **Page Type Card** (titled "Page").

## Engineering Rules

Follow [`CONTRIBUTING.md`](CONTRIBUTING.md):

1. **Clean-room build:** Work only from written specs and docs in `docs/` and `specs/`. Never copy third-party product code, CSS, or assets (only explicitly approved vendored open-source sources listed in `apps/desktop/third-party-notices.ts`).
2. **Spec-first + TDD:** Update/create the spec in `specs/` first, write a failing named test citing the spec, then implement the minimal passing code.
3. **Security & CSP invariants:** `sandbox`, `contextIsolation`, and `webSecurity` explicitly `true`; typed sender-guarded IPC via `packages/ipc-contract` (`enforceSender`); `app://` scheme only; strict CSP / Trusted Types (no Zod in renderer bundles, no inline `style=`, page-derived content always inert React text).
4. **Design tokens:** All `:root` tokens live exclusively in `apps/desktop/src/renderer/tokens.css` (`specs/design-tokens.feature.md`).

## Desktop releases

For every new frost release, publish the verified GitHub Release and update the website downloads unless the user explicitly requests a draft or a local build only. Follow the [desktop release steps](apps/desktop/README.md#releasing-from-github-actions), including protected signing approval. Keep prereleases marked as such. After publication, follow the [website release steps](website/README.md#update-a-download) through deployment and verify the live links.
