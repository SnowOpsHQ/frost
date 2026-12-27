import { useExitPresence } from '../../hooks/useExitPresence';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { SeoAuditResponse } from '@app/seo-core';
import { DEVTOOLS_HEIGHT, DEVTOOLS_TABS, type DevtoolsTabId } from '@app/specs/devtools.spec';
// Type-only from browser.spec (its Zod schemas must stay out of this bundle: strict Trusted Types).
import type { BrowserState, TabState } from '@app/specs/browser.spec';
import type { SeoPanelId } from '@app/specs/seo-sidebar.spec';
import { isWebUrl } from '@app/specs/web-url.spec';
import { devtoolsPaletteSources } from '../../devtools-palette';
import { workspaceGap } from '@app/specs/workspace-layout.spec';
import { clampHeight, drawerColumn, heightAfterKey, maxHeight } from '../../devtools-view';
import { pageColumnSheet } from '../../covering-sheet';
import { useDevtoolsDrawer, useDevtoolsVersion } from '../../hooks/useDevtools';
import { tablistFocusTarget } from '../../tablist-keys';
import { captureResize } from '../../resize-pointer';
import { CloseIcon } from '../../icons';
import { registerPaletteActions } from '../../palette/registry';
import { ConsolePanel } from './ConsolePanel';
import { IssuesPanel } from './IssuesPanel';
import { NetworkPanel } from './NetworkPanel';
import { RedirectsPanel } from './RedirectsPanel';
import { StoragePanel } from './StoragePanel';
import '../../devtools.css';

// The SEO devtools drawer (spec `devtools.feature.md`): a band under the workspace (the page column
// and the SEO sidebar), so the page area above it shrinks and main lays the tab's view out above it
// (`setPageBounds`, as for the palette's sheet at the top). Its height is an SVG strut's `height`
// attribute (never `style=`: strict CSP), clamped here and by the CSS. Read-only by design:
// everything it shows comes from the `devtools.*` procedures (masked by main) or the shown audit,
// rendered as text.

// The palette's devtools actions (`devtools-palette.ts`), once per module instance.
const unregisterPaletteActions = registerPaletteActions(...devtoolsPaletteSources());
import.meta.hot?.dispose(unregisterPaletteActions);

/** What a Devtools tab is drawn with. */
export interface DevtoolsPanelProps {
  readonly tab: TabState;
  readonly version: number;
}

export function DevtoolsDrawer({
  state,
  tab,
  audit,
  agentOpen,
  onOpenPanel,
  onOpenChange,
}: {
  readonly state: BrowserState | null;
  readonly agentOpen: boolean;
  readonly tab: TabState | undefined;
  readonly audit: SeoAuditResponse | null;
  readonly onOpenPanel: (panel: SeoPanelId) => void;
  /** The drawer opened or closed (the status bar's switch shows it). */
  readonly onOpenChange?: (open: boolean) => void;
}) {
  const drawer = useDevtoolsDrawer(state?.devtoolsToggleSeq);
  const { open, height, setHeight, tab: shown, setTab, setOpen, focusSeq } = drawer;
  const root = useRef<HTMLElement>(null);
  const present = useExitPresence(open, root);
  const tabButtons = useRef(new Map<DevtoolsTabId, HTMLButtonElement>()).current;
  // The issues tab needs no data from main; the others follow the tab's devtools version.
  const version = useDevtoolsVersion(tab?.id, open && shown !== 'issues');

  useEffect(() => onOpenChange?.(open), [open, onOpenChange]);
  // The menu can close the drawer with focus still inside, even mid-drag.
  useLayoutEffect(() => {
    if (!open && root.current?.contains(document.activeElement)) document.querySelector<HTMLButtonElement>('.status-devtools')?.focus();
  }, [open]);
  // The palette asked for a tab: move focus to it.
  useEffect(() => {
    if (focusSeq > 0) tabButtons.get(shown)?.focus();
  }, [focusSeq]);

  if (!present) return null;

  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = DEVTOOLS_TABS.findIndex((t) => t.id === shown);
    const target = tablistFocusTarget(event.key, at, DEVTOOLS_TABS.length);
    if (target === null) return;
    event.preventDefault();
    const next = DEVTOOLS_TABS[target]!.id;
    setTab(next);
    tabButtons.get(next)?.focus();
  };

  const page = tab !== undefined && isWebUrl(tab.url) && tab.error === null && !tab.crashed;

  return (
    <section className="devtools" data-testid="devtools" aria-label="SEO devtools" ref={root} inert={!open} data-exiting={!open ? true : undefined}>
      <DrawerResize height={height} setHeight={setHeight} open={open} agentOpen={agentOpen} />
      <div className="devtools-body">
        <div className="devtools-head">
          <div className="devtools-tabs" role="tablist" aria-label="Devtools" onKeyDown={onTabKey}>
            {DEVTOOLS_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                id={`devtools-tab-${t.id}`}
                className="devtools-tab"
                data-testid="devtools-tab"
                data-tab={t.id}
                aria-selected={t.id === shown}
                aria-controls="devtools-panel"
                tabIndex={t.id === shown ? 0 : -1}
                ref={(el) => {
                  if (el) tabButtons.set(t.id, el);
                  else tabButtons.delete(t.id);
                }}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <span className="devtools-note">Read-only</span>
          <button type="button" className="tool devtools-close" data-testid="devtools-close" aria-label="Close the devtools drawer" title="Close (Ctrl/⌘+Shift+D)" onClick={() => setOpen(false)}>
            <CloseIcon />
          </button>
        </div>
        <div className="devtools-panel" id="devtools-panel" role="tabpanel" aria-labelledby={`devtools-tab-${shown}`} data-testid="devtools-panel" data-tab={shown}>
          {shown === 'issues' ? (
            <IssuesPanel tab={tab} audit={audit} onOpenPanel={onOpenPanel} />
          ) : !tab || !page ? (
            <p className="devtools-empty" data-testid="devtools-empty">
              Open a web page to inspect it.
            </p>
          ) : shown === 'network' ? (
            <NetworkPanel tab={tab} version={version} />
          ) : shown === 'redirects' ? (
            <RedirectsPanel tab={tab} version={version} />
          ) : shown === 'console' ? (
            <ConsolePanel tab={tab} version={version} />
          ) : (
            <StoragePanel tab={tab} version={version} />
          )}
        </div>
      </div>
    </section>
  );
}

