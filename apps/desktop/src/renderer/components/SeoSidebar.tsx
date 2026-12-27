import { PaneSeparator } from './PaneSeparator';
import { UpdateNotice } from './UpdateNotice';
import { SETTINGS_BUTTON } from '@app/specs/account-settings.spec';
import { cancelTargetQueryFocus, documentKey as pageKey } from '../content-palette';
import { onReaderMove } from '../reader-move';
import { requestSettings } from '../settings-open';
import { useExitPresence } from '../hooks/useExitPresence';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { SeoAuditResponse } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { IDLE_A11Y_RUN } from '@app/specs/seo-compliance.spec';
import {
  COMING_SOON_LABEL,
  DEFAULT_SEO_PANEL,
  MORE_PANELS_LABEL,
  PIN_PANEL_LABEL,
  PIN_PANEL_TITLES,
  RAIL_NAMES_NO_ROOM,
  RAIL_TOGGLE_LABELS,
  RAIL_TOOLTIP_DELAY_MS,
  SEO_PANELS,
  SEO_RERUNNABLE_REASONS,
  SEO_UNAVAILABLE_MESSAGES,
  type RailStatus,
  type SeoPanelId,
} from '@app/specs/seo-sidebar.spec';
import {
  AuditArt,
  ChevronIcon,
  ComplianceIcon,
  ImagesIcon,
  IndexabilityIcon,
  LinksIcon,
  MorePanelsIcon,
  OnPageIcon,
  OverviewIcon,
  PassCheck,
  PinIcon,
  ReloadIcon,
  SchemaIcon,
  SettingsIcon,
  SocialIcon,
  SpeedIcon,
} from '../icons';
import { actions } from '../ipc';
import { shortcutLabel } from '../palette/keys';
import type { PanelJump } from '../palette/registry';
import { railStatuses } from '../overview-view';
import { highlightToClear, isolatedTooltip, readsShownDocument } from '../seo-view';
import { hostOf } from '../security';
import { isAlwaysPinned, morePanels, railGroupStarts, railPanels, usePaneLayout, useRailNames, useSidebarPins, worstStatus } from '../sidebar-layout';
import { a11yView } from '../compliance-view';
import { auditRef } from './seo/actions';
import { SheetFlash } from './seo/SheetFlash';
import { SheetKept } from './seo/SheetSection';
import { SheetStatus } from './seo/sheet-status';
import { Compliance } from './seo/Compliance';
import { Content } from './seo/Content';
import { GscPanel } from './seo/GscPanel';
import { GscIcon } from './seo/gsc-icons';
import { ContentIcon } from './seo/content-icons';
import { IMAGE_FINDING_FILTERS, Images } from './seo/Images';
import { Indexability } from './seo/Indexability';
import { JavaScript } from './seo/JavaScript';
import { JavascriptIcon } from './seo/javascript-icons';
import { Links } from './seo/Links';
import { OnPage } from './seo/OnPage';
import { AuditProfileNote } from './seo/AuditProfileNote';
import { Overview, type FindingPosition } from './seo/Overview';
import { Schema } from './seo/Schema';
import { Serp } from './seo/Serp';
import { SerpIcon, VisibilityIcon } from './seo/serp-icons';
import { Social } from './seo/Social';
import { Speed } from './seo/Speed';
import { Visibility } from './seo/Visibility';
import { Changes } from './changes/Changes';
import { ChangesIcon, InspectorIcon } from './changes/changes-icons';
import { Inspector } from './changes/Inspector';
import '../seo-sheet.css';

// The SEO sidebar (spec `seo-sidebar.spec.ts`; acceptance `seo-sidebar.feature.md`, Sidebar): docked
// left of the Page Sheet, with the persistent SEO Rail at the window’s edge (its names or its icons
// alone, `useRailNames`). The
// audit lives in main (`seo.getAudit`); this renders it. Styling is the bundled styles.css only
// (strict CSP); page-derived text is React text only (`seo/parts.tsx`). Phase 11 Task 10: the open
// panel's width is the user's (its separator, `sidebar-layout.ts`), and the rail shows the pinned
// panels, the others in its "More panels" menu (an open one shows on the rail while open).

/** Reasons a fresh run may fix (`SEO_RERUNNABLE_REASONS`, shared with the palette's "Run the audit again"). */
const RETRYABLE: ReadonlySet<string> = new Set(SEO_RERUNNABLE_REASONS);

/** Whether the audit can be run again now (a page is shown and no run is pending). */
function canRerun(response: SeoAuditResponse | null): boolean {
  return response !== null && (response.status === 'ready' || (response.status === 'unavailable' && RETRYABLE.has(response.reason)));
}

const PANEL_ICONS: Readonly<Record<SeoPanelId, typeof OverviewIcon>> = {
  overview: OverviewIcon,
  'on-page': OnPageIcon,
  content: ContentIcon,
  links: LinksIcon,
  images: ImagesIcon,
  social: SocialIcon,
  schema: SchemaIcon,
  indexability: IndexabilityIcon,
  speed: SpeedIcon,
  compliance: ComplianceIcon,
  javascript: JavascriptIcon,
  serp: SerpIcon,
  visibility: VisibilityIcon,
  changes: ChangesIcon,
  inspector: InspectorIcon,
  'search-console': GscIcon,
};

const STATUS_LABELS: Readonly<Record<RailStatus, string>> = { pass: 'Passed', warn: 'Warnings', error: 'Errors', unchecked: 'Not fully checked' };

