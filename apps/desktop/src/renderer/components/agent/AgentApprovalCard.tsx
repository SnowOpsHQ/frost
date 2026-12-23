import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type MouseEvent, type Ref, type RefObject } from 'react';
import type { ApprovalDecision } from '@app/specs/agent-approvals.spec';
import { AGENT_APPROVAL_BUTTONS, AGENT_APPROVAL_WORDS, AGENT_POLISH_TEST_IDS } from '@app/specs/agent-panel.spec';
import { APPROVAL_ENABLE_DELAY_MS, type AgentState } from '@app/specs/agent-session.spec';
import type { FloatingRect } from '@app/specs/floating-view.spec';
import { agentActions } from '../../agent-actions';
import { answerMessage, approvalCardModel, type ApprovalContext } from '../../agent-view';
import { ChevronIcon } from '../../icons';
import { useAnswersArmed } from '../../hooks/useAnswersArmed';
import { liesOver } from '../../floating-over';
import { CodeBlock } from '../ai-elements/code-block';
import { Badge } from '../ui/badge';
import { Confirmation, ConfirmationAction, ConfirmationActions, ConfirmationDescription, ConfirmationFact, ConfirmationFacts, ConfirmationHeader, ConfirmationTitle } from '../ai-elements/confirmation';

// The approval card (`agent-panel.feature.md`, Approvals; Task 4's review): main's oldest pending
// request, one at a time (the panel keys it by id, so a new request is a new card and never
// reorders under the pointer), "N more waiting" behind it. The Allow buttons stay disabled for
// `APPROVAL_ENABLE_DELAY_MS` after the card appears (and again after the window regains focus, or
// while the tab's fullscreen page covers the chrome), so a click meant for something else can't
// approve a call; they allow only where they armed, and only with room to read (`useAnswersArmed`).
// Deny and Escape always work. It shows the page, `navigate`'s full destination,
// the chat asking when it isn't the one on screen, and the whole input; for `execute_javascript`
// the exact code in a scrollable, wrapping monospace block (nothing hides past its right edge; a
// hint says when more lies below) and its note. Drawn as a Confirmation (plan `docs/plans/agent-ai-elements.md`,
// Decision 8), as docs/plans/surface-polish.md's PR 11 picked it: an icon and the title; for `navigate` the whole
// address, its site emphasised, then Page and Data in address (`approvalAddress`: read from the address by the URL
// parser, never from how it looks) with the exact input one press away; for every other tool the code or the exact
// input in the open; then two equal answers, Deny first, and Always allow on this site under them. The question and
// the site as the browser reads it stay in view at the top and the answers at the bottom; between them the address
// and the page's details each scroll in a part of their own (agent.css), and everything the page or the model can
// change stands above the answers, so nothing moves a button that has armed.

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

/** The room to read, in px, that stays between the card's head and its answers: about three lines. */
const READING_ROOM = 56;
/** Under this panel height, in px, the card takes its short form (agent.css): the head, the tallest answers and `READING_ROOM` no longer fit. */
const SHORT_PANEL = 380;
/**
 * What stands under the card gives way to the request, in this order, each under its own panel height in px: the ChatGPT
 * notice, the plan's usage line, then the message box's waiting line with them. Read from the panel's height alone,
 * which none of them changes. Hidden only (agent.css): the notice isn't dismissed, and is back with the message box.
 */
const GIVES_WAY = [
  ['notice', 560],
  ['usage', SHORT_PANEL],
  ['foot', 240],
] as const;

/** Whether the request can be read: all of it shows, or `READING_ROOM` is left above the answers (not counting the line that says it isn't). */
function hasRoom(card: HTMLElement, answers: HTMLElement): boolean {
  const reason = answers.querySelector<HTMLElement>('.agent-approval-no-room');
  const said = reason === null ? 0 : (reason.nextElementSibling as HTMLElement).offsetTop - reason.offsetTop;
  return card.scrollHeight - said <= card.clientHeight + 1 || card.clientHeight - (answers.offsetHeight - said) >= READING_ROOM;
}

