import { useState, type KeyboardEvent } from 'react';
import type { SeoSeverity } from '@app/specs/seo-rules.spec';
import '../../seo-sheet.css';

// Many checks as one row of marks (specs/surface-parts.feature.md, Result strip): each check keeps its
// place, and its worst result is a shape as well as a colour. The marks' names carry the words.

export interface StripMark<Id extends string = string> {
  readonly id: Id;
  readonly name: string;
  readonly status: SeoSeverity | 'pass' | 'unchecked';
  /** The result in words ("1 error, 4 notices"). */
  readonly result: string;
}

const STEPS: Readonly<Record<string, (at: number, last: number) => number>> = {
  ArrowRight: (at, last) => (at === last ? 0 : at + 1),
  ArrowLeft: (at, last) => (at === 0 ? last : at - 1),
  Home: () => 0,
  End: (_at, last) => last,
};

export function ResultStrip<Id extends string>({ label, marks, onPick, testId }: { readonly label: string; readonly marks: readonly StripMark<Id>[]; readonly onPick?: (id: Id) => void; readonly testId?: string }) {
  // One tab stop: the mark the reader was on last.
  const [at, setAt] = useState(0);
  const words = (mark: StripMark<Id>) => `${mark.name}: ${mark.result}`;
  if (!onPick) {
    return (
      <span className="result-strip" role="img" aria-label={[label, ...marks.map(words)].join('. ')} data-testid={testId}>
        {marks.map((mark) => (
          <span key={mark.id} className="result-mark" data-status={mark.status} />
        ))}
      </span>
    );
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const next = STEPS[event.key]?.(at, marks.length - 1);
    if (next === undefined) return;
    event.preventDefault();
    setAt(next);
    (event.currentTarget.children[next] as HTMLElement).focus();
  };
  return (
    <div className="result-strip" role="toolbar" aria-label={label} data-testid={testId} onKeyDown={onKeyDown}>
      {marks.map((mark, i) => (
        <button key={mark.id} type="button" className="result-pick" tabIndex={i === Math.min(at, marks.length - 1) ? 0 : -1} aria-label={words(mark)} title={words(mark)} data-id={mark.id} onFocus={() => setAt(i)} onClick={() => onPick(mark.id)}>
          <span className="result-mark" data-status={mark.status} />
        </button>
      ))}
    </div>
  );
}
