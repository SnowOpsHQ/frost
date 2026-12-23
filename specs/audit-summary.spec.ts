/**
 * The audit summary: what frost keeps of a page's last SEO audit once the audit itself is gone
 * (surface polish, row 2 Groundwork; acceptance: `audit-summary.feature.md`). Numbers, a severity and
 * a time, never page content. Main holds it in memory on each open tab and stores it beside the page's
 * visit; it is never synced and never sent anywhere.
 *
 * Plain values (no Zod), so the chrome renderer can use them; the wire schema is
 * `audit-summary.schema.ts`.
 */
import { MAX_DATE_TIME } from './date-range.spec';
import { SEO_SEVERITIES, type SeoSeverity } from './seo-rules.spec';

/** How many findings of each severity an audit has (`SeoAudit.counts`). */
export type SeverityTally = Readonly<Record<SeoSeverity, number>>;

export interface PageAuditSummary {
  /** Findings to fix (`findingsToFix`): the Overview's "N to fix". */
  readonly toFix: number;
  readonly counts: SeverityTally;
  /** The worst severity found; `null` when the audit found nothing. */
  readonly worst: SeoSeverity | null;
  /** When the page was audited (ms since the epoch). */
  readonly auditedAt: number;
}

/** Migration adding the summary's four columns to `recent_visits` (forward-only). */
export const AUDIT_SUMMARY_MIGRATION_ID = '0248_recent_visits_audit_summary' as const;

/** The largest count of one severity believed when read back; a real audit is far below it. */
export const MAX_AUDIT_SUMMARY_COUNT = 1_000_000;
/** The last time a `Date` can hold: a later stored time is not one. */
export const MAX_AUDIT_SUMMARY_TIME = MAX_DATE_TIME;

/** What there is to fix: errors and warnings (a notice is not). The one rule behind every "N to fix". */
export function findingsToFix(counts: SeverityTally): number {
  return counts.error + counts.warning;
}

/** The worst severity with a finding (`SEO_SEVERITIES` is ordered worst first), else `null`. */
export function worstSeverity(counts: SeverityTally): SeoSeverity | null {
  return SEO_SEVERITIES.find((severity) => counts[severity] > 0) ?? null;
}

const isWhole = (value: unknown, max: number): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max;

/**
 * The summary of an audit with `counts`, taken at `auditedAt`; `null` unless every value is a whole
 * number in range. Only the counts and the time are ever stored: `toFix` and `worst` follow from them
 * here, so a stored summary cannot contradict itself.
 */
export function pageAuditSummary(counts: Readonly<Record<SeoSeverity, unknown>>, auditedAt: unknown): PageAuditSummary | null {
  const { error, warning, info } = counts;
  if (!isWhole(error, MAX_AUDIT_SUMMARY_COUNT) || !isWhole(warning, MAX_AUDIT_SUMMARY_COUNT) || !isWhole(info, MAX_AUDIT_SUMMARY_COUNT)) return null;
  if (!isWhole(auditedAt, MAX_AUDIT_SUMMARY_TIME)) return null;
  const tally = { error, warning, info };
  return { toFix: findingsToFix(tally), counts: tally, worst: worstSeverity(tally), auditedAt };
}
