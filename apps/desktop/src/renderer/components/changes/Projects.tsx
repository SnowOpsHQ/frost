import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type RefObject } from 'react';
import type { TabState } from '@app/specs/browser.spec';
import { PROJECT_NAME_MAX_CHARS, UNFILED_PROJECT_ID } from '@app/specs/capture-db.spec';
import {
  DEFAULT_PROJECT_SORT,
  DELETED_NOT_PURGED,
  DUE_TEXT,
  PROJECTS_TITLE,
  PROJECTS_UNREAD_TEXT,
  PROJECT_VIEWS,
  PROJECT_VIEW_LABELS,
  RUN_TARGET_OUTCOME_LABELS,
  type ProjectDetail,
  type ProjectSort,
  type ProjectSummary,
  type ProjectViewId,
  type RunState,
} from '@app/specs/projects.spec';
import { isWebUrl } from '@app/specs/web-url.spec';
import { focusHeld } from '../../focus-held';
import { useDraft } from '../../hooks/useDraft';
import { EscLayers, closeTopLayer, useEscLayer, type EscLayer } from '../../hooks/useEscLayer';
import { useKeptFocus } from '../../hooks/useKeptFocus';
import { ChevronIcon, CloseIcon, PencilIcon, PlusIcon } from '../../icons';
import { actions, ipc, projectsActions } from '../../ipc';
import { registerPaletteActions } from '../../palette/registry';
import { projectsPaletteSources, retentionPaletteSources } from '../../projects-palette';
import {
  PROJECT_SORT_OPTIONS,
  addPageText,
  blockedRunNote,
  runChangesText,
  dueLabel,
  favoriteButton,
  favoriteText,
  listedProjects,
  projectCountsText,
  projectSortOf,
  rankCheckShown,
  refusalText,
  runActive,
  runProgressText,
  withKept,
  type KeptChange,
} from '../../projects-view';
import { tablistFocusTarget } from '../../tablist-keys';
// The project tabs and stars use these styles before the reports load.
import '../../rankings.css';
import { projectCheckActions } from './project-checks';
import { ProjectOverview } from './ProjectOverview';
import { ProjectSettings } from './ProjectSettings';
import { lastOpenedProject, notifyProjectsChanged, openProjects, setLastOpenedProject, useProjectsRequest } from './projects-sheet';
import { Retention } from './Retention';
import { projectWritten, sayOfProject, useProjectWritten, useSaidOfProject, useWriting } from './project-writes';
import { SiteCrawlButton } from '../crawl/SiteCrawlButton';
import { WaitButton } from '../WaitButton';
import '../../projects.css';

// The Projects sheet (acceptance `projects.feature.md`, The sheet): over the page column like
// History, it lists the projects (Unfiled first, each with how much it holds) with star, sort (view
// state, not kept), create and inline rename, and shows one project in one of its views
// (`PROJECT_VIEWS`, a tablist under its name): Overview (`ProjectOverview.tsx`), Rankings
// (`Rankings.tsx`), Compare (`Compare.tsx`) and Settings (`ProjectSettings.tsx`: site, competitors,
// `Retention.tsx` and Delete project…, which main asks about first). A run's progress and Cancel show
// above whichever view is shown, with a blocked run's note. While a run is under way the sheet shrinks to
// a band (`data-running`), so the run's tab is shown (a viewport screenshot captures what is on screen).
// "Due" in the list shows only when `rankCheckShown()` (`RANK_CHECK_AVAILABLE`, legal gate L1: not until
// the owner's note). Everything from the user or a page is React text in a `<bdi>`; no inline styles
// (strict CSP).

// The palette's Projects and retention actions (`projects-palette.ts`), once per module instance.
const unregisterPaletteActions = registerPaletteActions(
  ...projectCheckActions,
  ...projectsPaletteSources({
    open: (request) => openProjects(request),
    lastProject: lastOpenedProject,
    startRun: (projectId, scope) => ipc.projects.startRun.mutate({ projectId, screenshot: false, ...(scope === undefined ? {} : { scope }) }).catch(() => null),
  }),
  ...retentionPaletteSources({
    open: (request) => openProjects(request),
    lastProject: lastOpenedProject,
    purgeNow: (projectId) => ipc.projects.purgeNow.mutate({ projectId }).catch(() => null),
    compact: () => ipc.projects.compact.mutate().catch(() => null),
  }),
);
import.meta.hot?.dispose(unregisterPaletteActions);

