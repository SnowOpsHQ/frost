import { between, clamp, ease, edge, hash, lerp, oval, seeded, taper, TAU, TOP, wash, type MakeScene, type Pen } from './kit';

// Autumn (specs/agent-scenery.feature.md): leaves gather in two heaps on the box. The pointer sweeps them up, and
// each one blown away comes down again over its own place, so the pile mends. A hedgehog hides between the heaps.

type Kind = 'birch' | 'ginkgo' | 'maple' | 'oak';

const LEAVES = 250;
/** How many leaves are in the air when nothing disturbs them. */
const FALLING = 9;
const COLOURS: Readonly<Record<Kind, readonly string[]>> = {
  maple: ['#d8431c', '#ee7424', '#b92f25', '#f09a2c'],
  oak: ['#a65a28', '#c9762d', '#8c4524'],
  ginkgo: ['#f2bd36', '#f6d25c'],
  birch: ['#e9a02a', '#d9642a', '#c2461f'],
};
/** Half a maple leaf's outline: degrees from its tip, and how far out. The other half mirrors it. */
const MAPLE: readonly (readonly [number, number])[] = [[0, 1], [11, 0.66], [26, 0.74], [36, 0.44], [50, 0.98], [62, 0.7], [76, 0.72], [88, 0.4], [108, 0.68], [124, 0.42], [152, 0.32], [180, 0.26]];

const outline: Readonly<Record<Kind, (pen: Pen, r: number) => void>> = {
  maple(pen, r) {
    for (const side of [1, -1]) {
      for (const [degrees, out] of side === 1 ? MAPLE : MAPLE.toReversed()) {
        const turn = (degrees * Math.PI) / 180;
        pen.lineTo(side * Math.sin(turn) * r * out, -Math.cos(turn) * r * out);
      }
    }
  },
  oak(pen, r) {
    for (let i = 0; i <= 40; i++) {
      const turn = (i / 40) * TAU;
      pen.lineTo(Math.sin(turn) * r * 0.5 * (1 + 0.27 * Math.cos(turn * 8)), -Math.cos(turn) * r);
    }
  },
  ginkgo(pen, r) {
    pen.moveTo(0, r * 0.75);
    pen.quadraticCurveTo(-r * 0.3, 0, -r, -r * 0.2);
    pen.quadraticCurveTo(-r * 0.75, -r * 0.95, -r * 0.08, -r * 0.82);
    pen.lineTo(0, -r * 0.38);
    pen.lineTo(r * 0.08, -r * 0.82);
    pen.quadraticCurveTo(r * 0.75, -r * 0.95, r, -r * 0.2);
    pen.quadraticCurveTo(r * 0.3, 0, 0, r * 0.75);
  },
  birch(pen, r) {
    pen.moveTo(0, -r);
    pen.bezierCurveTo(r * 0.75, -r * 0.3, r * 0.65, r * 0.55, 0, r * 0.85);
    pen.bezierCurveTo(-r * 0.65, r * 0.55, -r * 0.75, -r * 0.3, 0, -r);
  },
};

/** Each leaf is drawn once, large, and stamped. */
const LEAF = 24;
const LEAF_SCALE = 3;
function drawLeaves(): HTMLCanvasElement[] {
  return (Object.keys(COLOURS) as Kind[]).flatMap((kind) =>
    COLOURS[kind].map((colour) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = LEAF * LEAF_SCALE;
      const pen = canvas.getContext('2d');
      if (pen === null) return canvas;
      pen.scale(LEAF_SCALE, LEAF_SCALE);
      pen.translate(12, 11);
      pen.beginPath();
      outline[kind](pen, 9.4);
      pen.closePath();
      pen.fillStyle = colour;
      pen.fill();
      // Light from the top left, inside the leaf.
      pen.save();
      pen.clip();
      const light = pen.createLinearGradient(-9, -9, 9, 9);
      light.addColorStop(0, 'rgba(255,240,190,.38)');
      light.addColorStop(0.55, 'rgba(255,240,190,0)');
      light.addColorStop(1, 'rgba(70,15,0,.3)');
      pen.fillStyle = light;
      pen.fillRect(-12, -12, LEAF, LEAF);
      pen.restore();
      // Stalk and veins.
      pen.strokeStyle = 'rgba(80,25,5,.5)';
      pen.lineWidth = 0.9;
      pen.beginPath();
      pen.moveTo(0, 11.4);
      pen.lineTo(0, -6);
      if (kind !== 'ginkgo') {
        for (const y of [3, -1]) {
          pen.moveTo(0, y);
          pen.lineTo(-5, y - 4);
          pen.moveTo(0, y);
          pen.lineTo(5, y - 4);
        }
      }
      pen.stroke();
      return canvas;
    }),
  );
}

