// @vitest-environment jsdom
// Acceptance: specs/seo-sidebar.feature.md (Overview and On-Page), specs/seo-sheet-workflows.feature.md (On-Page)
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import { measureSnippet, type SeoAudit } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { audit as cleanAudit } from './ai-readiness-fixtures';

vi.mock('../ipc', () => ({ actions: {}, ipc: {} }));
const { OnPage } = await import('../components/seo/OnPage');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const URL_ = 'https://kitchen.example/guide';
const TITLE = 'Cold-brew coffee at home: a simple guide';
const DESCRIPTION = 'How to make smooth cold-brew coffee at home: the ratio, the grind, steeping times and storage, with no special kit.';

const auditOf = (page: object = {}, findings: object[] = []) =>
  ({
    ...cleanAudit(),
    indexability: { ...cleanAudit().indexability, robotsMeta: (page as { robotsMeta?: object[] }).robotsMeta ?? [] },
    url: URL_,
    takenAt: 1,
    findings,
    content: { snippet: measureSnippet(TITLE, DESCRIPTION) },
    page: {
      ...cleanAudit().page,
      url: URL_, canonical: URL_, robots: null, robotsTotal: 0, lang: 'en', viewport: null, partial: false, textTruncated: false, wordCount: 440,
      title: { text: TITLE, length: TITLE.length }, titleTotal: 1,
      description: { text: DESCRIPTION, length: DESCRIPTION.length }, descriptionTotal: 1,
      headings: [{ level: 1, text: 'Cold brew', imageOnly: false }, { level: 3, text: 'Grind', imageOnly: false }], headingTotal: 2,
      links: { analysed: 2, total: 2, internal: 2, external: 0, other: 0, nofollow: 1 },
      images: { analysed: 2, total: 2, missingAlt: 1 },
      ...page,
    },
  }) as unknown as SeoAudit;

test('on-page-sections-answer', () => {
  const audit = auditOf({}, [{ ruleId: 'images-missing-alt', category: 'images', severity: 'warning', title: 'Images without alt text' }]);
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const shortcut = vi.fn();
  act(() => root.render(createElement(OnPage, { audit, tab: { id: 1, highlight: 'off' } as TabState, shortcut })));
  const one = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
  const rows = [...host.querySelectorAll('details')];
  expect(rows.map((row) => [row.querySelector('h3')!.textContent, row.open, row.querySelector('.sheet-section-answer')!.textContent])).toEqual([
    ['Search appearance', true, 'Warning: Description is cut off on mobile'],
    ['Headings', true, '1 H1, 1 H3'],
    ['URL and indexing', false, 'Canonical points to this page, robots not set'],
    ['Content', false, '440 words'],
    ['Links', false, '2 internal, 0 external'],
    ['Images', false, 'Warning: 1 of 2 has no alt text'],
  ]);
  // The dropped words are marked in the text itself, and said to assistive technology.
  const text = one('seo-fact-description-value');
  const lost = text.querySelector('mark')!.textContent!;
  expect(lost.length).toBeGreaterThan(0);
  expect(DESCRIPTION.endsWith(lost)).toBe(true);
  expect(text.textContent!.replace('Not shown: ', '')).toBe(DESCRIPTION);
  expect(one('seo-fact-description-verdict').textContent).toBe('Cut off on mobile');
  expect(one('seo-fact-title-verdict').textContent).toBe('Good length');
  expect(one('seo-fact-title-value').querySelector('mark')).toBeNull();
  // Only the levels in use; the tools beside them are named.
  expect([...host.querySelectorAll('.seo-heading-count')].map((level) => level.textContent)).toEqual(['H11', 'H31']);
  expect(one('seo-highlight-headings').textContent).toBe('Highlight on page');
  expect(one('seo-headings-copy-csv').textContent).toBe('Copy as CSV');
  for (const [id, panel, target] of [['seo-mobile-cut', 'content', 'seo-content-snippet'], ['seo-jump-content', 'content', 'seo-content-ngrams'], ['seo-jump-links', 'links', 'seo-links-search'], ['seo-jump-images', 'images', 'seo-images-shown']] as const) {
    act(() => one(id).click());
    expect(shortcut, id).toHaveBeenLastCalledWith(panel, one(id), target);
  }
  act(() => root.unmount());
  host.remove();
});

