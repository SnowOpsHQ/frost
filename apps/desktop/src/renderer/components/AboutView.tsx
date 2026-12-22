import { useEffect, useState } from 'react';
import { UPDATE_BAR_LABELS, UPDATE_PALETTE_LABELS, UPDATE_PALETTE_MESSAGES, type UpdateState } from '@app/specs/update-client.spec';
import { onHelpSheetRequest, takeReleaseNotesRequest } from '../help-palette';
import { updateActions, useUpdateSnapshot } from '../hooks/useUpdate';
import { FrostAppIcon } from '../icons';
import { updateBarView } from '../update-view';
import { HelpSheetFrame, useHelpSheet, type HelpSheetProps } from './ShortcutsView';

// specs/engine-updates.feature.md. Reuse the Update Notice's verified state and actions.
export function AboutSheet(props: HelpSheetProps) {
  const { open, focusSeq, close } = useHelpSheet('about', props);
  if (!open) return null;
  return (
    <HelpSheetFrame testId="about-view" title="About frost" closeLabel="Close About frost" focusSeq={focusSeq} onClose={close}>
      <AboutContent />
    </HelpSheetFrame>
  );
}

export function AboutContent() {
  const state = useUpdateSnapshot();
  const [notesFor, setNotesFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The Update Notice's Release notes: this view opens, or is already open, with the offer's notes unfolded.
  const offered = state?.status.kind === 'available' ? state.status.version : null;
  useEffect(() => {
    const show = () => {
      if (takeReleaseNotesRequest() && offered !== null) setNotesFor(offered);
    };
    show();
    return onHelpSheetRequest(show);
  }, [offered]);
  const [failure, setFailure] = useState<string | null>(null);
  if (!state) return <p className="help-note" role="status">Loading version information…</p>;
  const view = updateBarView(state);
  const status = state.status.kind;
  const disabled = status === 'disabled';
  const act = async (run: () => Promise<UpdateState | boolean | null>, error: string) => {
    if (busy) return;
    setFailure(null);
    setBusy(true);
    if (!await run()) setFailure(error);
    setBusy(false);
  };
  const message = view.kind === 'downloading' ? `${view.text} ${view.percent}%`
    : view.kind !== 'hidden' ? view.text
    : disabled ? 'Update checks are unavailable in this build.'
    : status === 'checking' ? UPDATE_PALETTE_MESSAGES.checking
    : status === 'up-to-date' ? 'No updates available.'
    : status === 'off' ? 'Automatic checks are off.' : 'No checks yet this session.';
  const primary = view.kind === 'available'
    ? { label: UPDATE_BAR_LABELS.download, run: updateActions.download }
    : view.kind === 'ready'
      ? { label: view.canShowFile ? UPDATE_BAR_LABELS.showFile : UPDATE_BAR_LABELS.restart, run: updateActions.install }
      : { label: UPDATE_PALETTE_LABELS.check, run: updateActions.check };
  return (
    <div className="about-content">
      <div className="about-product">
        <FrostAppIcon className="about-mark" />
        <div>
          <h2 className="start-wordmark">frost</h2>
          <span>Version {state.currentVersion}</span>
        </div>
      </div>
      <dl className="about-versions">
        <dt>Chromium</dt><dd>{state.chromiumVersion}</dd>
        <dt>Electron</dt><dd>{state.electronVersion}</dd>
      </dl>
      <h2 className="about-heading">Updates</h2>
      <p className="help-note" role="status">{failure ?? message}</p>
      {view.kind === 'available' && view.requiredText && <p className="help-note">{view.requiredText}</p>}
      {state.lastCheckedAt && <p className="help-note">Last checked {new Date(state.lastCheckedAt).toLocaleString()}</p>}
      <div className="update-actions">
        <button type="button" className="update-button update-primary" disabled={disabled}
          aria-disabled={busy || status === 'checking' || status === 'downloading'}
          onClick={() => {
            if (status !== 'checking' && status !== 'downloading') void act(primary.run, 'Couldn’t complete the update action.');
          }}>
          {primary.label}
        </button>
        {view.kind === 'available' && view.canSkip && (
          <button type="button" className="update-button" data-testid="update-skip" disabled={busy}
            onClick={() => void act(updateActions.skip, 'Couldn’t skip this version.')}>
            {UPDATE_BAR_LABELS.skip}
          </button>
        )}
        {view.kind === 'available' && view.notes && (
          <button type="button" className="update-button update-quiet" data-testid="update-notes-toggle"
            aria-expanded={notesFor === view.version} aria-controls="update-notes"
            onClick={() => setNotesFor(notesFor === view.version ? null : view.version)}>
            {notesFor === view.version ? UPDATE_BAR_LABELS.hideReleaseNotes : UPDATE_BAR_LABELS.releaseNotes}
          </button>
        )}
      </div>
      {view.kind === 'available' && view.notes && notesFor === view.version && (
        <pre className="update-notes" id="update-notes" data-testid="update-notes">{view.notes}</pre>
      )}
      {!disabled && (
        <label className="about-automatic">
          <input type="checkbox" checked={state.checks === 'on'} disabled={busy}
            onChange={() => void act(() => updateActions.setChecks(state.checks === 'on' ? 'off' : 'on'), UPDATE_PALETTE_MESSAGES.settingFailed)} />
          {state.canStage ? 'Automatically check for updates and prepare them for the next restart' : 'Automatically check for updates'}
        </label>
      )}
    </div>
  );
}
