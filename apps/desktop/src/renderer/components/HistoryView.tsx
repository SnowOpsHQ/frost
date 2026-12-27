import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import type { HistoryVisitAnswer } from '@app/ipc-contract';
import {
  HISTORY_ALL_PAGES_LABEL,
  HISTORY_CLEAR_RANGE_LABEL,
  HISTORY_CLEAR_RANGES,
  HISTORY_EMPTY_MESSAGE,
  HISTORY_NO_MATCHES,
  HISTORY_PROJECT_CHIPS_MAX,
  HISTORY_PROJECT_FILTER_LABEL,
  HISTORY_QUERY_MAX_CHARS,
  HISTORY_TITLE,
  HISTORY_VIEW_TEXT,
  historyChangeLabel,
  historyVersionsLabel,
  type HistoryClearRange,
} from '@app/specs/browser-polish.spec';
import type { PageAuditSummary } from '@app/specs/audit-summary.spec';
import { PROJECTS_UNREAD_TEXT, type ProjectSummary } from '@app/specs/projects.spec';
import { auditMark, auditTime, auditWords } from '../audit-summary-view';
import { browserPolishPaletteSources } from '../browser-polish-palette';
import { coveringSheet } from '../covering-sheet';
import { dayLabel, groupByDay, monogram, visitAddress, visitLabel, visitTime } from '../history-view';
import { useHistoryListing } from '../hooks/useHistoryView';
import { focusHeld } from '../focus-held';
import { useKeptFocus } from '../hooks/useKeptFocus';
import { CloseIcon, SearchIcon } from '../icons';
import { actions } from '../ipc';
import { registerPaletteActions } from '../palette/registry';
import { isolatedTooltip } from '../seo-view';
import { openProjects } from './changes/projects-sheet';
import { Chip, ChipGroup } from './Chips';
import { StatusMark } from './StatusMark';
import { WaitButton } from './WaitButton';
import '../history.css';

// The History view (spec `browser-polish.spec.ts`; acceptance `browser-polish.feature.md`, History
// view): a sheet that fills the page column while open (the page area below shrinks to nothing, so
// nothing is drawn over the tab's view). `recent_visits` newest first, grouped by day, a page at a
// time, beside the chosen visit's details and its actions. Main asks before anything is cleared. Every
// title and URL is React text, bidi-isolated: rendered inert, no links, no favicons.

// Browser polish's palette actions (find, reopen tab, history, search engine), once per module instance.
const unregisterPolishActions = registerPaletteActions(...browserPolishPaletteSources({ ...actions, coveringSheet }));
import.meta.hot?.dispose(unregisterPolishActions);

/** How long typing settles before the search runs. */
const SEARCH_DEBOUNCE_MS = 150;

/** Where the view lists from. */
const SOURCE = { list: actions.historyList };

/** The page's last audit: the mark and its words. Drawn only for a page that has a summary. */
function AuditNote({ summary }: { readonly summary: PageAuditSummary }) {
  return (
    <span className="history-audit" data-testid="history-audit">
      <StatusMark status={auditMark(summary)} />
      {auditWords(summary)}
    </span>
  );
}

