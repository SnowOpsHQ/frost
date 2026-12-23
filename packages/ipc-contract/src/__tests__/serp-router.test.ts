// Spec: specs/serp-service.schema.ts (SerpTabInputSchema, SerpWatchInputSchema, SerpOutlinesInputSchema,
// SerpClassifyInputSchema, SerpTabStateSchema, OpenDestinationInputSchema, OpenDestinationAnswerSchema),
// specs/ai-destinations.spec.ts (AI_DESTINATION_IDS, OpenDestinationResult), specs/serp-service.spec.ts, specs/ipc-sender.spec.ts,
// specs/browser.spec.ts (WATCH_TIMEOUT_MS), specs/visibility-probes.schema.ts (ProbesStateSchema)
// Acceptance: specs/serp-overlay.feature.md (Router), specs/visibility-probes.feature.md (Router and setup),
// specs/serp-panels.feature.md (Open in an AI engine, Router)
import { TRPCError } from '@trpc/server';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { AI_DESTINATION_IDS, type AiDestinationId, type OpenDestinationResult, type SearchSeen } from '@app/specs/ai-destinations.spec';
import { WATCH_TIMEOUT_MS } from '@app/specs/browser.spec';
import type { IntentAnswer, IntentEnableOutcome, IntentState } from '@app/specs/intent-classifier.spec';
import { IPC_SENDER_ERROR_CODE } from '@app/specs/ipc-sender.spec';
import { IPC_INTERNAL_ERROR_CODE } from '@app/specs/ipc-transport.spec';
import { APP_ORIGIN } from '@app/specs/security-policy.spec';
import type { PackUpdateOutcome } from '@app/specs/serp-selector-pack.spec';
import { OpenDestinationAnswerSchema, SerpTabStateSchema, type PackStatus, type SerpTabState } from '@app/specs/serp-service.schema';
import { ProbesStateSchema, type ProbesState } from '@app/specs/visibility-probes.schema';
import { appRouter, createSenderPolicy, type IpcContext, type SerpService } from '../index';
import { browserShowing, PAGE } from './page-fixture';

afterEach(() => vi.useRealTimers());

const WINDOW_ID = 7;
const PACK: PackStatus = { state: 'ready', version: 3, source: 'bundled', published: '2026-10-28', lastUpdate: null, checking: false };
const state = (version: number): SerpTabState => ({ version, tabId: 1, serp: { status: 'not-serp', tabId: 1, url: 'https://example.com/' }, outlines: false, intent: null, pack: PACK });
const probesState = (version: number): ProbesState => ({ version, tabId: 1, url: 'https://example.com/', status: 'idle', rows: [], diffs: [], robotsTxt: [], llmsTxt: null, startedAt: null, finishedAt: null });

function fakeSerp() {
  let release: ((s: SerpTabState) => void) | null = null;
  let releaseProbes: ((s: ProbesState) => void) | null = null;
  const serp = {
    state: vi.fn((_tabId: number) => state(3)),
    watch: vi.fn((_tabId: number, since: number, signal?: AbortSignal) =>
      since < 3
        ? Promise.resolve(state(3))
        : new Promise<SerpTabState>((resolve) => {
            release = resolve;
            signal?.addEventListener('abort', () => resolve(state(3)));
          }),
    ),
    setOutlines: vi.fn((tabId: number, on: boolean) => tabId === 1 && on),
    checkPackUpdate: vi.fn(async (): Promise<PackUpdateOutcome> => 'not-newer'),
    intentState: vi.fn((): IntentState => 'model-missing'),
    enableIntent: vi.fn(async (): Promise<IntentEnableOutcome> => 'ready'),
    classify: vi.fn(async (_query: string): Promise<IntentAnswer> => ({ state: 'model-missing' })),
    runProbes: vi.fn((tabId: number) => tabId === 1),
    stopProbes: vi.fn((tabId: number) => tabId === 1),
    probes: vi.fn((_tabId: number) => probesState(5)),
    watchProbes: vi.fn((_tabId: number, since: number, signal?: AbortSignal) =>
      since < 5
        ? Promise.resolve(probesState(5))
        : new Promise<ProbesState>((resolve) => {
            releaseProbes = resolve;
            signal?.addEventListener('abort', () => resolve(probesState(5)));
          }),
    ),
    openDestination: vi.fn((tabId: number, _destination: AiDestinationId, _seen: SearchSeen): OpenDestinationResult => (tabId === 1 ? { status: 'opened', tabId: 8 } : { status: 'refused', reason: 'no-search' })),
  } satisfies SerpService;
  return { serp, push: (s: SerpTabState) => release?.(s), pushProbes: (s: ProbesState) => releaseProbes?.(s) };
}

