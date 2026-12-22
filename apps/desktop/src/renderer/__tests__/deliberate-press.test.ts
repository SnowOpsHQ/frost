// Spec: specs/agent-panel.feature.md ("What counts as a deliberate press")
// Acceptance: specs/agent-panel.feature.md (Components: press-traces, press-delay, press-scripts)
import { describe, expect, test } from 'vitest';
import { firstState, step, type AnswerEvent, type PressEvent, type PressState, type Seen } from '../deliberate-press';

type Answer = 'once' | 'always';
type Place = Answer | null;
const PLACES: readonly Place[] = ['once', 'always', null];

/** One thing that happened, in the order it did. Everything a person or a browser did, and what became of the card. */
type Event = PressEvent<Answer> | { type: 'delay ends' } | { type: 'moves' | 'window focus' | 'covered and back' | 'replaced' | 'denied' | 'not taken' };
/** What comes in one task of the page: nothing else runs in the middle of it. */
type Task = readonly Event[];

/** The machine's word on a trace: which of its events gave an Allow. */
function played(trace: readonly Task[]): boolean[] {
  let seen: Seen = { place: [100, 0, 0, 10, 500], held: false };
  let state: PressState<Answer> = firstState(seen);
  const send = (event: AnswerEvent<Answer>): boolean => {
    const result = step(state, seen, event);
    state = result.state;
    return result.allowed;
  };
  const play = (event: Event): boolean => {
    switch (event.type) {
      case 'delay ends':
        return send({ type: 'delay-over', delay: state.delay });
      case 'moves':
        // (Nothing tells of it: the next event finds it out.)
        seen = { ...seen, place: seen.place.map((value) => value + 47) };
        return false;
      case 'window focus':
        return send({ type: 'restart' });
      case 'covered and back':
        seen = { ...seen, held: true };
        send({ type: 'look' });
        seen = { ...seen, held: false };
        return send({ type: 'look' });
      case 'replaced':
        state = firstState(seen);
        return false;
      case 'denied':
        return send({ type: 'denied' });
      case 'not taken':
        return send({ type: 'returned' });
      default:
        return send(event);
    }
  };
  return trace.flatMap((task) => {
    const allowed = task.map(play);
    send({ type: 'task-over' });
    return allowed;
  });
}

/**
 * The rule's word on it, from the trace alone: for each click, what the spec asks of the events before it, looked up in
 * them. It keeps nothing but which clicks it allowed.
 */
