import { useCallback, useEffect, useRef, useState } from 'react';

/** What an input or a form holds, and whether it was edited since a moment (acceptance `projects.feature.md`, late answers). */
export interface Draft<T> {
  readonly value: T;
  /** The user's edit. */
  readonly edit: (change: T | ((now: T) => T)) => void;
  /** Not the user's: what an answer or a refresh makes it. */
  readonly set: (change: T | ((now: T) => T)) => void;
  /**
   * Called as it is sent: answers, later, whether it was left alone since. Edits are counted, not
   * compared: what was typed meanwhile stays also when it is the text sent, or the one before.
   */
  readonly sent: () => () => boolean;
}

export function useDraft<T>(initial: T | (() => T)): Draft<T> {
  const [value, set] = useState(initial);
  const edits = useRef(0);
  const edit = useCallback((change: T | ((now: T) => T)) => {
    edits.current += 1;
    set(change);
  }, []);
  const sent = useCallback(() => {
    const at = edits.current;
    return () => edits.current === at;
  }, []);
  return { value, edit, set, sent };
}

/** A form over a stored setting. */
export interface StoredForm<T> {
  readonly form: T;
  readonly edit: (change: (now: T) => T) => void;
  /** Called as it is saved: takes what main kept (`null`: refused), which the form then shows unless it was edited since. */
  readonly save: () => (kept: T | null) => void;
}

/**
 * A form that shows the stored setting and follows it (a save elsewhere, or the refresh after one here)
 * until it is edited; from then on it is the user's, through the answer of a save and the refresh after
 * it, until a save of what it holds. `stored` is what main last said it holds: a save's answer changes it
 * at once (`KeptChange`), not the refresh after it. Edited back to the stored value with no save under way, it follows
 * again. `key`: what the stored setting is, as text; `same`: whether the form shows it.
 */
export function useStoredForm<T>(stored: T, key: string, same: (form: T, stored: T) => boolean): StoredForm<T> {
  const [form, setForm] = useState(stored);
  const now = useRef(form);
  const latest = useRef({ stored, same });
  latest.current = { stored, same };
  /** The edits made, and how many there were when the form last showed the stored setting. */
  const edits = useRef(0);
  const followed = useRef(0);
  /** A save was sent and what it stored has not arrived: `stored` is the setting before it. */
  const saving = useRef(false);
  const show = useCallback((next: T) => {
    now.current = next;
    setForm(next);
  }, []);
  const edit = useCallback(
    (change: (current: T) => T) => {
      show(change(now.current));
      edits.current += 1;
      if (!saving.current && latest.current.same(now.current, latest.current.stored)) followed.current = edits.current;
    },
    [show],
  );
  const save = useCallback(() => {
    const at = edits.current;
    saving.current = true;
    return (kept: T | null) => {
      // Refused, or what was stored already: no refresh will bring it.
      if (kept === null || latest.current.same(kept, latest.current.stored)) saving.current = false;
      if (kept !== null && edits.current === at) {
        followed.current = at;
        show(kept);
      }
    };
  }, [show]);
  const seen = useRef(key);
  useEffect(() => {
    if (seen.current === key) return;
    seen.current = key;
    saving.current = false;
    if (edits.current === followed.current) show(latest.current.stored);
  }, [key, show]);
  return { form, edit, save };
}
