import { createContext, useContext, useEffect, useEffectEvent, type RefObject } from 'react';

/** What is open in a sheet, the last opened last: each closes itself and gives focus back to what opened it. */
export const EscLayers = createContext<RefObject<(() => void)[]> | null>(null);

/**
 * While `open`, Esc anywhere in the sheet closes this (`close`) before it may close the sheet: focus may
 * have moved past it. The sheet provides `EscLayers` and calls the last one on Esc (`projects.feature.md`,
 * Esc closes one thing at a time).
 */
export function useEscLayer(open: boolean, close: () => void): void {
  const layers = useContext(EscLayers);
  const onEsc = useEffectEvent(close);
  useEffect(() => {
    const list = layers?.current;
    if (!open || !list) return;
    const layer = () => onEsc();
    list.push(layer);
    return () => void list.splice(list.indexOf(layer), 1);
  }, [open, layers]);
}
