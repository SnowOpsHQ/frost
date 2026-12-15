import { tabs } from "./tabs";

const demo = document.querySelector<HTMLElement>(".demo")!;
const sheet = demo.querySelector<HTMLElement>(".sheet")!;
const toggle = demo.querySelector<HTMLButtonElement>(".toggle-panel")!;
const agent = demo.querySelector<HTMLButtonElement>(".sparkle")!;
const profile = demo.querySelector<HTMLButtonElement>(".profile")!;
const rail = demo.querySelectorAll<HTMLButtonElement>("[data-audit]");
const devices = demo.querySelectorAll<HTMLButtonElement>("[data-device]");
let audit = "0";
let device = "Phone";

function collapse(closed: boolean) {
  demo.classList.toggle("collapsed", closed);
  toggle.setAttribute("aria-expanded", String(!closed));
}

function showExample(id: string) {
  collapse(false);
  const view = id === "audit" ? `audit-${audit}` : id;
  sheet.querySelectorAll<HTMLElement>("[data-view]").forEach(el => {
    el.hidden = el.dataset.view !== view;
  });
  sheet.scrollTop = 0;
  demo.dataset.device = id === "render" ? device : "";
  for (const button of rail) {
    button.setAttribute("aria-pressed", String(id === "audit" && button.dataset.audit === audit));
  }
  agent.setAttribute("aria-pressed", String(id === "agent"));
  profile.setAttribute("aria-pressed", String(id === "render"));
}

const select = tabs(document.querySelector(".feature-tabs")!, id => {
  if (id === "audit") audit = "0";
  showExample(id);
});

for (const button of rail) {
  button.addEventListener("click", () => {
    select("audit");
    audit = button.dataset.audit!;
    showExample("audit");
  });
}
for (const button of devices) {
  button.addEventListener("click", () => {
    device = button.dataset.device!;
    demo.dataset.device = device;
    for (const item of devices) item.setAttribute("aria-pressed", String(item === button));
  });
}

toggle.addEventListener("click", () => collapse(!demo.classList.contains("collapsed")));
agent.addEventListener("click", () => select(agent.getAttribute("aria-pressed") === "true" ? "audit" : "agent"));
profile.addEventListener("click", () => select(profile.getAttribute("aria-pressed") === "true" ? "audit" : "render"));

sheet.addEventListener("click", event => {
  const target = event.target as Element;
  if (target.closest(".collapse")) {
    collapse(true);
    toggle.focus({ preventScroll: true });
  }
  if (target.closest(".refresh")) {
    sheet.querySelectorAll<HTMLDetailsElement>("details[name=finding]").forEach(row => row.open = false);
    sheet.scrollTop = 0;
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      target.closest(".refresh")!.querySelector("svg")!.animate(
        [{ transform: "rotate(0)" }, { transform: "rotate(360deg)" }], { duration: 460, easing: "ease-out" },
      );
    }
  }
});
sheet.addEventListener("toggle", event => {
  const row = event.target;
  if (!(row instanceof HTMLDetailsElement) || !row.open) return;
  const overhang = row.getBoundingClientRect().bottom - sheet.getBoundingClientRect().bottom;
  if (overhang > 0) sheet.scrollTop += overhang + 4;
}, true);
