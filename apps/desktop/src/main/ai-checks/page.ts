import type { SeoAuditResponse } from '@app/seo-core';
import { pageRefOf, type PageRef } from '@app/specs/page-ref.spec';
import type { AiCheckPage } from './input';

/** A tab's page as the AI checks service sees it. */
export interface AiCheckTabPage extends AiCheckPage {
  /** The document it is and its address: what a check asked for, or its extract, must still be about. */
  readonly ref: PageRef;
  /** Its audit is ready, and read this very document (after a reload the last document's stays for a moment). */
  readonly auditReady: boolean;
}

/** Tab `tabId`'s page now: `null` without such a tab, or for one that shows no page (an empty tab has no live contents). */
export function aiCheckPageOf(
  tabId: number,
  tabs: readonly { readonly id: number; readonly url: string; readonly documentSeq: number }[],
  live: { readonly contentsId: number; readonly url: string; readonly userAgent: string | null; readonly scripting: boolean } | null,
  audit: Pick<SeoAuditResponse, 'status'> & { readonly documentSeq?: number },
): AiCheckTabPage | null {
  const tab = tabs.find((candidate) => candidate.id === tabId);
  if (tab === undefined || live === null) return null;
  return { ...live, ref: pageRefOf(tab), auditReady: audit.status === 'ready' && audit.documentSeq === tab.documentSeq };
}