/** How long the run-state poll rests after a failed poll. */
const POLL_RETRY_MS = 1_000;

/** The run's state, long-polled while the sheet is open (`projects.runState`). */
function useRunState(): RunState | null {
  const [state, setState] = useState<RunState | null>(null);
  useEffect(() => {
    let live = true;
    let since = 0;
    void (async () => {
      while (live) {
        try {
          const next = await ipc.projects.runState.query({ sinceVersion: since });
          if (!live) break;
          since = next.version;
          setState(next);
        } catch {
          await new Promise((resolve) => setTimeout(resolve, POLL_RETRY_MS));
        }
      }
    })();
    return () => {
      live = false;
    };
  }, []);
  return state;
}

function Text({ value, className, testId }: { readonly value: string; readonly className?: string; readonly testId?: string }) {
  return (
    <bdi className={className ?? 'projects-text'} dir="auto" data-testid={testId}>
      {value}
    </bdi>
  );
}

// ---- The project list ----------------------------------------------------------------------------

/** frost's own star: a five-pointed outline, filled by CSS when pressed. */
function StarIcon() {
  return (
    <svg className="icon projects-star-icon" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z" />
    </svg>
  );
}

function ProjectItem({
  project,
  selected,
  addUrl,
  onSelect,
  onRename,
  onAddHere,
  onFavorite,
}: {
  readonly project: ProjectSummary;
  readonly selected: boolean;
  readonly addUrl: string | null;
  readonly onSelect: () => void;
  readonly onRename: (name: string) => Promise<boolean>;
  readonly onAddHere: () => void;
  readonly onFavorite: (favorite: boolean) => void;
}) {
  const star = favoriteButton(project);
  const due = rankCheckShown() ? dueLabel(project) : null;
  const dueId = useId();
  const [renaming, setRenaming] = useState(false);
  const [saving, whileSaving] = useWriting(project.id, 'name');
  const { value: name, edit: setName, set: showName, sent: sentName } = useDraft(project.name);
  /** Whether the open form was left alone since it opened. */
  const unedited = useRef<() => boolean>(() => false);
  const renameButton = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  /** The form closes: focus goes back to Rename. */
  const refocus = useRef(false);
  const open = () => {
    setName(project.name);
    unedited.current = sentName();
    setRenaming(true);
  };
  // Not edited: it shows the name as it is stored now, before Save is free again.
  useLayoutEffect(() => {
    if (unedited.current()) showName(project.name);
  }, [project.name, showName]);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const sent = form.current;
    const untouched = sentName();
    // Closed (and maybe opened again) or typed on meanwhile: what is open now stays.
    if (!(await whileSaving(() => onRename(name))) || form.current !== sent || !untouched()) return;
    refocus.current = sent?.contains(document.activeElement) === true;
    setRenaming(false);
  };
  const cancel = () => {
    refocus.current = true;
    setRenaming(false);
  };
  useEscLayer(form, renaming, cancel);
  useEffect(() => {
    if (renaming || !refocus.current) return;
    refocus.current = false;
    renameButton.current?.focus();
  }, [renaming]);
  return (
    <li className="projects-item" data-testid="projects-item" data-project={project.id} data-selected={selected} data-unfiled={project.unfiled} data-favorite={project.favorite}>
      {/* Unfiled is always first, so it has no star: an empty space keeps the names aligned. */}
      {project.unfiled ? (
        <span className="projects-star-space" aria-hidden="true" />
      ) : (
        <button type="button" className="projects-icon-button projects-star" data-testid="projects-star" aria-pressed={star.pressed} aria-label={star.label} title={star.pressed ? 'Remove from favorites' : 'Add to favorites'} onClick={() => onFavorite(star.next)}>
          <StarIcon />
        </button>
      )}
      {renaming ? (
        <form ref={form} className="projects-rename" onSubmit={(event) => void save(event)}>
          <input
            className="projects-input"
            data-testid="projects-rename-input"
            aria-label={`New name for ${project.name}`}
            maxLength={PROJECT_NAME_MAX_CHARS}
            value={name}
            autoFocus
            onChange={(event) => setName(event.target.value)}
          />
          <WaitButton type="submit" className="projects-small-button" data-testid="projects-rename-save" waiting={saving}>
            Save
          </WaitButton>
        </form>
      ) : (
        <button type="button" className="projects-item-open" data-testid="projects-item-open" aria-current={selected ? 'true' : undefined} aria-describedby={due !== null ? dueId : undefined} onClick={onSelect}>
          <span className="projects-item-text">
            <Text value={project.name} className="projects-item-name" />
            <span className="projects-item-count" data-testid="projects-item-count">
              {projectCountsText(project)}
            </span>
          </span>
          {due !== null ? (
            <span className="projects-due" data-testid="projects-due" title={DUE_TEXT.note}>
              {due}
            </span>
          ) : null}
        </button>
      )}
      {due !== null ? (
        <span id={dueId} hidden>
          {DUE_TEXT.note}
        </span>
      ) : null}
      {!project.unfiled && !renaming ? (
        <button ref={renameButton} type="button" className="projects-icon-button" data-testid="projects-rename" aria-label={`Rename ${project.name}`} title="Rename" onClick={open}>
          <PencilIcon />
        </button>
      ) : null}
      {addUrl !== null ? (
        <button key={addUrl} type="button" className="projects-small-button projects-add-here" data-testid="projects-add-here" aria-label={`Add this page to ${project.name}`} onClick={onAddHere}>
          Add here
        </button>
      ) : null}
    </li>
  );
}

