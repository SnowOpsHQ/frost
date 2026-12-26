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

/** Bound the work per group while keeping every row available to
 * keyboard navigation and the accessibility tree. */
export function rowGroups<T>(rows: readonly T[]): T[][] {
  const groups: T[][] = [];
  for (let i = 0; i < rows.length; i += 32) groups.push(rows.slice(i, i + 32));
  return groups;
}
