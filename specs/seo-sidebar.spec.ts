/**
 * The SEO sidebar and its audit states (Phase 2 Task 1; acceptance: `seo-sidebar.feature.md`).
 * Plain values with no imports, so the chrome renderer can use them without bundling Zod (whose eval
 * probe the app's strict Trusted Types CSP blocks). The rule catalog is `seo-rules.spec.ts`; the
 * snapshot and its caps are `seo-snapshot.spec.ts` / `seo-limits.spec.ts`.
 */
import { SEO_CATEGORIES, type SeoCategory } from './seo-rules.spec';

/**
 * `seo.getAudit` answers one of these for a tab:
 * - `pending`: an audit of the tab's current URL is scheduled or running (or the tab is in the
 *   background and will be audited when it is shown);
 * - `ready`: `audit` holds the latest audit of exactly the tab's current URL;
 * - `unavailable`: no audit can be shown; `reason` says why (`SEO_UNAVAILABLE_REASONS`).
 *
 * `url` is the tab's current URL as the chrome shows it (`TabState.url`). An audit is only ever
 * answered for the URL it was taken for (`audit-matches-current-url`).
 */
export const SEO_AUDIT_STATUSES = ['pending', 'ready', 'unavailable'] as const;
export type SeoAuditStatus = (typeof SEO_AUDIT_STATUSES)[number];

/**
 * `seo.rerun` audits a tab again only while it is the **active** tab of the window (background tabs
 * are never audited); for any other tab it answers `false` and does nothing. A run already in flight
 * in the tab is never doubled: the rerun waits for it and then runs once (`audit-runs-coalesce`).
 */
export const RERUN_ACTIVE_TAB_ONLY = true;

/**
 * Why there is no audit. `no-page`: the tab is empty or shows a non-`http(s)` page; `load-error` /
 * `crashed`: the tab shows its error or crash panel; `timeout`: the extractor did not answer
 * within `EXTRACT_TIMEOUT_MS`; `invalid-snapshot`: what it answered does not parse as a snapshot
 * (wrong shape, or over a cap); `extraction-failed`: running it threw; `analysis-timeout`: the
 * analysis worker did not answer within `ANALYSIS_TIMEOUT_MS` (it was terminated); `analysis-failed`:
 * the worker failed (it crashed or could not start); `no-tab`: no open tab has this id.
 */
export const SEO_UNAVAILABLE_REASONS = ['no-page', 'load-error', 'crashed', 'timeout', 'invalid-snapshot', 'extraction-failed', 'analysis-timeout', 'analysis-failed', 'no-tab'] as const;
export type SeoUnavailableReason = (typeof SEO_UNAVAILABLE_REASONS)[number];

/**
 * The reasons a fresh run may fix (the page was slow or answered garbage): the sidebar offers Retry
 * and the palette "Run the audit again" for these; the others need the page itself to change.
 */
export const SEO_RERUNNABLE_REASONS: readonly SeoUnavailableReason[] = ['timeout', 'invalid-snapshot', 'extraction-failed', 'analysis-timeout', 'analysis-failed'];

/**
 * How long the chrome keeps showing an audit whose successor it is reading (`seo.getAudit`, ms): long enough
 * that an ordinary read never blinks. After it, or once the read failed, the audit is `pending`; a failed read is
 * asked again after as long.
 */
export const AUDIT_READ_GRACE_MS = 1_000;

/** What the sidebar says for each reason (frost's own strings; page text is never part of them). */
export const SEO_UNAVAILABLE_MESSAGES: Readonly<Record<SeoUnavailableReason, string>> = {
  'no-page': 'Only web pages (http and https) are audited.',
  'load-error': 'This page didn’t load, so there is nothing to audit.',
  crashed: 'This page crashed. Reload it to run the audit again.',
  timeout: 'The page took too long to answer the audit. It may be busy or very large.',
  'invalid-snapshot': 'The page returned data frost could not read safely.',
  'extraction-failed': 'The audit could not read this page.',
  'analysis-timeout': 'This page’s data took too long to analyse. It may hold very large or tangled structured data.',
  'analysis-failed': 'The audit could not analyse this page’s data.',
  'no-tab': 'This tab is gone.',
};

