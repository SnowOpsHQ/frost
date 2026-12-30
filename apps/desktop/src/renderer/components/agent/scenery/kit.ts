import { SCENERY_ROOM } from '@app/specs/agent-scenery.spec';

// What the four scenes share (specs/agent-scenery.feature.md): the box they stand on, the state the stage hands
// them, and small drawing helpers. Coordinates are CSS px from the message box's top left corner, so the box's
// top edge is y = 0 and everything above it is negative. All art here is original and drawn in code.

export type Pen = CanvasRenderingContext2D;

/** How far a scene reaches above the box, beside it (the foot's own padding) and down its face. */
export const TOP = SCENERY_ROOM.tall;
export const SIDE = 12;
export const FACE = 16;
/** The box's corner radius (`--r-lg`). */
export const CORNER = 16;
/** How far down the box's face its light reaches. */
export const GLOW = 48;
export const TAU = Math.PI * 2;

export interface Pointer {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Whether it is over the panel. */
  on: boolean;
}

/** What a scene reads. The stage owns it and keeps it current. */
export interface SceneState {
  /** The box's width. */
  width: number;
  /** Seconds on the scene's own clock. */
  time: number;
  dark: boolean;
  /** 0 with all the room above the box, 1 with only the strip the composer keeps. */
  low: number;
  /** Characters typed and not sent. */
  typed: number;
  /** The caret, along the box. */
  caret: number;
  readonly pointer: Pointer;
}

export interface Scene {
  /** The box has a new width: lay everything out again. */
  size(): void;
  step(dt: number): void;
  draw(pen: Pen): void;
  /** Light on the box's face, under its words. Still, so it is drawn for a new width or theme only. */
  glow(pen: Pen): void;
  /** A character was typed. */
  key(): void;
  /** The message was sent. */
  send(): void;
}

export type MakeScene = (state: SceneState) => Scene;

export const between = (a: number, b: number) => a + Math.random() * (b - a);
export const either = () => (Math.random() < 0.5 ? -1 : 1);
export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Moves `from` towards `to` at `rate` per second, the same at any frame rate. */
export const ease = (from: number, to: number, dt: number, rate: number) => lerp(from, to, 1 - Math.exp(-dt * rate));
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** A steady value in 0..1 for `i`. */
export const hash = (i: number) => {
  const s = Math.sin(i * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
};

/** `hash`, smoothed between whole numbers. */
export const noise = (x: number) => {
  const i = Math.floor(x);
  const f = x - i;
  return lerp(hash(i), hash(i + 1), f * f * (3 - 2 * f));
};

/** A repeatable run of values in 0..1, so a planting keeps its shape from one layout to the next. */
export function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** The box's top edge at `x`: flat, and curving down at its round corners. */
export function edge(x: number, width: number): number {
  const into = x < CORNER ? CORNER - x : x > width - CORNER ? x - (width - CORNER) : 0;
  return into <= 0 ? 0 : CORNER - Math.sqrt(Math.max(0, CORNER * CORNER - into * into));
}

/** 0 at both ends of the box, 1 along its middle. */
export const taper = (x: number, width: number, from: number, to: number) => smooth(from, to, x) * smooth(from, to, width - x);

export function oval(pen: Pen, x: number, y: number, rx: number, ry: number, turn = 0): void {
  pen.beginPath();
  pen.ellipse(x, y, rx, ry, turn, 0, TAU);
  pen.fill();
}

/** Draws only outside the box, for what is behind it. */
export function behind(pen: Pen, width: number, draw: () => void): void {
  pen.save();
  pen.beginPath();
  pen.rect(-SIDE, -TOP, width + SIDE * 2, TOP + FACE);
  pen.roundRect(0, 0, width, TOP, CORNER);
  pen.clip('evenodd');
  draw();
  pen.restore();
}

/** Light falling from the box's top edge, `depth` px down its face. */
export function wash(pen: Pen, width: number, depth: number, rgb: string, alpha: number): void {
  const light = pen.createLinearGradient(0, 0, 0, depth);
  light.addColorStop(0, `rgba(${rgb},${alpha})`);
  light.addColorStop(1, `rgba(${rgb},0)`);
  pen.fillStyle = light;
  pen.fillRect(0, 0, width, depth);
}
