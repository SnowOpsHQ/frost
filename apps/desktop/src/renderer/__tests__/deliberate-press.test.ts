// Spec: specs/agent-panel.feature.md ("What counts as a deliberate press")
// Acceptance: specs/agent-panel.feature.md (Components: press-interleavings, press-table, press-answers-once, press-recovers)
import { describe, expect, test } from 'vitest';
import { firstState, KEY_FORGOTTEN_MS, step, type AnswerEvent, type PressState, type Seen } from '../deliberate-press';

type Answer = 'once' | 'always';
const other = (answer: Answer): Answer => (answer === 'once' ? 'always' : 'once');

/** A card, an event at a time: what is true of it, and every answer it allowed. */
class Card {
  seen: Seen = { place: [100, 0, 0, 10, 500], held: false, now: 0 };
  state: PressState<Answer> = firstState(this.seen);
  readonly allowed: Answer[] = [];
  send(event: AnswerEvent<Answer>): void {
    const result = step(this.state, this.seen, event);
    this.state = result.state;
    if (result.allowed && event.type === 'click') this.allowed.push(event.on);
  }
  /** The delay that runs now ends. */
  arm(): void {
    this.send({ type: 'delay-over', delay: this.state.delay });
  }
  move(index: number, by: number): void {
    this.seen = { ...this.seen, place: this.seen.place.map((value, at) => (at === index ? value + by : value)) };
  }
  wait(ms: number): void {
    this.seen = { ...this.seen, now: this.seen.now + ms };
  }
  hold(held: boolean): void {
    this.seen = { ...this.seen, held };
    this.send({ type: 'look' });
  }
}

const WAYS = ['pointer', 'touch', 'Enter', 'Space', 'assistive'] as const;
type Way = (typeof WAYS)[number];
const ID = { pointer: 1, touch: 7 } as const;
const isPointer = (way: Way): way is 'pointer' | 'touch' => way === 'pointer' || way === 'touch';
const ENTER = { code: 'Enter', key: 'Enter' };
const SPACE = { code: 'Space', key: ' ' };
const KEY_A = { code: 'KeyA', key: 'a' };
const keyOf = (way: Way) => (way === 'Enter' ? ENTER : SPACE);

const down = (card: Card, way: Way, on: Answer | null, options: { primary?: boolean; repeat?: boolean } = {}): void => {
  if (isPointer(way)) card.send({ type: 'pointerdown', trusted: true, id: ID[way], on, primary: options.primary ?? true });
  else if (way !== 'assistive') card.send({ type: 'keydown', trusted: true, ...keyOf(way), on, repeat: options.repeat ?? false });
  // (An assistive activation is its click alone.)
};
const click = (card: Card, way: Way, on: Answer, count = 1): void => card.send({ type: 'click', trusted: true, on, pointer: isPointer(way) ? ID[way] : null, count: isPointer(way) ? count : 0 });
/** The release and its click, in the browser's own order for each way (measured in Electron). */
const up = (card: Card, way: Way, on: Answer | null, count = 1): void => {
  if (isPointer(way)) {
    card.send({ type: 'pointerup', trusted: true, id: ID[way], on });
    if (way === 'touch') card.send({ type: 'pointercancel', trusted: true, id: ID.touch });
    if (on !== null) card.send({ type: 'focus', trusted: true, on });
  }
  if (way === 'Space') card.send({ type: 'keyup', trusted: true, ...SPACE, on });
  if (on !== null) click(card, way, on, count);
  if (way === 'Space') card.send({ type: 'key-over' });
  if (way === 'Enter') card.send({ type: 'keyup', trusted: true, ...ENTER, on });
};

