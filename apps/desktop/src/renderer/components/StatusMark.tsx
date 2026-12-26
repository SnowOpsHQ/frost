import type { SeoSeverity } from '@app/specs/seo-rules.spec';
import { PassCheck } from '../icons';

export type StatusMarkStatus = SeoSeverity | 'pass' | 'unchecked';

/**
 * A status by shape and hue (specs/surface-parts.feature.md). Decoration: the words beside it say the
 * same. For a page's audit summary the status is `toFix > 0 ? worst : 'pass'`, as the SEO Rail's marks.
 */
export function StatusMark({ status, sharedCheck = false }: { readonly status: StatusMarkStatus; readonly sharedCheck?: boolean }) {
  return (
    <span className="status-mark" data-status={status} aria-hidden="true">
      {status === 'pass' && !sharedCheck ? <PassCheck /> : null}
    </span>
  );
}
