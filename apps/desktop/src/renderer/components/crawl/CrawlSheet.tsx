import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { FETCH_DISCLOSURE } from '@app/specs/fetcher.spec';
// Type-only from the Zod spec (its schemas must stay out of this bundle: strict Trusted Types).
import type { CrawlRunView, CrawlStatusView } from '@app/specs/site-crawl.schema';
import { CRAWL_LIMITS, CRAWL_SCOPES, CRAWL_VIEW_TEXT, CRAWL_WATCH, type CrawlServiceAnswer } from '@app/specs/site-crawl.spec';
import { crawlPaletteSources } from '../../crawl-palette';
import {
  CRAWL_INTERVAL_CHOICES,
  CRAWL_SCOPE_LABELS,
  crawlFormFor,
  crawlHeadline,
  crawlOptionsText,
  crawlRuleSetNote,
  crawlSaidHolds,
  crawlSaidNext,
  crawlSaidShown,
  crawlStartInput,
  csvAnswerText,
  openInTab,
  refreshDelay,
  runActionSaid,
  runCrawlWatch,
  runPickText,
  runRowOf,
  saidOf,
  startControl,
  startSaid,
  type CrawlForm,
  type CrawlRefreshMark,
  type CrawlSaid,
} from '../../crawl-view';
import { useInlineConfirm } from '../../hooks/useInlineConfirm';
import { useSeqChange } from '../../hooks/useSeqChange';
import { ChevronIcon } from '../../icons';
import { actions } from '../../ipc';
import { registerPaletteActions } from '../../palette/registry';
import { closeScreenshotEditor, onScreenshotEditorOpened } from '../../screenshot-editor';
import { askSettingsToClose, onSettingsOpened } from '../../settings-open';
import { closeProjects, onProjectsOpened } from '../changes/projects-sheet';
import { HelpSheetFrame, type HelpSheetProps } from '../ShortcutsView';
import { crawlActions } from './crawl-actions';
import { closeCrawl, openCrawl, useCrawlSheet } from './crawl-sheet';
import { SitePages, useCrawlPages } from './SitePages';
import { SiteStructure } from './SiteStructure';
import '../../crawl.css';

// The site crawl sheet (Phase 12 Task 7, SL-096/097; acceptance `site-crawl.feature.md`, Pages and Site
// structure; plan Decision 6). Over the page column like the Help sheets (one sheet at a time), it holds:
// - the start form on one line (start URL, by default the active tab's site; the options, said on the button
//   that opens them: scope, include and exclude prefixes, max pages, interval, sitemaps on or off), with
//   `FETCH_DISCLOSURE` always under it;
// - one run from main's view, long-polled (`crawl.watch`) while the sheet is open (a select picks another): its
//   result as the heading, its progress, size and controls (pause, resume, cancel, export, delete), then its
//   Pages (`SitePages.tsx`) or Site structure (`SiteStructure.tsx`);
// - under them, the rule-set note (the categories of `CRAWL_RULE_IDS`, what is left out and why: the
//   `CRAWL_SCORE_LABEL` is not the sidebar's health score) and the note that crawl data is deleted per run.
// Whether a crawl may start comes from main's view: while it says `available: false` (as shipped, L6),
// Start and Resume are disabled with `LEGAL_GATE_NOTE`; existing runs can still be viewed, exported and
// deleted. Main refuses anyway (it is the authority). Everything from a page is React text.

// The palette's crawl actions, once per module instance.
const unregisterPaletteActions = registerPaletteActions(...crawlPaletteSources({ open: (request) => openCrawl(request) }));
import.meta.hot?.dispose(unregisterPaletteActions);

/**
 * When the shown run's Pages and Site structure read again (`refreshDelay`, `CRAWL_REFRESH_MS`): at once
 * for another run or state, at most every 5 s while pages come in. `null` until the first mark.
 */
function useRefreshMark(shown: CrawlRunView | null): CrawlRefreshMark | null {
  const [mark, setMark] = useState<CrawlRefreshMark | null>(null);
  const runId = shown?.id ?? null;
  const state = shown?.state ?? null;
  const pages = shown?.counts.pages ?? 0;
  useEffect(() => {
    if (runId === null || state === null) return;
    const next = { runId, state, pages };
    const delay = refreshDelay(mark, next, Date.now());
    if (delay === null) return;
    if (delay === 0) {
      setMark({ ...next, at: Date.now() });
      return;
    }
    const timer = setTimeout(() => setMark({ ...next, at: Date.now() }), delay);
    return () => clearTimeout(timer);
  }, [mark, runId, state, pages]);
  return mark;
}

