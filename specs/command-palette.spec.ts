/**
 * The command palette (Phase 2.5 Task 4; acceptance: `command-palette.feature.md`). Plain values
 * with no Zod, so the chrome renderer can import them (Zod's eval probe trips the app's strict
 * Trusted Types CSP). The `seo.copyValue` / `browser.pageCommand` input schemas are in
 * `command-palette.schema.ts`.
 *
 * ## Registration API (for other features)
 * The palette searches one **action registry** (`apps/desktop/src/renderer/palette/registry.ts`).
 * A feature adds its own actions with one call in its own file, at module load:
 *
 * ```ts
 * import { registerPaletteActions } from '../palette/registry';
 * registerPaletteActions({
 *   id: 'render.reset',                       // PALETTE_ACTION_ID_PATTERN, unique, stable (recents keep it)
 *   label: 'Reset the render profile',        // frost's own words, never page text
 *   group: 'page',                            // a PALETTE_GROUPS id
 *   description: 'Turns off this tab’s render profile.', // what running it does; required, true on every platform and in every state it is offered in
 *   keywords: ['emulation', 'device'],        // extra words the search matches
 *   available: (ctx) => ctx.tab?.url !== '',  // from ctx (tab / state / audit / sidebarOpen); other inputs: see below
 *   run: (ctx) => actions.clearRenderProfile(ctx.tab!.id).then(() => 'Render profile reset'),
 * });
 * ```
 *
 * `registerPaletteActions` takes any number of actions, or functions `(ctx) => actions[]` for
 * actions that depend on the state (e.g. one per JSON-LD block), and answers a function that
 * unregisters them. Handlers call existing tRPC procedures (the chrome's `actions` in `ipc.ts`) or
 * chrome-side commands (`ctx.chrome`); a string they resolve is shown briefly as a status line. A new
 * group is one more entry in `PALETTE_GROUPS`. A predicate or handler that throws never breaks the
 * palette: that action is left out, or reports `PALETTE_FAILED_MESSAGE`.
 *
 * `available` is asked again whenever `ctx` changes, but an input outside `ctx` (a store main answers,
 * such as the account or Search Console state) changes without it. A feature whose availability reads
 * such an input calls `watchPaletteInputs(start)` (`palette/registry.ts`): `start(invalidate)` runs only
 * while the palette is open, subscribes to the input and calls `invalidate()` when it changes, and
 * must return its stop. That is how an open palette resolves its list again (see `settings-palette.ts`,
 * `watchSettingsAvailability`); without it the list stays as it was when the palette opened.
 */
import { PAGE_CHANGED_MESSAGE } from './page-ref.spec';
import type { SeoPanelId } from './seo-sidebar.spec';

/**
 * Opening: `Mod+K` (Cmd on macOS, Ctrl elsewhere). It is `RESERVED_TAB_SHORTCUTS['command-palette']`
 * (`tabs.spec.ts`): taken from every tab's and the chrome's `before-input-event` and consumed, so a
 * page can neither see nor block it, and the View menu's item (`COMMAND_PALETTE_MENU_ID`) has it as
 * its accelerator. Main bumps `BrowserState.commandPalette.seq`; the chrome opens the palette whenever
 * that changes, or closes it if it is open. A key held down toggles once: auto-repeated key-downs
 * (`input.isAutoRepeat`) are consumed and ignored. While the active tab is in HTML fullscreen (its
 * view covers the whole window) the shortcut is consumed and nothing opens; and when the active tab
 * enters HTML fullscreen while the palette is open, the palette closes without restoring focus (the
 * chrome is hidden behind the page).
 */
export const COMMAND_PALETTE_SHORTCUT = 'Mod+K' as const;
export const COMMAND_PALETTE_MENU_ID = 'command-palette' as const;
export const COMMAND_PALETTE_MENU_LABEL = 'Command Palette…' as const;

/**
 * Where keyboard focus was when the palette was asked for (`BrowserState.commandPalette.returnFocus`):
 * `page` when the active tab's page, or the floating view over it, had it, else `chrome`. Closing the palette without running a
 * command that moves focus itself puts it back there: `page` through `browser.focusPage`, `chrome`
 * on the element that had it.
 */
