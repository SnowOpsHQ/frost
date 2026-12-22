import { useEffect, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { createPromptArming } from '../prompt-arming';

/** Where the answers' box and each answer in it stand now, and the display's scale (in hundredths: a change is a move). */
function placeOf(box: HTMLElement): number[] {
  const rects = [box, ...box.children].flatMap((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return [x, y, width, height];
  });
  return [devicePixelRatio * 100, ...rects];
}

/** Under 1px is not a move: the card's own scrolling rounds where its held answers stand. Always counted from where they armed, so moves can't add up. */
const moved = (from: readonly number[], to: readonly number[]) => from.length !== to.length || from.some((value, index) => Math.abs(value - to[index]!) >= 1);

/** A press that no arming can match: it began before the answers armed, or as a key already held. */
const TOO_EARLY = 0;

/**
 * The approval card's arming (`agent-panel.feature.md`, Approval): the permission bar's (`usePromptArmed`), and the
 * answers have to stand still. The delay starts again when they move, whatever moved them, and while they are `held`
 * (covered, no room to read) it doesn't run.
 *
 * `armed` is what to draw. It can be a render behind the page, so it never decides: `ready(click)` does, at the click,
 * from what is true then. It is false, and the delay starts again, unless the answers are armed, stand where they
 * armed, `readable()` holds, and the press that ends in this click began under the same arming.
 */
export function useAnswersArmed(held: boolean, delayMs: number, answers: RefObject<HTMLElement | null>, readable: () => boolean) {
  const [armed, setArmed] = useState(false);
  const guard = useRef<{ setHeld(held: boolean): void; ready(click: MouseEvent): boolean } | null>(null);
  useEffect(() => {
    const box = answers.current!;
    /** Where they have stood since the delay last started. */
    let at = placeOf(box);
    /** Which arming this is, counted from 1. */
    let arming = 0;
    /** The arming under which the press going on began; null when none was seen. */
    let press: number | null = null;
    const follow = () => {
      const now = placeOf(box);
      if (!moved(at, now)) return;
      at = now;
      created.disarm();
    };
    const created = createPromptArming((value) => {
      setArmed(value);
      if (!value) return;
      arming += 1;
      // Moved while the delay ran, and nothing said so.
      follow();
    }, delayMs);
    const onPress = (event: Event) => {
      if (event instanceof KeyboardEvent) {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        if (event.repeat) {
          press ??= TOO_EARLY;
          return;
        }
      }
      press = created.armed() && !moved(at, placeOf(box)) ? arming : TOO_EARLY;
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') created.disarm();
    };
    window.addEventListener('focus', created.disarm);
    document.addEventListener('visibilitychange', onVisibility);
    box.addEventListener('pointerdown', onPress, true);
    box.addEventListener('keydown', onPress, true);
    // What moves them is a box around them, or one beside those, that changes size. Drawn in the frame of the move:
    // an Allow button is never painted live in a new place.
    const moves = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => flushSync(follow));
    for (let el: Element | null = box; el !== null; el = el.parentElement) for (const near of el.parentElement?.children ?? [el]) moves?.observe(near);
    guard.current = {
      setHeld: created.setCovered,
      ready(click) {
        const began = press;
        press = null;
        // A click with no press at all is an assistive technology's; a pointer's always has one.
        const whole = began === null ? click.detail === 0 : began === arming;
        if (created.armed() && whole && !moved(at, placeOf(box)) && readable()) return true;
        at = placeOf(box);
        created.disarm();
        return false;
      },
    };
    return () => {
      moves?.disconnect();
      window.removeEventListener('focus', created.disarm);
      document.removeEventListener('visibilitychange', onVisibility);
      box.removeEventListener('pointerdown', onPress, true);
      box.removeEventListener('keydown', onPress, true);
      created.dispose();
      guard.current = null;
    };
  }, []);
  useEffect(() => guard.current?.setHeld(held), [held]);
  // Held counts at once (the effect above disarms only after this render).
  return { armed: armed && !held, ready: (click: MouseEvent) => !held && guard.current?.ready(click) === true };
}
