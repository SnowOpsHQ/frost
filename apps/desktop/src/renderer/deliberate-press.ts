// Whether an answer that gives something away (the approval card's Allow buttons) was pressed on purpose: a pure state
// machine, fed by `hooks/useAnswersArmed.ts` with what the browser says, and tested by every interleaving of two inputs
// and as a table (`__tests__/deliberate-press.test.ts`). The rules are in `specs/agent-panel.feature.md`, "What counts
// as a deliberate press". `B` is whatever tells one answer from another; `on: null` is anywhere else.
//
// It keeps two things apart: what is down, all of it, and the one press that may still answer. A press may only while
// nothing else is down, so anything else going down, or telling that it already was, ends it.

/** A pointer or a key, by which it is, not by what it types: two keys can both be Enter. */
type Input = string;
const pointerInput = (id: number): Input => `pointer ${id}`;

/** The one press that may answer: begun on an answer while they were armed and nothing else was down. */
interface Press<B> {
  readonly input: Input;
  readonly by: 'pointer' | 'Enter' | ' ';
  readonly on: B;
  /** Let go, on the same answer: its click is next. */
  readonly up: boolean;
}
export interface PressState<B> {
  /** Where the answers have stood since the delay last started: `Seen.place`. */
  readonly place: readonly number[];
  readonly held: boolean;
  readonly armed: boolean;
  /** Which delay is running or has run, so that one started earlier can't arm. */
  readonly delay: number;
  /** Every input that is down, wherever it went down, and when it was last heard of. */
  readonly down: ReadonlyMap<Input, number>;
  readonly press: Press<B> | null;
  /** A key was let go in this task: a click now is that key's, not an assistive technology's. */
  readonly keyUp: boolean;
  /** An answer is given: nothing more is allowed, unless it comes back not taken. */
  readonly answered: boolean;
}

/** What is true at every event, read then. */
export interface Seen {
  /** Every number that says where the answers are: any that changes by 1 or more is a move. */
  readonly place: readonly number[];
  /** Covered, or not enough of the request to be read: the delay doesn't run. */
  readonly held: boolean;
  /** In ms, from any start. */
  readonly now: number;
}

