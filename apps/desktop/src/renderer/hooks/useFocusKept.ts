import { useEffect, useRef, type RefObject } from 'react';

// Focus outlives its control (`specs/account-settings.feature.md`, `ai-answers.feature.md`, `site-crawl.feature.md` and
// `screenshot.feature.md`). Pressing a button often takes it away or disables it (Pause, Try again, Undo at the
// last step); focus then falls to the page's body, out of reach of the sheet's Esc and shortcuts. While `active`,
// this puts it where `to` says. Focus the user has moved stays: only focus that fell is caught.

/**
 * Where the focus is as an operation starts. The answer, asked when it ends, says whether the operation may take it:
 * the user has left it there, or its control went away and it fell to the page's body.
 */
export function focusFrom(): () => boolean {
  const from = document.activeElement;
  return () => {
    const now = document.activeElement;
    return now === from || now === null || now === document.body;
  };
}

/**
 * `to`: what takes focus from a control that is gone or disabled, given the nearest element around it that is
 * still there (`null`: nothing does).
 */
export function useFocusKept(root: RefObject<HTMLElement | null>, to: (near: Element) => HTMLElement | null | undefined, active = true): void {
  const latest = useRef(to);
  latest.current = to;
  useEffect(() => {
    const box = root.current;
    if (!active || box === null) return;
    let held: HTMLElement | null = null;
    /** What was around `held`, nearest first: once it is gone it no longer says. */
    let around: Element[] = [];
    const onFocusIn = (event: FocusEvent) => {
      held = event.target as HTMLElement;
      around = [];
      for (let el = held.parentElement; el !== null && box.contains(el); el = el.parentElement) around.push(el);
    };
    const usable = (el: HTMLElement) => el.isConnected && !el.matches(':disabled');
    // Focus that leaves on purpose lets the control go. A control's removal blurs it too, with nowhere to go and while
    // it is still in the document: only once that call is over does it tell. (Another window's focus is no leaving.)
    const onFocusOut = (event: FocusEvent) => {
      const left = held;
      if (event.relatedTarget !== null) held = null;
      else
        queueMicrotask(() => {
          if (held === left && left !== null && usable(left) && document.activeElement !== left) held = null;
        });
    };
    const observer = new MutationObserver(() => {
      if (held === null || usable(held)) return;
      const focused = document.activeElement;
      const moved = focused !== null && focused !== document.body && focused !== held;
      held = null;
      if (moved) return;
      latest.current(around.find((el) => el.isConnected) ?? box)?.focus();
    });
    box.addEventListener('focusin', onFocusIn);
    box.addEventListener('focusout', onFocusOut);
    observer.observe(box, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
    return () => {
      box.removeEventListener('focusin', onFocusIn);
      box.removeEventListener('focusout', onFocusOut);
      observer.disconnect();
    };
  }, [root, active]);
}
