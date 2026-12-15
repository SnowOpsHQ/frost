import "../styles/prism.css";

const nav = document.querySelector<HTMLElement>(".prism-nav")!;
const button = nav.querySelector<HTMLButtonElement>("#prism")!;
const group = nav.querySelector<HTMLElement>("#prism-links")!;
const links = [...group.querySelectorAll("a")];
const jewel = button.querySelector("img")!;
const dots = button.querySelectorAll("i");
const glint = button.querySelector<HTMLElement>(".glint")!;
const veil = nav.querySelector<HTMLElement>(".frosted-fan")!;
const guide = nav.querySelector<SVGGElement>(".orbit-line")!;
const arc = guide.querySelector("path")!;
const streams = nav.querySelectorAll<SVGPathElement>(".streams path");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const phone = matchMedia("(width <= 812px)");
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const wave = (x: number) => Math.sin(Math.PI * clamp(x));

let progress = 0,
  frame = 0,
  last = 0,
  timer = 0;
let open = false,
  pinned = false;
let origin: number, radius: number;
const items = links.map((link, i) => ({
  link,
  x: 0,
  y: 0,
  stream: streams[i],
  caption: link.querySelector<HTMLElement>(".caption")!,
  shine: link.querySelector<HTMLElement>(".shine")!,
}));

function layout() {
  const w = window.innerWidth,
    h = window.innerHeight;
  // Large text and short landscape viewports need a scrollable arrangement.
  nav.toggleAttribute("data-list", w < 300 || h < 285 || items[2].caption.offsetWidth > (phone.matches ? 82 : 98));
  origin = button.offsetWidth / 2;
  radius = group.querySelector<HTMLElement>(".drop")!.offsetWidth / 2;
  // On small screens mirror two pairs around the vertical. On desktop bring
  // Changelog a little closer to GitHub when space for the labels gets tight.
  const rx = phone.matches
    ? Math.min(218, (w / 2 - Math.min(50, w * 0.14)) / Math.cos(Math.PI / 6))
    : Math.min(274, Math.max(187, w * 0.181));
  const ry = phone.matches
    ? Math.min(212, Math.max(147, w * 0.45), Math.max(112, h - 125))
    : Math.min(Math.max(154, h - 132), Math.max(173, Math.min(w * 0.152, 225)));
  const angles = phone.matches
    ? [30, 70, 110, 150].map((degrees) => (degrees * Math.PI) / 180)
    : [0, 0.5, 1.016 + Math.max(0, 207 - rx) * 0.0027, Math.PI / 2];
  nav.style.setProperty("--rx", rx + "px");
  nav.style.setProperty("--ry", ry + "px");
  const inset = phone.matches ? 0.735 : 0.806;
  const beads = guide.querySelectorAll("circle");
  items.forEach((item, i) => {
    item.x = -Math.cos(angles[i]) * rx;
    item.y = Math.sin(angles[i]) * ry;
    beads[i].setAttribute("cx", String(item.x * inset));
    beads[i].setAttribute("cy", String(item.y * inset));
  });
  const point = (i: number) => [items[i].x * inset, items[i].y * inset].join(" ");
  arc.setAttribute("d", `M ${point(0)} A ${rx * inset} ${ry * inset} 0 0 0 ${point(3)}`);
  draw();
}

// Draw the short-lived strands of glass between the prism and each droplet.
function strand(path: SVGPathElement, x: number, y: number, size: number, t: number) {
  const distance = Math.hypot(x, y);
  if (t >= 0.65 || distance < origin * 0.62) {
    path.removeAttribute("d");
    return;
  }
  const neck = 1 - ease((t - 0.23) / 0.41);
  const start = origin * 0.81,
    end = distance - radius * size * 0.66;
  const base = origin * (0.09 + 0.29 * neck),
    lip = radius * size * (0.12 + 0.47 * neck);
  const mid = (start + end) / 2,
    thin = neck * neck * base * 0.56;
  path.setAttribute("transform", `rotate(${(Math.atan2(y, x) * 180) / Math.PI})`);
  path.style.opacity = String(ease((distance - origin * 0.62) / 12) * ease((0.65 - t) / 0.25));
  path.setAttribute(
    "d",
    `M${start} ${-base} Q${start} ${-thin} ${mid} ${-thin}
    T${end} ${-lip} V${lip} Q${end} ${thin} ${mid} ${thin} T${start} ${base} Z`,
  );
}

function positionOrb() {
  const offset = window.scrollY;
  const depth = !phone.matches ? 0 : reduced.matches ? Number(offset >= 36) : ease((offset - 4) / 64);
  button.style.setProperty("--tuck", String(depth * (1 - ease(progress / 0.31))));
  return depth;
}

