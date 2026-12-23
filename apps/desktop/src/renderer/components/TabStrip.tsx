import { PreviewImage } from './PreviewImage';
import { useEffect, useLayoutEffect, useRef } from 'react';
import type { BrowserState, TabState } from '@app/specs/browser.spec';
import { TAB_LAYOUT } from '@app/specs/tabs.spec';
import { AlertIcon, CloseIcon, FrostMark, GlobeIcon } from '../icons';
import { actions } from '../ipc';
import { TabProfileBadge } from './RenderProfile';
import { StatusMark } from './StatusMark';
import { auditMark, auditWords } from '../audit-summary-view';
import { formatCount } from '../seo-view';
import { tabLabel } from '../tab-label';
import { locationBadge } from '../location-view';
import { tablistFocusTarget } from '../tablist-keys';
import '../chrome.css';

// The tab strip of the page header (`PageHeader.tsx`; spec `tabs.feature.md`). Styling is the bundled
// styles.css and chrome.css only (strict CSP).

/**
 * Scrolls a whole tab (its × too) into view, with the tablist's scroll padding (room for the focus ring): focus alone would leave a half-visible tab where it is, its ring cut off
 * (`tabs.feature.md`, A focused tab is shown whole).
 */
function showWhole(tab: Element | null | undefined): void {
  tab?.closest('.tab')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/**
 * Set by Delete, read once by the strip's next re-render: only a Delete brings the focused tab back
 * after the tabs change, so a tab opened or closed in the background (a capture run, a page's
 * `window.open`) never snaps a strip the user scrolled away.
 */
let showFocusedAfterDelete = false;

/**
 * One tab in the strip: the `role="tab"` element (glyph or loading indicator, label, last audit result;
 * tooltip: the full label) and, as its sibling, the close button. A tab's children are presentational, so the ×
 * is a mouse affordance outside it (`aria-hidden`, never focused); the keyboard closes the focused
 * tab with Delete, or the active one with Cmd/Ctrl+W.
 */
function Tab({ tab, active, asked }: { readonly tab: TabState; readonly active: boolean; /** Its permission request is on screen. */ readonly asked: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const label = tabLabel(tab);
  // Phase 12 Task 10b: a location tab always shows where it browses from.
  const location = locationBadge(tab);
  useEffect(() => {
    if (active) showWhole(ref.current);
  }, [active]);
  // On resize keep the active tab and its focus ring visible, unless the user scrolled away.
  useEffect(() => {
    const list = ref.current?.closest<HTMLElement>('[role="tablist"]');
    if (!active || !list || typeof ResizeObserver === 'undefined') return;
    const whole = () => {
      const tabBox = ref.current?.closest('.tab')?.getBoundingClientRect();
      const box = list.getBoundingClientRect();
      const room = TAB_LAYOUT.focusRoom;
      return tabBox !== undefined && tabBox.left - room >= box.left - 0.5 && tabBox.right + room <= box.right + 0.5;
    };
    let wasWhole = whole();
    let width = list.clientWidth;
    // A scroll at the width last seen is the user's; one at a new width is the resize clamping the
    // strip (scroll events run before resize observations), which the observer below judges.
    const remember = () => {
      if (list.clientWidth === width) wasWhole = whole();
    };
    const resized = new ResizeObserver(() => {
      if (wasWhole && !whole()) showWhole(ref.current);
      wasWhole = whole();
      width = list.clientWidth;
    });
    resized.observe(list);
    list.addEventListener('scroll', remember, { passive: true });
    return () => {
      resized.disconnect();
      list.removeEventListener('scroll', remember);
    };
  }, [active]);
  const activate = () => void actions.activateTab(tab.id);
  const close = () => void actions.closeTab(tab.id);
  return (
    <div
      role="presentation"
      className="tab"
      data-testid="tab-item"
      data-active={active}
      onMouseDown={(event) => {
        // Browsers switch on press; the middle button closes instead (and must not autoscroll).
        if (event.button === 1) event.preventDefault();
        if (event.button === 0) activate();
      }}
      onAuxClick={(event) => {
        if (event.button === 1) close();
      }}
    >
      <div
        ref={ref}
        role="tab"
        className="tab-main"
        data-testid="tab"
        data-tab-id={tab.id}
        aria-selected={active}
        aria-keyshortcuts="Delete"
        tabIndex={active ? 0 : -1}
        title={label}
        onFocus={(event) => showWhole(event.currentTarget)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            activate();
          } else if (event.key === 'Delete') {
            event.preventDefault();
            // Keep keyboard focus in the strip: on the neighbour that remains.
            const items = [...(event.currentTarget.closest('[role="tablist"]')?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])];
            const index = items.indexOf(event.currentTarget);
            (items[index + 1] ?? items[index - 1])?.focus();
            showFocusedAfterDelete = true;
            // Main leaves focus here, on the neighbour, even when this was the active tab.
            void actions.closeTab(tab.id, true);
          }
        }}
      >
        <span className="tab-glyph" aria-hidden="true">
          {tab.loading ? (
            <span className="tab-spinner" data-testid="tab-loading" />
          ) : tab.error || tab.crashed ? (
            <AlertIcon className="tab-icon tab-icon-alert" />
          ) : tab.url === '' ? (
            <FrostMark className="tab-mark" />
          ) : tab.documentSeq > 0 && !tab.location ? (
            <PreviewImage
              key={`${tab.documentSeq}:${tab.faviconRevision ?? 0}`}
              className="tab-favicon"
              input={{ kind: 'favicon', tabId: tab.id, documentSeq: tab.documentSeq, revision: tab.faviconRevision ?? 0 }}
              fallback={<GlobeIcon className="tab-icon" />}
            />
          ) : (
            <GlobeIcon className="tab-icon" />
          )}
        </span>
        <span className="tab-label" data-testid="tab-label">
          {label}
        </span>
        {location ? (
          <span className="tab-location" data-testid="tab-location" title={location.title}>
            {location.text}
          </span>
        ) : null}
        {tab.renderProfile ? <TabProfileBadge state={tab.renderProfile} /> : null}
        {tab.permissionPrompt && !asked ? (
          <span className="tab-attention" data-testid="tab-permission-dot">
            <span className="tab-attention-dot" aria-hidden="true" />
            <span className="visually-hidden">, asking for a permission</span>
          </span>
        ) : null}
        {tab.auditSummary ? (
          <>
            <span className="tab-audit" aria-hidden="true">
              <StatusMark status={auditMark(tab.auditSummary)} />
              {tab.auditSummary.toFix > 0 ? <span className="tab-audit-count">{formatCount(tab.auditSummary.toFix)}</span> : null}
            </span>
            <span className="visually-hidden">, {auditWords(tab.auditSummary).toLowerCase()}</span>
          </>
        ) : null}
      </div>
      <button
        type="button"
        className="tab-close"
        data-testid="tab-close"
        aria-hidden="true"
        tabIndex={-1}
        title="Close tab"
        onMouseDown={(event) => {
          // Neither activates the tab nor takes focus.
          event.stopPropagation();
          event.preventDefault();
        }}
        onClick={(event) => {
          event.stopPropagation();
          close();
        }}
      >
        <CloseIcon />
      </button>
    </div>
  );
}

