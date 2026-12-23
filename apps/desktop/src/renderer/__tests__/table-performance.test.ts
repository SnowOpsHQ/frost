// @vitest-environment jsdom
// Spec: specs/desktop-performance.feature.md — independent-table-rows, shared-thumbnails
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import { runAudit } from '@app/seo-core';
import { cleanSnapshot } from '../../../../../packages/seo-core/src/__tests__/fixtures';
import type { TabState } from '@app/specs/browser.spec';
import { Links } from '../components/seo/Links';
import { Images } from '../components/seo/Images';

vi.mock('../ipc', () => ({ actions: {}, ipc: {} }));
vi.mock('../hooks/useChecks', () => ({ useChecks: () => null, checksActions: {} }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const tab = { id: 1, highlight: 'off' } as TabState;

test('independent-table-rows', async () => {
  const audit = runAudit(cleanSnapshot());
  const rootElement = document.createElement('div');
  const root = createRoot(rootElement);
  const read = vi.fn(() => 'https://example.org/other');
  Object.defineProperty(audit.page.linkList[2]!, 'href', { get: read });
  try {
    await act(() => root.render(createElement(Links, { audit, audited: true, tab })));
    const buttons = rootElement.querySelectorAll<HTMLButtonElement>('.seo-table-main');
    expect(read).toHaveBeenCalled();
    read.mockClear();
    await act(() => buttons[1]!.click());
    await act(() => buttons[0]!.click());
    expect(Array.from(buttons, (b) => b.ariaExpanded)).toEqual(['true', 'false', 'false']);
    expect(read).not.toHaveBeenCalled();
    await act(() => rootElement.querySelector<HTMLButtonElement>('[data-type="internal"]')!.click());
    expect(rootElement.querySelector('.seo-table-main')?.ariaExpanded).toBe('false');
  } finally {
    await act(() => root.unmount());
  }
});

test('shared-thumbnails', async () => {
  const root = createRoot(document.createElement('div'));
  const observe = vi.fn();
  const unobserve = vi.fn();
  const ctor = vi.fn();
  vi.stubGlobal('IntersectionObserver', class {
    constructor() { ctor(); }
    observe = observe;
    unobserve = unobserve;
  });
  try {
    await act(() => root.render(createElement(Images, { audit: runAudit(cleanSnapshot()), tab })));
    expect(observe).toHaveBeenCalledTimes(2);
    expect(ctor).toHaveBeenCalledTimes(1);
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
  expect(unobserve).toHaveBeenCalledTimes(2);
});
