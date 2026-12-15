// Use one tab stop per group. Selection can also change via find-in-page or the demo.
export function tabs(group: HTMLElement, onChange?: (id: string) => void) {
  const vertical = group.getAttribute("aria-orientation") === "vertical";
  const items = Array.from(group.querySelectorAll<HTMLButtonElement>('[role="tab"]'), button => ({
    button,
    panel: document.querySelector<HTMLElement>(`[role="tabpanel"][aria-labelledby="${button.id}"]`)!,
  }));

  function select(id: string) {
    for (const { button, panel } of items) {
      const selected = button.id === id;
      button.setAttribute("aria-selected", String(selected));
      button.tabIndex = selected ? 0 : -1;
      panel.hidden = selected ? false : "until-found";
    }
    // Keep selection changes local to the tab strip, including changes from the demo.
    const active = items.find(item => item.button.id === id)?.button;
    if (active && group.scrollWidth > group.clientWidth) {
      const start = active.getBoundingClientRect().left - group.getBoundingClientRect().left;
      const end = start + active.offsetWidth - group.clientWidth;
      group.scrollLeft += Math.min(0, start) + Math.max(0, end);
    }
    onChange?.(id);
  }

  items.forEach(({ button, panel }, i) => {
    if (panel.hidden) panel.hidden = "until-found";
    panel.addEventListener("beforematch", () => select(button.id));
    button.addEventListener("click", () => select(button.id));
    button.addEventListener("keydown", event => {
      const next = {
        [vertical ? "ArrowDown" : "ArrowRight"]: (i + 1) % items.length,
        [vertical ? "ArrowUp" : "ArrowLeft"]: (i + items.length - 1) % items.length,
        Home: 0,
        End: items.length - 1,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      select(items[next].button.id);
      items[next].button.focus();
    });
  });
  return select;
}