const PANEL_LABELS: ReadonlyMap<SeoPanelId, string> = new Map(SEO_PANELS.map((p) => [p.id, p.available ? p.label : `${p.label} · ${COMING_SOON_LABEL}`]));

/** "More panels": the unpinned panels as a menu drawn over the open panel, beside the rail. */
function MoreMenu({
  panels,
  statuses,
  at,
  onPin,
  onSelect,
  onClose,
}: {
  readonly panels: readonly SeoPanelId[];
  readonly statuses: Partial<Record<SeoPanelId, RailStatus>>;
  readonly onPin: (ids: SeoPanelId[]) => void;
  readonly at: { readonly x: number; readonly y: number };
  readonly onSelect: (panel: SeoPanelId) => void;
  /** `refocus`: give focus back to the More button (Escape, Tab). */
  readonly onClose: (refocus: boolean) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const [pins, setPins] = useState<SeoPanelId[] | null>(null);
  const managing = pins !== null;
  const items = () => [...(menu.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? [])];
  useLayoutEffect(() => {
    items()[0]?.focus();
  }, [managing]);
  useEffect(() => {
    // A press anywhere else closes it.
    const away = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node) && !(event.target as Element | null)?.closest?.('[data-testid="seo-rail-more"]')) onClose(false);
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [onClose]);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const move = (to: number) => {
      event.preventDefault();
      list[(to + list.length) % list.length]?.focus();
    };
    if (event.key === 'ArrowDown') move(at + 1);
    else if (event.key === 'ArrowUp') move(at - 1);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(list.length - 1);
    else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      onClose(true);
    }
  };
  return (
    <div ref={menu} className="seo-more-menu" data-testid="seo-more-menu" role="menu" aria-label={MORE_PANELS_LABEL} style={{ left: at.x, top: at.y }} onKeyDown={onKeyDown}>
      {panels.map((id) => {
        const Icon = PANEL_ICONS[id];
        const status = statuses[id];
        return (
          <button
            key={id}
            type="button"
            role={managing ? 'menuitemcheckbox' : 'menuitem'}
            aria-checked={pins?.includes(id)}
            tabIndex={-1}
            className="seo-more-item"
            data-testid="seo-more-item"
            data-panel={id}
            data-status={status}
            aria-description={status && STATUS_LABELS[status]}
            onClick={() => {
              if (!pins) return onSelect(id);
              setPins(pins.includes(id) ? pins.filter((pin) => pin !== id) : [...pins, id]);
            }}
          >
            {pins && <span aria-hidden="true">{pins.includes(id) ? '☑' : '☐'}</span>}
            <Icon />
            <span className="seo-more-label">{PANEL_LABELS.get(id)}</span>
            {status ? (
              <span className="seo-more-dot seo-rail-dot" data-status={status} aria-hidden="true">
                {status === 'pass' ? <PassCheck /> : null}
              </span>
            ) : null}
          </button>
        );
      })}
      <button className="seo-more-item pin-mode" type="button" role="menuitem" tabIndex={-1} onClick={() => (pins ? onPin(pins) : setPins([]))}>
        {managing ? 'Done' : 'Manage pins'}
      </button>
    </div>
  );
}

