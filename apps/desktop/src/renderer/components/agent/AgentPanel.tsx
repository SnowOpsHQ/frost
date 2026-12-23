import { useExitPresence } from '../../hooks/useExitPresence';
import { useEffect, useRef, useState } from 'react';
// Type-only from browser.spec (its Zod schemas must stay out of this bundle: strict Trusted Types).
import type { TabState } from '@app/specs/browser.spec';
import { AGENT_PANEL_TITLE } from '@app/specs/agent-panel.spec';
import { pageRefOf } from '@app/specs/page-ref.spec';
import { agentActions } from '../../agent-actions';
import { agentPaletteSources, onAgentPanelRequest, setPaletteSkills } from '../../agent-palette';
import { chatHeading, runningChatId, skillPage, skillRunChatId, skillTab } from '../../agent-view';
import { ChevronIcon, PlusIcon } from '../../icons';
import { registerPaletteActions } from '../../palette/registry';
import { usePaneLayout } from '../../sidebar-layout';
import { AgentApprovalCard } from './AgentApprovalCard';
import { AgentChat } from './AgentChat';
import { AgentChatList } from './AgentChatList';
import { ChatgptComposerBar } from './AgentChatgpt';
import { AgentComposer } from './AgentComposer';
import { AgentGrants } from './AgentGrants';
import { AgentNotice } from './AgentNotice';
import { AgentSettings } from './AgentSettings';
import { AgentSkills } from './AgentSkills';
import { AgentSparkIcon, ChatsIcon, SlidersIcon } from './agent-icons';
import type { AgentPanelControl } from './useAgentPanel';
import './agent.css';
import './agent-panel.tw.css';

// The AI agent panel (spec `agent-panel.spec.ts`; acceptance `agent-panel.feature.md`). Docked in
// the workspace row between the page column and the SEO sidebar: page | agent | SEO. Both may be
// open; each panel gives way before the page goes under its minimum, and the page area shrinks so
// main lays the tab's view out clear of it (`PageArea` reports its box on every resize).
// Collapsed it renders nothing in the row (its toggle is the chrome row's `AgentToggle`); the
// palette's "Toggle AI agent" works either way. Its open state and main's `AgentState` come from
// `useAgentPanel` (held by `App.tsx`, shared with the toggle).
// Everything it shows is main's `AgentState` (`agent.watch`); intents go over the sender-guarded
// `agent.*` procedures (`agent-actions.ts`). Styling is agent.css only (bundled; strict CSP), and
// model, page and tool text are React text only. Phase 11 Task 10: the open panel's width is the
// user's (the separator at its edge next to the page; `sidebar-layout.ts`), and in a narrow window
// it gives way before the SEO sidebar does.

// The palette's agent actions (`agent-palette.ts`), once per module instance.
const unregisterPaletteActions = registerPaletteActions(...agentPaletteSources());
import.meta.hot?.dispose(unregisterPaletteActions);

/** The panel's views: Task 9 adds the grants page and the skills editor (reached from settings). */
type View = 'chat' | 'chats' | 'settings' | 'grants' | 'skills';

const VIEW_TITLES: Readonly<Record<View, string>> = { chat: AGENT_PANEL_TITLE, chats: 'Chats', settings: 'Agent settings', grants: 'Site grants', skills: 'Skills' };

