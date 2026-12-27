import { Component, lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { SeoAudit } from '@app/seo-core';
import type { AgentActiveChatView, AgentMessageView, AgentSetupView } from '@app/specs/agent-session.spec';
import { AGENT_ATTACH_WORDS, AGENT_CHAT_TEST_IDS, AGENT_EMPTY_AUDIT_WORDS, AGENT_EMPTY_WORDS, AGENT_MESSAGE_ACTIONS, AGENT_POLISH_TEST_IDS, AGENT_REPLY_WORDS, AGENT_ROUTE_LOGOS, AGENT_SETUP_WORDS, AGENT_STARTER_PROMPTS, agentFindingPrompt } from '@app/specs/agent-panel.spec';
import { isCliRoute } from '@app/specs/agent-tools.spec';
import { SURFACE_NOT_DRAWN_MESSAGE, SURFACE_TEST_IDS } from '@app/specs/agent-surfaces.spec';
import { agentActions } from '../../agent-actions';
import { chatRows, closingLead, emptyAuditModel, isAtBottom, modelLogo, setupChecklist, stepsLine, userMessageSkillLabel, type ReplyTurn } from '../../agent-view';
import { ChevronIcon } from '../../icons';
import { Message, MessageAction, MessageActions, MessageContent } from '../ai-elements/message';
import { Suggestion, Suggestions } from '../ai-elements/suggestion';
import { Trace } from '../ai-elements/tool';
import { StatusMark } from '../StatusMark';
import { Button } from '../ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible';
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '../ui/item';
import { AgentLogo } from './AgentLogo';
import { AgentToolCard, drawsSurface } from './AgentToolCard';
import { ChatgptErrorBanner } from './AgentChatgpt';

// The selected chat (`agent-panel.feature.md`, Chat and The chat on AI Elements; plan
// `docs/plans/agent-ai-elements.md`, Decisions 4–7 and 10): its messages oldest first and the last turn's
// error (a refused send's notice is beside the composer: `AgentNotice.tsx`). The user's turn is a bubble (a skill run's name a tag above it), its text a
// React text child. The agent's turn has no bubble: its trace (each tool call, in call order), its text as
// Markdown (`markdown.tsx`: an allowlist of the parsed tree, never an HTML string), the cards its accepted
// `show_surface` calls drew (inline, after the text, in call order). While its turn runs a reply is drawn as it
// is written. Once complete (`ReplyTurnView`), the steps it took, Copy (main writes the whole reply's raw
// Markdown: `agent.copyMessage`) and, on the last reply, Retry (the last user message's text again; a skill run
// has none) close it on one line, and a short sentence written after its card leads it (`closingLead`; the
// steps line then also opens the reply in the order it was written). The list follows the stream while it is scrolled to the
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

const UserMessage = memo(function UserMessage({ text, skillId, skill }: {
  readonly text: string;
  readonly skillId: string | undefined;
  readonly skill: string | null;
}) {
  // A skill run shows the skill's name and the user's note, never the skill's template.
  return (
    <Message from="user" data-testid="agent-message" data-kind="user" data-skill={skillId}>
      {skill !== null ? (
        <span className="tw:inline-flex tw:max-w-full tw:items-center tw:gap-1 tw:text-xs tw:font-medium tw:text-muted-foreground tw:wrap-anywhere" data-testid="agent-message-skill">
          <SkillIcon />
          {skill}
        </span>
      ) : null}
      {text !== '' ? <MessageContent from="user">{text}</MessageContent> : null}
    </Message>
  );
});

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

type AssistantView = Extract<AgentMessageView, { kind: 'assistant' }>;

/** One message of a reply: its trace while the reply is written, its words and the cards it drew. */
function AssistantMessage({
  message,
  complete,
  lead = false,
  surfaceEnabled,
  onSurfacePress,
  onDrawn,
}: {
  readonly message: AssistantView;
  /** The reply is finished: its trace is in the line that closes it. */
  readonly complete: boolean;
  /** The closing sentence, drawn first. */
  readonly lead?: boolean;
  readonly surfaceEnabled: boolean;
  readonly onSurfacePress: (label: string) => Promise<boolean>;
  /** The reply's Markdown was drawn (it commits on its own when its chunk loads): the list may follow it. */
  readonly onDrawn: () => void;
}) {
  const surfaces = message.tools.filter(drawsSurface);
  const caret = message.streaming ? <span key="caret" className="agent-caret" aria-hidden="true" /> : null;
  if (complete && message.text === '' && surfaces.length === 0) return null;
  return (
    <Message from="assistant" className={lead ? 'agent-reply-lead' : undefined} data-testid="agent-message" data-kind="assistant" data-streaming={message.streaming} data-lead={lead ? true : undefined}>
      {!complete && message.tools.length > 0 ? (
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
    </Message>
  );
}

/**
 * A finished reply's last line: the steps it took (they fold open to the trace; a step that failed, was not run
 * or is an MCP server's keeps it open), Copy and Retry. With a leading sentence, it also opens the reply's words
 * in the order they were written.
 */
function ReplyEnd({ chatId, turn, reordered, onRetry }: { readonly chatId: string | null; readonly turn: ReplyTurn; readonly reordered: boolean; readonly onRetry: (() => void) | null }) {
  const cards = turn.messages.flatMap((message) => message.tools);
  const steps = stepsLine(cards);
  const written = turn.messages.filter((message) => message.text !== '');
  const last = written.at(-1);
  const actions =
    (chatId !== null && last !== undefined) || onRetry !== null ? (
      <MessageActions className="tw:ml-auto tw:shrink-0" data-testid={AGENT_CHAT_TEST_IDS.footer}>
        {chatId !== null && last !== undefined ? <CopyAction chatId={chatId} messageId={last.id} /> : null}
        {onRetry !== null ? (
          <MessageAction label={AGENT_MESSAGE_ACTIONS.retry} data-testid={AGENT_CHAT_TEST_IDS.retry} onClick={onRetry}>
            <RetryIcon />
          </MessageAction>
        ) : null}
      </MessageActions>
    ) : null;
  if (steps === null) return actions === null ? null : <div className="agent-reply-end">{actions}</div>;
  return (
    <Collapsible defaultOpen={steps.attention} className="agent-reply-end">
      <CollapsibleTrigger className="agent-steps" data-testid={AGENT_POLISH_TEST_IDS.steps}>
        <span className="agent-steps-text">{steps.text}</span>
        <ChevronIcon />
      </CollapsibleTrigger>
      {actions}
      <CollapsibleContent className="agent-reply-steps">
        <Trace data-testid={AGENT_CHAT_TEST_IDS.trace}>
          {cards.map((card) => (
            <AgentToolCard key={card.callId} card={card} />
          ))}
        </Trace>
        {reordered ? (
          <div className="agent-reply-written" data-testid={AGENT_POLISH_TEST_IDS.asWritten}>
            <p className="agent-caps">{AGENT_REPLY_WORDS.asWritten}</p>
            {written.map((message) => (
              <PlainText key={message.id} text={message.text} trailer={null} />
            ))}
          </div>
        ) : null}
      </CollapsibleContent>
    </Collapsible>
  );
}

/** One reply: every message the agent wrote between two of the user's. */
const ReplyTurnView = memo(function ReplyTurnView({
  chatId,
  turn,
  complete,
  surfaceEnabled,
  onSurfacePress,
  onRetry,
  onDrawn,
}: {
  readonly chatId: string | null;
  readonly turn: ReplyTurn;
  /** Its turn ended: nothing moves before that. */
  readonly complete: boolean;
  readonly surfaceEnabled: boolean;
  readonly onSurfacePress: (label: string) => Promise<boolean>;
  /** Retry's press, on the last reply while no turn runs; `null` otherwise. */
  readonly onRetry: (() => void) | null;
  readonly onDrawn: () => void;
}) {
  const lead = complete ? closingLead(turn.messages) : null;
  const messages = lead === null ? turn.messages : [lead, ...turn.messages.filter((message) => message !== lead)];
  return (
    <div className="agent-turn" data-testid={AGENT_POLISH_TEST_IDS.turn} data-complete={complete}>
      {messages.map((message) => (
        <AssistantMessage key={message.id} message={message} complete={complete} lead={message === lead} surfaceEnabled={surfaceEnabled} onSurfacePress={onSurfacePress} onDrawn={onDrawn} />
      ))}
      {complete ? <ReplyEnd chatId={chatId} turn={turn} reordered={lead !== null} onRetry={onRetry} /> : null}
    </div>
  );
}, (previous, next) => {
  // IPC gives every turn a fresh object. Compare a completed text reply
  // by value. Always revisit live tools, traces and interactive cards.
  if (!previous.complete || !next.complete || previous.turn.messages.length !== 1 || next.turn.messages.length !== 1) return false;
  const a = previous.turn.messages[0]!;
  const b = next.turn.messages[0]!;
  return a.tools.length === 0 && b.tools.length === 0 && !a.streaming && !b.streaming &&
    a.id === b.id && a.text === b.text && a.finished === b.finished &&
    previous.chatId === next.chatId && previous.surfaceEnabled === next.surfaceEnabled &&
    previous.onRetry === next.onRetry && previous.onDrawn === next.onDrawn && previous.onSurfacePress === next.onSurfacePress;
});

function SetupHint({ setup, onOpenSettings }: { readonly setup: AgentSetupView; readonly onOpenSettings: () => void }) {
  return (
    <Card data-testid="agent-setup-hint">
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

/** The page's score and its worst findings, each ready to ask about (the SEO Sheet's own audit, never a second one). */
function EmptyAudit({ audit, running, onAsk }: { readonly audit: SeoAudit; readonly running: boolean; readonly onAsk: (prompt: string) => void }) {
  const model = emptyAuditModel(audit);
  return (
    <section className="agent-card" aria-label={AGENT_EMPTY_AUDIT_WORDS.score} data-testid={AGENT_POLISH_TEST_IDS.emptyAudit}>
      <div className="agent-empty-score">
        <span className="agent-empty-number">{model.score}</span>
        <span className="agent-row-text">
          <bdi dir="auto" className="agent-empty-title">
            {model.title}
          </bdi>
          <span className="agent-row-help">{model.summary}</span>
        </span>
        <span className="agent-chip" data-tone={model.tone === 'good' ? 'ok' : model.tone === 'fair' ? 'expired' : 'failed'}>
          {model.band}
        </span>
      </div>
      {model.findings.length > 0 ? (
        <ul className="agent-rows" aria-label={AGENT_EMPTY_AUDIT_WORDS.findings}>
          {model.findings.map((finding) => (
            <li key={finding.ruleId}>
              <button type="button" className="agent-row agent-row-button" data-testid={AGENT_POLISH_TEST_IDS.finding} data-rule={finding.ruleId} disabled={running} onClick={() => onAsk(agentFindingPrompt(finding.title))}>
                <StatusMark status={finding.severity} />
                <span className="agent-row-text">
                  <span className="agent-row-label">{finding.title}</span>
                  <span className="agent-row-help">{finding.detail}</span>
                </span>
                <span className="agent-row-value">{AGENT_EMPTY_AUDIT_WORDS.ask}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function EmptyChat({ setup, audit, running, onStart }: { readonly setup: AgentSetupView; readonly audit: SeoAudit | null; readonly running: boolean; readonly onStart: (label: string) => void }) {
  return (
    <div className="agent-empty" data-testid="agent-empty">
      {audit !== null ? (
        <EmptyAudit audit={audit} running={running} onAsk={onStart} />
      ) : (
        // No finished audit to show: the invitation alone, never a made-up score.
        <span className="agent-chat-logo">
          <AgentLogo name={isCliRoute(setup.route) ? AGENT_ROUTE_LOGOS[setup.route] : modelLogo(setup.modelId)} />
        </span>
      )}
      <h3 className={audit !== null ? 'agent-caps' : 'agent-empty-title'}>{audit !== null ? AGENT_EMPTY_AUDIT_WORDS.starters : AGENT_EMPTY_WORDS.title}</h3>
      <Suggestions data-testid={AGENT_CHAT_TEST_IDS.starters}>
        {AGENT_STARTER_PROMPTS.map((label) => (
          <Suggestion key={label} data-testid={AGENT_CHAT_TEST_IDS.starter} suggestion={label} disabled={running} onClick={onStart} />
        ))}
      </Suggestions>
      <p className="agent-empty-note">
        {AGENT_EMPTY_WORDS.text} <span data-testid="agent-attach-hint">{AGENT_ATTACH_WORDS.hint}</span>
      </p>
    </div>
  );
}

export function AgentChat({
  active,
  running,
  setup,
  audit = null,
  onOpenSettings,
}: {
  readonly active: AgentActiveChatView | null;
  /** Whether a turn runs in any chat (`AgentState.running`). */
  readonly running: boolean;
  readonly setup: AgentSetupView;
  /** The page's finished audit, for the empty chat; `null` when there is none. */
  readonly audit?: SeoAudit | null;
  readonly onOpenSettings: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const followedTop = useRef(0);
  const [away, setAway] = useState(false);
  const messages = active?.messages ?? [];
  const rows = chatRows(messages);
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
    if (!el || !follow.current) return;
    el.scrollTop = el.scrollHeight;
    followedTop.current = el.scrollTop;
  }, []);

  // Keep the reader's place until they return to the end (agent-jump-to-latest).
  const trackEnd = useCallback((el: HTMLDivElement) => {
    // A scroll from followDrawn can arrive after the composer grew and
    // before ResizeObserver. The reader has not moved away from the reply.
    if (follow.current && el.scrollTop === followedTop.current) return;
    const atEnd = isAtBottom(el);
    if (atEnd) followedTop.current = el.scrollTop;
    if (atEnd === follow.current) return;
    follow.current = atEnd;
    setAway(!atEnd);
  }, []);
  const jump = () => {
    follow.current = true;
    setAway(false);
    scroller.current?.focus({ preventScroll: true });
    followDrawn();
  };
  useLayoutEffect(() => {
    follow.current = true;
    setAway(false);
  }, [chatId]);
  useLayoutEffect(followDrawn);
  // After resizing a dock or returning from a folded panel, the entire
  // conversation may fit. A resize alone need not emit a scroll event.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (!el.clientHeight) return;
      if (follow.current) followDrawn();
      else trackEnd(el);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [followDrawn, trackEnd]);

  return (
    <>
      <div className="agent-chat" ref={scroller} data-testid="agent-chat" tabIndex={-1} role="region" aria-label="Conversation" onScroll={(event) => trackEnd(event.currentTarget)}>
        {active?.truncated ? <p className="agent-truncated">Earlier messages are not shown.</p> : null}
        {messages.length === 0 ? (
          setup.ready ? (
            <EmptyChat setup={setup} audit={audit} running={running || sending} onStart={start} />
          ) : (
            <SetupHint setup={setup} onOpenSettings={onOpenSettings} />
          )
        ) : (
          rows.map((row) =>
            row.kind === 'user' ? (
              <UserMessage key={row.message.id} text={row.message.text} skillId={row.message.skill?.id} skill={userMessageSkillLabel(row.message)} />
            ) : (
              <ReplyTurnView
                key={row.messages[0]!.id}
                chatId={chatId}
                turn={row}
                // Only this chat's last reply can still be under way.
                complete={!(active?.running === true && row.index > lastUser) && !row.messages.some((message) => message.streaming)}
                surfaceEnabled={!running && row.index > lastUser}
                onSurfacePress={pressSurface}
                onRetry={row.index > lastUser ? retry : null}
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
      </div>
      {away && messages.length > 0 ? (
        <button className="agent-button agent-latest" data-testid="agent-latest" type="button" onClick={jump}>
          Jump to latest
          <ChevronIcon />
        </button>
      ) : null}
    </>
  );
}
