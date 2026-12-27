import { useEffect, useRef, useState } from 'react';
import { ABOUT_TEXT } from '@app/specs/help.spec';
import { UPDATE_BAR_LABELS, UPDATE_PALETTE_LABELS, UPDATE_PALETTE_MESSAGES, updateSkippedText, type UpdateState } from '@app/specs/update-client.spec';
// Type-only from the Zod spec (its schemas must stay out of this bundle: strict Trusted Types).
import type { ReleaseNote } from '@app/specs/whats-new.schema';
import { onHelpSheetRequest, requestHelpSheet, takeReleaseNotesRequest } from '../help-palette';
import { useFocusKept } from '../hooks/useFocusKept';
import { updateActions, useUpdateSnapshot } from '../hooks/useUpdate';
import { CopyIcon, FrostAppIcon } from '../icons';
import { ipc } from '../ipc';
import { updateBarView } from '../update-view';
import { HelpSheetFrame, helpActions, useHelpSheet, type HelpSheetProps } from './ShortcutsView';
import { isReaderNote, ReleaseItem, releaseDay, releaseYear } from './WhatsNewView';

// specs/engine-updates.feature.md, specs/help.feature.md (About frost). Reuse the Update Notice's
// verified state and actions, and What's New's bundled notes.
export function AboutSheet(props: HelpSheetProps) {
  const { open, focusSeq, close } = useHelpSheet('about', props);
  if (!open) return null;
  return (
    <HelpSheetFrame testId="about-view" title="About frost" closeLabel="Close About frost" focusSeq={focusSeq} onClose={close}>
      <AboutContent />
    </HelpSheetFrame>
  );
}

/** The version, engine versions and a way to copy them, as one card. */
function VersionCard({ versions }: { readonly versions: { readonly frost: string; readonly Chromium: string; readonly Electron: string } }) {
  const [note, setNote] = useState('');
  // Main writes the clipboard, on this click: exactly the lines shown here (help.feature.md, Decisions).
  const copy = async () => {
    setNote('');
    const body = Object.entries(versions).map((line) => line.join(' ')).join('\n');
    const result = await ipc.help.feedback.mutate({ action: 'copy-body', body }).catch(() => 'failed' as const);
    setNote(result === 'copied' ? ABOUT_TEXT.copied : ABOUT_TEXT.copyFailed);
  };
  return (
    <section className="about-card" aria-labelledby="about-name">
      <FrostAppIcon className="about-mark" />
      <h2 className="about-name" id="about-name">frost</h2>
      <p>Version {versions.frost}</p>
      <dl className="about-versions">
        <div><dt>Chromium</dt><dd>{versions.Chromium}</dd></div>
        <div><dt>Electron</dt><dd>{versions.Electron}</dd></div>
      </dl>
      <button type="button" className="panel-button" onClick={() => void copy()}>
        <CopyIcon />{ABOUT_TEXT.copy}
      </button>
      <p className="about-copied" role="status" data-testid="about-copy-status">{note}</p>
    </section>
  );
}

/** An item's first sentence: What's New has the rest. */
function firstSentence(item: ReleaseNote['items'][number]): ReleaseNote['items'][number] {
  const cut = (text: string) => text.split(/(?<=[.!?])\s/)[0]!;
  return typeof item === 'string' ? cut(item) : { ...item, text: cut(item.text) };
}

function InThisVersion({ release }: { readonly release: ReleaseNote }) {
  return (
    <section className="about-changes" data-testid="about-changes" aria-labelledby="about-changes-title">
      <p className="about-eyebrow">{ABOUT_TEXT.inThisVersion} · <time dateTime={release.date}>{releaseDay(release)}, {releaseYear(release)}</time></p>
      <h2 className="about-heading" id="about-changes-title"><bdi dir="auto">{release.title}</bdi></h2>
      <ul>
        {release.items.filter((item) => !isReaderNote(item)).slice(0, 3).map((item, i) => <li key={i}><ReleaseItem item={firstSentence(item)} /></li>)}
      </ul>
      <button type="button" className="help-link" onClick={() => requestHelpSheet('whats-new')}>{ABOUT_TEXT.everything}</button>
    </section>
  );
}

