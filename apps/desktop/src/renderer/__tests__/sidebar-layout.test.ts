// @vitest-environment jsdom
// Spec: specs/seo-sidebar.spec.ts (SIDEBAR_PANEL_WIDTH_RANGE, SIDEBAR_WIDTH_STORAGE_KEY, SIDEBAR_PINS_STORAGE_KEY,
// ALWAYS_PINNED_PANELS, PAGE_MIN_WIDTH, SIDEBAR_RAIL_WIDTH), specs/agent-panel.spec.ts (AGENT_PANEL_WIDTH_RANGE,
// AGENT_PANEL_WIDTH_STORAGE_KEY, shrink order)
// Acceptance: specs/seo-sidebar.feature.md (Resize and pins), specs/agent-panel.feature.md (Resize)
import { act, createElement, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, test } from 'vitest';
import { AGENT_PANEL_WIDTH, AGENT_PANEL_WIDTH_RANGE, AGENT_PANEL_WIDTH_STORAGE_KEY } from '@app/specs/agent-panel.spec';
import { ALWAYS_PINNED_PANELS, PAGE_MIN_WIDTH, RAIL_GROUPS, SEO_PANELS, SIDEBAR_PANEL_WIDTH, SIDEBAR_PANEL_WIDTH_RANGE, SIDEBAR_RAIL_NAMED_WIDTH, SIDEBAR_RAIL_STORAGE_KEY, SIDEBAR_RAIL_WIDTH, SIDEBAR_WIDTH_STORAGE_KEY, type SeoPanelId } from '@app/specs/seo-sidebar.spec';
import {
  createWorkspaceLayout,
  keyboardResize,
  morePanels,
  paneMax,
  paneWidths,
  railGroupStarts,
  railPanels,
  resizeTo,
  roomForPanes,
  togglePin,
  unpinnedFromStorage,
  unpinnedToStorage,
  widthFromStorage,
  worstStatus,
  usePageStart,
  usePaneLayout,
  usePaneSeparator,
  useRailNames,
  type LayoutInput,
  type SeparatorProps,
} from '../sidebar-layout';
import { NARROW_WINDOW, pageStart, railNamesFit, WORKSPACE_GAP, WORKSPACE_GAP_TIGHT, workspaceRowChrome, workspaceRowWidth } from '@app/specs/workspace-layout.spec';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const S = SIDEBAR_PANEL_WIDTH_RANGE;
const A = AGENT_PANEL_WIDTH_RANGE;
/** The row's fixed parts beside the page's minimum (the SEO rail and the gaps between the sheets: specs/workspace-layout.spec.ts). */
const fixed = (sidebar: boolean, agent: boolean) => PAGE_MIN_WIDTH + workspaceRowChrome({ sidebar, agent });
/** Both panes open: the SEO rail and three gaps. */
const FIXED_OPEN = fixed(true, true);

const layout = (workspace: number, sidebar: [boolean, number], agent: [boolean, number]): LayoutInput => ({
  workspace,
  sidebar: { open: sidebar[0], preferred: sidebar[1] },
  agent: { open: agent[0], preferred: agent[1] },
});

