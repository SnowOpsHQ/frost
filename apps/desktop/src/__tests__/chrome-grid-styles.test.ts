// Layout regression guards. Context: specs/browser-chrome.feature.md (Layout: the chrome's rows), specs/help.feature.md and
// specs/account-settings.feature.md (sheets over the page column hide the find bar), specs/agent-data.feature.md
// (the chat list's and skill library's search fields), specs/data-sources.feature.md, specs/ai-answers.feature.md and
// specs/site-crawl.feature.md (screen-reader text inside the sheets' scroll boxes; AI answers' "Reach through" selects),
// specs/workspace-layout.feature.md (the workspace's floating sheets, its gaps and the page card).
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { SIGNAL_TOKENS } from '@app/specs/design-tokens.spec';
import { DEVICE_FIT_INSET } from '@app/specs/render-profile.spec';
import { PAGE_MIN_WIDTH, SIDEBAR_RAIL_WIDTH } from '@app/specs/seo-sidebar.spec';
import { ACTIVE_TAB_MIN_WIDTH_PX, ADDRESS_MAX_WIDTH_PX, CHROME_ROW, FOLDER_TAB, PAGE_HEADER_HEIGHT_PX, PAGE_HEADER_LEAST_WIDTH_PX, TAB_MIN_WIDTH_PX } from '@app/specs/tabs.spec';
import { TITLE_BAR_OVERLAY_COLOURS, WINDOW_DRAG_STRIP_PX } from '@app/specs/title-bar.spec';
import {
  NARROW_PANEL_WRAPS,
  NARROW_WINDOW,
  PAGE_AREA_COLLAPSES,
  PAGE_CARD_RADIUS,
  PAGE_FRAME,
  PAGE_SHEET_INSET,
  pageViewRadius,
  RENDER_DEVICE_OUTLINE_RADIUS,
  SEO_BODY_NARROW_PADDING,
  SHEET_RADIUS,
  TIGHT_WORKSPACE_BELOW,
  WORKSPACE_GAP,
  WORKSPACE_GAP_TIGHT,
  workspaceGap,
  WORKSPACE_SHEETS,
  workspaceRowChrome,
  workspaceRowWidth,
} from '@app/specs/workspace-layout.spec';

const RENDERER = fileURLToPath(new URL('../renderer/', import.meta.url));
const read = (relative: string) => readFileSync(`${RENDERER}${relative}`, 'utf8');
const CSS_FILES = (readdirSync(RENDERER, { recursive: true }) as string[]).filter((name) => name.endsWith('.css')).map((name) => name.replaceAll('\\', '/'));

/** Every rule (selector list and declarations) of a stylesheet, comments stripped; nested `@media` rules included. */
function rules(css: string): { selector: string; body: string }[] {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({ selector: match[1]!.trim(), body: match[2]! }));
}

/** The declarations of the rule whose selector is exactly `selector` in `file`. */
function rule(file: string, selector: string): string {
  const found = rules(read(file)).find((r) => r.selector === selector);
  expect(found, `${file}: ${selector}`).toBeDefined();
  return found!.body;
}

test('chrome-grid-has-a-row-per-slot', () => {
  const tracks = rule('styles.css', '.chrome').match(/grid-template-rows:\s*([^;]+);/)![1]!;
  // Top-level tracks (a `minmax(…)` is one).
  const rows = tracks.replace(/\([^)]*\)/g, '()').trim().split(/\s+/);
  expect(rows.at(-2)).toBe('minmax()');
  expect(rows.at(-1)).toBe('var()');
  // App.tsx: the chrome's direct children (one JSX element per line at its children's indent).
  const app = read('App.tsx');
  const start = app.indexOf('<div className="chrome">');
  const body = app.slice(start, app.lastIndexOf('</div>'));
  const slots = body.split('\n').filter((line) => /^ {6}<[A-Za-z]/.test(line));
  expect(slots.length).toBe(rows.length);
  expect(slots.at(-2)).toContain('className="workspace-stack"');
  expect(slots.at(-1)).toContain('<StatusBar');
  // The only other child is the fullscreen notice, which is out of the grid's flow.
  const others = body.split('\n').filter((line) => /^ {6}\{(?!\/\*)/.test(line));
  expect(others).toEqual([expect.stringContaining('<FullscreenNotice')]);
  expect(rule('styles.css', '.fullscreen-notice')).toMatch(/position:\s*fixed;/);
  // The workspace and the status bar are pinned to the last two rows, counted from the end.
  expect(rule('styles.css', '.chrome > .workspace-stack')).toMatch(/grid-row:\s*-3;/);
  expect(rule('styles.css', '.chrome > .status-bar')).toMatch(/grid-row:\s*-2;/);
});

