import { useLayoutEffect, useState, type RefObject } from 'react';

/**
 * Hold an inert dock at its final width through its short exit. Only then resize the native
 * Page Card, once. A rapid reopen invalidates the completion, reduced motion skips the hold.
 */
export function useExitPresence(open: boolean, ref: RefObject<HTMLElement | null>): boolean {
  const [present, setPresent] = useState(open);
  useLayoutEffect(() => {
    if (open) {
      setPresent(true);
      return;
    }
    const exit = ref.current?.getAnimations?.().find((a) => 'animationName' in a && a.animationName === 'dock-out');
    if (!exit) {
      setPresent(false);
      return;
    }
    let current = true;
    const finish = () => {
      if (current) setPresent(false);
    };
    void exit.finished.then(finish, finish);
    return () => { current = false; };
  }, [open, ref]);
  return open || present;
}