/**
 * The sidebar's panels, in rail order. Only `available` ones can be opened; the others are shown
 * in the rail as disabled "coming soon" items with no status. Overview covers every rule; a panel
 * with `categories` covers the rules of those categories (`seo-rules.spec.ts`), and its rail dot is
 * `error` if any of them fails with severity `error`, `warn` if any fails with `warning`, else
 * `pass` (info findings never colour a dot).
 * A panel without categories (Changes) scores nothing, so it has no status dot.
 */
/**
 * On-Page covers every category except the ones with a panel of their own beyond it (Social, Schema,
 * Indexability's HTTP / robots.txt / hreflang checks, Page Speed, and Compliance's security and
 * accessibility). Indexability also covers `indexing` (the robots meta tags), which On-Page shows too.
 */
const OWN_PANEL_CATEGORIES: readonly SeoCategory[] = ['social', 'schema', 'indexability', 'hreflang', 'performance', 'security', 'accessibility', 'javascript'];
const ON_PAGE_CATEGORIES = SEO_CATEGORIES.filter((category) => !OWN_PANEL_CATEGORIES.includes(category));
const CONTENT_PANEL_CATEGORIES: readonly SeoCategory[] = ['title', 'meta-description', 'content'];

export const SEO_PANELS = [
  { id: 'overview', label: 'Overview', available: true, categories: SEO_CATEGORIES },
  { id: 'on-page', label: 'On-Page', available: true, categories: ON_PAGE_CATEGORIES },
  // Phase 2.5 Task 3 (`seo-content.feature.md`): n-grams, readability, the target query and the
  // snippet editor. Its title, description and content rules are On-Page's too.
  { id: 'content', label: 'Content', available: true, categories: CONTENT_PANEL_CATEGORIES },
  { id: 'links', label: 'Links', available: true, categories: ['links'] },
  { id: 'images', label: 'Images', available: true, categories: ['images'] },
  { id: 'social', label: 'Social', available: true, categories: ['social'] },
  { id: 'schema', label: 'Schema', available: true, categories: ['schema'] },
  { id: 'indexability', label: 'Indexability', available: true, categories: ['indexing', 'indexability', 'hreflang'] },
  { id: 'speed', label: 'Page Speed', available: true, categories: ['performance'] },
  { id: 'compliance', label: 'Compliance', available: true, categories: ['security', 'accessibility'] },
  // Phase 2.5 Task 2 (`seo-javascript.feature.md`): served HTML vs the rendered DOM.
  { id: 'javascript', label: 'JavaScript', available: true, categories: ['javascript'] },
  // Phase 3 Task 6 (`serp-panels.feature.md`): no audit categories, so no rail dot.
  { id: 'serp', label: 'SERP', available: true, categories: [] },
  { id: 'visibility', label: 'Visibility', available: true, categories: [] },
  // Phase 4 Task 10 (`gsc-panel.feature.md`): Search Console performance. No rules, so no rail dot.
  { id: 'search-console', label: 'Search Console', available: true, categories: [] },
  // Phase 6 Task 4 (`changes-panel.feature.md`): the page's captured versions and their diffs (no rules).
  { id: 'changes', label: 'Changes', available: true, categories: [] },
  // Phase 6 Task 8 (`inspector.feature.md`): the read-only DOM inspector (no rules).
  { id: 'inspector', label: 'Inspector', available: true, categories: [] },
] as const satisfies readonly { id: string; label: string; available: boolean; categories: readonly SeoCategory[] }[];
export type SeoPanelId = (typeof SEO_PANELS)[number]['id'];
export const DEFAULT_SEO_PANEL: SeoPanelId = 'overview';

export const PANEL_STATUSES = ['pass', 'warn', 'error'] as const;
export type PanelStatus = (typeof PANEL_STATUSES)[number];
/** A rail mark: a panel's status, or `unchecked` when it has nothing to fix and frost did not read all its rules read (never a pass). */
export type RailStatus = PanelStatus | 'unchecked';

/** Label of an unavailable panel's rail item (also its tooltip, after the panel's name). */
export const COMING_SOON_LABEL = 'Coming soon' as const;

/** Hover delay before a rail item's label shows (panel open; the native `title` takes ~1 s). */
export const RAIL_TOOLTIP_DELAY_MS = 120;

