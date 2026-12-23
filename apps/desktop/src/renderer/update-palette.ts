import { UPDATE_PALETTE_LABELS, UPDATE_PALETTE_MESSAGES, type UpdateChecks, type UpdateState } from '@app/specs/update-client.spec';
import type { PaletteSource } from './palette/registry';
import { checkOutcome } from './update-view';

// The update actions in the command palette (spec `update-client.spec.ts`, `UPDATE_PALETTE_LABELS`;
// acceptance `update-client.feature.md`, `update-palette`): "Check for Updates", and "Turn
// Automatic Update Checks Off" or "…On" for the current setting. Registered from
// `components/UpdateNotice.tsx`; pure (the procedures and the last known state are injected).
//
// With no feed configured (`disabled`), or before the first state, none of them
// is offered: nothing about updates shows anywhere. A disabled "Check for Updates" saying why was
// the alternative; hiding it keeps the no-feed chrome free of update UI altogether.

export interface UpdatePaletteApi {
  /** `update.check`: the state the check answered, `null` on an IPC failure. */
  check(): Promise<UpdateState | null>;
  /** `update.setChecks`: the state after, `null` on an IPC failure. */
  setChecks(checks: UpdateChecks): Promise<UpdateState | null>;
  /** The last update state the chrome saw (`undefined`: none yet). */
  known(): UpdateState | undefined;
}

/** Whether a scheduled check downloads and stages what it finds by itself (`stage-verified-only`); else only Download does. */
const stages = (api: UpdatePaletteApi): boolean => api.known()?.canStage === true;

/** What "Check for Updates" does now (`update.check`): it asks nothing while an update is on its way or ready, nor twice in a minute. */
function checkDescription(api: UpdatePaletteApi): string {
  switch (api.known()?.status.kind) {
    case 'checking':
      return 'frost is already asking whether a newer version is out. Shows the answer.';
    case 'downloading':
      return 'Asks nothing now: an update is already downloading.';
    case 'ready':
      return 'Asks nothing now: an update is already downloaded.';
    default:
      return `Asks whether a newer frost is out, unless frost asked less than a minute ago.${stages(api) ? '' : ' Nothing is downloaded until you choose to.'}`;
  }
}

const KEYWORDS = ['update', 'upgrade', 'version', 'release', 'frost'];

/** A feed is configured (the client is not `disabled`). */
const hasFeed = (state: UpdateState | undefined): state is UpdateState => state !== undefined && state.status.kind !== 'disabled';

export function updatePaletteSources(api: UpdatePaletteApi): PaletteSource[] {
  return [
    {
      id: 'update.check',
      label: UPDATE_PALETTE_LABELS.check,
      description: () => checkDescription(api),
      group: 'browser',
      keywords: [...KEYWORDS, 'check now', 'new version'],
      available: () => hasFeed(api.known()),
      run: async () => checkOutcome(await api.check()),
    },
    {
      id: 'update.checks-off',
      label: UPDATE_PALETTE_LABELS.checksOff,
      description: () => `frost stops looking for updates${stages(api) ? ' and downloading them' : ''} by itself. You can still check whenever you like.`,
      group: 'browser',
      keywords: [...KEYWORDS, 'automatic', 'disable', 'stop checking'],
      available: () => {
        const state = api.known();
        return hasFeed(state) && state.checks === 'on';
      },
      run: async () => ((await api.setChecks('off'))?.checks === 'off' ? UPDATE_PALETTE_MESSAGES.checksOff : UPDATE_PALETTE_MESSAGES.settingFailed),
    },
    {
      id: 'update.checks-on',
      label: UPDATE_PALETTE_LABELS.checksOn,
      description: () =>
        stages(api)
          ? 'frost looks for updates by itself from time to time, downloads one it finds and prepares it for the next restart.'
          : 'frost looks for updates by itself from time to time. Nothing is downloaded until you choose to.',
      group: 'browser',
      keywords: [...KEYWORDS, 'automatic', 'enable'],
      available: () => {
        const state = api.known();
        return hasFeed(state) && state.checks === 'off';
      },
      run: async () => ((await api.setChecks('on'))?.checks === 'on' ? UPDATE_PALETTE_MESSAGES.checksOn : UPDATE_PALETTE_MESSAGES.settingFailed),
    },
  ];
}
