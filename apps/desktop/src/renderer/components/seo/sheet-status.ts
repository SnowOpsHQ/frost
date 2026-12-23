import { createContext, useContext, useLayoutEffect } from 'react';

// Only the active tool owns the footer. Publish the status from its existing data
// subscription so rendering a footer never starts a second read or request.
export const SheetStatus = createContext<((status: string | null) => void) | null>(null);

export function useSheetStatus(status: string) {
  const publish = useContext(SheetStatus);
  useLayoutEffect(() => {
    publish?.(status);
    return () => publish?.(null);
  }, [publish, status]);
}

/** The sheet's own status line (`SheetFlash.tsx`), which outlives a panel the next audit replaces. */
export const SheetFlashContext = createContext<(message: string) => void>(() => undefined);
export const useSheetFlash = () => useContext(SheetFlashContext);