/** How a press starts. `good`: the answer it begins on, armed, by the button that presses; else null. */
const STARTS: { name: string; good: Answer | null; ways?: readonly Way[]; run: (card: Card, way: Way) => void }[] = [
  { name: 'on it, armed', good: 'once', run: (card, way) => (card.arm(), down(card, way, 'once')) },
  { name: 'on it, before it armed', good: null, ways: ['pointer', 'touch', 'Enter', 'Space'], run: (card, way) => (down(card, way, 'once'), card.arm()) },
  { name: 'on the other Allow', good: 'always', ways: ['pointer', 'touch', 'Enter', 'Space'], run: (card, way) => (card.arm(), down(card, way, 'always')) },
  { name: 'outside', good: null, ways: ['pointer', 'touch', 'Enter', 'Space'], run: (card, way) => (card.arm(), down(card, way, null)) },
  { name: 'unseen', good: null, ways: ['pointer', 'touch'], run: (card) => card.arm() },
  { name: 'right or middle button', good: null, ways: ['pointer'], run: (card, way) => (card.arm(), down(card, way, 'once', { primary: false })) },
  { name: 'as a repeat', good: null, ways: ['Enter', 'Space'], run: (card, way) => (card.arm(), down(card, way, 'once', { repeat: true })) },
];

/** What happens during it. `fine`: it leaves the press able to answer. `again`: and the answers can arm again after it. */
const DURING: { name: string; fine: boolean | readonly Way[]; again: boolean; run: (card: Card, way: Way) => void }[] = [
  { name: 'nothing', fine: true, again: true, run: () => undefined },
  { name: 'the card scrolls (under 1px)', fine: true, again: true, run: (card) => card.move(4, 0.5) },
  { name: 'moves', fine: false, again: true, run: (card) => card.move(4, 47) },
  { name: 'moves and comes back', fine: false, again: true, run: (card) => (card.move(4, 47), card.send({ type: 'look' }), card.move(4, -47)) },
  { name: 'resizes', fine: false, again: true, run: (card) => card.move(3, 20) },
  { name: 'display scale', fine: false, again: true, run: (card) => card.move(0, 25) },
  { name: 'window moves', fine: false, again: true, run: (card) => card.move(1, 40) },
  { name: 'window blur', fine: ['assistive'], again: true, run: (card) => card.send({ type: 'blur' }) },
  { name: 'window blur and focus', fine: false, again: true, run: (card) => (card.send({ type: 'blur' }), card.send({ type: 'restart' })) },
  { name: 'covered', fine: false, again: false, run: (card) => card.hold(true) },
  { name: 'covered and back', fine: false, again: true, run: (card) => (card.hold(true), card.hold(false)) },
  { name: 'room lost, unheard', fine: false, again: false, run: (card) => (card.seen = { ...card.seen, held: true }) },
  { name: 'room lost and back', fine: false, again: true, run: (card) => (card.hold(true), card.hold(false)) },
  { name: 'request replaced', fine: false, again: true, run: (card) => (card.state = firstState(card.seen)) },
  { name: 'focus to the other Allow, or stays on it', fine: ['assistive'], again: true, run: (card) => card.send({ type: 'focus', trusted: true, on: 'always' }) },
  { name: 'focus leaves', fine: ['assistive'], again: true, run: (card) => card.send({ type: 'focus', trusted: true, on: null }) },
  { name: 'second pointer', fine: false, again: true, run: (card) => card.send({ type: 'pointerdown', trusted: true, id: 9, on: null, primary: true }) },
  { name: "the mouse's other button", fine: ['assistive'], again: true, run: (card) => card.send({ type: 'other-button', trusted: true }) },
  { name: 'another key', fine: false, again: true, run: (card) => card.send({ type: 'keydown', trusted: true, ...KEY_A, on: null, repeat: false }) },
  { name: 'a key held since before, unseen', fine: false, again: true, run: (card) => card.send({ type: 'keydown', trusted: true, ...KEY_A, on: null, repeat: true }) },
  { name: 'a modifier', fine: true, again: true, run: (card) => {
    card.send({ type: 'keydown', trusted: true, code: 'CapsLock', key: 'CapsLock', on: null, repeat: false });
    card.send({ type: 'keydown', trusted: true, code: 'ShiftLeft', key: 'Shift', on: null, repeat: false });
    card.send({ type: 'keyup', trusted: true, code: 'ShiftLeft', key: 'Shift', on: null });
  } },
  { name: 'a script presses it', fine: true, again: true, run: (card) => {
    card.send({ type: 'pointerdown', trusted: false, id: 1, on: 'always', primary: true });
    card.send({ type: 'keydown', trusted: false, ...ENTER, on: 'always', repeat: false });
    card.send({ type: 'click', trusted: false, on: 'always', pointer: 1, count: 1 });
    card.send({ type: 'click', trusted: false, on: 'always', pointer: null, count: 0 });
  } },
  { name: 'denied', fine: false, again: false, run: (card) => card.send({ type: 'denied' }) },
  { name: 'an answer comes back not taken', fine: false, again: true, run: (card) => (card.send({ type: 'denied' }), card.send({ type: 'returned' })) },
];

