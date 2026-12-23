import { contextBridge, ipcRenderer } from 'electron';
import { IPC_BRIDGE_KEY, IPC_CHANNEL } from '@app/specs/ipc-transport.spec';
import { isFloatingProcedure } from '@app/specs/floating-view.spec';
import type { IpcBridge } from './bridge';

// Preload end of the IPC transport (spec `specs/ipc-transport.spec.ts`). Bundled into the sandboxed
// CJS preload, so it imports nothing but `electron` and spec constants.

export type { IpcBridge };

/** Builds the bridge over `ipcRenderer`. The channel is fixed here; the renderer cannot pick one. */
export function createIpcBridge(renderer: { invoke(channel: string, ...args: unknown[]): Promise<unknown> }): IpcBridge {
  return Object.freeze({ invoke: (envelope: unknown) => renderer.invoke(IPC_CHANNEL, envelope) });
}

/** Exposes the bridge (and nothing else) to the page's main world. */
export function exposeIpcBridge(): void {
  contextBridge.exposeInMainWorld(IPC_BRIDGE_KEY, createIpcBridge(ipcRenderer));
}

/**
 * The floating view's bridge (`floating-view.feature.md`): sends its own procedures and nothing else. Main's
 * sender guard is the rule; this is a second fence, on the page's side of it.
 */
export function createFloatingBridge(renderer: { invoke(channel: string, ...args: unknown[]): Promise<unknown> }): IpcBridge {
  return Object.freeze({
    invoke: (envelope: unknown) => {
      // Copied to plain values here, so what is checked is what is sent.
      const { id, type, path, input } = (typeof envelope === 'object' && envelope !== null ? envelope : {}) as Record<string, unknown>;
      if (!isFloatingProcedure(path)) return Promise.reject(new Error('Not a floating view procedure'));
      return renderer.invoke(IPC_CHANNEL, { ...(id === undefined ? {} : { id }), type, path, ...(input === undefined ? {} : { input }) });
    },
  });
}

/** Exposes the floating view's bridge (and nothing else) to its page's main world. */
export function exposeFloatingBridge(): void {
  contextBridge.exposeInMainWorld(IPC_BRIDGE_KEY, createFloatingBridge(ipcRenderer));
}
