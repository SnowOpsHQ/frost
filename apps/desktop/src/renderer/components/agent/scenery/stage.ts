import { SCENERY_REST_AFTER_MS, SCENERY_ROOM } from '@app/specs/agent-scenery.spec';
import { behind, clamp, ease, FACE, GLOW, lerp, SIDE, TOP, type MakeScene, type Pen, type SceneState } from './kit';
import type { Room } from './room';

// What runs a scene (specs/agent-scenery.feature.md): its clock, its two canvases, the pointer and the room it has.
// It draws only while there is something to see and someone about. After SCENERY_REST_AFTER_MS without a pointer
// move, key or focus in the chrome the scene's clock eases to a stop and no more frames are asked for.

export interface Stage {
  /** Characters in the message, and where its caret is along the box. */
  wrote(typed: number, caret: number, byKey: boolean): void;
  sent(): void;
  room(next: Room): void;
  end(): void;
}

/** Slowest step a scene is asked to take: a late frame slows the scene instead of making it jump. */
const LONGEST_STEP = 1 / 24;
/** A faster display skips frames, so it draws no more often than a 60 Hz one. */
const FRAME_MS = 1000 / 60;
/** A scene starts as if it had been there for a few seconds. */
const WARM_UP_STEPS = 90;
/** What counts as someone being about. */
const SIGNS = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'focusin'] as const;

function fit(canvas: HTMLCanvasElement, width: number, height: number, scale: number): void {
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
}