/** How it ends. `good`: the answer it ends on, once; else null. */
const ENDS: { name: string; good: Answer | null; ways?: readonly Way[]; run: (card: Card, way: Way) => void }[] = [
  { name: 'on it', good: 'once', run: (card, way) => up(card, way, 'once') },
  { name: 'on it, a double click', good: null, ways: ['pointer', 'touch'], run: (card, way) => up(card, way, 'once', 2) },
  { name: 'on the other Allow', good: 'always', ways: ['pointer', 'touch', 'Enter', 'Space'], run: (card, way) => up(card, way, 'always') },
  // Followed by a click all the same: no browser sends one, and it must find nothing to use.
  { name: 'outside', good: null, ways: ['pointer', 'touch', 'Space'], run: (card, way) => {
    if (isPointer(way)) card.send({ type: 'pointerup', trusted: true, id: ID[way], on: null });
    else card.send({ type: 'keyup', trusted: true, ...SPACE, on: null });
    click(card, way, 'once');
  } },
  { name: 'cancelled', good: null, ways: ['pointer', 'touch'], run: (card, way) => (isPointer(way) && card.send({ type: 'pointercancel', trusted: true, id: ID[way] }), click(card, way, 'once')) },
];
const covers = (row: { ways?: readonly Way[] }, way: Way) => row.ways?.includes(way) ?? true;

describe('press-table', () => {
  for (const way of WAYS)
    test(way, () => {
      let rows = 0;
      let allowed = 0;
      for (const start of STARTS.filter((row) => covers(row, way)))
        for (const during of DURING)
          for (const rearmed of [false, true])
            for (const end of ENDS.filter((row) => covers(row, way))) {
              const name = `${way} | ${start.name} | ${during.name}${rearmed ? ', armed again' : ''} | ${end.name}`;
              const card = new Card();
              start.run(card, way);
              during.run(card, way);
              if (rearmed) {
                card.send({ type: 'look' });
                // Held down all the while, a key says so again.
                if (way === 'Enter') down(card, way, 'once', { repeat: true });
                card.arm();
              }
              end.run(card, way);
              const fine = typeof during.fine === 'boolean' ? during.fine : during.fine.includes(way) || (during.name.startsWith('focus to the other') && start.good === 'always');
              // An assistive activation is all in its click: once the answers have armed again, it is a new one.
              const whole = way === 'assistive' ? fine || (rearmed && during.again && !['second pointer', 'another key', 'a key held since before, unseen'].includes(during.name)) : fine && start.good !== null && start.good === end.good;
              const answer = whole ? [way === 'assistive' ? 'once' : start.good] : [];
              expect(card.allowed, name).toEqual(answer);
              rows += 1;
              allowed += card.allowed.length;

              // Whatever came of it, nothing more is allowed once it answered, and nothing is stuck if it didn't:
              // let go of, armed again, a press of every way answers.
              if (!during.again) continue;
              card.send({ type: 'pointercancel', trusted: true, id: 9 });
              for (const key of [ENTER, SPACE, KEY_A]) card.send({ type: 'keyup', trusted: true, ...key, on: null });
              card.send({ type: 'key-over' });
              card.arm();
              down(card, way, 'always');
              up(card, way, 'always');
              expect(card.allowed, `${name}, then a new press`).toEqual(whole ? answer : ['always']);
            }
      expect(rows).toBeGreaterThan(40);
      expect(allowed).toBeGreaterThan(0);
    });
});