// specs/tabs.feature.md (The chrome row, Width: the address bar starts where the page starts)
test('page-start-follows-the-seo-sheet', () => {
  expect(pageStart(SIDEBAR_PANEL_WIDTH)).toBe(3 * WORKSPACE_GAP.px + SIDEBAR_RAIL_WIDTH + SIDEBAR_PANEL_WIDTH);
  expect(pageStart(300, WORKSPACE_GAP_TIGHT.px)).toBe(3 * WORKSPACE_GAP_TIGHT.px + SIDEBAR_RAIL_WIDTH + 300);
  expect(pageStart(300, WORKSPACE_GAP.px, SIDEBAR_RAIL_NAMED_WIDTH)).toBe(3 * WORKSPACE_GAP.px + SIDEBAR_RAIL_NAMED_WIDTH + 300);
  const layout = createWorkspaceLayout(() => null, () => undefined);
  const host = document.createElement('div');
  const root = createRoot(host);
  function Row() {
    const row = useRef<HTMLDivElement>(null);
    usePageStart(row, layout);
    return createElement('div', { ref: row });
  }
  act(() => root.render(createElement(Row)));
  const start = () => (host.firstElementChild as HTMLElement).style.getPropertyValue('--page-start');
  expect(start()).toBe('');
  act(() => layout.setOpen('sidebar', true));
  expect(start()).toBe(`${pageStart(SIDEBAR_PANEL_WIDTH, WORKSPACE_GAP.px, SIDEBAR_RAIL_NAMED_WIDTH)}px`);
  // The rail folds to its icons: the page starts further left.
  act(() => layout.toggleNames());
  expect(start()).toBe(`${pageStart(SIDEBAR_PANEL_WIDTH)}px`);
  act(() => void layout.resize('sidebar', S.min, false));
  expect(start()).toBe(`${pageStart(S.min)}px`);
  // Drawn narrower than its minimum, the page starts where the sheet ends; drawn at its width, or late, as given.
  act(() => layout.setDrawn(SIDEBAR_RAIL_WIDTH + WORKSPACE_GAP.px + 233.5));
  expect(start()).toBe(`${pageStart(233.5)}px`);
  act(() => layout.setDrawn(SIDEBAR_RAIL_WIDTH + WORKSPACE_GAP.px + S.min + 40));
  expect(start()).toBe(`${pageStart(S.min)}px`);
  act(() => layout.setDrawn(0));
  expect(start()).toBe(`${pageStart(S.min)}px`);
  act(() => layout.setOpen('sidebar', false));
  expect(start()).toBe('');
  act(() => root.unmount());
});