export const PALETTE_RETURN_FOCUS = ['page', 'chrome'] as const;
export type PaletteReturnFocus = (typeof PALETTE_RETURN_FOCUS)[number];

/**
 * Not covered by the page. Tab views are native `WebContentsView`s drawn above the chrome's DOM, so
 * a DOM overlay would be hidden behind the page. The palette instead takes a band of the page area
 * itself: while it is open it is a sheet `PALETTE_SHEET_HEIGHT` CSS px high (less in a short
 * window, so at least `PALETTE_PAGE_MIN_VISIBLE` px of the page stays in view) at the top of the
 * page column, and the page area below it shrinks. The chrome reports the smaller page area through
 * the existing `browser.setPageBounds` (as the SEO sidebar does sideways), so main lays the view
 * out below the sheet: no second view, no page capture, no z-order trick. Its height is fixed while
 * it is open, so typing never resizes the page. It is never shorter than `PALETTE_SHEET_MIN_HEIGHT`
 * (the page then keeps less than `PALETTE_PAGE_MIN_VISIBLE`); in a page column shorter than that
 * the palette does not open (it would be cut off) and says so in the status line
 * (`PALETTE_TOO_SHORT_MESSAGE`). The column is measured by its content box (its height less its
 * block padding: the page sheet's inset at its foot), which is what the sheet's CSS `100%` resolves
 * against. While open the palette watches the column, and closes with the same message when it stops
 * fitting (a band or the DevTools drawer can shrink it under an open palette); focus goes back where
 * it was, as on Esc. Keep these equal to `tokens.css` (a unit test reads it).
 */
export const PALETTE_SHEET_HEIGHT = 404;
export const PALETTE_PAGE_MIN_VISIBLE = 96;
export const PALETTE_SHEET_MIN_HEIGHT = 180;
export const PALETTE_TOO_SHORT_MESSAGE = 'The window is too short for the command palette' as const;

/**
 * The preview pane beside the list: what the selected command does, before it runs. Every action has a
 * `description` (`PALETTE_DESCRIPTION_MAX_CHARS`); one that changes a value may show it now and after
 * (zoom, on `ZOOM_FACTORS`), and a copy the text it would put on the clipboard: its first
 * `PALETTE_PREVIEW_MAX_LINES` lines and `PALETTE_PREVIEW_MAX_CHARS` characters, `PALETTE_PREVIEW_CUT_NOTE`
 * under a longer one. That is about the pane; when frost itself read only part of the source (a JSON-LD block cut
 * short, or more blocks than it keeps), `PALETTE_PREVIEW_PARTIAL_NOTE` says that the copy is short too. No note says that
 * all of anything is copied: a copy ends at `COPY_VALUE_MAX_CHARS`. In a palette too narrow for two columns the pane is under the list, with its words only.
 */
export const PALETTE_DESCRIPTION_MAX_CHARS = 200;
export const PALETTE_PREVIEW_MAX_CHARS = 400;
export const PALETTE_PREVIEW_MAX_LINES = 7;
export const PALETTE_PREVIEW_START_NOTE = 'Only the start is shown here.' as const;
export const PALETTE_PREVIEW_CUT_NOTE = `${PALETTE_PREVIEW_START_NOTE} More than this is copied.` as const;
export const PALETTE_PREVIEW_PARTIAL_NOTE = 'frost read only part of this, so only that part is copied.' as const;

/** The headings over a query's matches and over the related commands that fill the list under them. */
export const PALETTE_MATCHES_LABEL = 'Matches' as const;
export const PALETTE_RELATED_LABEL = 'Related commands' as const;
/** A query with matches, but fewer than this, is filled up to it with related commands. */
export const PALETTE_RELATED_FILL = 6;

/** Groups, in the order the palette lists them with an empty query. */
export const PALETTE_GROUPS = [
  { id: 'panels', label: 'SEO panels' },
  { id: 'audit', label: 'Audit' },
  { id: 'copy', label: 'Copy from this audit' },
  { id: 'open-in', label: 'Open in' },
  { id: 'page', label: 'Page' },
  { id: 'tabs', label: 'Tabs' },
  { id: 'browser', label: 'Browser' },
] as const satisfies readonly { id: string; label: string }[];
export type PaletteGroupId = (typeof PALETTE_GROUPS)[number]['id'];
/** The heading of the recently run actions, listed first with an empty query. */
export const PALETTE_RECENT_LABEL = 'Recent' as const;

