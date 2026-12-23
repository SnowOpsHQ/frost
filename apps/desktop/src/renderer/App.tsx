import { memo, useCallback, useEffect, useState } from 'react';
import { AgentPanel } from './components/agent/AgentPanel';
import { useAgentPanel } from './components/agent/useAgentPanel';
import { ChromeRow } from './components/ChromeRow';
import { CommandPalette } from './components/CommandPalette';
import { DevtoolsDrawer } from './components/devtools/DevtoolsDrawer';
import { FindBar } from './components/FindBar';
import { FullscreenNotice } from './components/FullscreenNotice';
import { HistoryView } from './components/HistoryView';
import { PageArea } from './components/PagePanels';
import { PageHeader } from './components/PageHeader';
import { PromptBar } from './components/PermissionBar';
import { RenderNotes, useRenderNotes } from './components/RenderControl';
import { SeoSidebar as Sidebar } from './components/SeoSidebar';
import { StatusBar } from './components/StatusBar';
import { useBrowserState } from './hooks/useBrowserState';
import { useHistoryView } from './hooks/useHistoryView';
import { useNotice } from './hooks/useNotice';
import { usePing } from './hooks/usePing';
import { useSeoAudit } from './hooks/useSeoAudit';
import { useSidebarOpen } from './hooks/useSidebarOpen';
import { SettingsSlot } from './settings-view';
import type { TabState } from '@app/specs/browser.spec';
import type { PanelJump } from './palette/registry';
import { Projects } from './components/changes/Projects';
import { useProjectsSheet } from './components/changes/projects-sheet';
import { ScreenshotEditorSheet } from './components/changes/ScreenshotEditor';
import { hideStartHint } from './components/StartView';
import { useExplore } from './components/Explore';
import { ShortcutsSheet } from './components/ShortcutsView';
import { AboutSheet } from './components/AboutView';
import { WhatsNewSheet } from './components/WhatsNewView';
import { FeedbackSheet } from './components/FeedbackView';
import { DiagnosticsSheet } from './components/DiagnosticsView';
import { CrawlSheet } from './components/crawl/CrawlSheet';
import { AiAnswersSheet } from './components/ai-answers/AiAnswers';

// The browser chrome (spec `browser-chrome.feature.md`, Layout; `tabs.feature.md`). Its rows: the
// chrome row (the navigation tools, the address bar with the render control at its start, and the toolbar's toggles, one `--h-chrome` row:
// `tabs.feature.md`, The chrome row), the permission prompt bar, the find bar while the active tab's is open
// (`browser-polish.feature.md`), the workspace (the SEO sidebar, then the page sheet: the page header
// with the tab strip and New tab, then the page frame with the render notes row while open
// (`render-profile.feature.md`) and the page column, with the command
// palette's sheet or the History sheet over the page area: `workspace-layout.feature.md`,
// `command-palette.feature.md`, `seo-sidebar.feature.md`; then the agent panel), the SEO devtools drawer while open
// (`devtools.feature.md`), and the status bar; and the fullscreen notice. The page area takes what
// the others leave, and main lays the tab's view out over exactly that.
// All browser state lives in main; this page renders it and sends user intents over the
// sender-guarded `browser.*` procedures (`ipc.ts`). Styling is the bundled styles.css only
// (strict CSP). Runtime constants come from the Zod-free specs (`tabs.spec`, `permissions.spec`,
// `page-commands.spec`, `web-url.spec`); `browser.spec` is imported for its types only (its Zod
// schemas must stay out of this bundle: strict Trusted Types).

// Agent streaming updates App frequently. The SEO Sheet has independent inputs.
const SeoSidebar = memo(Sidebar);
const NO_TABS: readonly TabState[] = [];

