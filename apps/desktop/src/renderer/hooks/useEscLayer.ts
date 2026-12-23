import { createContext, useContext, useEffect, useEffectEvent, type RefObject } from 'react';

/** Something open in a sheet: its element, and how it closes and gives focus back to what opened it. */
export interface EscLayer {
  readonly element: RefObject<HTMLElement | null>;
  readonly close: () => void;
}

/** What is open in a sheet, the last opened last. */
export const EscLayers = createContext<RefObject<EscLayer[]> | null>(null);

/**
 * While `open` (and only while it may be dismissed), Esc closes this before it may close the sheet, wherever
 * focus is. The sheet provides `EscLayers` and calls `closeTopLayer`; nothing open handles Esc itself
 * (`projects.feature.md`, Esc closes one thing at a time).
 */
export function useEscLayer(element: RefObject<HTMLElement | null>, open: boolean, close: () => void): void {
  const layers = useContext(EscLayers);
  const onEsc = useEffectEvent(close);
  useEffect(() => {
    const list = layers?.current;
    if (!open || !list) return;
    const layer = { element, close: () => onEsc() };
    list.push(layer);
    return () => void list.splice(list.indexOf(layer), 1);
  }, [element, open, layers]);
}

/** Esc pressed on `target`: closes what holds it, else what was opened last. `false`: nothing is open. */
export function closeTopLayer(layers: readonly EscLayer[], target: EventTarget): boolean {
  const layer = layers.findLast(({ element }) => element.current?.contains(target as Node) === true) ?? layers.at(-1);
  layer?.close();
  return layer !== undefined;
}
