import { useCallback, useLayoutEffect, useState } from 'react';
import { PANE_DEFAULTS } from '../sidebar-layout';
import { workspaceRowWidth, workspaceRowChrome } from '@app/specs/workspace-layout.spec';
import { SIDEBAR_DEFAULT_OPEN, PAGE_MIN_WIDTH } from '@app/specs/seo-sidebar.spec';
import { useSeqChange } from './useSeqChange';

/** Each window starts closed. Width and pins have independent preferences. */
export function useSidebarOpen(toggleSeq: number | undefined, agentOpen: boolean): [boolean, (open: boolean) => void, () => void, boolean] {
  const [open, setOpen] = useState<boolean>(SIDEBAR_DEFAULT_OPEN);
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
