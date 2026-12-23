// Whether an answer that gives something away (the approval card's Allow buttons) was pressed on purpose: a pure state
// machine, fed by `hooks/useAnswersArmed.ts` with what the browser says. The rule is in `specs/agent-panel.feature.md`,
// "What counts as a deliberate press"; `__tests__/deliberate-press.test.ts` reads it off every trace of two presses.
// Each press is judged by itself. `B` is whatever tells one answer from another; `on: null` is anywhere else.

export interface PressState<B> {
  /** Where the answers have stood since the delay last started: `Seen.place`. */
  readonly place: readonly number[];
  readonly held: boolean;
  readonly armed: boolean;
  /** Which delay is running or has run, so that one started earlier can't arm. */
  readonly delay: number;
  /** The presses going on by pointer: begun on an answer while armed. `up`: let go there, its click is next. */
  readonly pointers: ReadonlyMap<number, { readonly on: B; readonly up: boolean }>;
  /** The answer that the Space going on began on, while armed. */
  readonly space: B | null;
  /** The key whose click comes in this task, if one's does, and the answer that click may give. */
  readonly key: { readonly on: B | null } | null;
  /** An answer is given: nothing more is allowed, unless it comes back not taken. */
  readonly answered: boolean;
}

/** What is true at every event, read then. */
export interface Seen {
  /** Every number that says where the answers are: any that changes by 1 or more is a move. */
  readonly place: readonly number[];
  /** Covered, or not enough of the request to be read: the delay doesn't run. */
  readonly held: boolean;
}

/** What a person does. `trusted`: the browser says so (`trusted-event.ts`); anything else changes nothing. */
export type PressEvent<B> = { readonly trusted: boolean } & (
  | { readonly type: 'pointerdown'; readonly id: number; readonly on: B | null; readonly primary: boolean }
  /** `on`: what is under the pointer, not what it is captured by. */
  | { readonly type: 'pointerup'; readonly id: number; readonly on: B | null }
  /** Cancelled, its capture lost, or another of its buttons went down. */
  | { readonly type: 'pointercancel'; readonly id: number }
  /** Enter clicks once it is down, right after its `keypress`; Space once it is up. */
  | { readonly type: 'keydown' | 'keypress' | 'keyup'; readonly key: 'Enter' | ' '; readonly on: B | null; readonly repeat: boolean }
  | { readonly type: 'focus'; readonly on: B | null }
  /** `pointer`: its id; null for a key's click and an assistive technology's. `count`: 2 for a double click's second. */
  | { readonly type: 'click'; readonly on: B; readonly pointer: number | null; readonly count: number }
);
export type AnswerEvent<B> =
  | PressEvent<B>
  /** Nothing but a look at what is true now. */
  | { readonly type: 'look' }
  /** The window has focus again, or is hidden or visible again. */
  | { readonly type: 'restart' }
  | { readonly type: 'delay-over'; readonly delay: number }
  /** The task of a key's event is over, and with it the click it makes. */
  | { readonly type: 'task-over' }
  /** Denied, which never waits for anything here. */
  | { readonly type: 'denied' }
  /** The answer wasn't taken: the request still waits. */
  | { readonly type: 'returned' };

export const firstState = <B>({ place, held }: Seen): PressState<B> => ({ place, held, armed: false, delay: 1, pointers: new Map(), space: null, key: null, answered: false });

/** Under 1px is not a move (a scroller rounds where it holds a sticky box); counted from where they armed, so it can't add up. */
const moved = (from: readonly number[], to: readonly number[]) => from.length !== to.length || from.some((value, index) => Math.abs(value - to[index]!) >= 1);

/** The delay starts again, and no press going on can answer, not even once it is over. */
const disarmed = <B>(state: PressState<B>): PressState<B> => ({ ...state, armed: false, delay: state.delay + 1, pointers: new Map(), space: null });

/** The state after `event`; `allowed` only for a click that is a deliberate press, and then never again for the request. */
export function step<B>(before: PressState<B>, seen: Seen, event: AnswerEvent<B>): { readonly state: PressState<B>; readonly allowed: boolean } {
  const state = moved(before.place, seen.place) || seen.held !== before.held ? disarmed({ ...before, ...seen }) : before;
  if ('trusted' in event && !event.trusted) return { state, allowed: false };
  if (event.type !== 'click') return { state: next(state, event), allowed: false };
  const pointer = event.pointer === null ? null : state.pointers.get(event.pointer);
  // With no pointer and no key to explain it, it is an assistive technology's.
  const whole = event.pointer === null ? state.key === null || state.key.on === event.on : pointer?.up === true && pointer.on === event.on && event.count === 1;
  if (state.answered) return { state, allowed: false };
  return whole && state.armed ? { state: { ...state, answered: true }, allowed: true } : { state: disarmed(state), allowed: false };
}

function next<B>(state: PressState<B>, event: Exclude<AnswerEvent<B>, { type: 'click' }>): PressState<B> {
  /** That pointer's press is `press` now, or over. */
  const pointer = (id: number, press: { on: B; up: boolean } | null): PressState<B> => {
    const pointers = new Map(state.pointers);
    if (press === null) pointers.delete(id);
    else pointers.set(id, press);
    return { ...state, pointers };
  };
  /** The answer a press that begins now is for. */
  const begun = (on: B | null) => (state.armed ? on : null);
  switch (event.type) {
    case 'look':
      return state;
    case 'restart':
      return disarmed(state);
    case 'returned':
      return disarmed({ ...state, answered: false });
    case 'denied':
      return { ...state, answered: true };
    case 'delay-over':
      return event.delay === state.delay && !state.held ? { ...state, armed: true } : state;
    case 'pointerdown': {
      const on = event.primary ? begun(event.on) : null;
      return pointer(event.id, on === null ? null : { on, up: false });
    }
    case 'pointerup':
      return pointer(event.id, event.on !== null && state.pointers.get(event.id)?.on === event.on ? { on: event.on, up: true } : null);
    case 'pointercancel':
      // (A finger's capture is lost after it is up, before its click.)
      return state.pointers.get(event.id)?.up === true ? state : pointer(event.id, null);
    case 'keydown':
      if (event.key === 'Enter') return { ...state, key: { on: event.repeat ? null : begun(event.on) } };
      return event.repeat ? state : { ...state, space: begun(event.on) };
    case 'keypress':
      // An Enter whose keydown came in an earlier task explains its click too, and can't answer.
      return event.key === 'Enter' ? { ...state, key: state.key ?? { on: null } } : state;
    case 'keyup':
      return event.key === 'Enter' ? state : { ...state, space: null, key: { on: state.space === event.on ? event.on : null } };
    case 'task-over':
      return { ...state, key: null };
    case 'focus':
      return { ...state, space: state.space === event.on ? state.space : null, key: state.key && (state.key.on === event.on ? state.key : { on: null }) };
  }
}
