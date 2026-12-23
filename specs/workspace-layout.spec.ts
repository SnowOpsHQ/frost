/**
 * The workspace's layout: how the SEO rail and sheet, the page card and the agent panel sit in the
 * window (Signal step 3, the last surface; acceptance `workspace-layout.feature.md`). Plain values with
 * no Zod and no imports beyond the Zod-free layout specs, so the chrome renderer and main import them
 * as they are (strict Trusted Types).
 *
 * The approved canvas draws the workspace as floating sheets: rounded cards (`--r-lg`) on the
 * window's `--bg-window`, `--space-3` apart and `--space-3` in from the window's left and right edges,
 * with no rules between them. The page has a sheet of its own (layout 1A of the Browser-menu plan): the
 * page sheet, headed by the tab strip (`PAGE_HEADER`, `tabs.spec.ts`), with the page frame (`PAGE_FRAME`)
 * `PAGE_SHEET_INSET` inside it and the page card in the frame. The page is a native view
 * (`WebContentsView`) laid over the page card's box; main rounds its corners with
 * `View.setBorderRadius()` to the card's radius (`pageViewRadius`).
 */
import { AGENT_PANEL_WIDTH } from './agent-panel.spec';
import { PAGE_MIN_WIDTH, SIDEBAR_PANEL_WIDTH, SIDEBAR_PANEL_WIDTH_RANGE, SIDEBAR_RAIL_NAMED_WIDTH, SIDEBAR_RAIL_WIDTH } from './seo-sidebar.spec';
import { CHROME_MIN_CONTENT_WIDTH_PX } from './tabs.spec';

/**
 * The space between two sheets of the workspace, and between the outer sheets and the window's left
 * and right edges: `--space-3`. The chrome row above and the status bar below already leave room, so
 * there is none at the top or the bottom (as on the canvas).
 */
export const WORKSPACE_GAP = { token: '--space-3', px: 8 } as const;

/**
 * The gap and inset in a workspace too narrow for the SEO sheet at its minimum (`workspace-layout.feature.md`,
 * A narrow window): `--space-1`.
 */
export const WORKSPACE_GAP_TIGHT = { token: '--space-1', px: 4 } as const;

/**
 * Below this width of the workspace (CSS px; the `chrome` container, the window's content width,
 * which the workspace's stack spans), the gaps and inset are `WORKSPACE_GAP_TIGHT`: with `WORKSPACE_GAP`
 * there and the agent collapsed (it takes no room), the SEO sheet would fall under its minimum beside
 * the page's (2 insets + the SEO rail + 2 gaps + the sheet's minimum + the page's: 700; it was 748
 * while the collapsed agent was a 40px rail with a third gap). One rule: `@container chrome (width < 700px)`.
 */
export const TIGHT_WORKSPACE_BELOW = 2 * WORKSPACE_GAP.px + SIDEBAR_RAIL_WIDTH + 2 * WORKSPACE_GAP.px + SIDEBAR_PANEL_WIDTH_RANGE.min + PAGE_MIN_WIDTH;

/**
 * Where the page sheet starts, from the window's edge (CSS px), beside an open SEO Sheet `sheet` wide: the
 * workspace's inset, the SEO Rail (`rail`: its icons, or its names), the SEO Sheet and the two gaps. The Address Bar starts there too
 * (`tabs.feature.md`, The chrome row: Width).
 */
export function pageStart(sheet: number, gap: number = WORKSPACE_GAP.px, rail: number = SIDEBAR_RAIL_WIDTH): number {
  return gap + rail + gap + sheet + gap;
}

/** The gap and inset (CSS px) in a workspace `width` wide. */
export function workspaceGap(width: number): number {
  return width < TIGHT_WORKSPACE_BELOW ? WORKSPACE_GAP_TIGHT.px : WORKSPACE_GAP.px;
}

/** Every sheet's corner, the page sheet's too: `--r-lg` ("sheets, rail, page card, palette"). */
export const SHEET_RADIUS = { token: '--r-lg', px: 16 } as const;

/**
 * The page sheet's inset (`workspace-layout.feature.md`, The page sheet): the page frame sits under the
 * page header and `--space-1` in from the sheet's other three edges (one margin, on the frame; the page
 * column inside it has no padding, so a collapsed page area cannot double it).
 */
export const PAGE_SHEET_INSET = { token: '--space-1', px: 4 } as const;

