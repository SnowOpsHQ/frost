import { useLayoutEffect, useRef } from 'react';

/**
 * Focus for a control that goes away once what it asked for arrives (Retry, Load more, Cancel). Call the
 * answered function as it is pressed: when `key` next changes and the control is gone, the focus lost with
 * it moves to `next()`. It is never taken from where the user moved it meanwhile.
 */
export function useFocusNext(key: unknown, next: () => HTMLElement | null): () => void {
  const pressed = useRef<Element | null>(null);
  const latest = useRef(next);
  latest.current = next;
  useLayoutEffect(() => {
    if (pressed.current === null || pressed.current.isConnected) return;
    pressed.current = null;
    if (document.activeElement === null || document.activeElement === document.body) latest.current()?.focus();
  }, [key]);
  return () => {
    pressed.current = document.activeElement;
  };
}
