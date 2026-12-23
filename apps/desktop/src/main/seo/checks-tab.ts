import type { SeoAuditResponse } from '@app/seo-core';
import type { ChecksTab } from './checks';

/**
 * Tab `tabId` as the checks see it: `null` without such a tab, or for one that shows no page (an empty
 * tab has no live contents). `documentSeq` is the document it shows now, to hold the audit against.
 */
export function checksTabOf(
  tabId: number,
  state: { readonly activeTabId: number | null; readonly tabs: readonly { readonly id: number; readonly documentSeq: number }[] },
  live: { readonly contentsId: number; readonly url: string; readonly userAgent: string | null } | null,
  audit: SeoAuditResponse,
): ChecksTab | null {
  const tab = state.tabs.find((candidate) => candidate.id === tabId);
  if (tab === undefined || live === null) return null;
  return { ...live, active: state.activeTabId === tabId, documentSeq: tab.documentSeq, audit };
}
