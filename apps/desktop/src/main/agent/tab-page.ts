import { pageRefOf, type PageRef } from '@app/specs/page-ref.spec';

/** A tab's page as a skill sees it. */
export interface SkillTabPage {
  /** What the user saw is compared with this. An empty tab's has its own sequence (0 before its first document) and no address. */
  readonly ref: PageRef;
  /** The live page's address and title: `null` for a tab that shows no page. */
  readonly url: string | null;
  readonly title: string | null;
}

/**
 * Tab `tabId`'s page now: `null` only without such a tab. An open tab without live contents (a new tab, a
 * restored one not shown yet, one whose page went) is there and has no page a skill could name. Its address
 * in the tab strip still counts in `ref`: that is what the user saw.
 */
export function skillTabPage(
  tabId: number,
  tabs: readonly { readonly id: number; readonly url: string; readonly documentSeq: number }[],
  live: { readonly url: string; readonly title: string } | null,
): SkillTabPage | null {
  const tab = tabs.find((candidate) => candidate.id === tabId);
  if (tab === undefined) return null;
  const url = live?.url || null;
  return { ref: pageRefOf({ ...tab, url: url ?? tab.url }), url, title: url === null ? null : live?.title || null };
}
