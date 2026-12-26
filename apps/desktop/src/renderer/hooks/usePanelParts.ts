import { useLayoutEffect, useState, type RefObject } from 'react';

// Two things the SEO Panels do for a reader who cannot see them change (acceptance
// `seo-panels.feature.md`, Panels): say a change once, and keep the focus somewhere useful.

/**
 * What a live region says: `text` as it was when `key` last changed, nothing before that. `key`: what
 * is worth saying (a filter the reader set, a check that began or ended). What `text` counts may move on
 * its own in between: that is not said, and what was said, no longer so, is cleared. `null`: not known
 * yet; the first key after it is how things were, not a change.
 */
export function useSaid(key: string | null, text: string): string {
  const [said, setSaid] = useState({ key, text: '' });
  const next = said.key !== key ? (said.key === null ? '' : text) : said.text === text ? text : '';
  if (said.key !== key || said.text !== next) setSaid({ key, text: next });
  return next;
}

const CONTROLS = 'button, summary, input, select, textarea, [tabindex]';
const gone = (el: Element) => !el.isConnected || el.matches(':disabled') || el.closest('[inert]') !== null;

/**
 * When the control in `area` that has the focus goes, or is disabled, with a render of the caller, `next`
 * takes it, else the control before it that is still there, else the panel's first, else the sheet's Audit.
 */
export function useFocusFallback(area: RefObject<HTMLElement | null>, next?: () => HTMLElement | null | undefined): void {
  const root = area.current;
  const at = document.activeElement;
  const held = at && root?.contains(at) ? at : null;
  // Snapshot predecessors while they are still in the DOM. Typing above a table must
  // not query or compare every control in the rows following the input.
  const before: HTMLElement[] = [];
  if (held && root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    walker.currentNode = held;
    for (let el = walker.previousNode(); el && el !== root; el = walker.previousNode()) {
      if (el instanceof HTMLElement && el.matches(CONTROLS)) before.push(el);
    }
  }
  const sheet = held?.closest('.seo');
  useLayoutEffect(() => {
    if (!held || !gone(held) || (document.activeElement !== document.body && document.activeElement !== held)) return;
    const instead = [next?.(), ...before, ...(area.current?.querySelectorAll<HTMLElement>(CONTROLS) ?? []), ...(sheet?.querySelectorAll<HTMLElement>('[data-testid="seo-rerun"], [data-testid="seo-collapse"]') ?? [])];
    for (const el of instead) {
      if (!el || gone(el)) continue;
      el.focus();
      if (document.activeElement === el) return; // One in a closed row takes none.
    }
  });
}
