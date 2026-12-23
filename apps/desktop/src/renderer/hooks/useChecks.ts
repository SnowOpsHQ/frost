import { useEffect, useState } from 'react';
import type { PageRef, PageStart } from '@app/specs/page-ref.spec';
import type { CheckKind, ChecksState } from '@app/specs/seo-checks.spec';
import { forgetChecks, rememberChecks } from '../checks-view';
import { ipc } from '../ipc';

// The active tab's link, sitemap and hreflang checks (acceptance `seo-checks.feature.md`, Panels):
// long-polls `checks.watch` while a check surface is mounted, so progress streams in as main pushes
// it (at most every `CHECKS_PUSH_INTERVAL_MS`). A failed poll waits a moment and asks again.

/** How long to wait after a failed poll. */
const RETRY_MS = 1_000;

/** The checks' procedures (each check is for the page its button was drawn on: main starts none for another; an IPC failure is `not-started`, or `false` for `stop`). */
const notStarted = (): PageStart => 'not-started';
export const checksActions = {
  checkLinks: (page: PageRef) => ipc.checks.checkLinks.mutate({ page }).catch(notStarted),
  checkSitemaps: (page: PageRef) => ipc.checks.checkSitemaps.mutate({ page }).catch(notStarted),
  checkHreflang: (page: PageRef) => ipc.checks.checkHreflang.mutate({ page }).catch(notStarted),
  stop: (tabId: number, check: CheckKind) => ipc.checks.stop.mutate({ tabId, check }).catch(() => false),
};

/** The latest checks state of `tabId` (`null` until the first answer, or without a tab). */
export function useChecks(tabId: number | undefined): ChecksState | null {
  const [state, setState] = useState<ChecksState | null>(null);
  useEffect(() => {
    if (tabId === undefined) return;
    let live = true;
    let since = -1;
    const loop = async (): Promise<void> => {
      while (live) {
        try {
          const next = await ipc.checks.watch.query({ tabId, sinceVersion: since });
          if (!live) return;
          since = next.version;
          rememberChecks(next);
          setState(next);
        } catch {
          await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
        }
      }
    };
    void loop();
    return () => {
      live = false;
      forgetChecks(tabId);
    };
  }, [tabId]);
  return state !== null && state.tabId === tabId ? state : null;
}
