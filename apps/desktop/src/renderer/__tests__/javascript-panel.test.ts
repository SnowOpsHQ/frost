// @vitest-environment jsdom
// Acceptance: specs/seo-javascript.feature.md (Panel focus, Panel words)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { runAudit, type PageSnapshot, type SeoAudit } from '@app/seo-core';
import { SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { collectedSnapshot } from '../../../../../packages/seo-core/src/__tests__/coverage-cases';
import { cleanSnapshot, servedOf } from '../../../../../packages/seo-core/src/__tests__/fixtures';
import type { TabState } from '@app/specs/browser.spec';
import { JavaScript } from '../components/seo/JavaScript';

vi.mock('../ipc', () => ({ actions: {}, ipc: { javascript: { refetchServed: { mutate: async () => true } } } }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const none = { added: [], addedTotal: 0, removed: [], removedTotal: 0, served: 0, rendered: 0 };
const links = Array.from({ length: 30 }, (_, i) => ({ key: `k${i}`, label: `Link ${i}`, detail: '', url: `https://example.com/${i}`, count: 1 }));
const ready = {
  status: 'ready', verdict: 'different', fields: [], partial: false, headings: none, structuredData: none,
  links: { ...none, added: links, addedTotal: 30 },
  noscript: { count: 0, wordCount: 0, linkCount: 0 },
  metrics: { servedWords: 10, renderedWords: 10, wordShare: 0, servedLinks: 0, renderedLinks: 30, linksAdded: 30, linkShare: 1 },
  linksCut: false,
  compared: { fields: [], links: true, headings: true, structuredData: true },
  fetch: { status: 200, bytes: 10, truncated: false, durationMs: 5, userAgent: null, finalUrl: 'https://example.com/', redirects: 0 },
};
const audit = (javascript: unknown) => ({ ...runAudit(cleanSnapshot()), javascript }) as SeoAudit;
const tab = { id: 1 } as TabState;

let host: HTMLElement;
let root: Root;
const show = (javascript: unknown) => act(() => root.render(createElement(JavaScript, { audit: audit(javascript), tab })));
const press = async (button: HTMLButtonElement) => {
  button.focus();
  await act(async () => button.click());
};
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(() => root.unmount());
  host.remove();
});

test('js-show-more-keeps-the-focus', async () => {
  await show(ready);
  const list = host.querySelector('[data-testid="seo-js-links-added"]')!;
  await press([...list.querySelectorAll('button')].find((button) => button.textContent!.startsWith('Show more'))!);
  // All 30 are listed and the button is gone: the focus is on the first one it added.
  expect(list.querySelectorAll('[data-testid="seo-js-item"]')).toHaveLength(30);
  expect(document.activeElement).toBe(list.querySelectorAll('[data-testid="seo-js-item"]')[20]);
});

test('js-fetch-again-keeps-the-focus', async () => {
  await show(ready);
  await press(host.querySelector<HTMLButtonElement>('[data-testid="seo-js-refetch"]')!);
  await show({ status: 'pending' });
  const state = host.querySelector('[data-testid="seo-js-state"]');
  expect(document.activeElement).toBe(state);
  await show(ready);
  expect(document.activeElement).toBe(host.querySelector('[data-testid="seo-js-state"]'));
  expect((document.activeElement as HTMLElement).tabIndex).toBe(-1);
});

test('js-fetch-again-never-takes-the-focus-back', async () => {
  await show(ready);
  await press(host.querySelector<HTMLButtonElement>('[data-testid="seo-js-refetch"]')!);
  const elsewhere = document.body.appendChild(document.createElement('button'));
  elsewhere.focus();
  await show({ status: 'pending' });
  expect(document.activeElement).toBe(elsewhere);
  elsewhere.remove();
});

/** The panel on `rendered` beside `served`, its own HTML with changes. */
const compare = async (rendered: Partial<PageSnapshot>, served: Parameters<typeof servedOf>[1] = {}, fetch: object = {}) => {
  const page = collectedSnapshot(rendered);
  const base = page.served as Extract<NonNullable<PageSnapshot['served']>, { status: 'ready' }>;
  await act(() => root.render(createElement(JavaScript, { audit: runAudit({ ...page, served: { ...base, fetch: { ...base.fetch, ...fetch }, snapshot: servedOf(page, served) } }), tab })));
};
const field = (id: string) => host.querySelector<HTMLElement>(`[data-testid="seo-js-field"][data-field="${id}"]`)!;
const verdict = () => host.querySelector('[data-testid="seo-js-verdict"]')!.textContent;
const PAGE = collectedSnapshot();

test('js-totals-of-both-sides', async () => {
  await compare({ wordCount: 103, images: [], imageTotal: 0, links: [PAGE.links[0]!, PAGE.links[0]!], linkTotal: 2 }, { wordCount: 100 });
  expect(field('word-count').dataset.status).toBe('same');
  expect(field('word-count').querySelector('.js-field-value')!.textContent).toBe('100 served, 103 rendered');
  expect(field('images').querySelector('.js-field-value')!.textContent).toBe('0');
  expect(field('links').querySelector('[data-testid="seo-js-totals"]')!.textContent).toBe('1 different web address');
  expect(field('headings').querySelector('[data-testid="seo-js-totals"]')).toBeNull();
  // One side with none.
  await compare({}, { images: [], imageTotal: 0, links: [], linkTotal: 0 });
  expect(field('images').querySelector('[data-testid="seo-js-served-value"]')!.textContent).toBe('0');
  expect(field('links').querySelector('[data-testid="seo-js-totals"]')!.textContent).toMatch(/^0 served, \d+ rendered different web addresses$/);
  // Fewer compared than there are.
  await compare({ headingTotal: 900 }, { headingTotal: 900 });
  expect(field('headings').querySelector('[data-testid="seo-js-totals"]')!.textContent).toBe(`${PAGE.headings.length} compared`);
});

test('js-part-claims-no-match', async () => {
  const words = /fields match$|Same on both sides|No field differs\.|Added by JavaScript|Only after JavaScript/;
  const marks = () => host.querySelectorAll('.js-field .seo-pass-check').length;
  const total = host.querySelectorAll('.js-field').length;
  await compare({});
  expect(verdict()).toMatch(/^(\d+) of \1 fields match$/);
  expect(marks()).toBe(host.querySelectorAll('.js-field').length);
  expect(marks()).toBeGreaterThan(total);
  // The served body was cut before the links and the canonical.
  for (const [served, fetch] of [[{}, { truncated: true }], [{ partial: true }, {}], [{ textTruncated: true }, {}]] as const) {
    await compare({}, { ...served, links: [], linkTotal: 0, canonicals: [], canonicalTotal: 0 }, fetch);
    expect(marks()).toBe(0);
    expect(verdict()).toMatch(/fields match in what was read$/);
    expect(host.textContent).not.toMatch(words);
    expect(field('canonical').textContent).toContain('Not in the served HTML as far as it was read');
    expect(host.querySelector('[data-testid="seo-js-links-added"]')!.textContent).toContain('Only in the rendered page');
    expect(host.querySelector('[data-testid="seo-js-links-part"]')!.textContent).toContain('may be there too');
    await act(async () => host.querySelector<HTMLButtonElement>('[data-filter="different"]')!.click());
    expect(host.textContent).not.toMatch(words);
    await act(async () => host.querySelector<HTMLButtonElement>('[data-filter="all"]')!.click());
  }
  await compare({}, { partial: true });
  expect(host.querySelector('.js-bar-note')!.textContent).toBe('Same in what was read');
  // Only the lists of links were cut.
  await compare({}, { links: [], linkTotal: PAGE.linkTotal });
  expect(marks()).toBe(host.querySelectorAll('.js-field').length);
  expect(host.querySelector('[data-testid="seo-js-links-added"]')!.textContent).toContain('Only in the rendered page');
  // One field.
  await compare({ headingTotal: 900 }, { headingTotal: 900 });
  expect(field('h1').dataset.whole).toBe('false');
  expect(field('h1').querySelector('.seo-pass-check')).toBeNull();
  expect(field('title').querySelector('.seo-pass-check')).not.toBeNull();
  expect(host.querySelector('[data-testid="seo-js-part"]')).not.toBeNull();
});

test('js-cut-address-does-not-open', async () => {
  const href = `https://example.com/${'a'.repeat(SNAPSHOT_LIMITS.maxUrlChars)}`.slice(0, SNAPSHOT_LIMITS.maxUrlChars);
  await compare({ links: [{ ...PAGE.links[0]!, href }, PAGE.links[0]!], linkTotal: 2 }, { links: [], linkTotal: 0 });
  const items = [...host.querySelectorAll('[data-testid="seo-js-links-added"] [data-testid="seo-js-item"]')];
  expect(items.map((item) => [item.querySelector('.seo-js-open') !== null, item.querySelector('[data-testid="seo-url-cut"]') !== null])).toEqual([[false, true], [true, false]]);
});
