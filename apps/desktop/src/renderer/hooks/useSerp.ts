import { useCallback, useEffect, useState } from 'react';
import type { AiDestinationId } from '@app/specs/ai-destinations.spec';
import type { IntentState } from '@app/specs/intent-classifier.spec';
import type { SerpTabState } from '@app/specs/serp-service.schema';
import type { ProbesState } from '@app/specs/visibility-probes.schema';
import { ipc } from '../ipc';
import { samePage, type ShownPage } from '../page-identity';
import { rememberIntent, rememberSerp } from '../serp-view';
import { forgetProbes, rememberProbes } from '../visibility-view';

// The SERP and Visibility panels' state (acceptance `serp-panels.feature.md`): `useSerp` long-polls
// `serp.watch` and `useProbes` `serp.watchProbes` for the active tab while a panel is mounted, as
// `useChecks` does; a failed poll backs off (doubling, capped) and asks again, and an answer that did
// not advance is never re-asked at once. Nothing here fetches: the only
// procedures that do (`checkPackUpdate`, `enableIntent`, `runProbes`) run from the user's click.

/** How long to wait after a failed poll, doubling with each failure in a row up to `RETRY_MAX_MS`. */
const RETRY_MS = 1_000;
const RETRY_MAX_MS = 30_000;
/**
 * The least time between two polls whose answer did not advance: a long-poll that timed out has
 * waited already, but one answered at once with the same version (main disposed, say) would
 * otherwise spin.
 */
const MIN_IDLE_POLL_MS = 1_000;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The SERP procedures the panels and the palette call (each resolves `false` / `null` on an IPC failure). */
export const serpActions = {
  setOutlines: (tabId: number, on: boolean) => ipc.serp.setOutlines.mutate({ tabId, on }).catch(() => false),
  checkPackUpdate: () => ipc.serp.checkPackUpdate.mutate().catch(() => null),
  enableIntent: () => ipc.serp.enableIntent.mutate().catch(() => null),
  intentState: () =>
    ipc.serp.intentState
      .query()
      .then((state) => {
        rememberIntent(state);
        return state;
      })
      .catch(() => null),
  classify: (query: string) => ipc.serp.classify.query({ query }).catch(() => null),
  runProbes: (tabId: number) => ipc.serp.runProbes.mutate({ tabId }).catch(() => false),
  stopProbes: (tabId: number) => ipc.serp.stopProbes.mutate({ tabId }).catch(() => false),
  // "Open in" an AI engine (Phase 10 Task 10): the tab and a table id only, on the user's click or palette action.
  openDestination: (tabId: number, destination: AiDestinationId) => ipc.serp.openDestination.mutate({ tabId, destination }).catch(() => null),
};

/**
 * A long-poll loop over `watch` for `tabId`, keeping the latest answer for that tab. `document`: asks anew when it
 * changes, for an answer that does not name the document it is of (the tab's `documentSeq`).
 */
function useWatch<T extends { readonly tabId: number; readonly version: number }>(tabId: number | undefined, watch: (tabId: number, since: number) => Promise<T>, remember: (state: T) => void, document?: number): T | null {
  const [held, setHeld] = useState<{ readonly state: T; readonly document: number | undefined } | null>(null);
  useEffect(() => {
    if (tabId === undefined) return;
    let live = true;
    let since = -1;
    let failures = 0;
    const loop = async (): Promise<void> => {
      while (live) {
        const started = Date.now();
        try {
          const next = await watch(tabId, since);
          if (!live) return;
          failures = 0;
          const advanced = next.version > since;
          since = next.version;
          remember(next);
          setHeld({ state: next, document });
          const elapsed = Date.now() - started;
          if (!advanced && elapsed < MIN_IDLE_POLL_MS) await wait(MIN_IDLE_POLL_MS - elapsed);
        } catch {
          failures += 1;
          await wait(Math.min(RETRY_MS * 2 ** (failures - 1), RETRY_MAX_MS));
        }
      }
    };
    void loop();
    return () => {
      live = false;
    };
  }, [tabId, document]);
  return held !== null && held.state.tabId === tabId && held.document === document ? held.state : null;
}

const watchSerp = (tabId: number, sinceVersion: number) => ipc.serp.watch.query({ tabId, sinceVersion });
const watchProbes = (tabId: number, sinceVersion: number) => ipc.serp.watchProbes.query({ tabId, sinceVersion });

/** The tab's SERP state (`null` until the first answer, or without a tab). It can be of the page before (`serpIsCurrent`). */
export function useSerp(tabId: number | undefined): SerpTabState | null {
  return useWatch(tabId, watchSerp, rememberSerp);
}

/**
 * The visibility probes of the page the tab shows (`null` until the first answer, for a page the tab has
 * left, or without a tab): a run is of one page, so its result goes when the tab moves on. Every watcher (the
 * Visibility panel, the Overview's AI-readiness tile) forgets the tab's remembered probes when it stops
 * watching (unmount, or another tab): once nothing watches, the palette must not trust what it last saw
 * (a run that finished since would still offer "Stop"). Stale is worse than unknown.
 */
export function useProbes(tab: ShownPage | undefined): ProbesState | null {
  const tabId = tab?.id;
  const state = useWatch(tabId, watchProbes, rememberProbes, tab?.documentSeq);
  useEffect(
    () => () => {
      if (tabId !== undefined) forgetProbes(tabId);
    },
    [tabId],
  );
  // No address: the tab shows no web page.
  return state !== null && tab !== undefined && (state.url === '' || samePage(state.url, tab.url)) ? state : null;
}

/**
 * Where on-device intent stands: asked on mount and whenever `key` changes (a new SERP state), and
 * again by `refresh` (after "Enable"). `null` until answered.
 */
export function useIntentState(key: unknown): [IntentState | null, () => void] {
  const [state, setState] = useState<IntentState | null>(null);
  const refresh = useCallback(() => {
    void serpActions.intentState().then((next) => {
      if (next !== null) setState(next);
    });
  }, []);
  useEffect(refresh, [key, refresh]);
  return [state, refresh];
}
