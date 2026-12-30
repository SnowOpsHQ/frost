import { behind, between, clamp, ease, edge, either, GLOW, lerp, oval, SIDE, taper, TOP, wash, type MakeScene, type Pen } from './kit';

// Summer (specs/agent-scenery.feature.md): a boat on a swell before a low sun. The pointer makes waves and spray,
// and each key is a puff of wind for the boat.

/** The water's height is kept every CELL px. */
const CELL = 3;

interface Drop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
}

export const sailing: MakeScene = (state) => {
  let height: number[] = [];
  let speed: number[] = [];
  const spray: Drop[] = [];
  const boat = { x: 104, v: 6, dir: 1, facing: 1, tilt: 0 };

  const swell = (x: number, phase = 0) => 1.3 * Math.sin(x * 0.052 + state.time * 1.15 + phase) + 0.9 * Math.sin(x * 0.115 - state.time * 1.7 + phase * 2);
  const surface = (x: number) => edge(clamp(x, 0, state.width), state.width) - (8.5 + swell(x) + (height[clamp(Math.round(x / CELL), 0, height.length - 1)] ?? 0)) * taper(x, state.width, 1, 22);
  const far = (x: number) => edge(x, state.width) - (10.6 + swell(x * 1.1, 2.2)) * taper(x, state.width, 1, 24);
  const sun = () => ({ x: state.width * 0.76, y: lerp(-13, -6, state.low), r: lerp(17, 13, state.low), halo: lerp(66, 26, state.low) });

  /** Water from the box's edge up to `line`. */
  const water = (pen: Pen, line: (x: number) => number) => {
    const { width } = state;
    pen.beginPath();
    pen.moveTo(2, edge(2, width));
    for (let x = 2; x <= width - 2; x += CELL) pen.lineTo(x, line(x));
    pen.lineTo(width - 2, edge(2, width));
    for (let x = width - 2; x >= 2; x -= CELL) pen.lineTo(x, edge(x, width) + 0.8);
    pen.closePath();
  };

  const stir = (dt: number) => {
    const { pointer } = state;
    const pace = Math.hypot(pointer.vx, pointer.vy);
    if (!pointer.on || pace <= 20 || Math.abs(pointer.y - surface(pointer.x)) >= 18) return;
    const middle = Math.round(pointer.x / CELL);
    // Water piles up ahead of the pointer and drops behind it.
    for (let i = Math.max(0, middle - 4); i <= Math.min(speed.length - 1, middle + 4); i++) speed[i]! += clamp(pace, 0, 700) * 0.55 * dt * (1 - Math.abs(i - middle) / 5) * (Math.sign(pointer.vx * (i - middle)) || 1);
    if (Math.random() < pace * dt * 0.09) spray.push({ x: pointer.x, y: surface(pointer.x), vx: pointer.vx * 0.2 + between(-26, 26), vy: -between(30, 80), r: between(0.6, 1.4) });
  };
  const ripple = (dt: number) => {
    // Two half steps: the waves stay stable at the slowest frame the stage allows.
    for (let n = 0; n < 2; n++) {
      for (let i = 1; i < height.length - 1; i++) speed[i]! += ((height[i - 1]! + height[i + 1]! - 2 * height[i]!) * 900 - height[i]! * 16 - speed[i]! * 1.5) * dt * 0.5;
      for (let i = 0; i < height.length; i++) height[i] = clamp(height[i]! + speed[i]! * dt * 0.5, -6, 11);
    }
  };
  const sail = (dt: number) => {
    const slope = (surface(boat.x + 6) - surface(boat.x - 6)) / 12;
    boat.v = clamp(boat.v + ((7 * boat.dir - boat.v) * 0.8 + slope * 46) * dt, -90, 90);
    boat.x += boat.v * dt;
    // It turns before either end.
    if (boat.x > state.width - 38) {
      boat.x = state.width - 38;
      boat.dir = -1;
      boat.v = Math.min(boat.v, 0);
    } else if (boat.x < 38) {
      boat.x = 38;
      boat.dir = 1;
      boat.v = Math.max(boat.v, 0);
    }
    boat.facing = ease(boat.facing, boat.dir, dt, 4);
    boat.tilt = ease(boat.tilt, Math.atan(slope) * 0.9 + clamp(boat.v, -60, 60) * 0.004, dt, 7);
  };

  const drawBoat = (pen: Pen) => {
    const { dark } = state;
    const size = lerp(1.12, 0.64, state.low);
    // Never edge-on: a flat boat would vanish as it turns.
    const facing = Math.abs(boat.facing) < 0.15 ? 0.15 * (Math.sign(boat.facing) || 1) : boat.facing;
    pen.save();
    pen.translate(boat.x, surface(boat.x) + 1);
    pen.rotate(boat.tilt);
    pen.scale(size * facing, size);
    pen.strokeStyle = dark ? '#cbb48f' : '#7c5f42';
    pen.lineWidth = 1.1;
    pen.beginPath();
    pen.moveTo(0, -1);
    pen.lineTo(0, -25);
    pen.stroke();
    // Mainsail, jib, pennant.
    pen.strokeStyle = dark ? 'rgba(0,0,0,.18)' : 'rgba(70,95,130,.6)';
    pen.lineWidth = 0.6;
    pen.fillStyle = '#fdfaf2';
    pen.beginPath();
    pen.moveTo(-1.1, -24);
    pen.quadraticCurveTo(-9.5, -13, -11, -4.6);
    pen.lineTo(-1.1, -4.6);
    pen.closePath();
    pen.fill();
    pen.stroke();
    pen.fillStyle = '#ffd98a';
    pen.beginPath();
    pen.moveTo(1.1, -21.5);
    pen.quadraticCurveTo(7.6, -12, 8.6, -4.6);
    pen.lineTo(1.1, -4.6);
    pen.closePath();
    pen.fill();
    pen.stroke();
    pen.fillStyle = '#e4574a';
    pen.beginPath();
    pen.moveTo(0, -25);
    pen.lineTo(-5, -26.6);
    pen.lineTo(0, -28);
    pen.fill();
    // Hull and rail.
    pen.fillStyle = '#d64c41';
    pen.beginPath();
    pen.moveTo(-11.5, -3);
    pen.lineTo(12.5, -3);
    pen.quadraticCurveTo(10, 3.4, 6, 3.4);
    pen.lineTo(-7.4, 3.4);
    pen.quadraticCurveTo(-10.6, 2.6, -11.5, -3);
    pen.fill();
    pen.fillStyle = '#fff4e4';
    pen.fillRect(-11.4, -3.1, 23.6, 1.4);
    pen.restore();
  };

  return {
    size() {
      const cells = Math.ceil(state.width / CELL) + 1;
      height = new Array<number>(cells).fill(0);
      speed = new Array<number>(cells).fill(0);
      boat.x = clamp(boat.x, 38, state.width - 38);
    },
    key() {
      boat.v += 11 * boat.dir;
      const at = Math.round(state.caret / CELL);
      if (speed[at] !== undefined) speed[at] += 26;
    },
    send() {
      boat.v += 90 * boat.dir;
      for (let i = 0; i < speed.length; i++) speed[i]! += 60 * Math.sin(i * 0.22);
      for (let i = 0; i < 6; i++) spray.push({ x: boat.x, y: surface(boat.x), vx: either() * between(10, 50), vy: -between(30, 80), r: between(0.6, 1.4) });
    },
    step(dt) {
      stir(dt);
      ripple(dt);
      sail(dt);
      for (let i = spray.length - 1; i >= 0; i--) {
        const drop = spray[i]!;
        drop.vy += 250 * dt;
        drop.x += drop.vx * dt;
        drop.y += drop.vy * dt;
        if (drop.vy > 0 && drop.y > surface(drop.x)) spray.splice(i, 1);
      }
    },
    glow(pen) {
      const { dark, width } = state;
      // In Dark the light is deep, not bright: --text-muted keeps 4.5:1 where the sun and the sea add up.
      if (dark) wash(pen, width, 44, '30,120,155', 0.3);
      else wash(pen, width, 44, '90,195,220', 0.3);
      const { x } = sun();
      const warm = pen.createRadialGradient(x, 0, 0, x, 0, 46);
      warm.addColorStop(0, dark ? 'rgba(235,120,55,.12)' : 'rgba(255,190,110,.2)');
      warm.addColorStop(1, dark ? 'rgba(235,120,55,0)' : 'rgba(255,190,110,0)');
      pen.fillStyle = warm;
      pen.fillRect(0, 0, width, GLOW);
    },
    draw(pen) {
      const { dark, time, width } = state;
      const { x: sunX, y: sunY, r, halo: reach } = sun();
      behind(pen, width, () => {
        const halo = pen.createRadialGradient(sunX, sunY, 4, sunX, sunY, reach);
        halo.addColorStop(0, dark ? 'rgba(255,170,80,.55)' : 'rgba(255,180,90,.6)');
        halo.addColorStop(0.35, dark ? 'rgba(255,125,85,.2)' : 'rgba(255,160,110,.24)');
        halo.addColorStop(1, 'rgba(255,120,90,0)');
        pen.fillStyle = halo;
        pen.fillRect(-SIDE, -TOP, width + SIDE * 2, TOP + 20);
        const disc = pen.createLinearGradient(0, sunY - r, 0, sunY + r);
        disc.addColorStop(0, '#ffd66b');
        disc.addColorStop(1, '#ff8a4c');
        pen.fillStyle = disc;
        oval(pen, sunX, sunY, r, r);
        water(pen, far);
        pen.fillStyle = dark ? '#2b6f86' : '#8fd3e4';
        pen.fill();
      });
      drawBoat(pen);
      water(pen, surface);
      const deep = pen.createLinearGradient(0, -14, 0, 4);
      deep.addColorStop(0, dark ? '#48a7bd' : '#8fdcea');
      deep.addColorStop(1, dark ? '#1f5f78' : '#4db4d0');
      pen.fillStyle = deep;
      pen.fill();
      // Foam along the crest, then the sun's path on the water.
      pen.strokeStyle = dark ? 'rgba(214,247,252,.75)' : 'rgba(255,255,255,.95)';
      pen.lineWidth = 1;
      pen.beginPath();
      for (let x = 12; x <= width - 12; x += CELL) pen.lineTo(x, surface(x) + 0.6);
      pen.stroke();
      pen.strokeStyle = dark ? 'rgba(255,205,130,.85)' : 'rgba(255,196,96,.95)';
      pen.lineWidth = 0.9;
      for (let i = 0; i < 11; i++) {
        const shine = Math.sin(time * 2.1 + i * 1.9);
        if (shine < -0.1) continue;
        const x = sunX + Math.sin(i * 2.7 + time * 0.4) * (6 + i * 1.7);
        const y = surface(x) + 1.8 + (i % 4) * 1.7;
        pen.globalAlpha = 0.3 + shine * 0.6;
        pen.beginPath();
        pen.moveTo(x - 2.4 - shine * 2, y);
        pen.lineTo(x + 2.4 + shine * 2, y);
        pen.stroke();
      }
      pen.globalAlpha = 1;
      pen.fillStyle = dark ? '#d4f3f9' : '#79cbe0';
      for (const drop of spray) oval(pen, drop.x, drop.y, drop.r, drop.r);
    },
  };
};
