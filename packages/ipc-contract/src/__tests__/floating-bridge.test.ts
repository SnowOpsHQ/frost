// Spec: specs/floating-view.spec.ts · Acceptance: specs/floating-view.feature.md (The factory)
import { describe, expect, test, vi } from 'vitest';
import { FLOATING_PROCEDURES } from '@app/specs/floating-view.spec';
import { IPC_CHANNEL } from '@app/specs/ipc-transport.spec';

vi.mock('electron', () => ({ contextBridge: { exposeInMainWorld: vi.fn() }, ipcRenderer: { invoke: vi.fn() } }));
const { createFloatingBridge } = await import('../transport/preload');

describe('floating bridge', () => {
  test('floating-bridge-sends-its-own-procedures-only', async () => {
    const invoke = vi.fn(async (_channel: string, _envelope: unknown) => ({ result: { data: null } }));
    const bridge = createFloatingBridge({ invoke: invoke as (channel: string, ...args: unknown[]) => Promise<unknown> });
    expect(Object.keys(bridge)).toEqual(['invoke']);
    expect(Object.isFrozen(bridge)).toBe(true);
    for (const path of FLOATING_PROCEDURES) {
      await bridge.invoke({ id: 1, type: 'query', path, input: { a: 1 } });
      expect(invoke).toHaveBeenLastCalledWith(IPC_CHANNEL, { id: 1, type: 'query', path, input: { a: 1 } });
    }
    invoke.mockClear();
    // A path that reads differently the second time is sent as it was checked.
    let reads = 0;
    const shifty = {
      type: 'query',
      get path() {
        reads += 1;
        return reads === 1 ? 'floating.watch' : 'browser.newTab';
      },
    };
    await bridge.invoke(shifty);
    expect(invoke.mock.lastCall?.[1]).toEqual({ type: 'query', path: 'floating.watch' });
    invoke.mockClear();
    for (const envelope of [undefined, null, 'floating.watch', {}, [], { path: 'browser.newTab', type: 'mutation' }, { path: 'floating', type: 'query' }, { path: ['floating.watch'], type: 'query' }]) {
      await expect(bridge.invoke(envelope as never)).rejects.toThrow('Not a floating view procedure');
    }
    expect(invoke).not.toHaveBeenCalled();
  });
});
