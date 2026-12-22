import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { CADENCE_TEXT, CAPTURE_SCHEDULE_NOTE } from '@app/specs/capture-schedule.spec';
import { PROJECT_SETTINGS_TEXT, SITE_INPUT_MAX_CHARS, type ProjectCompetitor, type ProjectSummary, type SetSiteAnswer } from '@app/specs/projects.spec';
import { useDraft, useStoredForm } from '../../hooks/useDraft';
import { CloseIcon } from '../../icons';
import { projectsActions } from '../../ipc';
import {
  CADENCE_OPTIONS,
  addCompetitorText,
  cadenceOf,
  cadenceText,
  competitorFromInput,
  competitorRoom,
  rankCheckShown,
  refusalText,
  removeCompetitorText,
  settingsAvailable,
  showAutoCaptureSwitch,
  siteFormChanged,
  siteFormOf,
  siteFromForm,
  siteText,
  type KeptChange,
  type SiteForm,
} from '../../projects-view';
import { WaitButton } from '../WaitButton';
import '../../projects.css';

// A project's Settings view (Phase 10 Task 7; acceptance `projects.feature.md`, The sheet): rows with a
// label and its help left and the control right, in three groups. Who to track: its site (a domain or
// address), "Include subdomains" and its competitors (plan Decision 7); the chrome reads what is typed as
// main does (`normalizeSiteDomain`) and says a refusal before sending; main reads it again and is the
// authority. What to keep: `Retention.tsx`. Then Delete project… (main asks first). Unfiled has no site or
// competitors and is not deleted, so it has only What to keep. Domains are React text in a `<bdi>`; no
// inline styles (strict CSP). The cadence row (Task 8: a due notice only; main asks the rank run
// disclosure before one is first set) shows only when `rankCheckShown()` (`RANK_CHECK_AVAILABLE`, legal
// gate L1: not until the owner's note; main refuses `setCadence` `unavailable` meanwhile), its "Start
// automatically" switch only when automatic starts are offered (`AUTO_CAPTURE_AVAILABLE`, never in this
// phase).

function Text({ value, className, testId }: { readonly value: string; readonly className?: string; readonly testId?: string }) {
  return (
    <bdi className={className ?? 'projects-text'} dir="auto" data-testid={testId}>
      {value}
    </bdi>
  );
}

function SiteRows({ project, onChanged, say }: { readonly project: ProjectSummary; readonly onChanged: (kept?: KeptChange) => void; readonly say: (text: string) => void }) {
  const id = useId();
  // The form shows the stored site, and follows it (a save elsewhere) until a domain is typed.
  const { form, edit, save: keep } = useStoredForm<SiteForm>(siteFormOf(project.site), project.site?.domain ?? '', (now, stored) => now.domain.trim() === stored.domain);
  const [saving, setSaving] = useState(false);
  // With a site the switch shows, and saves, the stored value; with none it goes with the domain.
  const subdomains = project.site?.subdomains ?? form.subdomains;
  const current = { domain: form.domain, subdomains };
  const send = async (domain: string | null, withSubdomains: boolean): Promise<SetSiteAnswer | null> => {
    setSaving(true);
    try {
      const answer = await projectsActions.setSite(project.id, domain, withSubdomains);
      say(siteText(answer));
      if (answer?.status === 'ok') onChanged({ project: { site: answer.site } });
      return answer;
    } finally {
      setSaving(false);
    }
  };
  /** Saves the site as typed (`null`: clears it) and shows what main kept, unless more was typed meanwhile. */
  const saveSite = async (domain: string | null) => {
    const kept = keep();
    const answer = await send(domain, subdomains);
    kept(answer?.status === 'ok' ? siteFormOf(answer.site) : null);
  };
  const switchSubdomains = () => {
    if (saving) return;
    // Only the switch is saved: a domain being typed stays as it is.
    if (project.site !== null) void send(project.site.domain, !subdomains);
    else edit((now) => ({ ...now, subdomains: !subdomains }));
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    const parsed = siteFromForm(current);
    if ('problem' in parsed) return say(parsed.problem);
    void saveSite(parsed.site.domain);
  };
  return (
    <>
      <li className="row-card-row">
        <div className="row-card-text">
          <label className="row-card-label" htmlFor={`${id}-input`}>
            {PROJECT_SETTINGS_TEXT.siteLabel}
          </label>
          <span className="row-card-help" id={`${id}-note`}>
            {PROJECT_SETTINGS_TEXT.siteNote}
          </span>
        </div>
        <form className="project-settings-control" onSubmit={save}>
          <input
            id={`${id}-input`}
            className="projects-input"
            data-testid="projects-site-input"
            type="text"
            inputMode="url"
            spellCheck={false}
            autoComplete="off"
            placeholder="example.com"
            maxLength={SITE_INPUT_MAX_CHARS}
            aria-describedby={`${id}-note`}
            value={form.domain}
            onChange={(event) => edit((now) => ({ ...now, domain: event.target.value }))}
          />
          <WaitButton type="submit" className="projects-small-button" data-testid="projects-site-save" waiting={saving || !siteFormChanged(current, project.site)}>
            Save
          </WaitButton>
          {project.site !== null ? (
            <WaitButton type="button" className="projects-small-button" data-testid="projects-site-clear" waiting={saving} onClick={() => void saveSite(null)}>
              Clear
            </WaitButton>
          ) : null}
        </form>
      </li>
      <li className="row-card-row">
        <div className="row-card-text">
          <span className="row-card-label" id={`${id}-subdomains`}>
            {PROJECT_SETTINGS_TEXT.subdomains}
          </span>
          <span className="row-card-help" id={`${id}-subdomains-note`}>
            {PROJECT_SETTINGS_TEXT.subdomainsNote}
          </span>
        </div>
        <button
          type="button"
          role="switch"
          className="settings-switch"
          data-testid="projects-site-subdomains"
          aria-checked={subdomains}
          aria-labelledby={`${id}-subdomains`}
          aria-describedby={`${id}-subdomains-note`}
          aria-disabled={saving ? 'true' : undefined}
          onClick={switchSubdomains}
        >
          <span className="settings-switch-knob" aria-hidden="true" />
        </button>
      </li>
    </>
  );
}

