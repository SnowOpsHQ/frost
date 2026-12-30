import { behind, between, clamp, ease, edge, either, lerp, noise, oval, seeded, taper, TAU, wash, type MakeScene, type Pen, type SceneState } from './kit';

// Spring (specs/agent-scenery.feature.md): a garden on the box with a bee and a butterfly. The stems part around
// the pointer, each key is a breath of wind, and new flowers fill the gap in the middle as the message grows.

type Kind = 'bell' | 'cosmos' | 'daisy' | 'tulip';
type Hue = 'coral' | 'gold' | 'pink';

/** Where each flower stands along the box (0..1), its height, and how many characters bring it out. */
const PLANTING: readonly (readonly [at: number, height: number, kind: Kind, hue?: Hue, after?: number])[] = [
  [0.075, 15, 'bell'],
  [0.12, 27, 'tulip', 'coral'],
  [0.165, 40, 'daisy'],
  [0.2, 21, 'bell'],
  [0.225, 49, 'cosmos'],
  [0.262, 33, 'tulip', 'gold'],
  [0.3, 17, 'daisy'],
  [0.345, 11, 'bell'],
  [0.655, 13, 'daisy'],
  [0.7, 24, 'tulip', 'pink'],
  [0.735, 37, 'cosmos'],
  [0.775, 54, 'daisy'],
  [0.812, 29, 'tulip', 'coral'],
  [0.845, 43, 'cosmos'],
  [0.885, 22, 'bell'],
  [0.915, 31, 'daisy'],
  [0.95, 14, 'tulip', 'gold'],
  // The gap, in the order it fills.
  [0.4, 21, 'tulip', 'pink', 3],
  [0.6, 26, 'daisy', undefined, 7],
  [0.47, 15, 'bell', undefined, 11],
  [0.54, 32, 'cosmos', undefined, 16],
  [0.435, 29, 'daisy', undefined, 22],
  [0.5, 38, 'tulip', 'coral', 29],
  [0.57, 18, 'bell', undefined, 37],
  [0.63, 34, 'tulip', 'gold', 46],
];

const SIZE: Readonly<Record<Kind, number>> = { bell: 4.4, cosmos: 5.4, daisy: 5.8, tulip: 4.6 };
const TULIPS: Readonly<Record<Hue, readonly [string, string]>> = { coral: ['#ee6352', '#ff8f7d'], gold: ['#efab2e', '#ffd067'], pink: ['#e672a8', '#f7a3c8'] };
const BELLS = ['#5b62cf', '#737bdf', '#8f97ee'] as const;

function daisy(pen: Pen, r: number, dark: boolean): void {
  pen.fillStyle = dark ? '#f6f2ea' : '#ffffff';
  pen.strokeStyle = dark ? 'rgba(0,0,0,.12)' : 'rgba(120,112,150,.55)';
  pen.lineWidth = 0.5;
  for (let i = 0; i < 10; i++) {
    pen.save();
    pen.rotate((i / 10) * TAU);
    oval(pen, 0, -r * 0.72, r * 0.26, r * 0.5);
    pen.stroke();
    pen.restore();
  }
  pen.fillStyle = '#f3b431';
  oval(pen, 0, 0, r * 0.4, r * 0.36);
  pen.fillStyle = 'rgba(190,110,20,.5)';
  oval(pen, r * 0.06, r * 0.1, r * 0.24, r * 0.18);
}

function tulip(pen: Pen, r: number, hue: Hue): void {
  const [outer, inner] = TULIPS[hue];
  pen.fillStyle = outer;
  pen.beginPath();
  pen.moveTo(0, r);
  pen.bezierCurveTo(-r * 1.25, r * 0.8, -r * 0.95, -r * 0.6, -r * 0.75, -r * 1.05);
  pen.lineTo(-r * 0.2, -r * 0.45);
  pen.lineTo(r * 0.2, -r * 0.45);
  pen.lineTo(r * 0.75, -r * 1.05);
  pen.bezierCurveTo(r * 0.95, -r * 0.6, r * 1.25, r * 0.8, 0, r);
  pen.fill();
  pen.fillStyle = inner;
  pen.beginPath();
  pen.moveTo(0, r * 0.95);
  pen.bezierCurveTo(-r * 0.75, r * 0.4, -r * 0.5, -r * 0.6, 0, -r * 1.15);
  pen.bezierCurveTo(r * 0.5, -r * 0.6, r * 0.75, r * 0.4, 0, r * 0.95);
  pen.fill();
}