/** An action id: lowercase words joined by `.` or `-`, at most `PALETTE_ACTION_ID_MAX` characters. */
export const PALETTE_ACTION_ID_PATTERN = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
export const PALETTE_ACTION_ID_MAX = 64;

/** The longest query the search box takes (longer input is cut). */
export const PALETTE_QUERY_MAX_CHARS = 100;

/**
 * Recently run actions, most recent first, kept in the chrome's own `localStorage` (`app://app`,
 * the app's default session, never the browse partition) under this key as a JSON array of action
 * ids: at most `PALETTE_RECENT_MAX`, unknown or malformed entries dropped when read. With an empty
 * query they are listed first (those available now); with a query a recent action gets
 * `PALETTE_RECENT_BOOST` on its match score (a better match still wins).
 */
export const PALETTE_RECENT_STORAGE_KEY = 'frost.command-palette.recent' as const;
export const PALETTE_RECENT_MAX = 6;
export const PALETTE_RECENT_BOOST = 12;

/** The detail line of a JSON-LD copy (its types and state, page text) is cut to this many characters. */
export const PALETTE_DETAIL_MAX_CHARS = 120;

/** How long a handler's status line shows after the palette closed. */
export const PALETTE_STATUS_MS = 2_400;
/** What the status line says when a handler threw or its IPC failed. */
export const PALETTE_FAILED_MESSAGE = 'That command didn’t run' as const;
/** What it says when an action's question closed because the tab, its document or its URL changed under it. */
export const PALETTE_CONFIRM_STALE_MESSAGE = 'The page changed, so nothing was sent' as const;
/** The key hint while the preview pane holds more than it shows (Alt with ↑ or ↓ scrolls it). */
export const PALETTE_SCROLL_HINT = 'to scroll the preview' as const;

/** What the list says when nothing matches the query. */
export const PALETTE_EMPTY_MESSAGE = 'No matching commands' as const;

/** The panels the palette jumps to: every `SEO_PANELS` entry (`seo-sidebar.spec.ts`). */
export type PalettePanel = SeoPanelId;

/**
 * Panels whose feature registers its own jump (same id, `panel.<id>`) next to its other actions, so
 * the built-ins leave theirs out: one row per panel. `content`: "Open Content panel", with "Set
 * target query…" and "Copy snippet as HTML" (`seo-content.feature.md`, Command palette); `javascript`:
 * "Open JavaScript panel", with "Fetch served HTML again" (`seo-javascript.feature.md`); `serp` and
 * `visibility`: "Open SERP panel" and "Open Visibility panel", with the SERP actions (`serp-panels.feature.md`);
 * `search-console`: "Open Search Console panel", with its scope actions (`gsc-panel.feature.md`). One entry
 * per line, append-only: each phase adds its own line.
 */
export const FEATURE_PANEL_JUMPS = [
  'content',
  'javascript',
  'serp',
  'visibility',
  'search-console',
  'changes',
  'inspector',
] as const satisfies readonly PalettePanel[];

