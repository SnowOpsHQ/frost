import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import type { FloatingPrompt } from '@app/specs/floating-view.schema';
import { PERMISSION_DECISIONS, PERMISSION_NOT_SECURE, PERMISSION_PROMPT_EMBEDDED_IN, PERMISSION_PROMPT_LABELS, PROMPT_ARMING_DELAY_MS, permissionQuestion, type PermissionDecision, type PromptKind } from '@app/specs/permissions.spec';
import { useAnswersArmed } from '../hooks/useAnswersArmed';
import { BellIcon, CameraIcon, CameraMicrophoneIcon, ClipboardIcon, LocationIcon, MicrophoneIcon } from '../icons';
import { answerNotes, promptView } from '../permission-prompt';
import { floatingActions } from './ipc';

const PROMPT_ICONS: Record<PromptKind, typeof BellIcon> = {
  geolocation: LocationIcon,
  notifications: BellIcon,
  camera: CameraIcon,
  microphone: MicrophoneIcon,
  'camera-microphone': CameraMicrophoneIcon,
  'clipboard-read': ClipboardIcon,
};

/**
 * The visible tab's permission request (`permissions.feature.md`, The card): a non-modal dialog with the question,
 * who asks, and three answers that say how long they last. It never takes focus by itself. Allow counts only
 * for a deliberate press (`useAnswersArmed`, the Agent Panel's rule), and only where main has the view (`placement`,
 * main's number for that). Block, "Not now" and Esc only deny: any fresh press of them works. Key it by the request's id.
 */
export function PermissionCard({ prompt, placement, card }: { readonly prompt: FloatingPrompt; readonly placement: number; readonly card: RefObject<HTMLElement | null> }) {
  const id = useId();
  const view = promptView(prompt);
  const notes = answerNotes(prompt);
  const Icon = PROMPT_ICONS[view.kind];
  const answers = useRef<HTMLUListElement>(null);
  // Another placement is a move the page can't see: held for the render that brings it, so the wait starts again.
  const [placed, setPlaced] = useState(placement);
  const { armed, allows, denied, returned } = useAnswersArmed(answers, { held: placed !== placement, delayMs: PROMPT_ARMING_DELAY_MS, readable: () => document.visibilityState === 'visible' });
  useEffect(() => setPlaced(placement), [placement]);
  /** The answers main hasn't replied to: an Allow, a denial after it, or both. */
  const inFlight = useRef(new Set<PermissionDecision>());
  const taken = useRef(false);
  const [answered, setAnswered] = useState(false);
  const send = (decision: PermissionDecision) => {
    inFlight.current.add(decision);
    setAnswered(true);
    void floatingActions.answer({ promptId: prompt.id, decision, placement }).then((took) => {
      inFlight.current.delete(decision);
      if (took) taken.current = true;
      // Main takes the first answer; another one's refusal says nothing new.
      if (inFlight.current.size > 0 || taken.current) return;
      // Refused (the view had moved): the request still waits.
      setAnswered(false);
      returned();
    });
  };
  const deny = (decision: 'block' | 'dismiss') => {
    if (inFlight.current.has('block') || inFlight.current.has('dismiss')) return;
    denied();
    send(decision);
  };
  return (
    <section
      ref={card}
      className="permission-card"
      role="dialog"
      aria-modal="false"
      aria-labelledby={`${id}question`}
      aria-describedby={`${id}sentence`}
      tabIndex={-1}
      data-testid="permission-prompt"
      data-permission={view.kind}
      data-origin={view.origin}
      data-top-level-origin={view.embedderOrigin ?? undefined}
      data-armed={armed}
      // A key held down since before answers nothing here (Allow has its own rule).
      onKeyDownCapture={(event) => {
        if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        if (!event.repeat) deny('dismiss');
      }}
    >
      <div className="permission-head">
        <span className="permission-icon" aria-hidden="true">
          <Icon />
        </span>
        <div className="permission-who">
          <h2 id={`${id}question`}>{permissionQuestion(view.kind)}</h2>
          <p title={view.embedderOrigin === null ? view.origin : `${view.origin} ${PERMISSION_PROMPT_EMBEDDED_IN} ${view.embedderOrigin}`}>
            <span data-testid="permission-prompt-origin" dir="ltr">
              {view.host}
            </span>
            {view.embedderHost !== null ? (
              <span data-testid="permission-prompt-embedder">
                {' '}
                ({PERMISSION_PROMPT_EMBEDDED_IN} <span dir="ltr">{view.embedderHost}</span>)
              </span>
            ) : null}
            {prompt.insecure ? (
              <>
                {' · '}
                <strong data-testid="permission-not-secure">{PERMISSION_NOT_SECURE}</strong>
              </>
            ) : null}
          </p>
          <p className="visually-hidden" id={`${id}sentence`} data-testid="permission-prompt-text">
            {view.sentence}
          </p>
        </div>
      </div>
      <ul ref={answers} className="permission-answers">
        {PERMISSION_DECISIONS.map((decision) => (
          <li key={decision}>
            <button
              type="button"
              data-testid={`permission-${decision}`}
              aria-labelledby={`${id}${decision}`}
              aria-describedby={`${id}${decision}-note`}
              // Never `disabled`: that would drop the focus on it.
              aria-disabled={decision === 'allow' && (answered || !armed)}
              onClick={(event) => {
                // A double click's second click began before this request came.
                if (decision !== 'allow') return event.detail > 1 ? undefined : deny(decision);
                if (allows(event)) send(decision);
              }}
            >
              <span id={`${id}${decision}`}>{PERMISSION_PROMPT_LABELS[decision]}</span>
              <span className="permission-note" id={`${id}${decision}-note`}>
                {notes[decision]}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
