import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { RETENTION_MODES, type RetentionMode } from '@app/specs/capture-db.spec';
import { PURGE_LOG_LIMIT, PURGE_LOG_NOTE, RETENTION_LABELS, RETENTION_REFUSAL_MESSAGES, RETENTION_VALUE_BOUNDS, USAGE_NOTE, purgesNothing, type PurgeLogEntry, type RetentionPreviewAnswer, type UsageAnswer } from '@app/specs/retention.spec';
import { PROJECT_SETTINGS_TEXT } from '@app/specs/projects.spec';
import { useStoredForm } from '../../hooks/useDraft';
import { ipc } from '../../ipc';
import {
  UNSAVED_POLICY_PREVIEW,
  compactText,
  previewText,
  purgeLogText,
  purgeNowText,
  retentionFormChanged,
  retentionFormOf,
  retentionFromForm,
  retentionNote,
  samePolicy,
  usageRows,
  usageSummary,
  type KeptChange,
  type RetentionForm,
} from '../../projects-view';
import { notifyProjectsChanged } from './projects-sheet';
import { WaitButton } from '../WaitButton';
import '../../projects.css';

// A project's retention and disk usage, Settings' "What to keep" (acceptance `retention.feature.md`, The
// project view), in two rows: the policy (a menu with N, bounded, and Save), and the disk usage in a
// line, whose "Purge and compact…" opens the rest: the preview of what "Purge now" would remove, Purge now
// (main asks first, with that plan; both follow the saved policy, so while the form shows another one the
// preview says so and Purge now waits for Save), the measured figures and the honest note on the database
// file, Compact database (main asks first) and the purge log. Outcomes go to the sheet's polite status
// line (`say`). Everything is React text; no inline styles.

/** Default N when a mode is chosen with none typed yet. */
const DEFAULT_VALUE: Readonly<Record<Exclude<RetentionMode, 'forever'>, string>> = { versions: '10', days: '90' };
const VALUE_LABELS: Readonly<Record<Exclude<RetentionMode, 'forever'>, string>> = { versions: 'Versions to keep', days: 'Days to keep' };

