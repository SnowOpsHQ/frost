import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { ApprovalDecision } from '@app/specs/agent-approvals.spec';
import { AGENT_APPROVAL_BUTTONS } from '@app/specs/agent-panel.spec';
import { APPROVAL_ENABLE_DELAY_MS, type AgentState } from '@app/specs/agent-session.spec';
import { agentActions } from '../../agent-actions';
import { answerMessage, approvalCardModel, type ApprovalContext } from '../../agent-view';
import { usePromptArmed } from '../../hooks/usePromptArmed';
import { CodeBlock } from '../ai-elements/code-block';
import { Confirmation, ConfirmationAction, ConfirmationActions, ConfirmationDescription, ConfirmationFact, ConfirmationFacts, ConfirmationHeader, ConfirmationTitle } from '../ai-elements/confirmation';

// The approval card (`agent-panel.feature.md`, Approvals; Task 4's review): main's oldest pending
// request, one at a time (the panel keys it by id, so a new request is a new card and never
// reorders under the pointer), "N more waiting" behind it. The Allow buttons stay disabled for
// `APPROVAL_ENABLE_DELAY_MS` after the card appears (and again after the window regains focus, or
// while the tab's fullscreen page covers the chrome), so a click meant for something else can't
// approve a call. Deny and Escape always work. It shows the page, `navigate`'s full destination,
// the chat asking when it isn't the one on screen, and the whole input; for `execute_javascript`
// the exact code in a scrollable, wrapping monospace block (nothing hides past its right edge; a
// hint says when more lies below) and its note. Drawn as a Confirmation (plan `docs/plans/agent-ai-elements.md`,
// Decision 8): an icon and the title, the facts as a list (Page, Opens, Asked by), the code or the exact input in
// a code block, then Deny, Always allow on this site and Allow once.

function CodeIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M16 18l6-6-6-6M8 6l-6 6 6 6" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" />
    </svg>
  );
}

/** Whether a scroller has content below what it shows. */
function useMoreBelow<T extends HTMLElement>(): [RefObject<T | null>, boolean, () => void] {
  const ref = useRef<T>(null);
  const [more, setMore] = useState(false);
  const measure = () => {
    const el = ref.current;
    setMore(el !== null && el.scrollHeight - el.scrollTop - el.clientHeight > 1);
  };
  useLayoutEffect(() => {
    measure();
    const el = ref.current;
    if (el === null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, more, measure];
}

type Approval = NonNullable<AgentState['approval']>;

export function AgentApprovalCard({ approval, covered, context }: { readonly approval: Approval; readonly covered: boolean; readonly context?: ApprovalContext }) {
  const model = approvalCardModel(approval, context);
  const [codeBlock, moreCode, measureCode] = useMoreBelow<HTMLPreElement>();
  const armed = usePromptArmed(covered, APPROVAL_ENABLE_DELAY_MS);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const card = useRef<HTMLElement>(null);

  // Escape needs focus inside the card: it takes focus when nothing else holds it (the composer is
  // disabled while a turn runs) or focus is already in the panel. Never a button: Enter does nothing.
  useEffect(() => {
    const active = document.activeElement;
    if (active === null || active === document.body || active.closest('[data-testid="agent-panel"]') !== null) card.current?.focus({ preventScroll: true });
  }, []);

  const answer = (decision: ApprovalDecision) => {
    if (busy || (decision !== 'deny' && !armed)) return;
    setBusy(true);
    setMessage(null);
    void agentActions.answerApproval(model.id, decision).then((result) => {
      setMessage(answerMessage(result));
      setBusy(false);
    });
  };

  return (
    <Confirmation
      ref={card}
      className="tw:mx-4 tw:mb-4 tw:max-h-1/2 tw:flex-none tw:overflow-y-auto tw:select-text tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-primary"
      role="dialog"
      aria-modal="false"
      aria-labelledby="agent-approval-title"
      tabIndex={-1}
      data-testid="agent-approval"
      data-approval-id={model.id}
      data-tool={model.toolName}
      data-armed={armed}
      data-untrusted={model.untrusted}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          answer('deny');
        }
      }}
    >
      <ConfirmationHeader icon={model.code !== null ? <CodeIcon /> : <ShieldIcon />}>
        <ConfirmationTitle id="agent-approval-title" data-testid="agent-approval-title">
          {model.title}
        </ConfirmationTitle>
        <ConfirmationDescription>{model.label}</ConfirmationDescription>
      </ConfirmationHeader>
      {model.pageUrl !== null || model.destination !== null || model.askingChat !== null ? (
        <ConfirmationFacts>
          {model.pageUrl !== null ? (
            <ConfirmationFact term="Page">
              <bdi data-testid="agent-approval-page">{model.pageUrl}</bdi>
            </ConfirmationFact>
          ) : null}
          {model.destination !== null ? (
            <ConfirmationFact term="Opens">
              <bdi data-testid="agent-approval-destination">{model.destination}</bdi>
            </ConfirmationFact>
          ) : null}
          {model.askingChat !== null ? (
            <ConfirmationFact term="Asked by">
              <bdi data-testid="agent-approval-chat">{model.askingChat}</bdi>
            </ConfirmationFact>
          ) : null}
        </ConfirmationFacts>
      ) : null}
      {model.code !== null ? (
        <CodeBlock caption="JavaScript" code={model.code} preProps={{ ref: codeBlock, 'data-testid': 'agent-approval-code', tabIndex: 0, 'aria-label': 'The JavaScript to run', onScroll: measureCode }} />
      ) : null}
      {model.code !== null && moreCode ? (
        <p className="tw:m-0 tw:text-xs tw:text-warn-ink" data-testid="agent-approval-code-more">
          More code below: scroll to read all of it
        </p>
      ) : null}
      {model.input !== null ? <CodeBlock caption="Input" code={model.input} preProps={{ 'data-testid': 'agent-approval-input', tabIndex: 0, 'aria-label': 'The exact input' }} /> : null}
      {model.note !== null ? (
        <p className="tw:m-0 tw:text-xs tw:text-warn-ink" data-testid="agent-approval-note">
          {model.note}
        </p>
      ) : null}
      {message !== null ? (
        <p className="tw:m-0 tw:text-xs tw:text-muted-foreground" role="status" data-testid="agent-approval-message">
          {message}
        </p>
      ) : null}
      <ConfirmationActions>
        <ConfirmationAction variant="ghost" data-testid="agent-deny" disabled={busy} onClick={() => answer('deny')}>
          {AGENT_APPROVAL_BUTTONS.deny}
        </ConfirmationAction>
        {model.showAlways ? (
          <ConfirmationAction variant="outline" data-testid="agent-allow-always" disabled={busy || !armed} onClick={() => answer('allow-always')}>
            {AGENT_APPROVAL_BUTTONS.allowAlways}
          </ConfirmationAction>
        ) : null}
        <ConfirmationAction variant="primary" data-testid="agent-allow-once" disabled={busy || !armed} onClick={() => answer('allow-once')}>
          {AGENT_APPROVAL_BUTTONS.allowOnce}
        </ConfirmationAction>
      </ConfirmationActions>
      {model.queuedText !== null ? (
        <p className="tw:m-0 tw:text-xs tw:text-faint" data-testid="agent-approval-queued">
          {model.queuedText}
        </p>
      ) : null}
    </Confirmation>
  );
}