/** Main's crawl view, long-polled while `live`. */
function useCrawlView(live: boolean): CrawlStatusView | null {
  const [view, setView] = useState<CrawlStatusView | null>(null);
  useEffect(() => {
    if (!live) return;
    let running = true;
    void runCrawlWatch({
      watch: crawlActions.watch,
      onView: (next) => setView(next.status),
      isLive: () => running,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      retryMs: CRAWL_WATCH.retryMs,
    });
    return () => {
      running = false;
    };
  }, [live]);
  return view;
}

/** Says a line on the sheet (`null`: clears it), for a run's own control or the start form (`run` `null`). */
type Say = (said: CrawlSaid | null, run: string | null) => void;

function StartForm({ view, initial, projectId, say }: { readonly view: CrawlStatusView | null; readonly initial: CrawlForm; readonly projectId: string | null; readonly say: Say }) {
  const [form, setForm] = useState<CrawlForm>(initial);
  const [optionsOpen, setOptionsOpen] = useState(false);
  useEffect(() => setForm(initial), [initial]);
  const [busy, setBusy] = useState(false);
  const control = startControl(view);
  const noteId = useId();
  const disclosureId = useId();
  const optionsId = useId();
  const set = <K extends keyof CrawlForm>(key: K, value: CrawlForm[K]) => setForm((was) => ({ ...was, [key]: value }));
  const start = async () => {
    if (control.disabled || busy) return;
    const built = crawlStartInput(form, projectId);
    if (!built.ok) {
      say(saidOf(built.problem, null), null);
      if (built.about === 'options') setOptionsOpen(true);
      return;
    }
    setBusy(true);
    const answer = await crawlActions.start(built.input);
    setBusy(false);
    say(startSaid(answer), null);
  };
  return (
    <form
      className="crawl-start"
      aria-label={CRAWL_VIEW_TEXT.startTitle}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void start();
      }}
    >
      <div className="crawl-start-row">
        <input className="crawl-input crawl-start-url" data-testid="crawl-start-url" type="url" aria-label={CRAWL_VIEW_TEXT.startUrl} maxLength={CRAWL_LIMITS.maxUrlChars} value={form.startUrl} onChange={(event) => set('startUrl', event.target.value)} />
        <button type="button" className="panel-button crawl-options-button" data-testid="crawl-options" aria-expanded={optionsOpen} aria-controls={optionsOpen ? optionsId : undefined} onClick={() => setOptionsOpen((was) => !was)}>
          <span>
            <span className="visually-hidden">{CRAWL_VIEW_TEXT.options}: </span>
            {crawlOptionsText(form)}
          </span>
          <ChevronIcon />
        </button>
        {/* Disabled while main's view says no (the gate's note under the line). */}
        <button type="submit" className="panel-button panel-button-primary" data-testid="crawl-start" disabled={control.disabled} aria-describedby={`${noteId} ${disclosureId}`} aria-disabled={busy || undefined}>
          <span>{CRAWL_VIEW_TEXT.start}</span>
        </button>
      </div>
      <p className="crawl-note crawl-start-note" id={noteId} data-testid="crawl-start-note">
        {control.note}
      </p>
      <p className="crawl-note" id={disclosureId} data-testid="crawl-disclosure">
        robots.txt is always obeyed, one request at a time per site. {FETCH_DISCLOSURE}
      </p>
      {optionsOpen ? (
        <div className="crawl-form" id={optionsId} role="group" aria-label={CRAWL_VIEW_TEXT.options}>
          <label className="crawl-field">
            <span>Scope</span>
            <select className="crawl-select" data-testid="crawl-scope" value={form.scope} onChange={(event) => set('scope', event.target.value as CrawlForm['scope'])}>
              {CRAWL_SCOPES.map((scope) => (
                <option key={scope} value={scope}>
                  {CRAWL_SCOPE_LABELS[scope]}
                </option>
              ))}
            </select>
          </label>
          <label className="crawl-field">
            <span>Max pages</span>
            <input className="crawl-input" data-testid="crawl-max-pages" inputMode="numeric" value={form.maxPages} onChange={(event) => set('maxPages', event.target.value)} />
          </label>
          <label className="crawl-field">
            <span>Interval</span>
            <select className="crawl-select" data-testid="crawl-interval" value={String(form.intervalMs)} onChange={(event) => set('intervalMs', Number(event.target.value))}>
              {CRAWL_INTERVAL_CHOICES.map((ms) => (
                <option key={ms} value={String(ms)}>
                  {ms / 1000} s between requests
                </option>
              ))}
            </select>
          </label>
          <label className="crawl-check">
            <input type="checkbox" data-testid="crawl-sitemaps" checked={form.sitemaps} onChange={(event) => set('sitemaps', event.target.checked)} />
            <span>Read the site’s sitemaps</span>
          </label>
          <label className="crawl-field crawl-field-wide">
            <span>Only paths starting with (one per line)</span>
            <textarea className="crawl-input crawl-textarea" data-testid="crawl-include" rows={2} value={form.include} onChange={(event) => set('include', event.target.value)} />
          </label>
          <label className="crawl-field crawl-field-wide">
            <span>Skip paths starting with (one per line)</span>
            <textarea className="crawl-input crawl-textarea" data-testid="crawl-exclude" rows={2} value={form.exclude} onChange={(event) => set('exclude', event.target.value)} />
          </label>
        </div>
      ) : null}
    </form>
  );
}