/** What a person does. `trusted`: the browser says so (`trusted-event.ts`); anything else changes nothing. */
export type PressEvent<B> = { readonly trusted: boolean } & (
  | { readonly type: 'pointerdown'; readonly id: number; readonly on: B | null; readonly primary: boolean }
  /** `on`: what is under the pointer, not what it is captured by. */
  | { readonly type: 'pointerup'; readonly id: number; readonly on: B | null }
  /** Cancelled, its capture lost, or found up with no release seen. */
  | { readonly type: 'pointercancel'; readonly id: number }
  /** Another button of a mouse that already has one down: no `pointerdown` tells of it. */
  | { readonly type: 'other-button' }
  /** Any key: `code` says which, `key` what it does. */
  | { readonly type: 'keydown'; readonly code: string; readonly key: string; readonly on: B | null; readonly repeat: boolean }
  | { readonly type: 'keyup'; readonly code: string; readonly key: string; readonly on: B | null }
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
  /** The task in which a key was let go is over, and with it the click it makes. */
  | { readonly type: 'key-over' }
  /** Denied, which never waits for anything here. */
  | { readonly type: 'denied' }
  /** The answer wasn't taken: the request still waits. */
  | { readonly type: 'returned' };

/**
 * Neither a press nor a key that spoils one. They answer nothing by themselves, a screen reader's own commands hold
 * them, and Caps Lock on a Mac is down for as long as it is on.
 */
const MODIFIERS: ReadonlySet<string> = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock', 'Fn', 'FnLock', 'Super', 'Hyper', 'Symbol', 'SymbolLock']);

/** A key not heard of for this long, in ms, counts as let go: its release went to a system menu, say. One held down repeats sooner. */
export const KEY_FORGOTTEN_MS = 2_000;

export const firstState = <B>({ place, held }: Seen): PressState<B> => ({ place, held, armed: false, delay: 1, down: new Map(), press: null, keyUp: false, answered: false });

/** Under 1px is not a move (a scroller rounds where it holds a sticky box); counted from where they armed, so it can't add up. */
const moved = (from: readonly number[], to: readonly number[]) => from.length !== to.length || from.some((value, index) => Math.abs(value - to[index]!) >= 1);

/** The delay starts again, and no press going on can answer, not even once it is over. */
const disarmed = <B>(state: PressState<B>): PressState<B> => ({ ...state, armed: false, delay: state.delay + 1, press: null });

/** The state after `event`; `allowed` only for a click that is a deliberate press, and then never again for the request. */
export function step<B>(before: PressState<B>, seen: Seen, event: AnswerEvent<B>): { readonly state: PressState<B>; readonly allowed: boolean } {
  const moves = moved(before.place, seen.place);
  let state = moves || seen.held !== before.held ? disarmed({ ...before, place: moves ? seen.place : before.place, held: seen.held }) : before;
  // (The press going on stays: let go after a long hold, it still answers.)
  const kept = [...state.down].filter(([, heard]) => seen.now - heard < KEY_FORGOTTEN_MS);
  if (kept.length < state.down.size) state = { ...state, down: new Map(kept) };
  if ('trusted' in event && !event.trusted) return { state, allowed: false };
  return event.type === 'click' ? click(state, event) : { state: next(state, seen.now, event), allowed: false };
}

function next<B>(state: PressState<B>, now: number, event: Exclude<AnswerEvent<B>, { type: 'click' }>): PressState<B> {
  const { down, press } = state;
  /** `input` goes down: a press if it is one, on an answer, with nothing else down; whatever it is, it ends the one going on. */
  const goesDown = (input: Input, heard: number, by: Press<B>['by'] | null, on: B | null): PressState<B> => {
    // (Down already: its last release was never seen.)
    const alone = [...down.keys()].every((other) => other === input);
    return { ...state, down: new Map(down).set(input, heard), press: by !== null && on !== null && alone && state.armed ? { input, by, on, up: false } : null };
  };
  /** `input` is up: its own press may click if it was let go where it began; nobody else's may, as this one was down with it. */
  const comesUp = (input: Input, on: B | null): PressState<B> => {
    const rest = new Map(down);
    rest.delete(input);
    return { ...state, down: rest, press: press !== null && press.input === input && press.on === on ? { ...press, up: true } : null };
  };
  if ((event.type === 'keydown' || event.type === 'keyup') && MODIFIERS.has(event.key)) return state;
  switch (event.type) {
    case 'look':
      return state;
    case 'restart':
      // A release may have gone to the page or another window meanwhile. A key still down tells of itself again.
      return disarmed({ ...state, down: new Map() });
    case 'returned':
      return disarmed({ ...state, answered: false });
    case 'denied':
      return { ...state, answered: true, press: null };
    case 'blur':
    case 'other-button':
      return { ...state, press: null };
    case 'delay-over':
      return event.delay === state.delay && !state.held ? { ...state, armed: true } : state;
    case 'pointerdown':
      // (A pointer says nothing while it is held still, so it is never forgotten for that.)
      return goesDown(pointerInput(event.id), Infinity, event.primary ? 'pointer' : null, event.on);
    case 'pointerup':
      return comesUp(pointerInput(event.id), event.on);
    case 'pointercancel':
      // (A finger's capture is lost after it is up, before its click.)
      return down.has(pointerInput(event.id)) ? comesUp(pointerInput(event.id), null) : state;
    case 'keydown':
      // A repeat never begins a press. It goes on with its own, or tells of a key that was down unknown to us.
      if (event.repeat) return { ...state, down: new Map(down).set(event.code, now), press: down.has(event.code) || press?.input === event.code ? press : null };
      return goesDown(event.code, now, event.key === 'Enter' || event.key === ' ' ? event.key : null, event.on);
    case 'keyup':
      return { ...comesUp(event.code, event.on), keyUp: true };
    case 'key-over':
      return { ...state, keyUp: false, press: press?.up === true && press.by !== 'pointer' ? null : press };
    case 'focus':
      return press === null || press.on === event.on ? state : { ...state, press: null };
  }
}

function click<B>(state: PressState<B>, event: Extract<PressEvent<B>, { type: 'click' }>): { state: PressState<B>; allowed: boolean } {
  const { press, down } = state;
  /** Its key was forgotten, down for all we know: it stands in no other's way. */
  const forgotten = press !== null && !press.up && !down.has(press.input);
  const whole =
    event.pointer !== null
      ? press?.input === pointerInput(event.pointer) && press.up && press.on === event.on && event.count === 1
      : press !== null && !forgotten
        ? // Enter clicks when it goes down, Space when it comes up.
          press.by !== 'pointer' && press.on === event.on && press.up === (press.by === ' ')
        : // No press: an assistive technology's activation, unless something is down or a key was just let go.
          down.size === 0 && !state.keyUp;
  if (state.answered) return { state, allowed: false };
  return whole && state.armed ? { state: { ...state, answered: true, press: null }, allowed: true } : { state: disarmed(state), allowed: false };
}
