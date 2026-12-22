import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPromptArming } from '../prompt-arming';

/**
 * Allow / Block arming (clickjacking): disarmed on mount (a new bar, prompt or shown tab: the bar
 * is keyed by both), whenever the chrome's window regains focus or becomes visible, and for as
 * long as the bar is `covered` (the tab's fullscreen page lies over it), restarting once it is not.
 * `delayMs` (read on mount) defaults to `PROMPT_ARMING_DELAY_MS`. With `answers` (their box), it also starts again
 * when they move or change size: a permission bar the page opens, a window or a drawer resized.
 */
export function usePromptArmed(covered: boolean, delayMs?: number, answers?: RefObject<HTMLElement | null>): boolean {
  const [armed, setArmed] = useState(false);
  const arming = useRef<ReturnType<typeof createPromptArming> | null>(null);
  useEffect(() => {
    const created = createPromptArming(setArmed, delayMs);
    arming.current = created;
    const disarm = () => created.disarm();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') created.disarm();
    };
    window.addEventListener('focus', disarm);
    document.addEventListener('visibilitychange', onVisibility);
    // Nothing moves them without some box around them changing size.
    const box = answers?.current ?? null;
    const place = () => {
      const { x, y, width, height } = box!.getBoundingClientRect();
      return `${x} ${y} ${width} ${height}`;
    };
    let last = box === null ? '' : place();
    const moves =
      box === null || typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            const next = place();
            if (next !== last) created.disarm();
            last = next;
          });
    for (let el = box; el !== null; el = el.parentElement) moves?.observe(el);
    return () => {
      moves?.disconnect();
      window.removeEventListener('focus', disarm);
      document.removeEventListener('visibilitychange', onVisibility);
      created.dispose();
      arming.current = null;
    };
  }, []);
  useEffect(() => arming.current?.setCovered(covered), [covered]);
  // Covered counts at once (the effect above disarms only after this render).
  return armed && !covered;
}
