// Spec: specs/audit-summary.spec.ts · Acceptance: specs/audit-summary.feature.md (audit-summary-words)
import { expect, test } from 'vitest';
import { pageAuditSummary } from '@app/specs/audit-summary.spec';
import { auditCounts, auditMark, auditTime, auditWords } from '../audit-summary-view';

const summary = (error: number, warning: number, info: number) => pageAuditSummary({ error, warning, info }, 0)!;

test('audit-summary-words', () => {
  const words = (error: number, warning: number, info: number) => {
    const page = summary(error, warning, info);
    return [auditMark(page), auditWords(page), auditCounts(page)];
  };
  expect(words(1, 2, 3)).toEqual(['error', '3 to fix', '1 error, 2 warnings']);
  expect(words(2, 0, 0)).toEqual(['error', '2 to fix', '2 errors']);
  expect(words(0, 1, 9)).toEqual(['warning', '1 to fix', '1 warning']);
  // Notices alone are a pass, as on the rail.
  expect(words(0, 0, 9)).toEqual(['pass', 'Nothing to fix', '']);
  expect(words(1200, 0, 0)[1]).toBe('1,200 to fix');
});

test('audit-summary-words: the time today, else the date', () => {
  const now = new Date(2026, 11, 22, 18, 0).getTime();
  // ICU puts a narrow no-break space before "AM".
  const at = (...date: [number, number, number, number, number]) => auditTime(new Date(...date).getTime(), now, 'en-US').replace(/\s/g, ' ');
  expect(at(2026, 11, 22, 9, 53)).toBe('9:53 AM');
  expect(at(2026, 11, 21, 9, 53)).toBe('Dec 21');
  expect(at(2025, 11, 22, 9, 53)).toBe('Dec 22, 2025');
});
