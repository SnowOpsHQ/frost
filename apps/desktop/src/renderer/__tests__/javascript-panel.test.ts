// @vitest-environment jsdom
// Acceptance: specs/seo-javascript.feature.md (Panel focus)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { runAudit, type SeoAudit } from '@app/seo-core';
import { cleanSnapshot } from '../../../../../packages/seo-core/src/__tests__/fixtures';
import type { TabState } from '@app/specs/browser.spec';
import { JavaScript } from '../components/seo/JavaScript';

vi.mock('../ipc', () => ({ actions: {}, ipc: { javascript: { refetchServed: { mutate: async () => true } } } }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const none = { added: [], addedTotal: 0, removed: [], removedTotal: 0 };
const links = Array.from({ length: 30 }, (_, i) => ({ key: `k${i}`, label: `Link ${i}`, detail: '', url: `https://example.com/${i}`, count: 1 }));
const ready = {
  status: 'ready', verdict: 'different', fields: [], partial: false, headings: none, structuredData: none,
  links: { ...none, added: links, addedTotal: 30 },
  noscript: { count: 0, wordCount: 0, linkCount: 0 },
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
