// Spec: specs/floating-view.schema.ts · Acceptance: specs/floating-view.feature.md, permissions.feature.md (Router)
import { TRPCError } from '@trpc/server';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { WATCH_TIMEOUT_MS } from '@app/specs/browser.spec';
import { FIND_TEXT_MAX_CHARS } from '@app/specs/browser-polish.spec';
import { FLOATING_MAX_MEASURED_HEIGHT, FLOATING_PROCEDURES } from '@app/specs/floating-view.spec';
import type { FloatingAnswerInput, FloatingState } from '@app/specs/floating-view.schema';
import { IPC_INTERNAL_ERROR_CODE } from '@app/specs/ipc-transport.spec';
import { APP_ORIGIN } from '@app/specs/security-policy.spec';
import { appRouter, createSenderPolicy, type FloatingService, type IpcContext } from '../index';

const WINDOW_ID = 7;
const PROMPT_ID = '0b0f7a58-3a0c-4f0e-9a51-0d6f5d4f3a21';

const stateAt = (version: number): FloatingState => ({ version, key: '', shown: false, placement: 0, entry: { seq: 0, at: 'start' }, find: null, prompt: null });

function fakeService() {
  return {
    getState: vi.fn(() => stateAt(3)),
    watch: vi.fn((_since: number, _signal?: AbortSignal) => new Promise<FloatingState>(() => undefined)),
    measured: vi.fn(),
    leave: vi.fn(),
    search: vi.fn((tabId: number, _text: string, _matchCase: boolean) => tabId === 1),
    step: vi.fn((tabId: number, _forward: boolean) => tabId === 1),
    goTo: vi.fn((tabId: number, _reading: number, _ordinal: number) => tabId === 1),
    closeFind: vi.fn((tabId: number) => tabId === 1),
    answerPermission: vi.fn((input: FloatingAnswerInput) => input.promptId === PROMPT_ID),
  } satisfies FloatingService;
}

const ctxFor = (floating?: FloatingService): IpcContext => ({
  sender: { origin: APP_ORIGIN, live: true, windowId: WINDOW_ID, isWindowContents: false, isFloatingView: true, isMainFrame: true },
  policy: createSenderPolicy({ knownWindowIds: new Set([WINDOW_ID]) }),
  services: floating === undefined ? {} : { floating },
});

function call(ctx: IpcContext, path: string, input?: unknown): Promise<unknown> {
  const caller = appRouter.createCaller(ctx) as unknown as { floating: Record<string, (input?: unknown) => Promise<unknown>> };
  return caller.floating[path.replace('floating.', '')]!(input);
}

const codeOf = async (run: Promise<unknown>): Promise<string> =>
  run.then(
    () => 'resolved',
    (error: unknown) => (error instanceof TRPCError ? error.code : String(error)),
  );

const VALID: Record<string, unknown> = {
  'floating.watch': { sinceVersion: 0 },
  'floating.measured': { key: '1:find', height: 120 },
  'floating.leave': { to: 'before' },
  'floating.search': { tabId: 1, text: 'tea', matchCase: false },
  'floating.step': { tabId: 1, forward: true },
  'floating.goTo': { tabId: 1, reading: 2, ordinal: 3 },
  'floating.closeFind': { tabId: 1 },
  'floating.answerPermission': { promptId: PROMPT_ID, decision: 'allow', placement: 4 },
};

