import { PaneSeparator } from '../PaneSeparator';
import { useExitPresence } from '../../hooks/useExitPresence';
import { useAgentState } from '../../hooks/useAgentState';
import { useHeldFocus } from '../../hooks/useHeldFocus';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
// Type-only from browser.spec (its Zod schemas must stay out of this bundle: strict Trusted Types).
import type { TabState } from '@app/specs/browser.spec';
import type { SeoAuditResponse } from '@app/seo-core';
import { AGENT_HEADER_WORDS, AGENT_PANEL_TITLE, AGENT_POLISH_TEST_IDS, AGENT_VIEW_TITLES, agentViewBack, agentViewHasComposer, type AgentView } from '@app/specs/agent-panel.spec';
import type { FloatingRect } from '@app/specs/floating-view.spec';
import { pageRefOf } from '@app/specs/page-ref.spec';
import { agentActions } from '../../agent-actions';
import { agentPaletteSources, onAgentPanelRequest, setPaletteSkills } from '../../agent-palette';
import { chatHeading, runningChatId, skillPage, skillRunChatId, skillTab } from '../../agent-view';
import { ChevronIcon, PlusIcon } from '../../icons';
import { registerPaletteActions } from '../../palette/registry';
import { usePaneLayout } from '../../sidebar-layout';
import { AgentApprovalCard } from './AgentApprovalCard';
import { AgentChat } from './AgentChat';
import { ChatgptComposerBar } from './AgentChatgpt';
import { AgentComposer } from './AgentComposer';
import { AgentNotice } from './AgentNotice';
import { BackIcon, ChatsIcon, SlidersIcon } from './agent-icons';
import { AgentPanelVisible, type AgentPanelControl } from './useAgentPanel';
import { useAgentViews } from './useAgentViews';
import './agent.css';
import './agent-panel.tw.css';

// The Agent Panel is the right dock of the Workspace. Keep the small shell
// mounted even when closed so palette commands and approvals are never
// missed. Keep the conversation, usage notices and message field ready while the menus load.
const unregisterPaletteActions = registerPaletteActions(...agentPaletteSources());
import.meta.hot?.dispose(unregisterPaletteActions);

// One header for every view (docs/plans/surface-polish.md, PR 11): the chat's name as the title in the chat (it
// opens the list), the view's own with a way back in the others. The message box steps aside in Agent settings
// and its pages, and stays mounted there, so what was typed is still in it on the way back. While a request waits its
// place has Stop in it, in every view.

/** An Escape that something in the panel takes for itself: an open menu, a native select or an input method's to close, words in a search field to clear, or one still held after that. (Held since before a request came, it isn't about that one.) */
function escapeIsUsed(event: KeyboardEvent<HTMLElement>): boolean {
  const target = event.target as HTMLElement;
  return event.defaultPrevented || event.repeat || event.nativeEvent.isComposing || (target instanceof HTMLInputElement && target.type === 'search' && target.value !== '') || event.currentTarget.querySelector('select:open, [aria-haspopup][aria-expanded="true"]') !== null;
}