/**
 * How the card fits the panel. `short`: the panel is too low for the usual form. `givesWay`: what under the card is
 * hidden for it. `headScrolls`: what the head and the answers leave between them is less than `READING_ROOM`, so the
 * head scrolls with the rest. `room`: `hasRoom`. None changes the size it is measured from.
 */
function useCardFit(card: RefObject<HTMLElement | null>, head: RefObject<HTMLElement | null>, answers: RefObject<HTMLElement | null>) {
  const [short, setShort] = useState(false);
  const [givesWay, setGivesWay] = useState('');
  const [headScrolls, setHeadScrolls] = useState(false);
  const [room, setRoom] = useState(true);
  useLayoutEffect(() => {
    const [box, top, bottom] = [card.current!, head.current!, answers.current!];
    const panel = box.parentElement;
    if (panel === null || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const height = panel.clientHeight;
      setShort(height < SHORT_PANEL);
      setGivesWay(GIVES_WAY.flatMap(([part, under]) => (height < under ? [part] : [])).join(' '));
      setHeadScrolls(box.clientHeight < top.offsetHeight + READING_ROOM + bottom.offsetHeight);
      setRoom(hasRoom(box, bottom));
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const el of [panel, box, top, bottom]) observer.observe(el);
    return () => observer.disconnect();
  }, [card, head, answers]);
  return { short, givesWay, headScrolls, room };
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

export function AgentApprovalCard({ approval, covered, floatingAt = null, context, denyRef }: { readonly approval: Approval; readonly covered: boolean; /** Where main has the floating view (Find, a site's permission request): it may lie over this one. */ readonly floatingAt?: FloatingRect | null; readonly context?: ApprovalContext; /** Set to what Deny does, for the panel's Escape. */ readonly denyRef?: Ref<() => void> }) {
  const model = approvalCardModel(approval, context);
  const [codeBlock, moreCode, measureCode] = useMoreBelow<HTMLPreElement>();
  const answers = useRef<HTMLDivElement>(null);
  /** An answer is given: the Allow buttons wait for main's reply. */
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const card = useRef<HTMLElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const { short, givesWay, headScrolls, room } = useCardFit(card, head, answers);
  const { armed, allows, denied, returned } = useAnswersArmed(answers, { held: covered || !room, delayMs: APPROVAL_ENABLE_DELAY_MS, readable: () => hasRoom(card.current!, answers.current!) && !liesOver(floatingAt, card.current!) });

  // Escape needs focus inside the card: it takes focus when nothing else holds it (the composer is
  // disabled while a turn runs) or focus is already in the panel. Never a button: Enter does nothing.
  useEffect(() => {
    const active = document.activeElement;
    if (active === null || active === document.body || active.closest('[data-testid="agent-panel"]') !== null) card.current?.focus({ preventScroll: true });
  }, []);

  // What had focus stopped taking it (an Allow button disabled, a part under the card given way): the card has it, so
  // Escape still denies. Never a button.
  useLayoutEffect(() => {
    const active = document.activeElement;
    const lost = answers.current!.contains(active) ? active!.matches(':disabled') : givesWay !== '' && card.current!.nextElementSibling?.contains(active) === true && active!.getClientRects().length === 0;
    if (lost) card.current!.focus({ preventScroll: true });
  }, [armed, busy, givesWay]);

  /** The answers main hasn't replied to: an Allow, a Deny after it, or both. */
  const inFlight = useRef(new Set<ApprovalDecision>());
  const taken = useRef(false);
  const send = (decision: ApprovalDecision) => {
    inFlight.current.add(decision);
    setBusy(true);
    setMessage(null);
    void agentActions.answerApproval(model.id, decision).then((result) => {
      inFlight.current.delete(decision);
      const refusal = answerMessage(result);
      if (refusal === null) taken.current = true;
      // Main takes the first answer. Another one's "no longer waiting" says nothing new.
      if (inFlight.current.size > 0 || taken.current) return;
      setMessage(refusal);
      setBusy(false);
      returned();
    });
  };
  // Allowing is decided at the click, not by what was last drawn. Denying waits for nothing, an Allow in flight included.
  const allow = (event: MouseEvent<HTMLElement>, decision: ApprovalDecision) => {
    if (allows(event)) send(decision);
  };
  const deny = () => {
    if (inFlight.current.has('deny')) return;
    denied();
    send('deny');
  };
  useImperativeHandle(denyRef, () => deny);

  const note = <p className="agent-approval-esc">{AGENT_APPROVAL_WORDS.note}</p>;
  const input =
    model.input !== null ? <CodeBlock caption="Input" code={model.input} preProps={{ 'data-testid': 'agent-approval-input', tabIndex: 0, 'aria-label': 'The exact input' }} /> : null;

  return (
    <Confirmation
      ref={card}
      className="tw:mx-4 tw:mb-4 tw:overflow-y-auto tw:select-text tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-primary"
      role="dialog"
      aria-modal="false"
      aria-labelledby="agent-approval-title"
      // Focus lands here, so the address and what it is are read with the question.
      aria-describedby={model.address !== null ? 'agent-approval-site agent-approval-address agent-approval-facts' : undefined}
      tabIndex={-1}
      data-testid="agent-approval"
      data-approval-id={model.id}
      data-tool={model.toolName}
      data-armed={armed}
      data-short={short || undefined}
      data-gives-way={givesWay || undefined}
      data-head-scrolls={headScrolls || undefined}
      data-untrusted={model.untrusted}
    >
      <div ref={head} className="agent-approval-head">
        <ConfirmationHeader icon={model.code !== null ? <CodeIcon /> : <ShieldIcon />}>
          <ConfirmationTitle id="agent-approval-title" data-testid="agent-approval-title">
            {model.title}
          </ConfirmationTitle>
          <ConfirmationDescription>
            {model.address === null ? `${model.label}. ${AGENT_APPROVAL_WORDS.waiting}` : AGENT_APPROVAL_WORDS.waiting}
            {model.queuedText !== null ? (
              <>
                {' · '}
                <span data-testid="agent-approval-queued">{model.queuedText}</span>
              </>
            ) : null}
          </ConfirmationDescription>
        </ConfirmationHeader>
        {model.site !== null ? (
          <ConfirmationFacts id="agent-approval-site">
            <ConfirmationFact term={AGENT_APPROVAL_WORDS.site} data-testid={AGENT_POLISH_TEST_IDS.site} data-same={model.site.sameSite ?? undefined} data-secure={model.site.secure}>
              <span className="agent-approval-value">
                <bdi>{model.site.name}</bdi>
                {model.site.sameSite === true ? <span className="agent-approval-same">{AGENT_APPROVAL_WORDS.sameSite}</span> : null}
                {model.site.sameSite === false ? <Badge variant="warning">{AGENT_APPROVAL_WORDS.otherSite}</Badge> : null}
                {model.site.secure ? null : <Badge variant="warning">{AGENT_APPROVAL_WORDS.notSecure}</Badge>}
              </span>
            </ConfirmationFact>
          </ConfirmationFacts>
        ) : null}
      </div>
      {model.destination !== null ? (
        <div className="agent-approval-address" role="group" aria-label={AGENT_APPROVAL_WORDS.addressArea} tabIndex={0}>
          <p id="agent-approval-address">
            <bdi data-testid="agent-approval-destination">
              {model.address === null ? (
                model.destination
              ) : (
                <>
                  {model.address.before}
                  <strong>{model.address.host}</strong>
                  {model.address.after}
                </>
              )}
            </bdi>
          </p>
        </div>
      ) : null}
      {model.address !== null || model.pageUrl !== null || model.askingChat !== null ? (
        <div className="agent-approval-details" role="group" aria-label={AGENT_APPROVAL_WORDS.detailsArea} tabIndex={0}>
          <ConfirmationFacts id="agent-approval-facts">
            {model.address !== null ? (
              <>
                <ConfirmationFact term={AGENT_APPROVAL_WORDS.page}>
                  <bdi className="agent-approval-mono" data-testid={AGENT_POLISH_TEST_IDS.path}>
                    {model.address.path}
                  </bdi>
                </ConfirmationFact>
                <ConfirmationFact term={AGENT_APPROVAL_WORDS.data}>
                  {model.address.data === null ? (
                    <span data-testid={AGENT_POLISH_TEST_IDS.data}>{AGENT_APPROVAL_WORDS.noData}</span>
                  ) : (
                    <bdi className="agent-approval-mono" data-testid={AGENT_POLISH_TEST_IDS.data}>
                      {model.address.data}
                    </bdi>
                  )}
                </ConfirmationFact>
              </>
            ) : null}
            {model.pageUrl !== null ? (
              <ConfirmationFact term={model.address !== null ? AGENT_APPROVAL_WORDS.youAreOn : AGENT_APPROVAL_WORDS.page}>
                <bdi data-testid="agent-approval-page">{model.pageUrl}</bdi>
              </ConfirmationFact>
            ) : null}
            {model.askingChat !== null ? (
              <ConfirmationFact term={AGENT_APPROVAL_WORDS.askedBy}>
                <bdi data-testid="agent-approval-chat">{model.askingChat}</bdi>
              </ConfirmationFact>
            ) : null}
          </ConfirmationFacts>
          {model.input !== null && model.inputFolds ? (
            <details className="agent-approval-exact" data-testid={AGENT_POLISH_TEST_IDS.exactInput}>
              <summary>
                {AGENT_APPROVAL_WORDS.exactInput}
                <ChevronIcon />
              </summary>
              {input}
            </details>
          ) : null}
        </div>
      ) : null}
      {model.code !== null ? (
        <CodeBlock caption="JavaScript" code={model.code} preProps={{ ref: codeBlock, 'data-testid': 'agent-approval-code', tabIndex: 0, 'aria-label': 'The JavaScript to run', onScroll: measureCode }} />
      ) : null}
      {model.code !== null && moreCode ? (
        <p className="tw:m-0 tw:text-xs tw:text-warn-ink" data-testid="agent-approval-code-more">
          More code below: scroll to read all of it
        </p>
      ) : null}
      {model.inputFolds ? null : input}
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
      {/* In a short panel the note reads with the rest, not under the answers. */}
      {short ? note : null}
      <ConfirmationActions ref={answers} className="agent-approval-answers">
        {room ? null : (
          <p className="agent-approval-no-room" role="status" data-testid={AGENT_POLISH_TEST_IDS.noRoom}>
            {AGENT_APPROVAL_WORDS.noRoom}
          </p>
        )}
        <ConfirmationAction variant="outline" data-testid="agent-deny" onClick={deny}>
          {AGENT_APPROVAL_BUTTONS.deny}
        </ConfirmationAction>
        <ConfirmationAction variant="outline" data-testid="agent-allow-once" disabled={busy || !armed} onClick={(event) => allow(event, 'allow-once')}>
          {AGENT_APPROVAL_BUTTONS.allowOnce}
        </ConfirmationAction>
        {model.showAlways ? (
          <ConfirmationAction className="agent-approval-always" variant="ghost" data-testid="agent-allow-always" disabled={busy || !armed} onClick={(event) => allow(event, 'allow-always')}>
            {AGENT_APPROVAL_BUTTONS.allowAlways}
          </ConfirmationAction>
        ) : null}
        {short ? null : note}
      </ConfirmationActions>
    </Confirmation>
  );
}
