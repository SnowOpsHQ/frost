import { vi } from 'vitest';
import type { BrowserState } from '@app/specs/browser.spec';
import type { PageRef } from '@app/specs/page-ref.spec';
import type { BrowserService } from '../index';

/** The page the active tab (1) shows in the router tests of `PAGE_SEND_PROCEDURES`. */
export const PAGE: PageRef = { tabId: 1, documentSeq: 3, url: 'https://www.example.com/article' };

/** Main's browser as `onPage` reads it: `page`'s tab is the active one and shows it, unless `state` says otherwise. */
export function browserShowing(page: PageRef = PAGE, state: { activeTabId?: number | null } = {}): BrowserService {
  const tabs = [{ id: page.tabId, documentSeq: page.documentSeq, url: page.url }];
  return { getState: vi.fn(() => ({ tabs, activeTabId: state.activeTabId === undefined ? page.tabId : state.activeTabId }) as unknown as BrowserState) } as unknown as BrowserService;
}
