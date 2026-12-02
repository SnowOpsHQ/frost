import { SETTINGS_BUTTON } from '@app/specs/account-settings.spec';
import type { BrowserState, TabState } from '@app/specs/browser.spec';
import { BackIcon, ForwardIcon, ReloadIcon, SettingsIcon, SidebarIcon, StopIcon } from '../icons';
import { actions } from '../ipc';
import { requestSettings } from '../settings-open';
import { AddressBar } from './AddressBar';
import { AgentToggle } from './agent/AgentToggle';
import type { AgentPanelControl } from './agent/useAgentPanel';

// The browser chrome's one row (`App.tsx`; specs `tabs.feature.md`, The chrome row, and
// `browser-chrome.feature.md`, Layout): in DOM order, which is the Tab order (`CHROME_ROW` in
// `tabs.spec.ts`), the navigation tools, the address bar (the render control at its leading end), then the
// toggle group: the SEO sidebar's toggle, the AI agent's, and the Settings button last; the loading line
// along its foot. The tabs and New tab are the page header's (`PageHeader.tsx`). Styling is the bundled
// styles.css only (strict CSP).

export function ChromeRow({
  state,
  tab,
  sidebarOpen,
  onToggleSidebar,
  agent,
}: {
  readonly state: BrowserState | null;
  readonly tab: TabState | undefined;
  readonly sidebarOpen: boolean;
  readonly onToggleSidebar: () => void;
  readonly agent: AgentPanelControl;
}) {
  const loading = tab?.loading === true;
  return (
    <header className="chrome-row" data-testid="chrome-row" aria-label="Browser chrome">
      <nav className="nav-buttons" aria-label="Navigation">
        <button type="button" className="tool" data-testid="back" aria-label="Back" title="Back" disabled={!tab?.canGoBack} onClick={() => void actions.back()}>
          <BackIcon />
        </button>
        <button
          type="button"
          className="tool"
          data-testid="forward"
          aria-label="Forward"
          title="Forward"
          disabled={!tab?.canGoForward}
          onClick={() => void actions.forward()}
        >
          <ForwardIcon />
        </button>
        <button
          type="button"
          className="tool"
          data-testid="reload"
          aria-label={loading ? 'Stop' : 'Reload'}
          title={loading ? 'Stop loading' : 'Reload'}
          disabled={!tab || (tab.url === '' && !loading)}
          onClick={() => void (loading ? actions.stop() : actions.reload())}
        >
          {loading ? <StopIcon /> : <ReloadIcon />}
        </button>
      </nav>
      <AddressBar tab={tab} focusSeq={state?.focusAddressBarSeq} />
      {/* The toggle group: a fixed --space-6 from the address bar's room, so the row keeps some to drag by. */}
      <div className="chrome-tools">
        {/* The SEO sidebar's panel (spec `seo-sidebar.feature.md`): also View › SEO Sidebar, Mod+Shift+S. */}
        <button
          type="button"
          className="tool sidebar-toggle"
          data-testid="seo-toggle"
          aria-pressed={sidebarOpen}
          aria-label="SEO sidebar"
          title={sidebarOpen ? 'Hide the SEO sidebar (Ctrl/⌘+Shift+S)' : 'Show the SEO sidebar (Ctrl/⌘+Shift+S)'}
          onClick={onToggleSidebar}
        >
          <SidebarIcon />
        </button>
        {/* The AI agent's panel (spec `agent-panel.feature.md`, Toggle): near the right edge where it opens. */}
        <AgentToggle agent={agent} />
        {/* Settings (`account-settings.feature.md`, Opening): the row's last control. Not a toggle: it asks for the
            sheet as the palette's "Settings" does, so a click while it shows asks again (`holdsSheet` decides closing). */}
        <button
          type="button"
          className="tool"
          data-testid={SETTINGS_BUTTON.testId}
          aria-label={SETTINGS_BUTTON.label}
          title={SETTINGS_BUTTON.title}
          onClick={() => requestSettings(SETTINGS_BUTTON.section)}
        >
          <SettingsIcon />
        </button>
      </div>
      <div className={loading ? 'progress progress-active' : 'progress'} aria-hidden="true" />
    </header>
  );
}
