import { behind, between, clamp, ease, edge, either, hash, lerp, noise, oval, SIDE, taper, TOP, wash, type MakeScene, type Pen } from './kit';

// Winter (specs/agent-scenery.feature.md): snow builds up on the box, the pointer brushes it off and it settles
// again. A robin hops along it and flies off when it is disturbed.

/** The snow's depth is kept every CELL px. */
const CELL = 2;
const FLAKES = 64;

function drawRobin(pen: Pen, x: number, y: number, size: number, dir: number, flap: number | null, peck: number): void {
  pen.save();
  pen.translate(x, y);
  pen.scale(dir * size, size);
  if (flap === null) {
    // Standing: its legs.
    pen.strokeStyle = '#6b5344';
    pen.lineWidth = 0.8;
    pen.beginPath();
    pen.moveTo(-0.6, -2.6);
    pen.lineTo(-0.8, 0.2);
    pen.moveTo(1.6, -2.6);
    pen.lineTo(1.8, 0.2);
    pen.stroke();
  }
  pen.rotate(peck * 0.55);
  // Tail, back, belly, breast, head, face, eye, beak.
  pen.fillStyle = '#5f4d3f';
  pen.beginPath();
  pen.moveTo(-4, -7.6);
  pen.lineTo(-11.4, -6.4);
  pen.lineTo(-11, -4.6);
  pen.lineTo(-4, -4.4);
  pen.fill();
  pen.fillStyle = '#84705d';
  oval(pen, 0, -6.4, 6.1, 4.5, -0.22);
  pen.fillStyle = '#f3ebe0';
  oval(pen, 0.6, -4, 4, 2);
  pen.fillStyle = '#e2602f';
  oval(pen, 3.2, -6.6, 3.5, 3.8, -0.3);
  pen.fillStyle = '#84705d';
  oval(pen, 4.2, -10.6, 3.3, 3.1);
  pen.fillStyle = '#e2602f';
  oval(pen, 5.4, -9.9, 2.2, 2.3);
  pen.fillStyle = '#1c1512';
  oval(pen, 4.9, -11.1, 0.75, 0.75);
  pen.fillStyle = '#4a3a2f';
  pen.beginPath();
  pen.moveTo(7.1, -11);
  pen.lineTo(9.7, -10.2);
  pen.lineTo(7.1, -9.4);
  pen.fill();
  // The wing: folded, or beating.
  pen.fillStyle = '#66543f';
  if (flap === null) oval(pen, -1.8, -6.8, 4.4, 2.5, 0.12);
  else {
    pen.translate(-0.5, -8);
    pen.rotate(-0.9 + flap * 1.5);
    oval(pen, -4, 0, 5.6, 2.3);
  }
  pen.restore();
}

interface Flake {
  x: number;
  y: number;
  /** 0 far off, 1 close: its size, its speed and how bright it is. */
  near: number;
  phase: number;
}

interface Clump {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
}

