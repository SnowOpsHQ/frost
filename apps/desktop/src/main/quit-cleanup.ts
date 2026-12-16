/** A group of one-time cleanups between quit holds (specs/browser-session-db.feature.md). */
export type OnQuit = (cleanup: () => void) => void;

export function createQuitCleanup(app: { once(event: 'will-quit', listener: () => void): unknown }, log: (message: string) => void): OnQuit {
  const pending: (() => void)[] = [];
  function run(): void {
    // A hold can trigger another will-quit. Only work registered since this pass belongs to it.
    for (const cleanup of pending.splice(0)) {
      try {
        cleanup();
      } catch {
        log('A service failed to stop during quit');
      }
    }
  }
  return (cleanup) => {
    if (pending.length === 0) app.once('will-quit', run);
    pending.push(cleanup);
  };
}