export function App() {
  const state = useBrowserState();
  const { ping, connection } = usePing();
  const tab = state?.tabs.find((t) => t.id === state.activeTabId);
  const empty = !tab || (tab.url === '' && !tab.loading);
  const notice = useNotice(state === null ? undefined : state.notice);
  const agent = useAgentPanel();
  const [sidebarOpen, setSidebarOpen, toggleSidebar, folded] = useSidebarOpen(state?.toggleSidebarSeq, agent.open);
  const [quickOpen, setQuickOpen] = useState(0);
  const openPalette = useCallback(() => setQuickOpen((seq) => seq + 1), []);
  const { shown: audit, current: currentAudit } = useSeoAudit(tab);
  useEffect(() => {
    if (audit?.status === 'ready') hideStartHint();
  }, [audit?.status]);
  // The command palette's panel jumps (`command-palette.feature.md`): the sidebar opens on that panel.
  const [panelJump, setPanelJump] = useState<PanelJump | null>(null);
  const openPanel = useCallback((panel: PanelJump['panel']) => setPanelJump((last) => ({ panel, focus: true, seq: (last?.seq ?? 0) + 1 })), []);
  const openOverview = useCallback(() => openPanel('overview'), [openPanel]);
  const [devtoolsOpen, setDevtoolsOpen] = useState(false);
  // The render notes row (`render-profile.feature.md`, The notes row): open or not per tab, kept here; the
  // status bar's render chip toggles it.
  const notes = useRenderNotes(state);
  // Browser polish (`browser-polish.feature.md`): the History sheet (per window) and the active tab's find bar.
  const [historyOpen, closeHistory] = useHistoryView(state?.historyViewSeq, tab);
  const explore = useExplore({ tab, historySeq: state?.historyViewSeq, onOpen: closeHistory });
  // Projects (`projects.feature.md`): the Projects sheet over the page column, like History.
  const [projectsOpen, closeProjects] = useProjectsSheet(historyOpen, closeHistory);
  return (
    <div className="chrome">
      <ChromeRow
        state={state}
        tab={tab}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={toggleSidebar}
        onOpenOverview={openOverview}
        agent={agent}
      />
      {/* Always present (empty without a prompt), so the grid rows stay put; polite, not focus-taking. */}
      <div className="prompt-slot" aria-live="polite">
        {tab?.permissionPrompt ? <PromptBar key={`${tab.id} ${tab.permissionPrompt.id}`} prompt={tab.permissionPrompt} covered={tab.fullscreen !== null} /> : null}
      </div>
      {/* The find bar's row: empty unless the active tab's bar is open, and while the History sheet shows. */}
      <div className="find-slot">{historyOpen ? null : <FindBar find={state?.find} />}</div>
      {/* The workspace and, under it, the devtools drawer's band: the drawer is clamped against their height. */}
      <div className="workspace-stack">
        <div className="workspace">
          <SeoSidebar sampleOutline={empty ? explore.outline : null} folded={folded} onQuickOpen={openPalette} tab={tab} open={sidebarOpen} response={empty ? null : audit} onOpenChange={setSidebarOpen} jump={panelJump} notesGeneration={state?.contentNotesGeneration} />
          {/* The page sheet (`workspace-layout.feature.md`): the page header, then the page frame: the render notes row while open and the page column, inside one outline that the active tab joins. */}
          <div className="page-sheet">
            <PageHeader state={state} tab={tab} />
            <div className="page-frame">
              <RenderNotes tab={tab} notes={notes} />
              {/* The palette's sheet and the History sheet sit above the page area, never under the tab's view (`command-palette.spec.ts`). */}
              <div className="page-column" data-history={historyOpen ? 'open' : undefined}>
                <CommandPalette quickOpen={quickOpen} state={state} tab={tab} audit={empty ? null : currentAudit} sidebarOpen={sidebarOpen} onSidebarOpenChange={setSidebarOpen} onPanelJump={setPanelJump} />
                {historyOpen ? <HistoryView onClose={closeHistory} /> : null}
                {projectsOpen ? <Projects tab={tab} onClose={closeProjects} /> : null}
                <ScreenshotEditorSheet historySeq={state?.historyViewSeq} onOpen={closeHistory} />
                {explore.sheet}
                <ShortcutsSheet tab={tab} historySeq={state?.historyViewSeq} onOpen={closeHistory} />
                <AboutSheet tab={tab} historySeq={state?.historyViewSeq} onOpen={closeHistory} />
                <WhatsNewSheet tab={tab} historySeq={state?.historyViewSeq} onOpen={closeHistory} />
                <FeedbackSheet tab={tab} historySeq={state?.historyViewSeq} onOpen={closeHistory} />
                <DiagnosticsSheet tab={tab} historySeq={state?.historyViewSeq} onOpen={closeHistory} />
                <CrawlSheet tab={tab} historySeq={state?.historyViewSeq} onOpen={closeHistory} />
                <AiAnswersSheet tab={tab} historySeq={state?.historyViewSeq} onOpen={closeHistory} />
                <SettingsSlot tab={tab} historySeq={state?.historyViewSeq} onOpen={closeHistory} />
                <PageArea tab={tab} empty={state !== null && empty} />
              </div>
            </div>
          </div>
          <AgentPanel tab={tab} tabs={state?.tabs ?? NO_TABS} agent={agent} audit={empty ? null : audit} />
        </div>
        {/* The SEO devtools drawer (`devtools.feature.md`): a band under the workspace, which shrinks above it. */}
        <DevtoolsDrawer state={state} tab={tab} audit={empty ? null : audit} onOpenPanel={openPanel} onOpenChange={setDevtoolsOpen} />
      </div>
      <StatusBar tab={tab} notes={notes} notice={notice} ping={ping} connection={connection} devtoolsOpen={devtoolsOpen} onOpenOverview={openOverview} />
      {tab?.fullscreen === 'notice' ? <FullscreenNotice tab={tab} /> : null}
    </div>
  );
}