export function Retention({
  projectId,
  retention,
  refreshKey,
  busy,
  say,
  onChanged,
}: {
  readonly projectId: string;
  readonly retention: { readonly mode: RetentionMode; readonly value: number | null };
  /**
   * Changes when the project was read again (a run captured, a page was added, `onChanged` after Save
   * or Purge now): the figures are read again.
   */
  readonly refreshKey: unknown;
  /** A capture run is under way (Purge now and Compact wait). */
  readonly busy: boolean;
  readonly say: (text: string) => void;
  /** Shows what main kept, and reads the project again (and so changes `refreshKey`, also when that read fails). */
  readonly onChanged: (kept?: KeptChange) => void;
}) {
  const id = useId();
  // The form shows the saved policy, as main answers it, and follows it until another one is typed.
  const policyKey = `${retention.mode} ${retention.value ?? ''}`;
  const { form, edit, save: keep } = useStoredForm<RetentionForm>(retentionFormOf(retention), policyKey, (now) => !retentionFormChanged(now, retention));
  const [read, setRead] = useState<RetentionPreviewAnswer | null | undefined>(undefined);
  // Only of the saved policy: one made for another says what this one would not remove.
  const preview = read?.status === 'ok' && !samePolicy(read.policy, retention) ? undefined : read;
  const [usage, setUsage] = useState<UsageAnswer | null | undefined>(undefined);
  const [entries, setEntries] = useState<PurgeLogEntry[] | null | undefined>(undefined);
  const [compacted, setCompacted] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState(false);
  /** Which policy is stored is not known until main answers. */
  const [saving, setSaving] = useState(false);
  const [generation, setGeneration] = useState(0);
  const refresh = useCallback(() => setGeneration((n) => n + 1), []);

  useEffect(() => {
    let live = true;
    void Promise.all([
      ipc.projects.retentionPreview.query({ projectId }).catch(() => null),
      ipc.projects.usage.query({ projectId }).catch(() => null),
      ipc.projects.purgeLog.query({ projectId }).catch(() => null),
    ]).then(([nextPreview, nextUsage, log]) => {
      if (!live) return;
      setRead(nextPreview);
      setUsage(nextUsage);
      setEntries(log === null || log.unread ? null : log.entries);
    });
    return () => {
      live = false;
    };
  }, [projectId, refreshKey, generation]);

  const choose = (mode: RetentionMode) => edit((current) => ({ mode, value: mode !== 'forever' && current.value.trim() === '' ? DEFAULT_VALUE[mode] : current.value }));
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = retentionFromForm(form);
    if ('problem' in parsed) return say(parsed.problem);
    const kept = keep();
    setSaving(true);
    const answer = await ipc.projects.setRetention.mutate({ projectId, policy: parsed.policy }).catch(() => null);
    setSaving(false);
    kept(answer?.status === 'ok' ? retentionFormOf(parsed.policy) : null);
    say(answer === null ? 'The policy could not be saved. Try again.' : answer.status === 'ok' ? 'Retention saved.' : RETENTION_REFUSAL_MESSAGES[answer.reason]);
    // The project is read again, and with it (`refreshKey`) these figures: once.
    onChanged(answer?.status === 'ok' ? { project: { retention: parsed.policy } } : undefined);
  };
  /** Runs `run` with the buttons waiting and says its outcome; then `reread` (if any) reads the figures again. */
  const act = async (run: () => Promise<string>, reread?: () => void) => {
    setWorking(true);
    try {
      say(await run());
    } finally {
      setWorking(false);
      reread?.();
    }
  };
  const purge = () =>
    act(async () => {
      const text = purgeNowText(await ipc.projects.purgeNow.mutate({ projectId }).catch(() => null));
      // The Changes panel reads its history and screenshots again; the project is read again, and
      // with it (`refreshKey`) these figures.
      notifyProjectsChanged();
      onChanged();
      return text;
    });
  const compact = () =>
    act(async () => {
      const text = compactText(await ipc.projects.compact.mutate().catch(() => null));
      setCompacted(text);
      return text;
    }, refresh);

  const bounded = form.mode === 'forever' ? null : RETENTION_VALUE_BOUNDS[form.mode];
  const unsaved = retentionFormChanged(form, retention);
  // API readings (Phase 12 Task 4) count: an API-only plan enables Purge now.
  const nothing = preview?.status === 'ok' && purgesNothing(preview.counts);
  const rows = usage?.status === 'ok' ? usageRows(usage.usage) : null;

  return (
    <section className="projects-section" data-testid="projects-retention" aria-labelledby={`${id}-title`}>
      <h3 className="projects-section-title" id={`${id}-title`}>
        {PROJECT_SETTINGS_TEXT.keepTitle}
      </h3>
      <ul className="row-card">
        <li className="row-card-row">
          <div className="row-card-text">
            <label className="row-card-label" htmlFor={`${id}-mode`}>
              {PROJECT_SETTINGS_TEXT.keepLabel}
            </label>
            <span className="row-card-help" id={`${id}-rule`} data-testid="retention-rule">
              {retentionNote(form)}
            </span>
          </div>
          {/* noValidate: the app's own message says what to fix (`retentionFromForm`). */}
          <form className="project-settings-control" data-testid="retention-policy" noValidate onSubmit={(event) => void save(event)}>
            <select id={`${id}-mode`} className="projects-select" data-testid="retention-mode" aria-describedby={`${id}-rule`} value={form.mode} onChange={(event) => choose(event.target.value as RetentionMode)}>
              {RETENTION_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {RETENTION_LABELS[mode]}
                </option>
              ))}
            </select>
            {bounded !== null && form.mode !== 'forever' ? (
              <input
                className="projects-input retention-value"
                data-testid="retention-value"
                type="number"
                inputMode="numeric"
                aria-label={VALUE_LABELS[form.mode]}
                title={VALUE_LABELS[form.mode]}
                min={bounded.min}
                max={bounded.max}
                step={1}
                required
                value={form.value}
                onChange={(event) => edit((current) => ({ ...current, value: event.target.value }))}
              />
            ) : null}
            <WaitButton type="submit" className="projects-small-button" data-testid="retention-save" waiting={saving || !unsaved}>
              Save
            </WaitButton>
          </form>
        </li>
        <li className="row-card-row">
          <div className="row-card-text">
            <span className="row-card-label">{PROJECT_SETTINGS_TEXT.usageLabel}</span>
            <span className="row-card-help" data-testid="retention-usage-summary">
              {usage === undefined ? 'Reading…' : usage?.status === 'ok' ? usageSummary(usage.usage) : 'Usage could not be read.'}
            </span>
          </div>
          <button type="button" className="projects-small-button" data-testid="retention-open" aria-expanded={open} aria-controls={open ? `${id}-more` : undefined} onClick={() => setOpen(!open)}>
            {PROJECT_SETTINGS_TEXT.usageOpen}
          </button>
          {open ? (
            <div className="retention-more" id={`${id}-more`}>
              <div className="retention-purge-row">
                <p className="retention-preview" data-testid="retention-preview" data-stale={unsaved ? 'true' : undefined}>
                  {unsaved ? UNSAVED_POLICY_PREVIEW : preview === undefined ? 'Reading…' : previewText(preview)}
                </p>
                <WaitButton type="button" className="projects-small-button projects-danger" data-testid="retention-purge" waiting={busy || working || saving || unsaved || nothing || preview?.status !== 'ok'} onClick={() => void purge()}>
                  Purge now…
                </WaitButton>
              </div>
              <h4 className="retention-subtitle">Disk usage</h4>
              {rows === null ? (
                <p className="projects-empty" data-testid="retention-usage-unread">
                  {usage === undefined ? 'Reading…' : 'Usage could not be read.'}
                </p>
              ) : (
                <dl className="retention-usage" data-testid="retention-usage">
                  {rows.map((row) => (
                    <div key={row.id} className="retention-usage-row" data-testid="retention-usage-row" data-row={row.id}>
                      <dt>{row.label}</dt>
                      <dd>{row.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              <p className="projects-note" data-testid="retention-usage-note">
                {USAGE_NOTE}
              </p>
              <div className="retention-compact-row">
                <WaitButton type="button" className="projects-small-button" data-testid="retention-compact" waiting={busy || working} onClick={() => void compact()}>
                  Compact database…
                </WaitButton>
                {compacted !== null ? (
                  <span className="projects-note" data-testid="retention-compacted">
                    {compacted}
                  </span>
                ) : null}
              </div>
              <h4 className="retention-subtitle">Purge log</h4>
              {!entries || entries.length === 0 ? (
                <p className="projects-empty" data-testid="retention-log-empty">
                  {entries === undefined ? 'Reading…' : entries === null ? 'The purge log could not be read.' : 'No purges yet.'}
                </p>
              ) : (
                <ol className="retention-log" data-testid="retention-log">
                  {entries.map((entry) => {
                    const text = purgeLogText(entry);
                    return (
                      <li key={entry.id} className="retention-log-entry" data-testid="retention-log-entry" data-reason={entry.reason}>
                        <span className="retention-log-when">{text.when}</span>
                        <span className="retention-log-reason">{text.reason}</span>
                        <span className="retention-log-what" data-testid="retention-log-what">
                          {text.what}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
              {entries && entries.length >= PURGE_LOG_LIMIT ? (
                <p className="projects-note" data-testid="retention-log-limit">
                  {PURGE_LOG_NOTE}
                </p>
              ) : null}
            </div>
          ) : null}
        </li>
      </ul>
    </section>
  );
}