/**
 * The sidebar docks left of the page area: at the window's left edge the rail (`SIDEBAR_RAIL_WIDTH`
 * CSS px), then the panel (`SIDEBAR_PANEL_WIDTH`). Collapsing hides the panel only: the rail
 * stays, with its status dots, and opening a panel from it expands the sidebar again. The page sheet
 * (and the tab's view laid over its page area) shrinks and grows to match. In a window too narrow for
 * both, the page sheet keeps `PAGE_MIN_WIDTH` and the panel gives way (it narrows, its content clipped);
 * the rail always stays. `PAGE_MIN_WIDTH` is the page sheet's outer width: the page area, and so the
 * view, is the sheet's `PAGE_SHEET_INSET` less on either side (312px; `workspace-layout.spec.ts`), and
 * nothing else in the row's arithmetic counts the inset. Keep these equal to `tokens.css`. Phase 11 Task 10: the panel's width is
 * the user's (`SIDEBAR_PANEL_WIDTH_RANGE`); `SIDEBAR_PANEL_WIDTH` is its default.
 */
export const SIDEBAR_PANEL_WIDTH = 360;
export const SIDEBAR_RAIL_WIDTH = 48;
export const PAGE_MIN_WIDTH = 320;

/**
 * Surface polish 6 (`seo-sidebar.feature.md`, The rail's names): the rail shows every panel's name
 * (`SIDEBAR_RAIL_NAMED_WIDTH`) or its icons alone (`SIDEBAR_RAIL_WIDTH`). Names are the default; the
 * toggle at the rail's foot changes it, kept in `localStorage` under `SIDEBAR_RAIL_STORAGE_KEY`
 * (`names` or `icons`; anything else reads as names). In a row without room for the names
 * (`railNamesFit`, `workspace-layout.spec.ts`) the rail shows its icons, the choice unchanged. Keep the
 * width equal to `tokens.css` (`--w-rail-named`).
 */
export const SIDEBAR_RAIL_NAMED_WIDTH = 152;
export const SIDEBAR_RAIL_STORAGE_KEY = 'frost.seo-sidebar.rail' as const;
export const RAIL_TOGGLE_LABELS = { names: 'Show icons only', icons: 'Show names' } as const;
/** The toggle's tooltip while the names have no room (it is `aria-disabled` then). */
export const RAIL_NAMES_NO_ROOM = 'Show names: no room in a window this narrow' as const;

/** The four kinds of panel after Overview: a gap and a hairline part them on the named rail. */
export const RAIL_GROUPS = [
  ['overview'],
  ['on-page', 'content', 'links', 'images', 'social', 'schema'],
  ['indexability', 'speed', 'compliance', 'javascript'],
  ['serp', 'visibility', 'search-console'],
  ['changes', 'inspector'],
] as const satisfies readonly (readonly SeoPanelId[])[];

/**
 * Toggling: the toolbar's sidebar button, the View menu's "SEO Sidebar" item and its accelerator
 * `Mod+Shift+S` (Cmd on macOS, Ctrl elsewhere). Like the tab shortcuts (`tabs.spec.ts`) the key is
 * also taken from every tab's and the chrome's `before-input-event` and consumed, so a page can
 * neither see nor block it, and one press toggles once. Main cannot reach the chrome's state, so it
 * bumps `BrowserState.toggleSidebarSeq` and the chrome toggles whenever that changes.
 */
export const SIDEBAR_TOGGLE_SHORTCUT = 'Mod+Shift+S' as const;
export const SIDEBAR_TOGGLE_MENU_ID = 'toggle-seo-sidebar' as const;

/** Legacy key. The Workspace ignores it on every launch. */
export const SIDEBAR_STORAGE_KEY = 'frost.seo-sidebar.open' as const;
export const SIDEBAR_DEFAULT_OPEN = false;

// ---- Resizable panel and rail pins (Phase 11 Task 10, Decision 12; `seo-sidebar.feature.md`, Resize and pins) ----

