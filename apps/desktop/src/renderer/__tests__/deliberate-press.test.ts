// Spec: specs/agent-panel.feature.md ("What counts as a deliberate press")
// Acceptance: specs/agent-panel.feature.md (Components: press-table, press-answers-once, press-recovers)
import { describe, expect, test } from 'vitest';
import { firstState, step, type AnswerEvent, type PressState, type Seen } from '../deliberate-press';

type Answer = 'once' | 'always';
const other = (answer: Answer): Answer => (answer === 'once' ? 'always' : 'once');

/** A card, an event at a time: what is true of it, and every answer it allowed. */
class Card {
  seen: Seen = { place: [100, 0, 0, 10, 500], held: false };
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
  hold(held: boolean): void {
    this.seen = { ...this.seen, held };
    this.send({ type: 'look' });
  }
}

const WAYS = ['pointer', 'touch', 'Enter', 'Space', 'assistive'] as const;
type Way = (typeof WAYS)[number];
const ID = { pointer: 1, touch: 7 } as const;
const isPointer = (way: Way): way is 'pointer' | 'touch' => way === 'pointer' || way === 'touch';
const keyOf = (way: Way) => (way === 'Enter' ? 'Enter' : ' ');

const down = (card: Card, way: Way, on: Answer | null, options: { primary?: boolean; repeat?: boolean } = {}): void => {
  if (isPointer(way)) card.send({ type: 'pointerdown', trusted: true, id: ID[way], on, primary: options.primary ?? true });
  else if (way !== 'assistive') card.send({ type: 'keydown', trusted: true, key: keyOf(way), on, repeat: options.repeat ?? false });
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
  if (way === 'Space') card.send({ type: 'keyup', trusted: true, key: ' ', on });
  if (on !== null) click(card, way, on, count);
  if (way === 'Space') card.send({ type: 'key-over' });
  if (way === 'Enter') card.send({ type: 'keyup', trusted: true, key: 'Enter', on });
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
  // (A mouse's other button is heard as a cancel of its pointer: it can't spoil a finger, a key or no press at all.)
  { name: 'right or middle button', fine: ['Enter', 'Space', 'assistive'], again: true, run: (card, way) => card.send({ type: 'pointercancel', trusted: true, id: isPointer(way) ? ID[way] : 1 }) },
  { name: 'another key', fine: false, again: true, run: (card, way) => card.send({ type: 'keydown', trusted: true, key: way === 'Enter' ? ' ' : 'Enter', on: null, repeat: false }) },
  { name: 'a script presses it', fine: true, again: true, run: (card) => {
    card.send({ type: 'pointerdown', trusted: false, id: 1, on: 'always', primary: true });
    card.send({ type: 'keydown', trusted: false, key: 'Enter', on: 'always', repeat: false });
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
    else card.send({ type: 'keyup', trusted: true, key: ' ', on: null });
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
              const whole = way === 'assistive' ? fine || (rearmed && during.again && during.name !== 'second pointer' && during.name !== 'another key') : fine && start.good !== null && start.good === end.good;
              const answer = whole ? [way === 'assistive' ? 'once' : start.good] : [];
              expect(card.allowed, name).toEqual(answer);
              rows += 1;
              allowed += card.allowed.length;

              // Whatever came of it, nothing more is allowed once it answered, and nothing is stuck if it didn't:
              // let go of, armed again, a press of every way answers.
              if (!during.again) continue;
              card.send({ type: 'pointercancel', trusted: true, id: 9 });
              card.send({ type: 'keyup', trusted: true, key: 'Enter', on: null });
              card.send({ type: 'keyup', trusted: true, key: ' ', on: null });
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
  // A release that never came (a menu of the system's took it) costs one press at most, of any way.
  for (const lost of ['pointer', 'touch', 'Enter', 'Space'] as const)
    for (const way of WAYS) {
      const card = new Card();
      down(card, lost, null);
      card.arm();
      for (let press = 0; press < 2 && card.allowed.length === 0; press += 1) {
        down(card, way, 'once');
        up(card, way, 'once');
        card.arm();
      }
      expect(card.allowed, `${lost} lost, then ${way}`).toEqual(['once']);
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
