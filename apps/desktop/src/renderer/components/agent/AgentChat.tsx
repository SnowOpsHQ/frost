import { Component, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { AgentActiveChatView, AgentMessageView, AgentNoticeView, AgentSetupView } from '@app/specs/agent-session.spec';
import { AGENT_ATTACH_WORDS, AGENT_CHAT_TEST_IDS, AGENT_EMPTY_WORDS, AGENT_MESSAGE_ACTIONS, AGENT_ROUTE_LOGOS, AGENT_SETUP_WORDS, AGENT_STARTER_PROMPTS } from '@app/specs/agent-panel.spec';
import { isCliRoute } from '@app/specs/agent-tools.spec';
import { SURFACE_NOT_DRAWN_MESSAGE, SURFACE_TEST_IDS } from '@app/specs/agent-surfaces.spec';
import { agentActions } from '../../agent-actions';
import { isAtBottom, modelLogo, setupChecklist, userMessageSkillLabel, visibleNotice } from '../../agent-view';
import { CloseIcon } from '../../icons';
import { Message, MessageAction, MessageActions, MessageContent } from '../ai-elements/message';
import { Suggestion, Suggestions } from '../ai-elements/suggestion';
import { Trace } from '../ai-elements/tool';
import { Button } from '../ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '../ui/item';
import { AgentLogo } from './AgentLogo';
import { AgentToolCard, drawsSurface } from './AgentToolCard';
import { ChatgptErrorBanner } from './AgentChatgpt';

// The selected chat (`agent-panel.feature.md`, Chat and The chat on AI Elements; plan
// `docs/plans/agent-ai-elements.md`, Decisions 4–7 and 10): its messages oldest first, the last turn's error
// and a refused send's notice. The user's turn is a bubble (a skill run's name a tag above it), its text a
// React text child. The agent's turn has no bubble: its trace (each tool call, in call order), its text as
// Markdown (`markdown.tsx`: an allowlist of the parsed tree, never an HTML string), the cards its accepted
// `show_surface` calls drew (inline, after the text, in call order), then a footer: Copy (main writes the
// reply's raw Markdown: `agent.copyMessage`) and, on the last reply while no turn runs, Retry (the last user
// message's text again; a skill run has none). The list follows the stream while it is scrolled to the
// bottom and leaves the user's place alone otherwise.
//
// A surface's suggestions (`agent-surfaces.feature.md`, suggestions-rest-while-running) and the empty chat's
// starters send only while no turn runs anywhere (`running`, app-wide), and a surface's only while no user
// message follows it: a press sends its label through the ordinary send path, as typing it would. The surface
// module loads on demand, behind an error boundary: a failed load or a view that throws shows
// `SURFACE_NOT_DRAWN_MESSAGE` in its place and nothing else of the panel changes.

const AgentSurface = lazy(() => import('./AgentSurface'));
// The Markdown parser loads with the first reply, not with the chrome; until it has, a reply shows as plain text.
const Markdown = lazy(() => import('./markdown'));

/** Catches a failed load or a throwing view of one surface. */
class SurfaceBoundary extends Component<{ readonly children: ReactNode }, { readonly failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <p className="tw:m-0 tw:text-xs tw:text-muted-foreground" data-testid={SURFACE_TEST_IDS.notDrawn}>
        {SURFACE_NOT_DRAWN_MESSAGE}
      </p>
    );
  }
}

/** The reply as plain text: what shows until the Markdown chunk has loaded, and if it never does. */
function PlainText({ text, trailer }: { readonly text: string; readonly trailer: ReactNode }) {
  return (
    <p className="tw:my-0 tw:text-sm tw:whitespace-pre-wrap tw:wrap-anywhere">
      {text}
      {trailer}
    </p>
  );
}

/** Catches a Markdown chunk that fails to load (the renderer's own boundary is inside it): the reply stays plain text. */
class ChunkBoundary extends Component<{ readonly text: string; readonly trailer: ReactNode; readonly children: ReactNode }, { readonly failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? <PlainText text={this.props.text} trailer={this.props.trailer} /> : this.props.children;
  }
}

/** How long "Copied" stays after a copy. */
const COPIED_MS = 1500;

function CopyIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M5 15V5a2 2 0 0 1 2-2h10" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12l5 5L20 7" />
    </svg>
  );
}

function RetryIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

function SkillIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M13 2L3 14h9l-1 8 10-12h-9z" />
    </svg>
  );
}

function UserMessage({ message }: { readonly message: Extract<AgentMessageView, { kind: 'user' }> }) {
  // A skill run shows the skill's name and the user's note, never the skill's template.
  const skill = userMessageSkillLabel(message);
  return (
    <Message from="user" data-testid="agent-message" data-kind="user" data-skill={message.skill?.id}>
      {skill !== null ? (
        <span className="tw:inline-flex tw:max-w-full tw:items-center tw:gap-1 tw:text-xs tw:font-medium tw:text-muted-foreground tw:wrap-anywhere" data-testid="agent-message-skill">
          <SkillIcon />
          {skill}
        </span>
      ) : null}
      {message.text !== '' ? <MessageContent from="user">{message.text}</MessageContent> : null}
    </Message>
  );
}

function CopyAction({ chatId, messageId }: { readonly chatId: string; readonly messageId: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <>
      <MessageAction
        label={copied ? AGENT_MESSAGE_ACTIONS.copied : AGENT_MESSAGE_ACTIONS.copy}
        data-testid={AGENT_CHAT_TEST_IDS.copy}
        data-copied={copied}
        onClick={() => void agentActions.copyMessage(chatId, messageId).then((ok) => setCopied(ok))}
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
      </MessageAction>
      {/* "Copied" is announced, not only shown as the button's new name. */}
      <span className="tw:sr-only" role="status" data-testid={AGENT_CHAT_TEST_IDS.copyStatus}>
        {copied ? AGENT_MESSAGE_ACTIONS.copied : ''}
      </span>
    </>
  );
}

function AssistantMessage({
  chatId,
  message,
  surfaceEnabled,
  onSurfacePress,
  onRetry,
  onDrawn,
}: {
  readonly chatId: string | null;
  readonly message: Extract<AgentMessageView, { kind: 'assistant' }>;
  readonly surfaceEnabled: boolean;
  readonly onSurfacePress: (label: string) => Promise<boolean>;
  /** Retry's press, on the last reply while no turn runs; `null` otherwise. */
  readonly onRetry: (() => void) | null;
  /** The reply's Markdown was drawn (it commits on its own when its chunk loads): the list may follow it. */
  readonly onDrawn: () => void;
}) {
  const surfaces = message.tools.filter(drawsSurface);
  const caret = message.streaming ? <span key="caret" className="agent-caret" aria-hidden="true" /> : null;
  const copy = chatId !== null && !message.streaming && message.text !== '';
  const footer = !message.streaming && (copy || onRetry !== null);
  return (
    <Message from="assistant" data-testid="agent-message" data-kind="assistant" data-streaming={message.streaming}>
      {message.tools.length > 0 ? (
        <Trace data-testid={AGENT_CHAT_TEST_IDS.trace}>
          {message.tools.map((card) => (
            <AgentToolCard key={card.callId} card={card} />
          ))}
        </Trace>
      ) : null}
      {message.text !== '' || message.streaming ? (
        <MessageContent from="assistant" data-testid="agent-assistant-text">
          <ChunkBoundary text={message.text} trailer={caret}>
            <Suspense fallback={<PlainText text={message.text} trailer={caret} />}>
              <Markdown text={message.text} trailer={caret} onDrawn={onDrawn} />
            </Suspense>
          </ChunkBoundary>
        </MessageContent>
      ) : null}
      {surfaces.length > 0 ? (
        <div className="tw:flex tw:flex-col tw:gap-2" data-testid={AGENT_CHAT_TEST_IDS.surfaces}>
          {surfaces.map((card) => (
            <SurfaceBoundary key={card.callId}>
              <Suspense fallback={null}>
                <AgentSurface surface={card.surface} enabled={surfaceEnabled} onPress={onSurfacePress} />
              </Suspense>
            </SurfaceBoundary>
          ))}
        </div>
      ) : null}
      {footer ? (
        <MessageActions data-testid={AGENT_CHAT_TEST_IDS.footer}>
          {copy ? <CopyAction chatId={chatId} messageId={message.id} /> : null}
          {onRetry !== null ? (
            <MessageAction label={AGENT_MESSAGE_ACTIONS.retry} data-testid={AGENT_CHAT_TEST_IDS.retry} onClick={onRetry}>
              <RetryIcon />
            </MessageAction>
          ) : null}
        </MessageActions>
      ) : null}
    </Message>
  );
}

