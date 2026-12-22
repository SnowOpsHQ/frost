import { useEffect, type RefObject } from 'react';

// Keyboard focus in the Agent Panel when its control goes (spec `agent-panel.feature.md`, Focus is never lost). A
// button that disables itself while it works, a row that is deleted, a form that closes: the browser drops focus to
// the page's body, where neither Escape nor Tab does what it does in the panel.

const HELD = 'data-focus-held';

/** Whether focus is on no control: nowhere, or on the box that holds it (`useHeldFocus`). */
export function focusIsNowhere(): boolean {
  const active = document.activeElement;
  return active === null || active === document.body || active.hasAttribute(HELD);
}

const usable = (el: Element) => el.isConnected && !el.matches(':disabled') && el.closest('[hidden]') === null;

/**
 * Holds focus in `area` when the focused control is removed, disabled or hidden: on the nearest box around it that is
 * still there, so Tab goes on from the same place and Escape is heard. Never on another control, which the key still
 * down could press. A control that was only disabled has focus again when it can take it, unless the user moved on. A
 * component that knows a better place focuses it itself (`focusIsNowhere`). `present`: whether `area` is rendered.
 */
export function useHeldFocus(area: RefObject<HTMLElement | null>, present: boolean): void {
  useEffect(() => {
    const root = area.current;
    if (root === null) return;
    /** What has focus, then the boxes around it, out to `root` (read while it is there). */
    let path: Element[] = [];
    let held: { readonly box: HTMLElement; readonly control: Element } | null = null;
    const letGo = () => {
      held?.box.removeAttribute(HELD);
      held?.box.removeAttribute('tabindex');
      held = null;
    };
    const onFocusIn = (event: FocusEvent) => {
      if (held !== null && event.target !== held.box) letGo();
      path = [];
      for (let el = event.target as Element | null; el !== null && root.contains(el); el = el.parentElement) path.push(el);
    };
    const onFocusOut = (event: FocusEvent) => {
      const from = event.target as Element;
      // A menu opened from it: focus comes back to it.
      if ((event.relatedTarget as Element | null)?.closest('[data-slot="dropdown-menu-content"], [data-slot="popover-content"]')) return;
      // Let go by the user, not taken away. (A window that loses focus keeps its active element.)
      queueMicrotask(() => {
        if (path[0] !== from || document.activeElement === from || !usable(from)) return;
        path = [];
        letGo();
      });
    };
    const check = () => {
      const active = document.activeElement;
      if (held !== null && active === held.box && usable(held.control)) return (held.control as HTMLElement).focus({ preventScroll: true });
      const lost = path[0];
      if (lost === undefined || usable(lost) || (active !== null && active !== document.body && active !== lost)) return;
      const box = path.slice(1).find(usable) as HTMLElement | undefined;
      if (box === undefined) return;
      letGo();
      held = { box, control: lost };
      box.setAttribute(HELD, '');
      box.tabIndex = -1;
      box.focus({ preventScroll: true });
    };
    const observer = new MutationObserver(check);
    observer.observe(root, { childList: true, subtree: true, attributeFilter: ['disabled', 'hidden'] });
    // A menu that closes is removed from the body.
    observer.observe(document.body, { childList: true });
    root.addEventListener('focusin', onFocusIn);
    root.addEventListener('focusout', onFocusOut);
    return () => {
      observer.disconnect();
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('focusout', onFocusOut);
      letGo();
    };
  }, [area, present]);
}
