// @vitest-environment jsdom
// Acceptance: specs/seo-panels.feature.md (Panels), specs/seo-checks.feature.md (Panels)
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { runAudit, type PageSnapshot } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { collectedSnapshot } from '../../../../../packages/seo-core/src/__tests__/coverage-cases';
import { Images } from '../components/seo/Images';

const mocks = vi.hoisted(() => ({ checks: null as unknown, observed: [] as { el: Element; show: (entries: unknown[]) => void }[] }));
vi.mock('../hooks/useChecks', () => ({ useChecks: () => mocks.checks, checksActions: {} }));
vi.mock('../ipc', () => ({ ipc: {}, actions: { preview: () => Promise.resolve('data:image/png;base64,AA==') } }));
vi.stubGlobal(
  'IntersectionObserver',
  class {
    constructor(private readonly show: (entries: unknown[]) => void) {}
    observe(el: Element) {
      mocks.observed.push({ el, show: this.show });
    }
    unobserve() {}
    disconnect() {}
  },
);
Element.prototype.scrollIntoView = () => {}; // jsdom has none
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TAB = { id: 1, url: 'https://example.com/guides/seo-basics', highlight: 'off' } as unknown as TabState;
const CUT = `https://example.com/${'a'.repeat(SNAPSHOT_LIMITS.maxUrlChars)}`.slice(0, SNAPSHOT_LIMITS.maxUrlChars);
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  mocks.checks = null;
  mocks.observed = [];
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(() => root.unmount());
  host.remove();
});
const show = (element: ReactElement) => act(async () => root.render(element));
const audited = (change: Partial<PageSnapshot> = {}, takenAt?: number) => runAudit(collectedSnapshot({ ...change, ...(takenAt === undefined ? {} : { takenAt }) }));
const all = <E extends HTMLElement>(testId: string) => [...host.querySelectorAll<E>(`[data-testid="${testId}"]`)];
const one = <E extends HTMLElement>(testId: string) => {
  const [first, ...more] = all<E>(testId);
  expect(first, testId).toBeDefined();
  expect(more, testId).toHaveLength(0);
  return first!;
};
const click = (el: HTMLElement) => act(async () => el.click());

const IMAGE = collectedSnapshot().images[0]!;
const alt = (length: number) => ({ text: 'a'.repeat(length), length });

test('images-keep-findings-no-check-has', async () => {
  // Healthy but for its alt text, which no check line is about.
  await show(createElement(Images, { audit: audited({ images: [{ ...IMAGE, alt: alt(126) }], imageTotal: 1 }), tab: TAB }));
  expect(one('seo-images-shown').textContent).toBe('1 notice for 1 image');
  expect(host.textContent).not.toContain('No problems found');
  const issue = one('seo-issue');
  expect(issue.dataset.ruleId).toBe('image-alt-too-long');
  expect(one('seo-images-lead').contains(issue)).toBe(true);
  await click(issue.querySelector<HTMLElement>('[data-testid="seo-issue-toggle"]')!);
  expect(issue.textContent).toContain('126 characters');
  // With a check to lead, it follows; and it stays whichever check is chosen.
  await show(createElement(Images, { audit: audited({ images: [{ ...IMAGE, alt: alt(126) }, { ...IMAGE, src: 'https://example.com/b.png', alt: null }], imageTotal: 2 }), tab: TAB }));
  expect(one('seo-images-shown').textContent).toContain('1 of 2 images has no alt text');
  expect(one('seo-images-other').querySelector('[data-rule-id="image-alt-too-long"]')).not.toBeNull();
  await click(host.querySelector<HTMLElement>('[data-filter="oversized"]')!);
  expect(one('seo-images-other').querySelector('[data-rule-id="image-alt-too-long"]')).not.toBeNull();
});

test('images-total-of-a-cut-list', async () => {
  await show(createElement(Images, { audit: audited({ imageTotal: 900 }), tab: TAB }));
  expect(one('seo-images-total-count').textContent).toBe('2 of 900');
  expect(one('seo-images-count-missing-alt').textContent).toBe('None in the first 2');
});

test('open-image-is-known-by-its-address', async () => {
  const images = ['a', 'b', 'a'].map((name) => ({ ...IMAGE, src: `https://example.com/${name}.png` }));
  const opened = () => host.querySelector('.images-row[data-open="true"] [data-testid="seo-image-src"]')?.textContent;
  await show(createElement(Images, { audit: audited({ images, imageTotal: 3 }), tab: TAB }));
  await click(host.querySelectorAll<HTMLElement>('.images-open')[1]!);
  expect(opened()).toBe('https://example.com/b.png');
  // A later audit found one more image before it.
  await show(createElement(Images, { audit: audited({ images: [{ ...IMAGE, src: 'https://example.com/new.png' }, ...images], imageTotal: 4 }, 2), tab: TAB }));
  expect(opened()).toBe('https://example.com/b.png');
  expect(host.querySelectorAll('.images-row[data-open="true"]')).toHaveLength(1);
});

test('cut-address-is-not-opened-or-copied: images', async () => {
  await show(createElement(Images, { audit: audited({ images: [{ ...IMAGE, src: CUT }], imageTotal: 1 }), tab: TAB }));
  expect(one<HTMLButtonElement>('seo-open-url').disabled).toBe(true);
  expect(one<HTMLButtonElement>('seo-copy-url').disabled).toBe(true);
  expect(one('seo-url-cut').textContent).toContain('Only the start of this address');
});

test('thumbnail-off-screen-keeps-the-focus', async () => {
  await show(createElement(Images, { audit: audited(), tab: TAB }));
  const thumbnail = host.querySelector<HTMLButtonElement>('.image-thumbnail')!;
  const slot = mocks.observed.find(({ el }) => thumbnail.contains(el))!;
  const see = (isIntersecting: boolean) => act(async () => slot.show([{ target: slot.el, isIntersecting }]));
  await see(true);
  await act(async () => thumbnail.querySelector('img')!.dispatchEvent(new Event('load')));
  expect(thumbnail.getAttribute('aria-disabled')).toBeNull();
  thumbnail.focus();
  await see(false);
  expect(thumbnail.getAttribute('aria-disabled')).toBe('true');
  expect(document.activeElement).toBe(thumbnail);
  expect(thumbnail.disabled).toBe(false);
  // Without a picture it opens nothing.
  await click(thumbnail);
  expect(host.querySelector('.image-preview')).toBeNull();
});
