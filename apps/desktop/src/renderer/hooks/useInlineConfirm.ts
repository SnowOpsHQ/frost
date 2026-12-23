import { useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';

// A question asked in place of the control that raised it (`specs/ai-answers.feature.md`, Renderer:
// ai-answers-delete-keeps-focus-in-the-sheet). The button pressed is gone each time, and focus would fall to
// the page's body, out of reach of the sheet's Esc: asking puts it on the way back, an answer on the control.

export interface InlineConfirm<T extends HTMLElement> {
  readonly confirming: boolean;
  /** The control that asks, back in place once answered. */
  readonly control: RefObject<T | null>;
  /** The button that changes nothing. */
  readonly keep: RefObject<HTMLButtonElement | null>;
  readonly ask: () => void;
  /** Answered, either way: focus is on the control when this returns. */
  readonly end: () => void;
  /** Closes the question and leaves focus alone. */
  readonly reset: () => void;
}

export function useInlineConfirm<T extends HTMLElement = HTMLButtonElement>(): InlineConfirm<T> {
  const [confirming, setConfirming] = useState(false);
  const control = useRef<T>(null);
  const keep = useRef<HTMLButtonElement>(null);
  return {
    confirming,
    control,
    keep,
    ask: () => {
      flushSync(() => setConfirming(true));
      keep.current?.focus();
    },
    end: () => {
      flushSync(() => setConfirming(false));
      control.current?.focus();
    },
    reset: () => setConfirming(false),
  };
}
