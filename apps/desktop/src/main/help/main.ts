import { BrowserWindow, clipboard, ClipboardItem, nativeImage } from 'electron';
import type { HelpService } from '@app/ipc-contract';
import type { Diagnostics } from '../diagnostics/report';
import { isAppVersion } from '@app/specs/help.spec';
import { electronImaging } from '../screenshots/imaging';
import { handleFeedback } from './feedback';
import { openExternalIfAllowed, waitForExternalOpen } from '../security/gesture';
import { openHelpLink } from './links';
import type { HelpMenuCommands } from './menu';
import { loadReleaseNotes } from './release-notes';
import { createHelpRequests } from './requests';
import { createWhatsNew, type WhatsNewSettings } from './whats-new';

// Help in main (Phase 11 Task 11, Decision 14; acceptance `help.feature.md`): the Help menu's commands
// and the `help.*` service. Nothing here touches the network or reads a file: the notes are bundled
// (`release-notes.ts`), pages have fixed destinations (`HELP_URLS`) and only the reviewed
// Feedback draft can add query parameters. Every open uses the external-open policy with
// a menu click or a live activation in the sender's window.

export interface HelpMainDeps {
  /** Electron's `app` (its version, and `will-quit` to answer waiting watches). */
  readonly app: { getVersion(): string; once(event: 'will-quit', listener: () => void): unknown };
  readonly started: Promise<unknown>;
  readonly openWindow: () => number;
  readonly settings: WhatsNewSettings;
  /** Whether app window `windowId` has a live, unspent activation (the account's `gestures.consume`). */
  readonly consumeGesture: (windowId: number) => boolean;
  readonly log: (message: string) => void;
  /** Export Diagnostics (Phase 11 Task 12, `diagnostics/main.ts`): the report and its save. */
  readonly diagnostics: Diagnostics;
}

export interface HelpMain {
  readonly service: HelpService;
  readonly menu: Required<HelpMenuCommands>;
}

export function createHelpMain(deps: HelpMainDeps): HelpMain {
  const version = deps.app.getVersion();
  if (!isAppVersion(version)) deps.log('help: the app version is not a version; What\u2019s New is off');
  const notes = loadReleaseNotes(undefined, deps.log);
  const whatsNew = createWhatsNew({ version, notes, settings: deps.settings, now: () => Date.now(), log: deps.log });
  const requests = createHelpRequests({
    chrome: (windowId) => {
      const win = windowId === undefined ? (BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows().find((w) => !w.isDestroyed()) ?? null) : BrowserWindow.fromId(windowId);
      if (!win || win.isDestroyed()) return null;
      return { windowId: win.id, focus: () => win.webContents.focus() };
    },
  });
  let pendingAbout: number | undefined;
  deps.app.once('will-quit', () => requests.dispose());
  const links = { notes, open: openExternalIfAllowed };
  const platform = process.platform === 'darwin' ? 'macOS' : process.platform === 'win32' ? 'Windows' : 'Linux';
  const imaging = electronImaging({ clipboard, ClipboardItem, nativeImage });
  return {
    service: {
      state: requests.state,
      watch(windowId, sinceSeq, signal) {
        // The first snapshot is history. Deliver the menu request when the new window polls again.
        if (windowId === pendingAbout && sinceSeq >= 0) {
          pendingAbout = undefined;
          requests.show('about', windowId);
        }
        return requests.watch(windowId, sinceSeq, signal);
      },
      whatsNew: whatsNew.answer,
      takeWhatsNew: whatsNew.take,
      // The gesture is spent only once the request names something to open.
      openLink: (windowId, link) => openHelpLink(link, () => deps.consumeGesture(windowId), links),
      feedbackInfo: () => isAppVersion(version) ? `Frost ${version} · ${platform} · ${process.arch}` : null,
      feedback: (windowId, input) => handleFeedback(windowId, input, {
        consumeGesture: deps.consumeGesture,
        copyText: (body) => clipboard.writeText(body),
        copyImage: imaging.copy,
        open: waitForExternalOpen,
      }),
      diagnostics: () => deps.diagnostics.report(),
      saveDiagnostics: (windowId, input) => deps.diagnostics.save(windowId, input),
    },
    menu: {
      showExplore: (windowId) => requests.show('explore', windowId),
      showShortcuts: (windowId) => requests.show('shortcuts', windowId),
      showAbout: (windowId) => void deps.started.then(() => {
        if (windowId === undefined && BrowserWindow.getAllWindows().length === 0) pendingAbout = deps.openWindow();
        else requests.show('about', windowId);
      }, () => undefined),
      showWhatsNew: (windowId) => requests.show('whats-new', windowId),
      // A menu click is a user gesture.
      openHelpLink: (link) => void openHelpLink({ link }, true, links),
      showFeedback: (windowId, request) => requests.show(request, windowId),
      showDiagnostics: (windowId) => requests.show('diagnostics', windowId),
    },
  };
}
