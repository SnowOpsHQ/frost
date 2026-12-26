import { useEffect, type RefObject } from 'react';

// Keyboard focus in the Agent Panel when its control goes (spec `agent-panel.feature.md`, Focus is never lost). A
// button that disables itself while it works, a row that is deleted, a form that closes: the browser drops focus to
// the page's body, where neither Escape nor Tab does what it does in the panel.

const HELD = 'data-focus-held';

/** The box that holds focus, and what it holds it for: the control that lost it, then the boxes that were around that. */
let held: { readonly box: HTMLElement; readonly path: readonly Element[] } | null = null;

/** Whether focus is nobody's to lose: nowhere, or held for a control that was in `within` (a selector). */
export function focusIsNowhere(within: string): boolean {
  const active = document.activeElement;
  return active === null || active === document.body || (active === held?.box && held.path.some((el) => el.matches(within)));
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
    const letGo = () => {
      held?.box.removeAttribute(HELD);
      held?.box.removeAttribute('tabindex');
      held = null;
    };
    const onFocusIn = () => {
      if (document.activeElement !== held?.box) letGo();
      path = [];
      for (let el = document.activeElement; el !== null && root.contains(el); el = el.parentElement) path.push(el);
    };
    const onFocusOut = (event: FocusEvent) => {
      if (path.length === 0) return;
      const from = event.target as Element;
      const to = event.relatedTarget;
      // A disabled control may still be focused when check() moves
      // focus to its box. Keep the box focusable through that transfer.
      if (to === held?.box) return;
      // A menu opened from it: focus comes back to it.
      if (to instanceof Element) {
        if (to.closest('[data-slot="dropdown-menu-content"], [data-slot="popover-content"]')) return;
        // A portal can unmount between blur and focusin. Its removal
        // must not send focus to the opener during a deliberate move.
        path = [];
        letGo();
        return;
      }
      // Let go by the user, not taken away. (A window that loses focus keeps its active element.)
      queueMicrotask(() => {
        if (path[0] !== from || document.activeElement === from || !usable(from)) return;
        path = [];
        letGo();
      });
    };
    const check = () => {
      const active = document.activeElement;
      const control = held?.path[0];
      if (active === held?.box && control !== undefined && usable(control)) return (control as HTMLElement).focus({ preventScroll: true });
      const lost = path[0];
      if (lost === undefined || (active !== null && active !== document.body && (active !== lost || usable(lost)))) return;
      const box = path.find(usable) as HTMLElement | undefined;
      // Put elsewhere in its list, it lost focus and nothing else.
      if (box === undefined || box === lost) return box?.focus({ preventScroll: true });
      letGo();
      held = { box, path };
      box.setAttribute(HELD, '');
      box.tabIndex = -1;
      box.focus({ preventScroll: true });
    };
    const observer = new MutationObserver(check);
    observer.observe(root, { childList: true, subtree: true, attributeFilter: ['disabled', 'hidden'] });
    // A menu that closes is removed from the body.
    observer.observe(document.body, { childList: true });
    // A request that opens the panel has its card take focus before this listens.
    onFocusIn();
    root.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut, true);
    return () => {
      observer.disconnect();
      root.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut, true);
      letGo();
    };
  }, [area, present]);
}