describe('resizable panes', () => {
  test('width-clamped-to-page-min', () => {
    // The defaults are in range.
    expect(SIDEBAR_PANEL_WIDTH).toBeGreaterThanOrEqual(S.min);
    expect(SIDEBAR_PANEL_WIDTH).toBeLessThanOrEqual(S.max);
    expect(AGENT_PANEL_WIDTH).toBeGreaterThanOrEqual(A.min);
    expect(AGENT_PANEL_WIDTH).toBeLessThanOrEqual(A.max);
    // Stored widths: in range as they are, out of range clamped, unreadable the default.
    expect(widthFromStorage('420', 'sidebar')).toBe(420);
    expect(widthFromStorage('10', 'sidebar')).toBe(S.min);
    expect(widthFromStorage('99999', 'agent')).toBe(A.max);
    for (const bad of [null, '', 'wide', '-5', '3e2', '400px', '1.5']) {
      expect(widthFromStorage(bad, 'sidebar'), String(bad)).toBe(SIDEBAR_PANEL_WIDTH);
      expect(widthFromStorage(bad, 'agent'), String(bad)).toBe(AGENT_PANEL_WIDTH);
    }
    // A wide row: the range's maximum is the limit.
    const wide = layout(2_000, [true, 360], [false, 380]);
    expect(resizeTo('sidebar', 5_000, wide)).toBe(S.max);
    expect(resizeTo('sidebar', 10, wide)).toBe(S.min);
    expect(resizeTo('sidebar', 451.6, wide)).toBe(452);
    expect(resizeTo('sidebar', Number.NaN, wide)).toBe(S.min);
    // A middling row with the agent open at 400: the sidebar may only take what leaves the page its minimum.
    const row = FIXED_OPEN + 400 + 450;
    const both = layout(row, [true, 360], [true, 400]);
    expect(paneMax('sidebar', both)).toBe(450);
    expect(resizeTo('sidebar', 520, both)).toBe(450);
    expect(paneWidths({ ...both, sidebar: { open: true, preferred: 450 } })).toEqual({ sidebar: 450, agent: 400 });
    // The page keeps its minimum: the panes and fixed parts never take more than the row.
    const set = resizeTo('sidebar', 520, both);
    expect(FIXED_OPEN + set + 400).toBeLessThanOrEqual(row);
    // The agent beside the open sidebar, and with the agent's own rail gone while it is open.
    expect(paneMax('agent', both)).toBe(row - FIXED_OPEN - 360);
    // Never under the range's minimum, however narrow the row.
    expect(paneMax('sidebar', layout(500, [true, 360], [true, 400]))).toBe(S.min);
    expect(paneMax('agent', layout(500, [true, 360], [true, 400]))).toBe(A.min);
    // The collapsed agent takes no room: no rail and no page | agent gap count against it.
    expect(roomForPanes(layout(1_000, [true, 360], [false, 380]))).toBe(1_000 - PAGE_MIN_WIDTH - SIDEBAR_RAIL_WIDTH - 2 * WORKSPACE_GAP.px);
    // pane-room-counts-the-gaps (specs/workspace-layout.feature.md): the gap between the SEO rail and
    // its sheet only while the sheet is open, the page | agent one only while the agent is, the SEO
    // sidebar | page one always.
    expect(roomForPanes(layout(1_000, [false, 360], [true, 380]))).toBe(1_000 - PAGE_MIN_WIDTH - SIDEBAR_RAIL_WIDTH - 2 * WORKSPACE_GAP.px);
    expect(roomForPanes(layout(1_000, [false, 360], [false, 380]))).toBe(1_000 - PAGE_MIN_WIDTH - SIDEBAR_RAIL_WIDTH - WORKSPACE_GAP.px);
    expect(paneMax('sidebar', layout(800, [false, 360], [false, 380]))).toBe(800 - fixed(true, false));
    // A narrow workspace's tight gaps: the 664px window's row (656) leaves the SEO sheet 280px; the earlier
    // minimums' rows (618 at 626px, 580 at 588px), 242px and 204px.
    expect(roomForPanes({ ...layout(656, [true, 360], [false, 380]), gap: WORKSPACE_GAP_TIGHT.px })).toBe(280);
    expect(roomForPanes({ ...layout(618, [true, 360], [false, 380]), gap: WORKSPACE_GAP_TIGHT.px })).toBe(242);
    expect(roomForPanes({ ...layout(580, [true, 360], [false, 380]), gap: WORKSPACE_GAP_TIGHT.px })).toBe(204);
    expect(paneWidths({ ...layout(656, [true, 360], [false, 380]), gap: WORKSPACE_GAP_TIGHT.px }).sidebar).toBe(SIDEBAR_PANEL_WIDTH_RANGE.min);
    // Unmeasured: the chosen widths, any maximum.
    expect(paneWidths(layout(0, [true, 500], [true, 600]))).toEqual({ sidebar: 500, agent: 600 });
    expect(paneMax('sidebar', layout(0, [true, 500], [true, 600]))).toBe(S.max);
  });

  test('narrow-window-shrinks-agent-pane-first', () => {
    // Room for both as chosen: nothing gives way.
    expect(paneWidths(layout(FIXED_OPEN + 400 + 480, [true, 400], [true, 480]))).toEqual({ sidebar: 400, agent: 480 });
    // 100 px short: the agent pane alone gives way.
    expect(paneWidths(layout(FIXED_OPEN + 400 + 380, [true, 400], [true, 480]))).toEqual({ sidebar: 400, agent: 380 });
    // Short by more than the agent can give: it stops at its minimum, then the sidebar gives way.
    expect(paneWidths(layout(FIXED_OPEN + 350 + A.min, [true, 400], [true, 480]))).toEqual({ sidebar: 350, agent: A.min });
    // Short by more than both can give: both at their minimums (CSS narrows them past that, as before).
    expect(paneWidths(layout(600, [true, 400], [true, 480]))).toEqual({ sidebar: S.min, agent: A.min });
    // The agent closed: it takes no room; only the sidebar gives way.
    expect(paneWidths(layout(fixed(true, false) + 330, [true, 400], [false, 480]))).toEqual({ sidebar: 330, agent: 480 });
    // The sidebar closed: only the agent gives way.
    expect(paneWidths(layout(fixed(false, true) + 350, [false, 400], [true, 480]))).toEqual({ sidebar: 400, agent: 350 });
    // The chosen widths are kept: widening the window gives them back.
    const store: Record<string, string> = { [SIDEBAR_WIDTH_STORAGE_KEY]: '400', [AGENT_PANEL_WIDTH_STORAGE_KEY]: '480' };
    const row = createWorkspaceLayout(
      (key) => store[key] ?? null,
      (key, value) => {
        store[key] = value;
      },
    );
    row.setOpen('sidebar', true);
    row.setOpen('agent', true);
    row.setWorkspace(FIXED_OPEN + 400 + 380);
    expect(row.snapshot().widths).toEqual({ sidebar: 400, agent: 380 });
    row.setWorkspace(2_000);
    expect(row.snapshot().widths).toEqual({ sidebar: 400, agent: 480 });
    expect(store[AGENT_PANEL_WIDTH_STORAGE_KEY]).toBe('480');
    // A resize is kept only when asked (a drag keeps its end).
    row.resize('agent', 500, false);
    expect(store[AGENT_PANEL_WIDTH_STORAGE_KEY]).toBe('480');
    row.persist('agent');
    expect(store[AGENT_PANEL_WIDTH_STORAGE_KEY]).toBe('500');
    expect(row.resize('sidebar', 9_000, true)).toBe(S.max);
    expect(store[SIDEBAR_WIDTH_STORAGE_KEY]).toBe(String(S.max));
  });

  test('keyboard-resize-steps', () => {
    // The sidebar's separator is on its right: Right / Up widen, Left / Down narrow.
    expect(keyboardResize('sidebar', 'ArrowRight', 360, S.max)).toBe(360 + S.keyboardStep);
    expect(keyboardResize('sidebar', 'ArrowUp', 360, S.max)).toBe(360 + S.keyboardStep);
    expect(keyboardResize('sidebar', 'ArrowLeft', 360, S.max)).toBe(360 - S.keyboardStep);
    expect(keyboardResize('sidebar', 'ArrowDown', 360, S.max)).toBe(360 - S.keyboardStep);
    // The agent's is on its left: Left widens it.
    expect(keyboardResize('agent', 'ArrowLeft', 380, A.max)).toBe(380 + A.keyboardStep);
    expect(keyboardResize('agent', 'ArrowRight', 380, A.max)).toBe(380 - A.keyboardStep);
    expect(keyboardResize('agent', 'ArrowUp', 380, A.max)).toBe(380 + A.keyboardStep);
    // Home / End: the ends, the window's limit as the top end.
    expect(keyboardResize('sidebar', 'Home', 400, S.max)).toBe(S.min);
    expect(keyboardResize('sidebar', 'End', 400, 450)).toBe(450);
    // Never past the range or the window's limit.
    expect(keyboardResize('sidebar', 'ArrowRight', 440, 450)).toBe(450);
    expect(keyboardResize('sidebar', 'ArrowLeft', S.min + 5, S.max)).toBe(S.min);
    expect(keyboardResize('agent', 'End', 400, 10)).toBe(A.min);
    // Other keys are not taken.
    for (const key of ['Enter', ' ', 'Tab', 'a', 'PageUp']) expect(keyboardResize('sidebar', key, 360, S.max)).toBeNull();
  });
});

