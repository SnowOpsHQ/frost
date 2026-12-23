import { formatBytes as seoFormatBytes } from '@app/seo-core';
import {
  UPDATE_ERROR_STEPS,
  UPDATE_PALETTE_MESSAGES,
  UPDATE_REQUIRED_TEXT,
  UPDATE_STEP_LABELS,
  UPDATE_STEP_NOTES,
  UPDATE_STEPS,
  updateAvailableText,
  updateDownloadingText,
  updateErrorText,
  updateReadyManualText,
  updateReadyRestartText,
  updateSkippedText,
  type UpdateErrorReason,
  type UpdateState,
  type UpdateStepId,
  type UpdateStepState,
} from '@app/specs/update-client.spec';

// What the Update Notice shows for an `UpdateState` (spec `update-client.spec.ts`, Chrome; acceptance
// `update-client.feature.md`, Chrome). Pure: no React, no IPC, so every state is unit tested. Only
// `available`, `downloading`, `ready` and `error` have a notice; every other state shows nothing at all.
// Every line is frost's own words: the only feed text shown is the signed release notes, as plain
// text (About frost renders them as a text node, never as HTML).

export type UpdateBarView =
  | { readonly kind: 'hidden' }
  | {
      readonly kind: 'available';
      /** What "Dismiss" hides for this window's session (this version's offer). */
      readonly key: string;
      readonly version: string;
      readonly text: string;
      /** `UPDATE_REQUIRED_TEXT` for a required update, else `null`. */
      readonly requiredText: string | null;
      /** "Skip this version" is offered (never for a required update). */
      readonly canSkip: boolean;
      /** The signed release notes, plain text (`''`: no Release notes button). */
      readonly notes: string;
      /** The download's size, e.g. `84.2 MB`. */
      readonly sizeText: string;
    }
  | { readonly kind: 'downloading'; readonly key: string; readonly text: string; readonly bytes: number; readonly total: number; readonly percent: number }
  | {
      readonly kind: 'ready';
      readonly key: string;
      readonly text: string;
      /** "Show file" (`update.install`) is offered: `install: 'manual'`. */
      readonly canShowFile: boolean;
    }
  /** `key`: the error and the state version it was seen at (Dismiss hides only that one). */
  | { readonly kind: 'error'; readonly key: string; readonly reason: UpdateErrorReason; readonly text: string };

const HIDDEN: UpdateBarView = { kind: 'hidden' };

/** A byte count as the notice shows it: the shared formatter (`512 B`, `84.2 MB`), with a size that is not a number as `0 B`. */
export function formatBytes(bytes: number): string {
  return seoFormatBytes(Number.isFinite(bytes) ? Math.max(0, bytes) : 0);
}

/** The whole percentage of `bytes` of `total` (0 for no total; never above 100). */
export function downloadPercent(bytes: number, total: number): number {
  if (!(total > 0) || !(bytes > 0)) return 0;
  return Math.min(100, Math.floor((bytes / total) * 100));
}

export function updateBarView(state: UpdateState | null): UpdateBarView {
  const status = state?.status;
  if (!status) return HIDDEN;
  switch (status.kind) {
    case 'available':
      return {
        kind: 'available',
        key: `available:${status.version}`,
        version: status.version,
        text: updateAvailableText(status.version),
        requiredText: status.required ? UPDATE_REQUIRED_TEXT : null,
        canSkip: !status.required,
        notes: status.notes,
        sizeText: formatBytes(status.size),
      };
    case 'downloading':
      return { kind: 'downloading', key: `downloading:${status.version}`, text: updateDownloadingText(status.version), bytes: status.bytes, total: status.total, percent: downloadPercent(status.bytes, status.total) };
    case 'ready':
      return status.install === 'manual'
        ? { kind: 'ready', key: `ready:${status.version}`, text: updateReadyManualText(status.version, status.fileName), canShowFile: true }
        : { kind: 'ready', key: `ready:${status.version}`, text: updateReadyRestartText(status.version), canShowFile: false };
    case 'error':
      // Keyed by the state's version: an error after a new check (or any change) is a new notice, even
      // when the chrome never saw the states in between.
      return { kind: 'error', key: `error:${status.reason}:${state.version}`, reason: status.reason, text: updateErrorText(status) };
    default:
      return HIDDEN;
  }
}

export interface UpdateStep {
  readonly id: UpdateStepId;
  readonly label: string;
  readonly note: string;
  readonly state: UpdateStepState;
}

/** The way from the running version to the offered one, and where it stands. */
export interface UpdateTrack {
  readonly from: string;
  readonly to: string;
  readonly steps: readonly UpdateStep[];
}

/** The notice's track for `state`; `null` when no version is on its way (`UPDATE_ERROR_STEPS`). */
export function updateTrack(state: UpdateState | null): UpdateTrack | null {
  const status = state?.status;
  if (!state || !status) return null;
  let at: UpdateStepId;
  let downloadNote: string = UPDATE_STEP_LABELS.download;
  let restarts = state.canStage;
  switch (status.kind) {
    case 'available':
      at = 'download';
      downloadNote = formatBytes(status.size);
      break;
    case 'downloading':
      at = 'download';
      downloadNote = `${downloadPercent(status.bytes, status.total)}%`;
      break;
    case 'ready':
      at = 'install';
      restarts = status.install === 'restart';
      break;
    case 'error': {
      const step = UPDATE_ERROR_STEPS[status.reason];
      if (step === undefined || status.version === undefined) return null;
      at = step;
      // Staging is what failed, and main offers no more of it: the step was still a restart.
      restarts = restarts || step === 'install';
      break;
    }
    default:
      return null;
  }
  const failed = status.kind === 'error';
  const index = UPDATE_STEPS.indexOf(at);
  const todo: Record<UpdateStepId, string> = { download: downloadNote, check: UPDATE_STEP_NOTES.check, install: UPDATE_STEP_NOTES.install };
  const done: Record<UpdateStepId, string> = { download: UPDATE_STEP_NOTES.downloaded, check: UPDATE_STEP_NOTES.checked, install: UPDATE_STEP_NOTES.install };
  const labels: Record<UpdateStepId, string> = { download: UPDATE_STEP_LABELS.download, check: UPDATE_STEP_LABELS.check, install: restarts ? UPDATE_STEP_LABELS.restart : UPDATE_STEP_LABELS.showFile };
  return {
    from: state.currentVersion,
    to: status.version!,
    steps: UPDATE_STEPS.map((id, i) => {
      const step: UpdateStepState = i < index ? 'done' : i > index ? 'todo' : failed ? 'failed' : 'current';
      return { id, label: labels[id], note: step === 'failed' ? UPDATE_STEP_NOTES.failed : step === 'done' ? done[id] : todo[id], state: step };
    }),
  };
}

/** What the palette's "Check for Updates" reports for the state its check answered (`null`: the check failed to run). */
export function checkOutcome(state: UpdateState | null): string {
  const status = state?.status;
  if (!status) return UPDATE_PALETTE_MESSAGES.failed;
  switch (status.kind) {
    case 'available':
      return updateAvailableText(status.version);
    case 'up-to-date':
      return status.skipped === undefined ? UPDATE_PALETTE_MESSAGES.upToDate : updateSkippedText(status.skipped);
    case 'error':
      return updateErrorText(status);
    case 'downloading':
    case 'ready':
      return UPDATE_PALETTE_MESSAGES.busy;
    case 'disabled':
      return UPDATE_PALETTE_MESSAGES.failed;
    case 'checking':
      return UPDATE_PALETTE_MESSAGES.checking;
    default:
      return UPDATE_PALETTE_MESSAGES.recent;
  }
}
