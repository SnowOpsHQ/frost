// @vitest-environment jsdom
// Spec: specs/seo-checks.spec.ts (CHECKS_WAIT_FOR_AUDIT)
// Acceptance: specs/seo-checks.feature.md (Panels and palette: checks-start-waits-for-this-documents-audit)
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, expect, test, vi } from 'vitest';
import type { TabState } from '@app/specs/browser.spec';
import { CHECKS_WAIT_FOR_AUDIT, IDLE_HREFLANG_RUN, IDLE_LINK_RUN, IDLE_SITEMAP_RUN } from '@app/specs/seo-checks.spec';

const start = vi.fn(async (_page: unknown) => true);
vi.mock('../ipc', () => ({ ipc: { checks: { checkLinks: { mutate: start }, checkSitemaps: { mutate: start }, checkHreflang: { mutate: start } } } }));
const { LinkChecks } = await import('../components/seo/LinkChecks');
const { HreflangChecks, SitemapChecks } = await import('../components/seo/SitemapChecks');
const { readsShownDocument } = await import('../seo-view');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => start.mockClear());

const tab = { id: 7, url: 'https://example.com/', documentSeq: 2 } as TabState;
const panels = {
  links: (audited: boolean) => createElement(LinkChecks, { tab, audited, run: IDLE_LINK_RUN, findings: [], brokenOnly: false, onBrokenOnly: () => undefined }),
  sitemaps: (audited: boolean) => createElement(SitemapChecks, { tab, audited, run: IDLE_SITEMAP_RUN }),
  hreflang: (audited: boolean) => createElement(HreflangChecks, { tab, audited, run: IDLE_HREFLANG_RUN }),
};

test.each(Object.entries(panels))('checks-start-waits-for-this-documents-audit: %s', (_name, panel) => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  act(() => root.render(panel(true)));
  const button = host.querySelector<HTMLButtonElement>('.seo-checks-start')!;
  button.focus();
  // The address was reloaded: the sheet still shows the last document's audit.
  act(() => root.render(panel(false)));
  expect(host.querySelector('.seo-checks-start')).toBe(button);
  expect(document.activeElement).toBe(button);
  expect([button.disabled, button.getAttribute('aria-disabled'), button.title]).toEqual([false, 'true', CHECKS_WAIT_FOR_AUDIT]);
  act(() => button.click());
  expect(start).not.toHaveBeenCalled();
  act(() => root.render(panel(true)));
  expect([button.getAttribute('aria-disabled'), button.title]).toEqual([null, '']);
  act(() => button.click());
  expect(start).toHaveBeenCalledExactlyOnceWith({ page: { tabId: 7, documentSeq: 2, url: 'https://example.com/' } });
  act(() => root.unmount());
  host.remove();
});

test('an audit is of the document its tab shows, or of another', () => {
  const ready = { status: 'ready', url: tab.url, audit: {} as never } as const;
  expect(readsShownDocument({ ...ready, documentSeq: 2 }, tab)).toBe(true);
  expect(readsShownDocument({ ...ready, documentSeq: 1 }, tab)).toBe(false);
  expect(readsShownDocument(ready, tab)).toBe(false);
  expect(readsShownDocument({ status: 'pending', url: tab.url }, tab)).toBe(false);
});
