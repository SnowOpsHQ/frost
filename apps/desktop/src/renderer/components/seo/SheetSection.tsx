import { createContext, useContext, useState, type ReactNode } from 'react';
import { ChevronIcon } from '../../icons';
import type { SectionAnswer } from '../../sheet-view';
import { StatusMark } from '../StatusMark';
import '../../seo-sheet.css';

// The SEO Sheet's frame parts every panel shares (specs/surface-parts.feature.md, The SEO Sheet's
// frame): one card of section rows, each a native disclosure with the section's name and its answer.

/** What the reader opened or chose in the sheet, kept by `SeoSidebar` while its document shows: another panel and a new audit both take the panel away for a while. */
export const SheetKept = createContext<Map<string, unknown> | null>(null);

/** State that outlives its panel (`SheetKept`; without one, plain state). `id` is unique in the sheet; `lead`: where a button elsewhere leads, over what was kept. */
export function useKept<T>(id: string, start: T, lead?: T): [T, (value: T) => void] {
  const kept = useContext(SheetKept);
  const [value, setValue] = useState<T>(() => {
    if (lead !== undefined) kept?.set(id, lead);
    return lead ?? (kept?.has(id) ? (kept.get(id) as T) : start);
  });
  const keep = (next: T) => {
    kept?.set(id, next);
    setValue(next);
  };
  return [value, keep];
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
  const [shown, setShown] = useKept(`section:${testId ?? title}`, open ?? false);
  return (
    <details className="sheet-section" open={shown} data-inline={inline} data-testid={testId} onToggle={(event) => setShown(event.currentTarget.open)}>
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
    </details>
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