test('chrome-row-is-one-fixed-track', () => {
  // specs/tabs.feature.md (The chrome row): the toolbar is one --h-chrome row, the grid's first track.
  const tracks = rule('styles.css', '.chrome').match(/grid-template-rows:\s*([^;]+);/)![1]!.trim();
  expect(tracks.split(/\s+/)[0]).toBe('var(--h-chrome)');
  const app = read('App.tsx');
  const body = app.slice(app.indexOf('<div className="chrome">'));
  const first = body.split('\n').find((line) => /^ {6}<[A-Za-z]/.test(line));
  expect(first).toMatch(/^ {6}<ChromeRow\b/);
  const row = rule('styles.css', '.chrome-row');
  expect(row).toMatch(/display:\s*flex;/);
  expect(row).not.toMatch(/flex-wrap:\s*wrap/);
  // It clips: never a scroll container that focus could scroll.
  expect(row).toMatch(/overflow:\s*clip;/);
  expect(row).not.toMatch(/overflow(-x)?:\s*(hidden|auto|scroll);/);
  // The tools and their groups never shrink.
  for (const fixed of ['.nav-buttons', '.chrome-tools', '.tool', '.new-tab']) expect(rule('styles.css', fixed), fixed).toMatch(/flex:\s*none;/);
  // The address bar is the one item that shrinks: ADDRESS_MAX_WIDTH_PX at most, centred by its auto
  // margins (the row's free space: no spacer elements), down to nothing but its padding and border.
  expect(row).toMatch(new RegExp(`--address-max:\\s*${ADDRESS_MAX_WIDTH_PX}px;`));
  const address = rule('styles.css', '.address');
  expect(address).toMatch(/flex:\s*0 1 var\(--address-max\);/);
  expect(address).toMatch(/margin-inline:\s*auto;/);
  expect(address).toMatch(/min-width:\s*0;/);
  // Its badge and input never spill out of it at a narrow width.
  expect(address).toMatch(/overflow:\s*hidden;/);
  // The address bar's text --space-2 from its badge (ADDRESS_MIN_WIDTH_PX counts on it).
  expect(address).toMatch(/gap:\s*var\(--space-2\);/);
  // A fixed --space-6 ends the navigation group and starts the toggle group: the row's own drag room.
  expect(rule('styles.css', '.nav-buttons')).toMatch(/margin-inline-end:\s*var\(--space-6\);/);
  expect(rule('styles.css', '.chrome-tools')).toMatch(/margin-inline-start:\s*var\(--space-6\);/);
  // The tabs' width rules left the row (ADDRESS_BASIS_PX, --row-free, --active-tab-room are gone).
  for (const gone of ['--address-basis', '--row-free', '--active-tab-room', '--tab-min', '--active-tab-min', '--one-tab']) expect(row, gone).not.toContain(gone);
  const css = read('styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const gone of ['--address-basis', '--row-free', '--active-tab-room']) expect(css, gone).not.toContain(gone);
  // The two rows' classes are gone from every stylesheet.
  const stale = CSS_FILES.flatMap((file) =>
    rules(read(file))
      .filter(({ selector }) => /\.(tabstrip|toolbar)(?![\w-])/.test(selector))
      .map(({ selector }) => `${file}: ${selector}`),
  );
  expect(stale).toEqual([]);
});

test('page-header-holds-the-tabs', () => {
  // specs/tabs.feature.md (The page header): PAGE_HEADER_HEIGHT_PX at the top of the page sheet, its own
  // size container, clipping rather than scrolling; the tab-width variables are its own.
  const header = rule('styles.css', '.page-header');
  expect(header).toMatch(new RegExp(`height:\\s*${PAGE_HEADER_HEIGHT_PX}px;`));
  expect(header).toMatch(/flex:\s*none;/);
  expect(header).toMatch(/container-type:\s*inline-size;/);
  expect(header).toMatch(/overflow:\s*clip;/);
  // The tablist reaches the frame's lip under the header (a focused tab's ring is drawn whole there).
  expect(header).toMatch(new RegExp(`overflow-clip-margin:\\s*var\\(${PAGE_FRAME.lip.token}\\);`));
  // The tablist starts at the frame's top-left corner's end: the sheet's inset and the frame's radius.
  expect(header).toMatch(/padding:\s*0 var\(--space-1\) 0 calc\(var\(--space-1\) \+ var\(--r-md\)\);/);
  expect(PAGE_SHEET_INSET.px + PAGE_CARD_RADIUS.px).toBe(FOLDER_TAB.listStart);
  expect(header).toMatch(new RegExp(`--tab-min:\\s*${TAB_MIN_WIDTH_PX}px;`));
  expect(header).toMatch(new RegExp(`--active-tab-min:\\s*${ACTIVE_TAB_MIN_WIDTH_PX}px;`));
  // The tablist's least width: the active tab, whole, and its flares' and ring's room.
  expect(header).toMatch(/--one-tab:\s*calc\(var\(--active-tab-min\) \+ 2 \* var\(--space-4\)\);/);
  // Tabs are folder tabs that shrink to their minimum (the active one to a readable one), then the tablist scrolls.
  const tab = rule('styles.css', '.tab');
  expect(tab).toMatch(new RegExp(`height:\\s*var\\(${FOLDER_TAB.height.token}\\);`));
  expect(tab).toMatch(new RegExp(`border-radius:\\s*var\\(${FOLDER_TAB.radius.token}\\) var\\(${FOLDER_TAB.radius.token}\\) 0 0;`));
  expect(tab).toMatch(/border:\s*1px solid transparent;/);
  expect(tab).toMatch(/min-width:\s*var\(--tab-min\);/);
  // A label --space-1 from its × (ACTIVE_TAB_MIN_WIDTH_PX counts on it).
  expect(tab).toMatch(/gap:\s*var\(--space-1\);/);
  expect(rule('styles.css', ".tab[data-active='true']")).toMatch(/min-width:\s*var\(--active-tab-min\);/);
  const tablist = rule('styles.css', '.tabs');
  // It takes all the room New tab does not: the header holds nothing else.
  expect(tablist).toMatch(/flex:\s*1 1 0;/);
  expect(tablist).toMatch(/overflow-x:\s*auto;/);
  expect(tablist).toMatch(/min-width:\s*var\(--one-tab\);/);
  // The header's height and the lip under it: room for a focused tab's 4px ring above the tabs and under
  // their feet (on the lip), and the flares and ring at either end, also when focus scrolls a tab into view.
  expect(tablist).toMatch(new RegExp(`height:\\s*calc\\(100% \\+ var\\(${PAGE_FRAME.lip.token}\\)\\);`));
  expect(tablist).toMatch(/align-self:\s*flex-start;/);
  expect(tablist).toMatch(/align-items:\s*flex-end;/);
  expect(tablist).toMatch(new RegExp(`padding:\\s*var\\(--space-2\\) var\\(${FOLDER_TAB.listPadding.token}\\) var\\(${PAGE_FRAME.lip.token}\\);`));
  expect(tablist).toMatch(new RegExp(`scroll-padding-inline:\\s*var\\(${FOLDER_TAB.listPadding.token}\\);`));
  const token = (name: string) => Number(Object.values(SIGNAL_TOKENS).flat().find((t) => t.name === name)?.light.replace('px', ''));
  expect(token(FOLDER_TAB.height.token)).toBe(FOLDER_TAB.height.px);
  expect(token(FOLDER_TAB.radius.token)).toBe(FOLDER_TAB.radius.px);
  expect(token(FOLDER_TAB.flare.token)).toBe(FOLDER_TAB.flare.px);
  expect(token(FOLDER_TAB.listPadding.token)).toBe(FOLDER_TAB.listPadding.px);
  expect(token(PAGE_FRAME.lip.token)).toBe(PAGE_FRAME.lip.px);
  expect(token(FOLDER_TAB.height.token) + token('--space-2')).toBe(PAGE_HEADER_HEIGHT_PX);
  // The first tab starts where its flare ends on the frame's straight top edge, with room to spare.
  expect(FOLDER_TAB.listStart + FOLDER_TAB.listPadding.px).toBe(FOLDER_TAB.firstTabInset);
  expect(FOLDER_TAB.firstTabInset - FOLDER_TAB.flare.px).toBeGreaterThan(PAGE_SHEET_INSET.px + PAGE_CARD_RADIUS.px);
  // ... and a focused tab's ring fits beside it at either end of the tablist.
  expect(FOLDER_TAB.listPadding.px).toBeGreaterThanOrEqual(FOLDER_TAB.flare.px + 4);
  // The header's least width.
  expect(FOLDER_TAB.listStart + token('--space-1') + ACTIVE_TAB_MIN_WIDTH_PX + 2 * FOLDER_TAB.listPadding.px + token('--space-1') + token('--h-chip')).toBe(PAGE_HEADER_LEAST_WIDTH_PX);
  expect(PAGE_HEADER_LEAST_WIDTH_PX).toBeLessThanOrEqual(PAGE_MIN_WIDTH);
  // New tab is --h-chip too, so its ring fits.
  expect(rule('styles.css', '.new-tab')).toMatch(/height:\s*var\(--h-chip\);/);
});

test('active-tab-is-the-frame', () => {
  // specs/tabs.feature.md (The page header: folder tabs): the active tab's flares carry the frame's edge
  // round from its sides onto the frame's top edge, filled with the frame's fill outside their curve.
  const R = `var(${FOLDER_TAB.flare.token})`;
  // The active tab's foot has no border (1px of padding in its place), so its padding box's foot, which the
  // flares are placed from, is its own foot at any scale factor (a border's width snaps to device pixels).
  const active = resolved(['styles.css'], ".tab[data-active='true']");
  expect(active.get('border-bottom-width')).toBe('0');
  expect(active.get('padding-bottom')).toBe('1px');
  // Its fill shows with its outline, at once: only its label's colour eases.
  expect(active.get('transition')).toBe('color var(--dur-fast) var(--ease-out)');
  // What both flares share.
  for (const which of ['::before', '::after'] as const) {
    const both = resolved(['styles.css'], `.tab[data-active='true']${which}`);
    // Drawn at all: a pseudo-element without `content` generates no box.
    expect(both.get('content'), which).toBe("''");
    expect(both.get('position'), which).toBe('absolute');
    expect(both.get('width'), which).toBe(R);
    expect(both.get('height'), which).toBe(R);
    // Their foot is the tab's foot.
    expect(both.get('bottom'), which).toBe('0');
    expect(both.get('border'), which).toBe(`0 solid var(${PAGE_FRAME.edgeProperty})`);
    expect(both.get('border-bottom-width'), which).toBe('1px');
    expect(both.get('clip-path'), which).toBe('inset(0)');
    expect(both.get('pointer-events'), which).toBe('none');
  }
  const fill = (x: string) => `${x} calc(${R} / 2) 0 calc(${R} / 2) var(--bg-surface)`;
  for (const [side, rules, offset, edge, corner] of [
    ['left', resolved(['styles.css'], ".tab[data-active='true']::before"), `calc(${R} / 2)`, 'border-right-width', 'border-bottom-right-radius'],
    ['right', resolved(['styles.css'], ".tab[data-active='true']::after"), `calc(-1 * ${R} / 2)`, 'border-left-width', 'border-bottom-left-radius'],
  ] as const) {
    // Outside the tab, on its side: the left flare's right edge on the tab's padding box's left edge.
    expect(rules.get(side === 'left' ? 'right' : 'left'), side).toBe('100%');
    expect(rules.get(edge), side).toBe('1px');
    expect(rules.get(corner), side).toBe(R);
    expect(rules.get('box-shadow'), side).toBe(fill(offset));
  }
  // A focused tab draws no flares: they would cut its ring's sides at its foot.
  expect(resolved(['styles.css'], '.tab:has(.tab-main:focus-visible)::before').get('display')).toBe('none');
  expect(resolved(['styles.css'], '.tab:has(.tab-main:focus-visible)::after').get('display')).toBe('none');
});

test('new-tab-ends-the-header', () => {
  // specs/tabs.feature.md (Behaviour: "+" is the tablist's next sibling, not inside its scroller): the
  // tablist takes the rest of the header, so "+" sits at the header's end with one tab or many, and stays in
  // view once the tablist scrolls. The rendered order (tablist, "+") is `page-header-dom-order`
  // (renderer/__tests__/chrome-row.test.ts).
  const button = rule('styles.css', '.new-tab');
  expect(button).toMatch(/flex:\s*none;/);
  // No margin of its own: the tablist's end padding (its ring room) is the gap before it.
  expect(button).not.toMatch(/margin/);
  // Never pinned over the tabs: the tablist's scroller holds tabs only.
  const sticky = rules(read('styles.css')).filter(({ selector, body }) => /\.(tabs|new-tab)\b/.test(selector) && /position:\s*sticky/.test(body));
  expect(sticky).toEqual([]);
});

test('title-bar-overlay-colours-are-the-row-tokens', () => {
  // specs/tabs.feature.md (The row is the window's title bar): Windows draws its caption buttons on the
  // row's background with the tools' icon colour, light and dark, from title-bar.spec.ts's literals.
  const tokens = read('tokens.css');
  const dark = tokens.indexOf('@media (prefers-color-scheme: dark)');
  expect(dark).toBeGreaterThan(0);
  const hex = (css: string, name: string) => css.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6});`))?.[1]?.toLowerCase();
  const theme = (css: string) => ({ color: hex(css, '--bg-window'), symbolColor: hex(css, '--text-muted') });
  expect(theme(tokens.slice(0, dark))).toEqual(TITLE_BAR_OVERLAY_COLOURS.light);
  expect(theme(tokens.slice(dark))).toEqual(TITLE_BAR_OVERLAY_COLOURS.dark);
  // …and those are the row's colours.
  expect(rule('styles.css', '.chrome-row')).toMatch(/background:\s*var\(--bg-window\);/);
  expect(rule('styles.css', '.tool')).toMatch(/color:\s*var\(--text-muted\);/);
});

test('chrome-row-pads-by-the-window-controls', () => {
  // specs/tabs.feature.md (The row is the window's title bar): the Window Controls Overlay's variables,
  // present on macOS and Windows and absent on Linux (each falls back so its inset is 0).
  const row = rule('styles.css', '.chrome-row');
  expect(row).toMatch(/--controls-start:\s*env\(titlebar-area-x, 0px\);/);
  expect(row).toMatch(/--controls-end:\s*max\(0px, 100vw - env\(titlebar-area-x, 0px\) - env\(titlebar-area-width, 100vw\)\);/);
  expect(row).toMatch(new RegExp(`--drag-strip:\\s*${WINDOW_DRAG_STRIP_PX}px;`));
  expect(row).toMatch(/padding-block:\s*0;/);
  // The traffic lights' zone, or --space-4 where there is none.
  expect(row).toMatch(/padding-left:\s*max\(var\(--space-4\), var\(--controls-start\)\);/);
  // The caption buttons and the drag strip beside them, or --space-4 where there are none.
  expect(row).toMatch(/padding-right:\s*calc\(var\(--space-4\) \+ var\(--controls-end\) \+ sign\(var\(--controls-end\)\) \* \(var\(--drag-strip\) - var\(--space-4\)\)\);/);
  expect(row).not.toMatch(/(^|;)\s*padding:/);
});

test('only-the-chrome-row-sets-app-region', () => {
  // specs/tabs.feature.md (The row is the window's title bar: dragging): the row drags; each of its
  // children but the loading line does not; no other rule names it (the page header never drags).
  const setters = CSS_FILES.flatMap((file) =>
    rules(read(file))
      .filter(({ body }) => /(^|[\s;])(-webkit-)?app-region\s*:/.test(body))
      .map(({ selector, body }) => `${file}: ${selector.replace(/\s+/g, ' ')} → ${[...body.matchAll(/app-region\s*:\s*([^;]+);/g)].map((m) => m[1]!.trim()).join(' ')}`),
  );
  expect(setters).toEqual(['styles.css: .chrome-row → drag', 'styles.css: .chrome-row > :not(.progress) → no-drag']);
});

test('no-style-drops-a-chrome-slot', () => {
  // A slot that leaves the layout (display: none) moves every later child up one track: with a sheet
  // open, the status bar landed in the page's row and the workspace in an `auto` one. Sheets hide what
  // is inside a slot instead (`.find-slot > *`).
  expect(CSS_FILES.length).toBeGreaterThanOrEqual(5);
  const offenders: string[] = [];
  for (const file of CSS_FILES)
    for (const { selector, body } of rules(read(file))) {
      if (!/display:\s*none/.test(body)) continue;
      for (const one of selector.split(',')) if (/\.chrome\b[^>]*>\s*[^\s>]+$/.test(one.trim())) offenders.push(`${file}: ${one.trim()}`);
    }
  expect(offenders).toEqual([]);
  // The sheets that hide the find bar still do, by its content.
  expect(rule('help.css', '.chrome:has(.help-sheet) > .find-slot > *')).toMatch(/display:\s*none;/);
  expect(rule('settings.css', '.chrome:has(.settings-sheet) > .find-slot > *')).toMatch(/display:\s*none;/);
});

test('agent-text-fields-hold-their-height', () => {
  // The search fields (the composer's skills, the chat list, the skill library) sit in column flex boxes,
  // where `flex: 1` would size their height from 0; the field keeps the height of the panel's selects,
  // Signal's --h-control (specs/design-tokens.feature.md, The agent panel).
  const shared = rule('components/agent/agent.css', '.agent-select,\n.agent-text-field');
  expect(shared).toMatch(/height:\s*var\(--h-control\);/);
  const field = rule('components/agent/agent.css', '.agent-text-field');
  expect(field).toMatch(/min-height:\s*var\(--h-control\);/);
  expect(field).toMatch(/max-height:\s*var\(--h-control\);/);
});

test('screenshot-swatch-has-no-button-face-and-keeps-its-outline', () => {
  // Council round 2 (specs/screenshot.feature.md, Editing): the swatch's colour is an SVG fill, so the
  // button paints no background of its own (no grey ButtonFace ring), and the outline that keeps a
  // light swatch visible is the circle's stroke, in a token colour (no literal colour here).
  const swatch = rules(read('styles.css')).filter((r) => r.selector === '.shot-editor-swatch').map((r) => r.body).join('\n');
  expect(swatch).toMatch(/background:\s*none;/);
  expect(swatch).toMatch(/color:\s*var\(--[a-z-]+\);/);
  const editor = readFileSync(`${RENDERER}components/changes/ScreenshotEditor.tsx`, 'utf8');
  expect(editor).toMatch(/<circle[^>]*fill=\{each\}[^>]*stroke="currentColor"/);
});

test('screen-reader-text-stays-inside-sheet-scroll-boxes', () => {
  // Text for screen readers only is absolutely positioned. With no positioned ancestor it is laid out
  // against the window, below the fold of a long sheet: the page itself became scrollable and Settings'
  // `scrollIntoView` moved the whole app up. Each sheet's scroll box is positioned, so it stays inside.
  expect(rule('settings.css', '.settings-content')).toMatch(/position:\s*relative;/);
  expect(rule('help.css', '.help-body')).toMatch(/position:\s*relative;/);
  expect(rule('styles.css', '.projects-list,\n.projects-main')).toMatch(/position:\s*relative;/);
  // One visually-hidden pattern for the renderer: 1 px, clipped, nothing showing past it.
  const hidden = rule('styles.css', '.visually-hidden');
  for (const declaration of [/position:\s*absolute;/, /width:\s*1px;/, /height:\s*1px;/, /overflow:\s*hidden;/, /clip:\s*rect\(0 0 0 0\);/, /white-space:\s*nowrap;/]) expect(hidden).toMatch(declaration);
  // Settings' own copy is gone: its sections use `.visually-hidden`.
  const sources = (readdirSync(RENDERER, { recursive: true }) as string[]).filter((name) => /\.(tsx?|css)$/.test(name) && !name.includes('__tests__'));
  expect(sources.filter((name) => read(name.replaceAll('\\', '/')).includes('settings-sr'))).toEqual([]);
  expect(read('settings-data-sources.tsx')).toContain('className="visually-hidden"');
});

test('ai-answers-reach-through-selects-share-one-width', () => {
  // Each engine's "Reach through" select sits in a fixed column (the Engine select's 280 px), not sized
  // by its label, so the rows' selects are one width.
  const row = rule('ai-answers.css', '.ai-answers-engine');
  expect(row).toMatch(/display:\s*grid;/);
  expect(row).toMatch(/grid-template-columns:\s*minmax\(0, 280px\) minmax\(0, 1fr\);/);
  expect(rule('ai-answers.css', '.ai-answers-form')).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\) minmax\(0, 280px\);/);
  // The Engine select's caveat sits under it, in its column.
  expect(rule('ai-answers.css', '.ai-answers-engine-caveat')).toMatch(/grid-column:\s*2;/);
});

test('crawl-run-state-wraps-a-long-pause-reason', () => {
  // A run's state can carry a long pause reason ("Paused: frost could not read the site's robots.txt.
  // Resume to try again."): in a narrow sheet it wraps under the start URL instead of overflowing the run card.
  expect(rule('crawl.css', '.crawl-run-head')).toMatch(/flex-wrap:\s*wrap/);
  const state = rule('crawl.css', '.crawl-run-state');
  expect(state).not.toMatch(/flex:\s*none/);
  expect(state).toMatch(/min-width:\s*0/);
  expect(state).toMatch(/overflow-wrap:\s*anywhere/);
});

// ---- The workspace's layout (specs/workspace-layout.feature.md) ------------------------------------

/** Top-level rules only (comments and `@media` / `@supports` / `@container` blocks dropped), in file order. */
function topRules(file: string): { selector: string; body: string }[] {
  let plain = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
  // Nested blocks: drop each at-rule's whole block, innermost first.
  for (let before = ''; before !== plain; ) {
    before = plain;
    plain = plain.replace(/@(?:media|supports|container)[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  }
  return [...plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({ selector: match[1]!.trim(), body: match[2]! }));
}

/** A selector list split on its top-level commas. */
function selectorsOf(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < list.length; i += 1) {
    const ch = list[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    else if (ch === ',' && depth === 0) {
      out.push(list.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(list.slice(start).trim());
  return out;
}

/**
 * The declarations `selector` (exactly, in any rule's selector list) gets from `files`, in that order
 * (feature stylesheets load before styles.css, so styles.css goes last): the last one wins.
 */
function resolved(files: readonly string[], selector: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const file of files)
    for (const { selector: list, body } of topRules(file)) {
      if (!selectorsOf(list).includes(selector)) continue;
      for (const [, property, value] of body.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)) out.set(property!, value!.replace(/\s+/g, ' ').trim());
    }
  return out;
}

const GAP = `var(${WORKSPACE_GAP.token})`;

test('workspace-layout-values', () => {
  const token = (name: string) => Object.values(SIGNAL_TOKENS).flat().find((t) => t.name === name)?.light;
  expect(token(WORKSPACE_GAP.token)).toBe(`${WORKSPACE_GAP.px}px`);
  expect(token(SHEET_RADIUS.token)).toBe(`${SHEET_RADIUS.px}px`);
  // Collapsed, the agent takes no room: no rail and no page | agent gap.
  expect(workspaceRowChrome({ sidebar: true, agent: false })).toBe(SIDEBAR_RAIL_WIDTH + 2 * WORKSPACE_GAP.px);
  expect(workspaceRowChrome({ sidebar: false, agent: false })).toBe(SIDEBAR_RAIL_WIDTH + WORKSPACE_GAP.px);
  expect(workspaceRowChrome({ sidebar: true, agent: true })).toBe(SIDEBAR_RAIL_WIDTH + 3 * WORKSPACE_GAP.px);
  expect(workspaceRowChrome({ sidebar: false, agent: true })).toBe(SIDEBAR_RAIL_WIDTH + 2 * WORKSPACE_GAP.px);
  expect(workspaceRowWidth(1280)).toBe(1280 - 2 * WORKSPACE_GAP.px);
  // The window's minimum: the SEO sheet with the agent collapsed (specs/workspace-layout.feature.md, A narrow window).
  expect(NARROW_WINDOW).toEqual({ width: 664, seoSheet: 280 });
  // Tight gaps where, with --space-3 ones and the agent collapsed, the SEO sheet would fall under its minimum.
  expect(TIGHT_WORKSPACE_BELOW).toBe(700);
  expect(token(WORKSPACE_GAP_TIGHT.token)).toBe(`${WORKSPACE_GAP_TIGHT.px}px`);
  expect([workspaceGap(699), workspaceGap(700), workspaceGap(776), workspaceGap(664), workspaceGap(626), workspaceGap(588)]).toEqual([4, 8, 8, 4, 4, 4]);
  expect(workspaceRowWidth(664)).toBe(656);
  expect(workspaceRowChrome({ sidebar: true, agent: false }, 4)).toBe(SIDEBAR_RAIL_WIDTH + 8);
  // The earlier minimums (626px with the agent's toggle alone, 588px before it), which a tiling window manager may still impose: the sheet is 242px and 204px.
  expect(workspaceRowWidth(626) - 320 - workspaceRowChrome({ sidebar: true, agent: false }, workspaceGap(626))).toBe(242);
  expect(workspaceRowWidth(588) - 320 - workspaceRowChrome({ sidebar: true, agent: false }, workspaceGap(588))).toBe(204);
  expect(SEO_BODY_NARROW_PADDING).toEqual({ token: '--space-1', belowContentWidth: 298 });
  // The page card's corner (PAGE_CARD_RADIUS), concentric with the page sheet's, with or without a render profile.
  expect(pageViewRadius({ fullscreen: false })).toBe(12);
  expect(pageViewRadius({ fullscreen: true })).toBe(0);
  // A device preset's outline, one pixel outside its view (in the DEVICE_FIT_INSET room, so never clipped), follows its corner.
  expect(DEVICE_FIT_INSET).toBeGreaterThanOrEqual(2);
  expect(RENDER_DEVICE_OUTLINE_RADIUS).toBe(pageViewRadius({ fullscreen: false }) + 1);
  expect(RENDER_DEVICE_OUTLINE_RADIUS).toBe(13);
  expect(read('components/RenderProfile.tsx')).toMatch(/<rect className="render-outline-device"[^>]*rx=\{RENDER_DEVICE_OUTLINE_RADIUS\}/);
});

test('workspace-is-padded-and-gapped', () => {
  const stack = resolved(['styles.css'], '.workspace-stack');
  expect(stack.get('padding')).toBe(`0 ${GAP}`);
  // It clips its sheets' ink 1px outside itself: their rings show, their shadows stay out of the chrome row.
  expect(stack.get('overflow')).toBe('clip');
  expect(stack.get('overflow-clip-margin')).toBe('1px');
  const row = resolved(['styles.css'], '.workspace');
  expect(row.get('gap')).toBe(GAP);
  const seo = resolved(['styles.css'], '.seo');
  expect(seo.get('gap')).toBe(GAP);
  // The wrappers and the status bar draw nothing of their own, and the workspace never clips the sheets' edges.
  const plain: [string, string[]][] = [
    ['.workspace', ['styles.css']],
    ['.seo', ['styles.css']],
    ['.agent', ['components/agent/agent.css', 'styles.css']],
    ['.status-bar', ['styles.css']],
  ];
  expect([...stack.keys()].filter((property) => /^(border|background|box-shadow|outline)/.test(property))).toEqual([]);
  for (const [selector, files] of plain) {
    const own = resolved(files, selector);
    const drawn = [...own.keys()].filter((property) => /^(border|background|box-shadow|outline)/.test(property) || (/^overflow/.test(property) && own.get(property) !== 'visible'));
    expect(drawn, selector).toEqual([]);
  }
  // The gaps replace the rules: no --divider edge on a sheet or a wrapper.
  for (const selector of ['.workspace-stack', '.seo', '.seo-panel', '.seo-rail', '.agent', '.agent-main', '.status-bar', '.devtools', '.projects-sheet', ".projects-sheet[data-running='true']", '.palette-sheet'])
    for (const [property, value] of resolved(['components/agent/agent.css', 'styles.css'], selector))
      expect(/^border/.test(property) && value.includes('--divider'), `${selector} { ${property}: ${value} }`).toBe(false);
  // The command palette's band: transparent (the page sheet shows through), the page sheet's inset between
  // its card and the page card under it; a Projects run's band stands as far off the page card. The
  // DevTools drawer stands the workspace's gap under the row.
  const INSET = `var(${PAGE_SHEET_INSET.token})`;
  expect(resolved(['styles.css'], '.palette-sheet').get('padding')).toBe(`0 ${INSET} ${INSET}`);
  expect(resolved(['styles.css'], '.palette-sheet').get('background')).toBe('transparent');
  expect(resolved(['styles.css'], '.palette').get('border-radius')).toBe(`var(${PAGE_CARD_RADIUS.token})`);
  expect(resolved(['styles.css'], ".projects-sheet[data-running='true']").get('margin-bottom')).toBe(INSET);
  // Inside the page frame the bands above the page share its fill, and the page card draws no ring: each
  // carries the frame's edge so it stands off a white page (workspace-layout.feature.md, cases 3 and 6).
  expect(resolved(['styles.css'], ".projects-sheet[data-running='true']").get('box-shadow')).toBe(`0 1px 0 var(${PAGE_FRAME.edgeProperty})`);
  // ... as a straight rule across the frame: the band's foot is square.
  for (const corner of ['border-bottom-right-radius', 'border-bottom-left-radius']) expect(resolved(['styles.css'], ".projects-sheet[data-running='true']").get(corner), corner).toBe('0');
  expect(resolved(['styles.css'], '.render-notes').get('border')).toBe(`1px solid var(${PAGE_FRAME.edgeProperty})`);
  expect(resolved(['styles.css'], '.devtools').get('margin-top')).toBe(GAP);
  expect(resolved(['styles.css'], '.devtools').get('max-height')).toBe(`calc(100% - var(--devtools-page-min) - ${GAP})`);
});

test('sheets-are-rounded-and-raised', () => {
  expect(WORKSPACE_SHEETS.length).toBe(12);
  // The page sheet and the workspace's other sheets at --r-lg; the page frame and what fills the page column at --r-md.
  expect(WORKSPACE_SHEETS.filter((sheet) => sheet.radius === PAGE_CARD_RADIUS.token).map((sheet) => sheet.selector)).toEqual([
    '.page-frame',
    '.page-area',
    '.history-sheet',
    '.projects-sheet',
    '.shot-editor-sheet',
    '.settings-sheet',
    '.help-sheet',
  ]);
  for (const sheet of WORKSPACE_SHEETS) if (sheet.radius !== PAGE_CARD_RADIUS.token) expect(sheet.radius, sheet.name).toBe(SHEET_RADIUS.token);
  for (const sheet of WORKSPACE_SHEETS) {
    const files = sheet.stylesheet === 'styles.css' ? ['styles.css'] : [sheet.stylesheet, 'styles.css'];
    const own = resolved(files, sheet.selector);
    expect(own.get('border-radius'), sheet.name).toBe(`var(${sheet.radius})`);
    expect(own.get('background'), sheet.name).toBe(`var(${sheet.fill})`);
    if (sheet.elevation === 'none') expect(own.has('box-shadow'), sheet.name).toBe(false);
    else expect(own.get('box-shadow'), sheet.name).toBe(sheet.elevation === 'page-edge' ? PAGE_FRAME.ring : `var(${sheet.elevation})`);
    // The edge forced colours draw: a whole-pixel transparent border inside the sheet, or an outline outside it.
    expect(own.get(sheet.edge), sheet.name).toBe('1px solid transparent');
    if (sheet.edge === 'outline') expect(own.has('border'), sheet.name).toBe(false);
    // It clips its content to its corners (`clip`, or the scroll box it already was).
    expect(['clip', 'hidden', 'auto'], sheet.name).toContain(own.get('overflow'));
  }
  // Each sheet's own rule is where its fill lives (the page column's sheets share one shape rule).
  for (const sheet of WORKSPACE_SHEETS) expect(resolved([sheet.stylesheet], sheet.selector).get('background'), sheet.name).toBe(`var(${sheet.fill})`);
  // A rail's items keep their place inside its border.
  expect(resolved(['styles.css'], '.seo-rail').get('padding')).toBe('calc(var(--space-3) - 1px) 0');
  // The collapsed agent has no sheet: its toggle's badge is cut out of the chrome row's fill.
  expect(resolved(['components/agent/agent.css'], '.agent-toggle-badge').get('box-shadow')).toBe('0 0 0 2px var(--bg-window)');
  // The SEO sheet's body: the canvas's 16px in.
  expect(resolved(['styles.css'], '.seo-body').get('padding')).toBe('var(--space-5)');
});

test('page-sheet-holds-the-header-and-the-page-column', () => {
  // specs/workspace-layout.feature.md (The page sheet): the sheet takes the page's place in the workspace
  // row and keeps PAGE_MIN_WIDTH (its outer width); the page column inside it is PAGE_SHEET_INSET in from
  // its sides and foot, in one padding, and neither it nor the page area keeps a minimum of its own.
  const sheet = resolved(['styles.css'], '.page-sheet');
  expect(sheet.get('display')).toBe('flex');
  expect(sheet.get('flex-direction')).toBe('column');
  expect(sheet.get('flex')).toBe('1 1 auto');
  expect(sheet.get('min-width')).toBe('min(var(--page-min-width), 100%)');
  expect(sheet.get('min-height')).toBe('0');
  expect(sheet.get(PAGE_FRAME.edgeProperty)).toBe(PAGE_FRAME.edgeColour);
  const INSET = `var(${PAGE_SHEET_INSET.token})`;
  // The page frame: the sheet's inset in one place (its margin), the lip its top padding.
  const frame = resolved(['styles.css'], PAGE_FRAME.selector);
  expect(frame.get('display')).toBe('flex');
  expect(frame.get('flex-direction')).toBe('column');
  expect(frame.get('flex')).toBe('1 1 auto');
  expect(frame.get('min-width')).toBe('0');
  expect(frame.get('min-height')).toBe('0');
  expect(frame.get('margin')).toBe(`0 ${INSET} ${INSET}`);
  expect(frame.get('padding-top')).toBe(`var(${PAGE_FRAME.lip.token})`);
  expect(frame.has('padding')).toBe(false);
  const column = resolved(['styles.css'], '.page-column');
  expect(column.get('padding')).toBe('0');
  expect(column.get('min-width')).toBe('0');
  expect(resolved(['styles.css'], '.page-area').has('min-width')).toBe(false);
  // Concentric corners: the page sheet's radius less its inset is the page card's.
  const token = (name: string) => Object.values(SIGNAL_TOKENS).flat().find((t) => t.name === name)?.light;
  expect(token(PAGE_SHEET_INSET.token)).toBe(`${PAGE_SHEET_INSET.px}px`);
  expect(token(PAGE_CARD_RADIUS.token)).toBe(`${PAGE_CARD_RADIUS.px}px`);
  expect(SHEET_RADIUS.px - PAGE_SHEET_INSET.px).toBe(PAGE_CARD_RADIUS.px);
  // App.tsx: the page sheet holds the page header, then the page column, and sits between the SEO sidebar and the agent panel.
  const app = read('App.tsx');
  const at = (text: string) => {
    const index = app.indexOf(text);
    expect(index, text).toBeGreaterThan(0);
    return index;
  };
  const order = ['<SeoSidebar', '<div className="page-sheet">', '<PageHeader', '<div className="page-frame">', '<RenderNotes', '<div className="page-column"', '<PageArea', '<AgentPanel'].map(at);
  expect([...order].sort((a, b) => a - b)).toEqual(order);
});

test('page-area-collapses-hide-it', () => {
  const listed = new Set(PAGE_AREA_COLLAPSES.map((entry) => `${entry.stylesheet}: ${entry.selector}`));
  const found: string[] = [];
  for (const file of CSS_FILES)
    for (const { selector: list, body } of topRules(file))
      for (const selector of selectorsOf(list)) {
        if (!/\.page-area$/.test(selector) || !/(?:^|[\s;])height:\s*0;/.test(body)) continue;
        found.push(`${file}: ${selector}`);
        expect(body, `${file}: ${selector}`).toMatch(/visibility:\s*hidden;/);
      }
  expect(found.sort()).toEqual([...listed].sort());
  // A Projects run gives the page area back its height, and shows it again.
  const running = resolved(['styles.css'], ".page-column:has(> .projects-sheet[data-running='true']) > .page-area");
  expect(running.get('height')).toBe('auto');
  expect(running.get('visibility')).toBe('visible');
});

test('narrow-window-styles', () => {
  // Collapsed, the agent renders nothing in the row: no stylesheet styles a collapsed agent or its retired rail.
  for (const file of CSS_FILES)
    for (const { selector } of rules(read(file))) expect(/\.agent\[data-open='false'\]|\.agent-rail/.test(selector), `${file}: ${selector}`).toBe(false);
  // Under the panel's minimum (its content box, inside the 1px border) the SEO body's padding is the narrow one.
  expect(resolved(['styles.css'], '.seo-panel').get('container')).toBe('seo-panel / inline-size');
  const plain = read('styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const queries = [...plain.matchAll(/@container\s+seo-panel\s*\(([^)]*)\)\s*\{([^{}]*\{[^{}]*\})*\s*\}/g)];
  expect(queries.map((q) => q[1]!.trim())).toEqual([`width < ${SEO_BODY_NARROW_PADDING.belowContentWidth}px`]);
  expect(queries[0]![0]).toMatch(new RegExp(`\\.seo-body\\s*\\{\\s*padding:\\s*var\\(${SEO_BODY_NARROW_PADDING.token}\\);\\s*\\}`));
  // Under the panel's minimum the one-line parts wrap, in their stylesheet's seo-panel query, and only there,
  // the query after every top-level rule of each selector it overrides (the later rule wins a tie).
  for (const wrap of NARROW_PANEL_WRAPS) {
    const plain = read(wrap.stylesheet).replace(/\/\*[\s\S]*?\*\//g, '');
    const query = plain.indexOf('@container seo-panel');
    const escaped = wrap.selector.replace(/[.*+?^${}()|[\]\\]/g, (ch) => `\\${ch}`);
    const own = new RegExp(`^${escaped}(?=\\s*[,{])`, 'gm');
    const later = [...plain.matchAll(own)].filter((match) => match.index! > query);
    expect(later.map((match) => match.index), `${wrap.stylesheet}: ${wrap.selector} after its narrow query`).toEqual([]);
    const blocks = containerBlocks(wrap.stylesheet, 'seo-panel');
    expect(blocks.map((block) => block.condition), wrap.stylesheet).toEqual([`width < ${SEO_BODY_NARROW_PADDING.belowContentWidth}px`]);
    const inside = blocks[0]!.rules.get(wrap.selector) ?? new Map<string, string>();
    const outside = resolved([wrap.stylesheet], wrap.selector);
    for (const [property, value] of Object.entries(wrap.set)) {
      expect(inside.get(property), `${wrap.selector} { ${property} } under the minimum`).toBe(value);
      expect(outside.get(property), `${wrap.selector} { ${property} } at a width the minimum fits`).not.toBe(value);
    }
  }
  // No frame is drawn round a profiled tab's view: only a device preset's outline, on the page card.
  expect(rules(read('styles.css')).filter(({ selector }) => /\.render-frame(?:-header|-summary|-icon|-caveat|-failed|-art|-device)?\b(?!-)/.test(selector))).toEqual([]);
});

/** Each `@container <name> (<condition>) { … }` block of `file`: its condition and the declarations of its rules by selector. */
function containerBlocks(file: string, name: string): { condition: string; rules: Map<string, Map<string, string>> }[] {
  const plain = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
  const out: { condition: string; rules: Map<string, Map<string, string>> }[] = [];
  for (const match of plain.matchAll(new RegExp(`@container\\s+${name}\\s*\\(([^)]*)\\)\\s*\\{`, 'g'))) {
    let depth = 1;
    let end = match.index! + match[0].length;
    for (; depth > 0 && end < plain.length; end += 1) depth += plain[end] === '{' ? 1 : plain[end] === '}' ? -1 : 0;
    const rules = new Map<string, Map<string, string>>();
    for (const [, list, body] of plain.slice(match.index! + match[0].length, end - 1).matchAll(/([^{}]+)\{([^{}]*)\}/g))
      for (const selector of selectorsOf(list!.trim())) {
        const own = rules.get(selector) ?? new Map<string, string>();
        for (const [, property, value] of body!.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)) own.set(property!, value!.replace(/\s+/g, ' ').trim());
        rules.set(selector, own);
      }
    out.push({ condition: match[1]!.trim(), rules });
  }
  return out;
}

test('tight-gaps-switch-together', () => {
  expect(resolved(['styles.css'], '.chrome').get('container')).toBe('chrome / inline-size');
  // One condition, wherever it is written: the workspace's own width under the spec's threshold.
  const blocks = CSS_FILES.flatMap((file) => containerBlocks(file, 'chrome').map((block) => ({ file, ...block })));
  expect([...new Set(blocks.map((block) => block.file))].sort()).toEqual(['components/agent/agent.css', 'styles.css']);
  for (const block of blocks) expect(block.condition, block.file).toBe(`width < ${TIGHT_WORKSPACE_BELOW}px`);
  // A file's blocks together (the drawer's section repeats the query: every .devtools rule lives there).
  const tight = (file: string, selector: string) => {
    const own = new Map<string, string>();
    for (const block of blocks) if (block.file === file) for (const [property, value] of block.rules.get(selector) ?? []) own.set(property, value);
    return own;
  };
  const T = `var(${WORKSPACE_GAP_TIGHT.token})`;
  // Each gap and inset that is --space-3 outside the query is --space-1 inside it.
  const pairs: [string, string, string, string][] = [
    ['styles.css', '.workspace-stack', 'padding', `0 ${T}`],
    ['styles.css', '.workspace', 'gap', T],
    ['styles.css', '.seo', 'gap', T],
    ['styles.css', '.devtools', 'margin-top', T],
    ['styles.css', '.devtools', 'max-height', `calc(100% - var(--devtools-page-min) - ${T})`],
    ['styles.css', '.prompt-bar', 'margin', `0 ${T} ${T}`],
    ['styles.css', '.find-bar', 'margin', `0 ${T} ${T}`],
    ['styles.css', '.update-bar', 'margin', `0 ${T} ${T}`],
  ];
  for (const [file, selector, property, value] of pairs) {
    expect(resolved([file], selector).get(property), `${selector} outside`).toBe(value.replaceAll(T, GAP));
    expect(tight(file, selector).get(property), `${selector} inside`).toBe(value);
  }
  // The separators: 8px hit areas at every width, offset by the tight gap, their lines in its middle.
  expect(tight('styles.css', '.seo-separator').get('right')).toBe(`calc(-1 * ${T})`);
  expect(tight('styles.css', '.seo-separator::after').get('left')).toBe('auto');
  expect(tight('styles.css', '.seo-separator::after').get('right')).toBe(`calc(${T} / 2 - 1px)`);
  expect(tight('components/agent/agent.css', '.agent-separator').get('left')).toBe(`calc(-1 * ${T})`);
  expect(tight('components/agent/agent.css', '.pane-separator.agent-separator::after').get('left')).toBe(`calc(${T} / 2 - 1px)`);
  for (const block of blocks) for (const [selector, own] of block.rules) expect(own.has('width'), `${selector} keeps its width`).toBe(false);
});

test('entrance-animations-end', () => {
  const lingering: string[] = [];
  for (const file of CSS_FILES)
    for (const { selector: list, body } of rules(read(file))) {
      const fills = [...body.matchAll(/animation(?:-fill-mode)?\s*:\s*([^;]+);/g)].some(([, value]) => /(?:^|[\s,])(both|forwards)(?:[\s,]|$)/.test(value!));
      if (!fills) continue;
      for (const selector of selectorsOf(list)) lingering.push(`${file}: ${selector}`);
    }
  expect(lingering).toEqual([]);
});

test('separators-sit-in-the-gap', () => {
  const separator = resolved(['styles.css'], '.pane-separator');
  expect(separator.get('width')).toBe(GAP);
  const line = resolved(['styles.css'], '.pane-separator::after');
  expect(line.get('width')).toBe('2px');
  expect(line.get('left')).toBe('calc(50% - 1px)');
  expect(resolved(['styles.css'], '.seo-separator').get('right')).toBe(`calc(-1 * ${GAP})`);
  expect(resolved(['components/agent/agent.css'], '.agent-separator').get('left')).toBe(`calc(-1 * ${GAP})`);
  // The line is centred for both: neither pane moves it.
  expect(resolved(['styles.css', 'components/agent/agent.css'], '.seo-separator::after').size).toBe(0);
  expect(resolved(['styles.css', 'components/agent/agent.css'], '.agent-separator::after').size).toBe(0);
});