/** Only this edge and its strut change during a drag. The tab can contain hundreds of rows. */
function DrawerResize({ height, setHeight, open, agentOpen }: { readonly height: number; readonly setHeight: (next: number) => void; readonly open: boolean; readonly agentOpen: boolean }) {
  const edge = useRef<HTMLDivElement>(null);
  const strut = useRef<SVGSVGElement>(null);
  const [column, setColumn] = useState(0);
  const drag = useRef<{ pointer: number; y: number; start: number; next: number | null; release: () => void } | null>(null);
  const shownHeight = clampHeight(height, column);
  const bounds = useRef({ height, column });
  // The drag owns these two attributes until release. Change them in the
  // same event without a layout read or a React commit on every move.
  const draw = useCallback((next: number) => {
    const value = String(next);
    strut.current?.setAttribute('height', value);
    edge.current?.setAttribute('aria-valuenow', value);
    if (!bounds.current.column) edge.current?.setAttribute('aria-valuemax', value);
  }, []);
  useLayoutEffect(() => {
    // A fallback pointer listener can outlive the size at pointer-down.
    bounds.current = { height, column };
    const live = drag.current?.next;
    if (live != null) draw(clampHeight(live, column));
  }, [height, column, draw]);
  useLayoutEffect(() => {
    const stack = edge.current?.closest('.devtools')?.parentElement;
    if (!stack) return;
    const chrome = stack.closest('.chrome');
    const page = stack.querySelector('.page-column');
    let sheetOpen = pageColumnSheet(page) !== null;
    let stackHeight = 0;
    let gap: number | undefined;
    const update = () => setColumn(drawerColumn(stackHeight, gap, sheetOpen ? 'sheet' : agentOpen ? 'agent' : 'page'));
    const measure = () => {
      stackHeight = stack.clientHeight;
      gap = chrome ? workspaceGap(chrome.getBoundingClientRect().width) : undefined;
      update();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stack);
    // No measurement on a sheet change or during a drag. Observe the slots only, never
    // individual rows, typing, the page's changing bounds or a streaming reply.
    const sheets = new MutationObserver(() => {
      const next = pageColumnSheet(page) !== null;
      if (next === sheetOpen) return;
      sheetOpen = next;
      update();
    });
    if (page) sheets.observe(page, { childList: true });
    return () => {
      observer.disconnect();
      sheets.disconnect();
    };
  }, [agentOpen]);
  const saveHeight = useCallback((next: number) => {
    // A window-level release can be followed by another press or key
    // before React commits. Start it at the height we just announced.
    bounds.current.height = next;
    draw(next);
    setHeight(next);
  }, [draw, setHeight]);
  // End once, including on close. Releasing capture can itself send a lost event.
  const finish = useCallback(() => {
    const current = drag.current;
    if (!current) return;
    drag.current = null;
    current.release();
    const { height, column } = bounds.current;
    if (current.next === null || current.next === current.start) {
      draw(clampHeight(height, column));
      return;
    }
    saveHeight(clampHeight(current.next, column));
  }, [draw, saveHeight]);
  useLayoutEffect(() => {
    if (!open) finish();
  }, [open, finish]);
  useLayoutEffect(() => () => drag.current?.release(), []);
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!open || event.button !== 0 || drag.current) return;
    const release = captureResize(event.currentTarget, event.pointerId, finish);
    drag.current = { pointer: event.pointerId, y: event.clientY, start: clampHeight(bounds.current.height, column), next: null, release };
    event.currentTarget.focus();
    event.preventDefault();
  };
  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointer === event.pointerId) finish();
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (current?.pointer !== event.pointerId) return;
    if ((event.buttons & 1) === 0) return finish();
    const next = clampHeight(current.start + current.y - event.clientY, column);
    if (next === current.next) return;
    current.next = next;
    draw(next);
  };
  const onResizeKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = drag.current;
    const live = clampHeight(current?.next ?? bounds.current.height, column);
    const next = heightAfterKey(live, event.key, column);
    if (next === null) return;
    event.preventDefault();
    if (current) {
      current.next = next;
      finish();
    } else if (next !== live) saveHeight(next);
  };
  return (
    <>
      <div
        ref={edge}
        className="devtools-resize"
        data-testid="devtools-resize"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize the devtools drawer"
        aria-valuemin={DEVTOOLS_HEIGHT.min}
        // A separator's range defaults to 0–100: without a maximum the height is announced out of range. Before layout the maximum is the height shown.
        aria-valuemax={maxHeight(column) ?? shownHeight}
        aria-valuenow={shownHeight}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onLostPointerCapture={onPointerEnd}
        onKeyDown={onResizeKey}
      />
      {/* The drawer's height (an attribute, never `style=`); the CSS's max-height keeps the page in view. */}
      <svg ref={strut} className="devtools-strut" width="1" height={shownHeight} aria-hidden="true" focusable="false" />
    </>
  );
}
