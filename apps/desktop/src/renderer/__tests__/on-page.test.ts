// @vitest-environment jsdom
// Acceptance: specs/seo-sidebar.feature.md (Overview and On-Page), specs/seo-sheet-workflows.feature.md (On-Page)
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import { measureSnippet, type SeoAudit } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';

vi.mock('../ipc', () => ({ actions: {}, ipc: {} }));
const { OnPage } = await import('../components/seo/OnPage');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const URL_ = 'https://kitchen.example/guide';
const TITLE = 'Cold-brew coffee at home: a simple guide';
const DESCRIPTION = 'How to make smooth cold-brew coffee at home: the ratio, the grind, steeping times and storage, with no special kit.';

test('on-page-sections-answer', () => {
  const audit = {
    url: URL_,
    takenAt: 1,
    findings: [{ ruleId: 'images-missing-alt', category: 'images', severity: 'warning', title: 'Images without alt text' }],
    content: { snippet: measureSnippet(TITLE, DESCRIPTION) },
    page: {
      url: URL_, canonical: URL_, robots: null, lang: 'en', viewport: null, partial: false, textTruncated: false, wordCount: 440,
      title: { text: TITLE, length: TITLE.length }, titleTotal: 1,
      description: { text: DESCRIPTION, length: DESCRIPTION.length }, descriptionTotal: 1,
      headings: [{ level: 1, text: 'Cold brew', imageOnly: false }, { level: 3, text: 'Grind', imageOnly: false }], headingTotal: 2,
      links: { analysed: 2, total: 2, internal: 2, external: 0, other: 0, nofollow: 1 },
      images: { analysed: 2, total: 2, missingAlt: 1 },
    },
  } as unknown as SeoAudit;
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