/** What the crawl checks, and how its data is kept: read once, so under the results. */
function CrawlNotes() {
  const rules = crawlRuleSetNote();
  return (
    <div className="crawl-notes">
      <details className="crawl-rules-more" data-testid="crawl-rule-set">
        <summary>
          {CRAWL_VIEW_TEXT.ruleSetTitle}
          <ChevronIcon />
        </summary>
        <p className="crawl-note" data-testid="crawl-rule-set-intro">
          {CRAWL_VIEW_TEXT.ruleSetIntro} {rules.categories.join(', ')}.
        </p>
        <p className="crawl-note">{CRAWL_VIEW_TEXT.ruleSetExcluded}</p>
        <ul className="crawl-rule-list">
          {rules.excluded.map((item) => (
            <li key={item.label}>
              <strong>{item.label}</strong>: {item.reason}
            </li>
          ))}
        </ul>
      </details>
      <details className="crawl-rules-more">
        <summary>
          {CRAWL_VIEW_TEXT.retentionTitle}
          <ChevronIcon />
        </summary>
        <p className="crawl-note" data-testid="crawl-retention-note">
          {CRAWL_VIEW_TEXT.retentionNote}
        </p>
      </details>
    </div>
  );
}

/** One run: its result, its controls, and its Pages or Site structure. Keyed by the run, so another starts afresh. */
function RunResult({ run, view, refreshKey, panel, onPanel, onOpenUrl, say }: {
  readonly run: CrawlRunView;
  readonly view: CrawlStatusView;
  /** Moves when the run's pages are to be read (`null`: not yet). */
  readonly refreshKey: string | null;
  readonly panel: 'pages' | 'structure';
  readonly onPanel: (panel: 'pages' | 'structure') => void;
  readonly onOpenUrl: (url: string) => void;
  readonly say: Say;
}) {
  const row = runRowOf(run, view);
  const pages = useCrawlPages(run.id, refreshKey);
  const confirm = useInlineConfirm();
  const [note, setNote] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const resumeNoteId = useId();
  // What the action's answer says holds while the run stays in the state it was asked in.
  const act = async (call: Promise<CrawlServiceAnswer | null>) => say(runActionSaid(await call, run), run.id);
  const exportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    setNote(null);
    const { filter, sort, direction } = pages.query;
    const result = await crawlActions.exportCsv({ runId: run.id, filter, sort, direction });
    setExporting(false);
    setNote(csvAnswerText(result));
  };
  return (
    <section className="crawl-run" data-testid="crawl-run" aria-labelledby="crawl-run-title">
      <div className="crawl-run-head">
        <div className="crawl-run-text">
          <h2 className="crawl-section-title crawl-headline" id="crawl-run-title" tabIndex={-1} data-testid="crawl-headline">
            {pages.summary !== null ? crawlHeadline(pages.summary.statuses) : pages.answer === 'loading' ? 'Reading the pages…' : 'The pages could not be read'}
          </h2>
          {pages.stale ? (
            <p className="crawl-note" data-testid="crawl-summary-stale">
              {CRAWL_VIEW_TEXT.summaryStale}
            </p>
          ) : null}
          <p className="crawl-note crawl-run-meta">
            <span data-testid="crawl-run-state">{row.state}</span> · {row.progress} · <span data-testid="crawl-run-size">{row.size}</span> · <bdi dir="auto">{run.startUrl}</bdi>
          </p>
        </div>
        <div className="crawl-run-actions">
          <div className="seo-segmented crawl-tabs" role="group" aria-label="Run views">
            <button type="button" className="seo-segment" data-testid="crawl-tab-pages" aria-pressed={panel === 'pages'} onClick={() => onPanel('pages')}>
              {CRAWL_VIEW_TEXT.pagesTab}
            </button>
            <button type="button" className="seo-segment" data-testid="crawl-tab-structure" aria-pressed={panel === 'structure'} onClick={() => onPanel('structure')}>
              {CRAWL_VIEW_TEXT.structureTab}
            </button>
          </div>
          {row.canPause ? (
            <button type="button" className="panel-button" data-testid="crawl-pause" onClick={() => void act(crawlActions.pause(run.id))}>
              <span>{CRAWL_VIEW_TEXT.pause}</span>
            </button>
          ) : null}
          {row.resume.shown ? (
            <button type="button" className="panel-button" data-testid="crawl-resume" disabled={row.resume.disabled} aria-describedby={resumeNoteId} onClick={() => void act(crawlActions.resume(run.id))}>
              <span>{CRAWL_VIEW_TEXT.resume}</span>
            </button>
          ) : null}
          {row.canCancel ? (
            <button type="button" className="panel-button" data-testid="crawl-cancel" onClick={() => void act(crawlActions.cancel(run.id))}>
              <span>{CRAWL_VIEW_TEXT.cancel}</span>
            </button>
          ) : null}
          {panel === 'pages' ? (
            <button type="button" className="panel-button" data-testid="crawl-export" aria-disabled={exporting || undefined} onClick={() => void exportCsv()}>
              <span>{CRAWL_VIEW_TEXT.exportCsv}</span>
            </button>
          ) : null}
          <button ref={confirm.control} type="button" className="panel-button crawl-danger crawl-delete" data-testid="crawl-delete" disabled={!row.canDelete} aria-expanded={confirm.confirming} onClick={confirm.ask}>
            <span>{CRAWL_VIEW_TEXT.delete}</span>
          </button>
        </div>
      </div>
      {confirm.confirming ? (
        <div className="crawl-confirm" role="group" aria-label={CRAWL_VIEW_TEXT.deleteConfirm}>
          <span>{CRAWL_VIEW_TEXT.deleteConfirm}</span>
          <button
            type="button"
            className="panel-button crawl-danger"
            data-testid="crawl-delete-confirm"
            onClick={() => {
              confirm.end();
              void act(crawlActions.delete(run.id));
            }}
          >
            <span>{CRAWL_VIEW_TEXT.delete}</span>
          </button>
          <button ref={confirm.keep} type="button" className="panel-button" data-testid="crawl-delete-keep" onClick={confirm.end}>
            <span>Keep</span>
          </button>
        </div>
      ) : null}
      {run.note !== undefined ? <p className="crawl-note">{run.note}</p> : null}
      <p className="crawl-note" id={resumeNoteId}>
        {row.resume.shown ? row.resume.note : null}
      </p>
      <p className="crawl-note" role="status" data-testid="crawl-pages-note">
        {note}
      </p>
      {refreshKey === null ? null : panel === 'pages' ? <SitePages pages={pages} startUrl={run.startUrl} onOpenUrl={onOpenUrl} /> : <SiteStructure runId={run.id} refreshKey={refreshKey} onOpenUrl={onOpenUrl} />}
    </section>
  );
}