describe('the rail’s names', () => {
  const NAMES_EXTRA = SIDEBAR_RAIL_NAMED_WIDTH - SIDEBAR_RAIL_WIDTH;
  const openRow = (store: Record<string, string> = {}) =>
    createWorkspaceLayout(
      (key) => store[key] ?? null,
      (key, value) => {
        store[key] = value;
      },
    );

  test('rail-names-fit-the-row', () => {
    for (const [sidebar, agent] of [[false, false], [true, false], [false, true], [true, true]] as const) {
      const needed = fixed(sidebar, agent) + NAMES_EXTRA + (sidebar ? SIDEBAR_PANEL_WIDTH : 0) + (agent ? AGENT_PANEL_WIDTH : 0);
      expect(railNamesFit(needed, { sidebar, agent }), `${sidebar} ${agent}`).toBe(true);
      expect(railNamesFit(needed - 1, { sidebar, agent }), `${sidebar} ${agent}`).toBe(false);
      // The default window holds them beside any docks; the smallest one only alone.
      expect(railNamesFit(workspaceRowWidth(1280), { sidebar, agent })).toBe(true);
      expect(railNamesFit(workspaceRowWidth(NARROW_WINDOW.width), { sidebar, agent }, WORKSPACE_GAP_TIGHT.px)).toBe(!sidebar && !agent);
    }
    // Not measured yet: the choice alone decides.
    expect(railNamesFit(0, { sidebar: true, agent: true })).toBe(true);
    // A dock dragged as wide as it goes never folds the names.
    const row = openRow();
    row.setWorkspace(workspaceRowWidth(1280), WORKSPACE_GAP.px);
    row.setOpen('sidebar', true);
    row.resize('sidebar', 9_000, false);
    expect(row.snapshot().rail).toEqual({ named: true, fits: true });
  });

  test('rail-choice-is-remembered', () => {
    expect(openRow().snapshot().rail.named).toBe(true);
    expect(openRow({ [SIDEBAR_RAIL_STORAGE_KEY]: 'wide' }).snapshot().rail.named).toBe(true);
    expect(openRow({ [SIDEBAR_RAIL_STORAGE_KEY]: 'icons' }).snapshot().rail.named).toBe(false);
    const store: Record<string, string> = {};
    const row = openRow(store);
    row.toggleNames();
    expect(row.snapshot().rail.named).toBe(false);
    expect(store[SIDEBAR_RAIL_STORAGE_KEY]).toBe('icons');
    row.toggleNames();
    expect(store[SIDEBAR_RAIL_STORAGE_KEY]).toBe('names');
    // No room: icons, the choice as it was, and the toggle changes nothing.
    row.setWorkspace(workspaceRowWidth(NARROW_WINDOW.width), WORKSPACE_GAP_TIGHT.px);
    row.setOpen('agent', true);
    expect(row.snapshot().rail).toEqual({ named: false, fits: false });
    row.toggleNames();
    expect(store[SIDEBAR_RAIL_STORAGE_KEY]).toBe('names');
    row.setOpen('agent', false);
    expect(row.snapshot().rail).toEqual({ named: true, fits: true });
  });

  test('named-rail-takes-its-room', () => {
    const row = openRow();
    row.setWorkspace(1_300);
    row.setOpen('sidebar', true);
    row.setOpen('agent', true);
    const named = roomForPanes(row.snapshot().input);
    const max = row.snapshot().max.sidebar;
    row.toggleNames();
    expect(roomForPanes(row.snapshot().input)).toBe(named + NAMES_EXTRA);
    expect(row.snapshot().max.sidebar).toBe(Math.min(S.max, max + NAMES_EXTRA));
  });

  test('rail-groups', () => {
    // Every panel is in one group, in the rail's order.
    expect(RAIL_GROUPS.flat()).toEqual(SEO_PANELS.map((panel) => panel.id));
    expect([...railGroupStarts(RAIL_GROUPS.flat())]).toEqual(['on-page', 'indexability', 'serp', 'changes']);
    // Unpinned panels: the next one shown starts the group; a group with none shown has no gap.
    expect([...railGroupStarts(['overview', 'content', 'inspector'])]).toEqual(['content', 'inspector']);
    expect([...railGroupStarts(['overview'])]).toEqual([]);
  });
});

