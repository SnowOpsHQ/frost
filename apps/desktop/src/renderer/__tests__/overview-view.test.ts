// Acceptance: specs/seo-sidebar.feature.md (Overview and On-Page)
import { expect, test } from 'vitest';
import type { SeoAudit } from '@app/seo-core';
import { SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { SEO_CATEGORIES, type SeoCategory, type SeoSeverity } from '@app/specs/seo-rules.spec';
import type { A11yView } from '../compliance-view';
import { checkAreas, checkLegend } from '../overview-view';
import { audit } from './ai-readiness-fixtures';

const DONE = { kind: 'results', report: { partial: false, truncated: false } } as unknown as A11yView;
/** What each reader of the headers cannot say without them. */
const SECURITY_HEADERS_JUDGED = ['strict-transport-security', 'content-security-policy', 'x-content-type-options', 'x-frame-options', 'referrer-policy'];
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
  const blind = { ...audit(), performance: null, javascript: { status: 'unavailable' }, indexability: { ...audit().indexability, http: null }, compliance: { ...audit().compliance, security: { ...audit().compliance.security, headersKnown: false, undecided: SECURITY_HEADERS_JUDGED } } } as unknown as SeoAudit;
  expect(['indexability', 'performance', 'javascript', 'security'].map((id) => area(blind, DONE, id as SeoCategory))).toMatchObject([
    { status: 'unchecked', result: 'Headers not read' },
    { status: 'unchecked', result: 'Not measured' },
    { status: 'unchecked', result: 'Not available' },
    { status: 'unchecked', result: 'Headers not read' },
  ]);
  expect(area(audit({ javascript: { status: 'pending' } }), DONE, 'javascript').result).toBe('Checking…');
  // A served page cut short is compared as far as it was read: that is no clean answer.
  for (const status of ['ready', 'identical']) {
    expect(area(audit({ javascript: { status, verdict: null, verdictWhole: false, partial: true } }), DONE, 'javascript')).toMatchObject({ status: 'unchecked', result: 'Partial' });
    expect(area(audit({ javascript: { status, partial: false } }), DONE, 'javascript')).toMatchObject({ status: 'pass', notRun: null });
  }
  // Several reasons: the legend counts them together, and does not call them passes.
  // (No headers: no Link header either, which may carry hreflang.)
  expect(area(blind, DONE, 'hreflang')).toMatchObject({ status: 'unchecked', result: 'Headers not read' });
  expect(checkLegend(checkAreas(blind, idle))).toEqual([{ status: 'pass', text: '13 passed' }, { status: 'unchecked', text: '6 not complete' }]);
  // What it did find still shows, with the reason beside it.
  const partly = { ...blind, findings: [{ category: 'security', severity: 'error' }] } as unknown as SeoAudit;
  expect(area(partly, DONE, 'security')).toMatchObject({ status: 'error', result: 'Headers not read · 1 error' });
});

// Lists cut at their limit, a page read in part and an unread robots.txt: found clean so far is not a pass.
test('check-areas-read-in-part', () => {
  const page = (changes: object) => ({ ...audit(), page: { ...audit().page, ...changes } }) as unknown as SeoAudit;
  const notPassed = (value: SeoAudit) => checkAreas(value, DONE).filter((entry) => entry.status !== 'pass').map((entry) => `${entry.id}: ${entry.result}`);
  expect(notPassed(audit())).toEqual([]);
  expect(notPassed(page({ images: { analysed: 500, total: 900, missingAlt: 0 } }))).toEqual(['images: Partial']);
  expect(notPassed(page({ links: { ...audit().page.links, analysed: 1_000, total: 4_000 } }))).toEqual(['links: Partial']);
  // Hidden headings are not checked on purpose; a full list may leave visible ones out.
  expect(notPassed(page({ headingTotal: 9 }))).toEqual([]);
  expect(notPassed(page({ headings: Array.from({ length: SNAPSHOT_LIMITS.maxHeadings }, () => ({ level: 2, text: 'Heading' })), headingTotal: 900 }))).toEqual(['headings: Partial']);
  // (The comparison with the served page says itself how much of the page it had: `coverage-cases.ts`.)
  // Time ran out: each list and the text say themselves whether they were finished, and one that was is judged.
  expect(notPassed(page({ partial: true }))).toEqual([]);
  const { schema, indexability } = audit();
  const late = (changes: object = {}) => ({ ...page({ partial: true, headingsTruncated: true, textTruncated: true, blockingScriptsTruncated: true, images: { ...audit().page.images, total: 900 }, links: { ...audit().page.links, total: 4_000 }, ...changes }), schema: { ...schema, whole: false }, indexability: { ...indexability, hreflang: { ...indexability.hreflang, total: 90 } } }) as unknown as SeoAudit;
  const body = ['headings: Partial', 'hreflang: Partial', 'content: Partial', 'images: Partial', 'links: Partial', 'schema: Partial', 'performance: Partial'];
  expect(notPassed(late())).toEqual(body);
  expect(notPassed(late({ title: null, titleTotal: 1, description: null, descriptionTotal: 1, canonical: null, canonicalTotal: 1 }))).toEqual([
    'title: Not read', 'meta-description: Not read', 'headings: Partial', 'canonical: Not read', 'indexability: Partial', ...body.slice(1),
  ]);
  // None on the page is an answer, however little time was left.
  expect(notPassed(late({ images: { analysed: 0, total: 0, missingAlt: 0 }, links: { ...audit().page.links, analysed: 0, total: 0 }, headings: [], headingTotal: 0 }))).toEqual(['hreflang: Partial', 'content: Partial', 'schema: Partial', 'performance: Partial']);
  expect(notPassed({ ...audit(), schema: { ...audit().schema, partial: true, whole: false } } as unknown as SeoAudit)).toEqual(['schema: Partial']);

  const robots = (value: unknown) => ({ ...audit(), indexability: { ...audit().indexability, robots: value } }) as unknown as SeoAudit;
  expect(notPassed(robots({ outcome: 'pending', agents: [] }))).toEqual(['indexability: Checking…']);
  expect(notPassed(robots(null))).toEqual(['indexability: robots.txt not read']);
});
