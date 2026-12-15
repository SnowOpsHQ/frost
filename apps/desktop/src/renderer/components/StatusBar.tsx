import type { TabState } from '@app/specs/browser.spec';
import type { RenderNotesToggle } from '@app/specs/render-profile.spec';
import { NOTICE_MESSAGES, UNRESPONSIVE_STATUS, type NoticeKind } from '@app/specs/tabs.spec';
import type { Connection } from '../hooks/usePing';
import { requestHelpSheet } from '../help-palette';
import { FeedbackIcon } from '../icons';
import { panelHost } from '../page-error';
import { renderNotes } from '../render-control-view';
import { StatusOverridesChip, StatusProfileChip } from './RenderProfile';
import { hostOf, tabSecurity } from '../security';
import { zoomLabel } from '../zoom-label';

// The status bar of the browser chrome (`App.tsx`; spec `browser-chrome.feature.md`, Layout): the status
// text, Feedback, the render chips (the only place the render summary is written; they toggle the render notes row,
// `render-profile.feature.md`, The status bar's render chips), the zoom and the connection. It is never
// wider than the window: its text and chips shrink with an ellipsis. Styling is the bundled styles.css only
// (strict CSP).

export function StatusBar({
  tab,
  notes,
  notice,
  ping,
  connection,
}: {
  readonly tab: TabState | undefined;
  /** The active tab's notes row: its chips toggle it while the tab has any note. */
  readonly notes: RenderNotesToggle;
  readonly notice: NoticeKind | null;
  readonly ping: string;
  readonly connection: Connection;
}) {
  const url = tab?.url ?? '';
  const host = hostOf(url);
  const security = tabSecurity(tab);
  let status = 'Ready';
  if (tab?.loading) status = host ? `Loading ${host}…` : 'Loading…';
  else if (tab?.crashed) status = `${panelHost(url)} · Page crashed`;
  else if (tab?.error) status = `Couldn\u2019t load ${panelHost(tab.error.url)}`;
  else if (host) status = security === 'secure' ? `${host} · Secure connection` : `${host} · Not secure`;
  const zoom = tab && tab.url !== '' ? zoomLabel(tab.zoom) : null;
  // No toggle in HTML fullscreen: the notes row is not rendered there, so there is nothing to control.
  const toggle = tab?.fullscreen === null && renderNotes(tab).length > 0 ? notes : null;
  return (
    <footer className="status-bar" data-testid="status-bar">
      <div className="status-start">
        {notice !== null ? (
          <span className="status-text status-notice" data-testid="status-notice" role="status">
            {NOTICE_MESSAGES[notice]}
          </span>
        ) : tab?.unresponsive ? (
          <span className="status-text status-notice" data-testid="status-unresponsive" role="status">
            {UNRESPONSIVE_STATUS}
          </span>
        ) : (
          <span className="status-text" data-security={tab?.loading ? undefined : security}>
            {status}
          </span>
        )}
        <button type="button" className="status-feedback" aria-label="Send feedback" title="Send feedback" onClick={() => requestHelpSheet('feedback')}>
          <FeedbackIcon />
          <span>Feedback</span>
        </button>
      </div>
      {tab?.renderProfile ? <StatusProfileChip state={tab.renderProfile} notes={toggle} /> : null}
      {tab ? <StatusOverridesChip tab={tab} notes={toggle} /> : null}
      {zoom !== null ? (
        <span className="status-zoom" data-testid="status-zoom" title="Page zoom">
          {zoom}
        </span>
      ) : null}
      <span className="connection" data-state={connection} title="Connection to the frost main process">
        <span className="connection-dot" aria-hidden="true" />
        <span className="connection-label" aria-hidden="true">
          {connection === 'connected' ? 'Connected' : connection === 'connecting' ? 'Connecting…' : 'Disconnected'}
        </span>
        <output data-testid="ping" className="visually-hidden">
          {ping}
        </output>
      </span>
    </footer>
  );
}