function SetupHint({ setup, onOpenSettings }: { readonly setup: AgentSetupView; readonly onOpenSettings: () => void }) {
  return (
    <Card className="tw:gap-3" data-testid="agent-setup-hint">
      <CardHeader>
        <CardTitle>{AGENT_SETUP_WORDS.title}</CardTitle>
        <CardDescription>{AGENT_SETUP_WORDS.text}</CardDescription>
      </CardHeader>
      <ItemGroup>
        {setupChecklist(setup)
          .filter((item) => item.id !== 'isolation')
          .map((item) => (
            <Item key={item.id} data-testid="agent-check" data-check={item.id} data-ok={item.ok}>
              <ItemMedia variant={item.ok ? 'ok' : 'warn'}>
                {item.ok ? (
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M5 12l5 5L20 7" />
                  </svg>
                ) : (
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
                    <path d="M12 7v6M12 17h.01" />
                  </svg>
                )}
              </ItemMedia>
              <ItemContent>
                <ItemTitle>{item.label}</ItemTitle>
                <ItemDescription>{item.value}</ItemDescription>
              </ItemContent>
            </Item>
          ))}
      </ItemGroup>
      <div className="tw:flex tw:justify-end">
        <Button variant="primary" size="sm" data-testid="agent-open-settings" onClick={onOpenSettings}>
          {AGENT_SETUP_WORDS.open}
        </Button>
      </div>
    </Card>
  );
}

function EmptyChat({ setup, running, onStart }: { readonly setup: AgentSetupView; readonly running: boolean; readonly onStart: (label: string) => void }) {
  return (
    <div className="tw:my-auto tw:flex tw:flex-col tw:items-center tw:gap-4 tw:px-2 tw:py-5 tw:text-center" data-testid="agent-empty">
      <div className="tw:flex tw:flex-col tw:items-center tw:gap-2">
        <span className="agent-chat-logo">
          <AgentLogo name={isCliRoute(setup.route) ? AGENT_ROUTE_LOGOS[setup.route] : modelLogo(setup.modelId)} />
        </span>
        <h2 className="tw:m-0 tw:text-heading tw:font-semibold tw:text-foreground">{AGENT_EMPTY_WORDS.title}</h2>
        <p className="tw:m-0 tw:text-sm tw:text-muted-foreground">{AGENT_EMPTY_WORDS.text}</p>
        <p className="tw:m-0 tw:text-xs tw:text-faint" data-testid="agent-attach-hint">
          {AGENT_ATTACH_WORDS.hint}
        </p>
      </div>
      <Suggestions className="tw:justify-center" data-testid={AGENT_CHAT_TEST_IDS.starters}>
        {AGENT_STARTER_PROMPTS.map((label) => (
          <Suggestion key={label} data-testid={AGENT_CHAT_TEST_IDS.starter} suggestion={label} disabled={running} onClick={onStart} />
        ))}
      </Suggestions>
    </div>
  );
}