describe('separator drag', () => {
  test('stuck-drag-ends', () => {
    const store: Record<string, string> = {};
    const row = createWorkspaceLayout(
      (key) => store[key] ?? null,
      (key, value) => {
        store[key] = value;
      },
    );
    row.setWorkspace(2_000);
    let separator: SeparatorProps | null = null;
    function Edge() {
      separator = usePaneSeparator('sidebar', row);
      return null;
    }
    function Pane({ open }: { open: boolean }) {
      const ref = useRef<HTMLElement>(null);
      usePaneLayout('sidebar', open, ref, row);
      return createElement('aside', { ref }, open ? createElement(Edge) : null);
    }
    const host = document.createElement('div');
    const root = createRoot(host);
    const show = (open: boolean) => act(() => root.render(createElement(Pane, { open })));
    const width = () => row.snapshot().input.sidebar.preferred;
    const target = { setPointerCapture() { throw new Error('Pointer already gone'); }, focus() {} };
    const pointer = (clientX: number, buttons = 1, button = 0) => ({ pointerId: 1, clientX, buttons, button, currentTarget: target, preventDefault() {} }) as never;
    const down = (x: number) => act(() => separator!.onPointerDown(pointer(x)));
    const move = (x: number, buttons = 1) => act(() => separator!.onPointerMove(pointer(x, buttons)));
    show(true);
    expect(width()).toBe(SIDEBAR_PANEL_WIDTH);

    // A move with the button up (its release went elsewhere) ends the drag, keeping its width.
    down(100);
    move(140);
    expect(width()).toBe(SIDEBAR_PANEL_WIDTH + 40);
    move(200, 0);
    expect(width()).toBe(SIDEBAR_PANEL_WIDTH + 40);
    expect(store[SIDEBAR_WIDTH_STORAGE_KEY]).toBe(String(SIDEBAR_PANEL_WIDTH + 40));
    move(220);
    expect(width()).toBe(SIDEBAR_PANEL_WIDTH + 40);

    // Losing the pointer capture ends it.
    down(100);
    move(90);
    act(() => separator!.onLostPointerCapture(pointer(90)));
    move(60);
    expect(width()).toBe(SIDEBAR_PANEL_WIDTH + 30);
    expect(store[SIDEBAR_WIDTH_STORAGE_KEY]).toBe(String(SIDEBAR_PANEL_WIDTH + 30));

    // specs/workspace-layout.feature.md — resize-without-pointer-capture
    down(100);
    move(123);
    act(() => document.body.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 })));
    expect(store[SIDEBAR_WIDTH_STORAGE_KEY]).toBe(String(SIDEBAR_PANEL_WIDTH + 53));
    move(190);
    expect(width()).toBe(SIDEBAR_PANEL_WIDTH + 53);
    down(123);
    move(100);
    act(() => window.dispatchEvent(new Event('blur')));
    expect(store[SIDEBAR_WIDTH_STORAGE_KEY]).toBe(String(SIDEBAR_PANEL_WIDTH + 30));

    // The pane closing mid-drag ends it; reopened, a stray move changes nothing.
    down(100);
    move(110);
    show(false);
    expect(store[SIDEBAR_WIDTH_STORAGE_KEY]).toBe(String(SIDEBAR_PANEL_WIDTH + 40));
    show(true);
    move(300);
    expect(width()).toBe(SIDEBAR_PANEL_WIDTH + 40);

    // Unmounting mid-drag ends it too; only the main button starts one.
    down(100);
    move(80);
    act(() => root.unmount());
    expect(store[SIDEBAR_WIDTH_STORAGE_KEY]).toBe(String(SIDEBAR_PANEL_WIDTH + 20));
    const again = createRoot(document.createElement('div'));
    act(() => again.render(createElement(Pane, { open: true })));
    act(() => separator!.onPointerDown(pointer(100, 2, 2)));
    move(300, 2);
    expect(width()).toBe(SIDEBAR_PANEL_WIDTH + 20);
    act(() => again.unmount());
  });
});