/**
 * The panel's width can be dragged or stepped from the keyboard on its separator (`role="separator"`
 * at the panel's edge next to the page, `aria-valuenow` its width in CSS px, `aria-valuemin` /
 * `aria-valuemax` the range this window allows). Arrow keys move the separator by `keyboardStep`
 * (Right / Up widen the panel, Left / Down narrow it), Home / End go to the smallest / largest width.
 * A width is clamped to `[min, max]` and so that the page area keeps `PAGE_MIN_WIDTH` beside both
 * panels as they are. `SIDEBAR_PANEL_WIDTH` is the default. The chosen width is a chrome preference
 * in `localStorage` under `SIDEBAR_WIDTH_STORAGE_KEY` (decimal CSS px; a missing or unreadable value
 * means the default, a stored one out of range is clamped). In a window too narrow for the chosen
 * widths, the agent pane gives way first, down to its minimum (`AGENT_PANEL_WIDTH_RANGE`), then this
 * panel down to `min`, then both narrow as before (`narrow-window-keeps-page-usable`); the stored
 * widths stay as chosen.
 */
export const SIDEBAR_PANEL_WIDTH_RANGE = { min: 300, max: 560, keyboardStep: 24 } as const;
export const SIDEBAR_WIDTH_STORAGE_KEY = 'frost.seo-sidebar.width' as const;
/** The separator's accessible name. */
export const SIDEBAR_RESIZE_LABEL = 'Resize the SEO sidebar' as const;

/**
 * The rail shows the **pinned** panels, in `SEO_PANELS` order. Every panel starts pinned; the open
 * panel's header has a pin toggle (`PIN_PANEL_LABEL`, `aria-pressed`). An unpinned panel moves into
 * the rail's "More panels" menu (`MORE_PANELS_LABEL`), after the pinned items, whose dot is the worst
 * status it holds (`error` over `warn` over `pass`; none when no panel in it has a status). While an
 * unpinned panel is open (a palette jump, the menu, a panel's own link) it also shows on the rail, in
 * its place, until another panel opens or the sidebar collapses. `ALWAYS_PINNED_PANELS` cannot be
 * unpinned. What is unpinned is a chrome preference in `localStorage` under `SIDEBAR_PINS_STORAGE_KEY`:
 * a JSON array of the unpinned panel ids (unknown ids and always-pinned ones are ignored on read; a
 * missing or unreadable value means every panel pinned). Opening "More panels" with the panel
 * collapsed expands it first (the menu is drawn over the panel; the tab's view would cover it).
 */
export const ALWAYS_PINNED_PANELS = ['overview'] as const satisfies readonly SeoPanelId[];
export const SIDEBAR_PINS_STORAGE_KEY = 'frost.seo-sidebar.unpinned' as const;
export const MORE_PANELS_LABEL = 'More panels' as const;
/** The open panel's pin toggle (pressed: on the rail). Its tooltip says what a click does. */
export const PIN_PANEL_LABEL = 'Keep on the rail' as const;
export const PIN_PANEL_TITLES = { pinned: 'Unpin: move to More panels', unpinned: 'Pin to the rail' } as const;

// ---- Links, Images and Social panels (Phase 2 Task 2; acceptance `seo-panels.feature.md`) -----

/**
 * The Links panel's type filter: every link, or one `LinkKind` (`internal`, `external`, `other`:
 * `seo-snapshot.spec.ts`).
 */
export const LINK_TYPE_FILTERS = ['all', 'internal', 'external', 'other'] as const;
export type LinkTypeFilter = (typeof LINK_TYPE_FILTERS)[number];

/**
 * The `rel` tokens the Links panel flags: each says the link should not pass ranking credit (paid,
 * user-generated, or not vouched for).
 */
export const LINK_REL_FLAGS = ['nofollow', 'sponsored', 'ugc'] as const;
export type LinkRelFlag = (typeof LINK_REL_FLAGS)[number];

/**
 * The rel filter: every link, the links whose `rel` has that token, or `followed`: none of
 * `LINK_REL_FLAGS`.
 */
export const LINK_REL_FILTERS = ['all', ...LINK_REL_FLAGS, 'followed'] as const;
export type LinkRelFilter = (typeof LINK_REL_FILTERS)[number];

/** The longest text search the Links panel sends (longer input is cut in the chrome). */
export const LINK_FILTER_QUERY_MAX_CHARS = 200;

