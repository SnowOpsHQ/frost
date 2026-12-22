import { pageRefOf, samePage, type PageRef } from '@app/specs/page-ref.spec';
import type { IpcContext } from './sender';

// The one check every procedure that sends something about the page on screen makes before it does
// (spec `page-ref.spec.ts`, `PAGE_SEND_PROCEDURES`). It fails closed without main's browser state.

/** Whether the tab `page` names shows that page now. */
export function tabShows(ctx: Pick<IpcContext, 'services'>, page: PageRef): boolean {
  const tab = ctx.services?.browser?.getState().tabs.find((t) => t.id === page.tabId);
  return tab !== undefined && samePage(page, pageRefOf(tab));
}

/** Whether `page` is the page on screen now: the active tab's. */
export function onPage(ctx: Pick<IpcContext, 'services'>, page: PageRef): boolean {
  return ctx.services?.browser?.getState().activeTabId === page.tabId && tabShows(ctx, page);
}