/** Runs `make`'s scene on `canvas`, with its light on `glow`. `panel` is where the pointer reaches it. */
export function startStage({ canvas, glow, panel, make }: { readonly canvas: HTMLCanvasElement; readonly glow: HTMLCanvasElement; readonly panel: HTMLElement; readonly make: MakeScene }): Stage | null {
  if (typeof ResizeObserver === 'undefined') return null;
  const pen = canvas.getContext('2d');
  const light = glow.getContext('2d');
  if (pen === null || light === null) return null;

  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const root = document.documentElement;
  const isDark = () => root.dataset['theme'] === 'dark';
  const pointer = { x: 0, y: 0, vx: 0, vy: 0, on: false };
  const state: SceneState = { width: 0, time: 40, dark: isDark(), low: 1, typed: 0, caret: 14, pointer };
  const scene = make(state);

  let room: Room = { above: SCENERY_ROOM.low, full: false };
  let scale = 0;
  let frame = 0;
  let before = 0;
  /** When the next frame is due. */
  let due = 0;
  let lastSign = performance.now();
  /** 1 at full speed, 0 at rest. */
  let pace = 1;
  /** Where the pointer is in the window, or `null` off the panel. */
  let at: { readonly x: number; readonly y: number } | null = null;

  /** Whether any of it is in its room: over a scrolled message (`draw`), only what stands above the box. */
  const seen = () => room.above > (room.full ? 0 : -FACE);
  const lowness = () => 1 - clamp((room.above - SCENERY_ROOM.low) / (SCENERY_ROOM.tall - SCENERY_ROOM.low), 0, 1);

  const follow = (dt: number) => {
    if (at === null) {
      pointer.on = false;
      pointer.vx = pointer.vy = 0;
      return;
    }
    const box = canvas.getBoundingClientRect();
    const x = at.x - box.left - SIDE;
    const y = at.y - box.top - TOP;
    // It comes in at rest, wherever it comes in.
    const [vx, vy] = pointer.on ? [(x - pointer.x) / dt, (y - pointer.y) / dt] : [0, 0];
    pointer.vx = ease(pointer.vx, clamp(vx, -1600, 1600), dt, 18);
    pointer.vy = ease(pointer.vy, clamp(vy, -1600, 1600), dt, 18);
    pointer.x = x;
    pointer.y = y;
    pointer.on = true;
  };

  /** Fades what is over the room it has, and what would stop dead at the panel's sides. */
  const soften = (on: Pen) => {
    const { width } = state;
    const across = width + SIDE * 2;
    const top = -Math.min(room.above, TOP);
    const sky = on.createLinearGradient(0, top, 0, top + lerp(22, 5, state.low));
    sky.addColorStop(0, 'rgba(0,0,0,0)');
    sky.addColorStop(1, 'rgba(0,0,0,1)');
    on.globalCompositeOperation = 'destination-in';
    on.fillStyle = sky;
    on.fillRect(-SIDE, -TOP, across, TOP + FACE);
    const sides = on.createLinearGradient(-SIDE, 0, width + SIDE, 0);
    const inward = (SIDE + 3) / across;
    sides.addColorStop(0, 'rgba(0,0,0,0)');
    sides.addColorStop(inward, 'rgba(0,0,0,1)');
    sides.addColorStop(1 - inward, 'rgba(0,0,0,1)');
    sides.addColorStop(1, 'rgba(0,0,0,0)');
    on.fillStyle = sides;
    on.fillRect(-SIDE, -TOP, across, TOP + FACE);
    on.globalCompositeOperation = 'source-over';
  };
  const draw = () => {
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, canvas.width, canvas.height);
    pen.setTransform(scale, 0, 0, scale, SIDE * scale, TOP * scale);
    pen.globalAlpha = 1;
    // Words at the box's top edge: nothing hangs over it.
    if (room.full) behind(pen, state.width, () => scene.draw(pen));
    else scene.draw(pen);
    pen.globalAlpha = 1;
    soften(pen);
  };
  const drawLight = () => {
    light.setTransform(1, 0, 0, 1, 0, 0);
    light.clearRect(0, 0, glow.width, glow.height);
    light.setTransform(scale, 0, 0, scale, 0, 0);
    scene.glow(light);
  };

  const step = (dt: number) => {
    state.time += dt;
    state.low = ease(state.low, lowness(), dt, 5);
    follow(dt);
    scene.step(dt);
  };
  const next = (now: number) => {
    frame = requestAnimationFrame(next);
    // A display's own frames come a little early or late.
    if (now < due - 1) return;
    due = now + FRAME_MS - ((now - due) % FRAME_MS);
    const dt = clamp((now - before) / 1000, 0.001, LONGEST_STEP);
    before = now;
    pace = ease(pace, now - lastSign > SCENERY_REST_AFTER_MS ? 0 : 1, dt, 3);
    if (pace < 0.02) {
      stop();
      return;
    }
    step(dt * pace);
    draw();
  };
  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
  };
  /** Runs, unless it is running or a still picture, there is nothing of it to see, or nobody is about. */
  const run = () => {
    if (frame !== 0 || state.width === 0 || !seen() || still.matches || performance.now() - lastSign > SCENERY_REST_AFTER_MS) return;
    before = due = performance.now();
    frame = requestAnimationFrame(next);
  };
  const wake = () => {
    lastSign = performance.now();
    run();
  };
  /** A change of what is drawn, not of time: a running scene shows it with its next frame, a still one now. */
  const redraw = () => {
    if (state.width === 0 || frame !== 0) return;
    state.low = lowness();
    draw();
  };

  const measure = () => {
    const width = canvas.clientWidth - SIDE * 2;
    const density = Math.min(2, window.devicePixelRatio || 1);
    // Out of sight: a short panel, forced colours, a hidden composer.
    if (width <= 0) {
      state.width = 0;
      stop();
      return;
    }
    if (width === state.width && density === scale) return;
    const first = scale === 0;
    scale = density;
    fit(canvas, width + SIDE * 2, TOP + FACE, scale);
    fit(glow, width, GLOW, scale);
    if (width !== state.width) {
      state.width = width;
      scene.size();
    }
    if (first) {
      state.low = lowness();
      for (let i = 0; i < WARM_UP_STEPS; i++) step(1 / 30);
    }
    drawLight();
    // A new size clears the canvas: draw now, so no frame goes without the scene.
    draw();
    run();
  };

  const move = (event: PointerEvent) => {
    at = { x: event.clientX, y: event.clientY };
  };
  const leave = () => {
    at = null;
  };
  const motion = () => {
    if (still.matches) stop();
    else wake();
  };
  const sizes = new ResizeObserver(measure);
  sizes.observe(canvas);
  const themes = new MutationObserver(() => {
    if (state.dark === isDark()) return;
    state.dark = isDark();
    if (state.width === 0) return;
    drawLight();
    redraw();
  });
  themes.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  panel.addEventListener('pointermove', move, { passive: true });
  panel.addEventListener('pointerleave', leave);
  for (const sign of SIGNS) window.addEventListener(sign, wake, { passive: true, capture: true });
  still.addEventListener('change', motion);

  return {
    wrote(typed, caret, byKey) {
      state.typed = typed;
      state.caret = clamp(caret, 14, Math.max(14, state.width - 14));
      if (byKey && frame !== 0) scene.key();
    },
    sent() {
      if (frame !== 0) scene.send();
    },
    room(next) {
      if (next.above === room.above && next.full === room.full) return;
      const less = next.above < room.above || (next.full && !room.full);
      room = next;
      if (!seen()) stop();
      // Words may stand there now, so the scene leaves with this frame and not with its own next one.
      if (less && frame !== 0) draw();
      else redraw();
      run();
    },
    end() {
      stop();
      sizes.disconnect();
      themes.disconnect();
      panel.removeEventListener('pointermove', move);
      panel.removeEventListener('pointerleave', leave);
      for (const sign of SIGNS) window.removeEventListener(sign, wake, { capture: true });
      still.removeEventListener('change', motion);
    },
  };
}
