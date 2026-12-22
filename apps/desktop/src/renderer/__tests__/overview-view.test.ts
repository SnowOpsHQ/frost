// Acceptance: specs/seo-sidebar.feature.md (Overview and On-Page)
import { expect, test } from 'vitest';
import type { SeoAudit } from '@app/seo-core';
import { SEO_CATEGORIES, type SeoCategory, type SeoSeverity } from '@app/specs/seo-rules.spec';
import type { A11yView } from '../compliance-view';
import { checkAreas, checkLegend } from '../overview-view';
import { audit } from './ai-readiness-fixtures';

const DONE = { kind: 'results', report: { partial: false } } as unknown as A11yView;
const found = (...list: [SeoCategory, SeoSeverity][]) => ({ ...audit(), findings: list.map(([category, severity]) => ({ category, severity })) }) as unknown as SeoAudit;
const area = (value: SeoAudit, view: A11yView, id: SeoCategory) => checkAreas(value, view).find((entry) => entry.id === id)!;

test('check-areas-worst-first', () => {
  const value = found(['security', 'info'], ['security', 'error'], ['security', 'info'], ['images', 'warning'], ['social', 'info']);
  const areas = checkAreas(value, DONE);
  expect(areas.map((entry) => entry.id)).toEqual(SEO_CATEGORIES);
  expect(area(value, DONE, 'security')).toMatchObject({ status: 'error', result: '1 error, 2 notices', count: 3 });
  expect(area(value, DONE, 'images')).toMatchObject({ status: 'warning', result: '1 warning' });
  expect(area(value, DONE, 'title')).toMatchObject({ status: 'pass', result: 'passed' });
  expect(checkLegend(areas)).toEqual([
    { status: 'error', text: '1 with an error' },
    { status: 'warning', text: '1 with a warning' },
    { status: 'info', text: '1 with a notice' },
    { status: 'pass', text: '16 passed' },
  ]);
  expect(checkLegend(checkAreas(found(['images', 'warning'], ['title', 'warning']), DONE))[0]).toEqual({ status: 'warning', text: '2 with warnings' });
});

test('check-areas-not-run', () => {
  const idle: A11yView = { kind: 'idle' };
  expect(area(audit(), idle, 'accessibility')).toMatchObject({ status: 'unchecked', result: 'Not run' });
  expect(checkLegend(checkAreas(audit(), idle))).toEqual([{ status: 'pass', text: '18 passed' }, { status: 'unchecked', text: '1 not run' }]);
  const blind = { ...audit(), performance: null, javascript: { status: 'unavailable' }, compliance: { security: { headersKnown: false } } } as unknown as SeoAudit;
  expect(['performance', 'javascript', 'security'].map((id) => area(blind, DONE, id as SeoCategory))).toMatchObject([
    { status: 'unchecked', result: 'Not measured' },
    { status: 'unchecked', result: 'Not available' },
    { status: 'unchecked', result: 'Headers not read' },
  ]);
  expect(area(audit({ javascript: { status: 'pending' } }), DONE, 'javascript').result).toBe('Checking…');
  // Several reasons: the legend counts them together, and does not call them passes.
  expect(checkLegend(checkAreas(blind, idle))).toEqual([{ status: 'pass', text: '15 passed' }, { status: 'unchecked', text: '4 not complete' }]);
  // What it did find still shows, with the reason beside it.
  const partly = { ...blind, findings: [{ category: 'security', severity: 'error' }] } as unknown as SeoAudit;
  expect(area(partly, DONE, 'security')).toMatchObject({ status: 'error', result: 'Headers not read · 1 error' });
});
