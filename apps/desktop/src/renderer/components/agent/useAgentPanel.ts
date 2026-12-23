import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import type { AgentState } from '@app/specs/agent-session.spec';
import { useAgentState } from '../../hooks/useAgentState';

// The agent panel's one source of truth for the chrome (spec `agent-panel.feature.md`, Toggle): main's
// `AgentState` (polled once) and whether the panel is open, held by `App.tsx` and passed to the chrome
// row's toggle (`AgentToggle`) and the panel (`AgentPanel`), as the SEO sidebar's `useSidebarOpen` is.

/** Where focus goes after an explicit open or collapse: the composer, the row's toggle, the head's settings button, or its back arrow (a view reached from inside the panel). */
export type AgentFocusTarget = 'input' | 'toggle' | 'settings' | 'back';

export interface AgentPanelControl {
  /** Main's `AgentState` (`agent.watch`); `null` until the first answer. */
  readonly state: AgentState | null;
  /** Open: this window's choice, including a new approval. */
  readonly open: boolean;
  /** Update the open state for this window only. */
  readonly setOpen: (next: boolean | ((was: boolean) => boolean)) => void;
  /** Opens or collapses it for the user, focus following: the composer, or the row's toggle. */
  readonly show: (next: boolean) => void;
  /** The focus target of the open or collapse under way (the panel moves focus once it has rendered). */
  readonly focusAfter: MutableRefObject<AgentFocusTarget | null>;
  /** The chrome row's toggle: focus goes there when the panel collapses. */
  readonly toggleRef: RefObject<HTMLButtonElement | null>;
}

export function useAgentPanel(): AgentPanelControl {
  const state = useAgentState();
  const [open, setOpen] = useState(false);
  const focusAfter = useRef<AgentFocusTarget | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const show = useCallback(
    (next: boolean) => {
      focusAfter.current = next ? 'input' : 'toggle';
      setOpen(next);
    },
    [setOpen],
  );
  // A new approval request opens the panel, so it is never missed (focus doesn't move).
  const approvalId = state?.approval?.request.id ?? null;
  useEffect(() => {
    if (approvalId !== null) setOpen(true);
  }, [approvalId]);
  return useMemo(() => ({ state, open, setOpen, show, focusAfter, toggleRef }), [state, open, setOpen, show]);
}
