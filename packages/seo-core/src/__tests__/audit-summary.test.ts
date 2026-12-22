// Spec: specs/audit-summary.spec.ts (findingsToFix, worstSeverity, pageAuditSummary), specs/audit-summary.schema.ts
// Acceptance: specs/audit-summary.feature.md (Rules)
import { describe, expect, test } from 'vitest';
import { PageAuditSummarySchema } from '@app/specs/audit-summary.schema';
import { findingsToFix, MAX_AUDIT_SUMMARY_COUNT, MAX_AUDIT_SUMMARY_TIME, pageAuditSummary, worstSeverity } from '@app/specs/audit-summary.spec';
import { SEO_CATEGORIES, type SeoSeverity } from '@app/specs/seo-rules.spec';
import { panelStatus } from '../audit';

const tally = (error: number, warning: number, info: number) => ({ error, warning, info });

describe('audit summary', () => {
  test('summary-counts-and-worst', () => {
    expect(pageAuditSummary(tally(1, 2, 4), 50)).toEqual({ toFix: 3, counts: tally(1, 2, 4), worst: 'error', auditedAt: 50 });
    expect(pageAuditSummary(tally(0, 2, 4), 50)).toMatchObject({ toFix: 2, worst: 'warning' });
    expect(pageAuditSummary(tally(0, 0, 4), 50)).toMatchObject({ toFix: 0, worst: 'info' });
    expect(pageAuditSummary(tally(0, 0, 0), 0)).toEqual({ toFix: 0, counts: tally(0, 0, 0), worst: null, auditedAt: 0 });
    // Everything it answers is valid on the wire, at the limits too.
    for (const summary of [pageAuditSummary(tally(0, 0, 0), 0), pageAuditSummary(tally(MAX_AUDIT_SUMMARY_COUNT, MAX_AUDIT_SUMMARY_COUNT, MAX_AUDIT_SUMMARY_COUNT), MAX_AUDIT_SUMMARY_TIME)]) {
      expect(PageAuditSummarySchema.safeParse(summary).success).toBe(true);
    }
  });

  test('summary-agrees-with-the-rail', () => {
    const mark = { error: 'error', warning: 'warn' } as const;
    for (const error of [0, 1, 3]) {
      for (const warning of [0, 1, 3]) {
        for (const info of [0, 1, 3]) {
          const counts = tally(error, warning, info);
          const findings = (Object.entries(counts) as [SeoSeverity, number][]).flatMap(([severity, n]) => Array.from({ length: n }, () => ({ category: 'title' as const, severity })));
          const status = panelStatus(findings, SEO_CATEGORIES);
          expect(findingsToFix(counts) > 0, JSON.stringify(counts)).toBe(status !== 'pass');
          const worst = worstSeverity(counts);
          expect(worst === 'error' || worst === 'warning' ? mark[worst] : 'pass', JSON.stringify(counts)).toBe(status);
        }
      }
    }
  });

  test('summary-refuses-bad-values', () => {
    for (const bad of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '1', null, undefined, 1n, MAX_AUDIT_SUMMARY_COUNT + 1]) {
      expect(pageAuditSummary({ error: bad, warning: 0, info: 0 }, 1), String(bad)).toBeNull();
      expect(pageAuditSummary({ error: 0, warning: bad, info: 0 }, 1), String(bad)).toBeNull();
      expect(pageAuditSummary({ error: 0, warning: 0, info: bad }, 1), String(bad)).toBeNull();
    }
    for (const bad of [-1, 1.5, Number.NaN, '1', null, undefined, MAX_AUDIT_SUMMARY_TIME + 1]) expect(pageAuditSummary(tally(0, 0, 0), bad), String(bad)).toBeNull();
  });
});
