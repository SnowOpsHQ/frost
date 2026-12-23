import { closeProjects } from './components/changes/projects-sheet';
import { askSettingsToClose } from './settings-open';

// Find in page was asked for while something of the chrome's covers the page (`BrowserState.clearPageSeq`;
// `floating-view.feature.md`, Focus). Whatever covers it and can be put away without losing anything listens here and
// closes, as it does for another sheet; it doesn't give focus back, which goes to Find. The screenshot editor doesn't
// listen (its marks would be lost), and Settings stays while a sign-in waits for its confirmation: Find stays shut then.

const listeners = new Set<() => void>();

/** Asks everything that covers the page to close (History is the App's own). */
export function askUncover(): void {
  closeProjects();
  askSettingsToClose();
  for (const listener of [...listeners]) listener();
}

/** Closes something when the page is asked for; answers the unsubscribe. */
export function onUncoverAsked(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
