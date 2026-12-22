import { useLayoutEffect, useState, type RefObject } from 'react';

// Two things the SEO Panels do for a reader who cannot see them change (acceptance
// `seo-panels.feature.md`, Panels): say a change once, and keep the focus somewhere useful.

/**
 * What a live region says: `text` as it was when `key` last changed, nothing before that. `key`: what
 * is worth saying (a filter the reader set, a check that began or ended); what `text` counts may move
 * on its own in between, unsaid.
 */
export function useSaid(key: string, text: string): string {
  const [said, setSaid] = useState({ key, text: '' });
  if (said.key === key) return said.text;
  setSaid({ key, text });
  return text;
}

/** When the control in `area` that has the focus goes with a render of the caller, `next` takes it. */
export function useFocusFallback(area: RefObject<HTMLElement | null>, next: () => HTMLElement | null | undefined): void {
  const at = document.activeElement;
  const held = area.current?.contains(at) ? at : null;
  useLayoutEffect(() => {
    if (held && !held.isConnected && document.activeElement === document.body) next()?.focus();
  });
}