/**
 * Copy actions (`seo.copyValue({ tabId, audit, key })`): main writes, with Electron's `clipboard`,
 * one value of the tab's **ready** audit, and only if that audit is the one the chrome shows
 * (`SeoAuditRefSchema`), as the Phase 2 copy actions do. The chrome never touches the clipboard.
 * What each key writes (`copyValueOf` in `@app/seo-core`):
 * - `url`: the audited URL;
 * - `title`: the first `<title>`, as the snapshot kept it (whitespace collapsed, capped);
 * - `meta-description`: the first meta description with text, as kept;
 * - `canonical`: the canonical search engines read (the HTML one, else the HTTP `Link` header's), resolved;
 * - `h1`: the first visible H1's text;
 * - `robots-meta`: every robots meta as `name: content`, joined with ` · `;
 * - `status-code`: the main-frame HTTP status, as digits.
 *
 * Phase 11 (Task 1, Decision 2) appends seventeen keys, each read from the same ready audit
 * (nothing is fetched again):
 * - `clean-url`: the audited URL's origin and path only (no user info, query or fragment);
 * - `origin`: its scheme, host and port (`https://example.com`);
 * - `root-domain`: its host's registrable domain (`registrableDomain`: `www.shop.example.co.uk` →
 *   `example.co.uk`; an IP address stays itself);
 * - `title-with-url`, `h1-with-url`: the title (or H1) on the first line, the URL on the second;
 * - `headings-outline`: the headings the audit kept, one per line in document order, as `H<level>: <text>`
 *   indented by two spaces per level below 1 (an H3 line starts with four spaces);
 * - `og-tags`, `twitter-tags`: one `name: value` line per Open Graph (`og:` tags in `SOCIAL_TAGS`
 *   order, then `og:url`) or Twitter card tag with a value;
 * - `word-count`: the On-Page panel's word count, as digits (`0` included);
 * - `canonical-html`: `<link rel="canonical" href="…">` for the `canonical` value;
 * - `hreflang-html`: one `<link rel="alternate" hreflang="…" href="…">` line per hreflang annotation
 *   (head, then `Link` header), the resolved URL when it parses, else as written;
 * - `x-robots-tag`: each `X-Robots-Tag` header value kept, one per line;
 * - `response-headers`: one `name: value` line per response header the audit kept (main keeps an
 *   allowlist, `RESPONSE_HEADER_ALLOWLIST`, never every header); a `SECRET_HEADERS` value
 *   (`devtools.spec.ts`) is written as `MASKED_VALUE`;
 * - `sitemaps`: the robots.txt `Sitemap:` URLs the audit read, one per line (resolved; else as written);
 * - `all-schema-json`: every JSON-LD block with text, each pretty-printed when it parsed (as
 *   `seo.copySchemaJson` writes one) and as kept otherwise, separated by a blank line;
 * - `internal-urls`, `external-urls`: the distinct link URLs of that kind, one per line, in
 *   document order (the snapshot's links, at most `SNAPSHOT_LIMITS.maxLinks`).
 * Multi-line values use `\n` line ends. Markup values escape `& < > " '` and bidi controls exactly as
 * `content.copySnippetHtml` does (`escapeHtml`). A value longer than `COPY_VALUE_MAX_CHARS` is cut to
 * it (never inside a surrogate pair).
 *
 * A key without a value (no H1, no recorded status, no hreflang …) writes nothing and answers `false`; its action
 * is not offered. Each JSON-LD block is copied by the Schema panel's own `seo.copySchemaJson`.
 */
export const COPY_VALUE_KEYS = [
  'url',
  'title',
  'meta-description',
  'canonical',
  'h1',
  'robots-meta',
  'status-code',
  // Phase 11 Task 1 (append-only).
  'clean-url',
  'origin',
  'root-domain',
  'title-with-url',
  'h1-with-url',
  'headings-outline',
  'og-tags',
  'twitter-tags',
  'word-count',
  'canonical-html',
  'hreflang-html',
  'x-robots-tag',
  'response-headers',
  'sitemaps',
  'all-schema-json',
  'internal-urls',
  'external-urls',
] as const;
export type CopyValueKey = (typeof COPY_VALUE_KEYS)[number];
export const COPY_VALUE_LABELS: Readonly<Record<CopyValueKey, string>> = {
  url: 'page URL',
  title: 'title',
  'meta-description': 'meta description',
  canonical: 'canonical URL',
  h1: 'H1',
  'robots-meta': 'robots meta tags',
  'status-code': 'HTTP status code',
  'clean-url': 'URL without query or fragment',
  origin: 'origin',
  'root-domain': 'root domain',
  'title-with-url': 'title and URL',
  'h1-with-url': 'H1 and URL',
  'headings-outline': 'headings outline',
  'og-tags': 'Open Graph tags',
  'twitter-tags': 'Twitter card tags',
  'word-count': 'word count',
  'canonical-html': 'canonical link tag',
  'hreflang-html': 'hreflang link tags',
  'x-robots-tag': 'X-Robots-Tag values',
  'response-headers': 'response headers',
  sitemaps: 'robots.txt sitemaps',
  'all-schema-json': 'JSON-LD blocks',
  'internal-urls': 'internal link URLs',
  'external-urls': 'external link URLs',
};
/** The longest value a copy writes, in UTF-16 code units (a longer one is cut; very large outlines or header lists). */
export const COPY_VALUE_MAX_CHARS = 1_000_000;

