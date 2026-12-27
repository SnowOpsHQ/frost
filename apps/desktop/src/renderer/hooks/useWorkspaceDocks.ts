import { useCallback, useLayoutEffect, useState } from 'react';
import { PAGE_MIN_WIDTH, SIDEBAR_DEFAULT_OPEN } from '@app/specs/seo-sidebar.spec';
import { workspaceGap, workspaceRowChrome, workspaceRowWidth } from '@app/specs/workspace-layout.spec';
import { PANE_DEFAULTS, PANE_RANGES, type PaneId } from '../sidebar-layout';
import { useSeqChange } from './useSeqChange';

/** Requested docks stay mounted while folded. Their filters, findings and drafts belong to this window. */
interface Docks {
  readonly sidebar: boolean;
  readonly agent: boolean;
  readonly folded: PaneId | null;
}

function roomForDocks(): 'one' | 'both' | 'defaults' {
  const width = window.innerWidth;
  const room = workspaceRowWidth(width) - workspaceRowChrome({ sidebar: true, agent: true }, workspaceGap(width)) - PAGE_MIN_WIDTH;
  if (room < PANE_RANGES.sidebar.min + PANE_RANGES.agent.min) return 'one';
  return room < PANE_DEFAULTS.sidebar + PANE_DEFAULTS.agent ? 'both' : 'defaults';
}

/** The most recently requested dock takes priority. Only a window resize can fold a dock under the user. */
export function useWorkspaceDocks(toggleSeq: number | undefined) {
  const [docks, setDocks] = useState<Docks>({ sidebar: SIDEBAR_DEFAULT_OPEN, agent: false, folded: null });
  const setSidebarOpen = useCallback((sidebar: boolean) => {
    const one = roomForDocks() === 'one';
    setDocks((was) => ({ ...was, sidebar, folded: sidebar && was.agent && one ? 'agent' : null }));
  }, []);
  const setAgentOpen = useCallback((agent: boolean) => {
    // On open, lend the Agent Panel the space for its default width (specs/margin.feature.md).
    const borrow = roomForDocks() !== 'defaults';
    setDocks((was) => {
      // Approvals and palette actions also request an already visible panel.
      if (agent && was.agent && was.folded !== 'agent') return was;
      return { ...was, agent, folded: agent && was.sidebar && borrow ? 'sidebar' : null };
    });
  }, []);
  const sidebarOpen = docks.sidebar && docks.folded !== 'sidebar';
  const toggleSidebar = useCallback(() => setSidebarOpen(!sidebarOpen), [sidebarOpen, setSidebarOpen]);
  useSeqChange(toggleSeq, toggleSidebar);

  useLayoutEffect(() => {
    if (!docks.sidebar || !docks.agent) return;
    let room = roomForDocks();
    const resize = () => {
      const next = roomForDocks();
      if (room === next) return;
      room = next;
      const inSeo = document.activeElement?.closest('.seo-panel, .seo-rail');
      setDocks((was) => {
        if (!was.agent || !was.sidebar) return was;
        const folded = next === 'one' ? was.folded ?? (inSeo ? 'agent' : 'sidebar') : null;
        return folded === was.folded ? was : { ...was, folded };
      });
    };
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [docks.sidebar, docks.agent]);

  return {
    sidebarOpen, setSidebarOpen, toggleSidebar, folded: docks.folded === 'sidebar',
    agentDock: { open: docks.agent && docks.folded !== 'agent', folded: docks.folded === 'agent', setOpen: setAgentOpen },
  };
}