test('press-answers-once', () => {
  for (const first of WAYS)
    for (const second of WAYS) {
      const card = new Card();
      card.arm();
      down(card, first, 'once');
      up(card, first, 'once');
      // A double click's second, an Enter held down, the other Allow button, any other way: at once, and after a while.
      for (let more = 0; more < 3; more += 1) {
        down(card, second, more === 1 ? other('once') : 'once', { repeat: more === 2 });
        up(card, second, more === 1 ? other('once') : 'once', more === 0 ? 2 : 1);
        card.send({ type: 'restart' });
        card.arm();
      }
      expect(card.allowed, `${first}, then ${second}`).toEqual(['once']);
    }
});

test('press-recovers', () => {
  // A release that never came (a menu of the system's took it) doesn't hold the card for good. The window has focus
  // again, or: the mouse moves with no button down, and a key that says nothing more is forgotten.
  for (const lost of ['pointer', 'touch', 'Enter', 'Space'] as const)
    for (const way of WAYS)
      for (const back of ['focus', 'by itself'] as const) {
        const card = new Card();
        down(card, lost, null);
        if (back === 'focus') card.send({ type: 'restart' });
        else if (isPointer(lost)) card.send({ type: 'pointercancel', trusted: true, id: ID[lost] });
        else card.wait(KEY_FORGOTTEN_MS);
        card.arm();
        down(card, way, 'once');
        up(card, way, 'once');
        expect(card.allowed, `${lost} lost, ${back}, then ${way}`).toEqual(['once']);
      }
  // Pressed again itself, it is a new press.
  for (const way of ['pointer', 'touch', 'Enter', 'Space'] as const) {
    const card = new Card();
    down(card, way, null);
    card.arm();
    down(card, way, 'once');
    up(card, way, 'once');
    expect(card.allowed, `${way} lost, then again`).toEqual(['once']);
  }
  // Forgotten too soon (its repeat is slow, or off), a key that is still down says so with its repeat or its release.
  for (const type of ['keydown', 'keyup'] as const)
    for (const way of ['pointer', 'touch', 'Space'] as const) {
      const card = new Card();
      card.arm();
      card.send({ type: 'keydown', trusted: true, ...KEY_A, on: null, repeat: false });
      card.wait(KEY_FORGOTTEN_MS);
      down(card, way, 'once');
      card.send({ type, trusted: true, ...KEY_A, on: null, repeat: true });
      up(card, way, 'once');
      expect(card.allowed, `${type}, during ${way}`).toEqual([]);
    }
  // Its own key is never forgotten, however long it is held.
  const long = new Card();
  long.arm();
  down(long, 'Space', 'once');
  long.wait(KEY_FORGOTTEN_MS * 10);
  up(long, 'Space', 'once');
  expect(long.allowed).toEqual(['once']);
  const slow = new Card();
  slow.arm();
  down(slow, 'Space', 'once');
  slow.wait(KEY_FORGOTTEN_MS);
  down(slow, 'Space', 'once', { repeat: true });
  up(slow, 'Space', 'once');
  expect(slow.allowed).toEqual(['once']);
  // Nor is a pointer, which says nothing while it is held still.
  const still = new Card();
  still.arm();
  down(still, 'pointer', null);
  still.wait(KEY_FORGOTTEN_MS * 10);
  down(still, 'Enter', 'once');
  up(still, 'Enter', 'once');
  expect(still.allowed).toEqual([]);
  // A key whose click never came (the page took it) leaves nothing behind.
  for (const key of [ENTER, SPACE]) {
    const card = new Card();
    card.arm();
    card.send({ type: 'keydown', trusted: true, ...key, on: 'once', repeat: false });
    card.send({ type: 'keyup', trusted: true, ...key, on: 'once' });
    card.send({ type: 'key-over' });
    click(card, 'assistive', 'once');
    expect(card.allowed, `${key.code}, no click`).toEqual(['once']);
  }
  // An earlier delay's end arms nothing.
  const card = new Card();
  const { delay } = card.state;
  card.send({ type: 'restart' });
  card.send({ type: 'delay-over', delay });
  expect(card.state.armed).toBe(false);
});

