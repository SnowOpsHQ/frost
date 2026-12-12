import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { PANE_DEFAULTS } from '../sidebar-layout';
import { workspaceRowWidth, workspaceRowChrome } from '@app/specs/workspace-layout.spec';
import { SIDEBAR_STORAGE_KEY, PAGE_MIN_WIDTH } from '@app/specs/seo-sidebar.spec';
import { sidebarOpenFromStorage } from '../seo-view';
import { useSeqChange } from './useSeqChange';

/** The chrome's own `localStorage` (app://app); `null` if it cannot be read. */
function stored(): string | null {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * Whether the SEO sidebar's panel is open (spec `seo-sidebar.spec.ts`): persisted under
 * `SIDEBAR_STORAGE_KEY`, toggled by the toolbar button and whenever main bumps
 * `toggleSidebarSeq` (its menu item and reserved shortcut).
 */
export function useSidebarOpen(toggleSeq: number | undefined, agentOpen: boolean): [boolean, (open: boolean) => void, () => void, boolean] {
  const [open, setOpen] = useState(() => sidebarOpenFromStorage(stored()));
  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, open ? '1' : '0');
    } catch {
      // Not persisted this run.
    }
  }, [open]);
  // The Agent Panel borrows the SEO Sheet's space on narrow windows (specs/margin.feature.md).
  // Check only at open, so a drag or an explicit request to see both never fights the user.
  const [borrowed, setBorrowed] = useState(false);
  useLayoutEffect(() => {
    const minimum = workspaceRowChrome({ sidebar: true, agent: true }) + PANE_DEFAULTS.sidebar + PANE_DEFAULTS.agent + PAGE_MIN_WIDTH;
    setBorrowed(agentOpen && workspaceRowWidth(window.innerWidth) < minimum);
  }, [agentOpen]);
  const folded = open && agentOpen && borrowed;
  const change = useCallback((next: boolean) => {
    setBorrowed(false);
    setOpen(next);
  }, []);
  const toggle = useCallback(() => change(!open || folded), [open, folded, change]);
  useSeqChange(toggleSeq, toggle);
  return [open && !folded, change, toggle, folded];
}