function Rail({
  open,
  named,
  namesFit,
  onToggleNames,
  livePage,
  panel,
  response,
  unpinned,
  togglePinned,
  onSelect,
  onJump,
  openSheet,
  itemRefs,
  moreRef,
}: {
  readonly open: boolean;
  /** Each item shows its name (else its icon alone, with a tooltip); `namesFit`: the row has room for them. */
  readonly named: boolean;
  readonly namesFit: boolean;
  readonly onToggleNames: () => void;
  readonly livePage: boolean;
  readonly panel: SeoPanelId;
  readonly response: SeoAuditResponse | null;
  readonly togglePinned: (id: SeoPanelId) => void;
  readonly unpinned: ReadonlySet<SeoPanelId>;
  readonly onSelect: (panel: SeoPanelId) => void;
  /** Opens a panel from the More menu (never collapses), focusing its rail item. */
  readonly onJump: (panel: SeoPanelId) => void;
  /** Opens the sidebar (if collapsed) to make room for a pop-up. */
  readonly openSheet: () => void;
  readonly itemRefs: Map<SeoPanelId, HTMLButtonElement>;
  readonly moreRef: { current: HTMLButtonElement | null };
}) {
  const statuses = railStatuses(response);
  const shown = railPanels(unpinned, open ? panel : null);
  const more = morePanels(unpinned);
  const groups = railGroupStarts(shown);
  // Beside an open panel frost draws the tooltip; the names need none, and collapsed the native one stays.
  const tips = open && !named;
  const list = useRef<HTMLDivElement>(null);
  const [below, setBelow] = useState(0);
  const [overflow, setOverflow] = useState(false);
  function measure() {
    const el = list.current;
    if (!el) return;
    const bottom = el.getBoundingClientRect().bottom;
    const control = el.nextElementSibling;
    const reserve = control?.classList.contains('rail-scroll') ? control.getBoundingClientRect().height + parseFloat(getComputedStyle(el).rowGap) : 0;
    const over = el.scrollHeight > el.clientHeight + reserve + 1;
    // The button goes once everything fits: the focus on it goes to the open panel's item, else the nearest.
    if (!over && reserve > 0 && control === document.activeElement) (itemRefs.get(panel) ?? itemRefs.get(shown.at(-1)!))?.focus();
    setOverflow(over);
    setBelow([...el.children].filter((child) => child.getBoundingClientRect().bottom > bottom + 1).length);
  }
  useLayoutEffect(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(list.current!);
    measure();
    return () => observer.disconnect();
  }, [unpinned, open, panel, named]);
  const moreStatus = worstStatus(statuses, more);
  // The hovered item's label, drawn beside it over the open panel (the native `title` waits ~1 s).
  // Collapsed, the tab's view sits beside the rail and would cover it: the native `title` stays.
  const [tip, setTip] = useState<{ readonly label: string; readonly x: number; readonly y: number } | null>(null);
  const [menuAt, setMenuAt] = useState<{ readonly x: number; readonly y: number } | null>(null);
  const [menuAsked, setMenuAsked] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const hideTip = () => {
    window.clearTimeout(timer.current);
    setTip(null);
  };
  const showTip = (el: HTMLElement, label: string) => {
    window.clearTimeout(timer.current);
    const place = () => {
      const r = el.getBoundingClientRect();
      setTip({ label, x: r.right + 8, y: r.top + r.height / 2 });
    };
    // Already showing (moving down the rail): the next label at once.
    if (tip) place();
    else timer.current = window.setTimeout(place, RAIL_TOOLTIP_DELAY_MS);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) setMenuAt(null);
  }, [open]);
  useEffect(() => {
    if (!tips) hideTip();
  }, [tips]);
  // The menu is placed once the sidebar is open (it is drawn over the panel, never over the page).
  useLayoutEffect(() => {
    if (!menuAsked || !open) return;
    setMenuAsked(false);
    const r = moreRef.current?.getBoundingClientRect();
    // Beside the button, kept inside the window (each item is 34 px, plus the menu's padding).
    if (r) setMenuAt({ x: r.right + 8, y: Math.max(8, Math.min(r.top, window.innerHeight - 8 - ((more.length + 1) * 34 + 10))) });
  }, [menuAsked, open, moreRef, more.length]);
  const closeMenu = (refocus: boolean) => {
    setMenuAt(null);
    if (refocus) moreRef.current?.focus();
  };
  return (
    <>
      <nav className="seo-rail" aria-label="SEO panels" data-testid="seo-rail">
        <div
          ref={list}
          className="seo-rail-list"
          onScroll={(event) => {
            measure();
            // Moving focus can scroll the list before the tooltip delay has elapsed.
            const el = event.currentTarget;
            const focused = el.querySelector<HTMLElement>(':focus-visible');
            if (tips && focused) {
              const bounds = el.getBoundingClientRect();
              const item = focused.getBoundingClientRect();
              if (item.top >= bounds.top && item.bottom <= bounds.bottom) {
                showTip(focused, focused.getAttribute('aria-label')!);
                return;
              }
            }
            hideTip();
          }}
        >
          {shown.map((id) => {
            const item = SEO_PANELS.find((p) => p.id === id)!;
            const Icon = PANEL_ICONS[item.id];
            const status = statuses[item.id];
            const selected = open && item.available && item.id === panel;
            const label = PANEL_LABELS.get(item.id)!;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  if (el) itemRefs.set(item.id, el);
                  else itemRefs.delete(item.id);
                }}
                type="button"
                className="seo-rail-item"
                data-testid="seo-rail-item"
                data-panel={item.id}
                data-status={status}
                data-selected={selected}
                data-group={named && groups.has(item.id) ? 'start' : undefined}
                data-unpinned={unpinned.has(item.id) ? 'true' : undefined}
                aria-current={selected ? 'page' : undefined}
                aria-disabled={!item.available}
                disabled={!item.available}
                aria-label={label}
                aria-description={status && STATUS_LABELS[status]}
                onFocus={(e) => {
                  e.currentTarget.scrollIntoView({ block: 'nearest' });
                  if (tips && e.currentTarget.matches(':focus-visible')) showTip(e.currentTarget, label);
                }}
                onBlur={hideTip}
                title={open || named ? undefined : label}
                onPointerEnter={(e) => tips && showTip(e.currentTarget, label)}
                onPointerLeave={hideTip}
                onClick={() => {
                  hideTip();
                  onSelect(item.id);
                }}
              >
                <Icon />
                {status ? (
                  <span className="seo-rail-dot" data-status={status} aria-hidden="true">
                    {status === 'pass' ? <PassCheck /> : null}
                  </span>
                ) : null}
                <span className="seo-rail-label">{item.available ? item.label : 'Soon'}</span>
              </button>
            );
          })}
        </div>
        {overflow && (
          <button
            type="button"
            className="rail-scroll"
            data-testid="seo-rail-down"
            aria-label={below ? `${below} panels below, scroll down` : 'Scroll to first panel'}
            onClick={() => {
              const el = list.current;
              if (el) el.scrollTop = below ? el.scrollTop + el.clientHeight : 0;
            }}
          >
            {below ? `↓ ${below}` : '↑'}
          </button>
        )}
        {more.length > 0 ? (
          <button
            ref={(el) => {
              moreRef.current = el;
            }}
            type="button"
            className="seo-rail-item seo-rail-more"
            data-testid="seo-rail-more"
            data-status={moreStatus ?? undefined}
            aria-haspopup="menu"
            aria-expanded={menuAt !== null}
            aria-label={MORE_PANELS_LABEL}
            aria-description={moreStatus ? STATUS_LABELS[moreStatus] : undefined}
            onFocus={(e) => tips && e.currentTarget.matches(':focus-visible') && showTip(e.currentTarget, MORE_PANELS_LABEL)}
            onBlur={hideTip}
            title={open || named ? undefined : MORE_PANELS_LABEL}
            onPointerEnter={(e) => tips && showTip(e.currentTarget, MORE_PANELS_LABEL)}
            onPointerLeave={hideTip}
            onClick={() => {
              hideTip();
              if (menuAt !== null) return closeMenu(false);
              openSheet();
              setMenuAsked(true);
            }}
          >
            <MorePanelsIcon />
            {moreStatus ? (
              <span className="seo-rail-dot" data-status={moreStatus} aria-hidden="true">
                {moreStatus === 'pass' ? <PassCheck /> : null}
              </span>
            ) : null}
            <span className="seo-rail-label">{MORE_PANELS_LABEL}</span>
          </button>
        ) : null}
        <UpdateNotice livePage={livePage} sheetOpen={open} openSheet={openSheet} />
        <div className="seo-rail-foot">
          <button
            type="button"
            className="tool seo-rail-settings"
            data-testid={SETTINGS_BUTTON.testId}
            aria-label={SETTINGS_BUTTON.label}
            title={SETTINGS_BUTTON.title}
            onClick={() => requestSettings(SETTINGS_BUTTON.section)}
          >
            <SettingsIcon />
            {named ? <span aria-hidden="true">{SETTINGS_BUTTON.label}</span> : null}
          </button>
          <button
            type="button"
            className="tool seo-rail-names"
            data-testid="seo-rail-names"
            aria-label={named ? RAIL_TOGGLE_LABELS.names : RAIL_TOGGLE_LABELS.icons}
            aria-disabled={!namesFit}
            title={!namesFit ? RAIL_NAMES_NO_ROOM : named ? RAIL_TOGGLE_LABELS.names : RAIL_TOGGLE_LABELS.icons}
            onClick={onToggleNames}
          >
            <ChevronIcon />
          </button>
        </div>
      </nav>
      {tip ? (
        <div className="seo-rail-tip" data-testid="seo-rail-tip" role="presentation" aria-hidden="true" style={{ left: tip.x, top: tip.y }}>
          {tip.label}
        </div>
      ) : null}
      {menuAt !== null && open ? (
        <MoreMenu
          panels={more}
          onPin={(pins) => {
            pins.forEach(togglePinned);
            closeMenu(pins.length !== more.length);
            if (pins.length === more.length) itemRefs.get(panel)?.focus();
          }}
          statuses={statuses}
          at={menuAt}
          onClose={closeMenu}
          onSelect={(id) => {
            setMenuAt(null);
            onJump(id);
          }}
        />
      ) : null}
    </>
  );
}

