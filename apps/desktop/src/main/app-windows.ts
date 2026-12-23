/** The parts of `WebContents` the registry reads. */
export interface WebContentsIdentity {
  readonly id: number;
}

/** The parts of `BrowserWindow` the registry uses. */
export interface TrackableWindow {
  readonly id: number;
  readonly webContents: WebContentsIdentity & { readonly devToolsWebContents: WebContentsIdentity | null };
  once(event: 'closed', listener: () => void): unknown;
}

type FloatingContentsIdentity = TrackableWindow['webContents'];

export interface WindowRegistry {
  /** For the IPC sender policy (`createSenderPolicy({ knownWindowIds })`); live. */
  readonly knownWindowIds: ReadonlySet<number>;
  track(win: TrackableWindow): void;
  /**
   * Registers `contents` as `win`'s floating view (`floating-view.feature.md`): it may load `app://`, and the
   * sender guard lets it call `FLOATING_PROCEDURES`. Answers what forgets it (so does the window's `closed`).
   */
  trackFloating(win: TrackableWindow, contents: FloatingContentsIdentity): () => void;
  /** The tracked window whose registered floating view `contents` is, else `null`. */
  floatingOwner(contents: WebContentsIdentity): TrackableWindow | null;
  /**
   * True for the WebContents of a tracked, not-yet-closed window or its registered floating view, or the
   * DevTools WebContents currently open for one (who may load `app://`: `APP_REQUEST_FILTER` in `specs/app-protocol.spec.ts`).
   */
  isAppWebContents(contents: WebContentsIdentity): boolean;
}

/**
 * The app's own windows, for the IPC sender policy and the `app://` request guard. Windows are
 * added by `track` and removed when they close.
 */
export function createWindowRegistry(): WindowRegistry {
  const knownWindowIds = new Set<number>();
  const tracked = new Map<number, TrackableWindow['webContents']>();
  /** At most one per window, by the window's id. */
  const floating = new Map<number, { readonly win: TrackableWindow; readonly contents: FloatingContentsIdentity; readonly contentsId: number }>();
  return {
    knownWindowIds,
    track(win) {
      // Captured now: a destroyed window's properties throw.
      const id = win.id;
      const webContents = win.webContents;
      knownWindowIds.add(id);
      tracked.set(id, webContents);
      win.once('closed', () => {
        knownWindowIds.delete(id);
        tracked.delete(id);
        floating.delete(id);
      });
    },
    trackFloating(win, contents) {
      const { id } = win;
      if (!knownWindowIds.has(id)) return () => undefined;
      const entry = { win, contents, contentsId: contents.id };
      floating.set(id, entry);
      return () => {
        if (floating.get(id) === entry) floating.delete(id);
      };
    },
    floatingOwner(contents) {
      for (const { win, contentsId } of floating.values()) if (contentsId === contents.id) return win;
      return null;
    },
    isAppWebContents(contents) {
      for (const webContents of [...tracked.values(), ...[...floating.values()].map((entry) => entry.contents)]) {
        if (webContents.id === contents.id || webContents.devToolsWebContents?.id === contents.id) return true;
      }
      return false;
    },
  };
}
