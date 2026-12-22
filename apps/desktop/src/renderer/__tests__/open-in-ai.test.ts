// @vitest-environment jsdom
// Spec: specs/ai-destinations.spec.ts (AI_SEARCH_DESTINATIONS) · Acceptance: specs/serp-panels.feature.md (Open in an AI engine)
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const openDestination = vi.hoisted(() => vi.fn());
vi.mock('../ipc', () => ({ ipc: {}, actions: {} }));
vi.mock('../hooks/useSerp', () => ({ serpActions: { openDestination } }));
const { OpenInAi } = await import('../components/seo/SerpEditor');

test('open-in-keeps-focus', async () => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  try {
    const page = { tabId: 1, documentSeq: 2, url: 'https://www.google.com/search?q=tea' };
    act(() => root.render(createElement(OpenInAi, { search: { page, engine: 'google', query: 'tea' }, testId: 'serp-open-in' })));
    let answer = (_result: unknown) => undefined as void;
    openDestination.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const [button, other] = host.querySelectorAll('button');
    button!.focus();
    // While main answers, every button is guarded and none is disabled: a disabled one drops its focus.
    act(() => button!.click());
    expect([...host.querySelectorAll('button')].map((el) => [el.disabled, el.getAttribute('aria-disabled')])).toEqual([...host.querySelectorAll('button')].map(() => [false, 'true']));
    act(() => other!.click());
    expect(openDestination).toHaveBeenCalledExactlyOnceWith({ page, engine: 'google', query: 'tea' }, 'perplexity');
    expect(document.activeElement).toBe(button);
    await act(async () => answer({ status: 'opened', tabId: 3 }));
    expect(button!.getAttribute('aria-disabled')).toBeNull();
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});