/**
 * The corner of the page frame and of what fills the page column (the page card, the native page view,
 * the sheets that take the card's place and the command palette's card): `--r-md`, concentric with the
 * page sheet's `SHEET_RADIUS` at `PAGE_SHEET_INSET` in.
 */
export const PAGE_CARD_RADIUS = { token: '--r-md', px: 12 } as const;

/**
 * The page frame (`workspace-layout.feature.md`, The page frame; Tab Strip, `tabs.feature.md`): one
 * `--bg-surface` card at `PAGE_CARD_RADIUS`, `PAGE_SHEET_INSET` in from the page sheet's sides and foot,
 * right under the page header. It holds, in order, the render notes row while open and the page column
 * (the palette's band, the sheets, the page card), so everything between the tabs and the page is inside
 * one outline. The native view's rounded corners show the lip behind them.
 *
 * Its edge uses the same opaque colour as the selected tab border. The frame draws a
 * box-shadow 1px outside its box (so the page card keeps the sheet's inset), and a transparent 1px
 * outline as the edge forced colours draw. The page card and the sheets in the column draw no ring of
 * their own (it would double the frame's along their sides and foot).
 */
export const PAGE_FRAME = {
  selector: '.page-frame',
  lip: { token: '--space-1', px: 4 },
  edgeProperty: '--page-edge',
  edgeColour: 'color-mix(in srgb, var(--text) 12%, var(--bg-sheet))',
  ring: '0 0 0 1px var(--page-edge)',
} as const;

/**
 * What the workspace row spends on anything but the page and the open panels' own widths, inside the
 * workspace's inset (the row's measured width, `sidebar-layout.ts`): the SEO rail and the gaps between
 * the row's sheets (the SEO rail | the SEO sheet while it is open, the SEO sidebar | the page column,
 * and the page column | the agent panel only while it is open: collapsed, the agent takes no room).
 * The sheets' edges are inside their own widths, so nothing else is counted. `rail` is the rail's width
 * now: its icons, or its names (`SIDEBAR_RAIL_NAMED_WIDTH`).
 */
export function workspaceRowChrome(open: { readonly sidebar: boolean; readonly agent: boolean }, gap: number = WORKSPACE_GAP.px, rail: number = SIDEBAR_RAIL_WIDTH): number {
  const gaps = 1 + (open.sidebar ? 1 : 0) + (open.agent ? 1 : 0);
  return rail + gaps * gap;
}

/**
 * Whether a row `workspace` CSS px wide has room for the rail's names: the named rail, the open docks at
 * their **default** widths and the page's minimum fit together. Default widths, so dragging a dock never
 * folds or unfolds the names under the pointer. Unmeasured (0): yes.
 */
export function railNamesFit(workspace: number, open: { readonly sidebar: boolean; readonly agent: boolean }, gap: number = WORKSPACE_GAP.px): boolean {
  if (workspace <= 0) return true;
  const docks = (open.sidebar ? SIDEBAR_PANEL_WIDTH : 0) + (open.agent ? AGENT_PANEL_WIDTH : 0);
  return workspace >= PAGE_MIN_WIDTH + docks + workspaceRowChrome(open, gap, SIDEBAR_RAIL_NAMED_WIDTH);
}

/** The workspace row's width in a window `contentWidth` CSS px wide: the window less the inset on either side. */
export function workspaceRowWidth(contentWidth: number): number {
  return contentWidth - 2 * workspaceGap(contentWidth);
}

/**
 * The radius main gives the tab's native view (`View.setBorderRadius`, in CSS px), so its corners are
 * the page card's:
 * - HTML fullscreen: the view fills the window, so it has no corner (0);
 * - otherwise the card's own (`PAGE_CARD_RADIUS`, 12: the card sits in the page sheet, concentric with
 *   its `SHEET_RADIUS`; it was `SHEET_RADIUS` before the page sheet), with or without a render profile.
 *   (A profile's frame took 4px off it, 8, until the render control replaced the frame: the view now
 *   fills the card without a device preset, and a device preset's view keeps the card's corner
 *   `DEVICE_FIT_INSET` inside it, `render-profile.spec.ts`.)
 */
export function pageViewRadius(view: { readonly fullscreen: boolean }): number {
  return view.fullscreen ? 0 : PAGE_CARD_RADIUS.px;
}

