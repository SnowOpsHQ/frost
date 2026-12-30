// @vitest-environment jsdom
// Spec: specs/agent-scenery.spec.ts (SCENERY_REST_AFTER_MS, SCENERY_ROOM, SEASONS)
// Acceptance: specs/agent-scenery.feature.md (The message box: scenery-draws-every-season, scenery-room, scenery-rests, scenery-reduced-motion)
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { SCENERY_REST_AFTER_MS, SCENERY_ROOM, SEASONS } from '@app/specs/agent-scenery.spec';
import { FACE, SIDE, TOP, type MakeScene, type Scene, type SceneState } from '../components/agent/scenery/kit';
import { watchRoom } from '../components/agent/scenery/room';
import { SCENES } from '../components/agent/scenery/scenes';
import { startStage, type Stage } from '../components/agent/scenery/stage';

/** The box in the panel at its narrowest (320 px) and widest (640 px), and at the window's floor. */
const WIDTHS = [294, 614, 220];

const LOW = { above: SCENERY_ROOM.low, full: false };
const TALL = { above: SCENERY_ROOM.tall, full: false };

/** Everything a scene handed the canvas that it would refuse or drop: a number that isn't finite, a negative radius. */
let refused: string[];
/** How many times the whole canvas was cleared, so how many frames were drawn on it. */
const drawn = new WeakMap<HTMLCanvasElement, number>();

/** A 2D context that draws nothing and checks what it is told. */
function pen(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const check = (name: string, args: readonly unknown[]) => {
    if (args.some((arg) => typeof arg === 'number' && !Number.isFinite(arg))) refused.push(`${name}(${args.join(', ')})`);
    if (name === 'ellipse' && (Number(args[2]) < 0 || Number(args[3]) < 0)) refused.push(`${name}(${args.join(', ')})`);
    if (name === 'createRadialGradient' && (Number(args[2]) < 0 || Number(args[5]) < 0)) refused.push(`${name}(${args.join(', ')})`);
    if (name === 'clearRect') drawn.set(canvas, (drawn.get(canvas) ?? 0) + 1);
  };
  const gradient = {
    addColorStop(at: number, colour: string) {
      if (!(at >= 0 && at <= 1) || /NaN|Infinity|undefined/.test(colour)) refused.push(`addColorStop(${at}, ${colour})`);
    },
  };
  return new Proxy({ canvas } as unknown as CanvasRenderingContext2D, {
    get: (target, name) =>
      Reflect.get(target, name) ??
      ((...args: unknown[]) => {
        check(String(name), args);
        return String(name).startsWith('create') ? gradient : undefined;
      }),
    set(target, name, value) {
      check(String(name), [value]);
      if (typeof value === 'string' && /NaN|undefined/.test(value)) refused.push(`${String(name)} = ${value}`);
      return Reflect.set(target, name, value);
    },
  });
}

let resized: (() => void)[];
let reduced: { matches: boolean; turn(on: boolean): void };
let panel: HTMLElement;
let canvas: HTMLCanvasElement;
let glow: HTMLCanvasElement;
let width: number;
let stage: Stage | null;
let asked: ReturnType<typeof vi.spyOn>;