/** The App slot: the crawl sheet while it is open. */
export function CrawlSheet({ tab, historySeq, onOpen }: HelpSheetProps & { readonly tab: (HelpSheetProps['tab'] & { readonly url?: string }) | undefined }) {
  const { open, request } = useCrawlSheet();
  const view = useCrawlView(open);
  const [said, setSaid] = useState<readonly CrawlSaid[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [panel, setPanel] = useState<'pages' | 'structure'>('pages');
  const latestOnOpen = useRef(onOpen);
  latestOnOpen.current = onOpen;
  const tabUrl = tab?.url;
  const latestTabUrl = useRef(tabUrl);
  latestTabUrl.current = tabUrl;
  const [initial, setInitial] = useState<CrawlForm>(() => crawlFormFor(null));

  // Each open request: the other sheets close (one at a time), the form starts from the asked site or the active tab's.
  useEffect(() => {
    if (!open || request === null) return;
    if (!askSettingsToClose()) {
      closeCrawl();
      return;
    }
    closeProjects();
    closeScreenshotEditor();
    latestOnOpen.current();
    setInitial(crawlFormFor(request.startUrl ?? latestTabUrl.current, request.scope ?? 'host'));
    setSaid([]);
  }, [open, request]);
  // A line about a run clears once main's view moves that run on (start, pause and resume lines never outlive the state they were about).
  useEffect(() => {
    if (!said.every((line) => crawlSaidHolds(line, view))) setSaid(said.filter((line) => crawlSaidHolds(line, view)));
  }, [said, view]);
  // Another sheet opening closes this one.
  useEffect(() => onSettingsOpened(closeCrawl), []);
  useEffect(() => onScreenshotEditorOpened(closeCrawl), []);
  useEffect(() => onProjectsOpened(closeCrawl), []);
  useSeqChange(historySeq, closeCrawl);
  // Another tab, or a new document in this one, closes it (as the Help sheets): the page shows again.
  const pageKey = tab ? `${tab.id} ${tab.documentSeq}` : '';
  const seenPage = useRef(pageKey);
  useEffect(() => {
    if (seenPage.current !== pageKey && seenPage.current !== '') closeCrawl();
    seenPage.current = pageKey;
  }, [pageKey]);
  // The run shown: the one chosen, else the running one, else the newest.
  const runs = view?.runs ?? [];
  const shown = runs.find((run) => run.id === selected) ?? runs.find((run) => run.id === view?.activeRunId) ?? runs[0] ?? null;
  const shownId = shown?.id ?? null;
  const latestShownId = useRef(shownId);
  latestShownId.current = shownId;
  const say = useCallback<Say>((next, by) => setSaid((lines) => crawlSaidNext(lines, next, by, latestShownId.current)), []);
  // The run shown was deleted with focus on its controls: focus goes to the result shown in its place, or to the
  // form, never to the page's body, out of reach of the sheet's Esc. Focus the user has moved stays.
  const sheet = useRef<HTMLDivElement>(null);
  const wasShown = useRef(shownId);
  const wasShownGone = wasShown.current !== null && !runs.some((run) => run.id === wasShown.current);
  useEffect(() => {
    wasShown.current = shownId;
    if (!wasShownGone || (document.activeElement !== null && document.activeElement !== document.body)) return;
    sheet.current?.querySelector<HTMLElement>(shownId === null ? '.crawl-start-url' : '.crawl-headline')?.focus();
  }, [shownId, wasShownGone]);
  const openUrl = useCallback((url: string) => void openInTab(url, { close: closeCrawl, navigate: actions.navigate }), []);

  const mark = useRefreshMark(open ? shown : null);
  if (!open) return null;
  // The shown run's views read once its mark is set, and again only when the mark moves.
  const refreshKey = mark !== null && shown !== null && mark.runId === shown.id ? `${mark.state} ${mark.pages} ${mark.at}` : null;
  return (
    <HelpSheetFrame testId="crawl-view" title={CRAWL_VIEW_TEXT.title} closeLabel={CRAWL_VIEW_TEXT.close} focusSeq={request?.seq ?? 0} onClose={closeCrawl}>
      <div ref={sheet} className="crawl">
        <p className="crawl-status" role="status" aria-live="polite" data-testid="crawl-status">
          {crawlSaidShown(said, shownId)?.text}
        </p>
        <StartForm view={view} initial={initial} projectId={request?.projectId ?? null} say={say} />
        {view === null ? <p className="crawl-note">Loading…</p> : null}
        {view !== null && runs.length === 0 ? <p className="crawl-note">{CRAWL_VIEW_TEXT.noRuns}</p> : null}
        {runs.length > 1 && shown !== null ? (
          <label className="crawl-runs">
            <span>{CRAWL_VIEW_TEXT.runs}</span>
            <select className="crawl-select" data-testid="crawl-run-pick" value={shown.id} onChange={(event) => setSelected(event.target.value)}>
              {runs.map((run) => (
                <option key={run.id} value={run.id}>
                  {runPickText(run)}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {view !== null && shown !== null ? <RunResult key={shown.id} run={shown} view={view} refreshKey={refreshKey} panel={panel} onPanel={setPanel} onOpenUrl={openUrl} say={say} /> : null}
        <CrawlNotes />
      </div>
    </HelpSheetFrame>
  );
}