function ruled(trace: readonly Task[]): boolean[] {
  const events = trace.flat();
  const taskOf = trace.flatMap((task, index) => task.map(() => index));
  const allowed: boolean[] = [];
  /** The last event before `at` (and not before `from`) that is so, or -1. */
  const last = (at: number, so: (event: Event, index: number) => boolean, from = 0): number => {
    for (let index = at - 1; index >= from; index -= 1) if (so(events[index]!, index)) return index;
    return -1;
  };
  /** What starts the delay again: a click that is refused does too. */
  const starts = (event: Event, index: number) => ['moves', 'window focus', 'covered and back', 'replaced', 'not taken'].includes(event.type) || (event.type === 'click' && !allowed[index]);
  const armedAt = (at: number) => last(at, (event) => event.type === 'delay ends') > last(at, starts);
  /** Begun at `from` while armed, with nothing since that starts the delay again. */
  const stands = (from: number, at: number) => from !== -1 && armedAt(from) && last(at, starts, from) === -1;
  /** Focus left `on` meanwhile. */
  const left = (from: number, at: number, on: Answer) => last(at, (event) => event.type === 'focus' && event.on !== on, from) !== -1;

  events.forEach((click, at) => {
    const whole = (): boolean => {
      if (click.type !== 'click' || !armedAt(at)) return false;
      const { on, pointer, count } = click;
      // At most one Allow for a request, and none once it is denied; not taken, it waits again.
      const since = last(at, (event) => event.type === 'replaced' || event.type === 'not taken') + 1;
      if (last(at, (event, index) => event.type === 'denied' || allowed[index] === true, since) !== -1) return false;
      if (pointer !== null) {
        // The main button down on it while armed, the same pointer let go on it, and its single click.
        const up = last(at, (event) => event.type === 'pointerup' && event.id === pointer);
        const down = last(up, (event) => event.type === 'pointerdown' && event.id === pointer);
        const [pressed, released] = [events[down], events[up]];
        if (pressed?.type !== 'pointerdown' || released?.type !== 'pointerup') return false;
        const again = last(at, (event) => event.type === 'pointerdown' && event.id === pointer, up) !== -1;
        const cancelled = last(up, (event) => event.type === 'pointercancel' && event.id === pointer, down) !== -1;
        return pressed.primary && pressed.on === on && released.on === on && !again && !cancelled && count === 1 && stands(down, at);
      }
      // The Enter down or the Space up of the same task, if there is one.
      const cause = last(at, (event) => (event.type === 'keydown' && event.key === 'Enter') || (event.type === 'keyup' && event.key === ' ') || (event.type === 'keypress' && event.key === 'Enter'), taskOf.indexOf(taskOf[at]!));
      const key = events[cause];
      if (key === undefined) return true;
      const from = key.type === 'keypress' ? last(cause, (event) => event.type === 'keydown' && event.key === 'Enter', taskOf.indexOf(taskOf[at]!)) : key.type === 'keydown' ? cause : last(cause, (event) => event.type === 'keydown' && event.key === ' ' && !event.repeat);
      const begun = events[from];
      if (begun?.type !== 'keydown' || begun.repeat || begun.on !== on || left(from, at, on) || !stands(from, at)) return false;
      // Space is let go once, on it.
      return key.type !== 'keyup' || (key.on === on && last(cause, (event) => event.type === 'keyup' && event.key === ' ', from) === -1);
    };
    allowed.push(whole());
  });
  return allowed;
}

/** What one hand, finger, key or tool does, a task at a time, and its name. */
interface Doing {
  readonly name: string;
  readonly tasks: readonly Task[];
}
const T = { trusted: true } as const;
const down = (id: number, on: Place, primary = true): Event => ({ ...T, type: 'pointerdown', id, on, primary });
const up = (id: number, on: Place): Event => ({ ...T, type: 'pointerup', id, on });
const cancel = (id: number): Event => ({ ...T, type: 'pointercancel', id });
const focus = (on: Place): Event => ({ ...T, type: 'focus', on });
const click = (on: Place, pointer: number | null, count = pointer === null ? 0 : 1): Event[] => (on === null ? [] : [{ ...T, type: 'click', on, pointer, count }]);
const key = (type: 'keydown' | 'keypress' | 'keyup', name: 'Enter' | ' ', on: Place, repeat = false): Event => ({ ...T, type, key: name, on, repeat });

/** In the browser's own order (measured in Electron). `to`: where it is let go. */
const mouse = (on: Place, to: Place, count = 1): Task[] => [[down(1, on), focus(on)], [up(1, to), ...click(on === to ? on : null, 1, count)]];
const finger = (id: number, on: Place, to: Place): Task[] => [[down(id, on)], [up(id, to), cancel(id)], [focus(to), ...click(on === to ? on : null, id)]];
const enter = (on: Place, repeat = false): Task => [focus(on), key('keydown', 'Enter', on, repeat), key('keypress', 'Enter', on, repeat), ...click(on, null)];
const enterUp = (on: Place): Task => [key('keyup', 'Enter', on)];
const spaceDown = (on: Place, repeat = false): Task => [focus(on), key('keydown', ' ', on, repeat), key('keypress', ' ', on, repeat)];
const spaceUp = (on: Place): Task => [focus(on), key('keyup', ' ', on), ...click(on, null)];