/**
 * Copy as CSV (`seo.copyLinksCsv`): main formats the rows the filter selects from the tab's ready
 * audit (the panel's rows, "Broken only" included) and writes them with Electron's `clipboard` in main; the chrome never
 * touches the system clipboard (it has no clipboard permission). Columns, in order (header row
 * first), with `\r\n` line ends (RFC 4180):
 * - `URL`: the resolved `href`;
 * - `Anchor text`;
 * - `Type`: `internal`, `external` or `other`;
 * - `Rel`: the `rel` value as read;
 * - `nofollow`, `sponsored`, `ugc`: `yes` or `no`;
 * - `Target`: the `target` attribute (empty when absent).
 *
 * A cell holding `"`, `,`, `\r` or `\n` is quoted, its `"` doubled. A cell starting with one of
 * `CSV_FORMULA_PREFIXES` gets a leading `'` (before quoting), so a spreadsheet opening the file
 * never evaluates page text as a formula.
 */
export const LINKS_CSV_COLUMNS = ['URL', 'Anchor text', 'Type', 'Rel', 'nofollow', 'sponsored', 'ugc', 'Target'] as const;
export const CSV_FORMULA_PREFIXES = ['=', '+', '-', '@', '\t', '\r'] as const;

/** The Images panel's filter. */
export const IMAGE_FILTERS = ['all', 'missing-alt', 'no-dimensions', 'oversized', 'lazy-first-viewport'] as const;
export type ImageFilter = (typeof IMAGE_FILTERS)[number];

/**
 * Social previews are drawn by frost from the tags' text, one fallback chain per card, as the apps
 * that draw them read the tags: the large-image card from Open Graph, then the page (`og:title` →
 * `<title>`, `og:description` → meta description, `og:image`); the summary card from the Twitter
 * card tags, then Open Graph, then the page (`twitter:title` → `og:title` → `<title>` …,
 * `twitter:image` → `og:image`). The shell never requests a remote image directly.
 * Main supplies bounded previews (`workspace-feedback.feature.md`).
 */
export const SOCIAL_REMOTE_IMAGES = false;

/**
 * Highlight mode (`seo.setHighlight`): `links` outlines every link by type, `headings` every
 * heading by level, `off` removes the overlay. One mode at a time per tab; it is part of the tab's
 * state (`TabState.highlight`) and goes back to `off` when the tab's page changes (a new document,
 * an in-page navigation to another URL, a load error, a crash) and when another tab becomes active.
 * Only the active tab showing a web page can be highlighted. `broken` (Phase 2.5 Task 7,
 * `seo-checks.feature.md`) outlines only the links the tab's link check found broken.
 * `sentences` (Phase 8 Task 2, `seo-content.feature.md`, Highlight) boxes the difficult sentences
 * of the tab's ready audit where they are in the page's text (`TextHighlightTarget`).
 * Phase 11 Task 2 (`seo-panels.feature.md`, `seo-content.feature.md`, Highlight): `internal` and
 * `external` outline only the links of that kind (a `nofollow` link still draws as `nofollow`, so an
 * internal nofollow link shows, as `nofollow`, under `internal`); `lazy-images` outlines the images
 * with `loading="lazy"` (`lazy`, or `lazy-first-viewport` when its box overlaps the first viewport,
 * as `isLazyInFirstViewport` reads it); `keyphrase` boxes every whole-word occurrence of one phrase
 * (`seo.setHighlight`'s `phrase`), at most `MAX_KEYPHRASE_MATCHES`; `all` draws `links`, `headings`
 * and `lazy-images` at once. The chrome names the phrase; main accepts it only when it is one of the
 * tab's ready audit's n-grams or the page's stored target query, and hands the painter its own copy.
 */
export const HIGHLIGHT_MODES = ['off', 'links', 'headings', 'broken', 'sentences', 'internal', 'external', 'lazy-images', 'keyphrase', 'all', 'missing-alt', 'reveal-missing-alt'] as const;
export type HighlightMode = (typeof HIGHLIGHT_MODES)[number];

/**
 * The panel whose toggle owns each mode. The chrome turns the overlay off when the sidebar
 * collapses and when the user leaves that panel, so an overlay never stays on the page without the
 * toggle that removes it in view. If the page removes the overlay's host itself, the overlay stops
 * and the tab's mode goes back to `off` too.
 */