function ctxFor(serp: SerpService | undefined, origin: string = APP_ORIGIN): IpcContext {
  return {
    sender: { origin, live: true, windowId: WINDOW_ID, isWindowContents: true, isMainFrame: true },
    policy: createSenderPolicy({ knownWindowIds: new Set([WINDOW_ID]) }),
    services: serp === undefined ? {} : { serp, browser: browserShowing() },
  };
}

function procedure(ctx: IpcContext, name: string): (input?: unknown) => Promise<unknown> {
  const caller = appRouter.createCaller(ctx) as unknown as { serp: Record<string, (input?: unknown) => Promise<unknown>> };
  const fn = caller.serp[name];
  if (!fn) throw new Error(`no serp.${name}`);
  return fn;
}

async function errorOf(run: Promise<unknown>): Promise<TRPCError> {
  const error = await run.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(TRPCError);
  return error as TRPCError;
}

const VALID_INPUT: Record<string, unknown> = {
  watch: { tabId: 1, sinceVersion: -1 },
  setOutlines: { tabId: 1, on: true },
  checkPackUpdate: undefined,
  intentState: undefined,
  enableIntent: undefined,
  classify: { query: 'best running shoes' },
  runProbes: { page: PAGE },
  stopProbes: { tabId: 1 },
  watchProbes: { tabId: 1, sinceVersion: -1 },
  openDestination: { ...PAGE, destination: 'perplexity', engine: 'google', query: 'green tea' },
};
const PROCEDURES = Object.keys(VALID_INPUT);
const untouched = (serp: ReturnType<typeof fakeSerp>['serp']) => {
  for (const fn of Object.values(serp)) expect(fn).not.toHaveBeenCalled();
};