function Skeleton() {
  return (
    <div className="seo-skeleton" data-testid="seo-pending" aria-busy="true" aria-label="Auditing this page">
      <div className="seo-skeleton-score">
        <span className="seo-skeleton-ring" />
        <span className="seo-skeleton-lines">
          <span className="seo-skeleton-line seo-skeleton-w40" />
          <span className="seo-skeleton-line seo-skeleton-w70" />
          <span className="seo-skeleton-line seo-skeleton-w55" />
        </span>
      </div>
      {[0, 1, 2, 3].map((n) => (
        <span key={n} className="seo-skeleton-block" />
      ))}
    </div>
  );
}

function Hint({ title, message, testId, reason, retry }: { readonly title: string; readonly message: string; readonly testId: string; readonly reason?: string; readonly retry?: () => void }) {
  return (
    <div className="seo-hint" data-testid={testId} data-reason={reason}>
      <span className="seo-hint-art" aria-hidden="true">
        <AuditArt />
      </span>
      <p className="seo-hint-title">{title}</p>
      <p className="seo-hint-message" data-testid={`${testId}-message`}>
        {message}
      </p>
      {retry ? (
        <button type="button" className="panel-button panel-button-primary seo-hint-button" data-testid="seo-retry" onClick={retry}>
          <ReloadIcon />
          <span>Retry</span>
        </button>
      ) : null}
    </div>
  );
}

/** Findings about the title and the description: Content's Preview, where they are written, is where they lead. */
const SNIPPET_FINDINGS = /^(title|meta-description)-/;

type Shortcut = (to: 'content' | 'images' | 'links' | 'search-console', source: HTMLElement, destination: string) => void;