/**
 * "Open in" external tools: a fixed, reviewed table. Each URL is the template's own `https:` origin
 * and path, its fixed `params`, and the page URL as the value of `urlParam`, URL-encoded
 * (`URLSearchParams`). The page URL goes nowhere else: never into the host or the path, and the
 * host is never page-controlled. The page URL sent is the active tab's URL with any user name,
 * password and fragment removed. Offered only for an `http(s)` page on a public host
 * (`isPublicHost` in `open-in.spec.ts`: never `localhost`, a non-public IP literal, a single-label
 * name or a name under a reserved or local-only suffix: those URLs mean nothing to a public tool and
 * would leak an internal address), and only if the result fits `browser.openBackgroundTab`. Labels are frost's own
 * descriptions of what the tool does, followed by the host the URL goes to (`openInLabel`: `Rich
 * results test — search.google.com`), so the destination is matched, highlighted and read out.
 *
 * Main builds and opens it (`browser.openTool({ tool, page, agreed })`, `enforceSender` first): from
 * the table and the active tab's own URL, never a URL the chrome sends. `page` is the page the user was
 * asked about (`PageRef`, `page-ref.spec.ts`), which main only compares with the one the active tab shows
 * now; `agreed` (`OpenInAgreement`) is the yes the run rests on, just given or remembered. Main refuses
 * (`OPEN_TOOL_REFUSALS`) when the active tab shows no web page (`no-page`), its URL cannot be sent
 * (`not-public`), it is not that page any more (`page-changed`: another tab, a new document or another
 * address to send, so a private query added after the question never goes out unasked), the yes was for
 * another tool or another site (`not-agreed`), its address has a
 * query string and `agreed.query` is false (`query-not-shown`: main reads the address itself, so a mistake
 * in the chrome never sends a query the user was not told about), its
 * main-frame response came from a private, loopback or otherwise non-public IP address
 * (`private-address`: the webRequest `ip` main recorded for the document; a public name can resolve
 * to a LAN address), or no tab opened (`not-opened`: the tab limit). With no recorded address (a
 * back/forward cache restore, a response main never saw, after Clear Browsing Data) the name check
 * alone decides. Otherwise it opens the URL in a background tab right of the active one.
 *
 * Before the first use of each tool on each site the palette asks, as an inline step (never a
 * native dialog): `OPEN_IN_CONSENT_MESSAGE`, with `OPEN_IN_REMEMBER_NOTE`, which says what a yes covers from
 * then on. **A remembered yes covers one tool and one site** (the page's host and port, `openInSite`): not
 * another tool at the same address (the two page speed tests), nor another site, a subdomain or a parent.
 * **An address with a query string is asked about every time**, with `OPEN_IN_QUERY_NOTE` instead, whatever
 * was agreed to before: a query can hold a search, a session or a token. That yes is for this once, so it is
 * not remembered. (A user name, a password and the fragment need no question: `pageUrlToSend` never sends
 * them.) The answer is kept in the chrome's own `localStorage`
 * (`OPEN_IN_CONSENT_STORAGE_KEY`, a JSON array of `OpenInGrant`, at most `OPEN_IN_CONSENT_MAX`: past it the
 * oldest is asked again). Answers an older frost kept for a whole host (`OPEN_IN_OLD_CONSENT_STORAGE_KEY`) are
 * dropped: they don't say which tool or site was meant. It is a
 * preference, so Clear Browsing Data (which clears the browse partition) leaves it. Going back
 * (Esc, "Back") returns to the list and sends nothing. The question is about the page it was asked on:
 * when the active tab, its document or its URL changes, the step closes and the palette says why
 * (`PALETTE_CONFIRM_STALE_MESSAGE`). An answer is remembered only if a tool then opened. A row whose page
 * URL has a query string says so in its detail line every time.
 */