function bell(pen: Pen, r: number): void {
  for (let i = 0; i < 9; i++) {
    const row = Math.floor(i / 3);
    pen.fillStyle = BELLS[(i + row) % 3]!;
    oval(pen, ((i % 3) - 1) * r * 0.36 * (1 - row * 0.22), r * 0.6 - row * r * 0.62, r * 0.27, r * 0.33);
  }
  pen.fillStyle = '#a6adf5';
  oval(pen, 0, -r * 1.15, r * 0.24, r * 0.28);
}

function cosmos(pen: Pen, r: number): void {
  for (let i = 0; i < 6; i++) {
    pen.save();
    pen.rotate((i / 6) * TAU);
    pen.fillStyle = i % 2 === 1 ? '#ea7fb0' : '#f295c0';
    pen.beginPath();
    pen.moveTo(0, 0);
    pen.bezierCurveTo(-r * 0.6, -r * 0.5, -r * 0.45, -r * 1.05, 0, -r);
    pen.bezierCurveTo(r * 0.45, -r * 1.05, r * 0.6, -r * 0.5, 0, 0);
    pen.fill();
    pen.restore();
  }
  pen.fillStyle = '#f7cf4f';
  oval(pen, 0, 0, r * 0.25, r * 0.25);
}

/** Springy air along the box, in cells of AIR px: the stems sample it, the pointer pushes it. */
const AIR = 6;
function makeAir(state: SceneState) {
  let bend: number[] = [];
  let speed: number[] = [];
  return {
    size() {
      const cells = Math.ceil(state.width / AIR) + 2;
      bend = new Array<number>(cells).fill(0);
      speed = new Array<number>(cells).fill(0);
    },
    step(dt: number) {
      const { pointer } = state;
      const pushing = pointer.on && pointer.y > -62 && pointer.y < 12;
      for (let i = 0; i < bend.length; i++) {
        let force = -62 * bend[i]! - 7 * speed[i]!;
        const away = i * AIR - pointer.x;
        const near = pushing ? 1 - Math.abs(away) / 36 : 0;
        if (near > 0) force += (away >= 0 ? 1 : -1) * near * 460 + clamp(pointer.vx, -500, 500) * 1.3 * near;
        speed[i]! += force * dt;
        bend[i]! += speed[i]! * dt;
      }
    },
    /** Wind over all of the box, or around `x`. */
    gust(strength: number, x: number | null = null) {
      for (let i = 0; i < speed.length; i++) speed[i]! += strength * (x === null ? 0.6 + 0.4 * noise(i * 0.4) : Math.exp(-(((i * AIR - x) / 40) ** 2)));
    },
    /** How far a stem `height` px tall leans at `x`. */
    at(x: number, height: number) {
      const cell = clamp(x / AIR, 0, bend.length - 1.01);
      const i = Math.floor(cell);
      const breeze = Math.sin(state.time * 1.15 + x * 0.03) * 1.3 + Math.sin(state.time * 0.47 + x * 0.011) * 1.5;
      return ((lerp(bend[i] ?? 0, bend[i + 1] ?? 0, cell - i) + breeze) * height) / 28;
    },
  };
}

interface Blade {
  x: number;
  height: number;
  lean: number;
  shade: number;
  width: number;
}

interface Flower {
  x: number;
  height: number;
  kind: Kind;
  hue: Hue;
  after: number;
  /** 0 not up yet, 1 in bloom. */
  grown: number;
  /** Which side its first leaf is on. */
  side: number;
}

interface Insect {
  x: number;
  y: number;
  /** The flower it is on its way to. */
  to: number;
  clock: number;
  next: number;
  dir: number;
  readonly pace: number;
  readonly wander: number;
}

