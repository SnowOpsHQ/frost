import { createContext, useCallback, useEffect, useMemo, useRef, type MutableRefObject, type RefObject } from 'react';
import { useAgentSelection } from '../../hooks/useAgentState';

// App shares visibility and focus between the toggle and the Agent Panel.
// Each reads what it needs from the same watch (agent-panel.feature.md, Toggle).

/** A popup outside the panel's DOM must close even when its view stays mounted. */
export const AgentPanelVisible = createContext(true);

/** Where focus goes after an explicit open or collapse: the composer, the row's toggle, the head's settings button, or its back arrow (a view reached from inside the panel). */
export type AgentFocusTarget = 'input' | 'toggle' | 'settings' | 'back';

export interface AgentPanelControl {
  /** Open: this window's choice, including a new approval. */
  readonly open: boolean;
  /** Temporarily hidden while the SEO Sheet occupies the available width. */
  readonly folded: boolean;
  /** Update the open state for this window only. */
  readonly setOpen: (next: boolean) => void;
  /** Opens or collapses it for the user, focus following: the composer, or the row's toggle. */
  readonly show: (next: boolean) => void;
  /** The focus target of the open or collapse under way (the panel moves focus once it has rendered). */
  readonly focusAfter: MutableRefObject<AgentFocusTarget | null>;
  /** The chrome row's toggle: focus goes there when the panel collapses. */
  readonly toggleRef: RefObject<HTMLButtonElement | null>;
}

export function useAgentPanel({ open, folded, setOpen }: Pick<AgentPanelControl, 'open' | 'folded' | 'setOpen'>): AgentPanelControl {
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
  const approvalId = useAgentSelection((state) => state?.approval?.request.id ?? null);
  useEffect(() => {
    if (approvalId !== null) setOpen(true);
  }, [approvalId, setOpen]);
  return useMemo(() => ({ open, folded, setOpen, show, focusAfter, toggleRef }), [open, folded, setOpen, show]);
}