export const HIGHLIGHT_PANELS: Readonly<Record<Exclude<HighlightMode, 'off'>, SeoPanelId>> = {
  links: 'links',
  headings: 'on-page',
  broken: 'links',
  sentences: 'content',
  internal: 'links',
  external: 'links',
  'lazy-images': 'images',
  keyphrase: 'content',
  all: 'overview',
  // Margin (margin.feature.md). Only the explicit reveal can change the site's scroll position.
  'missing-alt': 'overview',
  'reveal-missing-alt': 'overview',
};

/**
 * What the overlay draws (frost's own palette): a link's box by kind (a link whose `rel` has
 * `nofollow` is `nofollow` whatever its kind), a heading's by level, each with a small label.
 * A difficult sentence (Phase 8) is boxed line by line by its reason (`DIFFICULT_SENTENCE_REASONS`
 * in `seo-content.spec.ts`), the label on its first line only.
 */
export const HIGHLIGHT_STYLES = {
  internal: { color: '#1f6feb', label: 'int' },
  external: { color: '#d4670c', label: 'ext' },
  nofollow: { color: '#c42b5c', label: 'nofollow' },
  other: { color: '#6b7280', label: 'other' },
  h1: { color: '#7c3aed', label: 'H1' },
  h2: { color: '#2563eb', label: 'H2' },
  h3: { color: '#0d9488', label: 'H3' },
  h4: { color: '#65a30d', label: 'H4' },
  h5: { color: '#ca8a04', label: 'H5' },
  h6: { color: '#9a3412', label: 'H6' },
  broken: { color: '#dc2626', label: 'broken' },
  'long-sentence': { color: '#b45309', label: 'long' },
  'complex-sentence': { color: '#be185d', label: 'complex' },
  // Phase 11 Task 2: a lazy image (in the first viewport: the one to fix), a keyphrase occurrence.
  'missing-alt': { color: '#4f46e5', label: 'Missing alt' },
  lazy: { color: '#0891b2', label: 'lazy' },
  'lazy-first-viewport': { color: '#e11d48', label: 'lazy, first screen' },
  keyphrase: { color: '#16a34a', label: 'phrase' },
} as const;
export type HighlightKind = keyof typeof HIGHLIGHT_STYLES;

/**
 * A text to box in the page (Phase 8 Decision 12, the reuse contract): its text as the audit read it
 * (white space runs count as one space, the ends trimmed) and the `HIGHLIGHT_STYLES` kind it is
 * drawn as. Main builds the list from its own ready audit (`sentences`: the audit's difficult
 * sentences); the chrome never sends page text to paint. The painter finds each text's first
 * occurrence (after the previous one's, in page order) across the page's text nodes and boxes its
 * `Range.getClientRects()`; a text no longer on the page is counted and said, never guessed at
 * (`TEXT_HIGHLIGHT_UNMATCHED_NOTE`). Phase 11's keyphrase highlight adds a mode and a style and
 * passes its targets to the same painter.
 */
export interface TextHighlightTarget {
  readonly text: string;
  readonly kind: HighlightKind;
  /**
   * `keyphrase` (Phase 11 Task 2): the phrase's words as the audit's n-grams read them (`wordRuns`:
   * `Intl.Segmenter` word segments, normalised by `normaliseTerm`), and the language they were
   * segmented and folded for (the page's declared one, or `null`). With them the painter boxes
   * **every whole-word occurrence** instead of the first text match: a run of the page's word
   * segments whose normalised forms are `terms`, with only white space, one hyphen or one apostrophe
   * between them (never punctuation), as an n-gram is counted. CJK and other unspaced scripts follow
   * the same segmentation, so a phrase never matches inside a longer word.
   */
  readonly terms?: readonly string[];
  readonly lang?: string | null;
}

/**
 * What the overlay says, pinned in the viewport's corner inside its own shadow root, when some
 * texts were not found (`{n}`: how many). The audit's text and the page's can differ when the page
 * changed its text after the audit.
 */
export const TEXT_HIGHLIGHT_UNMATCHED_NOTE = { one: '1 sentence is no longer on the page', many: '{n} sentences are no longer on the page' } as const;

/** What the `keyphrase` overlay says, as above, when the phrase is no longer on the page as whole words. */
export const KEYPHRASE_UNMATCHED_NOTE = 'The phrase is no longer on the page' as const;