/** One visit of the listbox. `chosen`: the one the details show, and the list's Tab stop. */
function VisitRow({ visit, chosen, onChoose, onOpen }: { readonly visit: HistoryVisitAnswer; readonly chosen: boolean; readonly onChoose: (visit: HistoryVisitAnswer) => void; readonly onOpen: (visit: HistoryVisitAnswer, background: boolean) => void }) {
  const changes = historyChangeLabel(visit.changeCount);
  const choose = (event: MouseEvent) => {
    onChoose(visit);
    if (event.metaKey || event.ctrlKey || event.button === 1) onOpen(visit, true);
  };
  return (
    <div
      role="option"
      aria-selected={chosen}
      tabIndex={chosen ? 0 : -1}
      className="history-row"
      data-testid="history-row"
      data-url={visit.url}
      title={isolatedTooltip(visit.url)}
      onClick={choose}
      onAuxClick={(event) => {
        if (event.button === 1) choose(event);
      }}
      onDoubleClick={() => onOpen(visit, false)}
    >
      <span className="history-monogram" aria-hidden="true">
        {monogram(visit.url)}
      </span>
      <span className="history-page">
        <bdi className="history-label" dir="auto">
          {visitLabel(visit)}
        </bdi>
        <bdi className="history-address">{visitAddress(visit.url)}</bdi>
      </span>
      {changes !== null ? (
        <span className="history-changes" data-testid="history-changes" data-count={visit.changeCount}>
          {changes}
        </span>
      ) : null}
      {visit.auditSummary ? <AuditNote summary={visit.auditSummary} /> : null}
      <span className="history-time">{visitTime(visit.lastVisitAt)}</span>
    </div>
  );
}

/** The names of the projects holding `url` (`''` while they are read), and whether there are more. */
function useProjectNames(url: string): { readonly names: string; readonly cut: boolean } {
  const [read, setRead] = useState({ url: '', names: '', cut: false });
  useEffect(() => {
    let live = true;
    void actions.projectsForPage(url).then((answer) => {
      if (!live) return;
      const names = answer === null ? HISTORY_VIEW_TEXT.projectFailed : answer.projects.length === 0 ? HISTORY_VIEW_TEXT.noProject : answer.projects.map((project) => project.name).join(', ');
      setRead({ url, names, cut: answer?.truncated === true });
    });
    return () => {
      live = false;
    };
  }, [url]);
  return read.url === url ? read : { names: '', cut: false };
}

/** `waiting`: the visit is of a search or filter that was changed since, so nothing acts on it. */
function VisitDetails({ visit, now, waiting, onOpen, onRemove }: { readonly visit: HistoryVisitAnswer; readonly now: number; readonly waiting: boolean; readonly onOpen: (visit: HistoryVisitAnswer, background: boolean) => void; readonly onRemove: (visit: HistoryVisitAnswer) => void }) {
  const { names, cut } = useProjectNames(visit.url);
  const title = useId();
  const when = (at: number) => `${dayLabel(at, now)}, ${visitTime(at)}`;
  const audit = visit.auditSummary;
  return (
    <section className="history-details" data-testid="history-details" aria-labelledby={title}>
      <header className="history-details-header">
        <span className="history-monogram" aria-hidden="true">
          {monogram(visit.url)}
        </span>
        <h2 className="history-details-title" id={title}>
          <bdi dir="auto">{visitLabel(visit)}</bdi>
        </h2>
      </header>
      <dl className="history-facts">
        <div className="history-fact">
          <dt>{HISTORY_VIEW_TEXT.address}</dt>
          <dd className="history-details-url">
            <bdi>{visit.url}</bdi>
          </dd>
        </div>
        <div className="history-fact">
          <dt>{HISTORY_VIEW_TEXT.lastVisit}</dt>
          <dd data-testid="history-details-visited">{when(visit.lastVisitAt)}</dd>
        </div>
        <div className="history-fact">
          <dt>{HISTORY_VIEW_TEXT.project}</dt>
          <dd data-testid="history-details-project">
            <bdi dir="auto">{names}</bdi>
            {cut ? <span data-testid="history-details-projects-cut">. {PROJECTS_UNREAD_TEXT.cut}</span> : null}
          </dd>
        </div>
        <div className="history-fact">
          <dt>{HISTORY_VIEW_TEXT.versions}</dt>
          <dd data-testid="history-details-versions">{historyVersionsLabel(visit.versionCount, visit.changeCount)}</dd>
        </div>
        {audit ? (
          <div className="history-fact">
            <dt>{HISTORY_VIEW_TEXT.audit}</dt>
            <dd className="history-details-audit" data-testid="history-details-audit">
              <AuditNote summary={audit} />
              <time className="history-time" dateTime={new Date(audit.auditedAt).toISOString()}>
                {auditTime(audit.auditedAt, now)}
              </time>
            </dd>
          </div>
        ) : null}
      </dl>
      <div className="history-details-actions">
        <WaitButton type="button" className="panel-button panel-button-primary" data-testid="history-new-tab" waiting={waiting} onClick={() => onOpen(visit, true)}>
          {HISTORY_VIEW_TEXT.openNewTab}
        </WaitButton>
        <WaitButton type="button" className="panel-button" data-testid="history-open" waiting={waiting} onClick={() => onOpen(visit, false)}>
          {HISTORY_VIEW_TEXT.openHere}
        </WaitButton>
        <WaitButton type="button" className="panel-button" data-testid="history-add-to-project" waiting={waiting} onClick={() => openProjects({ addUrl: visit.url })}>
          {HISTORY_VIEW_TEXT.addToProject}
        </WaitButton>
      </div>
      <WaitButton type="button" className="history-delete" data-testid="history-delete" waiting={waiting} onClick={() => onRemove(visit)}>
        {HISTORY_VIEW_TEXT.remove}
      </WaitButton>
    </section>
  );
}