function draw() {
  // Let a tucked prism return to the page before the fan separates.
  const lead = 0.19 * positionOrb();
  const t = clamp((progress - lead) / (1 - lead));
  veil.style.opacity = String(ease(progress / 0.7));
  const trail = ease((t - 0.31) / 0.57);
  guide.style.opacity = String(trail);
  arc.style.strokeDasharray = phone.matches ? trail + " 1" : "1";
  arc.style.strokeDashoffset = String(phone.matches ? (trail - 1) / 2 : 1 - trail);

  items.forEach(({ link, x, y, stream, caption, shine }, i) => {
    const delay = phone.matches ? (i === 1 || i === 2 ? 0 : 0.093) : 0.058 * i;
    const u = clamp((t - delay) / (phone.matches ? 0.907 : 0.826));
    const p = u * u * (2.1 - 1.1 * u);
    const travel = 1 - (1 - p) ** 2.95 * Math.cos(3.74 * p);
    const size = 0.17 + 0.83 * ease(u / 0.55) + 0.042 * wave((u - 0.45) / 0.55);
    const angle = Math.atan2(y, x),
      stretch = 1 + 0.28 * wave(u / 0.6);
    const move = `translate(calc(-50% + ${x * travel}px), ${y * travel}px)`;
    link.style.transform =
      u === 1
        ? move
        : move + ` rotate(${angle}rad) scale(${stretch * size},${size / Math.sqrt(stretch)}) rotate(${-angle}rad)`;
    link.style.opacity = String(ease(u / 0.2));
    link.style.pointerEvents = open && u > 0.48 ? "auto" : "none";
    const label = ease((u - 0.449) / 0.328);
    caption.style.opacity = String(label);
    caption.style.translate = `0 ${6 * (1 - label)}px`;
    shine.style.backgroundPosition = `${112 - 127 * ease((u - 0.19) / 0.78)}% center`;
    strand(stream, x * travel, y * travel, size, u);
  });
  jewel.style.transform = `rotate(${-60 * ease(t * 1.15) - wave(t) * 8}deg) scale(${1 + 0.06 * wave(t)})`;
  button.style.transform = `translateY(-50%) scale(${1 - 0.064 * wave(t * 2) + 0.022 * wave(t)})`;
  glint.style.backgroundPosition = `${112 - 128 * t}% center`;
  dots[1].style.opacity = String(1 - ease(t * 2));
  const cross = ease((t - 0.14) / 0.53);
  for (const sign of [-1, 1]) {
    dots[sign + 1].style.transform = `translateX(${-sign * origin * 0.21 * cross}px) rotate(${sign * 45 * cross}deg)
      scale(${1 + cross * 2.1}, ${1 - 0.43 * cross})`;
  }
}

function tick(time: number) {
  progress = clamp(progress + Math.min(42, time - last) / (open ? 705 : -415));
  last = time;
  draw();
  frame = progress === Number(open) ? 0 : requestAnimationFrame(tick);
}

function finish() {
  cancelAnimationFrame(frame);
  frame = 0;
  progress = Number(open);
  draw();
}

function toggle(next: boolean, pin = false) {
  clearTimeout(timer);
  pinned = next && pin;
  if (next === open) return;
  open = next;
  button.setAttribute("aria-expanded", String(open));
  button.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
  nav.toggleAttribute("data-open", open);
  group.inert = !open;
  if (reduced.matches) finish();
  else if (!frame) {
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }
}

function leave() {
  clearTimeout(timer);
  if (!pinned && !group.contains(document.activeElement)) timer = window.setTimeout(() => toggle(false), 255);
}
button.addEventListener("pointerenter", (event) => {
  if (event.pointerType === "mouse" && !pinned) toggle(true);
});
nav.addEventListener("pointerleave", leave);
nav.addEventListener("pointerover", (event) => {
  if (event.target !== veil) clearTimeout(timer);
  else if (event.pointerType === "mouse") leave();
});
button.addEventListener("click", (event) => {
  // A mouse click can arrive just after hover has started opening the fan.
  const mouse = event instanceof PointerEvent && event.pointerType === "mouse";
  toggle(!open || (mouse && !pinned && progress < 0.72), !mouse);
});
nav.addEventListener("keydown", (event) => {
  const key = event.key;
  if (!["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft", "Home", "End"].includes(key)) return;
  event.preventDefault();
  toggle(true, true);
  const reverse = key === "ArrowUp" || key === "ArrowLeft";
  const index = links.findIndex((link) => link === document.activeElement);
  const next =
    index < 0 ? (reverse ? links.length - 1 : 0) : (index + (reverse ? -1 : 1) + links.length) % links.length;
  const link = links[key === "Home" ? 0 : key === "End" ? links.length - 1 : next];
  link.focus({ preventScroll: !nav.hasAttribute("data-list") });
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !open) return;
  if (nav.contains(document.activeElement)) button.focus({ preventScroll: true });
  toggle(false);
});
nav.addEventListener("focusout", (event) => {
  if (!(event.relatedTarget instanceof Node && nav.contains(event.relatedTarget))) toggle(false);
});
// Leave the backdrop in place through touchend so the tap cannot reach a download link.
nav.addEventListener("click", (event) => {
  if (event.target === veil || event.target === nav.querySelector(".crossing")) toggle(false);
});
document.addEventListener("pointerdown", (event) => {
  if (open && event.target instanceof Node && !nav.contains(event.target)) toggle(false);
});
group.addEventListener("click", () => toggle(false));
window.addEventListener(
  "scroll",
  () => {
    if (phone.matches && !open) positionOrb();
  },
  { passive: true },
);
window.addEventListener("resize", layout);
new ResizeObserver(layout).observe(items[2].caption);
window.addEventListener("pageshow", layout);
reduced.addEventListener("change", finish);
group.inert = true;
button.hidden = false;
layout();
