import { useState } from 'react';
import type { TabState } from '@app/specs/browser.spec';
import { ZOOM_FACTORS, ZOOM_TOLERANCE } from '@app/specs/page-commands.spec';
import type { RenderNotesToggle } from '@app/specs/render-profile.spec';
import { NOTICE_MESSAGES, UNRESPONSIVE_STATUS, type NoticeKind } from '@app/specs/tabs.spec';
import type { Connection } from '../hooks/usePing';
import { auditTime, auditWords, severityCount } from '../audit-summary-view';
import { requestDevtools } from '../devtools-palette';
import { requestHelpSheet } from '../help-palette';
import { DrawerIcon, FeedbackIcon, LockIcon, MinusIcon, NotSecureIcon, PlusIcon, ReloadIcon } from '../icons';
import { actions } from '../ipc';
import { panelHost } from '../page-error';
import { renderNotes } from '../render-control-view';
import { formatCount } from '../seo-view';
import { StatusOverridesChip, StatusProfileChip } from './RenderProfile';
import { hostOf, tabSecurity } from '../security';
import { zoomLabel } from '../zoom-label';
import { StatusMark } from './StatusMark';
import '../chrome.css';

// The status bar of the browser chrome (`App.tsx`; spec `browser-chrome.feature.md`, The status bar): the page's
// findings and security, or a message in their place, the render chips (the only place the render summary is
// written; they toggle the render notes row, `render-profile.feature.md`, The status bar's render chips), the SEO
// Devtools switch, the zoom, Feedback and the connection. It is never wider than the window: its text and chips
// shrink with an ellipsis, its groups fold. Styling is the bundled styles.css and chrome.css only (strict CSP).

type AuditedTab = TabState & { readonly auditSummary: NonNullable<TabState['auditSummary']> };

/** What the page's last audit left to fix, and when it ran: the findings open Overview, the time runs it again. */
function PageAudit({ tab, onOpenOverview }: { readonly tab: AuditedTab; readonly onOpenOverview: () => void }) {
  const { auditSummary: summary } = tab;
  const [requested, setRequested] = useState(false);
  const rerun = () => {
    if (requested) return;
    setRequested(true);
    void actions.rerunAudit(tab.id).finally(() => setRequested(false));
  };
  const audited = `Audited ${auditTime(summary.auditedAt, Date.now())}`;
  const findings = (['error', 'warning'] as const).filter((severity) => summary.counts[severity] > 0);
  return (
    <div className="status-group" role="group" aria-label="Page audit" data-testid="status-audit">
      {findings.map((severity) => {
        const n = summary.counts[severity];
        const label = `${severityCount(severity, n)}. Open Overview`;
        return (
          <button key={severity} type="button" className="status-finding" data-testid="status-finding" aria-label={label} title={label} onClick={onOpenOverview}>
            <StatusMark status={severity} />
            <span>
              {formatCount(n)}
              <span className="status-finding-word">{severityCount(severity, n).slice(formatCount(n).length)}</span>
            </span>
          </button>
        );
      })}
      {findings.length === 0 ? (
        <button type="button" className="status-finding" data-testid="status-finding" aria-label={`${auditWords(summary)}. Open Overview`} title={`${auditWords(summary)}. Open Overview`} onClick={onOpenOverview}>
          <StatusMark status="pass" />
          <span className="status-finding-word">{auditWords(summary)}</span>
        </button>
      ) : null}
      <button type="button" data-testid="status-rerun" aria-label={`${audited}. Run the audit again`} title={`${audited}. Run the audit again`} aria-disabled={requested || undefined} onClick={rerun}>
        <span className="status-audited">{audited}</span>
        <ReloadIcon />
      </button>
    </div>
  );
}

function PageSecurity({ security }: { readonly security: 'secure' | 'insecure' }) {
  const words = security === 'secure' ? 'Secure connection' : 'Not secure';
  return (
    <div className="status-group">
      <span className="status-security" data-security={security} title={words}>
        {security === 'secure' ? <LockIcon /> : <NotSecureIcon />}
        <span className="status-security-word">{words}</span>
      </span>
    </div>
  );
}

