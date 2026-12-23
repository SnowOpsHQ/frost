import type { PageAuditSummary } from '@app/specs/audit-summary.spec';
import type { SeoSeverity } from '@app/specs/seo-rules.spec';
import { formatCount } from './seo-view';

// The words and the mark for a page's audit summary, the same on every surface that shows one (the Chrome
// Row, the Tab Strip, the Status Bar, the Start View and History; spec `audit-summary.feature.md`, One wording). Pure.

/** The `StatusMark` status: the worst severity while there is something to fix, else a pass. */
export function auditMark({ toFix, worst }: PageAuditSummary): SeoSeverity | 'pass' {
  return toFix > 0 && worst !== null ? worst : 'pass';
}

export function auditWords({ toFix }: PageAuditSummary): string {
  return toFix > 0 ? `${formatCount(toFix)} to fix` : 'Nothing to fix';
}

/** One severity's count: "1 error", "2 warnings". */
export function severityCount(severity: 'error' | 'warning', n: number): string {
  return `${formatCount(n)} ${severity}${n === 1 ? '' : 's'}`;
}

/** What there is to fix by severity ("1 error, 2 warnings"), or `''`. */
export function auditCounts({ counts }: PageAuditSummary): string {
  return (['error', 'warning'] as const)
    .filter((severity) => counts[severity] > 0)
    .map((severity) => severityCount(severity, counts[severity]))
    .join(', ');
}

/** When the page was audited: the time today, else the date, with its year once that is another. */
export function auditTime(at: number, now: number, locale?: string): string {
  const date = new Date(at);
  const today = new Date(now);
  if (date.toDateString() === today.toDateString()) return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(date);
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', ...(date.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }) }).format(date);
}
