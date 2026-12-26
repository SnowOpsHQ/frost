import { Fragment, type ReactNode } from 'react';
import type { SeoSeverity } from '@app/specs/seo-rules.spec';
import { ErrorGlyph, InfoGlyph, WarningGlyph } from '../../icons';
import { isolatedTooltip, rawSegments } from '../../seo-view';

// Small building blocks of the SEO panels. Every page-derived string is rendered as React text
// inside a `<bdi>` (so a bidi override in it cannot reorder the chrome's own labels), never as
// markup and never as a link; long values are cut by styles.css with the full value in `title`.

/** Page text: inert, bidi-isolated, cut with an ellipsis, the full value as its tooltip. */
export function PageText({ value, className, testId, lines, parts, tooltip, role }: {
  readonly value: string;
  /** In place of the value, when more than it is hidden. */
  readonly tooltip?: string;
  readonly className?: string;
  readonly testId?: string;
  readonly lines?: 1 | 2 | 3;
  readonly parts?: readonly string[];
  /** Use inside a button when the wrapper's tooltip only repeats the label. */
  readonly role?: 'none';
}) {
  const clamp = lines && lines > 1 ? ` seo-clamp-${lines}` : ' seo-ellipsis';
  return (
    <bdi className={`seo-page-text${clamp}${className ? ` ${className}` : ''}`} title={isolatedTooltip(tooltip ?? value)} data-testid={testId} dir="auto" role={role}>
      {/* `parts`: the value in pieces with a break opportunity between them (they join to `value`). */}
      {parts
        ? parts.map((part, i) => (
            <Fragment key={i}>
              {i > 0 ? <wbr /> : null}
              {part}
            </Fragment>
          ))
        : value}
    </bdi>
  );
}

/** A card with a small uppercase heading and an optional badge (e.g. an issue count). */
export function Section({ title, badge, children, testId, hidden }: { readonly hidden?: boolean; readonly title: string; readonly badge?: ReactNode; readonly children: ReactNode; readonly testId?: string }) {
  return (
    <section className="seo-section" data-testid={testId} hidden={hidden}>
      <header className="seo-section-head">
        <h3 className="seo-section-title">{title}</h3>
        {badge}
      </header>
      {children}
    </section>
  );
}

/** A label / value row; `value` `null` renders frost's own "Not set". */
/** `unread`: the page has one and frost did not read it; `note`: what of the value is missing. */
export function FactRow({ label, value, testId, mono, unread, note }: { readonly label: string; readonly value: string | null; readonly testId?: string; readonly mono?: boolean; readonly unread?: boolean; readonly note?: string | null }) {
  return (
    <div className="seo-row">
      <dt className="seo-row-label">{label}</dt>
      <dd className="seo-row-value">
        {value === null || value === '' ? (
          <span className="seo-missing" data-testid={testId} data-missing="true">
            {unread ? 'Not read' : 'Not set'}
          </span>
        ) : (
          <PageText value={value} testId={testId} className={mono ? 'seo-mono' : undefined} />
        )}
        {note ? <span className="seo-note">{note}</span> : null}
      </dd>
    </div>
  );
}

const SEVERITY_GLYPH = { error: ErrorGlyph, warning: WarningGlyph, info: InfoGlyph } as const;
export const SEVERITY_LABEL: Readonly<Record<SeoSeverity, [string, string]>> = {
  error: ['error', 'errors'],
  warning: ['warning', 'warnings'],
  info: ['notice', 'notices'],
};

export function SeverityGlyph({ severity }: { readonly severity: SeoSeverity }) {
  const Glyph = SEVERITY_GLYPH[severity];
  return (
    <span className="seo-severity" data-severity={severity} aria-hidden="true">
      <Glyph />
    </span>
  );
}

/** Raw-view text: `RAW_VIEW_MARKED` characters (bidi and control characters) shown as visible markers. */
export function RawText({ text }: { readonly text: string }) {
  return (
    <>
      {rawSegments(text).map((segment, i) =>
        segment.kind === 'text' ? (
          segment.text
        ) : (
          <span key={i} className="seo-raw-marker" data-testid="seo-raw-marker" title={`Invisible character ${segment.code}`}>
            {segment.code}
          </span>
        ),
      )}
    </>
  );
}
