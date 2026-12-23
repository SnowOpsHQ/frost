import { tabs } from "./tabs";

const demo = document.querySelector<HTMLElement>(".demo")!;
const agent = demo.querySelector<HTMLButtonElement>(".agent")!;
const render = demo.querySelector<HTMLButtonElement>(".render")!;
const rail = demo.querySelectorAll<HTMLButtonElement>("[data-panel]");
const shots = new Map([...demo.querySelectorAll<HTMLElement>("[data-shot]")].map(el => [el.dataset.shot!, el]));
const tabList = document.querySelector<HTMLElement>(".feature-tabs")!;
let latest = 0;

/** Fetches a capture that is still hidden, so it can replace the current one without a gap. */
function load(shot: string) {
  const image = shots.get(shot)!.querySelector("img")!;
  image.loading = "eager";
  return image.decode().then(() => true, () => false);
}

/** Shows a feature's capture, or the audit with another panel of the rail open. */
async function show(view: string, panel = "overview") {
  let overlay = view === "audit" && panel !== "overview" ? `panel-${panel}` : "";
  const turn = ++latest;
  const [, ready] = await Promise.all([load(view), !overlay || load(overlay)]);
  if (turn !== latest) return;
  if (!ready) {
    // Keep the panel that is open if this one can't be fetched.
    if (demo.dataset.view === view) return;
    panel = "overview";
    overlay = "";
  }
  const open = view === "audit" ? panel : { history: "changes", render: "javascript" }[view];
  for (const button of rail) button.setAttribute("aria-pressed", String(button.dataset.panel === open));
  agent.setAttribute("aria-pressed", String(view === "agent"));
  render.setAttribute("aria-pressed", String(view === "render"));
  const before = tabList.getBoundingClientRect().top;
  demo.dataset.view = view;
  for (const [id, el] of shots) el.hidden = id !== view && id !== overlay;
  // Phone crops differ in height. Keep the tabs under the finger that chose one.
  const moved = tabList.getBoundingClientRect().top - before;
  if (Math.abs(moved) > 1) scrollBy({ top: moved, behavior: "instant" });
}

const select = tabs(tabList, id => void show(id));

for (const button of rail) {
  const panel = button.dataset.panel!;
  button.addEventListener("click", () => {
    if (panel === "changes") return select("history");
    select("audit");
    void show("audit", panel);
  });
  button.addEventListener("pointerenter", () => {
    if (shots.has(`panel-${panel}`)) void load(`panel-${panel}`);
  });
}
agent.addEventListener("click", () => select(agent.getAttribute("aria-pressed") === "true" ? "audit" : "agent"));
render.addEventListener("click", () => select(render.getAttribute("aria-pressed") === "true" ? "audit" : "render"));
for (const tab of document.querySelectorAll(".feature-tabs [role=tab]")) {
  tab.addEventListener("pointerenter", () => void load(tab.id));
}

// Reflect the pointer in the decorative rim without placing a hit target over the demo.
const reveal = new IntersectionObserver(([entry]) => {
  if (!entry.isIntersecting) return;
  document.body.classList.add("crystallize");
  reveal.disconnect();
}, { threshold: .18 });
reveal.observe(demo);

const ice = demo.querySelector<HTMLElement>(".ice")!;
const motion = matchMedia("(prefers-reduced-motion: no-preference)");
demo.addEventListener("pointermove", event => {
  if (event.pointerType === "touch" || !motion.matches) return;
  const box = ice.getBoundingClientRect();
  ice.style.setProperty("--x", event.clientX - box.left + "px");
  ice.style.setProperty("--y", event.clientY - box.top + "px");
  ice.classList.add("lit");
});
demo.addEventListener("pointerleave", () => ice.classList.remove("lit"));