describe('rail pins', () => {
  const ids = SEO_PANELS.map((p) => p.id);

  test('pins-persist-overview-stays', () => {
    expect(ALWAYS_PINNED_PANELS).toContain('overview');
    // Nothing stored, or unreadable: every panel pinned.
    for (const bad of [null, '', '{', '"links"', '{"links":1}', '[1,2]', 'x'.repeat(5_000)]) expect(unpinnedFromStorage(bad).size, String(bad)).toBe(0);
    // A round trip, in rail order; unknown ids and Overview dropped.
    const unpinned = unpinnedFromStorage(JSON.stringify(['schema', 'links', 'overview', 'nope', 'links']));
    expect([...unpinned].sort()).toEqual(['links', 'schema']);
    expect(unpinnedToStorage(unpinned)).toBe(JSON.stringify(['links', 'schema']));
    expect(unpinnedFromStorage(unpinnedToStorage(unpinned))).toEqual(unpinned);
    // Toggling moves a panel in and out; Overview never moves.
    const once = togglePin(new Set(), 'links');
    expect([...once]).toEqual(['links']);
    expect(togglePin(once, 'links').size).toBe(0);
    const same = new Set<SeoPanelId>(['images']);
    expect(togglePin(same, 'overview')).toBe(same);
    // The rail keeps every pinned panel in order.
    expect(railPanels(unpinned, null)).toEqual(ids.filter((id) => id !== 'links' && id !== 'schema'));
    expect(railPanels(new Set(), null)).toEqual(ids);
    expect(morePanels(unpinned)).toEqual(['links', 'schema']);
    expect(morePanels(new Set())).toEqual([]);
  });

  test('more-shows-worst-status', () => {
    expect(worstStatus({ links: 'pass', images: 'warn', schema: 'error' }, ['links', 'images'])).toBe('warn');
    expect(worstStatus({ links: 'pass', images: 'warn', schema: 'error' }, ['links', 'images', 'schema'])).toBe('error');
    expect(worstStatus({ links: 'pass', images: 'warn' }, ['links'])).toBe('pass');
    // Not fully checked is worse than passed, and nothing to fix.
    expect(worstStatus({ links: 'pass', images: 'unchecked' }, ['links', 'images'])).toBe('unchecked');
    expect(worstStatus({ links: 'warn', images: 'unchecked' }, ['links', 'images'])).toBe('warn');
    // Panels without a status (no rules, or no audit) give no dot.
    expect(worstStatus({ links: 'error' }, ['serp', 'changes'])).toBeNull();
    expect(worstStatus({}, ['links'])).toBeNull();
    expect(worstStatus({ links: 'error' }, [])).toBeNull();
    // An unpinned panel's error shows even when a pinned one passes.
    expect(worstStatus({ overview: 'pass', schema: 'error' }, morePanels(new Set<SeoPanelId>(['schema'])))).toBe('error');
  });

  test('jump-to-unpinned-panel-shows-it', () => {
    const unpinned = new Set<SeoPanelId>(['links', 'inspector']);
    // Open: in its place on the rail (still in More).
    const shown = railPanels(unpinned, 'links');
    expect(shown).toContain('links');
    expect(shown.indexOf('links')).toBe(ids.filter((id) => id !== 'inspector').indexOf('links'));
    expect(shown).not.toContain('inspector');
    expect(morePanels(unpinned)).toContain('links');
    // Another panel opens, or the sidebar collapses (nothing shown): gone from the rail again.
    expect(railPanels(unpinned, 'overview')).not.toContain('links');
    expect(railPanels(unpinned, null)).not.toContain('links');
  });
});

// specs/desktop-performance.feature.md
test('resize-without-rebuilding-panels', () => {
  const layout = createWorkspaceLayout(() => null, () => undefined);
  const host = document.createElement('div');
  const root = createRoot(host);
  let renders = 0;
  function Docks() {
    renders++;
    const ref = useRef<HTMLElement>(null);
    usePaneLayout('sidebar', true, ref, layout);
    usePageStart(ref, layout);
    const rail = useRailNames(layout);
    return createElement('aside', { ref }, rail.named ? 'names' : 'icons');
  }
  act(() => root.render(createElement(Docks)));
  act(() => layout.setWorkspace(1800));
  const before = renders;
  act(() => void layout.resize('sidebar', 440, false));
  act(() => layout.setDrawn(530));
  expect(renders).toBe(before);
  const style = (host.firstElementChild as HTMLElement).style;
  expect(style.getPropertyValue('--page-start')).toBe('546px');
  expect(style.getPropertyValue('--pane-width')).toBe('440px');
  expect(style.getPropertyValue('--seo-panel-width')).toBe('');
  act(() => layout.toggleNames());
  expect(host.textContent).toBe('icons');
  act(() => root.unmount());
});
