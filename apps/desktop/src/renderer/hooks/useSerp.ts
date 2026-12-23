import { useCallback, useEffect, useState } from 'react';
import type { AiDestinationId } from '@app/specs/ai-destinations.spec';
import type { IntentState } from '@app/specs/intent-classifier.spec';
import type { PageRef, PageStart } from '@app/specs/page-ref.spec';
import type { SerpTabState } from '@app/specs/serp-service.schema';
import type { ProbesState } from '@app/specs/visibility-probes.schema';
import { ipc } from '../ipc';
import { SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { answersFor, shownKey, type ShownPage } from '../page-identity';
import { rememberIntent, rememberSerp, type SearchShown } from '../serp-view';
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

/** The SERP procedures the panels and the palette call (each resolves `false` / `null` / `not-started` on an IPC failure). */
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
  runProbes: (page: PageRef) => ipc.serp.runProbes.mutate({ page }).catch((): PageStart => 'not-started'),
  stopProbes: (tabId: number) => ipc.serp.stopProbes.mutate({ tabId }).catch(() => false),
  // "Open in" an AI engine (Phase 10 Task 10): a table id, and the page and search the user saw, on the user's click or palette action.
  openDestination: ({ page, engine, query }: SearchShown, destination: AiDestinationId) => ipc.serp.openDestination.mutate({ ...page, destination, engine, query }).catch(() => null),
};

/**
 * A long-poll loop over `watch` for `tab`, keeping the latest answer to a question asked for the page it shows: main
 * is asked anew for another document or address, since its answer need not say which one it is of (`answersFor`).
 */
function useWatch<T extends { readonly tabId: number; readonly version: number }>(tab: ShownPage | undefined, watch: (tabId: number, since: number) => Promise<T>, remember: (state: T) => void): T | null {
  const tabId = tab?.id;
  const page = tab === undefined ? null : shownKey(tab);
  const [held, setHeld] = useState<{ readonly state: T; readonly page: string | null } | null>(null);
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
          setHeld({ state: next, page });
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
  }, [tabId, page]);
  return held !== null && held.state.tabId === tabId && held.page === page ? held.state : null;
}

const watchSerp = (tabId: number, sinceVersion: number) => ipc.serp.watch.query({ tabId, sinceVersion });
const watchProbes = (tabId: number, sinceVersion: number) => ipc.serp.watchProbes.query({ tabId, sinceVersion });

/** The tab's SERP state (`null` until the first answer for the page it shows, or without a tab). An answer can still name another page (`serpIsCurrent`). */
export function useSerp(tab: ShownPage | undefined): SerpTabState | null {
  return useWatch(tab, watchSerp, rememberSerp);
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
  const state = useWatch(tab, watchProbes, rememberProbes);
  useEffect(
    () => () => {
      if (tabId !== undefined) forgetProbes(tabId);
    },
    [tabId],
  );
  return state !== null && tab !== undefined && answersFor(state.url, tab.url, SNAPSHOT_LIMITS.maxUrlChars) ? state : null;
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