const DOINGS: readonly Doing[] = [
  ...PLACES.flatMap((on) => PLACES.map((to) => ({ name: `mouse ${on} to ${to}`, tasks: mouse(on, to) }))),
  { name: 'mouse, a double click', tasks: [...mouse('once', 'once'), ...mouse('once', 'once', 2)] },
  { name: 'mouse, never let go', tasks: [[down(1, 'once'), focus('once')]] },
  { name: 'mouse, cancelled', tasks: [[down(1, 'once'), focus('once')], [cancel(1)], [up(1, 'once'), ...click('once', 1)]] },
  { name: 'mouse, another button down in it', tasks: [[down(1, 'once'), focus('once')], [cancel(1)], [cancel(1)], [up(1, 'once'), ...click('once', 1)]] },
  { name: 'mouse, right button', tasks: [[down(1, 'once', false), focus('once')], [up(1, 'once'), ...click('once', 1)]] },
  { name: "mouse, a label's click", tasks: [click('once', 1)] },
  { name: 'mouse, a click with no release seen', tasks: [[down(1, 'once'), focus('once')], click('once', 1)] },
  { name: 'mouse, its click on the other', tasks: [[down(1, 'once'), focus('once')], [up(1, 'once'), ...click('always', 1)]] },
  ...PLACES.map((to) => ({ name: `finger once to ${to}`, tasks: finger(7, 'once', to) })),
  { name: 'finger off them', tasks: finger(7, null, null) },
  { name: 'finger, never let go', tasks: [[down(7, 'once')]] },
  { name: 'finger, its click never comes', tasks: finger(7, 'once', 'once').slice(0, 2) },
  { name: 'finger that scrolls', tasks: [[down(7, 'once')], [cancel(7)], [cancel(7)]] },
  { name: 'finger, its capture lost, clicks all the same', tasks: [[down(7, 'once')], [cancel(7)], [up(7, 'once')], click('once', 7)] },
  { name: 'a second finger', tasks: finger(8, 'once', 'once') },
  { name: 'a second finger, on the other', tasks: finger(9, 'always', 'always') },
  ...PLACES.map((on) => ({ name: `Enter on ${on}`, tasks: [enter(on), enterUp(on)] })),
  { name: 'Enter, held', tasks: [enter('once'), enter('once', true), enterUp('once')] },
  { name: 'Enter with no click, then repeats', tasks: [[focus('once'), key('keydown', 'Enter', 'once')], enter('once', true), enterUp('once')] },
  { name: 'Enter with no click, never let go', tasks: [[focus('once'), key('keydown', 'Enter', 'once')]] },
  { name: 'Enter from elsewhere, repeating on it', tasks: [enter(null), enter('once', true), enterUp('once')] },
  { name: 'Enter down since before', tasks: [enter('once', true), enter('once', true)] },
  { name: 'Enter, its click in a later task', tasks: [[focus('once'), key('keydown', 'Enter', 'once')], [key('keypress', 'Enter', 'once'), ...click('once', null)]] },
  { name: 'Enter that moves focus to the other', tasks: [[focus('once'), key('keydown', 'Enter', 'once'), focus('always'), key('keypress', 'Enter', 'always'), ...click('always', null)]] },
  { name: 'Enter, focus gone and back before its click', tasks: [[focus('once'), key('keydown', 'Enter', 'once'), focus(null), focus('once'), key('keypress', 'Enter', 'once'), ...click('once', null)]] },
  { name: 'Enter, its click on the other', tasks: [[focus('once'), key('keydown', 'Enter', 'once'), key('keypress', 'Enter', 'once'), ...click('always', null)]] },
  ...PLACES.flatMap((on) => PLACES.map((to) => ({ name: `Space ${on} to ${to}`, tasks: [spaceDown(on), spaceUp(to)] }))),
  { name: 'Space, held', tasks: [spaceDown('once'), spaceDown('once', true), spaceUp('once')] },
  { name: 'Space, focus gone and back', tasks: [spaceDown('once'), [focus('always')], spaceUp('once')] },
  { name: 'Space, let go off it, clicks it all the same', tasks: [spaceDown('once'), [key('keyup', ' ', null), ...click('once', null)]] },
  { name: 'Space, never let go', tasks: [spaceDown('once')] },
  { name: 'Space down since before', tasks: [spaceDown('once', true), spaceUp('once')] },
  { name: 'Space with no click', tasks: [spaceDown('once'), [key('keyup', ' ', 'once')]] },
  { name: 'assistive', tasks: [click('once', null)] },
  { name: 'assistive, on the other', tasks: [click('always', null)] },
  { name: 'nothing', tasks: [] },
];
/** A press of every kind that is whole by itself, by a new finger. */
const FRESH: readonly Doing[] = [
  { name: 'mouse', tasks: mouse('always', 'always') },
  { name: 'finger', tasks: finger(20, 'always', 'always') },
  { name: 'Enter', tasks: [enter('always')] },
  { name: 'Space', tasks: [spaceDown('always'), spaceUp('always')] },
  { name: 'assistive', tasks: [click('always', null)] },
];
const INCIDENTS = ['moves', 'window focus', 'covered and back', 'replaced', 'denied', 'not taken'] as const;

