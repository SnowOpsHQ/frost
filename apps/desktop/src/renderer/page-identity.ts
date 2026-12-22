import type { TabState } from '@app/specs/browser.spec';

// Which page an answer is of (specs/surface-parts.feature.md, An answer is of one page). A panel watches a tab, and
// the tab moves on: an answer for its last page can arrive, or still stand, after it did.

/** What says which page a tab shows: its address, and the document in it (a reload is another). */
export type ShownPage = Pick<TabState, 'id' | 'url' | 'documentSeq'>;

/** An address without its fragment, and without a sign-in in it (the chrome's own copy of a tab's address has none). Whole: two pages can differ at the end only. */
function pageAddress(url: string): string {
  const at = url.indexOf('#');
  let address = at < 0 ? url : url.slice(0, at);
  if (address.includes('@')) {
    try {
      const parsed = new URL(address);
      parsed.username = '';
      parsed.password = '';
      address = parsed.href;
    } catch {
      // Not an address: compared as it is.
    }
  }
  return address;
}

/** Whether two addresses are of one page. */
export const samePage = (a: string, b: string): boolean => pageAddress(a) === pageAddress(b);

/** The document and address a tab shows: what main was asked for, and is asked anew for when it is another. */
export const shownKey = (tab: ShownPage): string => `${tab.documentSeq}\n${pageAddress(tab.url)}`;

/**
 * Whether an answer to a question asked for `shown` (`shownKey`) is of it. `answered` is the address main gives:
 * none when it has none to give, and no more than the first `cut` characters of a longer one. Neither says which page
 * it is of, so neither counts for a question asked for another.
 */
export function answersFor(answered: string, shown: string, cut = Number.POSITIVE_INFINITY): boolean {
  if (answered === '' || samePage(answered, shown)) return true;
  return answered.length === cut && pageAddress(shown).startsWith(pageAddress(answered));
}