export const OPEN_IN_TEMPLATES = [
  {
    id: 'rich-results',
    label: 'Rich results test',
    keywords: ['structured data', 'schema', 'json-ld', 'snippet', 'validate'],
    origin: 'https://search.google.com',
    path: '/test/rich-results',
    urlParam: 'url',
    params: {},
  },
  {
    id: 'mobile-rendering',
    label: 'Mobile rendering and speed test',
    keywords: ['mobile', 'phone', 'render', 'screenshot', 'responsive'],
    origin: 'https://pagespeed.web.dev',
    path: '/analysis',
    urlParam: 'url',
    params: { form_factor: 'mobile' },
  },
  {
    id: 'page-speed',
    label: 'Page speed test (desktop)',
    keywords: ['performance', 'vitals', 'lab', 'speed'],
    origin: 'https://pagespeed.web.dev',
    path: '/analysis',
    urlParam: 'url',
    params: { form_factor: 'desktop' },
  },
  {
    id: 'html-validator',
    label: 'HTML markup validator',
    keywords: ['markup', 'validate', 'html', 'standards'],
    origin: 'https://validator.w3.org',
    path: '/nu/',
    urlParam: 'doc',
    params: {},
  },
  {
    // The archive's capture index: the page's latest 50 captures (timestamp, status, URL), as text.
    // Its calendar view takes the page URL in the path, which this table never does.
    id: 'archive',
    label: 'Archived copies of this page',
    keywords: ['archive', 'history', 'snapshot', 'captures'],
    origin: 'https://web.archive.org',
    path: '/cdx/search/cdx',
    urlParam: 'url',
    params: { fl: 'timestamp,statuscode,original', limit: '-50' },
  },
  // Backlink shortcuts (Phase 11 Task 1, Decision 2; gap analysis §4 Backlinks (a)): the vendors'
  // public backlink pages, names only (no logos), data only on the same `browser.openTool` path, so the
  // per-host first-use consent and every refusal above are unchanged. Backlink data itself stays with
  // the agent's MCP presets. Each entry ships only if the vendor's public page takes the page or domain
  // as a query parameter, with no sign-in. Verified by fetching the public pages on 2026-11-09:
  // - Ahrefs: `https://ahrefs.com/backlink-checker/?input=<domain>` loads the free checker with the
  //   target filled in (no account needed): shipped.
  // - Majestic: `https://majestic.com/reports/site-explorer?q=<domain>` shows a public summary
  //   without signing in: shipped.
  // - Semrush: its backlink report takes the target as `q`, but shows nothing without signing in to
  //   an account: left out (Decision 2: a page that needs a sign-in is not offered).
  {
    id: 'backlinks-ahrefs',
    label: 'Backlinks to this page (Ahrefs)',
    keywords: ['backlinks', 'links', 'referring domains', 'inbound', 'ahrefs'],
    origin: 'https://ahrefs.com',
    path: '/backlink-checker/',
    urlParam: 'input',
    params: {},
  },
  {
    id: 'backlinks-majestic',
    label: 'Backlinks to this page (Majestic)',
    keywords: ['backlinks', 'links', 'referring domains', 'inbound', 'majestic'],
    origin: 'https://majestic.com',
    path: '/reports/site-explorer',
    urlParam: 'q',
    params: {},
  },
] as const satisfies readonly OpenInTemplate[];
export interface OpenInTemplate {
  readonly id: string;
  readonly label: string;
  readonly keywords: readonly string[];
  /** `https://` + a fixed host: no port, path, query or fragment. */
  readonly origin: string;
  readonly path: string;
  readonly urlParam: string;
  readonly params: Readonly<Record<string, string>>;
}
export type OpenInTemplateId = (typeof OPEN_IN_TEMPLATES)[number]['id'];
export const OPEN_IN_TEMPLATE_IDS = OPEN_IN_TEMPLATES.map((t) => t.id) as [OpenInTemplateId, ...OpenInTemplateId[]];

/** A tool's row label: its description, then the host the page URL goes to. */
export function openInLabel(template: OpenInTemplate): string {
  return `${template.label} — ${new URL(template.origin).host}`;
}

