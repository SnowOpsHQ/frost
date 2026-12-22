import { PROMPT_ARMING_DELAY_MS, PROMPT_POINTER_SETTLE_MS } from '@app/specs/permissions.spec';

// Whether a click on Allow counts (spec `permissions.feature.md`, When Allow counts): the card's half of the rule,
// fed by `useAllowGuard.ts` with what the browser says. Main checks the same from its side (`floating-view.ts`).
// Every wait that starts again ends the *stretch*: a press answers only within the stretch it began in.

/** What is true now, read at every event and at the click itself. */
export interface Seen {
  /** Every number that says where the card and Allow are: any that changes by 1 or more is a move. */
  readonly place: readonly number[];
  readonly visible: boolean;
}

interface Press {
  readonly by: 'pointer' | 'key';
  readonly id: number;
  /** Went down on Allow, armed, on purpose. */
  readonly good: boolean;
  readonly stretch: number;
}

export interface AllowGuard {
  /** What to draw; it never decides. */
  armed(): boolean;
  /** Reads where the card is now. */
  look(): void;
  /** The wait starts again. */
  disarm(): void;
  /** The pointer came on the card, or left it. */
  pointerOn(on: boolean): void;
  pointerDown(press: { readonly id: number; readonly onAllow: boolean; readonly primary: boolean; readonly touch: boolean }): void;
  /** Enter or Space went down. */
  keyDown(press: { readonly onAllow: boolean; readonly repeat: boolean }): void;
  /** The press will not be a click: cancelled, a second button, the view lost focus, the key is up. */
  forget(by?: Press['by']): void;
  /** At a click on Allow (`pointer`: its id, `null` for a key's or an assistive technology's; `count`: 2 for a double click's second): whether it counts. */
  allows(click: { readonly pointer: number | null; readonly count: number }): boolean;
  dispose(): void;
}

const moved = (from: readonly number[], to: readonly number[]): boolean => from.length !== to.length || from.some((value, index) => Math.abs(value - to[index]!) >= 1);

export function createAllowGuard(read: () => Seen, onChange: (armed: boolean) => void, now: () => number = () => performance.now()): AllowGuard {
  let seen = read();
  let armed = false;
  let stretch = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let press: Press | null = null;
  let onSince: number | null = null;
  let touchedAt: number | null = null;

  const set = (value: boolean): void => {
    if (armed === value) return;
    armed = value;
    onChange(value);
  };
  const disarm = (): void => {
    seen = read();
    stretch += 1;
    clearTimeout(timer);
    // Out of sight it doesn't start: coming back is a change that starts it.
    timer = seen.visible ? setTimeout(arm, PROMPT_ARMING_DELAY_MS) : undefined;
    set(false);
  };
  const look = (): void => {
    const next = read();
    if (next.visible !== seen.visible || moved(seen.place, next.place)) disarm();
  };
  function arm(): void {
    const before = stretch;
    look();
    if (stretch === before) set(true);
  }
  disarm();

  return {
    armed: () => armed,
    look,
    disarm,
    pointerOn(on) {
      onSince = on ? (onSince ?? now()) : null;
    },
    pointerDown({ id, onAllow, primary, touch }) {
      look();
      // A finger isn't on the card before it goes down: its first touch shows it could have been, the next may answer.
      const since = touch ? touchedAt : onSince;
      if (touch) touchedAt ??= now();
      const settled = since !== null && now() - since >= PROMPT_POINTER_SETTLE_MS;
      press = { by: 'pointer', id, stretch, good: onAllow && primary && armed && settled };
    },
    keyDown({ onAllow, repeat }) {
      look();
      press = { by: 'key', id: 0, stretch, good: onAllow && !repeat && armed };
    },
    forget(by) {
      if (by === undefined || press?.by === by) press = null;
    },
    allows({ pointer, count }) {
      look();
      const of = press;
      press = null;
      const whole = of !== null && of.good && of.stretch === stretch;
      const meant = pointer !== null ? whole && of.by === 'pointer' && of.id === pointer && count === 1 : of === null || (whole && of.by === 'key');
      if (meant && armed) return true;
      disarm();
      return false;
    },
    dispose() {
      clearTimeout(timer);
      timer = undefined;
    },
  };
}