/**
 * The device outline a device preset draws around its view (`render-profile-view.ts`, one pixel outside
 * it, in the `DEVICE_FIT_INSET` room): its corner is the view's, grown by that pixel (derived, so it
 * follows `pageViewRadius`): 13.
 */
export const RENDER_DEVICE_OUTLINE_RADIUS = pageViewRadius({ fullscreen: false }) + 1;

/**
 * The sheets of the workspace and how each is drawn: its corner, its fill, its elevation and the edge
 * forced colours draw (they drop box-shadows and repaint fills). Inside the page frame (`PAGE_FRAME`) the
 * page card and the sheets that fill the page column in its place have no elevation: the frame's ring is
 * their edge. `border`: a transparent 1px border
 * inside the sheet's own width; `outline`: a transparent 1px outline outside its box, for the page sheet
 * (so its inset is exactly `PAGE_SHEET_INSET`), the page frame (likewise), the page card (whose box the native view covers, border
 * and all) and the sheets that fill the page column in its place. The workspace's own sheets have
 * `SHEET_RADIUS` corners, what fills the page column `PAGE_CARD_RADIUS`; each clips its content to them.
 *
 * `stylesheet` is where the sheet's fill is declared; the shape (radius, elevation, edge) of the page
 * column's sheets is one rule in `styles.css`. A fill is a Signal surface token, never a legacy alias
 * (the page card and Help's frame read `--bg-page` and the agent panel `--agent-bg` until the base
 * face's PR, specs/design-tokens.feature.md, which `removed` both).
 */
export interface WorkspaceSheet {
  readonly name: string;
  readonly selector: string;
  readonly stylesheet: string;
  readonly radius: typeof SHEET_RADIUS.token | typeof PAGE_CARD_RADIUS.token;
  readonly fill: '--bg-sheet' | '--bg-surface';
  /** A token's box-shadow; `page-edge`: `PAGE_FRAME.ring`; `none`: no box-shadow (inside the page frame). */
  readonly elevation: '--e-sheet' | '--e-ring' | 'page-edge' | 'none';
  readonly edge: 'border' | 'outline';
}

export const WORKSPACE_SHEETS = [
  { name: 'SEO rail', selector: '.seo-rail', stylesheet: 'styles.css', radius: '--r-lg', fill: '--bg-sheet', elevation: '--e-sheet', edge: 'border' },
  { name: 'SEO sheet', selector: '.seo-panel', stylesheet: 'styles.css', radius: '--r-lg', fill: '--bg-sheet', elevation: '--e-sheet', edge: 'border' },
  { name: 'page sheet', selector: '.page-sheet', stylesheet: 'styles.css', radius: '--r-lg', fill: '--bg-sheet', elevation: '--e-sheet', edge: 'outline' },
  { name: 'page frame', selector: '.page-frame', stylesheet: 'styles.css', radius: '--r-md', fill: '--bg-surface', elevation: 'page-edge', edge: 'outline' },
  { name: 'page card', selector: '.page-area', stylesheet: 'styles.css', radius: '--r-md', fill: '--bg-surface', elevation: 'none', edge: 'outline' },
  { name: 'agent panel', selector: '.agent-main', stylesheet: 'components/agent/agent.css', radius: '--r-lg', fill: '--bg-sheet', elevation: '--e-sheet', edge: 'border' },
  { name: 'DevTools drawer', selector: '.devtools', stylesheet: 'devtools.css', radius: '--r-lg', fill: '--bg-sheet', elevation: '--e-sheet', edge: 'border' },
  { name: 'History', selector: '.history-sheet', stylesheet: 'history.css', radius: '--r-md', fill: '--bg-surface', elevation: 'none', edge: 'outline' },
  { name: 'Projects', selector: '.projects-sheet', stylesheet: 'styles.css', radius: '--r-md', fill: '--bg-surface', elevation: 'none', edge: 'outline' },
  { name: 'screenshot editor', selector: '.shot-editor-sheet', stylesheet: 'styles.css', radius: '--r-md', fill: '--bg-surface', elevation: 'none', edge: 'outline' },
  { name: 'Settings', selector: '.settings-sheet', stylesheet: 'settings.css', radius: '--r-md', fill: '--bg-sheet', elevation: 'none', edge: 'outline' },
  { name: 'Help, Crawl and AI answers', selector: '.help-sheet', stylesheet: 'help.css', radius: '--r-md', fill: '--bg-surface', elevation: 'none', edge: 'outline' },
] as const satisfies readonly WorkspaceSheet[];

