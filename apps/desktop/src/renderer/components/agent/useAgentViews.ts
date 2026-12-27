import { useEffect, useSyncExternalStore } from 'react';

// Only local UI code is shared. An open, close or palette request belongs
// to the shell, so a late load never has a way to reopen the panel.
type Views = typeof import('./agent-views') | 'failed';
let requested = false;
let views: Views | null = null;
const snapshot = () => views;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function ready(value: Views) {
  views = value;
  for (const listener of listeners) listener();
}

/** Start loading on press while the button still owns activation and cancellation. */
export function prepareAgentViews(): void {
  if (requested) return;
  requested = true;
  void import('./agent-views').then(ready, () => ready('failed'));
}

export function useAgentViews(open: boolean): Views | null {
  const current = useSyncExternalStore(subscribe, snapshot);
  useEffect(() => {
    if (open) prepareAgentViews();
  }, [open]);
  return current;
}
