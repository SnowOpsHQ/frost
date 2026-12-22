import { useRef, type FocusEvent } from 'react';
import { FLOATING_STOP_LABELS } from '@app/specs/floating-view.spec';
import { openProjects } from './changes/projects-sheet';
import type { BrowserState, TabState } from '@app/specs/browser.spec';
import { BackIcon, ForwardIcon, ReloadIcon, ProjectsIcon, SidebarIcon, StopIcon } from '../icons';
import { actions } from '../ipc';
import { usePageStart } from '../sidebar-layout';
import { AddressBar } from './AddressBar';
import { AgentToggle } from './agent/AgentToggle';
import type { AgentPanelControl } from './agent/useAgentPanel';

/**
 * The keyboard's way from the address bar into the floating view over the page (`floating-view.feature.md`, Focus):
 * a stop that isn't drawn, there only while the view is.
 */
function FloatingStop({ shows }: { readonly shows: keyof typeof FLOATING_STOP_LABELS }) {
  const enter = (event: FocusEvent<HTMLElement>) => {
    const stop = event.currentTarget;
    const from = event.relatedTarget;
    // Or it would send focus in again whenever this window gets it back.
    stop.blur();
    void actions.enterFloating(from instanceof Node && (stop.compareDocumentPosition(from) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 ? 'end' : 'start').then((entered) => {
      if (!entered) document.querySelector<HTMLElement>('.address-input')?.focus();
    });
  };
  return <button type="button" className="visually-hidden" data-testid="floating-stop" aria-label={FLOATING_STOP_LABELS[shows]} onFocus={enter} />;
}

// Keyboard order follows CHROME_ROW in tabs.spec.ts. The panel buttons and the page navigation are two groups, and the
// navigation reaches as far as the page starts, so the address bar starts there (specs/tabs.feature.md, The chrome
// row). The window controls inset is handled by CSS.
export function ChromeRow({
  state,
  tab,
  sidebarOpen,
  onToggleSidebar,
  onOpenOverview,
  agent,
}: {
  readonly state: BrowserState | null;
  readonly tab: TabState | undefined;
  readonly sidebarOpen: boolean;
  readonly onToggleSidebar: () => void;
  readonly onOpenOverview: () => void;
  readonly agent: AgentPanelControl;
}) {
  const loading = tab?.loading === true;
  const row = useRef<HTMLElement>(null);
  usePageStart(row);
  return (
    <header ref={row} className="chrome-row" data-testid="chrome-row" aria-label="Browser chrome">
      <nav className="nav-buttons" aria-label="Navigation">
        <div className="nav-group" role="group" aria-label="Panels">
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
        </div>
        <div className="nav-group" role="group" aria-label="Page navigation">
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
        </div>
      </nav>
      <AddressBar tab={tab} focusSeq={state?.focusAddressBarSeq} onOpenOverview={onOpenOverview} />
      {state?.floating ? <FloatingStop shows={state.floating} /> : null}
      {/* The toggle group: at least --space-6 from the address bar, so the row keeps some room to drag by. */}
      <div className="chrome-tools">
        <AgentToggle agent={agent} />
      </div>
      <div className={loading ? 'progress progress-active' : 'progress'} aria-hidden="true" />
    </header>
  );
}