export const snowfall: MakeScene = (state) => {
  const flakes: Flake[] = [];
  const clumps: Clump[] = [];
  let depth: number[] = [];
  const robin = { mode: 'here' as 'here' | 'leaving' | 'away' | 'coming', x: 92, y: 0, dir: 1, clock: 0, next: 1.6, hop: 0, from: 0, to: 0, peck: 0, pecking: 0 };

  /** The depth the snow settles to: drifts that round off at the box's ends. */
  const settled = (i: number) => {
    const x = i * CELL;
    const inward = clamp((Math.min(x, state.width - x) - 2) / 38, 0, 1);
    return (3.6 + 10 * noise(x * 0.017 + 3.2) + 3 * noise(x * 0.06 + 9)) * Math.sqrt(1 - (1 - inward) ** 2);
  };
  const surface = (x: number) => edge(clamp(x, 0, state.width), state.width) - (depth[clamp(Math.round(x / CELL), 0, depth.length - 1)] ?? 0);
  const land = (x: number, reach: number, amount: number, most: number) => {
    const middle = Math.round(x / CELL);
    for (let i = Math.max(0, middle - reach); i <= Math.min(depth.length - 1, middle + reach); i++) if (depth[i]! < most) depth[i]! += amount;
  };
  const puff = (x: number, push: number) => {
    for (let i = 0; i < 2; i++) clumps.push({ x: x + between(-5, 5), y: surface(x) - 1, vx: between(-26, 26) + push, vy: -between(14, 62), r: between(0.7, 1.9) });
  };
  const startle = () => {
    if (robin.mode !== 'here') return;
    robin.mode = 'leaving';
    robin.clock = 0;
    robin.hop = 0;
    robin.dir = state.pointer.on && state.pointer.x > robin.x ? -1 : 1;
  };

  const stepFlakes = (dt: number) => {
    const { pointer, width } = state;
    for (const flake of flakes) {
      const push = pointer.on ? Math.max(0, 1 - Math.hypot(flake.x - pointer.x, flake.y - pointer.y) / 46) : 0;
      flake.x += (Math.sin(state.time * 0.8 + flake.phase) * 7 + pointer.vx * push * 0.5) * dt;
      flake.y += (9 + 27 * flake.near + pointer.vy * push * 0.3) * dt;
      if (flake.x < -SIDE) flake.x += width + SIDE * 2;
      if (flake.x > width + SIDE) flake.x -= width + SIDE * 2;
      const onBox = flake.x > 4 && flake.x < width - 4;
      if (flake.y <= (onBox ? surface(flake.x) : 34)) continue;
      if (onBox) land(flake.x, 3, 0.1 * flake.near * taper(flake.x, width, 3, 30), 15);
      flake.y = -TOP - between(0, 14);
      flake.x = between(-SIDE, width + SIDE);
    }
  };
  const brush = (dt: number) => {
    const { pointer } = state;
    const speed = Math.hypot(pointer.vx, pointer.vy);
    if (!pointer.on || speed <= 16 || Math.abs(pointer.y - surface(pointer.x)) >= 15) return;
    let moved = 0;
    for (let i = 0; i < depth.length; i++) {
      const away = Math.abs(i * CELL - pointer.x);
      if (away >= 11) continue;
      const cut = Math.min(depth[i]!, speed * dt * 0.13 * (1 - away / 11));
      depth[i]! -= cut;
      moved += cut;
    }
    for (let n = Math.min(5, moved * 0.8 + Math.random()); n > 1; n--) {
      clumps.push({ x: pointer.x + between(-6, 6), y: surface(pointer.x) - between(0, 6), vx: pointer.vx * 0.32 + between(-24, 24), vy: -between(16, 66) - speed * 0.05, r: between(0.7, 2.1) });
    }
    if (Math.abs(pointer.x - robin.x) < 44) startle();
  };
  const stepClumps = (dt: number) => {
    for (let i = clumps.length - 1; i >= 0; i--) {
      const clump = clumps[i]!;
      clump.vy += 210 * dt;
      clump.vx *= 1 - 0.8 * dt;
      clump.x += clump.vx * dt;
      clump.y += clump.vy * dt;
      if (clump.vy <= 0 || clump.y <= surface(clump.x)) continue;
      if (clump.x > 6 && clump.x < state.width - 6) land(clump.x, 1, clump.r * 0.22, 16);
      clumps.splice(i, 1);
    }
  };
  const settle = (dt: number) => {
    // A step too steep slides down.
    for (let i = 1; i < depth.length; i++) {
      const step = depth[i - 1]! - depth[i]!;
      const over = Math.abs(step) - 1.15;
      if (over <= 0) continue;
      const slide = Math.sign(step) * over * 0.42;
      depth[i - 1]! -= slide;
      depth[i]! += slide;
    }
    for (let i = 0; i < depth.length; i++) {
      const to = settled(i);
      depth[i] = ease(depth[i]!, to, dt, depth[i]! < to ? 0.1 : 0.3);
    }
  };
  const stepRobin = (dt: number) => {
    const { pointer, width } = state;
    robin.clock += dt;
    robin.peck = ease(robin.peck, robin.pecking > 0 ? 1 : 0, dt, 16);
    robin.pecking = Math.max(0, robin.pecking - dt);
    if (robin.mode === 'here') {
      robin.x = clamp(robin.x, 20, width - 20);
      if (pointer.on && Math.hypot(pointer.x - robin.x, pointer.y - surface(robin.x) + 6) < 40) startle();
      if (robin.hop > 0) {
        robin.hop = Math.max(0, robin.hop - dt * 4.2);
        robin.x = lerp(robin.to, robin.from, robin.hop);
      } else if (robin.clock > robin.next) {
        robin.clock = 0;
        robin.next = between(0.7, 2.8);
        if (Math.random() < 0.4) robin.pecking = 0.22;
        else {
          robin.from = robin.x;
          robin.to = clamp(robin.x + between(7, 13) * (Math.random() < 0.65 ? robin.dir : -robin.dir), 34, width - 34);
          robin.dir = robin.to >= robin.from ? 1 : -1;
          robin.hop = 1;
        }
      }
      robin.y = surface(robin.x) + 1 - Math.sin(robin.hop * Math.PI) * 6;
    } else if (robin.mode === 'leaving') {
      robin.x += robin.dir * 130 * dt;
      robin.y -= (70 + robin.clock * 90) * dt;
      if (robin.y < -TOP - 20) {
        robin.mode = 'away';
        robin.clock = 0;
        robin.next = between(3, 6);
      }
    } else if (robin.mode === 'away') {
      if (robin.clock > robin.next && !(pointer.on && pointer.y < 8)) {
        robin.mode = 'coming';
        robin.clock = 0;
        robin.to = between(50, width - 60);
        robin.dir = either();
      }
    } else {
      const along = Math.min(1, robin.clock / 1.1);
      robin.x = robin.to - robin.dir * (1 - along) * 130;
      robin.y = lerp(-TOP - 14, surface(robin.to) + 1, 1 - (1 - along) ** 2.2);
      if (along === 1) {
        robin.mode = 'here';
        robin.clock = 0;
      }
    }
  };

  return {
    size() {
      depth = Array.from({ length: Math.ceil(state.width / CELL) + 1 }, (_, i) => settled(i));
      while (flakes.length < FLAKES) flakes.push({ x: between(-SIDE, state.width + SIDE), y: between(-TOP, 0), near: Math.random() ** 1.6, phase: between(0, 9) });
    },
    key() {
      puff(state.caret, 0);
      for (let i = 0; i < depth.length; i++) if (Math.abs(i * CELL - state.caret) < 9) depth[i]! *= 0.93;
      if (Math.abs(robin.x - state.caret) < 26) robin.clock = robin.next;
    },
    send() {
      for (let x = 24; x < state.width - 24; x += 11) puff(x, between(-20, 20));
      for (let i = 0; i < depth.length; i++) depth[i]! *= 0.7;
      startle();
    },
    step(dt) {
      stepFlakes(dt);
      brush(dt);
      stepClumps(dt);
      settle(dt);
      stepRobin(dt);
    },
    glow(pen) {
      if (state.dark) wash(pen, state.width, 26, '170,205,255', 0.16);
      else wash(pen, state.width, 26, '120,160,215', 0.2);
    },
    draw(pen) {
      const { dark, time, width } = state;
      behind(pen, width, () => {
        pen.fillStyle = dark ? '#fff' : '#9db7d6';
        for (const flake of flakes) {
          const r = 0.6 + 1.1 * flake.near;
          pen.globalAlpha = Math.min(1, (dark ? 0.35 : 0.5) + 0.55 * flake.near);
          oval(pen, flake.x, flake.y, r, r);
        }
      });
      // The drift, and the uneven lip it hangs over the edge.
      const lip = (x: number) => edge(x, width) + (1 + 3.2 * noise(x * 0.085 + 40)) * taper(x, width, 2, 22);
      pen.beginPath();
      pen.moveTo(3, edge(3, width));
      for (let x = 3; x <= width - 3; x += CELL) pen.lineTo(x, surface(x));
      for (let x = width - 3; x >= 3; x -= 3) pen.lineTo(x, lip(x));
      pen.closePath();
      const white = pen.createLinearGradient(0, -14, 0, 5);
      white.addColorStop(0, '#ffffff');
      white.addColorStop(dark ? 0.55 : 0.5, dark ? '#e6effb' : '#eaf2fc');
      white.addColorStop(1, dark ? '#a9c1e0' : '#a8c2e2');
      pen.fillStyle = white;
      pen.fill();
      if (!dark) {
        pen.strokeStyle = 'rgba(108,143,190,.55)';
        pen.lineWidth = 0.8;
        pen.stroke();
      }
      // Glints.
      pen.fillStyle = dark ? '#fff' : '#7fa3d2';
      for (let i = 0; i < 9; i++) {
        const x = 26 + hash(i + 4) * (width - 52);
        const shine = Math.sin(time * 1.7 + i * 2.1);
        if (shine <= 0.4) continue;
        pen.globalAlpha = (shine - 0.4) * 1.1;
        oval(pen, x, surface(x) + 2 + hash(i) * 3, 0.8, 0.8);
      }
      pen.globalAlpha = 1;
      pen.fillStyle = dark ? '#f4f8ff' : '#c4d6ec';
      for (const clump of clumps) oval(pen, clump.x, clump.y, clump.r, clump.r);
      if (robin.mode !== 'away') drawRobin(pen, robin.x, robin.y, lerp(1, 0.8, state.low), robin.dir, robin.mode === 'here' ? null : Math.abs(Math.sin(time * 19)), robin.peck);
    },
  };
};