test('press-loose-ends', () => {
  const pointer = (type: 'pointerdown' | 'pointerup', id: number, on: Answer | null) => ({ type, trusted: true, id, on, primary: true }) as const;
  const clicked = (id: number, on: Answer) => ({ type: 'click', trusted: true, on, pointer: id, count: 1 }) as const;
  const rows: [string, AnswerEvent<Answer>[]][] = [
    ['a second pointer, whole, while the first is down', [pointer('pointerdown', 1, null), pointer('pointerdown', 9, 'once'), pointer('pointerup', 9, 'once'), clicked(9, 'once')]],
    ['a click while the pointer is still down (its other button is)', [pointer('pointerdown', 1, 'once'), clicked(1, 'once')]],
    ["another pointer's click", [pointer('pointerdown', 1, 'once'), pointer('pointerup', 1, 'once'), clicked(9, 'once')]],
    ["a press of one answer, the other's click", [pointer('pointerdown', 1, 'once'), pointer('pointerup', 1, 'once'), clicked(1, 'always')]],
  ];
  for (const [name, events] of rows) {
    const card = new Card();
    card.arm();
    for (const event of events) card.send(event);
    expect(card.allowed, name).toEqual([]);
    expect(card.state.armed, name).toBe(false);
  }
  // Held, no delay arms, whichever ends.
  const card = new Card();
  card.hold(true);
  card.arm();
  expect(card.state.armed).toBe(false);
});

/**
 * Two inputs, in every order their events can come in: what each does and where, and when the answers arm. What must
 * hold is worked out from what the person's hands do (`Hands`), not from a list of expected results.
 */
