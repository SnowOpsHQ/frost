import { WATCH_TIMEOUT_MS } from '@app/specs/browser.spec';

interface Watched<S> {
  getState(): S;
  watch(sinceVersion: number, signal?: AbortSignal): Promise<S>;
}

/**
 * The long-poll behind `browser.watch` and `floating.watch` (spec `WATCH_TIMEOUT_MS`): the current state at once if it
 * is newer than `sinceVersion`, else the state from the service's next change, or the current
 * state after `WATCH_TIMEOUT_MS`. Either way the timer is cleared and the service's waiter released.
 */
export async function longPoll<S extends { readonly version: number }>(service: Watched<S>, sinceVersion: number): Promise<S> {
  const current = service.getState();
  if (current.version > sinceVersion) return current;
  // A version from the future (a stale or forged poll) waits for the next change, not forever.
  const since = Math.min(sinceVersion, current.version);
  const release = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      service.watch(since, release.signal),
      new Promise<S>((resolve) => {
        timer = setTimeout(() => resolve(service.getState()), WATCH_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    release.abort();
  }
}
