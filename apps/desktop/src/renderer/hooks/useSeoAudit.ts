import { useEffect, useState } from 'react';
import type { SeoAuditResponse } from '@app/seo-core';
// Type-only from browser.spec (its Zod schemas must stay out of this bundle: strict Trusted Types).
import type { TabState } from '@app/specs/browser.spec';
import { AUDIT_READ_GRACE_MS } from '@app/specs/seo-sidebar.spec';
import { ipc } from '../ipc';
import { auditKey, currentResponse, shownResponse, type FetchedAudit } from '../seo-view';

/** The active tab's audit: what the panels show, and the stricter answer for what is copied (both `null` with no page). */
export interface SeoAuditView {
  readonly shown: SeoAuditResponse | null;
  readonly current: SeoAuditResponse | null;
}

/**
 * The active tab's SEO audit (`seo.getAudit`), fetched again whenever the tab, its URL, its
 * `auditVersion` or its error / crash state changes (`browser.watch` delivers those), and once more every
 * `AUDIT_READ_GRACE_MS` while a read fails. Fetched while the panel is collapsed too: the rail keeps its
 * status dots. An answer is shown only for the tab and URL it was fetched for (`shownResponse`), and is
 * `current` only for the very document and audit the tab has now (`currentResponse`).
 */
export function useSeoAudit(tab: TabState | undefined): SeoAuditView {
  const [fetched, setFetched] = useState<FetchedAudit | null>(null);
  // The key whose read failed or is slow.
  const [late, setLate] = useState('');
  const tabId = tab?.id;
  const key = tab ? auditKey(tab) : '';
  useEffect(() => {
    if (tabId === undefined || tab?.url === '') return;
    let live = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    const slow = setTimeout(() => setLate(key), AUDIT_READ_GRACE_MS);
    const read = (): void => {
      ipc.seo.getAudit
        .query({ tabId })
        .then((response) => {
          if (!live) return;
          clearTimeout(slow);
          setFetched({ tabId, key, response });
        })
        .catch(() => {
          if (!live) return;
          setLate(key);
          again = setTimeout(read, AUDIT_READ_GRACE_MS);
        });
    };
    read();
    return () => {
      live = false;
      clearTimeout(slow);
      clearTimeout(again);
    };
  }, [key]);
  if (!tab || tab.url === '') return { shown: null, current: null };
  return { shown: shownResponse(tab, fetched, late === key), current: currentResponse(tab, fetched) };
}
