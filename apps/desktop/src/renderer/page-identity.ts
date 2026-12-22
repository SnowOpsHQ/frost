import { SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import type { TabState } from '@app/specs/browser.spec';

// Which page an answer is of (specs/surface-parts.feature.md, An answer is of one page). A panel watches a tab, and
// the tab moves on: an answer for its last page can arrive, or still stand, after it did.

/** What says which page a tab shows: its address, and the document in it (a reload is another). */
export type ShownPage = Pick<TabState, 'id' | 'url' | 'documentSeq'>;

/** An address without its fragment, and without a sign-in in it (the chrome's own copy of a tab's address has none), cut as main cuts it. */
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
  return address.slice(0, SNAPSHOT_LIMITS.maxUrlChars);
}

/** Whether two addresses are of one page. */
export const samePage = (a: string, b: string): boolean => pageAddress(a) === pageAddress(b);
