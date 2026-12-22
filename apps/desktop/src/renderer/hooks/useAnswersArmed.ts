import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { firstState, step, type AnswerEvent, type Seen } from '../deliberate-press';
import { isTrustedEvent } from '../trusted-event';

/** How often, in ms, the answers' place is read when no event tells of a move: the page isn't told that its window moved. */
const LOOK_EVERY_MS = 100;

/** Where the answers' box and each answer in it stand on the screen now, and the display's scale (in hundredths). */
function placeOf(box: HTMLElement): number[] {
  const rects = [box, ...box.children].flatMap((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return [x, y, width, height];
  });
  return [devicePixelRatio * 100, screenX, screenY, ...rects];
}

export interface AnswersArmed {
  /** What to draw. It can be a render behind the page, so it never decides. */
  readonly armed: boolean;
  /** At the click on an answer that gives something away: whether it may. True once per request. */
  allows(click: MouseEvent<HTMLElement>): boolean;
  /** Denied (which never waits for any of this): nothing is allowed after it. */
  denied(): void;
  /** The answer given wasn't taken and the request still waits: the delay starts again. */
  returned(): void;
}

/**
 * Arming for answers that give something away, and the decision at the click (`deliberate-press.ts` has the rules, and
 * `agent-panel.feature.md` says them in words). `answers` is the box whose buttons are the answers. The delay starts
 * again when they move, whatever moved them, and when the window has focus or is visible again; it doesn't run while
 * they are `held` (what the last render knows: covered, no room to read) or `readable()` (read at every event) is false.
 * One hook per request: key the component by the request's id.
 */
export function useAnswersArmed(answers: RefObject<HTMLElement | null>, { held, delayMs, readable = () => true }: { readonly held: boolean; readonly delayMs: number; readonly readable?: () => boolean }): AnswersArmed {
  const [armed, setArmed] = useState(false);
  const known = useRef({ held, readable });
  known.current = { held, readable };
  const send = useRef<((event: AnswerEvent<Element>) => boolean) | null>(null);
  // A layout effect, so that it has stopped listening before the answers leave the page: removing focus is an event too.
  useLayoutEffect(() => {
    const box = answers.current!;
    const see = (): Seen => ({ place: placeOf(box), held: known.current.held || !known.current.readable(), now: performance.now() });
    let state = firstState<Element>(see());
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = () => {
      clearTimeout(timer);
      const { delay } = state;
      if (!state.held) timer = setTimeout(() => dispatch({ type: 'delay-over', delay }), delayMs);
    };
    const dispatch = (event: AnswerEvent<Element>): boolean => {
      const before = state;
      const result = step(before, see(), event);
      state = result.state;
      if (state.delay !== before.delay) start();
      if (state.armed !== before.armed) setArmed(state.armed);
      return result.allowed;
    };
    send.current = dispatch;
    start();

    const answerAt = (at: EventTarget | null) => {
      const button = at instanceof Element ? at.closest('button') : null;
      return button !== null && box.contains(button) ? button : null;
    };
    const stop = new AbortController();
    /** Heard on the way down from the window, wherever it happens: nothing on the page can keep one from being seen. */
    const on = <K extends keyof WindowEventMap>(type: K, heard: (event: WindowEventMap[K]) => void) => window.addEventListener(type, heard, { capture: true, signal: stop.signal });
    on('pointerdown', (event) => dispatch({ type: 'pointerdown', trusted: isTrustedEvent(event), id: event.pointerId, on: answerAt(event.target), primary: event.button === 0 }));
    // A finger's events go to what it first touched: what it is over now is asked of the page.
    on('pointerup', (event) => dispatch({ type: 'pointerup', trusted: isTrustedEvent(event), id: event.pointerId, on: answerAt(document.elementFromPoint?.(event.clientX, event.clientY) ?? event.target) }));
    for (const type of ['pointercancel', 'lostpointercapture'] as const) on(type, (event) => dispatch({ type: 'pointercancel', trusted: isTrustedEvent(event), id: event.pointerId }));
    on('mousedown', (event) => {
      if (event.button !== 0) dispatch({ type: 'other-button', trusted: isTrustedEvent(event) });
    });
    // A mouse whose release was never seen (a system menu took it) is up if it moves with no button down.
    on('pointermove', (event) => {
      if (event.buttons === 0 && state.down.size > 0) dispatch({ type: 'pointercancel', trusted: isTrustedEvent(event), id: event.pointerId });
    });
    // (A virtual keyboard's key may have no code.)
    const key = (event: KeyboardEvent) => ({ trusted: isTrustedEvent(event), code: event.code || event.key, key: event.key, on: answerAt(event.target) });
    on('keydown', (event) => dispatch({ type: 'keydown', repeat: event.repeat, ...key(event) }));
    on('keyup', (event) => {
      dispatch({ type: 'keyup', ...key(event) });
      // Space clicks now, before anything else runs. (By then the card can be gone, with the answer that key gave.)
      setTimeout(() => void send.current?.({ type: 'key-over' }));
    });
    on('focusin', (event) => dispatch({ type: 'focus', trusted: isTrustedEvent(event), on: answerAt(event.target) }));
    on('focusout', (event) => {
      if (event.relatedTarget === null) dispatch({ type: 'focus', trusted: isTrustedEvent(event), on: null });
    });
    const { signal } = stop;
    window.addEventListener('blur', () => dispatch({ type: 'blur' }), { signal });
    window.addEventListener('focus', () => dispatch({ type: 'restart' }), { signal });
    document.addEventListener('visibilitychange', () => dispatch(document.visibilityState === 'visible' ? { type: 'restart' } : { type: 'blur' }), { signal });

    // What moves them is a box around them, or one beside those, that changes size. Drawn in the frame of the move: an
    // Allow button is never painted live in a new place. The window's own moves, and any other, are looked for.
    const look = () => void dispatch({ type: 'look' });
    const draw = () => {
      look();
      // Said again: another event may have found the move first, and React would draw that a frame late.
      setArmed(state.armed);
    };
    const moves = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => flushSync(draw));
    for (let el: Element | null = box; el !== null; el = el.parentElement) for (const near of el.parentElement?.children ?? [el]) moves?.observe(near);
    const looking = setInterval(look, LOOK_EVERY_MS);
    return () => {
      send.current = null;
      stop.abort();
      moves?.disconnect();
      clearInterval(looking);
      clearTimeout(timer);
    };
  }, []);
  useEffect(() => void send.current?.({ type: 'look' }), [held]);
  return {
    // Held counts at once (the effect above disarms only after this render).
    armed: armed && !held,
    allows({ currentTarget, nativeEvent }) {
      // A key's click, and an assistive technology's, has no pointer type and no count.
      const { pointerType, pointerId, detail } = nativeEvent as PointerEvent;
      return send.current?.({ type: 'click', trusted: isTrustedEvent(nativeEvent), on: currentTarget, pointer: detail > 0 || (pointerType ?? '') !== '' ? pointerId : null, count: detail }) === true;
    },
    denied: () => void send.current?.({ type: 'denied' }),
    returned: () => void send.current?.({ type: 'returned' }),
  };
}
