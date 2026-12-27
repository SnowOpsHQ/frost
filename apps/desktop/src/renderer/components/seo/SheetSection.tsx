import { createContext, useCallback, useContext, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { ChevronIcon } from '../../icons';
import type { SectionAnswer } from '../../sheet-view';
import { StatusMark } from '../StatusMark';
import '../../seo-sheet.css';

// The SEO Sheet's frame parts every panel shares (specs/surface-parts.feature.md, The SEO Sheet's
// frame): one card of section rows, each a native disclosure with the section's name and its answer.

/**
 * What the reader opened or chose in the sheet (`chosen`), kept by `SeoSidebar` while its document shows:
 * another panel and a new audit both take the panel away for a while. `led`: where a button elsewhere
 * led instead, for this visit to the panel.
 */
export interface Kept {
  readonly chosen: Map<string, unknown>;
  readonly led: Map<string, unknown>;
}
/** The most openings and choices kept for a document, the latest: what a panel comes back with is never more than so many clicks made. */
export const KEPT_LIMIT = 400;
export const SheetKept = createContext<Kept | null>(null);

/** Save a choice for this document, dropping the oldest when full. */
export function rememberChoice(kept: Kept | null, id: string, next: unknown): void {
  if (!kept) return;
  kept.led.delete(id);
  const { chosen } = kept;
  chosen.delete(id);
  chosen.set(id, next);
  if (chosen.size > KEPT_LIMIT) chosen.delete(chosen.keys().next().value!);
}

/**
 * State that outlives its panel (`SheetKept`; without one, plain state). `id` is unique in the sheet;
 * `lead`: where a button elsewhere leads, over what was kept, until the reader chooses or leaves the
 * panel. Another document, or another `id`, has its own value, even while the component stays mounted.
 */
export function useKept<T>(id: string, start: T, lead?: T): [T, (value: T) => void] {
  const kept = useContext(SheetKept);
  const read = () => {
    const from = [kept?.led, kept?.chosen].find((map) => map?.has(id));
    return from ? (from.get(id) as T) : start;
  };
  const [held, setHeld] = useState(() => {
    if (lead !== undefined) kept?.led.set(id, lead);
    return { kept, id, value: lead !== undefined ? lead : read() };
  });
  let { value } = held;
  if (held.kept !== kept || held.id !== id) {
    value = read();
    setHeld({ kept, id, value });
  }
  const at = useRef({ kept, id });
  at.current = { kept, id };
  const keep = useCallback((next: T) => {
    rememberChoice(at.current.kept, at.current.id, next);
    setHeld({ ...at.current, value: next });
  }, []);
  return [value, keep];
}

/** A native disclosure that stays as the reader left it (`useKept`). `id`: unique in the sheet; `start`: open to begin with; `onShown`: told of each turn. */
export function KeptDetails({ id, start = false, onShown, ...props }: { readonly id: string; readonly start?: boolean; readonly onShown?: (shown: boolean) => void } & Omit<ComponentProps<'details'>, 'id' | 'open' | 'onToggle'>) {
  const [shown, setShown] = useKept(`details:${id}`, start);
  return (
    <details
      {...props}
      open={shown}
      onToggle={(event) => {
        setShown(event.currentTarget.open);
        onShown?.(event.currentTarget.open);
      }}
    />
  );
}

/** The card that holds a panel's `SheetSection`s, a hairline between them. */
export function SheetCard({ children }: { readonly children: ReactNode }) {
  return <div className="sheet-card">{children}</div>;
}

/**
 * A section's row: its name, its one-line answer (a mark only with something to fix) and a chevron,
 * over its evidence. `open`: where it starts; the reader's after that, as long as the document shows (`useKept`). `inline`: the answer at the
 * row's right, for a row of options.
 */
export function SheetSection({ title, answer, open, inline, testId, children }: { readonly title: string; readonly answer: SectionAnswer; readonly open?: boolean; readonly inline?: boolean; readonly testId?: string; readonly children: ReactNode }) {
  return (
    <KeptDetails id={testId ?? title} start={open} className="sheet-section" data-inline={inline} data-testid={testId}>
      <summary className="sheet-section-head">
        <span className="sheet-section-text">
          <h3 className="sheet-section-title">{title}</h3>
          <span className="sheet-section-answer" data-status={answer.status ?? undefined} data-testid={testId && `${testId}-answer`}>
            {answer.status ? (
              <>
                <StatusMark status={answer.status} />
                <span className="visually-hidden">{answer.status === 'error' ? 'Error: ' : 'Warning: '}</span>
              </>
            ) : null}
            <span>{answer.text}</span>
          </span>
        </span>
        <ChevronIcon className="sheet-section-chevron" />
      </summary>
      <div className="sheet-section-body">{children}</div>
    </KeptDetails>
  );
}

/** A field's verdict, a pill at the right of its name. */
export function Verdict({ tone, children, testId }: { readonly tone: 'ok' | 'warning' | 'error'; readonly children: ReactNode; readonly testId?: string }) {
  return (
    <span className="seo-badge sheet-verdict" data-tone={tone} data-testid={testId}>
      {children}
    </span>
  );
}

/** A text whose end a result drops: the words that show, then the dropped ones, marked (`struck`: struck through). */
export function CutText({ kept, lost, struck }: { readonly kept: string; readonly lost: string; readonly struck?: boolean }) {
  // The space at the cut stays outside the mark, where a line may break.
  const gap = /^\s*/.exec(lost)![0];
  const words = lost.slice(gap.length);
  return (
    <>
      {kept}
      {gap}
      {/* Not the page's: `.cut-said` keeps it out of what the reader selects and copies. */}
      <span className="visually-hidden cut-said">Not shown: </span>
      {struck ? <s className="cut-lost">{words}</s> : <mark className="cut-lost">{words}</mark>}
    </>
  );
}
