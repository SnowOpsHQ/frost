import type { SeoSeverity } from '@app/specs/seo-rules.spec';
import { PassCheck } from '../icons';

export type StatusMarkStatus = SeoSeverity | 'pass' | 'unchecked';

function mark(status: StatusMarkStatus, check = false) {
  return (
    <span className="status-mark" data-status={status} aria-hidden="true">
      {check ? <PassCheck /> : null}
    </span>
  );
}

// Reuse immutable descriptions, never DOM nodes or page data. The passing
// mark in a table uses the local CSS mask in place of an SVG per row.
export const TABLE_MARKS = {
  pass: mark('pass'),
  unchecked: mark('unchecked'),
  warning: mark('warning'),
  error: mark('error'),
  info: mark('info'),
} as const;

/**
 * A status by shape and hue (specs/surface-parts.feature.md). Decoration: the words beside it say the
 * same. For a page's audit summary the status is `toFix > 0 ? worst : 'pass'`, as the SEO Rail's marks.
 */
export function StatusMark({ status, sharedCheck = false }: { readonly status: StatusMarkStatus; readonly sharedCheck?: boolean }) {
  return status === 'pass' && !sharedCheck ? mark('pass', true) : TABLE_MARKS[status];
}
