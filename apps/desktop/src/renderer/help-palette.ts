import { HELP_LINK_NOTES, HELP_PALETTE_ACTIONS, SHORTCUTS_SHORTCUT, type HelpOpenResult, type HelpSheet } from '@app/specs/help.spec';
import type { PaletteAction, PaletteSource } from './palette/registry';

// Help actions and sheet requests (help.feature.md, feedback.feature.md). Both feedback
// entries open a sheet. Only frost Help goes directly to the system browser. ShortcutsView
// registers these actions. Menu requests arrive separately over `help.watch`.

type Listener = (sheet: HelpSheet) => void;
const listeners = new Set<Listener>();

/** Asks the mounted Help sheets to show `sheet` (the other one closes); answers whether one listened. */
export function requestHelpSheet(sheet: HelpSheet): boolean {
  for (const listener of [...listeners]) listener(sheet);
  return listeners.size > 0;
}

let releaseNotes = false;

/** Opens About frost with the offer's signed release notes unfolded (the Update Notice's Release notes). */
export function requestReleaseNotes(): void {
  releaseNotes = true;
  requestHelpSheet('about');
}

/** Whether the notes were asked for; the request is taken (answered once). */
export function takeReleaseNotesRequest(): boolean {
  const asked = releaseNotes;
  releaseNotes = false;
  return asked;
}

/** Subscribes to requests; answers the unsubscribe. */
export function onHelpSheetRequest(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export interface HelpPaletteApi {
  openSheet(sheet: HelpSheet): unknown;
  /** `help.openLink` (`unavailable` on an IPC failure). */
  openLink(link: 'help' | 'issue'): Promise<HelpOpenResult>;
}

const ACTION = Object.fromEntries(HELP_PALETTE_ACTIONS.map((action) => [action.id, action])) as Record<(typeof HELP_PALETTE_ACTIONS)[number]['id'], (typeof HELP_PALETTE_ACTIONS)[number]>;

export function helpPaletteSources(api: HelpPaletteApi): PaletteSource[] {
  const sheet = (which: HelpSheet, extra: Partial<PaletteAction> = {}): PaletteAction => {
    const id = `help.${which}` as const;
    return {
      id,
      label: ACTION[id].label,
      description: ACTION[id].description,
      group: 'browser',
      keywords: [...ACTION[id].keywords],
      focus: 'handler',
      ...extra,
      run: () => { api.openSheet(which); },
    };
  };
  const help = ACTION['help.open-help'];
  const link: PaletteAction = {
    id: help.id,
    label: help.label,
    description: help.description,
    group: 'browser',
    keywords: [...help.keywords],
    icon: 'external',
    run: async () => {
      const result = await api.openLink('help');
      return result === 'opened' ? null : HELP_LINK_NOTES[result];
    },
  };
  return [
    sheet('explore'),
    sheet('shortcuts', { shortcut: SHORTCUTS_SHORTCUT }),
    sheet('whats-new'),
    sheet('about'),
    link,
    sheet('feedback'),
    sheet('report-issue'),
    sheet('diagnostics'),
  ];
}