// ---- One project ---------------------------------------------------------------------------------

function RunProgress({ run, onCancel }: { readonly run: RunState; readonly onCancel: () => void }) {
  const active = runActive(run.state);
  const blocked = blockedRunNote(run);
  return (
    <section className="projects-run" data-testid="projects-run" data-state={run.state} aria-label="Capture run">
      <div className="projects-run-head">
        <p className="projects-run-progress" data-testid="projects-run-progress" role="status" aria-live="polite">
          {runProgressText(run)}
        </p>
        {active ? (
          <button key={run.runId} type="button" className="projects-small-button" data-testid="projects-run-cancel" onClick={onCancel}>
            Cancel
          </button>
        ) : null}
      </div>
      <ol className="projects-run-targets">
        {run.targets.map((target, index) => (
          <li key={index} className="projects-run-target" data-testid="projects-run-target" data-kind={target.kind} data-outcome={target.outcome} data-screenshot={target.screenshot ?? ''}>
            <Text value={target.label} className="projects-entry-label" />
            <span className="projects-run-outcome">
              {RUN_TARGET_OUTCOME_LABELS[target.outcome]}
              {target.outcome === 'captured' ? ` · ${runChangesText(target)}` : ''}
              {target.screenshot === 'saved' ? ' · screenshot' : target.screenshot === 'failed' ? ' · no screenshot' : ''}
            </span>
          </li>
        ))}
      </ol>
      {blocked !== null ? (
        <div className="projects-run-blocked" data-testid="projects-run-blocked" role="alert">
          <p className="projects-run-blocked-reason">{blocked.reason}</p>
          <p className="projects-note">{blocked.note}</p>
        </div>
      ) : null}
    </section>
  );
}

/** The project's views as a tablist: real buttons, the selected one in the tab order, arrows move between them. */
function ViewSwitch({ view, panelId, onView }: { readonly view: ProjectViewId; readonly panelId: string; readonly onView: (view: ProjectViewId) => void }) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  // The new view can be taller than the old one. After it mounts, leave room
  // for its first controls below the tab, without moving a reader on refresh.
  useLayoutEffect(() => {
    const active = buttons.current[PROJECT_VIEWS.indexOf(view)];
    if (active === document.activeElement) active?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [view]);
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const target = tablistFocusTarget(event.key, index, PROJECT_VIEWS.length);
    if (target === null) return;
    event.preventDefault();
    onView(PROJECT_VIEWS[target]!);
    buttons.current[target]?.focus();
  };
  return (
    <div className="projects-views" role="tablist" aria-label="Project views" data-testid="projects-views">
      {PROJECT_VIEWS.map((id, index) => (
        <button
          key={id}
          ref={(element) => {
            buttons.current[index] = element;
          }}
          type="button"
          role="tab"
          id={`${panelId}-${id}`}
          className="projects-view-tab"
          data-testid={`projects-view-${id}`}
          aria-selected={view === id}
          aria-controls={panelId}
          tabIndex={view === id ? 0 : -1}
          onClick={() => onView(id)}
          onKeyDown={(event) => onKeyDown(event, index)}
        >
          {PROJECT_VIEW_LABELS[id]}
        </button>
      ))}
    </div>
  );
}