describe('floating router', () => {
  test('floating-router-fails-closed-without-the-service', async () => {
    expect(Object.keys(VALID).sort()).toEqual([...FLOATING_PROCEDURES].sort());
    for (const path of FLOATING_PROCEDURES) expect(await codeOf(call(ctxFor(), path, VALID[path])), path).toBe(IPC_INTERNAL_ERROR_CODE);
  });

  // `find-input-is-validated` (browser-polish.feature.md) and `answer-permission-validates-input` (permissions.feature.md)
  test.each<[string, string, unknown[]]>([
    [
      'find-input-is-validated',
      'floating.search',
      [
        { tabId: 0, text: 'a', matchCase: false },
        { tabId: 1, text: 'a'.repeat(FIND_TEXT_MAX_CHARS + 1), matchCase: false },
        { tabId: 1, text: 'a' },
        { tabId: 1, text: 'a', matchCase: false, forward: true },
        { tabId: 1, text: 5, matchCase: false },
        { tabId: 1, text: ['a'], matchCase: false },
      ],
    ],
    ['find-step-is-validated', 'floating.step', [{ tabId: 1 }, { tabId: -1, forward: true }, { tabId: 1, forward: 'yes' }, { tabId: 1, forward: true, text: 'a' }]],
    ['find-close-is-validated', 'floating.closeFind', [{}, { tabId: 1.5 }, { tabId: 1, text: 'x' }]],
    ['find-go-to-is-validated', 'floating.goTo', [{ tabId: 1, ordinal: 1 }, { tabId: 1, reading: 0, ordinal: 1 }, { tabId: 1, reading: 1, ordinal: 0 }, { tabId: 1, reading: 1, ordinal: 1.5 }]],
    [
      'measured-is-a-height-only',
      'floating.measured',
      [
        { key: '1:find', height: 0 },
        { key: '1:find', height: -5 },
        { key: '1:find', height: Infinity },
        { key: '1:find', height: Number.NaN },
        { key: '1:find', height: FLOATING_MAX_MEASURED_HEIGHT + 1 },
        { key: '', height: 10 },
        { key: 'k'.repeat(129), height: 10 },
        { height: 10 },
        // Its place and width are never its own to say.
        { key: '1:find', height: 10, x: 0 },
        { key: '1:find', height: 10, width: 900 },
      ],
    ],
    ['leave-is-validated', 'floating.leave', [{}, { to: 'elsewhere' }, { to: 'before', tabId: 1 }]],
    [
      'answer-permission-validates-input',
      'floating.answerPermission',
      [
        undefined,
        PROMPT_ID,
        {},
        { promptId: PROMPT_ID, placement: 1 },
        { decision: 'allow', placement: 1 },
        { promptId: PROMPT_ID, decision: 'allow' },
        { promptId: PROMPT_ID, decision: 'allow', placement: -1 },
        { promptId: PROMPT_ID, decision: 'allow', placement: '1' },
        { promptId: 'prompt-1', decision: 'allow', placement: 1 },
        { promptId: '', decision: 'allow', placement: 1 },
        { promptId: `${PROMPT_ID} `, decision: 'allow', placement: 1 },
        { promptId: 1, decision: 'allow', placement: 1 },
        { promptId: PROMPT_ID, decision: 'grant', placement: 1 },
        { promptId: PROMPT_ID, decision: 'ALLOW', placement: 1 },
        { promptId: PROMPT_ID, decision: true, placement: 1 },
        { promptId: PROMPT_ID, decision: 'allow', placement: 1, tabId: 1 },
      ],
    ],
  ])('%s', async (_name, path, inputs) => {
    const service = fakeService();
    for (const input of inputs) expect(await codeOf(call(ctxFor(service), path, input)), JSON.stringify(input)).toBe('BAD_REQUEST');
    for (const fn of Object.values(service)) expect(fn).not.toHaveBeenCalled();
  });

  test('floating-procedures-call-the-service', async () => {
    const service = fakeService();
    const ctx = ctxFor(service);
    const longest = 'a'.repeat(FIND_TEXT_MAX_CHARS);
    await expect(call(ctx, 'floating.search', { tabId: 1, text: longest, matchCase: true })).resolves.toBe(true);
    expect(service.search).toHaveBeenLastCalledWith(1, longest, true);
    await expect(call(ctx, 'floating.search', { tabId: 2, text: '', matchCase: true })).resolves.toBe(false);
    await expect(call(ctx, 'floating.step', { tabId: 1, forward: false })).resolves.toBe(true);
    expect(service.step).toHaveBeenLastCalledWith(1, false);
    await expect(call(ctx, 'floating.goTo', { tabId: 1, reading: 2, ordinal: 3 })).resolves.toBe(true);
    expect(service.goTo).toHaveBeenLastCalledWith(1, 2, 3);
    await expect(call(ctx, 'floating.closeFind', { tabId: 1 })).resolves.toBe(true);
    await expect(call(ctx, 'floating.measured', { key: '1:find', height: 99.5 })).resolves.toBeNull();
    expect(service.measured).toHaveBeenLastCalledWith('1:find', 99.5);
    await expect(call(ctx, 'floating.leave', { to: 'after' })).resolves.toBeNull();
    expect(service.leave).toHaveBeenLastCalledWith('after');
  });

  test('answer-permission-calls-service', async () => {
    const service = fakeService();
    for (const decision of ['allow', 'block', 'dismiss'] as const) {
      const input = { promptId: PROMPT_ID, decision, placement: 4 };
      await expect(call(ctxFor(service), 'floating.answerPermission', input), decision).resolves.toBe(true);
      expect(service.answerPermission).toHaveBeenLastCalledWith(input);
    }
    // A stale or unknown (well-formed) id is the service's no-op: `false`, not an error.
    await expect(call(ctxFor(service), 'floating.answerPermission', { promptId: crypto.randomUUID(), decision: 'allow', placement: 4 })).resolves.toBe(false);
  });
});

describe('floating.watch', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test('floating-watch-long-polls-its-own-state', async () => {
    const service = fakeService();
    await expect(call(ctxFor(service), 'floating.watch', { sinceVersion: 2 })).resolves.toEqual(stateAt(3));
    expect(service.watch).not.toHaveBeenCalled();
    const waiting = call(ctxFor(service), 'floating.watch', { sinceVersion: 3 });
    await vi.advanceTimersByTimeAsync(WATCH_TIMEOUT_MS);
    await expect(waiting).resolves.toEqual(stateAt(3));
    expect(service.watch.mock.lastCall?.[1]?.aborted).toBe(true);
  });
});