export function AgentPanel({ tab, tabs, agent }: { readonly tab: TabState | undefined; readonly tabs: readonly TabState[]; readonly agent: AgentPanelControl }) {
  const { state, open, setOpen, show, focusAfter, toggleRef: toggle } = agent;
  const [view, setView] = useState<View>('chat');
  const aside = useRef<HTMLElement>(null);
  const present = useExitPresence(open, aside);
  const { separator } = usePaneLayout('agent', present, aside);
  const settingsToggle = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement | null>(null);
  // The composer's Skill menu button: the focus target while a picked skill replaces the message field.
  const picker = useRef<HTMLButtonElement | null>(null);
  // Bumped by each palette request, so focus moves even when the panel already shows that view.
  const [requestSeq, setRequestSeq] = useState(0);
  // The latest state, for the palette's requests (a skill runs in the chat on screen).
  const latest = useRef(state);
  latest.current = state;
  const activeTab = useRef(tab);
  activeTab.current = tab;

  // The palette's "Run skill" actions offer what main lists now, and nothing while a turn runs.
  const skills = state?.skills;
  const running = state?.running === true;
  useEffect(() => {
    setPaletteSkills({ skills: skills ?? [], running });
  }, [skills, running]);
  useEffect(() => () => setPaletteSkills({ skills: [], running: false }), []);

  // The palette's requests.
  useEffect(
    () =>
      onAgentPanelRequest((request) => {
        // The palette restores no focus for these (`focus: 'handler'`): the panel takes it.
        setRequestSeq((seq) => seq + 1);
        if (request.kind === 'toggle') {
          setOpen((was) => {
            focusAfter.current = was ? 'toggle' : 'input';
            return !was;
          });
          setView('chat');
        } else if (request.kind === 'settings') {
          focusAfter.current = 'settings';
          setOpen(true);
          setView('settings');
        } else if (request.kind === 'run-skill') {
          // Runs at once with no inputs (the composer's picker is where a note is added), on the
          // active tab: in the chat on screen if that chat works on it, else in a new chat (which
          // main binds to the active tab).
          focusAfter.current = 'input';
          setOpen(true);
          setView('chat');
          const on = activeTab.current;
          void agentActions.send(skillRunChatId(latest.current?.active ?? null, on?.id ?? null), { skillId: request.skillId, page: on ? pageRefOf(on) : null });
        } else {
          focusAfter.current = 'input';
          setOpen(true);
          setView('chat');
          void agentActions.newChat();
        }
      }),
    [setOpen, focusAfter],
  );

  // Focus follows an explicit open or collapse (never a state update); the composer may only be
  // there once the first state arrived.
  const loaded = state !== null;
  useEffect(() => {
    const target = focusAfter.current;
    if (target === 'toggle' && !open) toggle.current?.focus();
    else if (target === 'settings' && open && view === 'settings') settingsToggle.current?.focus();
    else if (target === 'input' && open) {
      const field = input.current ?? picker.current;
      if (field === null) return;
      field.focus();
    }
    focusAfter.current = null;
  }, [open, view, loaded, requestSeq, focusAfter, toggle]);

  // Collapsed, it takes no room in the row: no rail, no gap (the page column takes the width).
  if (!present) return null;

  const active = state?.active ?? null;
  const covered = tab?.fullscreen != null;
  return (
    <aside ref={aside} inert={!open} data-exiting={!open ? true : undefined} className="agent" data-testid="agent-panel" data-open="true" data-view={view} aria-label={AGENT_PANEL_TITLE}>
      <div className="pane-separator agent-separator" data-testid="agent-resize" {...separator} />
      <div className="agent-main">
        <header className="agent-head">
          <span className="agent-head-mark" aria-hidden="true">
            <AgentSparkIcon />
          </span>
          <div className="agent-head-text">
            <h2 className="agent-head-title">{VIEW_TITLES[view]}</h2>
            <span className="agent-head-sub" data-testid="agent-chat-heading">
              {chatHeading(active)}
            </span>
          </div>
          <button
            type="button"
            className="tool agent-head-tool"
            data-testid="agent-new-chat"
            aria-label="New chat"
            title="New chat"
            onClick={() => {
              void agentActions.newChat();
              setView('chat');
              input.current?.focus();
            }}
          >
            <PlusIcon />
          </button>
          <button type="button" className="tool agent-head-tool" data-testid="agent-chats-toggle" aria-label="Chats" title="Chats" aria-pressed={view === 'chats'} onClick={() => setView(view === 'chats' ? 'chat' : 'chats')}>
            <ChatsIcon />
          </button>
          <button ref={settingsToggle} type="button" className="tool agent-head-tool" data-testid="agent-settings-toggle" aria-label="Agent settings" title="Agent settings" aria-pressed={view === 'settings' || view === 'grants' || view === 'skills'} onClick={() => setView(view === 'settings' ? 'chat' : 'settings')}>
            <SlidersIcon />
          </button>
          <button type="button" className="tool agent-head-tool" data-testid="agent-collapse" aria-label="Collapse the AI agent" title="Collapse the AI agent" onClick={() => show(false)}>
            <ChevronIcon className="agent-collapse-icon" />
          </button>
        </header>
        {state === null ? (
          <div className="agent-body">
            <p className="agent-hint-text" data-testid="agent-loading">
              Connecting to the agent…
            </p>
          </div>
        ) : (
          <>
            <div className="agent-body">
              {view === 'settings' ? (
                <div className="agent-scroll">
                  <AgentSettings setup={state.setup} grantsCount={state.grantsCount} readToolsAllowed={state.readToolsAllowed} chatRetention={state.chatRetention} mcp={state.mcp} onOpen={setView} />
                </div>
              ) : view === 'grants' ? (
                <div className="agent-scroll">
                  <AgentGrants grantsVersion={state.grantsVersion} readToolsAllowed={state.readToolsAllowed} />
                </div>
              ) : view === 'skills' ? (
                <div className="agent-scroll">
                  <AgentSkills skills={state.skills} />
                </div>
              ) : view === 'chats' ? (
                <div className="agent-scroll">
                  <AgentChatList chats={state.chats} activeId={active?.id ?? null} onSelected={() => setView('chat')} chatRetention={state.chatRetention} />
                </div>
              ) : (
                <AgentChat active={active} running={state.running} setup={state.setup} onOpenSettings={() => setView('settings')} />
              )}
            </div>
            {/* One request at a time, oldest first; keyed by id, so each new one arms afresh. */}
            {state.approval !== null ? <AgentApprovalCard key={state.approval.request.id} approval={state.approval} covered={covered} context={{ activeChatId: active?.id ?? null, chats: state.chats }} /> : null}
            <footer className="agent-foot">
              <AgentNotice notice={state.notice} onOpenSettings={view === 'settings' ? null : () => setView('settings')} onDismissed={() => (input.current ?? picker.current)?.focus()} />
              <ChatgptComposerBar setup={state.setup} />
              <AgentComposer
                chatId={active?.id ?? null}
                running={state.running}
                stopChatId={runningChatId(state)}
                inputRef={input}
                pickerRef={picker}
                skills={state.skills}
                attachments={active?.attachments ?? state.draftAttachments ?? []}
                setup={state.setup}
                active={active}
                skillPage={skillPage(active, tabs, tab?.id ?? null)}
                skillTab={skillTab(active, tabs, tab?.id ?? null)}
              />
            </footer>
          </>
        )}
      </div>
    </aside>
  );
}