type Reports = typeof import('./project-reports') | 'failed' | null;

function ProjectView({
  detail,
  reports,
  readKey,
  run,
  tab,
  view,
  onView,
  onChanged,
  onDeleted,
  onOpenUrl,
  say,
}: {
  readonly detail: NonNullable<ProjectDetail>;
  readonly reports: Reports;
  /** Changes with each read of the project that ended, read or not: the views read theirs again. */
  readonly readKey: unknown;
  readonly view: ProjectViewId;
  readonly onView: (view: ProjectViewId) => void;
  readonly run: RunState | null;
  readonly tab: TabState | undefined;
  /** Something changed: shows what main kept (if it said), and reads the project again. */
  readonly onChanged: (kept?: KeptChange) => void;
  readonly onDeleted: () => void;
  readonly onOpenUrl: (url: string) => void;
  readonly say: (text: string) => void;
}) {
  const { project, competitors } = detail;
  const projectId = project.id;
  const [screenshots, setScreenshots] = useState(false);
  const busy = run !== null && runActive(run.state);
  const mine = run !== null && run.projectId === projectId && run.state !== 'idle';
  const [deleting, whileDeleting] = useWriting(projectId, 'delete');
  const remove = () =>
    whileDeleting(async () => {
      const answer = await ipc.projects.remove.mutate({ projectId }).catch(() => null);
      if (answer?.status === 'deleted') {
        say(answer.purged === null ? DELETED_NOT_PURGED : `Project deleted, with ${answer.purged.captures} captures and ${answer.purged.screenshots} screenshots.`);
        onDeleted();
      } else say(refusalText(answer) ?? '');
    });
  const panelId = useId();
  const detailRef = useRef<HTMLDivElement>(null);
  const focusSettings = useRef(false);
  // The button in the Rankings notice goes straight to the site's domain.
  useEffect(() => {
    if (view !== 'settings' || !focusSettings.current) return;
    focusSettings.current = false;
    const target = detailRef.current?.querySelector<HTMLElement>('[data-testid="projects-site-input"]') ?? detailRef.current?.querySelector<HTMLElement>('[data-testid="projects-view-settings"]');
    target?.focus();
  }, [view]);
  const openSettings = () => {
    focusSettings.current = true;
    onView('settings');
  };
  const report = view === 'rankings' || view === 'compare';
  const views = reports === 'failed' ? null : reports;

  return (
    <div ref={detailRef} className="projects-detail" data-testid="projects-detail" data-project={projectId} data-view={view}>
      <header className="projects-detail-head">
        <h2 className="projects-detail-name" data-testid="projects-name">
          <Text value={project.name} />
        </h2>
        <SiteCrawlButton project={project} />
      </header>

      <ViewSwitch view={view} panelId={panelId} onView={onView} />

      {/* The run's progress and Cancel, above whichever view is shown. */}
      {mine && run ? <RunProgress run={run} onCancel={() => void ipc.projects.cancelRun.mutate().catch(() => false)} /> : null}

      <div className="projects-view-panel" id={panelId} role="tabpanel" aria-labelledby={`${panelId}-${view}`} data-testid="projects-view-panel">
        {report && reports === null ? (
          <p className="projects-empty" role="status">Opening {PROJECT_VIEW_LABELS[view]}…</p>
        ) : null}
        {report && reports === 'failed' ? (
          <p className="projects-empty" role="alert">{PROJECT_VIEW_LABELS[view]} couldn’t load. Restart frost to try again.</p>
        ) : null}
        {view === 'rankings' && views ? (
          <views.Rankings projectId={projectId} refreshKey={readKey} busy={busy} onOpenUrl={onOpenUrl} say={say} onChecked={onChanged} onOpenSettings={project.unfiled ? undefined : openSettings} />
        ) : null}
        {view === 'compare' && views ? <views.Compare projectId={projectId} refreshKey={readKey} /> : null}
        {view === 'settings' ? (
          <ProjectSettings
            project={project}
            competitors={competitors}
            onChanged={(kept) => {
              notifyProjectsChanged();
              onChanged(kept);
            }}
            say={say}
            keep={<Retention projectId={projectId} retention={project.retention} refreshKey={readKey} busy={busy} say={say} onChanged={onChanged} />}
            deleteDisabled={deleting || (mine && busy)}
            onDelete={() => void remove()}
          />
        ) : null}
        {view === 'overview' ? <ProjectOverview detail={detail} canAddCurrent={tab !== undefined && isWebUrl(tab.url)} busy={busy} capturing={mine && busy} screenshots={screenshots} onScreenshots={setScreenshots} onChanged={onChanged} onOpenUrl={onOpenUrl} say={say} /> : null}
      </div>
    </div>
  );
}

