import { useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { isDateTime } from '@app/specs/date-range.spec';
import { PROJECT_QUERY_MAX_CHARS } from '@app/specs/capture-db.spec';
import {
  CAPTURE_RUN_NOTE,
  PROJECT_OVERVIEW_TEXT,
  QUERY_FIELD_MAX_CHARS,
  SAVED_SEARCH_TEXT,
  TAG_EDITOR_TEXT,
  queryLabel,
  type ProjectDetail,
  type ProjectEntryCaptures,
} from '@app/specs/projects.spec';
import type { EntryKind } from '@app/specs/workspace-db.spec';
import { SERP_DEVICES, SERP_DEVICE_LABELS } from '@app/specs/serp.spec';
import { CloseIcon, PlusIcon } from '../../icons';
import { ipc, projectsActions } from '../../ipc';
import {
  EMPTY_QUERY_FORM,
  PROJECT_PROFILE_CHOICES,
  QUERY_ENGINES,
  TAGS_TEXT_MAX_CHARS,
  addPageText,
  capturePlanText,
  changeCountText,
  checkRankingsButton,
  lastCaptureText,
  listedEntriesText,
  pageLabels,
  pageUrlFromInput,
  profileChoiceOf,
  profileOfChoice,
  queryFromForm,
  rankCheckShown,
  refusalText,
  setTagsText,
  type KeptChange,
  startRunText,
  tagEditorLabel,
  tagsFromText,
  tagsTextOf,
  type QueryForm,
} from '../../projects-view';
import { useDraft } from '../../hooks/useDraft';
import { useEscLayer } from '../../hooks/useEscLayer';
import { isolatedTooltip } from '../../seo-view';
import { StatusMark } from '../StatusMark';
import { WaitButton } from '../WaitButton';
import { BulkAdd } from './BulkAdd';
import { useWriting } from './project-writes';
import { notifyProjectsChanged } from './projects-sheet';
import '../../projects.css';

// A project's Overview (acceptance `projects.feature.md`, The sheet): what it holds in three figures,
// its pages and saved searches in one table (last capture, stored versions, tags), the ways to add to
// it (one form open at a time) and, at the foot, the run bar: what the next run visits, Capture now, the
// render profile and screenshots. Every figure is main's; a page never captured reads "Not yet". The
// table's roles are written out because a narrow column lays its rows out as grids, which would
// otherwise drop them. Everything from the user or a page is React text in a `<bdi>`; no inline styles
// (strict CSP).

const DAY = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const FULL = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function Text({ value, className, testId }: { readonly value: string; readonly className?: string; readonly testId?: string }) {
  return (
    <bdi className={className ?? 'projects-text'} dir="auto" data-testid={testId}>
      {value}
    </bdi>
  );
}

/** An entry's tags, edited inline: comma-separated, read as main reads them (`normalizeTags`). */
function TagEditor({ label, tags, saving, onSave, onDone, onCancel }: { readonly label: string; readonly tags: readonly string[]; readonly saving: boolean; readonly onSave: (tags: string[]) => Promise<boolean>; readonly onDone: () => void; readonly onCancel: () => void }) {
  const stored = tagsTextOf(tags);
  const { value: text, edit: setText, set: showText, sent } = useDraft(stored);
  // Not edited since it opened: it shows the tags as they are stored now, before Save is free again.
  const [unedited] = useState(sent);
  useLayoutEffect(() => {
    if (unedited()) showText(stored);
  }, [stored, unedited, showText]);
  const [problem, setProblem] = useState<string | null>(null);
  const noteId = useId();
  const editor = useRef<HTMLFormElement>(null);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = tagsFromText(text);
    if ('problem' in parsed) return setProblem(parsed.problem);
    setProblem(null);
    const untouched = sent();
    // Closed (and maybe opened again) or typed on meanwhile: what is open now stays.
    if ((await onSave(parsed.tags)) && editor.current !== null && untouched()) onDone();
  };
  useEscLayer(editor, true, onCancel);
  return (
    <form ref={editor} className="projects-tags-editor" data-testid="projects-tags-editor" onSubmit={(event) => void save(event)}>
      <input
        className="projects-input"
        data-testid="projects-tags-input"
        type="text"
        spellCheck={false}
        autoComplete="off"
        autoFocus
        aria-label={tagEditorLabel(label)}
        aria-describedby={noteId}
        aria-invalid={problem !== null ? 'true' : undefined}
        maxLength={TAGS_TEXT_MAX_CHARS}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <WaitButton type="submit" className="projects-small-button" data-testid="projects-tags-save" waiting={saving}>
        Save
      </WaitButton>
      <button type="button" className="projects-small-button" data-testid="projects-tags-cancel" onClick={onCancel}>
        Cancel
      </button>
      <span className="projects-note" id={noteId} role={problem !== null ? 'alert' : undefined}>
        {problem ?? TAG_EDITOR_TEXT.note}
      </span>
    </form>
  );
}

