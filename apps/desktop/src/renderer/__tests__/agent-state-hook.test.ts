// @vitest-environment jsdom
// Spec: specs/agent-session.spec.ts (AgentState, AGENT_WATCH_TIMEOUT_MS)
// Acceptance: specs/agent-panel.feature.md (agent-watch-hook-backs-off-and-stops, agent-watch-is-shared-by-every-caller)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { AgentState } from '@app/specs/agent-session.spec';
import { approval, state as makeState } from './agent-fixtures';

const watchQuery = vi.hoisted(() => vi.fn<() => Promise<AgentState>>());
vi.mock('../ipc', () => ({ ipc: { agent: { watch: { query: watchQuery } } } }));
const { useAgentPanel } = await import('../components/agent/useAgentPanel');
const { AgentToggle } = await import('../components/agent/AgentToggle');
const { AGENT_WATCH_IDLE_PAUSE_MS, AGENT_WATCH_RETRY_MS, agentWatchRetryMs, useAgentState } = await import('../hooks/useAgentState');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let seen: AgentState | null = null;
function Probe({ watch }: { watch: (since: number, signal: AbortSignal) => Promise<AgentState> }) {
  seen = useAgentState(watch);
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
  seen = null;
  root = createRoot(document.createElement('div'));
});
afterEach(() => {
  vi.useRealTimers();
});

test('agent-watch-retry-backs-off', () => {
  expect(agentWatchRetryMs(1)).toBe(AGENT_WATCH_RETRY_MS.first);
  expect(agentWatchRetryMs(2)).toBe(AGENT_WATCH_RETRY_MS.first * 2);
  expect(agentWatchRetryMs(3)).toBe(AGENT_WATCH_RETRY_MS.first * 4);
  expect(agentWatchRetryMs(50)).toBe(AGENT_WATCH_RETRY_MS.max);
});

test('agent-watch-hook-backs-off-and-stops', async () => {
  const sinces: number[] = [];
  let failures = 2;
  let pending: ((s: AgentState) => void) | null = null;
  let lastSignal: AbortSignal | null = null;
  const watch = vi.fn((since: number, signal: AbortSignal) => {
    sinces.push(since);
    lastSignal = signal;
    if (failures > 0) {
      failures -= 1;
      return Promise.reject(new Error('ipc down'));
    }
    if (since === 0) return Promise.resolve(makeState({ version: 7 }));
    return new Promise<AgentState>((resolve) => (pending = resolve));
  });
  act(() => root.render(createElement(Probe, { watch })));
  await act(async () => undefined);
  expect(watch).toHaveBeenCalledTimes(1);
  // First retry after `first`, the second after twice that.
  await act(async () => vi.advanceTimersByTime(AGENT_WATCH_RETRY_MS.first));
  expect(watch).toHaveBeenCalledTimes(2);
  await act(async () => vi.advanceTimersByTime(AGENT_WATCH_RETRY_MS.first));
  expect(watch).toHaveBeenCalledTimes(2);
  await act(async () => vi.advanceTimersByTime(AGENT_WATCH_RETRY_MS.first));
  // Third call succeeds, then the next poll asks since that version.
  await act(async () => undefined);
  expect(seen?.version).toBe(7);
  expect(sinces).toEqual([0, 0, 0, 7]);
  // Unmounted: the poll in flight is aborted, its answer dropped, and no poll follows.
  expect(lastSignal!.aborted).toBe(false);
  act(() => root.unmount());
  expect(lastSignal!.aborted).toBe(true);
  await act(async () => pending?.(makeState({ version: 9 })));
  await act(async () => vi.advanceTimersByTime(AGENT_WATCH_RETRY_MS.max * 2));
  expect(seen?.version).toBe(7);
  expect(watch).toHaveBeenCalledTimes(4);
});

test('agent-watch-pauses-when-version-does-not-advance', async () => {
  // Main shutting down answers the same state at once: the hook pauses between polls.
  const watch = vi.fn(async () => makeState({ version: 3 }));
  act(() => root.render(createElement(Probe, { watch })));
  await act(async () => undefined);
  expect(watch).toHaveBeenCalledTimes(2);
  expect(seen?.version).toBe(3);
  await act(async () => vi.advanceTimersByTime(AGENT_WATCH_IDLE_PAUSE_MS - 1));
  expect(watch).toHaveBeenCalledTimes(2);
  await act(async () => vi.advanceTimersByTime(1));
  expect(watch).toHaveBeenCalledTimes(3);
  // At most one poll per pause.
  for (let i = 0; i < 4; i++) await act(async () => vi.advanceTimersByTime(AGENT_WATCH_IDLE_PAUSE_MS));
  expect(watch).toHaveBeenCalledTimes(7);
  act(() => root.unmount());
});

