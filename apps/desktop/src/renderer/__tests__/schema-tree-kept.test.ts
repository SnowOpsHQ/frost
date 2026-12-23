// @vitest-environment jsdom
// Acceptance: specs/seo-schema.feature.md (Panel, tree-openings-are-one-place), specs/surface-parts.feature.md (What the reader opened)
import { act, createElement, Fragment } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { runAudit, type SeoAuditResponse } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import type { SeoPanelId } from '@app/specs/seo-sidebar.spec';
import { collectedSnapshot } from '../../../../../packages/seo-core/src/__tests__/coverage-cases';
import { jsonLd } from '../../../../../packages/seo-core/src/__tests__/fixtures';

vi.mock('../ipc', () => {
  const never = () => new Promise<never>(() => undefined);
  const procedure: unknown = new Proxy(() => undefined, { get: (_target, key) => (key === 'then' ? undefined : key === 'query' || key === 'mutate' ? never : procedure) });
  return { ipc: procedure, actions: new Proxy({}, { get: (_target, key) => (key === 'then' ? undefined : never) }) };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = () => undefined;
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
const { SeoSidebar } = await import('../components/SeoSidebar');
const { KEPT_LIMIT, SheetKept, useKept } = await import('../components/seo/SheetSection');

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

test('tree-openings-are-one-place', async () => {
  // Every node refers twice to the next, and the reader opens both, then goes down the first of them only.
  const LEVELS = 10;
  const graph = Array.from({ length: LEVELS }, (_, i) => ({ '@type': 'Thing', '@id': `#n${i}`, name: `Node ${i}`, ...(i + 1 < LEVELS ? { subjectOf: [{ '@id': `#n${i + 1}` }, { '@id': `#n${i + 1}` }] } : {}) }));
  const block = jsonLd({ '@context': 'https://schema.org', '@graph': [{ '@type': 'Thing', '@id': '#top', name: 'Top', subjectOf: { '@id': '#n0' } }, ...graph] });
  const page = collectedSnapshot({ jsonLd: [block], jsonLdTotal: 1 });
  const response = { status: 'ready', url: page.url, audit: runAudit(page) } as SeoAuditResponse;
  const tab = { id: 1, url: page.url, documentSeq: 1, title: 'Tea', loading: false, error: null, crashed: false, highlight: 'off' } as unknown as TabState;
  let seq = 0;
  const show = (panel: SeoPanelId) => act(async () => root.render(createElement(SeoSidebar, { tab, open: true, response, onOpenChange: () => undefined, jump: { panel, focus: false, seq: ++seq } as never })));
  const nodes = () => host.querySelectorAll('[data-testid="seo-entity"]').length;
  await show('schema');
  // Down the first of each pair, inside the first card's first node.
  let at: Element = host.querySelector('[data-testid="seo-entity"]')!;
  if ((at as HTMLElement).dataset.open === 'false') await act(async () => at.querySelector('button')!.click());
  for (let i = 0; i < LEVELS; i++) {
    for (const ref of at.querySelectorAll<HTMLButtonElement>('.seo-ref-head[aria-expanded="false"]')) await act(async () => ref.click());
    at = at.querySelector('[data-testid="seo-ref"] [data-testid="seo-entity"]')!;
  }
  const opened = nodes();
  expect(opened).toBeLessThan(4 * LEVELS);
  await show('links');
  await show('schema');
  expect(nodes()).toBe(opened);
});

test('kept-is-bounded', async () => {
  const kept = { chosen: new Map<string, unknown>(), led: new Map<string, unknown>() };
  const set: ((value: boolean) => void)[] = [];
  const One = ({ i }: { readonly i: number }) => {
    const [open, setOpen] = useKept(`row:${i}`, false);
    set[i] = setOpen;
    return createElement('i', { 'data-open': open });
  };
  const open = () => host.querySelectorAll('[data-open="true"]').length;
  const rows = () => act(async () => root.render(createElement(SheetKept.Provider, { value: kept }, createElement(Fragment, null, Array.from({ length: KEPT_LIMIT + 50 }, (_, i) => createElement(One, { key: i, i }))))));
  await rows();
  await act(async () => set[0]!(true));
  await act(async () => set.forEach((open) => open(true)));
  // The first is chosen again last: it is not the oldest.
  await act(async () => set[0]!(true));
  // Nothing closes under the reader; what they come back to is the last of it.
  expect(open()).toBe(KEPT_LIMIT + 50);
  await act(async () => root.render(null));
  await rows();
  expect(open()).toBe(KEPT_LIMIT);
  expect(host.querySelector('[data-open]')!.getAttribute('data-open')).toBe('true');
});
