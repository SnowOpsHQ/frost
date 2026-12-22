import type { ReactNode } from 'react';
import { ChevronIcon } from '../../icons';
import type { SectionAnswer } from '../../sheet-view';
import { StatusMark } from '../StatusMark';
import '../../seo-sheet.css';

// The SEO Sheet's frame parts every panel shares (specs/surface-parts.feature.md, The SEO Sheet's
// frame): one card of section rows, each a native disclosure with the section's name and its answer.

/** The card that holds a panel's `SheetSection`s, a hairline between them. */
export function SheetCard({ children }: { readonly children: ReactNode }) {
  return <div className="sheet-card">{children}</div>;
}

/**
 * A section's row: its name, its one-line answer (a mark only with something to fix) and a chevron,
 * over its evidence. `open`: where it starts; the reader's after that. `inline`: the answer at the
 * row's right, for a row of options.
 */
export function SheetSection({ title, answer, open, inline, testId, children }: { readonly title: string; readonly answer: SectionAnswer; readonly open?: boolean; readonly inline?: boolean; readonly testId?: string; readonly children: ReactNode }) {
  return (
    // React sets `open` once: its value never changes, so a new audit leaves the row as it is.
    <details className="sheet-section" open={open} data-inline={inline} data-testid={testId}>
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
