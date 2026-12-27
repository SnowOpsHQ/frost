// @vitest-environment jsdom
// Acceptance: specs/surface-parts.feature.md (Section row; What the reader opened), specs/seo-sheet-workflows.feature.md
// (On-Page), specs/seo-sidebar.feature.md (Sidebar: focus)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { measureSnippet, type SeoAudit, type SeoAuditResponse } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import type { SeoPanelId } from '@app/specs/seo-sidebar.spec';
import { audit as cleanAudit } from './ai-readiness-fixtures';

const rerunAudit = vi.hoisted(() => vi.fn(() => Promise.resolve(true)));
vi.mock('../ipc', () => {
  const never = () => new Promise<never>(() => undefined);
  const procedure: unknown = new Proxy(() => undefined, { get: (_target, key) => (key === 'then' ? undefined : key === 'query' || key === 'mutate' ? never : procedure) });
  return { ipc: procedure, actions: new Proxy({ rerunAudit }, { get: (target, key) => (key === 'then' ? undefined : key === 'rerunAudit' ? target.rerunAudit : never) }) };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const scrolled = vi.fn<(this: Element) => void>();
Element.prototype.scrollIntoView = scrolled;
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
const { SeoSidebar } = await import('../components/SeoSidebar');

const URL_ = 'https://kitchen.example/guide';
const TITLE = 'Cold-brew coffee at home: a simple guide';
const DESCRIPTION = 'How to make smooth cold-brew coffee at home.';

function audited(takenAt = 1, url = URL_): SeoAuditResponse {
  const audit = {
    ...cleanAudit(),
    url,
    takenAt,
    compliance: { ...cleanAudit().compliance, accessibility: { status: 'not-run' } },
        content: {
      available: true,
      truncated: false,
      words: 3,
      language: { code: 'en', source: 'declared', stopWords: true },
      fields: { title: [], h1: [], url: [], 'first-words': [], headings: [] },
      ngrams: { 1: [], 2: [], 3: [] },
      readability: { status: 'not-available', reason: 'too-short' },
      sentences: { status: 'not-available' },
      snippet: measureSnippet(TITLE, DESCRIPTION),
    },
    page: {
      ...cleanAudit().page,
      url, canonical: url, canonicalTotal: 1, robots: null, robotsTotal: 0, lang: 'en', viewport: null, partial: false, textTruncated: false, wordCount: 440,
      title: { text: TITLE, length: TITLE.length }, titleTotal: 1,
      description: { text: DESCRIPTION, length: DESCRIPTION.length }, descriptionTotal: 1,
      headings: [{ level: 1, text: 'Cold brew', imageOnly: false }], headingTotal: 1,
      links: { analysed: 0, total: 0, internal: 0, external: 0, other: 0, nofollow: 0 }, linkList: [],
      images: { analysed: 0, total: 0, missingAlt: 0 }, imageList: [],
      social: {},
    },
  } as unknown as SeoAudit;
  return { status: 'ready', url, audit };
}
const PENDING: SeoAuditResponse = { status: 'pending', url: URL_ };

let host: HTMLDivElement;
let root: Root;
let seq = 0;
const tabAt = (url: string) => ({ id: 1, url, documentSeq: 1, title: TITLE, loading: false, error: null, crashed: false, highlight: 'off' }) as unknown as TabState;
/** The sheet with `response`; `panel` jumps there, as the palette does. */
let jump: { panel: SeoPanelId; focus: boolean; seq: number } | null = null;
const show = (response: SeoAuditResponse, panel?: SeoPanelId, folded = false) => {
  if (panel) jump = { panel, focus: false, seq: ++seq };
  return act(async () => root.render(createElement(SeoSidebar, { tab: tabAt(response.url), open: !folded, folded, response, onOpenChange: () => undefined, jump: jump as never })));
};
const one = <T extends HTMLElement = HTMLElement>(id: string) => host.querySelector<T>(`[data-testid="${id}"]`)!;
const click = (el: HTMLElement) =>
  act(async () => {
    el.focus();
    el.click();
    // A row's `toggle` event comes in a later task.
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
const row = (name: string) => one<HTMLDetailsElement>(`seo-${name}-section`);
const flip = (name: string) => click(row(name).querySelector('summary')!);
const open = () => ['search', 'headings', 'url', 'content', 'links', 'images'].filter((name) => row(name).open);

beforeEach(() => {
  scrolled.mockClear();
  rerunAudit.mockClear();
  jump = null;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

// specs/workspace-layout.feature.md
test('folding-the-active-dock moves focus from the hidden filter to its SEO Rail item', async () => {
  const response = audited();
  await show(response, 'links');
  const filter = one('seo-links-search');
  filter.focus();
  expect(document.activeElement).toBe(filter);
  await show(response, undefined, true);
  expect(one('seo-panel').hidden).toBe(true);
  expect(document.activeElement).toBe(host.querySelector('[data-testid="seo-rail-item"][data-panel="links"]'));
});

test('sections-stay-as-the-reader-left-them', async () => {
  await show(audited(), 'on-page');
  expect(open()).toEqual(['search', 'headings']);
  await flip('headings');
  await flip('links');
  expect(open()).toEqual(['search', 'links']);
  // Another panel by a row's button, and back: the rows are as they were, and the button is in view with the focus.
  await click(one('seo-jump-links'));
  expect(one('seo-panel').dataset.panel).toBe('links');
  scrolled.mockClear();
  await click(host.querySelector<HTMLElement>('.finding-back')!);
  expect(open()).toEqual(['search', 'links']);
  expect(document.activeElement).toBe(one('seo-jump-links'));
  expect(scrolled.mock.contexts).toContain(one('seo-jump-links'));
  // A new audit: the skeleton stands in the panel's place meanwhile.
  await show(PENDING);
  expect(one('seo-pending')).not.toBeNull();
  await show(audited(2));
  expect(open()).toEqual(['search', 'links']);
  // Another page starts as every page does.
  const other = 'https://kitchen.example/other';
  await show({ status: 'pending', url: other });
  await show(audited(3, other));
  expect(open()).toEqual(['search', 'headings']);
});

test('content-view-outlives-an-audit', async () => {
  await show(audited(), 'content');
  const pressed = () => host.querySelector('[data-testid="seo-content-view"][aria-pressed="true"]')!.textContent;
  await click(host.querySelector<HTMLElement>('[data-testid="seo-content-view"][data-view="readability"]')!);
  await show(PENDING);
  await show(audited(2));
  expect(pressed()).toBe('Readability');
  // A row's button still leads to its own view.
  await show(audited(2), 'on-page');
  await flip('content');
  await click(one('seo-jump-content'));
  expect(pressed()).toBe('Phrases');
});

test('an-audit-keeps-the-focus', async () => {
  await show(audited(), 'on-page');
  const audit = () => one<HTMLButtonElement>('seo-rerun');
  await click(audit());
  expect(rerunAudit).toHaveBeenCalledOnce();
  await show(PENDING);
  // Busy, not gone: it keeps the focus and runs nothing more.
  expect(audit().disabled).toBe(false);
  expect(audit().getAttribute('aria-disabled')).toBe('true');
  await click(audit());
  expect(rerunAudit).toHaveBeenCalledOnce();
  await show(audited(2));
  expect(audit().getAttribute('aria-disabled')).toBe('false');
  // A control of the panel that the audit takes away hands it over; focus elsewhere stays.
  row('links').querySelector('summary')!.focus();
  await show(PENDING);
  expect(document.activeElement).toBe(audit());
  one('seo-collapse').focus();
  await show(audited(3));
  await show(PENDING);
  expect(document.activeElement).toBe(one('seo-collapse'));
  // Retry goes with the message it stands in.
  await show({ status: 'unavailable', url: URL_, reason: 'timeout' });
  await click(one('seo-retry'));
  expect(rerunAudit).toHaveBeenCalledTimes(2);
  await show(PENDING);
  expect(document.activeElement).toBe(audit());
});

test('show-on-page-keeps-the-focus-when-the-image-is-gone', async () => {
  const response = audited() as Extract<SeoAuditResponse, { status: 'ready' }>;
  const image = { src: 'https://kitchen.example/jar.png', alt: null };
  const finding = { ruleId: 'images-missing-alt', category: 'images', severity: 'warning', title: 'Images without alt text', why: '', fix: '', details: { facts: [], samples: [], count: 1 } };
  const page = { ...response.audit.page, images: { analysed: 1, total: 1, missingAlt: 1 }, imageList: [image] };
  await show({ ...response, audit: { ...response.audit, findings: [finding], counts: { error: 0, warning: 1, info: 0 }, page } as unknown as SeoAudit });
  const button = [...host.querySelectorAll<HTMLElement>('.finding-actions .seo-link-button')].find((el) => el.textContent === 'Show on page')!;
  await click(button);
  // No outline came back: the image is not there any more, and the same button offers the way out.
  await act(() => new Promise((resolve) => setTimeout(resolve, 350)));
  expect(button.textContent).toBe('Check the page again');
  expect(document.activeElement).toBe(button);
  await click(button);
  expect(rerunAudit).toHaveBeenCalledOnce();
});