describe('press-interleavings', () => {
  type Place = Answer | null;
  const PLACES: readonly Place[] = ['once', 'always', null];
  const INPUTS = ['pointer', 'touch', 'Enter', 'NumpadEnter', 'Space', 'A', 'assistive'] as const;
  type Input = (typeof INPUTS)[number];
  const KEYS = { Enter: ENTER, NumpadEnter: { code: 'NumpadEnter', key: 'Enter' }, Space: SPACE, A: KEY_A } as const;

  /** What is really down, and which press may answer: begun on an answer, armed, alone, with nothing since against it. */
  class Hands {
    readonly card = new Card();
    readonly wrong: string[] = [];
    readonly down = new Set<Input>();
    focus: Place = null;
    good: { input: Input; on: Answer; delay: number; up: boolean } | null = null;
    denied = false;

    goesDown(input: Input, on: Place, begins: boolean): void {
      // (Down already: its last release was lost.)
      const alone = [...this.down].every((other) => other === input);
      this.down.add(input);
      const { armed, delay } = this.card.state;
      this.good = begins && alone && armed && on !== null && input !== 'A' ? { input, on, delay, up: false } : null;
    }
    /** Heard of for the first time, by its repeat or its release: it was down all along. */
    heard(input: Input): void {
      if (!this.down.has(input)) this.goesDown(input, null, false);
    }
    focuses(on: Place): void {
      if (this.good !== null && this.good.on !== on) this.good = null;
      this.focus = on;
      this.card.send({ type: 'focus', trusted: true, on });
    }
    /** A click, and what must come of it: an Allow if its press is good, and otherwise none. */
    clicks(input: Input, on: Answer): void {
      const { card, good } = this;
      const { armed, delay } = card.state;
      const whole = input === 'assistive' ? good === null && this.down.size === 0 : good !== null && good.input === input && good.on === on && good.delay === delay && (good.up || KEYS[input as 'A']?.key === ('Enter' as string));
      const expected = whole && armed && !this.denied && card.allowed.length === 0;
      const before = card.allowed.length;
      const pointer = input === 'pointer' || input === 'touch';
      card.send({ type: 'click', trusted: true, on, pointer: pointer ? ID[input] : null, count: pointer ? 1 : 0 });
      if (card.allowed.length - before !== (expected ? 1 : 0)) this.wrong.push(`${input}'s click ${expected ? 'refused' : 'allowed'}`);
      this.good = null;
    }
  }

  interface Doing {
    readonly name: string;
    readonly steps: readonly ((hands: Hands) => void)[];
    /** What is let go, or found to be, once the steps are over. */
    readonly after: (hands: Hands) => void;
  }
  const nothing = () => undefined;

  /** Everything one input does, wherever it does it. A click comes with its cause where the browser sends it in the same task. */
  function doings(input: Input): Doing[] {
    if (input === 'assistive') return (['once', 'always'] as const).map((on) => ({ name: `assistive on ${on}`, steps: [(hands) => hands.clicks(input, on)], after: nothing }));
    if (input === 'pointer' || input === 'touch') {
      const id = ID[input];
      const begin = (on: Place) => (hands: Hands) => {
        hands.goesDown(input, on, true);
        hands.card.send({ type: 'pointerdown', trusted: true, id, on, primary: true });
        if (input === 'pointer') hands.focuses(on);
      };
      const lost = (hands: Hands) => {
        hands.down.delete(input);
        hands.card.send({ type: 'pointercancel', trusted: true, id });
      };
      return PLACES.flatMap((on) => [
        ...PLACES.map((to): Doing => {
          const click = (hands: Hands) => {
            if (input === 'touch') hands.focuses(to);
            if (on !== null && on === to) hands.clicks(input, on);
          };
          const release = (hands: Hands) => {
            hands.down.delete(input);
            if (hands.good !== null) hands.good = hands.good.input === input && hands.good.on === to ? { ...hands.good, up: true } : null;
            hands.card.send({ type: 'pointerup', trusted: true, id, on: to });
            if (input === 'touch') hands.card.send({ type: 'pointercancel', trusted: true, id });
          };
          // A finger's click comes in a later task than its release.
          return { name: `${input} ${on} to ${to}`, steps: input === 'touch' ? [begin(on), release, click] : [begin(on), (hands) => (release(hands), click(hands))], after: nothing };
        }),
        { name: `${input} ${on}, its release lost`, steps: [begin(on)], after: lost },
      ]);
    }
    const key = KEYS[input];
    const enter = key.key === 'Enter';
    const press = (on: Place) => (hands: Hands) => {
      if (hands.focus !== on) hands.focuses(on);
      hands.goesDown(input, on, true);
      hands.card.send({ type: 'keydown', trusted: true, ...key, on, repeat: false });
      if (enter && on !== null) hands.clicks(input, on);
    };
    const repeat = (hands: Hands) => {
      hands.heard(input);
      hands.card.send({ type: 'keydown', trusted: true, ...key, on: hands.focus, repeat: true });
      if (enter && hands.focus !== null) hands.clicks(input, hands.focus);
    };
    const release = (hands: Hands) => {
      hands.heard(input);
      hands.down.delete(input);
      if (hands.good !== null) hands.good = hands.good.input === input && hands.good.on === hands.focus ? { ...hands.good, up: true } : null;
      hands.card.send({ type: 'keyup', trusted: true, ...key, on: hands.focus });
      // (Sent wherever it began: worse than any browser does.)
      if (input === 'Space' && hands.focus !== null) hands.clicks(input, hands.focus);
      hands.card.send({ type: 'key-over' });
    };
    const forgotten = (hands: Hands) => {
      hands.down.delete(input);
      hands.card.wait(KEY_FORGOTTEN_MS);
    };
    return [
      ...PLACES.flatMap((on): Doing[] => [
        { name: `${input} on ${on}`, steps: [press(on), release], after: nothing },
        { name: `${input} on ${on}, held`, steps: [press(on), repeat, release], after: nothing },
        { name: `${input} on ${on}, its release lost`, steps: [press(on), repeat], after: forgotten },
      ]),
      { name: `${input} down since before, held`, steps: [repeat, release], after: nothing },
      { name: `${input} down since before`, steps: [release], after: nothing },
    ];
  }

  /** Every order of `a` steps of one and `b` of another: true for the first's. */
  const orders = (a: number, b: number): boolean[][] =>
    a === 0 || b === 0 ? [[...Array<boolean>(a).fill(true), ...Array<boolean>(b).fill(false)]] : [...orders(a - 1, b).map((rest) => [true, ...rest]), ...orders(a, b - 1).map((rest) => [false, ...rest])];

  const FRESH = ['pointer', 'touch', 'Enter', 'Space', 'assistive'] as const;
  let cases = 0;
  function check(first: Doing, second: Doing, order: readonly boolean[], arming: number | 'always', denied: number, wrong: string[]): number {
    const hands = new Hands();
    const { card } = hands;
    let a = 0;
    let b = 0;
    for (let at = 0; at <= order.length; at += 1) {
      if (arming === 'always' || arming === at) card.arm();
      if (denied === at) {
        hands.denied = true;
        card.send({ type: 'denied' });
      }
      if (at === order.length) break;
      card.wait(50);
      (order[at] ? first.steps[a++]! : second.steps[b++]!)(hands);
    }
    const allowed = card.allowed.length;
    // Everything is let go of and the answers are armed again: any fresh press answers, unless the request has its answer.
    first.after(hands);
    second.after(hands);
    if (hands.down.size > 0) hands.wrong.push('something is still down');
    card.arm();
    const way = FRESH[cases % FRESH.length]!;
    down(card, way, 'always');
    up(card, way, 'always');
    if (card.allowed.length !== (hands.denied ? allowed : 1)) hands.wrong.push(`${card.allowed.length} allowed after a fresh ${way}`);
    if (hands.wrong.length > 0 && wrong.length < 5) wrong.push(`${first.name} + ${second.name} | ${order.map((mine) => (mine ? 1 : 2)).join('')} | armed ${arming}, denied ${denied} | ${hands.wrong.join('; ')}`);
    cases += 1;
    return allowed;
  }

  for (const [index, one] of INPUTS.entries())
    test(`${one} with every other`, () => {
      const wrong: string[] = [];
      let allowed = 0;
      cases = 0;
      for (const two of INPUTS.slice(index))
        for (const first of doings(one))
          for (const second of doings(two))
            // (One input can't overlap itself: only one after the other.)
            for (const order of one === two ? [orders(first.steps.length, 0)[0]!.concat(orders(0, second.steps.length)[0]!)] : orders(first.steps.length, second.steps.length)) {
              // Armed at each point, never, and again whenever a refusal stopped it; and then denied at each point.
              for (let at = 0; at <= order.length; at += 1) allowed += check(first, second, order, at, -1, wrong);
              allowed += check(first, second, order, -1, -1, wrong) + check(first, second, order, 'always', -1, wrong);
              for (let at = 0; at <= order.length; at += 1) allowed += check(first, second, order, 'always', at, wrong);
            }
      expect(wrong).toEqual([]);
      expect(allowed).toBeGreaterThan(0);
    });
});