/** What a remembered yes covers: this tool, for pages of this site (`openInSite`). */
export interface OpenInGrant {
  readonly tool: OpenInTemplateId;
  readonly site: string;
}
/** The yes a run rests on, as the user gave it: for main to compare. `query`: the question said the query string goes too. */
export interface OpenInAgreement extends OpenInGrant {
  readonly query: boolean;
}
export const OPEN_IN_CONSENT_STORAGE_KEY = 'frost.command-palette.open-in-grants' as const;
/** Where an older frost kept its answers, for a whole destination host: removed, never read. */
export const OPEN_IN_OLD_CONSENT_STORAGE_KEY = 'frost.command-palette.open-in-hosts' as const;
export const OPEN_IN_CONSENT_MAX = 256;
/** The longest `OpenInGrant.site`: a host name (253) and its port. */
export const OPEN_IN_SITE_MAX_CHARS = 260;
/** The first-use question (`{host}`: the destination host). */
export const OPEN_IN_CONSENT_MESSAGE = 'frost will send this page’s address to {host}.' as const;
/** What a yes covers from then on (`{site}`: the page's). Only this question's yes is remembered. */
export const OPEN_IN_REMEMBER_NOTE = 'frost won’t ask again for this tool on {site}, unless the address has a query string (the part after “?”).' as const;
export const OPEN_IN_QUERY_NOTE = 'The address includes its query string (the part after “?”), which is sent too.' as const;
export const OPEN_IN_CONFIRM_LABEL = 'Send and open' as const;
export const OPEN_IN_BACK_LABEL = 'Back' as const;

/** Why main did not open a tool (`browser.openTool`), and what the status line says. */
export const OPEN_TOOL_REFUSALS = ['no-page', 'not-public', 'page-changed', 'not-agreed', 'query-not-shown', 'private-address', 'not-opened'] as const;
export type OpenToolRefusal = (typeof OPEN_TOOL_REFUSALS)[number];
export const OPEN_TOOL_REFUSAL_MESSAGES: Readonly<Record<OpenToolRefusal, string>> = {
  'no-page': 'Nothing sent: this tab shows no web page',
  'not-public': 'Nothing sent: this page’s address isn’t public',
  'page-changed': PAGE_CHANGED_MESSAGE,
  'not-agreed': 'Nothing sent: you haven’t agreed to this tool on this site. Try again.',
  'query-not-shown': 'Nothing sent: the address has a query string you weren’t asked about. Try again.',
  'private-address': 'Nothing sent: this page came from a private network address',
  'not-opened': 'Couldn’t open a tab',
};
/** `browser.openTool`'s answer. */
export type OpenToolResult = { readonly status: 'opened'; readonly tabId: number } | { readonly status: 'refused'; readonly reason: OpenToolRefusal };
/**
 * The longest "Open in" URL offered: `browser.openBackgroundTab`'s cap (equal to
 * `ADDRESS_INPUT_MAX_LENGTH` in `browser.spec.ts`, which the renderer cannot import: Zod).
 */
export const OPEN_IN_URL_MAX_LENGTH = 8_192;

/**
 * The site's own files, opened in a background tab: `path` on the active tab's own origin (scheme,
 * host and port of its `http(s)` URL; never a host from the audit or the page, such as a robots.txt
 * `Sitemap:` line). These are the site itself, not an external tool, so they keep the page's scheme.
 */
export const SITE_FILES = [
  { id: 'robots-txt', label: 'This site’s robots.txt', keywords: ['robots', 'crawl', 'disallow'], path: '/robots.txt' },
  { id: 'sitemap', label: 'This site’s sitemap.xml', keywords: ['sitemap', 'xml', 'urls'], path: '/sitemap.xml' },
] as const satisfies readonly { id: string; label: string; keywords: readonly string[]; path: string }[];
export type SiteFileId = (typeof SITE_FILES)[number]['id'];

/**
 * The palette never makes a network request of its own: no web suggestions, no remote icons, no
 * prefetching of "Open in" targets (`no-remote-calls-from-chrome`, Global Constraints).
 */
export const PALETTE_WEB_SUGGESTIONS = false;
