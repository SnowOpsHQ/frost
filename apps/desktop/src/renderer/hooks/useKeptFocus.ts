import { useEffect, type RefObject } from 'react';

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])';

/** Where an element stood: its place in its parent, then its parent's, up to the sheet. */
interface Place {
  readonly element: Element;
  readonly parent: Element;
  readonly index: number;
}

function placesOf(target: Element, sheet: Element): Place[] {
  const places: Place[] = [];
  for (let element = target; element !== sheet; ) {
    const parent = element.parentElement;
    if (parent === null) return [];
    places.push({ element, parent, index: [...parent.children].indexOf(element) });
    element = parent;
  }
  return places;
}

/** The control nearest to where the focused one was: the same one of its neighbour first (a list's next Remove). */
function nearest(places: readonly Place[], testId: string | undefined): HTMLElement | null {
  for (const { element, parent, index } of places) {
    if (!parent.isConnected) continue;
    // What took its place, then what stood before it (a parent that is still there was searched already).
    const beside = [element.isConnected ? undefined : parent.children[index], element.isConnected ? parent.children[index + 1] : undefined, parent.children[index - 1]].filter((other) => other !== undefined);
    const same = testId === undefined ? undefined : beside.map((other) => [other, ...other.querySelectorAll('[data-testid]')].find((inner) => (inner as HTMLElement).dataset['testid'] === testId)).find((found) => found !== undefined);
    const found = same ?? beside.map((other) => (other.matches(FOCUSABLE) ? other : other.querySelector(FOCUSABLE))).find((other) => other !== null);
    if (found) return found as HTMLElement;
  }
  return null;
}

/**
 * Keeps keyboard focus in a sheet when its focused control goes (a removed row, a form that closes):
 * otherwise focus falls to the body, where Esc no longer closes the sheet. It goes to the control nearest to
 * where the gone one was, else to the sheet (which must take focus: `tabIndex={-1}`). A component that
 * knows a better place focuses it itself, in the same render: then this does nothing.
 */
export function useKeptFocus(sheet: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const root = sheet.current;
    if (root === null) return;
    let places: Place[] = [];
    let testId: string | undefined;
    const remember = () => {
      const focused = document.activeElement;
      if (!(focused instanceof HTMLElement) || focused === root || !root.contains(focused)) return;
      places = placesOf(focused, root);
      testId = focused.dataset['testid'];
    };
    const observer = new MutationObserver(() => {
      const lost = places[0];
      if (lost !== undefined && !lost.element.isConnected && (document.activeElement === null || document.activeElement === document.body)) (nearest(places, testId) ?? root).focus();
      // Its neighbours may have changed: the place is the one it has now.
      remember();
    });
    remember();
    root.addEventListener('focusin', remember);
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      root.removeEventListener('focusin', remember);
    };
  }, [sheet]);
}