const idsOf = ({ tasks }: Doing) => tasks.flat().flatMap((event) => ('id' in event ? [event.id] : []));
/** Every order of two presses' tasks; one pointer's two only one after the other, as it is down once at a time. */
const ordersOf = (one: Doing, two: Doing): Task[][] =>
  idsOf(one).some((id) => idsOf(two).includes(id)) ? [[...one.tasks, ...two.tasks], [...two.tasks, ...one.tasks]] : orders(one.tasks, two.tasks);
const orders = (one: readonly Task[], two: readonly Task[]): Task[][] =>
  one.length === 0 || two.length === 0 ? [[...one, ...two]] : [...orders(one.slice(1), two).map((rest) => [one[0]!, ...rest]), ...orders(one, two.slice(1)).map((rest) => [two[0]!, ...rest])];
const ENDS: Task = [{ type: 'delay ends' }];
/** The delay ends before every task: as soon as it can. */
const always = (tasks: readonly Task[]) => tasks.flatMap((task) => [ENDS, task]);

describe('press-traces', () => {
  /** The machine and the rule agree on every event of it, and a fresh press after it is allowed at once. */
  function check(trace: readonly Task[], fresh: Doing, name: () => string, wrong: string[]): number {
    const whole = [...trace, ENDS, ...fresh.tasks];
    const [machine, rule] = [played(whole), ruled(whole)];
    const events = trace.flat();
    const answered = events.reduce((is, event, at) => (event.type === 'replaced' || event.type === 'not taken' ? false : is || event.type === 'denied' || rule[at] === true), false);
    const after = machine.slice(events.length).filter(Boolean).length;
    if (wrong.length < 5 && (machine.some((is, at) => is !== rule[at]) || after !== (answered ? 0 : 1)))
      wrong.push(`${name()} | then ${fresh.name}: ${after} | ${whole.flat().map((event, at) => `${event.type}${'on' in event ? ` ${event.on}` : ''}${machine[at] ? ' ALLOWED' : ''}${rule[at] ? ' (RULE)' : ''}`).join(', ')}`);
    return machine.slice(0, events.length).filter(Boolean).length;
  }

  // (In parts, by one of the presses, for a failure that says where.)
  const kinds = ['mouse', 'finger', 'Enter', 'Space'] as const;
  test.each([...kinds, 'the rest'] as const)('%s, with every other', (kind) => {
    const wrong: string[] = [];
    let cases = 0;
    let allowed = 0;
    const run = (trace: readonly Task[], name: () => string) => {
      allowed += check(trace, FRESH[cases % FRESH.length]!, name, wrong);
      cases += 1;
    };
    DOINGS.forEach((one, index) => {
      if ((kinds.find((each) => one.name.includes(each)) ?? 'the rest') !== kind) return;
      for (const two of DOINGS.slice(index))
        for (const tasks of ordersOf(one, two)) {
          const name = (how: string) => () => `${one.name} + ${two.name}, ${how}`;
          run(always(tasks), name('armed whenever it can be'));
          for (let at = 0; at <= tasks.length; at += 1) {
            const [before, after] = [tasks.slice(0, at), tasks.slice(at)];
            run([...before, ENDS, ...after], name(`armed at ${at}`));
            for (const type of INCIDENTS) run([...always(before), [{ type }], ...always(after)], name(`${type} at ${at}`));
          }
        }
    });
    expect(wrong).toEqual([]);
    expect(allowed).toBeGreaterThan(0);
  }, 60_000);

  test('every incident twice, during one press', () => {
    const wrong: string[] = [];
    for (const one of DOINGS)
      for (let at = 0; at <= one.tasks.length; at += 1)
        for (let to = at; to <= one.tasks.length; to += 1)
          for (const first of INCIDENTS)
            for (const second of INCIDENTS)
              for (const fresh of FRESH)
                check([...always(one.tasks.slice(0, at)), [{ type: first }], ...always(one.tasks.slice(at, to)), [{ type: second }], ...always(one.tasks.slice(to))], fresh, () => `${one.name}, ${first} at ${at}, ${second} at ${to}`, wrong);
    expect(wrong).toEqual([]);
  });

  test('the rule itself, on traces read by hand', () => {
    const count = (...trace: Task[]) => ruled(trace).filter(Boolean).length;
    expect(count(ENDS, ...mouse('once', 'once'))).toBe(1);
    expect(count(...mouse('once', 'once'))).toBe(0);
    expect(count(mouse('once', 'once')[0]!, ENDS, mouse('once', 'once')[1]!)).toBe(0);
    expect(count(ENDS, ...finger(7, 'once', 'once'))).toBe(1);
    expect(count(ENDS, ...mouse('once', 'always'))).toBe(0);
    expect(count(ENDS, spaceDown(null), ...mouse('once', 'once'))).toBe(1);
    expect(count(ENDS, enter('once'), enter('once', true))).toBe(1);
    expect(count(ENDS, [key('keydown', 'Enter', 'once')], enter('once', true))).toBe(0);
    expect(count(ENDS, spaceDown('once'), spaceUp('once'))).toBe(1);
    expect(count(ENDS, spaceDown('once'), [{ type: 'replaced' }], ENDS, spaceUp('once'))).toBe(0);
    expect(count(ENDS, click('once', null))).toBe(1);
    expect(count(ENDS, click('once', null), ENDS, click('once', null))).toBe(1);
  });
});

