// Whether an answer that gives something away (the approval card's Allow buttons) was pressed on purpose: a pure state
// machine, fed by `hooks/useAnswersArmed.ts` with what the browser says, and tested as a table
// (`__tests__/deliberate-press.test.ts`). The rules are in `specs/agent-panel.feature.md`, "What counts as a
// deliberate press". `B` is whatever tells one answer from another; `on: null` is anywhere else.

/** One pointer or one key, from down to the click it ends in. */
interface Press<B> {
  readonly on: B | null;
  /** Still able to answer: it began on an answer while the answers were armed, and nothing has happened since. */
  readonly good: boolean;
  readonly down: boolean;
}
export interface PressState<B> {
  /** Where the answers have stood since the delay last started: `Seen.place`. */
  readonly place: readonly number[];
  readonly held: boolean;
  readonly armed: boolean;
  /** Which delay is running or has run, so that one started earlier can't arm. */
  readonly delay: number;
  readonly pointer: (Press<B> & { readonly id: number }) | null;
  readonly key: (Press<B> & { readonly key: string }) | null;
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
  /** Cancelled, its capture lost, or another of its buttons pressed. */
  | { readonly type: 'pointercancel'; readonly id: number }
  /** Enter and Space only. */
  | { readonly type: 'keydown'; readonly key: string; readonly on: B | null; readonly repeat: boolean }
  | { readonly type: 'keyup'; readonly key: string; readonly on: B | null }
  | { readonly type: 'focus'; readonly on: B | null }
  /** `pointer`: its id; null for a key's click and an assistive technology's. `count`: 2 for a double click's second. */
  | { readonly type: 'click'; readonly on: B; readonly pointer: number | null; readonly count: number }
);
export type AnswerEvent<B> =
  | PressEvent<B>
  /** Nothing but a look at what is true now. */
  | { readonly type: 'look' }
  /** The window has focus again, or is visible again. */
  | { readonly type: 'restart' }
  | { readonly type: 'blur' }
  | { readonly type: 'delay-over'; readonly delay: number }
  /** The click a released Space makes has come by now, if it comes. */
  | { readonly type: 'key-over' }
  /** Denied, which never waits for anything here. */
  | { readonly type: 'denied' }
  /** The answer wasn't taken: the request still waits. */
  | { readonly type: 'returned' };

export const firstState = <B>({ place, held }: Seen): PressState<B> => ({ place, held, armed: false, delay: 1, pointer: null, key: null, answered: false });

/** Under 1px is not a move (a scroller rounds where it holds a sticky box); counted from where they armed, so it can't add up. */
const moved = (from: readonly number[], to: readonly number[]) => from.length !== to.length || from.some((value, index) => Math.abs(value - to[index]!) >= 1);

const spoiled = <P extends Press<unknown>>(press: P | null): P | null => press && { ...press, good: false };
/** The delay starts again, and no press going on can answer, not even once it is over. */
const disarmed = <B>(state: PressState<B>): PressState<B> => ({ ...state, armed: false, delay: state.delay + 1, pointer: spoiled(state.pointer), key: spoiled(state.key) });

/** The state after `event`; `allowed` only for a click that is a deliberate press, and then never again for the request. */
export function step<B>(before: PressState<B>, seen: Seen, event: AnswerEvent<B>): { readonly state: PressState<B>; readonly allowed: boolean } {
  const moves = moved(before.place, seen.place);
  const state = moves || seen.held !== before.held ? disarmed({ ...before, place: moves ? seen.place : before.place, held: seen.held }) : before;
  if (event.type === 'click') return event.trusted ? click(state, event) : { state, allowed: false };
  return { state: 'trusted' in event && !event.trusted ? state : next(state, event), allowed: false };
}

function next<B>(state: PressState<B>, event: Exclude<AnswerEvent<B>, { type: 'click' }>): PressState<B> {
  const { pointer, key } = state;
  // One press at a time: one that begins while another goes on can't answer, and the other is forgotten. Forgetting is
  // safe (its click finds no press of its own, and a key still down tells of itself again) and a release that never
  // came, to a menu of the system's, blocks nothing for longer than one press.
  const alone = pointer?.down !== true && key?.down !== true;
  const ready = state.armed && !state.answered && 'on' in event && event.on !== null;
  switch (event.type) {
    case 'look':
      return state;
    case 'restart':
      // A release may have gone to the page or another window meanwhile. One that is still to come tells of itself.
      return disarmed({ ...state, pointer: null, key: null });
    case 'returned':
      return disarmed({ ...state, answered: false });
    case 'denied':
      return { ...state, answered: true };
    case 'blur':
      return { ...state, pointer: null, key: spoiled(key) };
    case 'delay-over':
      return event.delay === state.delay && !state.held ? { ...state, armed: true } : state;
    case 'pointerdown':
      return { ...state, key: null, pointer: { id: event.id, on: event.on, down: true, good: ready && alone && event.primary } };
    case 'pointerup':
      return pointer !== null && pointer.id === event.id && pointer.down ? { ...state, pointer: { ...pointer, down: false, good: pointer.good && event.on === pointer.on } } : state;
    case 'pointercancel':
      // (A finger's capture is lost after it is up, before its click.)
      return pointer !== null && pointer.id === event.id && pointer.down ? { ...state, pointer: null } : state;
    case 'keydown':
      // A repeat never begins a press: it goes on with its own, or tells of one that began out of sight.
      if (event.repeat) return key === null ? { ...state, key: { key: event.key, on: event.on, down: true, good: false } } : state;
      return { ...state, pointer: null, key: { key: event.key, on: event.on, down: true, good: ready && (alone || (pointer?.down !== true && key?.key === event.key)) } };
    case 'keyup':
      if (event.key === 'Enter') return key?.key === 'Enter' ? { ...state, key: null } : state;
      if (key === null) return { ...state, key: { key: event.key, on: event.on, down: false, good: false } };
      return key.key === event.key ? { ...state, key: { ...key, down: false, good: key.good && event.on === key.on } } : state;
    case 'key-over':
      return key?.down === false ? { ...state, key: null } : state;
    case 'focus':
      return { ...state, pointer: pointer && { ...pointer, good: pointer.good && event.on === pointer.on }, key: key && { ...key, good: key.good && event.on === key.on } };
  }
}

function click<B>(state: PressState<B>, event: Extract<PressEvent<B>, { type: 'click' }>): { state: PressState<B>; allowed: boolean } {
  const { pointer, key } = state;
  const whole =
    event.pointer !== null
      ? pointer !== null && pointer.good && !pointer.down && pointer.id === event.pointer && pointer.on === event.on && event.count === 1
      : key !== null
        ? // Enter clicks when it goes down, Space when it comes up.
          key.good && key.on === event.on && key.down === (key.key === 'Enter')
        : // No press at all: an assistive technology's activation, unless a pointer is down.
          pointer?.down !== true;
  // A press has one click. (Enter is still down: its next repeat finds no press, so it can't answer.)
  const over = { ...state, pointer: null, key: null };
  if (state.answered) return { state: over, allowed: false };
  return whole && state.armed && !state.held ? { state: { ...over, answered: true }, allowed: true } : { state: disarmed(over), allowed: false };
}