function PanelBody({
  retry,
  inspection,
  shortcut,
  tab,
  panel,
  response,
  notesGeneration,
  onOpenPanel,
  visible,
  position,
  destination,
}: {
  readonly retry?: () => void;
  readonly inspection: boolean;
  readonly shortcut: Shortcut;
  readonly visible: boolean;
  readonly position?: FindingPosition;
  /** The part of the panel another panel's button leads to (its test id). */
  readonly destination?: string;
  readonly tab: TabState | undefined;
  readonly panel: SeoPanelId;
  readonly response: SeoAuditResponse | null;
  readonly notesGeneration?: number;
  /** Opens another panel from inside one (the Overview's AI-readiness tile). */
  readonly onOpenPanel: (panel: SeoPanelId, from?: FindingPosition) => void;
}) {
  // The SERP and Visibility panels render from main's `serp.*` state, never waiting for the audit (serp-panels.feature.md).
  if (tab && panel === 'serp') return <Serp tab={tab} />;
  // Visibility's AI-readiness section reads the audit when it is ready, and is pending until then.
  if (tab && panel === 'visibility') return <Visibility tab={tab} audit={response?.status === 'ready' ? response.audit : null} />;
  if (panel === 'changes') return <Changes tab={tab} response={response} />; // Phase 6: history shows whatever the audit's state.
  if (panel === 'inspector') return <Inspector tab={tab} />; // Phase 6 Task 8: the page's DOM, whatever the audit's state.
  // Search Console has no rules: it does not wait for the audit (`gsc-panel.feature.md`).
  if (panel === 'search-console') {
    const canonical = response?.status === 'ready' ? response.audit.indexability.canonical.effective : undefined;
    return <GscPanel tab={tab} inspection={inspection} auditCanonical={canonical} />;
  }
  if (!tab || response === null) return <Hint testId="seo-empty" title="No page yet" message="Open a web page and frost audits it here: a health score, ranked issues and what search engines read." />;
  if (response.status === 'pending') return <Skeleton />;
  if (response.status === 'unavailable') {
    return <Hint testId="seo-unavailable" reason={response.reason} title="Audit unavailable" message={SEO_UNAVAILABLE_MESSAGES[response.reason]} retry={retry} />;
  }
  switch (panel) {
    case 'on-page':
      return <OnPage shortcut={shortcut} audit={response.audit} tab={tab} />;
    case 'content':
      // On-Page's button is about the cut on mobile; the findings' rules measure the desktop result.
      return <Content audit={response.audit} tab={tab} device={destination ? 'mobile' : 'desktop'} destination={destination ?? (position && SNIPPET_FINDINGS.test(position.ruleId) ? 'seo-content-snippet' : undefined)} notesGeneration={notesGeneration} />;
    case 'links':
      return <Links audit={response.audit} audited={readsShownDocument(response, tab)} tab={tab} />;
    case 'images':
      return <Images key={`${tab.id}:${response.audit.takenAt}:${position?.ruleId ?? ''}`} audit={response.audit} tab={tab} rule={position?.ruleId} />;
    case 'social':
      return <Social audit={response.audit} tab={tab} />;
    case 'schema':
      return <Schema key={response.audit.takenAt} audit={response.audit} tab={tab} />;
    case 'indexability':
      return <Indexability shortcut={shortcut} audit={response.audit} audited={readsShownDocument(response, tab)} tab={tab} />;
    case 'speed':
      return <Speed audit={response.audit} tab={tab} renderProfile={response.renderProfile ?? null} />;
    case 'compliance':
      return <Compliance audit={response.audit} tab={tab} run={response.accessibilityRun ?? IDLE_A11Y_RUN} />;
    case 'javascript':
      return <JavaScript audit={response.audit} tab={tab} />;
    default:
      return (
        <>
          <AuditProfileNote renderProfile={response.renderProfile ?? null} tabOverrides={response.tabOverrides ?? null} />
          <Overview
            accessibility={a11yView(response.accessibilityRun ?? IDLE_A11Y_RUN, response.audit.compliance.accessibility)}
            key={`${tab.id}:${response.audit.takenAt}`}
            restore={position}
            visible={visible}
            audit={response.audit}
            tab={tab}
            onOpenPanel={onOpenPanel}
            notesGeneration={notesGeneration}
          />
        </>
      );
  }
}

/** The control that has the focus; `null` when nothing has. */
const focused = () => (document.activeElement === document.body ? null : document.activeElement);