test('press-delay', () => {
  const seen: Seen = { place: [100, 0, 0, 10, 500], held: false };
  const at = (index: number, by: number): Seen => ({ ...seen, place: seen.place.map((value, each) => (each === index ? value + by : value)) });
  const armed = step(firstState<Answer>(seen), seen, { type: 'delay-over', delay: 1 }).state;
  expect(armed.armed).toBe(true);
  // Under 1px is no move, and small ones add up; the scale, the window, a size and a position are all moves.
  expect(step(armed, at(4, 0.5), { type: 'look' }).state).toBe(armed);
  expect(step(step(armed, at(4, 0.5), { type: 'look' }).state, at(4, 1), { type: 'look' }).state.armed).toBe(false);
  for (const index of seen.place.keys()) expect(step(armed, at(index, 25), { type: 'look' }).state.armed, `${index}`).toBe(false);
  // An earlier delay's end arms nothing; nor does any while they are held.
  const again = step(armed, seen, { type: 'restart' }).state;
  expect(step(again, seen, { type: 'delay-over', delay: armed.delay }).state.armed).toBe(false);
  expect(step(again, seen, { type: 'delay-over', delay: again.delay }).state.armed).toBe(true);
  const held = { ...seen, held: true };
  const covered = step(armed, held, { type: 'look' }).state;
  expect(step(covered, held, { type: 'delay-over', delay: covered.delay }).state.armed).toBe(false);
  // Uncovered, the whole delay runs.
  expect(step(covered, seen, { type: 'look' }).state.delay).toBeGreaterThan(covered.delay);
  // Held with nothing told, it is found out at the click.
  expect(step(armed, held, { ...T, type: 'click', on: 'once', pointer: null, count: 0 }).allowed).toBe(false);
});

test('press-scripts', () => {
  // A script's event, any of them, at any point of a press: nothing changes.
  const seen: Seen = { place: [0], held: false };
  for (const { name, tasks } of [...DOINGS, ...FRESH]) {
    let state = step(firstState<Answer>(seen), seen, { type: 'delay-over', delay: 1 }).state;
    for (const event of tasks.flat() as PressEvent<Answer>[]) {
      expect(step(state, seen, { ...event, trusted: false }), name).toEqual({ state, allowed: false });
      state = step(state, seen, event).state;
    }
  }
});