export function AgentPanel({ tab, tabs, agent, audit, floatingAt = null }: { readonly tab: TabState | undefined; /** Where main has the floating view, over the window. */ readonly floatingAt?: FloatingRect | null; readonly tabs: readonly TabState[]; readonly agent: AgentPanelControl; /** The SEO Sheet's audit of `tab`, for the empty chat. */ readonly audit?: SeoAuditResponse | null }) {
  const state = useAgentState();
  const { open, folded, setOpen, show, focusAfter, toggleRef: toggle } = agent;
  const views = useAgentViews(open);
  const [view, setView] = useState<AgentView>('chat');
  const aside = useRef<HTMLElement>(null);
  const present = useExitPresence(open, aside);
  const focused = useRef(false);
  // A menu command can fold the focused panel. Its separator may already
  // have unmounted. Leave a new focus target or the native page alone.
  useLayoutEffect(() => {
    if (open) return;
    if (folded) {
      const active = document.activeElement;
      if (aside.current?.contains(active) || (focused.current && active === document.body && document.hasFocus())) toggle.current?.focus();
    }
    // A later approval may reopen the panel without focusing it.
    focused.current = false;
  }, [open, folded, toggle]);
  usePaneLayout('agent', present && !folded, aside);
  useHeldFocus(aside, present && !folded);
  /** Whether focus has moved since Enter or Space went down. */
  const moved = useRef(true);
  /** The waiting request's Deny. */
  const deny = useRef<(() => void) | null>(null);
  const settingsToggle = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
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
  const onScreen = state?.active ?? null;
  useEffect(() => {
    setPaletteSkills({ skills: skills ?? [], running, active: onScreen });
  }, [skills, running, onScreen]);
  useEffect(() => () => setPaletteSkills({ skills: [], running: false }), []);

  // The palette's requests.
  useEffect(
    () =>
      onAgentPanelRequest((request) => {
        // The palette restores no focus for these (`focus: 'handler'`): the panel takes it.
        setRequestSeq((seq) => seq + 1);
        if (request.kind === 'toggle') {
          show(!open);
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
    [open, show, setOpen, focusAfter],
  );

  // Focus follows an explicit open or collapse (never a state update); the composer may only be
  // there once the first state arrived.
  const loaded = state !== null;
  useEffect(() => {
    const target = focusAfter.current;
    if (target === 'toggle' && !open) toggle.current?.focus();
    else if (target === 'settings' && open && view === 'settings') settingsToggle.current?.focus();
    else if (target === 'back' && open) back.current?.focus();
    else if (target === 'input' && open) {
      // Opened on a page without the message box: back to the chat, then focus (this effect runs again).
      if (!agentViewHasComposer(view)) {
        setView('chat');
        return;
      }
      // While a request waits there is no message box: the card itself, where Escape denies (never a button, so a
      // held Enter answers nothing). While a turn runs the message box is disabled: Stop, or else the head's first button.
      const field = [input.current, picker.current, ...['[data-testid="agent-approval"]', '[data-testid="agent-stop"]', '.agent-head button'].map((place) => aside.current?.querySelector<HTMLElement>(place))].find((el) => el != null && !el.matches(':disabled'));
      if (!loaded) {
        // Do not take back focus if the user moves on during the first load.
        const movedOn = () => { focusAfter.current = null; };
        document.addEventListener('focusin', movedOn);
        window.addEventListener('blur', movedOn);
        return () => {
          document.removeEventListener('focusin', movedOn);
          window.removeEventListener('blur', movedOn);
        };
      }
      field?.focus();
    }
    focusAfter.current = null;
  }, [open, view, loaded, requestSeq, focusAfter, toggle]);

  // Collapsed, it takes no room in the row: no rail, no gap (the page column takes the width).
  if (!present && !folded) return null;

  const active = state?.active ?? null;
  const covered = tab?.fullscreen != null;
  const waiting = state !== null && state.approval !== null;
  const showComposer = agentViewHasComposer(view) || waiting;
  // A move inside the panel: the button pressed may go away with its view, so focus lands on the new one's
  // back arrow, or on the message box in the chat.
  const go = (next: AgentView) => {
    focusAfter.current = next === 'chat' ? 'input' : 'back';
    setView(next);
    setRequestSeq((seq) => seq + 1);
  };
  const backTo = agentViewBack(view);
  // The new chat works on the active tab, so the active page's audit is about it; an empty chat on another tab gets none.
  const chatAudit = audit?.status === 'ready' && (active === null || active.tabId === null || active.tabId === tab?.id) ? audit.audit : null;
  return (
    <aside ref={aside} hidden={folded} inert={!open} data-exiting={!open && !folded ? true : undefined} className="agent" data-testid="agent-panel" data-open={open} data-view={view} aria-label={AGENT_PANEL_TITLE}
      // The request's card is in every view: an Escape nothing in the panel used denies it from anywhere in it.
      onFocus={(event) => {
        // Finish entering on first focus. Keep the marker until unmount so blur cannot replay it.
        event.currentTarget.toggleAttribute('data-entered', true);
        focused.current = true;
        moved.current = true;
      }}
      onBlur={(event) => {
        if (!event.currentTarget.hidden) focused.current = false;
      }}
      // A key held down presses nothing it brought focus to, nor what took its button's place (the answers have their own rule).
      onKeyDownCapture={(event) => {
        const { key, repeat, target } = event;
        if ((key !== 'Enter' && key !== ' ') || (target as Element).closest('[data-testid="agent-approval"]') !== null) return;
        if (!repeat) moved.current = false;
        else if (moved.current || (key === 'Enter' && !(target instanceof HTMLTextAreaElement))) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || deny.current === null || escapeIsUsed(event)) return;
        event.preventDefault();
        event.stopPropagation();
        deny.current();
      }}
    >
      {open ? <PaneSeparator pane="agent" /> : null}
      <div className="agent-main" data-waiting={waiting && view === 'chat' ? true : undefined}>
        <header className="agent-head">
          {backTo !== null ? (
            <button ref={back} type="button" className="tool agent-head-tool" data-testid={AGENT_POLISH_TEST_IDS.back} aria-label={AGENT_HEADER_WORDS.back[backTo]} title={AGENT_HEADER_WORDS.back[backTo]} onClick={() => go(backTo)}>
              <BackIcon />
            </button>
          ) : null}
          <h2 className="agent-head-title" data-testid={AGENT_POLISH_TEST_IDS.headTitle}>
            {view === 'chat' ? (
              <button type="button" className="agent-head-switch" data-testid={AGENT_POLISH_TEST_IDS.switchChat} aria-label={`${AGENT_HEADER_WORDS.switchChat}, ${chatHeading(active)}`} title={AGENT_HEADER_WORDS.switchChat} onClick={() => go('chats')}>
                <bdi dir="auto" className="agent-head-name" data-testid="agent-chat-heading">
                  {chatHeading(active)}
                </bdi>
                <ChevronIcon />
              </button>
            ) : (
              AGENT_VIEW_TITLES[view]
            )}
          </h2>
          <button
            type="button"
            className="tool agent-head-tool"
            data-testid="agent-new-chat"
            aria-label="New chat"
            title="New chat"
            onClick={() => {
              void agentActions.newChat();
              go('chat');
            }}
          >
            <PlusIcon />
          </button>
          <button type="button" className="tool agent-head-tool" data-testid="agent-chats-toggle" aria-label="Chats" title="Chats" aria-pressed={view === 'chats'} onClick={() => go(view === 'chats' ? 'chat' : 'chats')}>
            <ChatsIcon />
          </button>
          <button ref={settingsToggle} type="button" className="tool agent-head-tool" data-testid="agent-settings-toggle" aria-label="Agent settings" title="Agent settings" aria-pressed={backTo !== null && view !== 'chats'} onClick={() => go(view === 'settings' ? 'chat' : 'settings')}>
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
          <AgentPanelVisible value={open && !folded}>
            <div className="agent-body">
              {views === 'failed' ? (
                <p className="agent-hint-text" role="alert">The agent controls couldn’t load. Restart frost to try again.</p>
              ) : null}
              {view === 'chat' ? (
                <AgentChat active={active} running={state.running} setup={state.setup} audit={chatAudit} onOpenSettings={() => go('settings')} />
              ) : views === 'failed' ? null : views === null ? (
                <p className="agent-hint-text" role="status">Opening the agent…</p>
              ) : view === 'chats' ? (
                <views.AgentChatList chats={state.chats} activeId={active?.id ?? null} onSelected={() => go('chat')} onOpenRetention={() => go('history')} chatRetention={state.chatRetention} />
              ) : (
                <div className="agent-scroll">
                  {view === 'grants' ? (
                    <views.AgentGrants grantsVersion={state.grantsVersion} readToolsAllowed={state.readToolsAllowed} />
                  ) : view === 'skills' ? (
                    <views.AgentSkills skills={state.skills} />
                  ) : (
                    // One component for Agent settings and its pages: a ChatGPT plan picked and not stored yet stays picked between them.
                    <views.AgentSettings page={view} setup={state.setup} skills={state.skills} grantsCount={state.grantsCount} readToolsAllowed={state.readToolsAllowed} chatRetention={state.chatRetention} mcp={state.mcp} onOpen={go} />
                  )}
                </div>
              )}
            </div>
            {/* One request at a time, oldest first; keyed by id, so each new one arms afresh. It stands
                on the panel's lower edge, so a thread that grows while it waits never moves its answers. */}
            {state.approval !== null ? <AgentApprovalCard key={state.approval.request.id} denyRef={deny} approval={state.approval} covered={covered} floatingAt={floatingAt} context={{ activeChatId: active?.id ?? null, chats: state.chats, tab: tab === undefined ? null : { id: tab.id, url: tab.url } }} /> : null}
            <footer className="agent-foot" hidden={!showComposer}>
              <AgentNotice notice={state.notice} onOpenSettings={agentViewHasComposer(view) ? () => go('settings') : null} onDismissed={() => (input.current ?? picker.current)?.focus()} />
              <ChatgptComposerBar setup={state.setup} />
              <AgentComposer
                menus={views === 'failed' ? 'failed' : views?.menus ?? null}
                visible={open && !folded && showComposer}
                chatId={active?.id ?? null}
                running={state.running}
                waiting={waiting}
                stopChatId={runningChatId(state)}
                inputRef={input}
                pickerRef={picker}
                skills={state.skills}
                attachments={active?.attachments ?? state.draftAttachments ?? []}
                setup={state.setup}
                active={active}
                skillPage={skillPage(active, tabs, tab?.id ?? null)}
                skillTab={skillTab(active, tabs, tab?.id ?? null)}
                blank={view === 'chat' && (active?.messages.length ?? 0) === 0 ? (state.setup.ready ? 'starters' : 'setup') : null}
                covered={covered}
              />
            </footer>
          </AgentPanelVisible>
        )}
      </div>
    </aside>
  );
}