/** A page or saved search: a click opens it in the active tab (not while a run is under way: the run's tab is in front); its tags are edited in a row of their own under it. */
function EntryRow({
  projectId,
  entryId,
  testId,
  url,
  label,
  name,
  captures,
  tags,
  running,
  onOpen,
  onRemove,
  onSaveTags,
}: {
  readonly projectId: string;
  readonly entryId: string;
  readonly testId: string;
  readonly url: string;
  /** As the table shows it, and as its buttons name it (a page's whole address). */
  readonly label: string;
  readonly name: string;
  readonly captures: ProjectEntryCaptures;
  readonly tags: readonly string[];
  readonly running: boolean;
  readonly onOpen: () => void;
  readonly onRemove: () => void;
  readonly onSaveTags: (tags: string[]) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [saving, whileSaving] = useWriting(projectId, `tags of ${entryId}`);
  const editButton = useRef<HTMLButtonElement>(null);
  const editor = useRef<HTMLTableRowElement>(null);
  const { lastCapturedAt, changeCount, versionCount } = captures;
  // A stored version was captured, also when its time could not be found among the newest ones.
  const captured = lastCapturedAt !== null || versionCount > 0;
  // Its accessible name starts with its visible text.
  const tagsButtonText = tags.length === 0 ? 'Add tags' : 'Edit tags';
  const done = () => {
    // Saved late, with focus elsewhere by then: it stays there.
    const inEditor = editor.current?.contains(document.activeElement) === true;
    setEditing(false);
    if (inEditor) editButton.current?.focus();
  };
  const cancel = () => {
    setEditing(false);
    editButton.current?.focus();
  };
  return (
    <>
      <tr role="row" className="project-overview-row" data-testid={testId} data-url={url} data-captured={captured}>
        <th role="rowheader" scope="row" className="project-overview-entry">
          <WaitButton type="button" className="projects-entry-open" data-testid={`${testId}-open`} title={isolatedTooltip(url)} waiting={running} onClick={onOpen}>
            <Text value={label} className="projects-entry-label" />
          </WaitButton>
        </th>
        <td role="cell" className="project-overview-captured">
          <span className="project-overview-when">
            <StatusMark status={captured ? 'pass' : 'unchecked'} />
            <span data-testid={`${testId}-last`}>{lastCaptureText(lastCapturedAt, versionCount)}</span>
          </span>
          {captured ? (
            <span className="project-overview-changes" data-testid={`${testId}-changes`}>
              {changeCountText(changeCount, true, versionCount)}
            </span>
          ) : null}
        </td>
        <td role="cell" className="project-overview-versions" data-testid={`${testId}-versions`}>
          {versionCount}
          <span className="project-overview-word">{versionCount === 1 ? ' version' : ' versions'}</span>
        </td>
        <td role="cell" className="project-overview-tags" data-testid={`${testId}-tags`}>
          <div className="projects-entry-tags">
            {tags.map((tag) => (
              <Text key={tag} value={tag} className="projects-tag" testId="projects-tag" />
            ))}
            <button ref={editButton} type="button" className="projects-link-button" data-testid={`${testId}-tags-edit`} aria-label={`${tagsButtonText} for ${name}`} aria-expanded={editing} onClick={() => setEditing(!editing)}>
              {tagsButtonText}
            </button>
          </div>
        </td>
        <td role="cell" className="project-overview-remove">
          <button type="button" className="projects-icon-button" data-testid={`${testId}-remove`} aria-label={`Remove ${name}`} title="Remove" onClick={onRemove}>
            <CloseIcon />
          </button>
        </td>
      </tr>
      {editing ? (
        <tr ref={editor} role="row" className="project-overview-editor">
          <td role="cell" colSpan={5}>
            <TagEditor label={name} tags={tags} saving={saving} onSave={(next) => whileSaving(() => onSaveTags(next))} onDone={done} onCancel={cancel} />
          </td>
        </tr>
      ) : null}
    </>
  );
}

type Adding = 'page' | 'search' | 'bulk';

/** A form that opens under the buttons: Esc closes it here, not the sheet. */
function AddForm({ className, id, onSubmit, onClose, children }: { readonly className: string; readonly id: string; readonly onSubmit: (event: FormEvent) => void; readonly onClose: () => void; readonly children: ReactNode }) {
  const form = useRef<HTMLFormElement>(null);
  useEscLayer(form, true, onClose);
  return (
    <form ref={form} className={`project-overview-form ${className}`} id={id} onSubmit={onSubmit}>
      {children}
    </form>
  );
}

export function ProjectOverview({
  detail,
  canAddCurrent,
  busy,
  capturing,
  screenshots,
  onScreenshots,
  onChanged,
  onOpenUrl,
  say,
}: {
  readonly detail: NonNullable<ProjectDetail>;
  /** The active tab shows a web page. */
  readonly canAddCurrent: boolean;
  /** A run is under way (of any project), and of this one. */
  readonly busy: boolean;
  readonly capturing: boolean;
  /** Whether the next run takes screenshots (the project view's, so another view does not reset it). */
  readonly screenshots: boolean;
  readonly onScreenshots: (on: boolean) => void;
  readonly onChanged: (kept?: KeptChange) => void;
  readonly onOpenUrl: (url: string) => void;
  readonly say: (text: string) => void;
}) {
  const { project, pages, queries } = detail;
  const projectId = project.id;
  const id = useId();
  const pageDraft = useDraft('');
  const queryDraft = useDraft<QueryForm>(EMPTY_QUERY_FORM);
  const [pageInput, form] = [pageDraft.value, queryDraft.value];
  const [adding, setAdding] = useState<Adding | null>(null);
  const openers = useRef<Partial<Record<Adding, HTMLButtonElement | null>>>({});
  const field = (key: keyof QueryForm) => ({ value: form[key], onChange: (event: { target: { value: string } }) => queryDraft.edit((current) => ({ ...current, [key]: event.target.value })) });

  /** The project changed: the Changes panel's picker and the sheet read it again. */
  const changed = (kept?: KeptChange) => {
    notifyProjectsChanged();
    onChanged(kept);
  };
  /** Runs a change, says its refusal (if any), and reads the project again; `kept`: what it stored when it was not refused. */
  const change = async (answer: Promise<{ readonly status: string } | null>, done?: string, kept?: KeptChange) => {
    const problem = refusalText(await answer);
    if (problem !== null) say(problem);
    else if (done) say(done);
    changed(problem === null ? kept : undefined);
    return problem === null;
  };

  const addPage = async (event: FormEvent) => {
    event.preventDefault();
    const url = pageUrlFromInput(pageInput);
    if (url === null) return say('Enter an http or https address.');
    const untouched = pageDraft.sent();
    const answer = await ipc.projects.addPage.mutate({ projectId, url }).catch(() => null);
    say(addPageText(answer));
    // What was typed meanwhile stays.
    if (answer?.status === 'added' && untouched()) pageDraft.set('');
    changed();
  };
  const addCurrent = async () => {
    const answer = await ipc.projects.addCurrentPage.mutate({ projectId }).catch(() => null);
    say(addPageText(answer));
    changed();
  };
  const addQuery = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = queryFromForm(form);
    if ('problem' in parsed) return say(parsed.problem);
    const untouched = queryDraft.sent();
    if (await change(ipc.projects.addSearch.mutate({ projectId, search: parsed.search }).catch(() => null), SAVED_SEARCH_TEXT.added) && untouched()) queryDraft.set({ ...EMPTY_QUERY_FORM, engine: form.engine });
  };
  const setProfile = (choice: string) => {
    const profile = profileOfChoice(choice);
    if (profile !== undefined) void change(ipc.projects.setRenderProfile.mutate({ projectId, profile }).catch(() => null), undefined, { project: { renderProfile: profile } });
  };
  const capture = async () => {
    const answer = await ipc.projects.startRun.mutate({ projectId, screenshot: screenshots }).catch(() => null);
    const problem = startRunText(answer);
    if (problem !== null) say(problem);
  };
  // Check rankings (Phase 10 Task 8): the saved searches only; main asks the disclosure first when it must.
  const checkRankings = async () => {
    const problem = startRunText(await projectsActions.checkRankings(projectId));
    if (problem !== null) say(problem);
  };
  const check = checkRankingsButton(queries.length, busy);
  const saveTags = async (entryKind: EntryKind, entryId: string, tags: string[]): Promise<boolean> => {
    const answer = await projectsActions.setTags(projectId, entryKind, entryId, tags);
    say(setTagsText(answer));
    onChanged(answer?.status === 'ok' ? { tags: { entryId, tags: answer.tags } } : undefined);
    return answer?.status === 'ok';
  };
  const choice = profileChoiceOf(project.renderProfile);
  const closeAdding = (kind: Adding) => {
    setAdding(null);
    openers.current[kind]?.focus();
  };
  const opener = (kind: Adding) => ({
    ref: (element: HTMLButtonElement | null) => {
      openers.current[kind] = element;
    },
    'aria-expanded': adding === kind,
    'aria-controls': adding === kind && kind !== 'bulk' ? `${id}-${kind}` : undefined,
    onClick: () => setAdding(adding === kind ? null : kind),
  });

  const { columns } = PROJECT_OVERVIEW_TEXT;
  const { host, labels } = pageLabels(pages.map((page) => page.url));
  const { lastCapturedAt } = project;
  const listed = listedEntriesText(project, pages.length, queries.length);

  return (
    <div className="project-overview" data-testid="projects-overview">
      <dl className="project-overview-figures">
        <div data-testid="projects-figure-pages">
          <dt>{host === null || listed !== null ? PROJECT_OVERVIEW_TEXT.pages : <Text value={PROJECT_OVERVIEW_TEXT.pagesOn.replace('{host}', () => host)} />}</dt>
          <dd>{Math.max(project.pageCount, pages.length)}</dd>
        </div>
        <div data-testid="projects-figure-searches">
          <dt>{SAVED_SEARCH_TEXT.heading}</dt>
          <dd>{Math.max(project.searchCount, queries.length)}</dd>
        </div>
        <div data-testid="projects-figure-captured" title={isDateTime(lastCapturedAt) ? FULL.format(lastCapturedAt) : undefined}>
          <dt>{PROJECT_OVERVIEW_TEXT.lastCapture}</dt>
          <dd>{isDateTime(lastCapturedAt) ? DAY.format(lastCapturedAt) : lastCapturedAt === null && !project.lastCaptureUnknown ? PROJECT_OVERVIEW_TEXT.never : PROJECT_OVERVIEW_TEXT.notKnown}</dd>
        </div>
      </dl>

      {pages.length + queries.length === 0 ? (
        listed === null ? (
          <p className="projects-empty">{PROJECT_OVERVIEW_TEXT.empty}</p>
        ) : null
      ) : (
        <table role="table" className="project-overview-table" data-testid="projects-entries" aria-label="Pages and saved searches">
          <thead role="rowgroup">
            <tr role="row">
              {Object.values(columns).map((column) => (
                <th key={column} role="columnheader" scope="col">
                  {column}
                </th>
              ))}
              <th role="columnheader" scope="col">
                <span className="visually-hidden">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {pages.map((page, index) => (
              <EntryRow
                key={page.id}
                projectId={projectId}
                entryId={page.id}
                testId="projects-page"
                url={page.url}
                label={labels[index]!}
                name={page.url}
                captures={page}
                tags={page.tags}
                running={busy}
                onOpen={() => onOpenUrl(page.url)}
                onRemove={() => void change(ipc.projects.removePage.mutate({ projectId, pageId: page.id }).catch(() => null))}
                onSaveTags={(tags) => saveTags('page', page.id, tags)}
              />
            ))}
            {queries.map((query) => (
              <EntryRow
                key={query.id}
                projectId={projectId}
                entryId={query.id}
                testId="projects-query"
                url={query.url}
                label={queryLabel(query.params)}
                name={queryLabel(query.params)}
                captures={query}
                tags={query.tags}
                running={busy}
                onOpen={() => onOpenUrl(query.url)}
                onRemove={() => void change(ipc.projects.removeSearch.mutate({ projectId, queryId: query.id }).catch(() => null))}
                onSaveTags={(tags) => saveTags('search', query.id, tags)}
              />
            ))}
          </tbody>
        </table>
      )}

      {listed !== null ? (
        <p className="projects-note" data-testid="projects-entries-truncated">
          {listed}
        </p>
      ) : null}

      <section className="project-overview-add" aria-label="Add to this project">
        <div className="project-overview-adders">
          <button type="button" className="projects-small-button" data-testid="projects-page-open-form" {...opener('page')}>
            {PROJECT_OVERVIEW_TEXT.addPage}
          </button>
          <WaitButton type="button" className="projects-small-button" data-testid="projects-page-add-current" waiting={!canAddCurrent} onClick={() => void addCurrent()}>
            {PROJECT_OVERVIEW_TEXT.addCurrentPage}
          </WaitButton>
          <button type="button" className="projects-small-button" data-testid="projects-query-open-form" {...opener('search')}>
            {PROJECT_OVERVIEW_TEXT.addSearch}
          </button>
          <button type="button" className="projects-small-button" data-testid="projects-bulk-open" aria-haspopup="dialog" {...opener('bulk')}>
            {PROJECT_OVERVIEW_TEXT.bulkAdd}
          </button>
        </div>
        {adding === 'page' ? (
          <AddForm className="projects-add" id={`${id}-page`} onSubmit={(event) => void addPage(event)} onClose={() => closeAdding('page')}>
            <input className="projects-input" data-testid="projects-page-url" type="text" spellCheck={false} autoComplete="off" autoFocus placeholder="https://example.com/page" aria-label="Page address" value={pageInput} onChange={(event) => pageDraft.edit(event.target.value)} />
            <button type="submit" className="projects-small-button" data-testid="projects-page-add">
              <PlusIcon />
              <span>Add page</span>
            </button>
          </AddForm>
        ) : null}
        {adding === 'search' ? (
          <AddForm className="projects-query-form" id={`${id}-search`} onSubmit={(event) => void addQuery(event)} onClose={() => closeAdding('search')}>
            <label className="projects-field projects-field-wide">
              <span>Query</span>
              <input className="projects-input" data-testid="projects-query-text" type="text" spellCheck={false} autoComplete="off" autoFocus maxLength={PROJECT_QUERY_MAX_CHARS} {...field('query')} />
            </label>
            <label className="projects-field">
              <span>Engine</span>
              <select className="projects-select" data-testid="projects-query-engine" {...field('engine')}>
                {QUERY_ENGINES.map((engine) => (
                  <option key={engine.id} value={engine.id}>
                    {engine.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="projects-field projects-field-short">
              <span>Country</span>
              <input className="projects-input" data-testid="projects-query-country" type="text" spellCheck={false} autoComplete="off" placeholder="de" maxLength={2} {...field('country')} />
            </label>
            <label className="projects-field projects-field-short">
              <span>Language</span>
              <input className="projects-input" data-testid="projects-query-language" type="text" spellCheck={false} autoComplete="off" placeholder="en" maxLength={QUERY_FIELD_MAX_CHARS.language} {...field('language')} />
            </label>
            <label className="projects-field">
              <span>Device</span>
              <select className="projects-select" data-testid="projects-query-device" {...field('device')}>
                {SERP_DEVICES.map((device) => (
                  <option key={device} value={device}>
                    {SERP_DEVICE_LABELS[device]}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="projects-small-button" data-testid="projects-query-add">
              <PlusIcon />
              <span>{SAVED_SEARCH_TEXT.add}</span>
            </button>
          </AddForm>
        ) : null}
        {adding === 'bulk' ? <BulkAdd projectId={projectId} savedSearches={queries.length} onClose={() => closeAdding('bulk')} onChanged={onChanged} say={say} /> : null}
      </section>

      <section className="project-overview-bar" data-testid="projects-run-bar" aria-label="Capture now">
        <div className="project-overview-plan">
          <p data-testid="projects-plan">
            <strong>{PROJECT_OVERVIEW_TEXT.nextCapture}</strong> {capturePlanText(pages.length, queries.length)}
          </p>
          {rankCheckShown() ? (
            <WaitButton type="button" className="panel-button" data-testid="projects-check-rankings" waiting={check.disabled} title={check.title} onClick={() => void checkRankings()}>
              <span>{check.label}</span>
            </WaitButton>
          ) : null}
          <WaitButton type="button" className="panel-button panel-button-primary" data-testid="projects-capture" waiting={busy || pages.length + queries.length === 0} onClick={() => void capture()}>
            <span>{capturing ? 'Capturing…' : 'Capture now'}</span>
          </WaitButton>
        </div>
        <div className="project-overview-options">
          <label className="projects-field projects-profile">
            <span>Render profile</span>
            <select className="projects-select" data-testid="projects-profile" value={choice} onChange={(event) => setProfile(event.target.value)}>
              {choice === 'custom' ? <option value="custom">Custom (set elsewhere)</option> : null}
              {PROJECT_PROFILE_CHOICES.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="projects-check">
            <input type="checkbox" data-testid="projects-capture-screenshots" checked={screenshots} onChange={(event) => onScreenshots(event.target.checked)} />
            <span>{PROJECT_OVERVIEW_TEXT.screenshots}</span>
          </label>
        </div>
        <p className="projects-note" data-testid="projects-run-note">
          {CAPTURE_RUN_NOTE}
        </p>
      </section>
    </div>
  );
}