/**
 * The rules that collapse the page area while a sheet fills the page column (`height: 0`). Each also
 * hides it (`visibility: hidden`), or its ring and edge would draw a line along the column's foot.
 */
export const PAGE_AREA_COLLAPSES = [
  { stylesheet: 'history.css', selector: ".page-column[data-history='open'] > .page-area" },
  { stylesheet: 'styles.css', selector: '.page-column:has(> .projects-sheet) > .page-area' },
  { stylesheet: 'styles.css', selector: '.page-column:has(> .shot-editor-sheet) > .page-area' },
  { stylesheet: 'settings.css', selector: '.page-column:has(> .settings-sheet) > .page-area' },
  { stylesheet: 'help.css', selector: '.page-column:has(> .help-sheet) > .page-area' },
] as const;

/**
 * A narrow window (`workspace-layout.feature.md`, A narrow window): the window's minimum content width (CSS px,
 * `CHROME_MIN_CONTENT_WIDTH_PX`, 664) and, there, the SEO sheet's width with the agent collapsed (the row less the
 * page's minimum and `workspaceRowChrome`, with the tight gaps: 280). Below the panel's minimum the SEO body's padding is
 * `SEO_BODY_NARROW_PADDING`; the query is on the panel's content box, inside its 1px border.
 */
export const NARROW_WINDOW = {
  width: CHROME_MIN_CONTENT_WIDTH_PX,
  seoSheet: workspaceRowWidth(CHROME_MIN_CONTENT_WIDTH_PX) - PAGE_MIN_WIDTH - workspaceRowChrome({ sidebar: true, agent: false }, workspaceGap(CHROME_MIN_CONTENT_WIDTH_PX)),
} as const;
export const SEO_BODY_NARROW_PADDING = { token: '--space-1', belowContentWidth: SIDEBAR_PANEL_WIDTH_RANGE.min - 2 } as const;

/**
 * What wraps (or shrinks) under the panel's minimum (the `seo-panel` query; `workspace-layout.feature.md`, A
 * narrow window): each rule's selector, the stylesheet that holds it, and the declarations it takes there.
 * Overview's summary keeps its score beside its words, AI readiness's button going under its line;
 * Visibility's AI-readiness score row stacks (`.ai-score`).
 */
export const NARROW_PANEL_WRAPS = [
  { stylesheet: 'seo-sheet.css', selector: '.overview-hero', set: { padding: 'var(--space-3)' } },
  { stylesheet: 'seo-sheet.css', selector: '.overview-ai', set: { 'flex-wrap': 'wrap' } },
  { stylesheet: 'ai-readiness.css', selector: '.ai-score', set: { 'flex-direction': 'column', 'align-items': 'flex-start' } },
  { stylesheet: 'styles.css', selector: '.seo-section-head', set: { 'flex-wrap': 'wrap' } },
  { stylesheet: 'styles.css', selector: '.seo-toggle', set: { height: 'auto', 'min-height': 'var(--h-chip)', 'white-space': 'normal' } },
  { stylesheet: 'styles.css', selector: '.seo-action', set: { height: 'auto', 'min-height': 'var(--h-chip)', 'white-space': 'normal' } },
  // Changes: Save version goes under its two versions, a change's name over what changed; the Project picker
  // stacks and the screenshot kinds run as rows. The Inspector's facts keep a narrower name column.
  { stylesheet: 'changes-panel.css', selector: '.changes-line', set: { 'grid-template-columns': 'repeat(2, minmax(0, 1fr))' } },
  { stylesheet: 'changes-panel.css', selector: '.changes-change', set: { 'grid-template-columns': 'minmax(0, 1fr)' } },
  { stylesheet: 'inspector-panel.css', selector: '.inspector-facts', set: { 'grid-template-columns': '80px minmax(0, 1fr)' } },
  { stylesheet: 'styles.css', selector: '.changes-project', set: { 'flex-direction': 'column', 'align-items': 'stretch' } },
  { stylesheet: 'styles.css', selector: '.changes-shot-kinds', set: { 'grid-auto-flow': 'row', 'border-radius': 'var(--r-lg)' } },
] as const;