test('agent-watch-is-shared-by-every-caller', async () => {
  // Issue #25 (Efficiency): every `useAgentState` caller reads one `agent.watch` poll, never one each
  // against main's `MAX_PENDING_AGENT_WATCHES`.
  const polls: { since: number; signal: AbortSignal; answer: (s: AgentState) => void }[] = [];
  const watch = vi.fn((since: number, signal: AbortSignal) => new Promise<AgentState>((resolve) => polls.push({ since, signal, answer: resolve })));
  const seenBy: (AgentState | null)[] = [];
  function Caller({ index }: { index: number }) {
    seenBy[index] = useAgentState(watch);
    return null;
  }
  const callers = (count: number) => createElement('div', null, ...Array.from({ length: count }, (_, index) => createElement(Caller, { key: index, index })));
  act(() => root.render(callers(4)));
  await act(async () => undefined);
  // Four callers, one poll in flight.
  expect(watch).toHaveBeenCalledTimes(1);
  expect(polls[0]!.since).toBe(0);
  expect(seenBy).toEqual([null, null, null, null]);
  // Every caller sees each new state; each answer is followed by exactly one poll.
  await act(async () => polls[0]!.answer(makeState({ version: 5 })));
  expect(seenBy.map((s) => s?.version)).toEqual([5, 5, 5, 5]);
  expect(watch).toHaveBeenCalledTimes(2);
  expect(polls[1]!.since).toBe(5);
  await act(async () => polls[1]!.answer(makeState({ version: 6 })));
  expect(seenBy.map((s) => s?.version)).toEqual([6, 6, 6, 6]);
  expect(watch).toHaveBeenCalledTimes(3);
  // A caller that mounts while the poll runs sees the current state at once and opens no poll.
  act(() => root.render(callers(5)));
  await act(async () => undefined);
  expect(seenBy[4]?.version).toBe(6);
  expect(watch).toHaveBeenCalledTimes(3);
  // Unmounting some callers keeps the poll; unmounting the last aborts it and polls no more.
  act(() => root.render(callers(1)));
  expect(polls[2]!.signal.aborted).toBe(false);
  act(() => root.render(createElement('div')));
  expect(polls[2]!.signal.aborted).toBe(true);
  await act(async () => polls[2]!.answer(makeState({ version: 7 })));
  await act(async () => vi.advanceTimersByTime(AGENT_WATCH_RETRY_MS.max * 2));
  expect(watch).toHaveBeenCalledTimes(3);
  // Mounting again starts afresh: no stale state, one new poll since 0.
  seenBy.length = 0;
  act(() => root.render(callers(2)));
  expect(seenBy).toEqual([null, null]);
  await act(async () => undefined);
  expect(watch).toHaveBeenCalledTimes(4);
  expect(polls[3]!.since).toBe(0);
  await act(async () => polls[3]!.answer(makeState({ version: 8 })));
  expect(seenBy.map((s) => s?.version)).toEqual([8, 8]);
  act(() => root.unmount());
  expect(polls[4]!.signal.aborted).toBe(true);
});

// specs/desktop-performance.feature.md (agent-stream-keeps-the-workspace-still)
test('agent-stream-keeps-the-workspace-still', async () => {
  let answer!: (state: AgentState) => void;
  watchQuery.mockImplementation(() => new Promise<AgentState>((resolve) => { answer = resolve; }));
  const setOpen = vi.fn();
  const host = document.createElement('div');
  const tree = createRoot(host);
  let workspace = 0;
  const versions: number[] = [];
  function Thread() {
    const state = useAgentState();
    if (state !== null) versions.push(state.version);
    return null;
  }
  function Workspace() {
    workspace++;
    const agent = useAgentPanel({ open: false, folded: false, setOpen });
    return createElement('div', null, createElement(AgentToggle, { agent }), createElement(Thread));
  }
  const badge = () => host.querySelector('[data-testid="agent-toggle-badge"]')?.getAttribute('data-badge');
  try {
    act(() => tree.render(createElement(Workspace)));
    const before = workspace;
    for (let version = 1; version <= 60; version++) {
      await act(async () => answer(makeState({ version, running: true })));
    }
    expect(versions).toEqual(Array.from({ length: 60 }, (_, i) => i + 1));
    expect(watchQuery).toHaveBeenCalledTimes(61);
    expect(badge()).toBe('running');
    expect(workspace - before).toBe(0);
    for (const [i, id] of ['first', 'first', 'next'].entries()) {
      await act(async () => answer(makeState({ version: 61 + i, running: true, approval: { request: approval({ id }), queued: 0 } })));
      expect(badge()).toBe('approval');
    }
    expect(setOpen.mock.calls).toEqual([[true], [true]]);
    await act(async () => answer(makeState({ version: 64 })));
    expect(badge()).toBeUndefined();
    expect(watchQuery).toHaveBeenCalledTimes(65);
  } finally {
    act(() => tree.unmount());
  }
});