function CompetitorsRow({ projectId, competitors, onChanged, say }: { readonly projectId: string; readonly competitors: readonly ProjectCompetitor[]; readonly onChanged: (kept?: KeptChange) => void; readonly say: (text: string) => void }) {
  const id = useId();
  const { value: input, edit: setInput, set: resetInput, sent } = useDraft('');
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const room = competitorRoom(competitors.length);
  const add = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = competitorFromInput(input);
    if ('problem' in parsed) return say(parsed.problem);
    const untouched = sent();
    setBusy(true);
    try {
      const answer = await projectsActions.addCompetitor(projectId, parsed.domain);
      say(addCompetitorText(answer, competitors));
      if (answer?.status === 'added' && untouched()) resetInput('');
      onChanged(answer?.status === 'added' ? { competitors: [...competitors.filter((entry) => entry.id !== answer.competitor.id), answer.competitor] } : undefined);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (competitor: ProjectCompetitor) => {
    // One remove at a time: Remove waits until main answered.
    setRemoving(true);
    try {
      const answer = await projectsActions.removeCompetitor(projectId, competitor.id);
      say(removeCompetitorText(answer));
      onChanged(answer?.status === 'ok' ? { competitors: competitors.filter((entry) => entry.id !== competitor.id) } : undefined);
    } finally {
      setRemoving(false);
    }
  };
  return (
    <li className="row-card-row">
      <div className="row-card-text">
        <span className="row-card-label">
          {PROJECT_SETTINGS_TEXT.competitorsTitle}{' '}
          <span className="projects-count" data-testid="projects-competitor-count">
            {room.text}
          </span>
        </span>
        <span className="row-card-help" id={`${id}-note`}>
          {PROJECT_SETTINGS_TEXT.competitorsNote}
        </span>
      </div>
      <form className="project-settings-control" onSubmit={(event) => void add(event)}>
        <input
          className="projects-input"
          data-testid="projects-competitor-input"
          type="text"
          inputMode="url"
          spellCheck={false}
          autoComplete="off"
          placeholder="competitor.com"
          aria-label={PROJECT_SETTINGS_TEXT.competitorLabel}
          aria-describedby={`${id}-note`}
          maxLength={SITE_INPUT_MAX_CHARS}
          value={input}
          onChange={(event) => setInput(event.target.value)}
        />
        <WaitButton type="submit" className="projects-small-button" data-testid="projects-competitor-add" aria-label="Add competitor" waiting={busy || !room.canAdd}>
          Add
        </WaitButton>
      </form>
      {competitors.length > 0 ? (
        <ul className="projects-entries project-settings-competitors" data-testid="projects-competitors" aria-label={PROJECT_SETTINGS_TEXT.competitorsTitle}>
          {competitors.map((competitor) => (
            <li key={competitor.id} className="projects-entry" data-testid="projects-competitor" data-domain={competitor.domain}>
              <Text value={competitor.domain} className="projects-entry-label" />
              <WaitButton type="button" className="projects-icon-button" data-testid="projects-competitor-remove" aria-label={`Remove competitor ${competitor.domain}`} title="Remove" waiting={removing} onClick={() => void remove(competitor)}>
                <CloseIcon />
              </WaitButton>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function CadenceRow({ project, onChanged, say }: { readonly project: ProjectSummary; readonly onChanged: (kept?: KeptChange) => void; readonly say: (text: string) => void }) {
  const id = useId();
  const [saving, setSaving] = useState(false);
  const choose = async (value: string) => {
    const cadence = cadenceOf(value);
    if (saving || cadence === null || cadence === project.cadence) return;
    setSaving(true);
    try {
      // Main may ask the disclosure first; Cancel changes nothing, and the menu shows the stored cadence again.
      const answer = await projectsActions.setCadence(project.id, cadence);
      say(cadenceText(answer));
      onChanged(answer?.status === 'ok' ? { project: { cadence } } : undefined);
    } finally {
      setSaving(false);
    }
  };
  const setAuto = async (on: boolean) => {
    if (saving || project.cadence === 'off') return;
    setSaving(true);
    try {
      const answer = await projectsActions.setAutoCapture(project.id, on);
      say(refusalText(answer) ?? CADENCE_TEXT.saved);
      onChanged(answer?.status === 'ok' ? { project: { autoCapture: on } } : undefined);
    } finally {
      setSaving(false);
    }
  };
  return (
    <li className="row-card-row">
      <div className="row-card-text">
        <label className="row-card-label" htmlFor={`${id}-cadence`}>
          {CADENCE_TEXT.label}
        </label>
        <span className="row-card-help" id={`${id}-note`} data-testid="projects-cadence-note">
          {CAPTURE_SCHEDULE_NOTE}
        </span>
      </div>
      <div className="project-settings-control">
        <select id={`${id}-cadence`} className="projects-select" data-testid="projects-cadence" aria-describedby={`${id}-note`} value={project.cadence} aria-disabled={saving || undefined} onChange={(event) => void choose(event.target.value)}>
          {CADENCE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        {showAutoCaptureSwitch() ? (
          <label className="projects-check">
            <input type="checkbox" data-testid="projects-auto-capture" checked={project.autoCapture} aria-disabled={saving || project.cadence === 'off' || undefined} onChange={(event) => void setAuto(event.target.checked)} />
            <span>{CADENCE_TEXT.auto}</span>
          </label>
        ) : null}
      </div>
    </li>
  );
}

export function ProjectSettings({
  project,
  competitors,
  keep,
  deleteDisabled,
  onDelete,
  onChanged,
  say,
}: {
  readonly project: ProjectSummary;
  readonly competitors: readonly ProjectCompetitor[];
  /** What to keep (`Retention.tsx`): every project has it, Unfiled too. */
  readonly keep: ReactNode;
  /** This project's run is under way: it is not deleted meanwhile. */
  readonly deleteDisabled: boolean;
  readonly onDelete: () => void;
  /** Shows what main kept, and reads the project again (and the Changes panel's picker with it). */
  readonly onChanged: (kept?: KeptChange) => void;
  /** Says a line in the sheet's status. */
  readonly say: (text: string) => void;
}) {
  const id = useId();
  const own = settingsAvailable(project);
  return (
    <section className="project-settings" data-testid="projects-settings" aria-label="Settings">
      {own ? (
        <section className="projects-section" aria-labelledby={`${id}-track`}>
          <h3 className="projects-section-title" id={`${id}-track`}>
            {PROJECT_SETTINGS_TEXT.trackTitle}
          </h3>
          <ul className="row-card">
            <SiteRows project={project} onChanged={onChanged} say={say} />
            <CompetitorsRow projectId={project.id} competitors={competitors} onChanged={onChanged} say={say} />
            {rankCheckShown() ? <CadenceRow project={project} onChanged={onChanged} say={say} /> : null}
          </ul>
        </section>
      ) : (
        <p className="projects-empty" data-testid="projects-settings-unfiled">
          {PROJECT_SETTINGS_TEXT.unfiled}
        </p>
      )}
      {keep}
      {own ? (
        <ul className="row-card">
          <li className="row-card-row">
            <div className="row-card-text">
              <span className="row-card-label">{PROJECT_SETTINGS_TEXT.deleteLabel}</span>
              <span className="row-card-help" id={`${id}-delete`}>
                <Text value={PROJECT_SETTINGS_TEXT.deleteNote.replace('{name}', () => project.name)} />
              </span>
            </div>
            <WaitButton type="button" className="projects-small-button projects-danger" data-testid="projects-delete" aria-describedby={`${id}-delete`} waiting={deleteDisabled} onClick={onDelete}>
              Delete project…
            </WaitButton>
          </li>
        </ul>
      ) : null}
    </section>
  );
}