export function AgentChat({
  active,
  running,
  setup,
  notice,
  onOpenSettings,
}: {
  readonly active: AgentActiveChatView | null;
  /** Whether a turn runs in any chat (`AgentState.running`). */
  readonly running: boolean;
  readonly setup: AgentSetupView;
  readonly notice: AgentNoticeView | null;
  readonly onOpenSettings: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const [dismissed, setDismissed] = useState(0);
  const shownNotice = visibleNotice(notice, dismissed);
  const messages = active?.messages ?? [];
  const lastUser = messages.findLastIndex((message) => message.kind === 'user');
  const lastReply = messages.findLastIndex((message) => message.kind === 'assistant');
  const chatId = active?.id ?? null;
  const pressSurface = useCallback((label: string) => agentActions.send(chatId, label).then((result) => result === 'started'), [chatId]);
  // A starter's or Retry's send latches until main answers and, once a turn started, until it shows as running,
  // so a double press sends once (a second would only be refused as busy).
  // The ref holds it between two presses React has not drawn in between.
  const [sending, setSending] = useState(false);
  const sendingNow = useRef(false);
  // Each send and each release is numbered: a send's late answer frees only its own latch, never a newer one.
  const sendSeq = useRef(0);
  // Released when a turn shows as running, the chat changes, its last message does (a short turn can finish
  // between two looks at main's state, and a chat at its display limit keeps its message count), or its error.
  const lastMessageId = messages.at(-1)?.id ?? null;
  const lastError = active?.error ?? null;
  useEffect(() => {
    sendSeq.current += 1;
    sendingNow.current = false;
    setSending(false);
  }, [running, chatId, lastMessageId, messages.length, lastError]);
  const latchedSend = useCallback(
    (text: string) => {
      if (sendingNow.current) return;
      sendingNow.current = true;
      setSending(true);
      const seq = ++sendSeq.current;
      void agentActions.send(chatId, text).then((result) => {
        if (result === 'started' || seq !== sendSeq.current) return;
        sendingNow.current = false;
        setSending(false);
      });
    },
    [chatId],
  );
  const start = useCallback((label: string) => (sending ? undefined : latchedSend(label)), [sending, latchedSend]);
  const lastUserMessage = lastUser >= 0 ? messages[lastUser] : undefined;
  // Retry resends a typed message only: a skill run's shown text is built from its inputs and the page, not the
  // request that ran it, so it has no Retry.
  const retry =
    !running && !sending && lastUserMessage?.kind === 'user' && lastUserMessage.skill === undefined && lastReply > lastUser ? () => latchedSend(lastUserMessage.text) : null;

  // A reply's Markdown commits on its own when its chunk loads: follow it to the end if the list was there.
  const followDrawn = useCallback(() => {
    const el = scroller.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, []);

  // A new chat starts at its end.
  useLayoutEffect(() => {
    follow.current = true;
  }, [active?.id]);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  });

  return (
    <div className="agent-chat" ref={scroller} data-testid="agent-chat" onScroll={(event) => (follow.current = isAtBottom(event.currentTarget))}>
      {active?.truncated ? <p className="agent-truncated">Earlier messages are not shown.</p> : null}
      {messages.length === 0 ? (
        setup.ready ? (
          <EmptyChat setup={setup} running={running || sending} onStart={start} />
        ) : (
          <SetupHint setup={setup} onOpenSettings={onOpenSettings} />
        )
      ) : (
        messages.map((message, index) =>
          message.kind === 'user' ? (
            <UserMessage key={message.id} message={message} />
          ) : (
            <AssistantMessage
              key={message.id}
              chatId={chatId}
              message={message}
              surfaceEnabled={!running && index > lastUser}
              onSurfacePress={pressSurface}
              onRetry={index === lastReply ? retry : null}
              onDrawn={followDrawn}
            />
          ),
        )
      )}
      {/* A ChatGPT plan failure: main's fixed copy and its recovery ("Manage usage" first at the usage limit). */}
      {active?.error && active.chatgptError ? (
        <ChatgptErrorBanner failure={active.chatgptError} />
      ) : active?.error ? (
        <p className="agent-banner" role="alert" data-testid="agent-error" data-tone="error">
          {active.error}
        </p>
      ) : null}
      {shownNotice !== null ? (
        <div className="agent-banner" role="status" data-testid="agent-notice" data-kind={shownNotice.kind}>
          <span className="agent-banner-text">{shownNotice.message}</span>
          {shownNotice.kind === 'setup-needed' ? (
            <button type="button" className="agent-link" onClick={onOpenSettings}>
              Settings
            </button>
          ) : null}
          <button type="button" className="tool agent-banner-close" aria-label="Dismiss" title="Dismiss" onClick={() => setDismissed(shownNotice.seq)}>
            <CloseIcon />
          </button>
        </div>
      ) : null}
    </div>
  );
}
