// @vitest-environment jsdom
// Acceptance: specs/seo-panels.feature.md (Panels: focus), specs/seo-javascript.feature.md (js-fetch-again-through-the-whole-audit)
//
// The page panels in the SEO Sheet as `SeoSidebar` mounts them: whichever control has the focus, it is
// never lost when an audit takes the panel away, brings another one, or leaves nothing to show.
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { runAudit, type PageSnapshot, type SeoAudit, type SeoAuditResponse } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { IDLE_A11Y_RUN, type AccessibilityRunState } from '@app/specs/seo-compliance.spec';
import type { SeoPanelId } from '@app/specs/seo-sidebar.spec';
import { BUSY_PAGE, collectedSnapshot } from '../../../../../packages/seo-core/src/__tests__/coverage-cases';

vi.mock('../ipc', () => {
  const never = () => new Promise<never>(() => undefined);
  const procedure: unknown = new Proxy(() => undefined, { get: (_target, key) => (key === 'then' ? undefined : key === 'query' || key === 'mutate' ? never : procedure) });
  return { ipc: procedure, actions: new Proxy({}, { get: (_target, key) => (key === 'then' ? undefined : never) }) };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = () => undefined;
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
const { SeoSidebar } = await import('../components/SeoSidebar');

const PAGE = collectedSnapshot(BUSY_PAGE as Partial<PageSnapshot>);
const FULL = runAudit(PAGE);
/** The same page with nothing left to list. */
const EMPTY = runAudit(
  collectedSnapshot({ links: [], linkTotal: 0, images: [], imageTotal: 0, jsonLd: [], jsonLdTotal: 0, microdata: [], microdataTotal: 0, rdfa: [], rdfaTotal: 0, hreflang: [], hreflangTotal: 0, performance: null, served: null } as Partial<PageSnapshot>),
);
const RUNNING = { ...IDLE_A11Y_RUN, status: 'running', startedAt: 1 } as unknown as AccessibilityRunState;
const ready = (audit: SeoAudit, takenAt = 1, accessibilityRun = IDLE_A11Y_RUN): SeoAuditResponse => ({ status: 'ready', url: PAGE.url, audit: { ...audit, takenAt }, accessibilityRun }) as SeoAuditResponse;
const PENDING: SeoAuditResponse = { status: 'pending', url: PAGE.url };

let host: HTMLDivElement;
let root: Root;
let seq = 0;
const show = (response: SeoAuditResponse, panel: SeoPanelId) => {
  const tab = { id: 1, url: PAGE.url, documentSeq: 1, title: 'Tea', loading: false, error: null, crashed: false, highlight: 'off' } as unknown as TabState;
  return act(async () => root.render(createElement(SeoSidebar, { tab, open: true, response, onOpenChange: () => undefined, jump: { panel, focus: false, seq } as never })));
};
beforeEach(() => {
  seq += 1;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(() => root.unmount());
  host.remove();
});
const one = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
const controls = () => [...host.querySelectorAll<HTMLElement>('.seo-body :is(button, summary, input, [tabindex])')].filter((el) => !(el as HTMLButtonElement).disabled && !el.closest('[hidden]') && [...parents(el)].every((up) => up.tagName !== 'DETAILS' || (up as HTMLDetailsElement).open || up.querySelector('summary')!.contains(el)));
function* parents(el: Element) {
  for (let up = el.parentElement; up; up = up.parentElement) yield up;
}
const name = (el: Element) => `${(el as HTMLElement).dataset.testid ?? el.className} ${el.textContent!.trim().slice(0, 40)}`;

const NEXT: Readonly<Record<string, readonly SeoAuditResponse[]>> = {
  'the whole audit runs again': [PENDING, ready(FULL, 2)],
  'a rescoring, with no skeleton': [ready({ ...FULL })],
  'nothing left to list': [ready(EMPTY)],
  'an accessibility check begins': [ready(FULL, 1, RUNNING), ready(FULL)],
};
const PANELS = ['links', 'images', 'social', 'schema', 'indexability', 'speed', 'compliance', 'javascript'] as const satisfies readonly SeoPanelId[];

test.each(PANELS.flatMap((panel) => Object.keys(NEXT).map((what) => [panel, what] as const)))('panel-controls-never-lose-the-focus: %s, %s', async (panel, what) => {
  await show(ready(FULL), panel);
  // With every row open, so that what is in it counts too.
  for (const details of host.querySelectorAll<HTMLDetailsElement>('.seo-body details')) await act(async () => { details.open = true; details.dispatchEvent(new Event('toggle')); });
  const count = controls().length;
  expect(count).toBeGreaterThan(1);
  const lost: string[] = [];
  for (let i = 0; i < count; i++) {
    await show(ready(FULL), panel);
    const control = controls()[i];
    if (!control) continue;
    control.focus();
    if (document.activeElement !== control) continue;
    const label = name(control);
    for (const [step, response] of NEXT[what]!.entries()) {
      await show(response, panel);
      const at = document.activeElement as HTMLButtonElement | null;
      if (!at || at === document.body || !host.contains(at) || at.disabled) lost.push(`${label} (step ${step + 1})`);
    }
  }
  expect(lost).toEqual([]);
});

test.each(PANELS)('panel-controls-never-lose-the-focus: %s, a control is used', async (panel) => {
  const lost: string[] = [];
  let count = 1;
  for (let i = 0; i < count; i++) {
    // Each on a sheet of its own: a filter chosen before would leave less to press.
    await act(async () => root.unmount());
    root = createRoot(host);
    await show(ready(FULL), panel);
    for (const details of host.querySelectorAll<HTMLDetailsElement>('.seo-body details')) details.open = true;
    count = controls().length;
    const control = controls()[i]!;
    const label = name(control);
    await act(async () => {
      control.focus();
      control.click();
    });
    const at = document.activeElement as HTMLButtonElement | null;
    if (!at || !host.contains(at) || at.disabled) lost.push(label);
  }
  expect(count).toBeGreaterThan(1);
  expect(lost).toEqual([]);
});

test('js-fetch-again-through-the-whole-audit', async () => {
  await show(ready(FULL), 'javascript');
  const refetch = one('seo-js-refetch');
  await act(async () => {
    refetch.focus();
    refetch.click();
  });
  const held = () => host.contains(document.activeElement);
  // Main audits the whole page again: the skeleton, then the audit before the served HTML has come, then all of it.
  await show(PENDING, 'javascript');
  expect(host.querySelector('[data-testid="seo-js-refetch"]')).toBeNull();
  expect(held()).toBe(true);
  await show(ready({ ...FULL, javascript: { status: 'pending' } } as SeoAudit, 2), 'javascript');
  expect(held()).toBe(true);
  await show(ready(FULL, 2), 'javascript');
  // "Served HTML" starts closed in the new audit: its heading leads to the button in it.
  const row = one('seo-js-refetch').closest('details')!;
  expect(row.open).toBe(false);
  expect(document.activeElement).toBe(row.querySelector(':scope > summary'));
});

// specs/desktop-performance.feature.md — filter-before-results
test('filter-before-results', async () => {
  const links = Array.from({ length: 100 }, (_, i) => ({ ...FULL.page.linkList[0]!, href: `https://garden.test/topic-${i}`, text: `Page ${i}` }));
  const page = { ...FULL.page, linkList: links, links: { ...FULL.page.links, total: links.length, analysed: links.length } };
  await show(ready({ ...FULL, page }), 'links');
  const search = one('seo-links-search');
  const rows = () => host.querySelectorAll('[data-testid="seo-link-row"]').length;
  const type = (value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, value);
    search.dispatchEvent(new Event('input', { bubbles: true }));
  });
  search.focus();
  expect(rows()).toBe(100);
  const compare = vi.spyOn(search, 'compareDocumentPosition');
  const parse = vi.spyOn(URL, 'canParse');
  try {
    await type('garden');
    expect(rows()).toBe(100);
    expect.soft(parse.mock.calls.filter(([url]) => String(url).startsWith('https://garden.test/'))).toHaveLength(0);
    expect.soft(compare.mock.calls.filter(([el]) => el instanceof Element && el.closest('.links-table'))).toHaveLength(0);
    await type('topic-99');
    expect(rows()).toBe(1);
    expect(one('seo-link-site').textContent).toContain('garden.test');
    expect(document.activeElement).toBe(search);
  } finally {
    compare.mockRestore();
    parse.mockRestore();
  }
});
