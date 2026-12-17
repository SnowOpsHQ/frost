import { openProjects } from './changes/projects-sheet';
import type { BrowserState, TabState } from '@app/specs/browser.spec';
import { BackIcon, ForwardIcon, ReloadIcon, ProjectsIcon, SidebarIcon, StopIcon } from '../icons';
import { actions } from '../ipc';
import { AddressBar } from './AddressBar';
import { AgentToggle } from './agent/AgentToggle';
import type { AgentPanelControl } from './agent/useAgentPanel';

// Keyboard order follows CHROME_ROW in tabs.spec.ts. The window controls inset is handled by CSS.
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
        <button type="button" className="tool" data-testid="projects-open" aria-label="Projects" title="Projects" onClick={() => openProjects()}>
          <ProjectsIcon />
        </button>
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
        <AgentToggle agent={agent} />
      </div>
      <div className={loading ? 'progress progress-active' : 'progress'} aria-hidden="true" />
    </header>
  );
}