describe('serp router', () => {
  test('serp-procedures-enforce-sender', async () => {
    const paths = Object.keys(appRouter._def.procedures).filter((p) => p.startsWith('serp.'));
    expect(paths.sort()).toEqual(PROCEDURES.map((n) => `serp.${n}`).sort());
    for (const name of PROCEDURES) {
      for (const origin of ['https://evil.com', 'http://127.0.0.1:8080', 'null']) {
        const { serp } = fakeSerp();
        for (const input of [VALID_INPUT[name], { bogus: true }, undefined]) {
          expect((await errorOf(procedure(ctxFor(serp, origin), name)(input))).code, `${name} ${origin}`).toBe(IPC_SENDER_ERROR_CODE);
        }
        untouched(serp);
      }
    }
    // A sender that is not one of the app's windows, or not its main frame, is refused too.
    const { serp } = fakeSerp();
    const foreign: IpcContext = { ...ctxFor(serp), sender: { origin: APP_ORIGIN, live: true, windowId: 99, isWindowContents: true, isMainFrame: true } };
    const subframe: IpcContext = { ...ctxFor(serp), sender: { origin: APP_ORIGIN, live: true, windowId: WINDOW_ID, isWindowContents: true, isMainFrame: false } };
    for (const name of PROCEDURES) {
      for (const ctx of [foreign, subframe]) expect((await errorOf(procedure(ctx, name)(VALID_INPUT[name]))).code, name).toBe(IPC_SENDER_ERROR_CODE);
    }
    untouched(serp);
  });

  test('serp-inputs-validated', async () => {
    const bad: Record<string, unknown[]> = {
      watch: [{ tabId: 1 }, { tabId: 1, sinceVersion: -2 }, { tabId: 1, sinceVersion: 1.5 }, { tabId: 0, sinceVersion: 0 }, { tabId: 1, sinceVersion: 0, extra: 1 }, undefined],
      setOutlines: [{ tabId: 1 }, { tabId: 1, on: 'yes' }, { tabId: 0, on: true }, { tabId: 1, on: true, layout: { results: 'body' } }, undefined],
      classify: [{}, { query: 1 }, { query: 'x'.repeat(10_000) }, { query: 'x', model: 'other' }, undefined],
      // The probes take the tab alone: never a URL, a user agent or an agent list to fetch with.
      runProbes: [{ page: { ...PAGE, tabId: 0 } }, { page: { ...PAGE, tabId: 1.5 } }, { tabId: 1 }, { page: PAGE, url: 'http://10.0.0.1/' }, { page: PAGE, userAgent: 'x' }, { page: PAGE, agents: ['gptbot'] }, {}, undefined],
      stopProbes: [{ tabId: 0 }, { tabId: 1, all: true }, undefined],
      watchProbes: [{ tabId: 1 }, { tabId: 1, sinceVersion: -2 }, { tabId: 1, sinceVersion: 0, extra: 1 }, undefined],
    };
    for (const name of Object.keys(bad)) {
      for (const input of bad[name]!) {
        const { serp } = fakeSerp();
        expect((await errorOf(procedure(ctxFor(serp), name)(input))).code, `${name} ${String(JSON.stringify(input))}`).toBe('BAD_REQUEST');
        untouched(serp);
      }
    }
  });

  test('serp-without-service-fail-closed', async () => {
    for (const name of PROCEDURES) expect((await errorOf(procedure(ctxFor(undefined), name)(VALID_INPUT[name]))).code, name).toBe(IPC_INTERNAL_ERROR_CODE);
    const { serp } = fakeSerp();
    const ctx = ctxFor(serp);
    await expect(procedure(ctx, 'watch')({ tabId: 1, sinceVersion: -1 })).resolves.toEqual(state(3));
    expect(SerpTabStateSchema.safeParse(state(3)).success).toBe(true);
    await expect(procedure(ctx, 'setOutlines')({ tabId: 1, on: true })).resolves.toBe(true);
    await expect(procedure(ctx, 'setOutlines')({ tabId: 2, on: true })).resolves.toBe(false);
    expect(serp.setOutlines).toHaveBeenLastCalledWith(2, true);
    await expect(procedure(ctx, 'checkPackUpdate')()).resolves.toBe('not-newer');
    await expect(procedure(ctx, 'intentState')()).resolves.toBe('model-missing');
    await expect(procedure(ctx, 'enableIntent')()).resolves.toBe('ready');
    await expect(procedure(ctx, 'classify')({ query: 'best running shoes' })).resolves.toEqual({ state: 'model-missing' });
    expect(serp.classify).toHaveBeenCalledWith('best running shoes');
    await expect(procedure(ctx, 'runProbes')({ page: PAGE })).resolves.toBe('started');
    serp.runProbes.mockReturnValueOnce(false);
    await expect(procedure(ctx, 'runProbes')({ page: PAGE })).resolves.toBe('not-started');
    await expect(procedure(ctx, 'stopProbes')({ tabId: 1 })).resolves.toBe(true);
    await expect(procedure(ctx, 'watchProbes')({ tabId: 1, sinceVersion: -1 })).resolves.toEqual(probesState(5));
    expect(ProbesStateSchema.safeParse(probesState(5)).success).toBe(true);
  });

  test('serp-watch-long-polls', async () => {
    const { serp, push } = fakeSerp();
    await expect(procedure(ctxFor(serp), 'watch')({ tabId: 1, sinceVersion: -1 })).resolves.toMatchObject({ version: 3 });
    const waiting = procedure(ctxFor(serp), 'watch')({ tabId: 1, sinceVersion: 3 });
    await vi.waitFor(() => expect(serp.watch).toHaveBeenCalledTimes(2));
    push(state(4));
    await expect(waiting).resolves.toMatchObject({ version: 4 });
    // Nothing changes: the current state after WATCH_TIMEOUT_MS, the waiter released.
    vi.useFakeTimers();
    const idle = procedure(ctxFor(serp), 'watch')({ tabId: 1, sinceVersion: 3 });
    await vi.advanceTimersByTimeAsync(WATCH_TIMEOUT_MS - 1);
    expect(serp.state).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(idle).resolves.toMatchObject({ version: 3 });
    expect(serp.state).toHaveBeenCalledWith(1);
    const signal = serp.watch.mock.calls.at(-1)![2];
    expect(signal?.aborted).toBe(true);
  });

  test('serp-probes-procedures', async () => {
    // Exactly the three probe procedures, each refusing a foreign sender before the service is touched (above).
    const paths = Object.keys(appRouter._def.procedures).filter((p) => p.startsWith('serp.') && /probes/i.test(p));
    expect(paths.sort()).toEqual(['serp.runProbes', 'serp.stopProbes', 'serp.watchProbes']);
    const { serp, pushProbes } = fakeSerp();
    const ctx = ctxFor(serp);
    await procedure(ctx, 'runProbes')({ page: PAGE });
    expect(serp.runProbes).toHaveBeenCalledWith(1);
    expect(serp.probes).not.toHaveBeenCalled();
    // `watchProbes`: at once when newer, at the next change, else the current state after WATCH_TIMEOUT_MS.
    await expect(procedure(ctx, 'watchProbes')({ tabId: 1, sinceVersion: -1 })).resolves.toMatchObject({ version: 5 });
    const waiting = procedure(ctx, 'watchProbes')({ tabId: 1, sinceVersion: 5 });
    await vi.waitFor(() => expect(serp.watchProbes).toHaveBeenCalledTimes(2));
    pushProbes(probesState(6));
    await expect(waiting).resolves.toMatchObject({ version: 6 });
    vi.useFakeTimers();
    const idle = procedure(ctx, 'watchProbes')({ tabId: 1, sinceVersion: 5 });
    await vi.advanceTimersByTimeAsync(WATCH_TIMEOUT_MS);
    await expect(idle).resolves.toMatchObject({ version: 5 });
    expect(serp.probes).toHaveBeenCalledWith(1);
    expect(serp.watchProbes.mock.calls.at(-1)![2]?.aborted).toBe(true);
    // Reading never runs anything.
    expect(serp.runProbes).toHaveBeenCalledTimes(1);
  });

  test('open-destination-enforces-sender', async () => {
    // A foreign origin, window or frame is refused before the service is touched (also `serp-procedures-enforce-sender`).
    for (const origin of ['https://evil.com', 'https://www.perplexity.ai', 'null']) {
      const { serp } = fakeSerp();
      expect((await errorOf(procedure(ctxFor(serp, origin), 'openDestination')({ ...PAGE, destination: 'perplexity', engine: 'google', query: 'green tea' }))).code, origin).toBe(IPC_SENDER_ERROR_CODE);
      untouched(serp);
    }
    // Strict input: a table id, and what the user saw; never a URL or a host to open.
    const bad: unknown[] = [
      { ...PAGE, engine: 'google', query: 'tea' },
      { destination: 'perplexity', engine: 'google', query: 'tea' },
      { page: PAGE, destination: 'perplexity', engine: 'google', query: 'tea' },
      { ...PAGE, destination: 'perplexity', engine: 'google', query: '' },
      { ...PAGE, destination: 'perplexity', engine: '', query: 'tea' },
      { ...PAGE, destination: 'perplexity', engine: 'https://evil.com', query: 'tea' },
      { ...PAGE, tabId: 0, destination: 'perplexity', engine: 'google', query: 'tea' },
      { ...PAGE, tabId: '1', destination: 'perplexity', engine: 'google', query: 'tea' },
      { ...PAGE, documentSeq: '1', destination: 'perplexity', engine: 'google', query: 'tea' },
      { ...PAGE, destination: 'bing', engine: 'google', query: 'tea' },
      { ...PAGE, destination: 'Perplexity', engine: 'google', query: 'tea' },
      { ...PAGE, destination: 'https://evil.com/', engine: 'google', query: 'tea' },
      { ...PAGE, destination: 'perplexity', engine: 'google', query: 'tea', origin: 'https://evil.com' },
      // Nothing of what the user saw may be left out.
      ...(['tabId', 'documentSeq', 'url', 'engine', 'query'] as const).map((part) => ({ ...PAGE, destination: 'perplexity', engine: 'google', query: 'tea', [part]: undefined })),
      {},
      undefined,
    ];
    for (const input of bad) {
      const { serp } = fakeSerp();
      expect((await errorOf(procedure(ctxFor(serp), 'openDestination')(input))).code, JSON.stringify(input) ?? 'undefined').toBe('BAD_REQUEST');
      untouched(serp);
    }
    // Fails closed without the service.
    expect((await errorOf(procedure(ctxFor(undefined), 'openDestination')({ ...PAGE, destination: 'chatgpt', engine: 'google', query: 'green tea' }))).code).toBe(IPC_INTERNAL_ERROR_CODE);
    // Each table id reaches the service as it is; the answer is checked on the way out.
    for (const destination of AI_DESTINATION_IDS) {
      const { serp } = fakeSerp();
      const answer = await procedure(ctxFor(serp), 'openDestination')({ ...PAGE, destination, engine: 'google', query: 'green tea' });
      expect(answer).toEqual({ status: 'opened', tabId: 8 });
      expect(OpenDestinationAnswerSchema.parse(answer)).toEqual(answer);
      expect(serp.openDestination).toHaveBeenCalledWith(1, destination, { engine: 'google', query: 'green tea' });
      expect(serp.openDestination).toHaveBeenCalledTimes(1);
    }
    const { serp } = fakeSerp();
    serp.openDestination.mockReturnValueOnce({ status: 'refused', reason: 'no-search' });
    await expect(procedure(ctxFor(serp), 'openDestination')({ ...PAGE, destination: 'google-ai-mode', engine: 'google', query: 'green tea' })).resolves.toEqual({ status: 'refused', reason: 'no-search' });
    // All of it must match: each part alone is enough to refuse, before the service is touched.
    for (const other of [{ documentSeq: PAGE.documentSeq + 1 }, { url: 'https://www.example.com/account' }, { tabId: 2 }]) {
      const { serp: never } = fakeSerp();
      await expect(procedure(ctxFor(never), 'openDestination')({ ...PAGE, destination: 'perplexity', engine: 'google', query: 'tea', ...other })).resolves.toEqual({ status: 'refused', reason: 'search-changed' });
      untouched(never);
    }
    // An address is compared as a page is: a fragment is the same page. The engine and the query go to the service to compare.
    await procedure(ctxFor(serp), 'openDestination')({ ...PAGE, url: `${PAGE.url}#top`, destination: 'perplexity', engine: 'google', query: 'tea' });
    expect(serp.openDestination).toHaveBeenLastCalledWith(1, 'perplexity', { engine: 'google', query: 'tea' });
    // An answer outside the schema never reaches the renderer.
    serp.openDestination.mockReturnValueOnce({ status: 'opened', tabId: 8, url: 'https://www.perplexity.ai/search?q=x' } as unknown as OpenDestinationResult);
    expect((await errorOf(procedure(ctxFor(serp), 'openDestination')({ ...PAGE, destination: 'perplexity', engine: 'google', query: 'green tea' }))).code).toBe('INTERNAL_SERVER_ERROR');
  });
});