interface Leaf {
  /** Its own place in the pile. */
  readonly homeX: number;
  readonly homeY: number;
  readonly homeFlip: number;
  readonly size: number;
  readonly art: number;
  readonly phase: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  turn: number;
  spin: number;
  /** How far it has tumbled: its cosine is how wide it looks. */
  flip: number;
  tumble: number;
  flying: boolean;
  alpha: number;
  /** Seconds until a leaf blown from its place is gone from where it lies. */
  leaving: number;
}

export const leafPile: MakeScene = (state) => {
  let leaves: Leaf[] = [];
  let art: HTMLCanvasElement[] = [];
  const hedgehog = { x: 0, out: 0, wantsOut: true, clock: 0 };

  /** How deep the pile is at `x`: a big heap towards the right, a small one on the left. */
  const pile = (x: number) => {
    const at = x / state.width;
    const heaps = 14 * Math.exp(-(((at - 0.72) / 0.15) ** 2)) + 8 * Math.exp(-(((at - 0.17) / 0.09) ** 2));
    return (2.5 + heaps) * taper(x, state.width, 2, 26);
  };
  const kick = (leaf: Leaf, vx: number, vy: number) => {
    leaf.flying = true;
    leaf.vx += vx;
    leaf.vy += vy;
    leaf.spin = between(-7, 7);
    leaf.tumble = between(3, 9);
  };
  /** Sends a leaf down from the top, over its own place. */
  const drop = (leaf: Leaf, y: number, drift: number) => {
    leaf.flying = true;
    leaf.leaving = 0;
    leaf.alpha = 1;
    leaf.x = clamp(leaf.homeX + between(-drift, drift), 6, state.width - 6);
    leaf.y = y;
    leaf.vx = 0;
    leaf.vy = 19;
    leaf.tumble = between(1.4, 3);
    leaf.spin = between(-1.4, 1.4);
  };

  const sweep = () => {
    const { pointer } = state;
    const pace = Math.hypot(pointer.vx, pointer.vy);
    if (!pointer.on || pace <= 26 || pointer.y <= -30 || pointer.y >= 9) return;
    for (const leaf of leaves) {
      if (leaf.flying || Math.hypot(leaf.x - pointer.x, leaf.y - pointer.y) >= 19) continue;
      kick(leaf, clamp(pointer.vx, -600, 600) * between(0.18, 0.5) + between(-34, 34), -between(24, 110) - Math.min(pace, 500) * 0.1);
    }
  };
  const fly = (leaf: Leaf, dt: number) => {
    const { pointer, time, width } = state;
    const push = pointer.on ? Math.max(0, 1 - Math.hypot(leaf.x - pointer.x, leaf.y - pointer.y) / 40) : 0;
    leaf.vy += (112 - leaf.vy * 4.4 + pointer.vy * push * 2) * dt;
    leaf.vx += (Math.sin(time * 1.9 + leaf.phase) * 74 + (leaf.homeX - leaf.x) * 1.1 - leaf.vx * 3.2 + pointer.vx * push * 3) * dt;
    leaf.x += leaf.vx * dt;
    leaf.y += leaf.vy * dt;
    leaf.spin *= 1 - 0.7 * dt;
    leaf.tumble += (2 - leaf.tumble) * dt;
    leaf.turn += leaf.spin * dt;
    leaf.flip += leaf.tumble * dt;
    const onBox = leaf.x > 5 && leaf.x < width - 5;
    const floor = onBox ? edge(leaf.x, width) - pile(leaf.x) * 0.8 * hash(leaf.phase) + 0.5 : 60;
    if (leaf.vy <= 0 || leaf.y <= floor) return;
    leaf.flying = false;
    leaf.y = floor;
    leaf.flip = leaf.homeFlip;
    if (!onBox) leaf.alpha = 0;
    leaf.leaving = !onBox || Math.abs(leaf.x - leaf.homeX) > 16 ? between(1.5, 5) : 0;
  };
  const stepLeaves = (dt: number) => {
    let flying = 0;
    for (const leaf of leaves) {
      if (leaf.flying) {
        flying++;
        fly(leaf, dt);
      } else if (leaf.leaving > 0) {
        leaf.leaving -= dt;
        if (leaf.leaving < 0.6) leaf.alpha = Math.min(leaf.alpha, Math.max(0, leaf.leaving / 0.6));
        if (leaf.leaving <= 0) drop(leaf, -TOP - between(4, 60), 30);
      }
    }
    if (flying >= FALLING || Math.random() >= dt * 3) return;
    const next = leaves[Math.floor(Math.random() * leaves.length)];
    if (next !== undefined && !next.flying && next.leaving <= 0) drop(next, -TOP - 6, 26);
  };
  const stepHedgehog = (dt: number) => {
    const { pointer, width } = state;
    hedgehog.x = width * 0.515;
    hedgehog.clock += dt;
    if (pointer.on && Math.hypot(pointer.x - hedgehog.x, pointer.y + 6) < 52) {
      hedgehog.wantsOut = false;
      hedgehog.clock = 0;
    } else if (hedgehog.clock > 2.6) hedgehog.wantsOut = true;
    hedgehog.out = ease(hedgehog.out, hedgehog.wantsOut ? 1 : 0, dt, hedgehog.wantsOut ? 2.4 : 11);
  };

  const drawLeaf = (pen: Pen, leaf: Leaf) => {
    const image = art[leaf.art];
    if (leaf.alpha <= 0 || image === undefined) return;
    const wide = Math.cos(leaf.flip);
    pen.save();
    pen.globalAlpha = leaf.alpha;
    pen.translate(leaf.x, leaf.y);
    pen.rotate(leaf.turn);
    pen.scale(leaf.size, leaf.size * (Math.abs(wide) < 0.16 ? 0.16 : wide));
    pen.drawImage(image, -LEAF / 2, -LEAF / 2, LEAF, LEAF);
    pen.restore();
  };

  const drawHedgehog = (pen: Pen) => {
    const { dark, low, time } = state;
    const hidden = 1 - hedgehog.out;
    const size = lerp(1, 0.85, low);
    // It sniffs now and then.
    const sniff = Math.sin(time * 0.9) > 0.2 ? Math.sin(time * 7) * 0.35 : 0;
    pen.save();
    pen.translate(hedgehog.x + hidden * 13, 1);
    pen.scale(size, size);
    pen.beginPath();
    pen.rect(-20, -22, 50, 23);
    pen.clip();
    pen.translate(0, hidden * 13);
    // Body, spines, face, nose, eye, ear.
    pen.fillStyle = dark ? '#7a5e49' : '#6e523e';
    pen.beginPath();
    pen.moveTo(-6, 0);
    pen.bezierCurveTo(-8, -9, -1, -13.6, 6, -13);
    pen.bezierCurveTo(14, -12, 16.6, -5, 16, 0);
    pen.fill();
    pen.lineWidth = 0.95;
    for (let i = 0; i < 34; i++) {
      const row = Math.floor(i / 12);
      const turn = -2.75 + (i % 12) * 0.225 + row * 0.1;
      const out = 11.6 - row * 3.4;
      const x = 5 + Math.cos(turn) * out * 0.94;
      const y = Math.sin(turn) * out * 0.96 - 0.6;
      if (y > -0.5) continue;
      pen.strokeStyle = i % 2 === 1 ? '#c4a382' : '#4a3527';
      pen.beginPath();
      pen.moveTo(x, y);
      pen.lineTo(x + Math.cos(turn - 0.12) * 3.4, y + Math.sin(turn - 0.12) * 3.4);
      pen.stroke();
    }
    pen.fillStyle = '#e0c19d';
    pen.beginPath();
    pen.moveTo(-1, -8.4);
    pen.bezierCurveTo(-6, -8, -9, -4.6, -12.2, -3 + sniff);
    pen.bezierCurveTo(-12, -1, -7, 0.6, 0, 0.4);
    pen.bezierCurveTo(3.4, -2.4, 2.6, -7.6, -1, -8.4);
    pen.fill();
    pen.fillStyle = '#241812';
    oval(pen, -12, -3.1 + sniff, 1.5, 1.35);
    oval(pen, -5.6, -5.2, 0.95, 1.05);
    pen.fillStyle = '#fff';
    oval(pen, -5.9, -5.6, 0.32, 0.32);
    pen.fillStyle = '#b98f69';
    oval(pen, -0.6, -7.8, 1.7, 1.9);
    pen.restore();
  };

  return {
    size() {
      if (art.length === 0) art = drawLeaves();
      const { width } = state;
      const random = seeded(808);
      leaves = [];
      while (leaves.length < LEAVES) {
        const homeX = 8 + random() * (width - 16);
        const deep = pile(homeX);
        // More leaves where the pile is deeper.
        if (random() * 17 > deep + 0.7) continue;
        const homeY = edge(homeX, width) + 0.5 - random() ** 0.8 * deep;
        const homeFlip = (random() - 0.5) * 1.3;
        leaves.push({
          homeX,
          homeY,
          homeFlip,
          size: 0.36 + random() * 0.24,
          art: Math.floor(random() * art.length),
          phase: random() * 9,
          x: homeX,
          y: homeY,
          vx: 0,
          vy: 0,
          turn: random() * TAU,
          spin: 0,
          flip: homeFlip,
          tumble: 0,
          flying: false,
          alpha: 1,
          leaving: 0,
        });
      }
      // Highest first: the ones drawn last lie on top.
      leaves.sort((a, b) => a.homeY - b.homeY);
      for (let i = 0; i < FALLING; i++) drop(leaves[(i * 27 + 5) % LEAVES]!, -10 - ((i * 71) % 68), 20);
    },
    key() {
      let jumped = 0;
      for (const leaf of leaves) {
        if (jumped === 3) break;
        if (leaf.flying || Math.abs(leaf.x - state.caret) >= 12 || Math.random() >= 0.3) continue;
        kick(leaf, between(-24, 24), -between(40, 86));
        jumped++;
      }
    },
    send() {
      for (const leaf of leaves) if (!leaf.flying && Math.random() < 0.42) kick(leaf, between(-70, 70), -between(60, 210));
      hedgehog.wantsOut = false;
      hedgehog.clock = 0;
    },
    step(dt) {
      sweep();
      stepLeaves(dt);
      stepHedgehog(dt);
    },
    glow(pen) {
      if (state.dark) wash(pen, state.width, 30, '232,120,40', 0.17);
      else wash(pen, state.width, 30, '240,140,60', 0.2);
    },
    draw(pen) {
      // The hedgehog sits in the middle of the pile's depth.
      const half = leaves.length >> 1;
      leaves.forEach((leaf, i) => i < half && !leaf.flying && drawLeaf(pen, leaf));
      drawHedgehog(pen);
      leaves.forEach((leaf, i) => i >= half && !leaf.flying && drawLeaf(pen, leaf));
      for (const leaf of leaves) if (leaf.flying) drawLeaf(pen, leaf);
    },
  };
};