/** The page's zoom, a step down and a step up (`page-commands.feature.md`, Zoom). */
function PageZoom({ zoom }: { readonly zoom: number }) {
  const least = zoom <= ZOOM_FACTORS[0] + ZOOM_TOLERANCE;
  const most = zoom >= ZOOM_FACTORS[ZOOM_FACTORS.length - 1]! - ZOOM_TOLERANCE;
  return (
    <div className="status-group status-zoom" role="group" aria-label="Page zoom">
      <button type="button" aria-label="Zoom out" title="Zoom out" aria-disabled={least || undefined} onClick={() => void (least ? undefined : actions.pageCommand('zoom-out'))}>
        <MinusIcon />
      </button>
      <output className="status-zoom-value" data-testid="status-zoom" title="Page zoom">
        {zoomLabel(zoom)}
      </output>
      <button type="button" aria-label="Zoom in" title="Zoom in" aria-disabled={most || undefined} onClick={() => void (most ? undefined : actions.pageCommand('zoom-in'))}>
        <PlusIcon />
      </button>
    </div>
  );
}

export function StatusBar({
  tab,
  notes,
  notice,
  ping,
  connection,
  devtoolsOpen,
  onOpenOverview,
}: {
  readonly tab: TabState | undefined;
  /** The active tab's notes row: its chips toggle it while the tab has any note. */
  readonly notes: RenderNotesToggle;
  readonly notice: NoticeKind | null;
  readonly ping: string;
  readonly connection: Connection;
  readonly devtoolsOpen: boolean;
  readonly onOpenOverview: () => void;
}) {
  const url = tab?.url ?? '';
  const host = hostOf(url);
  const security = tabSecurity(tab);
  // What stands in for the page's groups while it lasts; null for a page at rest.
  let message: string | null = null;
  if (tab?.loading) message = host ? `Loading ${host}…` : 'Loading…';
  else if (tab?.crashed) message = `${panelHost(url)} · Page crashed`;
  else if (tab?.error) message = `Couldn\u2019t load ${panelHost(tab.error.url)}`;
  else if (!host) message = 'Ready';
  // No toggle in HTML fullscreen: the notes row is not rendered there, so there is nothing to control.
  const toggle = tab?.fullscreen === null && renderNotes(tab).length > 0 ? notes : null;
  return (
    <footer className="status-bar" data-testid="status-bar">
      {notice !== null ? (
        <span className="status-text status-notice" data-testid="status-notice" role="status">
          {NOTICE_MESSAGES[notice]}
        </span>
      ) : tab?.unresponsive ? (
        <span className="status-text status-notice" data-testid="status-unresponsive" role="status">
          {UNRESPONSIVE_STATUS}
        </span>
      ) : message !== null ? (
        <span className="status-text">{message}</span>
      ) : (
        <>
          {tab?.auditSummary ? <PageAudit key={tab.id} tab={{ ...tab, auditSummary: tab.auditSummary }} onOpenOverview={onOpenOverview} /> : null}
          {security === 'none' ? null : <PageSecurity security={security} />}
        </>
      )}
      {tab?.renderProfile ? <StatusProfileChip state={tab.renderProfile} notes={toggle} /> : null}
      {tab ? <StatusOverridesChip tab={tab} notes={toggle} /> : null}
      <div className="status-end">
        <div className="status-group">
          <button type="button" className="status-devtools" data-testid="status-devtools" aria-label="SEO Devtools" title={`${devtoolsOpen ? 'Hide' : 'Show'} SEO Devtools (Ctrl/⌘+Shift+D)`} aria-pressed={devtoolsOpen} onClick={() => requestDevtools({ kind: 'toggle' })}>
            <DrawerIcon />
            <span className="status-label">SEO Devtools</span>
          </button>
        </div>
        {tab && url !== '' ? <PageZoom zoom={tab.zoom} /> : null}
        <div className="status-group">
          <button type="button" className="status-feedback" aria-label="Send feedback" title="Send feedback" onClick={() => requestHelpSheet('feedback')}>
            <FeedbackIcon />
            <span className="status-label">Feedback</span>
          </button>
          <span className="connection" data-state={connection} title="Connection to the frost main process">
            <span className="connection-dot" aria-hidden="true" />
            <span className={connection === 'connected' ? 'connection-label status-label' : 'connection-label'} aria-hidden="true">
              {connection === 'connected' ? 'Connected' : connection === 'connecting' ? 'Connecting…' : 'Disconnected'}
            </span>
            <output data-testid="ping" className="visually-hidden">
              {ping}
            </output>
          </span>
        </div>
      </div>
    </footer>
  );
}