export function HistoryView({ onClose }: { readonly onClose: () => void }) {
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLElement>(null);
  useKeptFocus(sheet);
  const clearButton = useRef<HTMLButtonElement>(null);
  const clearOptions = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  /** The search as listed: the typed text once typing settles. */
  const [searched, setSearched] = useState('');
  const [projectId, setProjectId] = useState<string | null>(null);
  const [projects, setProjects] = useState<readonly ProjectSummary[] | null>([]);
  const [projectsCut, setProjectsCut] = useState(false);
  const [range, setRange] = useState<HistoryClearRange>(HISTORY_CLEAR_RANGES[0].id);
  const [clearing, setClearing] = useState(false);
  /** The visit last chosen; the newest listed one while it is not in the list. */
  const [chosenUrl, setChosenUrl] = useState<string | null>(null);
  /** After a delete, focus goes to the visit chosen in its place. */
  const refocus = useRef(false);
  const { listing, more, reload, drop } = useHistoryListing(SOURCE, searched, projectId);

  useEffect(() => {
    search.current?.focus();
    let live = true;
    // The project filter lists every live project, Unfiled first (it can hold pages too).
    void actions.listProjects().then((answer) => {
      if (!live) return;
      setProjects(answer?.projects ?? null);
      setProjectsCut(answer?.truncated === true);
    });
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => setSearched(query), query === '' ? 0 : SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const chosen = listing.visits.find((visit) => visit.url === chosenUrl) ?? listing.visits[0];
  /** The visits listed are of a search (typed, though not run yet) or a filter that was changed since. */
  const replaced = listing.query !== query || listing.projectId !== projectId;
  /** What is listed and chosen now, for an answer that arrives later. */
  const shown = useRef({ visits: listing.visits, chosen });
  shown.current = { visits: listing.visits, chosen };
  const optionsOf = () => [...(list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    (optionsOf().find((option) => option.tabIndex === 0) ?? search.current)?.focus();
  });

  const close = () => {
    onClose();
    void actions.focusPage();
  };
  const openVisit = (visit: HistoryVisitAnswer, background: boolean) => {
    if (replaced) return;
    if (background) {
      void actions.openBackgroundTab(visit.url);
      return;
    }
    onClose();
    void actions.navigate(visit.url);
  };
  const removeVisit = (visit: HistoryVisitAnswer) => {
    const held = focusHeld();
    void actions.removeVisit(visit.url).then((removed) => {
      if (!removed) return;
      // Another visit was chosen meanwhile: the choice stays; focus was moved: it stays.
      if (shown.current.chosen?.url === visit.url) {
        const { visits } = shown.current;
        const at = visits.findIndex((listed) => listed.url === visit.url);
        setChosenUrl((visits[at + 1] ?? visits[at - 1])?.url ?? null);
        refocus.current = held();
      }
      drop(visit.url);
    });
  };
  const hideClear = () => {
    setClearing(false);
    clearButton.current?.focus();
  };
  const clear = (request: Promise<boolean>) => {
    const options = clearOptions.current;
    const held = focusHeld();
    void request.then((cleared) => {
      if (!cleared) return;
      // Hidden and shown again meanwhile: those stay. Focus moved on: it stays.
      if (clearOptions.current === options) {
        if (held()) hideClear();
        else setClearing(false);
      }
      reload();
    });
  };
  const plainArrow = (event: KeyboardEvent<HTMLElement>) =>
    !event.nativeEvent.isComposing && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey;
  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'ArrowDown' || !plainArrow(event) || replaced || listing.loading || !chosen) return;
    const option = list.current?.querySelector<HTMLElement>('[role="option"][tabindex="0"]');
    if (!option) return;
    event.preventDefault();
    option.focus();
  };
  const onListKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!chosen) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      openVisit(chosen, event.metaKey || event.ctrlKey);
      return;
    }
    if (!plainArrow(event)) return;
    const options = optionsOf();
    const at = options.findIndex((option) => option.tabIndex === 0);
    if (at === 0 && event.key === 'ArrowUp') {
      event.preventDefault();
      search.current?.focus();
      return;
    }
    const to = event.key === 'ArrowDown' ? at + 1 : event.key === 'ArrowUp' ? at - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : -1;
    const next = options[to];
    if (!next) return;
    event.preventDefault();
    setChosenUrl(next.dataset['url'] ?? null);
    next.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    // The ways to clear go first, wherever focus is.
    if (clearing) hideClear();
    else close();
  };

  const now = Date.now();
  const days = groupByDay(listing.visits, now);
  const filtered = listing.query.trim() !== '' || listing.projectId !== null;
  // Empty only once every page was read (`useHistoryListing` reads on while none is listed).
  const empty = !listing.loading && listing.visits.length === 0 && listing.next === null;
  return (
    <section ref={sheet} tabIndex={-1} className="history-sheet" data-testid="history-view" aria-labelledby="history-title" onKeyDown={onKeyDown}>
      <div className="history">
        <header className="history-header">
          <h1 className="history-title" id="history-title">
            {HISTORY_TITLE}
          </h1>
          <label className="history-search">
            <SearchIcon />
            <input
              ref={search}
              className="history-search-input"
              data-testid="history-search"
              type="search"
              spellCheck={false}
              autoComplete="off"
              placeholder="Search history"
              aria-label="Search history"
              aria-keyshortcuts="ArrowDown"
              onKeyDown={onSearchKeyDown}
              maxLength={HISTORY_QUERY_MAX_CHARS}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <button type="button" className="history-close" data-testid="history-close" aria-label="Close history" title="Close (Esc)" onClick={close}>
            <CloseIcon />
          </button>
        </header>
        <div className="history-tools">
          {projects === null ? (
            <p className="history-tool" data-testid="history-project-unread">
              {HISTORY_VIEW_TEXT.projectFailed}
            </p>
          ) : projects.length <= HISTORY_PROJECT_CHIPS_MAX ? (
            <div data-testid="history-project">
              <ChipGroup label={HISTORY_PROJECT_FILTER_LABEL}>
                <Chip pressed={projectId === null} onClick={() => setProjectId(null)}>
                  {HISTORY_ALL_PAGES_LABEL}
                </Chip>
                {projects.map((project) => (
                  <Chip key={project.id} pressed={projectId === project.id} data-project={project.id} title={isolatedTooltip(project.name)} onClick={() => setProjectId(project.id)}>
                    <bdi className="history-chip-label" dir="auto">
                      {project.name}
                    </bdi>
                  </Chip>
                ))}
              </ChipGroup>
            </div>
          ) : (
            <label className="history-tool">
              <span>{HISTORY_PROJECT_FILTER_LABEL}</span>
              <select className="history-select" data-testid="history-project" value={projectId ?? ''} onChange={(event) => setProjectId(event.target.value === '' ? null : event.target.value)}>
                <option value="">{HISTORY_ALL_PAGES_LABEL}</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {projectsCut ? (
            <p className="history-tool" data-testid="history-projects-cut">
              {PROJECTS_UNREAD_TEXT.cut}
            </p>
          ) : null}
          <button ref={clearButton} type="button" className="history-clear history-clear-open" data-testid="history-clear-open" aria-expanded={clearing} aria-controls="history-clear-options" onClick={() => setClearing(!clearing)}>
            {HISTORY_VIEW_TEXT.clear}
          </button>
        </div>
        {clearing ? (
          <div
            ref={clearOptions}
            className="history-clear-options"
            id="history-clear-options"
            role="group"
            aria-label={HISTORY_VIEW_TEXT.clear}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return;
              event.preventDefault();
              event.stopPropagation();
              hideClear();
            }}
          >
            <label className="history-tool">
              <span>{HISTORY_CLEAR_RANGE_LABEL}</span>
              <select className="history-select" data-testid="history-clear-range" value={range} onChange={(event) => setRange(event.target.value as HistoryClearRange)}>
                {HISTORY_CLEAR_RANGES.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="history-clear" data-testid="history-clear-range-run" onClick={() => clear(actions.clearHistoryRange(range))}>
              Clear
            </button>
            <button type="button" className="history-clear" data-testid="history-clear-all" onClick={() => clear(actions.clearHistory())}>
              Clear all history
            </button>
          </div>
        ) : null}
        <div className="history-columns">
          <div className="history-list" data-testid="history-list" aria-busy={listing.loading}>
            {empty ? (
              <div className="history-empty">
                <p role="status" data-testid="history-empty">
                  {listing.unread ? HISTORY_VIEW_TEXT.unread : filtered ? HISTORY_NO_MATCHES : HISTORY_EMPTY_MESSAGE}
                </p>
                {!replaced && (listing.unread || filtered) && (
                  <button
                    type="button"
                    className="history-more"
                    data-testid={listing.unread ? 'history-retry' : 'history-reset'}
                    onClick={() => {
                      search.current?.focus();
                      if (listing.unread) reload();
                      else {
                        setQuery('');
                        setSearched('');
                        setProjectId(null);
                      }
                    }}
                  >
                    {listing.unread ? 'Try again' : 'Clear filters'}
                  </button>
                )}
              </div>
            ) : null}
            {chosen ? (
              <div ref={list} role="listbox" aria-label="Visits" onKeyDown={onListKeyDown}>
                {days.map((day) => (
                  <div key={day.key} role="group" className="history-day" aria-label={day.label}>
                    <div className="history-day-label" aria-hidden="true">
                      {day.label}
                    </div>
                    {day.visits.map((visit) => (
                      <VisitRow key={visit.url} visit={visit} chosen={visit === chosen} onChoose={(picked) => setChosenUrl(picked.url)} onOpen={openVisit} />
                    ))}
                  </div>
                ))}
              </div>
            ) : null}
            {listing.unread && !empty ? (
              <p className="history-empty" role="status" data-testid="history-more-unread">
                {HISTORY_VIEW_TEXT.moreUnread}
              </p>
            ) : null}
            {listing.next ? (
              <WaitButton type="button" className="history-more" data-testid="history-more" waiting={listing.loading} onClick={more}>
                Show more
              </WaitButton>
            ) : null}
          </div>
          {/* Another visit's buttons are other ones: a press begun on this one's never ends on them. */}
          {chosen ? <VisitDetails key={chosen.url} visit={chosen} now={now} waiting={replaced} onOpen={openVisit} onRemove={removeVisit} /> : null}
        </div>
      </div>
    </section>
  );
}