export function SeoSidebar({
  sampleOutline,
  folded = false,
  onQuickOpen,
  tab,
  open,
  response,
  onOpenChange,
  jump,
  notesGeneration,
}: {
  readonly tab: TabState | undefined;
  readonly open: boolean;
  readonly response: SeoAuditResponse | null;
  readonly onOpenChange: (open: boolean) => void;
  readonly sampleOutline?: ReactNode;
  readonly folded?: boolean;
  readonly onQuickOpen?: () => void;
  readonly jump?: PanelJump | null;
  /** Main's content notes generation (`BrowserState.contentNotesGeneration`), for the Content panel. */
  readonly notesGeneration?: number;
}) {
  const [panel, setPanel] = useState<SeoPanelId>(DEFAULT_SEO_PANEL);
  const sample = panel === 'overview' ? sampleOutline : null;
  // An Overview finding belongs only to the originating document and audit.
  const [inspection, setInspection] = useState<{ key: string; position: FindingPosition } | null>(null);
  const auditKey = (open || folded) && tab && response?.status === 'ready' ? `${tab.id}:${tab.documentSeq}:${response.audit.takenAt}:${response.audit.url}` : null;
  // Shortcuts follow a document across rescoring. Only a finding needs an exact audit timestamp.
  const documentKey = tab ? pageKey(tab) : null;
  const [route, setRoute] = useState<{ key: string; origin: SeoPanelId; source: string; scroll: number; destination: string; landed?: boolean } | null>(null);
  // What the reader opened in the sheet stays while this document shows, whatever takes the panel away.
  const chosen = useMemo(() => new Map<string, unknown>(), [documentKey]);
  const kept = useMemo(() => ({ chosen, led: new Map<string, unknown>() }), [chosen, panel]);
  const body = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const addressButton = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState('');
  const [toolStatus, setToolStatus] = useState<string | null>(null);
  const [requested, setRequested] = useState(false);
  // Whether the focus is in the sheet, and the header's or the message's button that holds it for a control that went away.
  const focusInSheet = useRef(false);
  const standIn = useRef<Element | null>(null);
  const handing = useRef<Element | null>(null);
  // The panel's control the reader stood on, until they move or run an audit: it has the focus again once its panel is back.
  const stoodOn = useRef<{ readonly panel: SeoPanelId; readonly id: string } | null>(null);
  // The panel's scroll position (another panel or document starts anew), and whether an audit's skeleton or message stands in its place.
  const scrolled = useRef(0);
  const away = SEO_PANELS.find((p) => p.id === panel)!.categories.length > 0 && response !== null && response.status !== 'ready';
  useLayoutEffect(() => {
    if (!away && body.current && scrolled.current > 0) body.current.scrollTop = scrolled.current;
  }, [away]);
  useLayoutEffect(() => {
    setExpanded(false);
    scrolled.current = 0;
    const el = body.current;
    if (route && route.key !== documentKey) {
      // Leave the dedicated inspection view without mounting Search Console performance.
      if (route.origin === 'indexability' && panel === 'search-console') setPanel('indexability');
      setRoute(null);
    }
    // Overview restores the exact evidence position in its own layout effect.
    if (el && (panel !== 'overview' || inspection?.key !== auditKey)) el.scrollTop = 0;
  }, [panel, documentKey]);
  // Where a button led, or stood: once it is there, for an audit may stand in the panel's place first.
  const waiting = useRef<typeof route>(null);
  // Whether the reader moved the focus since the wait began; the button that holds it for them is not a move.
  const moved = useRef(false);
  useEffect(
    () =>
      onReaderMove((target) => {
        if (target !== handing.current && !standIn.current?.contains(target as Node | null)) moved.current = true;
      }),
    [],
  );
  useLayoutEffect(() => {
    const el = body.current;
    const returning = route?.origin === panel;
    if (!el || !route || route.key !== documentKey || (route.landed && !returning)) return;
    const late = waiting.current === route;
    if (away) {
      if (!late) moved.current = false;
      waiting.current = route;
      return;
    }
    const target = el.querySelector<HTMLElement>(`[data-testid="${returning ? route.source : route.destination}"]`);
    // A closed section row holds the target: open it first, so it can be scrolled to and focused.
    for (let row = target?.closest('details'); row; row = row.parentElement?.closest('details')) row.open = true;
    el.scrollTop = returning ? route.scroll : 0;
    if (target) {
      if (target.tabIndex < 0) target.tabIndex = -1;
      // After a wait, only if the reader went nowhere else meanwhile.
      if (!late || !moved.current) target.focus({ preventScroll: true });
      // On return too: the panel may be laid out differently than when it was left.
      target.scrollIntoView({ block: 'nearest' });
    }
    // It led there once: what the reader picks next is theirs.
    setRoute(returning ? null : { ...route, landed: true });
  }, [panel, documentKey, away, route]);
  useEffect(() => setCopied(''), [tab?.url, panel]);
  // "Set target query…" waits for its field in the Content panel only.
  useEffect(() => {
    if (panel !== 'content') cancelTargetQueryFocus();
  }, [panel]);
  const shortcut: Shortcut = (to, source, destination) => {
    if (!documentKey) return;
    setRoute({ key: documentKey, origin: panel, source: source.dataset.testid!, scroll: body.current?.scrollTop ?? 0, destination });
    setInspection(null);
    setPanel(to);
  };
  const position = inspection?.key === auditKey ? inspection?.position : undefined;
  useEffect(() => {
    if (inspection && !position) setInspection(null);
  }, [inspection, position]);
  const railItems = useRef(new Map<SeoPanelId, HTMLButtonElement>()).current;
  const moreButton = useRef<HTMLButtonElement | null>(null);
  const aside = useRef<HTMLElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const present = useExitPresence(open, sheet);
  usePaneLayout('sidebar', present && !folded, aside);
  const [unpinned, togglePinned] = useSidebarPins();
  const railNames = useRailNames();
  // Focus for a panel's rail item once it is rendered (an unpinned panel's item appears only once it is open).
  const focusItem = useRef<SeoPanelId | null>(null);
  useEffect(() => {
    const id = focusItem.current;
    if (id === null) return;
    focusItem.current = null;
    (railItems.get(id) ?? moreButton.current)?.focus();
  });
  /** Focuses `id`'s rail item now if it is there (it stays: the panel is opening), else once it is rendered. */
  const focusRail = (id: SeoPanelId) => {
    const item = railItems.get(id);
    if (item) item.focus();
    else focusItem.current = id;
  };
  // A command palette jump (`command-palette.feature.md`): open on that panel, focusing its rail item if asked.
  useEffect(() => {
    if (!jump) return;
    setRoute(null);
    setInspection(null);
    setPanel(jump.panel);
    onOpenChange(true);
    if (jump.focus) focusRail(jump.panel);
  }, [jump]);
  const wasOpen = useRef(open);
  // Collapsing from inside the panel (its button, or the shortcut while focus was in it) would drop
  // focus with the panel: it moves to the open panel's rail item instead (an unpinned panel's is
  // gone with it: "More panels" then).
  useEffect(() => {
    if (wasOpen.current && !open) {
      // A folded sheet stays mounted. Its hidden field may still be active until the next layout.
      const active = focused();
      if (active === null || !document.contains(active) || sheet.current?.contains(active)) (railItems.get(panel) ?? moreButton.current)?.focus();
    }
    if (!open) focusInSheet.current = false;
    wasOpen.current = open;
  }, [open, panel, railItems]);
  // The page overlay never outlives its toggle: collapsing the sidebar or leaving the panel that owns
  // it turns it off (`HIGHLIGHT_PANELS`).
  const highlight = tab?.highlight ?? 'off';
  const tabId = tab?.id;
  // Clear the outgoing overlay before Overview's effect restores a selected finding.
  useLayoutEffect(() => {
    if (tabId !== undefined && highlightToClear(highlight, panel, open)) void actions.setHighlight(tabId, 'off');
  }, [tabId, highlight, panel, open]);
  const current = SEO_PANELS.find((p) => p.id === panel)!;
  // Tools without scored checks publish their own footer status.
  const audited = !sample && tab !== undefined && response !== null && current.categories.length > 0;
  const status = sample ? 'Practice only' : (toolStatus ?? 'No page selected');
  const ready = response?.status === 'ready' ? response : null;
  const manyRows = ready && ((panel === 'links' && ready.audit.page.linkList.length >= 100) || (panel === 'images' && ready.audit.page.imageList.length >= 100));
  const address = ready?.url ?? tab?.url ?? '';
  const host = hostOf(address);
  const path = host ? new URL(address).pathname : '';
  const pending = requested || response?.status === 'pending';
  const rerun =
    tab && !pending && canRerun(response)
      ? () => {
          stoodOn.current = null;
          setRequested(true);
          void actions.rerunAudit(tab.id).finally(() => setRequested(false));
        }
      : undefined;
  // A control of the sheet that goes away while it has the focus (an audit takes the panel's, the Audit
  // button goes when the audit fails, Retry with its message) hands it to what runs an audit now, or else
  // to the button that is always there. Focus anywhere else stays.
  useLayoutEffect(() => {
    const at = focused();
    if (at ? at !== standIn.current : !focusInSheet.current) return;
    const from = stoodOn.current;
    let late: (() => void) | undefined;
    if (from?.panel !== panel) stoodOn.current = null;
    else if (at && !away) {
      const el = body.current;
      const giveBack = (): boolean => {
        const [found, another] = el?.querySelectorAll<HTMLElement>(`[data-testid="${CSS.escape(from.id)}"]`) ?? [];
        // One of several rows is not known to be the same.
        if (!found || another) return false;
        // A new document has its disclosures as every one starts: in a closed one it can't have the focus, but what opens that can.
        let back = found;
        for (let row = found.closest('details'); row; row = row.parentElement?.closest('details') ?? null) {
          const summary = row.querySelector<HTMLElement>(':scope > summary');
          if (!row.open && summary && !summary.contains(back)) back = summary;
        }
        back.focus({ preventScroll: true });
        // A panel starts at its top, but the keyboard's focus is in sight.
        if (back.matches(':focus-visible')) back.scrollIntoView({ block: 'nearest' });
        return true;
      };
      if (giveBack()) return;
      // A card that asks main first has its button later: then, unless the reader has moved on.
      if (el) {
        const seen = new MutationObserver(() => {
          if (stoodOn.current !== from || focused() !== standIn.current || giveBack()) seen.disconnect();
        });
        seen.observe(el, { childList: true, subtree: true });
        late = () => seen.disconnect();
      }
    }
    const next = ['seo-retry', 'seo-rerun', 'seo-collapse'].map((id) => sheet.current?.querySelector<HTMLElement>(`[data-testid="${id}"]`)).find(Boolean) ?? null;
    if (next !== at) {
      // Known as the stand-in while it takes the focus, though the control that hands it over is left then.
      handing.current = next;
      next?.focus();
      handing.current = null;
    }
    standIn.current = next;
    return late;
  }, [panel, documentKey, response?.status, ready?.audit.takenAt, !rerun, !position]);
  // A jump from inside a panel (the Overview's AI-readiness tile), as the palette's and the DevTools
  // drawer's jumps do: that panel, with focus on its rail item (the button that asked goes with the old panel).
  const openFromPanel = (id: SeoPanelId, from?: FindingPosition) => {
    setRoute(null);
    setInspection(from && auditKey ? { key: auditKey, position: from } : null);
    setPanel(id);
    onOpenChange(true);
    // Filtered Images focuses its matching row, even when its SEO Rail item mounts later.
    if (id !== 'images' || !from || !IMAGE_FINDING_FILTERS[from.ruleId]) focusRail(id);
  };
  const select = (id: SeoPanelId) => {
    setInspection(null);
    setRoute(null);
    // The open panel's rail item collapses the sidebar; any other opens it on that panel.
    if (open && id === panel) onOpenChange(false);
    else {
      setPanel(id);
      onOpenChange(true);
    }
  };
  const pinned = !unpinned.has(panel);
  const readMs = ready ? Math.max(1, Math.round(ready.audit.durationMs)) : 0;
  return (
    <aside ref={aside} className="seo" data-testid="seo-sidebar" data-open={open} data-rail={railNames.named ? 'names' : 'icons'} aria-label="SEO">
      <Rail
        open={open}
        named={railNames.named}
        namesFit={railNames.fits}
        onToggleNames={railNames.toggle}
        livePage={!!tab && !tab.error && !tab.crashed && (tab.loading || tab.url !== '')}
        panel={panel}
        response={response}
        unpinned={unpinned}
        togglePinned={togglePinned}
        onSelect={select}
        onJump={openFromPanel}
        openSheet={() => onOpenChange(true)}
        itemRefs={railItems}
        moreRef={moreButton}
      />
      {present || folded ? (
        <div
          ref={sheet}
          hidden={folded}
          inert={!open}
          data-exiting={!open && !folded ? true : undefined}
          className="seo-panel"
          data-testid="seo-panel"
          data-panel={panel}
          onFocus={({ target }) => {
            focusInSheet.current = true;
            const id = body.current?.contains(target) ? target.dataset.testid : undefined;
            if (target !== handing.current) stoodOn.current = id === undefined ? null : { panel, id };
          }}
          onBlur={() => {
            focusInSheet.current = false;
            standIn.current = null;
            if (handing.current === null) stoodOn.current = null;
          }}
        >
          <header className="seo-head">
            <div className="seo-head-text">
              <h2 className="seo-head-title">{current.label}</h2>
              {sample ? (
                <span className="seo-head-sub" data-testid="seo-audit-url">Sample audit</span>
              ) : host && (
                <button
                  ref={addressButton}
                  type="button"
                  className="sheet-address"
                  data-testid="seo-address"
                  aria-expanded={expanded}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setExpanded(false);
                  }}
                  onClick={() => {
                    setExpanded(!expanded);
                    setCopied('');
                  }}
                >
                  <span className="seo-head-sub" data-testid="seo-audit-url" title={isolatedTooltip(address)}>
                    <bdi>{host}</bdi>
                    <bdi dir="rtl">
                      <bdi dir="ltr">{path}</bdi>
                    </bdi>
                  </span>
                </button>
              )}
            </div>
            {isAlwaysPinned(panel) ? null : (
              <button
                type="button"
                className="tool seo-head-tool seo-pin"
                data-testid="seo-pin"
                aria-pressed={pinned}
                aria-label={PIN_PANEL_LABEL}
                title={pinned ? PIN_PANEL_TITLES.pinned : PIN_PANEL_TITLES.unpinned}
                onClick={() => togglePinned(panel)}
              >
                <PinIcon />
              </button>
            )}
            {audited && response?.status !== 'unavailable' ? (
              <button type="button" className="tool seo-head-tool sheet-audit" data-testid="seo-rerun" aria-label="Run the audit again" title="Run the audit again" aria-disabled={!rerun} onClick={rerun}>
                <ReloadIcon />
                <span>{pending ? 'Auditing…' : 'Audit'}</span>
              </button>
            ) : null}
            <button
              type="button"
              className="tool seo-head-tool"
              data-testid="seo-collapse"
              aria-label="Collapse the SEO sidebar"
              title="Collapse (Ctrl/⌘+Shift+S)"
              onClick={() => {
                onOpenChange(false);
                focusItem.current = panel;
              }}
            >
              <ChevronIcon className="seo-collapse-icon" />
            </button>
          </header>
          {expanded && (
            <div
              className="sheet-full-address"
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setExpanded(false);
                  addressButton.current?.focus();
                }
              }}
            >
              <bdi data-testid="seo-full-url">{address}</bdi>
              {tab && ready && (
                <button
                  type="button"
                  className="seo-toggle"
                  onClick={() => {
                    void actions.copyUrl(tab.id, auditRef(ready.audit), { currentPage: true }).then((ok) => setCopied(ok ? 'Copied' : 'Could not copy'));
                  }}
                >
                  Copy URL
                </button>
              )}{' '}
              <span role="status">{copied}</span>
            </div>
          )}
          {route && route.key === documentKey && panel !== route.origin && (
            <button className="seo-link-button finding-back" type="button" onClick={() => setPanel(route.origin)}>
              <ChevronIcon /> Back to {PANEL_LABELS.get(route.origin)}
            </button>
          )}
          {position && panel !== 'overview' ? (
            <button className="seo-link-button finding-back" type="button" onClick={() => setPanel('overview')}>
              <ChevronIcon /> Back to findings
            </button>
          ) : null}
          <SheetFlash>
            <div
              key={panel}
              ref={body}
              className="seo-body"
              data-long-list={manyRows || undefined}
              onScroll={(event) => {
                if (!away) scrolled.current = event.currentTarget.scrollTop;
              }}
            >
              {sample ?? (
                <SheetStatus.Provider value={setToolStatus}>
                  <SheetKept.Provider value={kept}>
                    <PanelBody
                      retry={rerun}
                      inspection={route?.origin === 'indexability'}
                      shortcut={shortcut}
                      tab={tab}
                      panel={panel}
                      response={response}
                      notesGeneration={notesGeneration}
                      onOpenPanel={openFromPanel}
                      visible={open}
                      position={position}
                      destination={route && route.key === documentKey && !route.landed ? route.destination : undefined}
                    />
                  </SheetKept.Provider>
                </SheetStatus.Provider>
              )}
            </div>
          </SheetFlash>
          <footer className="seo-foot">
            {ready && audited && !pending ? (
              // Under the panel's minimum the duration goes (seo-sheet.css) and the tooltip keeps it.
              <span data-testid="seo-duration" data-ms={Math.round(ready.audit.durationMs)} title={`Read in ${readMs} ms`}>
                Audited {new Date(ready.audit.takenAt).toLocaleTimeString()} <span className="seo-foot-ms">in {readMs} ms</span>
              </span>
            ) : (
              <span role="status">{audited ? (pending ? 'Auditing this page…' : 'Audit unavailable') : status}</span>
            )}
            {onQuickOpen && (
              <button className="finding-quick" type="button" onClick={onQuickOpen}>
                <kbd>{shortcutLabel('Mod+K', /\bMac/.test(navigator.userAgent))}</kbd> Quick open
              </button>
            )}
          </footer>
        </div>
      ) : null}
      {open ? <PaneSeparator pane="sidebar" /> : null}
    </aside>
  );
}
