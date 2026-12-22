import { useLayoutEffect, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { createAllowGuard, type AllowGuard } from './allow-guard';
import { isTrustedEvent } from './trusted-event';

/** How often, in ms, the card's place is read when no event tells of a move: the page isn't told that its window moved. */
const LOOK_EVERY_MS = 100;

/** Where the card and Allow stand on the screen now, and the display's scale (in hundredths). */
function placeOf(card: HTMLElement, allow: HTMLElement): number[] {
  const rects = [card, allow].flatMap((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return [x, y, width, height];
  });
  return [devicePixelRatio * 100, screenX, screenY, innerWidth, innerHeight, ...rects];
}

/**
 * Arms Allow (`allow-guard.ts` has the rules) and decides at its click. `placement`: main's number for where the view
 * stands; another one starts the wait again. One hook per request: key the card by the request's id.
 */
export function useAllowGuard(card: RefObject<HTMLElement | null>, allow: RefObject<HTMLElement | null>, placement: number): { readonly armed: boolean; allows(click: MouseEvent): boolean; again(): void } {
  const [armed, setArmed] = useState(false);
  const guard = useRef<AllowGuard | null>(null);

  useLayoutEffect(() => {
    const box = card.current!;
    const button = allow.current!;
    const made = createAllowGuard(() => ({ place: placeOf(box, button), visible: document.visibilityState === 'visible' }), setArmed);
    guard.current = made;
    const onAllow = (at: EventTarget | null) => at instanceof Node && button.contains(at);
    const stop = new AbortController();
    /** Heard on the way down from the window, wherever it happens. */
    const on = <K extends keyof WindowEventMap>(type: K, heard: (event: WindowEventMap[K]) => void) => window.addEventListener(type, (event) => (isTrustedEvent(event) ? heard(event) : undefined), { capture: true, signal: stop.signal });
    const over = (event: PointerEvent) => event.pointerType !== 'touch' && made.pointerOn(event.target instanceof Node && box.contains(event.target));
    on('pointerover', over);
    on('pointermove', over);
    on('pointerout', (event) => event.relatedTarget === null && made.pointerOn(false));
    on('pointerdown', (event) => {
      if (event.target instanceof Node && box.contains(event.target)) made.pointerDown({ id: event.pointerId, onAllow: onAllow(event.target), primary: event.button === 0 && event.isPrimary !== false, touch: event.pointerType === 'touch' });
    });
    on('pointercancel', () => made.forget('pointer'));
    // A second button of a mouse whose first is down: no `pointerdown` tells of it.
    on('mousedown', (event) => event.button !== 0 && made.forget('pointer'));
    on('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') made.keyDown({ onAllow: onAllow(event.target), repeat: event.repeat });
    });
    // Space clicks right after this, before anything else runs.
    on('keyup', () => setTimeout(() => made.forget('key')));
    window.addEventListener('blur', () => made.forget(), { signal: stop.signal });
    window.addEventListener('scroll', made.look, { capture: true, signal: stop.signal });
    document.addEventListener('visibilitychange', made.look, { signal: stop.signal });
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(made.look);
    sizes?.observe(box);
    const looking = setInterval(made.look, LOOK_EVERY_MS);
    return () => {
      guard.current = null;
      stop.abort();
      sizes?.disconnect();
      clearInterval(looking);
      made.dispose();
    };
  }, []);

  const placed = useRef(placement);
  useLayoutEffect(() => {
    if (placed.current === placement) return;
    placed.current = placement;
    guard.current?.disarm();
  }, [placement]);

  return {
    armed,
    allows({ nativeEvent }) {
      if (!isTrustedEvent(nativeEvent)) return false;
      // A key's click, and an assistive technology's, has no pointer type and no count.
      const { pointerType, pointerId, detail } = nativeEvent as PointerEvent;
      return guard.current?.allows({ pointer: detail > 0 || (pointerType ?? '') !== '' ? pointerId : null, count: detail }) === true;
    },
    again: () => guard.current?.disarm(),
  };
}
