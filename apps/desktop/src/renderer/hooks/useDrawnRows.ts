import { useLayoutEffect, useRef } from 'react';

/** Reuse a long list only after it was drawn in full. A saved filter or a new
 * immutable snapshot starts with just its matches. Drop the old list on commit. */
export function useDrawnRows<T>(all: readonly T[], shown: readonly T[], enabled = true): readonly T[] {
  const full = useRef<readonly T[] | null>(null);
  const rows = enabled && full.current === all ? all : shown;
  useLayoutEffect(() => {
    full.current = enabled && rows === all && all.length >= 100 ? all : null;
  }, [all, rows, enabled]);
  return rows;
}
