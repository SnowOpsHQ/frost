/** The audit summary on the wire (`audit-summary.spec.ts`), as `browser.watch` carries it on a tab. */
import { z } from 'zod';
import { MAX_AUDIT_SUMMARY_COUNT, MAX_AUDIT_SUMMARY_TIME, type PageAuditSummary } from './audit-summary.spec';
import { SEO_SEVERITIES } from './seo-rules.spec';

const count = z.int().nonnegative().max(MAX_AUDIT_SUMMARY_COUNT);

export const PageAuditSummarySchema: z.ZodType<PageAuditSummary> = z.strictObject({
  toFix: z.int().nonnegative().max(MAX_AUDIT_SUMMARY_COUNT * 2),
  counts: z.strictObject({ error: count, warning: count, info: count }),
  worst: z.enum(SEO_SEVERITIES).nullable(),
  auditedAt: z.int().nonnegative().max(MAX_AUDIT_SUMMARY_TIME),
});
