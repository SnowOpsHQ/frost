import { useEffect, useLayoutEffect, useRef, useState } from 'react';
// Type-only (its Zod schemas must stay out of this bundle: strict Trusted Types).
import type { FloatingState } from '@app/specs/floating-view.schema';
import type { FloatingLeave } from '@app/specs/floating-view.spec';
import { useFocusKept } from '../hooks/useFocusKept';
import { FindPanel } from './FindPanel';
import { floatingActions } from './ipc';
import { PermissionCard } from './PermissionCard';

// The floating view's page (spec `floating-view.spec.ts`; acceptance `floating-view.feature.md`): the visible tab's
// Find Bar and permission request. Main owns the state and the view's place; this page says how high its
// content is, and sends what the user does. Styling is `floating.css` only (strict CSP).

const RETRY_MS = 1_000;

/** Long-polls `floating.watch`; each answer carries the full state and its version. */
function useFloatingState(): FloatingState | null {
  const [state, setState] = useState<FloatingState | null>(null);
  useEffect(() => {
    let live = true;
    let since = 0;
    void (async () => {
      while (live) {
        try {
          const next = await floatingActions.watch(since);
          if (!live) return;
          since = next.version;
          setState(next);
        } catch {
          if (live) await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
        }
      }
    })();
    return () => {
      live = false;
    };
  }, []);
  return state;
}

/** Tab past the first or last control: focus goes back to the Address Bar, or on to the page. */
function Edge({ to }: { readonly to: FloatingLeave }) {
  return (
    <span
      className="floating-edge"
      tabIndex={0}
      data-testid={`floating-edge-${to}`}
      onFocus={(event) => {
        // Or it would be focused, and leave, again when the view gets its focus back.
        event.currentTarget.blur();
        void floatingActions.leave(to);
      }}
    />
  );
}

export function FloatingView() {
  const state = useFloatingState();
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const key = state?.key ?? '';
  const find = state?.find ?? null;
  const prompt = state?.prompt ?? null;

  // Says how high the content is, for the state it was drawn from: main shows a request once it has heard.
  const drawn = useRef(key);
  drawn.current = key;
  const measure = () => {
    const box = scroller.current;
    if (drawn.current === '' || !box || !content.current) return;
    const edges = box.offsetHeight - box.clientHeight;
    void floatingActions.measured(drawn.current, Math.max(1, Math.ceil(content.current.getBoundingClientRect().height) + edges));
  };
  useLayoutEffect(measure, [state?.version]);
  useEffect(() => {
    const sizes = new ResizeObserver(measure);
    sizes.observe(content.current!);
    return () => sizes.disconnect();
  }, []);

  // Keyboard focus came in from the chrome: to Find's field, or to the card itself, never to an answer.
  const entry = state?.entry;
  const entered = useRef<number | null>(null);
  useEffect(() => {
    if (!entry) return;
    const last = entered.current;
    entered.current = entry.seq;
    if (last === null || last === entry.seq) return;
    if (find && (entry.at === 'start' || !prompt)) input.current?.focus();
    else card.current?.focus();
  }, [entry?.seq]);

  // What had the focus is gone. In Find (a sentence), its field takes it; an answered request's goes to the next
  // one's card, else to Find's field. While the focus is elsewhere (the palette is over the page) nothing is taken: it
  // is owed, for when the view gets the focus back.
  const owed = useRef<'find' | 'card' | null>(null);
  const heir = (to: 'find' | 'card') => (to === 'find' ? input.current : (card.current ?? input.current));
  useFocusKept(content, (near) => {
    const to = near.closest('.find-panel') ? 'find' : 'card';
    if (document.hasFocus()) return heir(to);
    owed.current = to;
    return null;
  });
  useEffect(() => {
    const onFocus = () => {
      const to = owed.current;
      owed.current = null;
      const active = document.activeElement;
      // Never on an answer: the next key could give it.
      if (card.current && active !== card.current && card.current.contains(active)) card.current.focus();
      else if (to !== null && (active === null || active === document.body)) heir(to)?.focus();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  return (
    <div className="floating" ref={scroller}>
      <div ref={content}>
        {state && key !== '' ? (
          <>
            <Edge to="before" />
            {find ? <FindPanel key={find.tabId} find={find} asking={prompt !== null} input={input} /> : null}
            {prompt ? <PermissionCard key={prompt.id} prompt={prompt} placement={state.placement} shown={state.shown} card={card} /> : null}
            <Edge to="after" />
          </>
        ) : null}
      </div>
    </div>
  );
}