export const wildflowers: MakeScene = (state) => {
  const air = makeAir(state);
  let blades: Blade[] = [];
  let flowers: Flower[] = [];
  let blooms: { x: number; y: number }[] = [];
  const bee: Insect = { x: 120, y: -46, to: 0, clock: 0, next: 2, dir: 1, pace: 1.5, wander: 5 };
  const butterfly: Insect = { x: 250, y: -52, to: 4, clock: 0, next: 3, dir: 1, pace: 0.9, wander: 8 };
  /** The garden keeps its shape and loses its height when there is only a strip to grow in. */
  const tall = () => lerp(1, 0.4, state.low);
  /** As high as an insect flies: its wings stay in the room the scene has. */
  const ceiling = () => lerp(-72, -20, state.low);

  const stepInsect = (insect: Insect, dt: number) => {
    const { pointer, time } = state;
    insect.clock += dt;
    if (insect.clock > insect.next || insect.to >= blooms.length) {
      insect.clock = 0;
      insect.next = between(2.2, 5);
      insect.to = Math.floor(Math.random() * blooms.length);
    }
    const bloom = blooms[insect.to] ?? { x: state.width / 2, y: -30 };
    const before = insect.x;
    insect.x = ease(insect.x, bloom.x + Math.sin(time * 2.3 + insect.pace) * insect.wander, dt, insect.pace);
    insect.y = ease(insect.y, Math.max(ceiling(), bloom.y - 7 + Math.sin(time * 3.7 + insect.pace * 4) * insect.wander * 0.5), dt, insect.pace);
    const dx = insect.x - pointer.x;
    const dy = insect.y - pointer.y;
    const away = Math.hypot(dx, dy);
    if (pointer.on && away < 32) {
      insect.x += (dx / (away || 1)) * (32 - away) * dt * 9;
      insect.y += (dy / (away || 1)) * (32 - away) * dt * 9 - 12 * dt;
    }
    if (Math.abs(insect.x - before) > 0.05) insect.dir = insect.x > before ? 1 : -1;
  };

  const drawBlade = (pen: Pen, blade: Blade, greens: readonly string[], share: number) => {
    const height = blade.height * lerp(1, 0.65, state.low) * share;
    const y = edge(blade.x, state.width) + 1.4;
    const sway = air.at(blade.x, height) + blade.lean * 0.5;
    pen.beginPath();
    pen.moveTo(blade.x - blade.width * 0.7, y);
    pen.quadraticCurveTo(blade.x + sway * 0.2, y - height * 0.6, blade.x + sway, y - height);
    pen.quadraticCurveTo(blade.x + sway * 0.35 + blade.width, y - height * 0.5, blade.x + blade.width * 0.7, y);
    pen.fillStyle = greens[blade.shade]!;
    pen.fill();
  };

  const drawFlower = (pen: Pen, flower: Flower, greens: readonly string[]) => {
    if (flower.grown < 0.03) return;
    const height = flower.height * tall() * flower.grown;
    const y = edge(flower.x, state.width) + 1;
    const top = { x: flower.x + air.at(flower.x, height), y: y - height };
    pen.strokeStyle = greens[0]!;
    pen.lineWidth = 1.15;
    pen.beginPath();
    pen.moveTo(flower.x, y);
    pen.quadraticCurveTo(flower.x, y - height * 0.6, top.x, top.y);
    pen.stroke();
    if (height > 12) {
      const leaf = Math.min(12, height * (flower.kind === 'tulip' ? 0.5 : 0.3));
      pen.fillStyle = greens[flower.kind === 'tulip' ? 1 : 2]!;
      for (const [up, side] of [[0.3, flower.side], [0.52, -flower.side]] as const) {
        pen.save();
        pen.translate(lerp(flower.x, top.x, up * up), y - height * up);
        pen.rotate(side * 0.95 + (top.x - flower.x) * 0.02);
        pen.beginPath();
        pen.moveTo(0, 0);
        pen.quadraticCurveTo(-leaf * 0.28, -leaf * 0.55, 0, -leaf);
        pen.quadraticCurveTo(leaf * 0.28, -leaf * 0.55, 0, 0);
        pen.fill();
        pen.restore();
      }
    }
    pen.save();
    pen.translate(top.x, top.y);
    pen.rotate(clamp((top.x - flower.x) * 0.045, -0.7, 0.7));
    const r = SIZE[flower.kind] * lerp(1, 0.72, state.low) * (0.35 + 0.65 * flower.grown);
    if (flower.kind === 'daisy') daisy(pen, r, state.dark);
    else if (flower.kind === 'tulip') tulip(pen, r, flower.hue);
    else if (flower.kind === 'bell') bell(pen, r);
    else cosmos(pen, r);
    pen.restore();
  };

  const drawButterfly = (pen: Pen) => {
    pen.save();
    pen.translate(butterfly.x, butterfly.y);
    pen.rotate(-0.25);
    const open = 0.25 + 0.75 * Math.abs(Math.sin(state.time * 8));
    for (const side of [-1, 1]) {
      pen.fillStyle = state.dark ? '#a9c8ff' : '#6f9ff0';
      oval(pen, side * 2.6 * open, -1.6, 2.7 * open, 2.9, side * 0.4);
      pen.fillStyle = state.dark ? '#7fa6f2' : '#4c7fdb';
      oval(pen, side * 2 * open, 1.7, 1.9 * open, 2, -side * 0.3);
    }
    pen.fillStyle = '#2b2b38';
    oval(pen, 0, 0, 0.55, 2.9);
    pen.restore();
  };

  const drawBee = (pen: Pen) => {
    pen.save();
    pen.translate(bee.x, bee.y);
    pen.scale(bee.dir, 1);
    pen.globalAlpha = 0.65;
    pen.fillStyle = state.dark ? '#e6efff' : '#a9bbd8';
    const beat = Math.sin(state.time * 60) * 0.5;
    oval(pen, -0.6, -3.4, 1.7, 2.9, -0.5 + beat);
    oval(pen, 1, -3.2, 1.5, 2.5, 0.35 + beat);
    pen.globalAlpha = 1;
    pen.fillStyle = '#f2b233';
    oval(pen, 0, 0, 4, 2.8);
    pen.fillStyle = '#2f2419';
    pen.fillRect(-1.9, -2.5, 1.3, 5);
    pen.fillRect(0.7, -2.6, 1.2, 5.2);
    oval(pen, 3.3, -0.1, 1.5, 1.7);
    pen.restore();
  };

  return {
    size() {
      const { width } = state;
      air.size();
      const random = seeded(913);
      blades = Array.from({ length: Math.round(width * 0.95) }, () => {
        const x = 7 + random() * (width - 14);
        // Lush at both ends of the box, short in the gap.
        const lush = 0.35 + 0.65 * Math.max(Math.exp(-(((x / width - 0.2) / 0.13) ** 2)), Math.exp(-(((x / width - 0.8) / 0.15) ** 2)));
        return { x, height: (4 + 13 * random() * lush + 3 * random()) * taper(x, width, 0, 18), lean: (random() - 0.5) * 7, shade: Math.floor(random() * 3), width: 0.8 + random() * 0.8 };
      });
      flowers = PLANTING.map(([at, height, kind, hue = 'coral', after = 0], i) => ({
        x: at * width + (random() - 0.5) * 5,
        height,
        kind,
        hue,
        after,
        grown: flowers[i]?.grown ?? (state.typed >= after ? 1 : 0),
        side: random() < 0.5 ? -1 : 1,
      }));
    },
    key: () => air.gust(26 * either(), state.caret),
    send() {
      air.gust(190);
      bee.clock = bee.next;
      butterfly.clock = butterfly.next;
    },
    step(dt) {
      air.step(dt);
      for (const flower of flowers) {
        const up = state.typed >= flower.after;
        flower.grown = ease(flower.grown, up ? 1 : 0, dt, up ? 3.2 : 1.2);
      }
      blooms = flowers.filter((flower) => flower.grown > 0.8).map((flower) => ({ x: flower.x + air.at(flower.x, flower.height * tall()), y: edge(flower.x, state.width) - flower.height * tall() }));
      stepInsect(bee, dt);
      stepInsect(butterfly, dt);
    },
    glow(pen) {
      if (state.dark) wash(pen, state.width, 24, '120,175,85', 0.15);
      else wash(pen, state.width, 24, '110,175,80', 0.16);
    },
    draw(pen) {
      const greens = state.dark ? ['#4f7f3f', '#6b9d4b', '#86b85a'] : ['#4c8a3d', '#63a34a', '#83bd5e'];
      // Two thirds of the grass behind the flowers, the rest in front.
      blades.forEach((blade, i) => i % 3 !== 0 && drawBlade(pen, blade, greens, 1));
      for (const flower of flowers) drawFlower(pen, flower, greens);
      blades.forEach((blade, i) => i % 3 === 0 && drawBlade(pen, blade, greens, 0.72));
      behind(pen, state.width, () => {
        drawButterfly(pen);
        drawBee(pen);
      });
    },
  };
};