// ---- The sheet -----------------------------------------------------------------------------------

interface ProjectsProps {
  readonly tab: TabState | undefined;
  readonly onClose: () => void;
}

export function Projects(props: ProjectsProps) {
  const layers = useRef<EscLayer[]>([]);
  return (
    <EscLayers value={layers}>
      <ProjectsSheet {...props} layers={layers} />
    </EscLayers>
  );
}

function ProjectsSheet({ tab, onClose, layers }: ProjectsProps & { readonly layers: RefObject<EscLayer[]> }) {
  // Fetch the views alongside the project list. Only code arrives asynchronously.
  // Which project and tab to show always comes from the current sheet.
  const [reports, setReports] = useState<Reports>(null);
  useEffect(() => {
    let live = true;
    const show = (result: Reports) => {
      if (live) setReports(result);
    };
    void import('./project-reports').then(show, () => show('failed'));
    return () => { live = false; };
  }, []);
  const request = useProjectsRequest();
  const openingRequest = useRef(request?.seq);
  const run = useRunState();
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  // Unfiled is permanent and always first. Its read need not wait for the list.
  const remembered = lastOpenedProject();
  const initialChoice = request?.projectId ?? remembered;
  const [selected, setSelected] = useState<string | null>(initialChoice ?? UNFILED_PROJECT_ID);
  const listToggle = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLElement>(null);
  const listId = useId();
  // Changes names Unfiled explicitly even on a first visit. Offer creation there too.
  const [listOpen, setListOpen] = useState(() => request?.addUrl != null || (remembered === undefined && selected === UNFILED_PROJECT_ID && !request?.view));
  // Only in the compact sheet does choosing a project hide the control that had focus.
  const showProject = (id: string) => {
    setSelected(id);
    const toggle = listToggle.current;
    if (toggle?.getClientRects().length) {
      setListOpen(false);
      toggle.focus();
    }
  };
  /** The list's last read failed: `projects` is an earlier read's, or none. */
  const [listUnread, setListUnread] = useState(false);
  /** There are more projects than the list holds: one it does not have may still exist. */
  const [listCut, setListCut] = useState(false);
  const [detail, setDetail] = useState<NonNullable<ProjectDetail> | undefined>(undefined);
  /** The project whose last read answered none: it is gone, or could not be read (the list says which). */
  const [missingId, setMissingId] = useState<string | null>(null);
  const [addUrl, setAddUrl] = useState<string | null>(request?.addUrl ?? null);
  const [view, setView] = useState<ProjectViewId>(request?.view ?? 'overview');
  const { value: newName, edit: setNewName, set: resetNewName, sent: sentNewName } = useDraft('');
  const [status, setStatus] = useState('');
  // View state only: never sent to main or kept.
  const [sort, setSort] = useState<ProjectSort>(DEFAULT_PROJECT_SORT);
  const sheet = useRef<HTMLElement>(null);
  /** The project shown now, for an answer that arrives after another was chosen. */
  const shown = useRef(selected);
  shown.current = selected;
  useKeptFocus(sheet);

  /** The list reads begun: an answer to an older one says what was, maybe with a project deleted since. */
  const listReads = useRef(0);
  const loadList = useCallback(() => {
    const mine = ++listReads.current;
    void ipc.projects.list
      .query()
      .catch(() => null)
      .then((answer) => {
        if (listReads.current !== mine) return;
        const unread = answer === null || answer.unread === true;
        setListUnread(unread);
        // Not read is not "no projects": the ones shown stay.
        if (unread) return;
        setProjects(answer.projects);
        setListCut(answer.truncated === true);
      });
  }, []);
  const [generation, setGeneration] = useState(0);
  /** The reads of the project begun, and how many ended (read or not). */
  const detailReads = useRef(0);
  const [readKey, setReadKey] = useState(0);
  const reload = useCallback(() => {
    // The reads under way were begun before what changed: they say what was.
    listReads.current += 1;
    detailReads.current += 1;
    setGeneration((n) => n + 1);
  }, []);
  // Shows what main kept as stored, at once (the refresh may be late, or fail), and reads again.
  useProjectWritten((projectId, kept) => {
    if (kept) {
      setDetail((current) => (current?.project.id === projectId ? withKept(current, kept) : current));
      setProjects((listed) => listed?.map((project) => (project.id === projectId ? { ...project, ...kept.project } : project)) ?? null);
    }
    reload();
  });
  // A line about a project: by its name once another one is shown.
  useSaidOfProject((project, text) => setStatus(shown.current === project.id || text === '' ? text : `${project.name}: ${text}`));

  useEffect(() => {
    loadList();
  }, [loadList, generation]);
  // The initial state already handles the opening request. Only a new request
  // from the palette or Changes should redirect an open sheet.
  useEffect(() => {
    if (!request || request.seq === openingRequest.current) return;
    if (request.projectId !== null) {
      // A line about one project does not stay over another.
      if (request.projectId !== shown.current) setStatus('');
      setSelected(request.projectId);
    }
    if (request.view !== null) setView(request.view);
    if (request.addUrl !== null) setListOpen(true);
    else if (request.view !== null || request.projectId !== null) {
      const toggle = listToggle.current;
      if (!list.current?.contains(document.activeElement)) setListOpen(false);
      else if (toggle?.getClientRects().length) {
        toggle.focus();
        setListOpen(false);
      }
    }
    setAddUrl(request.addUrl);
  }, [request]);
  // After deleting the current project, select the first surviving entry.
  useEffect(() => {
    if (selected === null && projects && projects.length > 0) setSelected(projects[0]!.id);
  }, [projects, selected]);
  // A speculative Unfiled read must not become a palette target if storage is unavailable.
  const unconfirmed = selected === UNFILED_PROJECT_ID && initialChoice === undefined && projects === null && detail?.project.id !== selected;
  useEffect(() => {
    if (selected !== null && !unconfirmed) setLastOpenedProject(selected);
  }, [selected, unconfirmed]);
  useEffect(() => {
    if (selected === null) return;
    const mine = ++detailReads.current;
    void ipc.projects.get
      .query({ projectId: selected })
      .catch(() => null)
      .then((answer) => {
        if (detailReads.current !== mine) return;
        setReadKey((n) => n + 1);
        setMissingId(answer === null ? selected : null);
        // Not read again: this project's earlier answer stays, never another's.
        setDetail((current) => answer ?? (current?.project.id === selected ? current : undefined));
      });
    return () => {
      detailReads.current += 1;
    };
  }, [selected, generation]);
  // A run of the shown project that ends (or captures a target): read the project again, once per
  // step of the run. Selecting the project again later reads it already: no second reload for a step
  // this sheet read again before.
  const captured = run?.targets.filter((target) => target.outcome === 'captured').length ?? 0;
  const runEnded = run !== null && !runActive(run.state);
  const runStep = run === null ? null : `${run.runId ?? ''} ${run.projectId ?? ''} ${runEnded} ${captured}`;
  const reloadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (runStep === null || run?.projectId !== selected || !(runEnded || captured > 0) || reloadedFor.current === runStep) return;
    reloadedFor.current = runStep;
    reload();
  }, [runStep, runEnded, captured, run?.projectId, selected, reload]);
  useEffect(() => {
    sheet.current?.focus();
  }, []);

  const close = () => {
    onClose();
    void actions.focusPage();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    if (!closeTopLayer(layers.current, event.target)) close();
  };
  const create = async (event: FormEvent) => {
    event.preventDefault();
    const from = shown.current;
    const held = focusHeld();
    const untouched = sentNewName();
    const answer = await ipc.projects.create.mutate({ name: newName }).catch(() => null);
    if (answer?.status === 'created') {
      // What was typed, or chosen, meanwhile stays.
      if (untouched()) resetNewName('');
      if (shown.current === from && held()) showProject(answer.project.id);
      setStatus(`Created ${answer.project.name}.`);
      notifyProjectsChanged();
      projectWritten(answer.project.id);
    } else setStatus(refusalText(answer) ?? '');
  };
  const sayOf = (project: Pick<ProjectSummary, 'id' | 'name'>) => (text: string) => sayOfProject(project, text);
  const rename = async (project: ProjectSummary, name: string): Promise<boolean> => {
    const answer = await ipc.projects.rename.mutate({ projectId: project.id, name }).catch(() => null);
    const problem = refusalText(answer);
    sayOf(project)(problem ?? 'Renamed.');
    notifyProjectsChanged();
    // As main keeps it: trimmed.
    projectWritten(project.id, problem === null ? { project: { name: name.trim() } } : undefined);
    return problem === null;
  };
  const addHere = async (project: ProjectSummary) => {
    if (addUrl === null) return;
    const from = shown.current;
    const held = focusHeld();
    const answer = await ipc.projects.addPage.mutate({ projectId: project.id, url: addUrl }).catch(() => null);
    notifyProjectsChanged();
    // The project added to is shown next, unless another was chosen or something else is being done by now.
    const show = answer?.status === 'added' && shown.current === from && held();
    if (show) setStatus(addPageText(answer));
    else sayOf(project)(addPageText(answer));
    if (answer?.status === 'added') setAddUrl((current) => (current === addUrl ? null : current));
    if (show) showProject(project.id);
    projectWritten(project.id);
  };
  const favorite = async (project: ProjectSummary, next: boolean) => {
    const answer = await projectsActions.setFavorite(project.id, next);
    sayOf(project)(favoriteText(answer, next));
    projectWritten(project.id, answer?.status === 'ok' ? { project: { favorite: next } } : undefined);
  };
  const choose = (projectId: string) => {
    // A line about one project does not stay over another.
    if (projectId !== selected) setStatus('');
    // Its read failed: choosing it again reads it again, and the list.
    else if (missingId === projectId) {
      setMissingId(null);
      reload();
    }
    showProject(projectId);
  };
  const openUrl = (url: string) => {
    onClose();
    void actions.navigate(url);
  };

  const running = run !== null && runActive(run.state);
  // Only the chosen project's: until it is read, nothing of the one before it, whose controls would change that one.
  const current = detail?.project.id === selected ? detail : undefined;
  const missing = missingId !== null && missingId === selected;
  /** The chosen project is not in a list that was read, and is whole: it is gone. */
  const gone = missing && !listUnread && !listCut && projects !== null && !projects.some((project) => project.id === selected);
  const detailNote = !missing || (projects === null && !listUnread) ? null : gone ? PROJECTS_UNREAD_TEXT.gone : current ? PROJECTS_UNREAD_TEXT.projectOld : PROJECTS_UNREAD_TEXT.project;
  return (
    <section ref={sheet} tabIndex={-1} className="projects-sheet" data-testid="projects-view" data-running={running ? 'true' : undefined} aria-labelledby="projects-title" onKeyDown={onKeyDown}>
      <div className="projects">
        <header className="projects-header">
          <h1 className="projects-title" id="projects-title">
            {PROJECTS_TITLE}
          </h1>
          <p className="projects-status" data-testid="projects-status" role="status" aria-live="polite">
            {status}
          </p>
          <button type="button" className="projects-close" data-testid="projects-close" aria-label="Close projects" title="Close (Esc)" onClick={close}>
            <CloseIcon />
          </button>
        </header>
        {addUrl !== null ? (
          <p className="projects-adding" data-testid="projects-adding">
            Choose a project for <Text value={addUrl} />
            <button type="button" className="projects-small-button" onClick={() => setAddUrl(null)}>
              Not now
            </button>
          </p>
        ) : null}
        <div className="projects-body">
          <button
            ref={listToggle}
            type="button"
            className="projects-small-button projects-list-toggle"
            data-testid="projects-list-toggle"
            aria-expanded={listOpen}
            aria-controls={listId}
            onClick={() => setListOpen(!listOpen)}
            onBlur={(event) => {
              // Two columns again: the disclosure just disappeared under the keyboard.
              if (event.relatedTarget || event.currentTarget.getClientRects().length) return;
              const current = list.current?.querySelector<HTMLButtonElement>('.projects-item-open[aria-current="true"]');
              (current ?? list.current?.querySelector<HTMLInputElement>('[data-testid="projects-create-name"]'))?.focus();
            }}
          >
            Project list
            <ChevronIcon />
          </button>
          {/* A field being edited in the wide layout stays visible if the sheet narrows. */}
          <nav ref={list} id={listId} className="projects-list" aria-label="Projects" onFocusCapture={() => setListOpen(true)}>
            <label className="projects-field projects-profile projects-sort">
              <span>Sort by</span>
              <select className="projects-select" data-testid="projects-sort" value={sort} onChange={(event) => setSort(projectSortOf(event.target.value))}>
                {PROJECT_SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            {listUnread ? (
              <p className="projects-empty" data-testid="projects-list-unread">
                {projects === null ? PROJECTS_UNREAD_TEXT.list : PROJECTS_UNREAD_TEXT.listOld}
              </p>
            ) : null}
            <ul className="projects-items">
              {listedProjects(projects ?? [], sort).map((project) => (
                <ProjectItem
                  key={project.id}
                  project={project}
                  selected={project.id === selected}
                  addUrl={addUrl}
                  onSelect={() => choose(project.id)}
                  onRename={(name) => rename(project, name)}
                  onAddHere={() => void addHere(project)}
                  onFavorite={(next) => void favorite(project, next)}
                />
              ))}
            </ul>
            {listCut ? (
              <p className="projects-note" data-testid="projects-list-cut">
                {PROJECTS_UNREAD_TEXT.cut}
              </p>
            ) : null}
            <form className="projects-create" onSubmit={(event) => void create(event)}>
              <input className="projects-input" data-testid="projects-create-name" type="text" autoComplete="off" placeholder="New project" aria-label="New project name" maxLength={PROJECT_NAME_MAX_CHARS} value={newName} onChange={(event) => setNewName(event.target.value)} />
              <button type="submit" className="projects-small-button" data-testid="projects-create">
                <PlusIcon />
                <span>Create</span>
              </button>
            </form>
          </nav>
          <div className="projects-main" onFocusCapture={() => {
            // In two columns, narrowing follows the column in use. In one,
            // opening the list is an explicit choice that survives tab changes.
            if (listOpen && !listToggle.current?.getClientRects().length) setListOpen(false);
          }}>
            {detailNote !== null ? (
              <p className="projects-empty" data-testid="projects-detail-unread">
                {detailNote}
              </p>
            ) : null}
            {selected !== null && !current && !missing ? (
              <p className="projects-empty" role="status" data-testid="projects-detail-reading">
                {PROJECTS_UNREAD_TEXT.reading}
              </p>
            ) : null}
            {current && !gone ? (
              <ProjectView
                key={current.project.id}
                detail={current}
                reports={reports}
                readKey={readKey}
                run={run}
                tab={tab}
                view={view}
                onView={setView}
                onChanged={(kept) => projectWritten(current.project.id, kept)}
                onDeleted={() => {
                  // "Capture project now" no longer offers it.
                  if (lastOpenedProject() === current.project.id) setLastOpenedProject(undefined);
                  notifyProjectsChanged();
                  setProjects((listed) => listed?.filter((project) => project.id !== current.project.id) ?? null);
                  // Another project was chosen meanwhile: it stays.
                  if (shown.current === current.project.id) {
                    setSelected(null);
                    setListOpen(true);
                    setDetail(undefined);
                  }
                  projectWritten(current.project.id);
                }}
                onOpenUrl={openUrl}
                say={sayOf(current.project)}
              />
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