// The open rows say it too: nothing frost did not read is given as a count or as clean.
test('on-page-evidence-says-what-was-not-read', () => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const body = (page: object, id: string) => {
    act(() => root.render(createElement(OnPage, { audit: auditOf(page), tab: { id: 1, highlight: 'off' } as TabState, shortcut: vi.fn() })));
    return host.querySelector(`[data-testid="${id}"] .sheet-section-body`)!.textContent!;
  };
  const list = (count: number) => Array.from({ length: count }, () => ({ level: 2, text: 'Heading', imageOnly: false }));
  expect(body({}, 'seo-headings-section')).not.toMatch(/Showing|hidden/);
  expect(body({ headingTotal: 3 }, 'seo-headings-section')).toMatch(/1 hidden heading is not listed\.$/);
  expect(body({ headings: [], headingTotal: 3 }, 'seo-headings-section')).toBe('No visible headings on this page.3 hidden headings are not listed.');
  expect(body({ headings: [], headingTotal: 0 }, 'seo-headings-section')).toBe('No headings on this page.');
  expect(body({ headings: list(SNAPSHOT_LIMITS.maxHeadings), headingTotal: 900 }, 'seo-headings-section')).toMatch(/Showing the first 300 of 900 headings, hidden ones included\.$/);

  const partial = { partial: true, headingsTruncated: true, textTruncated: true };
  expect(body({ ...partial, headingTotal: 9 }, 'seo-headings-section')).toMatch(/The page has 9 headings, not all of them read\.$/);
  expect(body({ ...partial, headings: [], headingTotal: 9 }, 'seo-headings-section')).toBe('Headings not read.The page has 9 headings, not all of them read.');
  expect(body({ ...partial, wordCount: 0 }, 'seo-content-section')).toBe('Words not countedOpen Content');
  expect(body({ ...partial, links: { analysed: 0, total: 40, internal: 0, external: 0, other: 0, nofollow: 0 } }, 'seo-links-section')).toBe('40 links on the page.Not readOpen Links');
  expect(body({ ...partial, images: { analysed: 0, total: 20, missingAlt: 0 } }, 'seo-images-section')).toBe('20 images on the pageAlt text not checkedOpen Images');
  // A heading of which nothing was read is not an empty one.
  expect(body({ headings: [{ level: 1, text: '', imageOnly: false }, { level: 2, text: '', imageOnly: false, truncated: true }] }, 'seo-headings-section')).toMatch(/H1Empty headingH2Text not read$/);
  // A robots tag cut before its end, and links whose rel was: what was not seen may follow.
  expect(body({ robots: 'max-snippet:20', robotsTotal: 1 }, 'seo-url-section')).not.toMatch(/Not read/);
  expect(body({ robots: 'max-snippet:20', robotsTotal: 1, robotsMeta: [{ name: 'robots', content: 'max-snippet:20', truncated: true }] }, 'seo-url-section')).toMatch(/max-snippet:20Not read to its end/);
  const link = { href: 'https://kitchen.example/a', scheme: 'https:', rel: 'external', text: 'A', kind: 'internal', target: null };
  const nofollow = (...rels: [string, boolean][]) => body({ linkList: rels.map(([rel, cut]) => ({ ...link, rel, ...(cut ? { relTruncated: true } : {}) })) }, 'seo-links-section');
  expect(nofollow(['external', false], ['nofollow', true])).toMatch(/ 1 nofollow/);
  expect(nofollow(['external', true], ['nofollow', true])).toMatch(/ 1\+ nofollow/);
  // A title the page has, not read: not "Empty".
  body({ ...partial, title: null }, 'seo-search-section');
  expect(host.querySelector('[data-testid="seo-fact-title-value"]')!.textContent).toBe('Not read');
  expect(host.querySelector('[data-testid="seo-fact-title-verdict"]')!.textContent).toBe('Not read');
  act(() => root.unmount());
  host.remove();
});