/**
 * The tab strip: the page header's tablist (`PageHeader.tsx`; spec `tabs.feature.md`, The page header).
 * It holds only tabs, takes the header's free width and scrolls sideways once the tabs reach their minimum
 * width; the new-tab button is its next sibling, at the header's end (so it stays in view when the tabs
 * scroll). Roving tabindex: only the active tab is in the Tab order; Left/Right/Home/End
 * move focus inside the tablist.
 */
export function TabStrip({ state }: { readonly state: BrowserState | null }) {
  const list = useRef<HTMLDivElement>(null);
  const tabIds = state?.tabs.map((tab) => tab.id).join(' ');
  // After a Delete the closed tab goes and the neighbour that took focus may slide out of view (it was
  // scrolled in before the closed tab went): bring the whole tab back. Other tab changes leave the
  // strip where the user scrolled it.
  useLayoutEffect(() => {
    if (!showFocusedAfterDelete) return;
    showFocusedAfterDelete = false;
    const focused = document.activeElement;
    if (focused?.getAttribute('role') === 'tab' && list.current?.contains(focused)) showWhole(focused);
  }, [tabIds]);
  return (
    <div
      ref={list}
      className="tabs"
      role="tablist"
      aria-label="Tabs"
      data-testid="tab-strip"
      onKeyDown={(event) => {
        const target = event.target as HTMLElement;
        if (target.getAttribute('role') !== 'tab') return;
        const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')];
        const next = tablistFocusTarget(event.key, items.indexOf(target), items.length);
        if (next === null) return;
        event.preventDefault();
        items[next]?.focus();
      }}
    >
      {state?.tabs.map((tab) => <Tab key={tab.id} tab={tab} active={tab.id === state.activeTabId} asked={tab.id === state.activeTabId && state.floating === 'prompt'} />)}
    </div>
  );
}