export function AboutContent() {
  const state = useUpdateSnapshot();
  // `undefined` until main answers; `null`: no bundled notes.
  const [releases, setReleases] = useState<readonly ReleaseNote[] | null>();
  const [notesFor, setNotesFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The Update Notice's Release notes: this view opens, or is already open, with the offer's notes unfolded.
  const offered = state?.status.kind === 'available' ? state.status.version : null;
  const updates = useRef<HTMLElement>(null);
  const primaryButton = useRef<HTMLButtonElement>(null);
  const [notesAsked, setNotesAsked] = useState(0);
  useEffect(() => {
    const show = () => {
      if (!takeReleaseNotesRequest() || offered === null) return;
      setNotesFor(offered);
      setNotesAsked((n) => n + 1);
    };
    show();
    return onHelpSheetRequest(show);
  }, [offered]);
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void helpActions.whatsNew().then((answer) => {
      if (live) setReleases(answer?.releases ?? null);
    });
    return () => {
      live = false;
    };
  }, []);
  const ready = state !== null && releases !== undefined;
  // Skip and Release notes go with the offer, whoever ends it: focus moves to the button that stays.
  useFocusKept(updates, () => primaryButton.current, ready);
  // In a narrow window Updates is below the version card: the notes asked for come into view.
  useEffect(() => {
    if (ready && notesAsked > 0) updates.current?.scrollIntoView({ block: 'start' });
  }, [ready, notesAsked]);
  if (!state || releases === undefined) return <p className="help-note" role="status">Loading version information…</p>;
  const release = releases?.find(({ version }) => version === state.currentVersion);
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
    : state.status.kind === 'up-to-date' ? (state.status.skipped === undefined ? 'No updates available.' : updateSkippedText(state.status.skipped))
    : status === 'off' ? 'Automatic checks are off.' : 'No checks yet this session.';
  const primary = view.kind === 'available'
    ? { label: UPDATE_BAR_LABELS.download, run: updateActions.download }
    : view.kind === 'ready'
      ? { label: view.canShowFile ? UPDATE_BAR_LABELS.showFile : UPDATE_BAR_LABELS.restart, run: updateActions.install }
      : { label: UPDATE_PALETTE_LABELS.check, run: updateActions.check };
  return (
    <div className="about-content">
      <div className="about-columns">
        <VersionCard versions={{ frost: state.currentVersion, Chromium: state.chromiumVersion, Electron: state.electronVersion }} />
        <div className="about-details">
          {release ? <InThisVersion release={release} /> : null}
          <section ref={updates} className="about-updates" aria-labelledby="about-updates-title">
            <div className="about-updates-row">
              <div>
                <h2 className="about-heading" id="about-updates-title">Updates</h2>
                <p role="status">{failure ?? message}</p>
              </div>
              <div className="update-actions">
                <button ref={primaryButton} type="button" className="update-button update-primary" disabled={disabled}
                  aria-disabled={busy || status === 'checking' || status === 'downloading'}
                  onClick={() => {
                    if (status !== 'checking' && status !== 'downloading') void act(primary.run, 'Couldn’t complete the update action.');
                  }}>
                  {primary.label}
                </button>
                {view.kind === 'available' && view.canSkip && (
                  <button type="button" className="update-button" data-testid="update-skip" aria-disabled={busy}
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
            </div>
            {view.kind === 'available' && view.requiredText && <p>{view.requiredText}</p>}
            {state.lastCheckedAt && <p>Last checked {new Date(state.lastCheckedAt).toLocaleString()}</p>}
            {view.kind === 'available' && view.notes && notesFor === view.version && (
              <pre className="update-notes" id="update-notes" data-testid="update-notes" role="region" aria-label={UPDATE_BAR_LABELS.releaseNotes} tabIndex={0}>
                {view.notes}
              </pre>
            )}
            {!disabled && (
              <label className="about-automatic">
                <input type="checkbox" checked={state.checks === 'on'} aria-disabled={busy}
                  onChange={() => void act(() => updateActions.setChecks(state.checks === 'on' ? 'off' : 'on'), UPDATE_PALETTE_MESSAGES.settingFailed)} />
                {state.canStage ? 'Automatically check for updates and prepare them for the next restart' : 'Automatically check for updates'}
              </label>
            )}
          </section>
        </div>
      </div>
      <footer className="about-help">
        <p>{ABOUT_TEXT.help}</p>
        <button type="button" className="panel-button" onClick={() => requestHelpSheet('diagnostics')}>Export diagnostics…</button>
        <button type="button" className="panel-button" onClick={() => requestHelpSheet('feedback')}>Send feedback</button>
      </footer>
    </div>
  );
}
