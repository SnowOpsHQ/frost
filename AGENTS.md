# frost: repository context for agents

## Application surface vocabulary

Use the surface names in [`docs/ui-reference/SURFACES.md`](docs/ui-reference/SURFACES.md) when you discuss UI layout, write specs or plans, or name components, PRs and docs, so that everyone means the same region. Read it before naming or changing a surface: it holds the visual map, every surface with its files and specs, and the naming rules. The main names:

- **Workspace, left to right:** **SEO Rail**, **SEO Sheet** (left dock, collapsible and resizable), **Page Sheet** (center), **Agent Panel** (right dock, on demand, resizable). The **SEO Devtools Drawer** is a bottom band under the Workspace.
- **Window chrome:** the **Chrome Row** holds the Navigation Group, the **Address Bar** with its leading **Render Control**, the Toggle Group and the Loading Line. The **Floating View** (Permission Prompt Bar, Find Bar) is the only view that may float over the page. The **Update Notice** opens beside the **SEO Rail**, above App Settings.
- **Page Sheet:** the **Page Header** (Tab Strip and New Tab, or the **Custom Render Field**) sits over the **Page Frame** (an optional **Render Notes Row**, then the **Page Column**).
- **Page Column:**
  - **Page-Column Bands** shrink the Page Card vertically: Command Palette, Projects Capture Run Band.
  - **Page-Column Sheets** replace the Page Card, one at a time: History, Projects, Screenshot Editor, **App Settings**, Site Crawl, AI Answers and the Help sheets.
  - The **Page Card** (`.page-area`) holds the active tab's native `WebContentsView`, or a **Page Fallback** (Start View, Error View, Crash View).

Terms that are easy to confuse:

- **Settings** always takes a qualifier: **App Settings** (Page-Column Sheet), **Agent Settings** (view in the Agent Panel) or **Project Settings** (tab in the Projects Sheet).
- A **Workspace Sheet** is an outer `--r-lg` container. A **Page-Column Sheet** is an `--r-md` view that replaces the page. A **Band** is a strip that shares the page's height.
- A2UI cards in the agent's Chat View are **Agent Result Cards** in product and UX prose. `surface` on its own is the A2UI `show_surface` protocol layer, and a **Signal surface** is an entry in `SIGNAL_SURFACES` (`specs/design-tokens.spec.ts`).
- The **Page Card** (`.page-area`) is not Overview's **Page Type Card** (titled "Page").

## Engineering rules

Follow [`CONTRIBUTING.md`](CONTRIBUTING.md): it has the full rules, the checks CI enforces and how to run them. The rules that shape most changes:

1. **Clean-room build:** Work only from the written specs and docs in `docs/` and `specs/`. Never copy third-party product code, CSS or assets. The only exceptions are the explicitly approved vendored open-source sources listed in `VENDORED_SOURCES` (`apps/desktop/third-party-notices.ts`).
2. **Spec first, then TDD:** Create or update the spec in `specs/`, write a failing named test that cites it, then write the minimal code that passes.
3. **Security and CSP:**
   - Set `sandbox`, `contextIsolation` and `webSecurity` explicitly to `true`.
   - Send all IPC through `packages/ipc-contract`, typed and guarded by `enforceSender`.
   - Load app pages from the `app://` scheme only.
   - Keep the strict CSP and Trusted Types intact: no Zod in renderer bundles and no inline `style=`. Render page-derived content as inert React text, always.
4. **Design tokens:** Declare every `:root` token in `apps/desktop/src/renderer/tokens.css` and nowhere else (`specs/design-tokens.feature.md`).

## Desktop releases

For every new frost release, publish the verified GitHub Release and update the website downloads unless the user explicitly requests a draft or a local build only. Follow the [desktop release steps](apps/desktop/README.md#releasing-from-github-actions). Keep prereleases marked as such. After publication, follow the [website release steps](website/README.md#update-a-download) through deployment and verify the live links.

Agents may approve the protected **macos-release** signing deployment themselves once all of these hold for the exact tagged commit:

- It is on `main`, and every pull request in the release was reviewed and has no open findings.
- **CI passed** is green on the tag's run.
- You have reviewed the tag, commit, workflow and signing code as the release steps describe.

If any of them fails or can't be confirmed, leave the deployment waiting and tell the user what is missing.