const resize = (to: number) => {
  width = to;
  for (const tell of resized) tell();
};
const frames = (count: number) => vi.advanceTimersByTime(count * 16);
const sign = (name = 'pointermove', init: MouseEventInit = {}) => panel.dispatchEvent(new MouseEvent(name, { bubbles: true, ...init }));
const theme = async (name: string) => {
  document.documentElement.dataset['theme'] = name;
  // The mutation observer's turn.
  await Promise.resolve();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  refused = [];
  resized = [];
  stage = null;
  width = 354;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(readonly tell: () => void) {
        resized.push(tell);
      }
      // A real one reports once when it starts.
      observe = () => this.tell();
      disconnect = () => void (resized = resized.filter((tell) => tell !== this.tell));
    },
  );
  const turned = new Set<() => void>();
  reduced = {
    matches: false,
    turn(on) {
      this.matches = on;
      for (const tell of turned) tell();
    },
  };
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return reduced.matches;
    },
    addEventListener: (_: string, tell: () => void) => turned.add(tell),
    removeEventListener: (_: string, tell: () => void) => turned.delete(tell),
  }));
  const pens = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!pens.has(this)) pens.set(this, pen(this));
    return pens.get(this) as never;
  });
  document.documentElement.dataset['theme'] = 'light';
  panel = document.createElement('div');
  canvas = document.createElement('canvas');
  glow = document.createElement('canvas');
  // As `agent.css` lays it out: the box's width and SIDE on either side, or nothing where it is hidden.
  Object.defineProperty(canvas, 'clientWidth', { get: () => (width === 0 ? 0 : width + SIDE * 2) });
  panel.append(canvas, glow);
  document.body.append(panel);
  asked = vi.spyOn(globalThis, 'requestAnimationFrame');
});
afterEach(() => {
  stage?.end();
  panel.remove();
  delete document.documentElement.dataset['theme'];
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** A scene that only keeps count. */
function counting() {
  const scene = { size: vi.fn(), step: vi.fn(), draw: vi.fn(), glow: vi.fn(), key: vi.fn(), send: vi.fn() } satisfies Scene;
  let state!: SceneState;
  const make: MakeScene = (given) => {
    state = given;
    return scene;
  };
  stage = startStage({ canvas, glow, panel, make });
  return { scene, state: () => state };
}

describe('scenery-draws-every-season', () => {
  test.each(SEASONS)('%s', async (season) => {
    // Every other thing left to chance comes out the same each run.
    let seed = 7;
    vi.spyOn(Math, 'random').mockImplementation(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
    const make = await SCENES[season]();
    width = WIDTHS[0]!;
    stage = startStage({ canvas, glow, panel, make });
    let typed = 0;
    for (const to of WIDTHS) {
      resize(to);
      expect([canvas.width, canvas.height], `${to}`).toEqual([to + SIDE * 2, TOP + FACE]);
      for (const name of ['dark', 'light']) {
        await theme(name);
        for (const room of [TALL, LOW, { above: -10, full: true }]) {
          stage!.room(room);
          // Along the box's top edge and back, faster each time, and off either end.
          for (let i = 0; i <= 40; i++) {
            sign('pointermove', { clientX: SIDE + (i % 20) * (to / 18) * (i > 20 ? 1 : 0.4) - 6, clientY: TOP + Math.sin(i) * 14 });
            if (i % 4 === 0) stage!.wrote((typed += 1), (i / 40) * to, true);
            frames(1);
          }
          stage!.sent();
          stage!.wrote((typed = 0), 0, false);
          panel.dispatchEvent(new MouseEvent('pointerleave'));
          frames(60);
        }
      }
    }
    expect(refused).toEqual([]);
    expect(drawn.get(canvas)).toBeGreaterThan(1_000);
  });
});

describe('scenery-rests', () => {
  /** Whether it asks for frames now. */
  const running = () => {
    const before = asked.mock.calls.length;
    frames(5);
    return asked.mock.calls.length > before;
  };

  test('after a while with nobody about, and wakes at the next sign', () => {
    const { scene } = counting();
    expect(running()).toBe(true);
    vi.advanceTimersByTime(SCENERY_REST_AFTER_MS - 500);
    expect(running()).toBe(true);
    // It eases to a stop: its last steps get shorter.
    vi.advanceTimersByTime(3_000);
    expect(running()).toBe(false);
    const steps = scene.step.mock.calls.map(([dt]) => dt as number).slice(-60);
    expect(steps[0]).toBeGreaterThan(steps[30]!);
    expect(steps[30]).toBeGreaterThan(steps[59]!);
    expect(steps.at(-1)).toBeLessThan(0.001);
    // Still drawn: nothing was cleared after its last frame.
    const last = drawn.get(canvas);
    vi.advanceTimersByTime(60_000);
    expect(drawn.get(canvas)).toBe(last);
    for (const name of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'focusin']) {
      sign(name);
      expect(running(), name).toBe(true);
      vi.advanceTimersByTime(SCENERY_REST_AFTER_MS + 3_000);
      expect(running(), name).toBe(false);
    }
  });

  test('a resting scene shows a new size, room and theme, and stays at rest', async () => {
    const { scene } = counting();
    vi.advanceTimersByTime(SCENERY_REST_AFTER_MS + 3_000);
    expect(running()).toBe(false);
    scene.draw.mockClear();
    stage!.room(TALL);
    expect(scene.draw).toHaveBeenCalledTimes(1);
    await theme('dark');
    expect(scene.draw).toHaveBeenCalledTimes(2);
    expect(running()).toBe(false);
  });

  test('with no size it asks for none, until it has one', () => {
    width = 0;
    const { scene } = counting();
    sign();
    expect(running()).toBe(false);
    expect(scene.draw).not.toHaveBeenCalled();
    resize(354);
    expect(running()).toBe(true);
    resize(0);
    sign();
    expect(running()).toBe(false);
  });

  test('scrolled out of its room it asks for none, until it is back', () => {
    counting();
    for (const gone of [
      { above: -FACE, full: false },
      // Only what is over the box would show, and there are words.
      { above: 0, full: true },
    ]) {
      stage!.room(gone);
      expect(running()).toBe(false);
      sign('wheel');
      expect(running()).toBe(false);
      stage!.room({ above: 1, full: gone.full });
      expect(running()).toBe(true);
    }
    // Back with nobody about: drawn, and at rest.
    vi.advanceTimersByTime(SCENERY_REST_AFTER_MS + 3_000);
    stage!.room({ above: -FACE, full: false });
    stage!.room(LOW);
    expect(running()).toBe(false);
  });

  test('losing room, it is drawn again at once and not with its next frame', () => {
    const { scene } = counting();
    stage!.room(TALL);
    frames(3);
    scene.draw.mockClear();
    const drops = [LOW, { above: 10, full: false }, { above: 10, full: true }];
    for (const [i, less] of drops.entries()) {
      stage!.room(less);
      expect(scene.draw).toHaveBeenCalledTimes(i + 1);
    }
    // More room can wait for it.
    stage!.room(TALL);
    expect(scene.draw).toHaveBeenCalledTimes(drops.length);
  });

  test('ended, it asks for none and hears nothing', async () => {
    const { scene } = counting();
    frames(3);
    stage!.end();
    scene.draw.mockClear();
    sign();
    reduced.turn(false);
    await theme('dark');
    expect(running()).toBe(false);
    expect(scene.draw).not.toHaveBeenCalled();
    expect(resized).toEqual([]);
  });

  test.each([60, 75, 120, 165])('a %i Hz display draws 60 times a second', (rate) => {
    const { scene } = counting();
    frames(1);
    scene.draw.mockClear();
    const tell = asked.mock.lastCall![0] as FrameRequestCallback;
    const from = performance.now();
    // Its frames, each up to half a millisecond early or late.
    for (let i = 1; i <= rate * 2; i++) tell(from + (i * 1000) / rate + Math.sin(i * 7) / 2);
    expect(scene.draw.mock.calls.length).toBeGreaterThanOrEqual(118);
    expect(scene.draw.mock.calls.length).toBeLessThanOrEqual(121);
  });
});

test('scenery-reduced-motion', async () => {
  reduced.matches = true;
  const { scene } = counting();
  expect(scene.draw).toHaveBeenCalledTimes(1);
  sign();
  stage!.wrote(3, 40, true);
  stage!.sent();
  vi.advanceTimersByTime(5_000);
  expect(asked).not.toHaveBeenCalled();
  expect(scene.draw).toHaveBeenCalledTimes(1);
  expect(scene.key).not.toHaveBeenCalled();
  expect(scene.send).not.toHaveBeenCalled();
  resize(400);
  expect(scene.draw).toHaveBeenCalledTimes(2);
  stage!.room(TALL);
  expect(scene.draw).toHaveBeenCalledTimes(3);
  await theme('dark');
  expect(scene.draw).toHaveBeenCalledTimes(4);
  expect(asked).not.toHaveBeenCalled();
  // Turned off in the system's settings: it moves. Turned on: it stands.
  reduced.turn(false);
  frames(4);
  expect(scene.draw.mock.calls.length).toBeGreaterThan(5);
  reduced.turn(true);
  scene.draw.mockClear();
  frames(4);
  expect(scene.draw).not.toHaveBeenCalled();
});

describe('scenery-room', () => {
  /** An empty chat whose words end at `words` in a panel whose message box starts at `box`. */
  const layout = (words: number, box: number, notice = 0) => {
    panel.innerHTML = '<div class="agent-chat"><h3></h3><p></p></div><footer class="agent-foot"><p class="notice"></p><div><form><textarea data-slot="input-group-control"></textarea></form></div></footer>';
    const at = (selector: string, top: number, height: number) => vi.spyOn(panel.querySelector(selector)!, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, top, 300, height));
    at('.agent-chat', 0, box - 28);
    at('.agent-chat > p', words - 30, 30);
    at('.agent-foot', box - 29 - notice, 160);
    at('.agent-foot > div', box, 100);
    at('.agent-foot > .notice', box - 28, notice);
    at('form', box, 100);
    return panel.querySelector('form')!;
  };

  test('all of it over blank room, less over words close by, the strip alone at worst', () => {
    const room = vi.fn();
    for (const [words, expected] of [
      [200, SCENERY_ROOM.tall],
      [450, 38],
      [470, SCENERY_ROOM.low],
      [900, SCENERY_ROOM.low],
    ] as const) {
      watchRoom(layout(words, 500), true, room)();
      expect(room, `${words}`).toHaveBeenLastCalledWith({ above: expected, full: false });
    }
    // A notice stands between the words and the box, or there is a conversation.
    watchRoom(layout(200, 500, 40), true, room)();
    expect(room).toHaveBeenLastCalledWith(LOW);
    watchRoom(layout(200, 500), false, room)();
    expect(room).toHaveBeenLastCalledWith(LOW);
  });

  test('is measured again as the panel changes', () => {
    const room = vi.fn();
    const stop = watchRoom(layout(200, 500), true, room);
    expect(room).toHaveBeenLastCalledWith(TALL);
    const move = (selector: string, top: number) => vi.spyOn(panel.querySelector(selector)!, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, top, 300, 100));
    move('form', 250);
    move('.agent-foot', 221);
    for (const tell of resized) tell();
    expect(room).toHaveBeenLastCalledWith({ above: 38, full: false });
    // The foot scrolls, and the strip above the box goes with it, then the top of the box.
    for (const [box, above] of [
      [231, 10],
      [211, -10],
    ] as const) {
      move('form', box);
      panel.querySelector('.agent-foot')!.dispatchEvent(new Event('scroll'));
      expect(room).toHaveBeenLastCalledWith({ above, full: false });
    }
    // The message scrolls in its field.
    const field = panel.querySelector('textarea')!;
    move('form', 250);
    field.scrollTop = 14;
    field.dispatchEvent(new Event('scroll'));
    expect(room).toHaveBeenLastCalledWith({ above: 38, full: true });
    stop();
    room.mockClear();
    field.dispatchEvent(new Event('scroll'));
    expect(room).not.toHaveBeenCalled();
    expect(resized).toEqual([]);
  });
});
