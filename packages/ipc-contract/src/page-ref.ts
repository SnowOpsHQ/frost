import { namesPage, pageRefOf, type PageRef, type PageStart } from '@app/specs/page-ref.spec';
import type { IpcContext } from './sender';

// The one check every procedure that sends something about the page on screen makes before it does
// (spec `page-ref.spec.ts`, `PAGE_SEND_PROCEDURES`). It fails closed without main's browser state.

/** A page, or for `serp.openDestination` as much of it as its caller names: each part named must match. */
type NamedPage = Pick<PageRef, 'tabId'> & Partial<PageRef>;

/** Whether the tab `page` names shows that page now. */
export function tabShows(ctx: Pick<IpcContext, 'services'>, page: NamedPage): boolean {
  const tab = ctx.services?.browser?.getState().tabs.find((t) => t.id === page.tabId);
  return tab !== undefined && namesPage(page, pageRefOf(tab));
}

/** Whether `page` is the page on screen now: the active tab's. */
export function onPage(ctx: Pick<IpcContext, 'services'>, page: NamedPage): boolean {
  return ctx.services?.browser?.getState().activeTabId === page.tabId && tabShows(ctx, page);
}

/** Runs `start` if `page` is on screen, and answers why nothing started when nothing did. */
export function startOnPage(ctx: Pick<IpcContext, 'services'>, page: PageRef, start: () => boolean): PageStart {
  if (!onPage(ctx, page)) return 'page-changed';
  return start() === true ? 'started' : 'not-started';
}
