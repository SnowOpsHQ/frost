import { useEffect, useRef, type RefObject } from 'react';

// Focus outlives its control (`specs/account-settings.feature.md`, `ai-answers.feature.md`, `site-crawl.feature.md` and
// `screenshot.feature.md`). Pressing a button often takes it away or disables it (Pause, Try again, Undo at the
// last step); focus then falls to the page's body, out of reach of the sheet's Esc and shortcuts. While `active`,
// this puts it where `to` says. Focus the user has moved stays: only focus that fell is caught.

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
    const observer = new MutationObserver(() => {
      if (held === null || (held.isConnected && !held.matches(':disabled'))) return;
      const focused = document.activeElement;
      if (focused !== null && focused !== document.body && focused !== held) return;
      held = null;
      latest.current(around.find((el) => el.isConnected) ?? box)?.focus();
    });
    box.addEventListener('focusin', onFocusIn);
    observer.observe(box, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
    return () => {
      box.removeEventListener('focusin', onFocusIn);
      observer.disconnect();
    };
  }, [root, active]);
}
