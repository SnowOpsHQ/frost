import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { AI_ANSWER_RETENTION_LABELS, AI_ANSWER_RETENTIONS, AI_ANSWERS_LIMITS, AI_ANSWERS_VIEW_TEXT as TEXT, aiAnswerRetentionDeletes, type AiAnswerRetention } from '@app/specs/ai-answers.spec';
// Type-only from the Zod spec (its schemas must stay out of this bundle: strict Trusted Types).
import type { AiAnswerRecord, AiAnswerSummary, AiAnswersView } from '@app/specs/ai-answers.schema';
import { AI_SEARCH_VIA_SETTINGS, type AiSearchEngine, type AiSearchViaSetting } from '@app/specs/ai-search.spec';
import { aiAnswersPaletteSources } from '../../ai-answers-palette';
import { askControl, citationRows, citedHeadline, engineCaveat, engineChoices, engineLabel, engineNote, engineShortLabel, engineToAsk, marksShown, openInTab, positionText, runAnswerText, settingResultText, sourceMarks, sourcesText, viaChoiceDisabled, watchedDomainOf, whenText } from '../../ai-answers-view';
import { useFocusKept } from '../../hooks/useFocusKept';
import { useInlineConfirm } from '../../hooks/useInlineConfirm';
import { useSeqChange } from '../../hooks/useSeqChange';
import { ChevronIcon } from '../../icons';
import { actions } from '../../ipc';
import { registerPaletteActions } from '../../palette/registry';
import { closeScreenshotEditor, onScreenshotEditorOpened } from '../../screenshot-editor';
import { askSettingsToClose, onSettingsOpened } from '../../settings-open';
import { closeProjects, onProjectsOpened } from '../changes/projects-sheet';
import { closeCrawl, onCrawlOpened } from '../crawl/crawl-sheet';
import { HelpSheetFrame, type HelpSheetProps } from '../ShortcutsView';
import { aiAnswersActions } from './ai-answers-actions';
import { closeAiAnswers, openAiAnswers, useAiAnswersSheet } from './ai-answers-sheet';
import { AiAnswer } from './AiAnswer';
import '../../ai-answers.css';

// The AI answers sheet (Phase 12 Task 9, SL-046/084; acceptance `ai-answers.feature.md`, Renderer; plan
// Decision 9). Over the page column like the Help sheets (one sheet at a time), it holds:
// - its header chooses Answers or Settings;
// - "Ask AI engines", at the foot of Answers: a question and an engine (the default, or one main says is usable), the cost note
//   (`DATA_SPEND_NOTE`) always shown, and Ask, which asks first (the note again, the engine, Send or Cancel).
//   Only Send calls main (`aiAnswers.run`): a user action, no approval card. Main refuses anyway while the
//   engine's provider is gated off (as shipped: `LEGAL_GATE_NOTE`), and Ask is disabled with that note.
// - the kept answers (newest first, paged) as a table under how many of them cite the watched domain (by
//   default the active tab's registrable domain): each with its sources in order, that domain's marked, and
//   the chosen one open under its question (`AiAnswer.tsx`, inert text); Delete and Delete all (each asks
//   first), the note that an answer inside a chat follows the chat's retention;
// - settings: the retention, each engine's via (`api` or off; `api` disabled while its gate is closed) and
//   the default engine.
// Everything from an engine is React text; links open only through "Open in tab".

// The palette's AI answers actions, once per module instance.
const unregisterPaletteActions = registerPaletteActions(...aiAnswersPaletteSources({ open: (request) => openAiAnswers(request) }));
import.meta.hot?.dispose(unregisterPaletteActions);

type Shown = Omit<AiAnswerRecord, 'id'> & { readonly id: number | null };

/** Now, and once something asked for has come: whether focus is still where it waits (the user has not moved it). */
function focusWaits(): () => boolean {
  const waiting = document.activeElement;
  return () => document.activeElement === waiting;
}

function AskForm({ view, visible, focusSeq, say, onAnswer }: { readonly view: AiAnswersView | null; /** Answers is the view shown (a hidden field takes no focus). */ readonly visible: boolean; readonly focusSeq: number | null; /** `take`: focus goes to what is said, or to the answer. */ readonly say: (text: string | null, take?: boolean) => void; readonly onAnswer: (answer: Shown, take: boolean) => void }) {
  const [query, setQuery] = useState('');
  const [engine, setEngine] = useState<AiSearchEngine | ''>('');
  /** The question asked before sending, and the engine it names: that one is sent to, whatever the default has become. */
  const [confirming, setConfirming] = useState<{ readonly engine: AiSearchEngine | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const ask = useRef<HTMLButtonElement>(null);
  const confirmation = useRef<HTMLDivElement>(null);
  const questionId = useId();
  /** The request whose focus was given: a look at the settings and back asks for none. */
  const focused = useRef<number | null>(null);
  const noteId = useId();
  const caveatId = useId();
  const costId = useId();
  const control = askControl(view, engine, query);
  const choices = engineChoices(view);
  const asked = engineToAsk(view, engine);
  // The options name the engine only (a long label was cut); the caveat its label carries shows beside the select.
  const caveat = engineCaveat(asked);
  // The engine named can no longer be asked: its question goes for good, and Ask asks afresh.
  const named = confirming?.engine ?? null;
  const gone = named !== null && view !== null && !view.engines.some((entry) => entry.engine === named && entry.usable);
  useEffect(() => {
    if (gone) setConfirming(null);
  }, [gone]);
  // Bring the cost and the question into view together, without arming Send on Enter.
  useEffect(() => {
    if (confirming) confirmation.current?.focus();
  }, [confirming]);
  const cancel = () => {
    setConfirming(null);
    input.current?.focus();
  };
  // After the frame's own focus (its heading): parents' effects run after their children's.
  useEffect(() => {
    if (focusSeq === null || !visible || focused.current === focusSeq) return;
    focused.current = focusSeq;
    queueMicrotask(() => input.current?.focus());
  }, [focusSeq, visible]);
  const send = async (to: AiSearchEngine | null) => {
    setConfirming(null);
    // Send goes with its question: focus waits on Ask (busy, it asks nothing) for what comes back.
    ask.current?.focus();
    if (control.disabled || busy) return;
    const waits = focusWaits();
    setBusy(true);
    say(null);
    const answer = await aiAnswersActions.run(to === null ? { query } : { query, engine: to });
    setBusy(false);
    if (answer?.status === 'ok') onAnswer(answer.answer, waits());
    else say(runAnswerText(answer), waits());
  };
  return (
    <section className="ai-answers-foot" aria-label={TEXT.askTitle}>
      <form
        className="ai-answers-form"
        onSubmit={(event) => {
          event.preventDefault();
          // Busy (aria-disabled, still focusable): drawn disabled, so it asks nothing.
          if (!busy && !control.disabled) setConfirming({ engine: asked });
        }}
      >
        <input
          ref={input}
          className="ai-answers-input ai-answers-question"
          data-testid="ai-answers-query"
          type="text"
          aria-label={TEXT.queryLabel}
          placeholder={TEXT.queryPlaceholder}
          maxLength={AI_ANSWERS_LIMITS.maxQueryChars}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setConfirming(null);
          }}
        />
        <select
          className="ai-answers-select"
          data-testid="ai-answers-engine"
          aria-label={TEXT.engineLabel}
          aria-describedby={caveat === null ? undefined : caveatId}
          value={engine}
          onChange={(event) => {
            setEngine(event.target.value as AiSearchEngine | '');
            setConfirming(null);
          }}
        >
          <option value="">{TEXT.defaultEngineChoice}</option>
          {choices.map((choice) => (
            <option key={choice.engine} value={choice.engine} disabled={choice.disabled}>
              {choice.label}
            </option>
          ))}
        </select>
        <button ref={ask} type="submit" className="panel-button panel-button-primary" data-testid="ai-answers-ask" disabled={control.disabled} aria-describedby={`${noteId} ${costId}`} aria-disabled={busy || undefined}>
          <span>{TEXT.ask}</span>
        </button>
      </form>
      {caveat !== null ? (
        <p className="ai-answers-note" id={caveatId} data-testid="ai-answers-engine-caveat">
          {caveat}
        </p>
      ) : null}
      <p className="ai-answers-note" id={noteId} data-testid="ai-answers-ask-note">
        {control.note}
      </p>
      {confirming !== null && !gone && !control.disabled ? (
        <div
          ref={confirmation}
          className="ai-answers-confirm ai-answers-confirm-box"
          role="group"
          tabIndex={-1}
          aria-label={TEXT.send}
          aria-describedby={questionId}
          data-testid="ai-answers-confirm"
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.stopPropagation();
            cancel();
          }}
        >
          <p className="ai-answers-note" id={questionId}>
            Send “<bdi dir="auto">{query}</bdi>” to {confirming.engine === null ? TEXT.defaultEngineChoice : engineLabel(confirming.engine)}? {TEXT.costNote}
          </p>
          <button type="button" className="panel-button panel-button-primary" data-testid="ai-answers-send" onClick={() => void send(confirming.engine)}>
            <span>{TEXT.send}</span>
          </button>
          <button type="button" className="panel-button" data-testid="ai-answers-cancel" onClick={cancel}>
            <span>{TEXT.cancel}</span>
          </button>
        </div>
      ) : null}
      <p className="ai-answers-note" id={costId} data-testid="ai-answers-cost-note">
        {TEXT.costNote}
      </p>
    </section>
  );
}

/** One answer as the table shows it: a kept one from the list, or the one shown that the list does not hold. */
interface TableRow {
  readonly id: number | null;
  readonly query: string;
  readonly engine: AiSearchEngine;
  readonly createdAt: number;
  readonly hosts: readonly string[];
}

function AnswerRow({ row, watched, open, onToggle, children }: { readonly row: TableRow; readonly watched: string | null; readonly open: boolean; readonly onToggle: () => void; /** The answer itself, while open. */ readonly children: ReactNode }) {
  const answerId = useId();
  const marks = sourceMarks(row.hosts, watched);
  const { marks: drawn, left } = marksShown(marks);
  const position = positionText(marks, watched);
  const cites = marks.some((mark) => mark.watched);
  return (
    <>
      <tr className="ai-answers-row-main" data-testid="ai-answers-row" data-open={open}>
        <th scope="row">
          <button type="button" className="ai-answers-pick" data-testid="ai-answers-pick" aria-expanded={open} aria-controls={open ? answerId : undefined} data-watched={cites ? 'true' : undefined} onClick={onToggle}>
            <bdi className="ai-answers-pick-query" dir="auto" title={row.query}>
              {row.query}
            </bdi>
            {cites ? <span className="visually-hidden">{` (cites ${watched}, ${TEXT.watched})`}</span> : null}
          </button>
        </th>
        <td>
          {engineShortLabel(row.engine)}
          <span className="ai-answers-when">{whenText(row.createdAt)}</span>
        </td>
        <td className="ai-answers-sources">
          <span className="visually-hidden">{sourcesText(marks.length)}</span>
          <span className="ai-answers-marks" aria-hidden="true">
            {drawn.map((mark) => (
              <span key={mark.n} className="ai-answer-mark" data-watched={mark.watched ? 'true' : undefined}>
                {mark.n}
              </span>
            ))}
            {left > 0 ? `+${left}` : null}
          </span>
        </td>
        <td className="ai-answers-position" data-testid="ai-answers-position">
          {position ?? (
            <>
              <span className="ai-answers-position-none">—</span>
              {/* Narrow: the sources column is left out, so their count stands here. */}
              <span className="ai-answers-position-count">{sourcesText(marks.length)}</span>
            </>
          )}
        </td>
        <td className="ai-answers-chevron">
          <ChevronIcon />
        </td>
      </tr>
      {open ? (
        <tr className="ai-answers-row-open" id={answerId}>
          <td colSpan={5}>{children}</td>
        </tr>
      ) : null}
    </>
  );
}

function Settings({ view, reload, say }: { readonly view: AiAnswersView | null; readonly reload: () => void; readonly say: (text: string | null) => void }) {
  // A retention that deletes now (shorter, or off) waits here until confirmed, like Delete all.
  const [pending, setPending] = useState<AiAnswerRetention | null>(null);
  const select = useRef<HTMLSelectElement>(null);
  // The question opens on the way back.
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (pending !== null) keep.current?.focus();
  }, [pending]);
  const chatNoteId = useId();
  if (view === null) return null;
  const setting = async (result: Promise<string | null>) => {
    say(settingResultText(await result));
    reload();
  };
  /** The question goes, its button with it: back to the select that raised it. */
  const answered = () => {
    setPending(null);
    select.current?.focus();
  };
  const saveRetention = (retention: AiAnswerRetention) => {
    answered();
    void aiAnswersActions.setRetention(retention).then((ok) => {
      say(ok ? null : 'The setting could not be saved.');
      reload();
    });
  };
  return (
    <section className="ai-answers-section" aria-labelledby="ai-answers-settings-title">
      <h2 className="ai-answers-section-title" id="ai-answers-settings-title" tabIndex={-1}>
        {TEXT.settingsTitle}
      </h2>
      <div className="ai-answers-settings-form">
        <label className="ai-answers-field">
          <span>{TEXT.retentionLabel}</span>
          <select
            ref={select}
            className="ai-answers-select"
            data-testid="ai-answers-retention"
            aria-describedby={chatNoteId}
            value={view.retention}
            onChange={(event) => {
              const retention = event.target.value as AiAnswerRetention;
              if (aiAnswerRetentionDeletes(view.retention, retention)) setPending(retention);
              else saveRetention(retention);
            }}
          >
            {AI_ANSWER_RETENTIONS.map((retention) => (
              <option key={retention} value={retention}>
                {AI_ANSWER_RETENTION_LABELS[retention]}
              </option>
            ))}
          </select>
        </label>
        <label className="ai-answers-field">
          <span>{TEXT.defaultEngineLabel}</span>
          <select className="ai-answers-select" data-testid="ai-answers-default-engine" value={view.defaultEngine ?? ''} onChange={(event) => void setting(aiAnswersActions.setDefaultEngine(event.target.value === '' ? null : (event.target.value as AiSearchEngine)))}>
            <option value="">{TEXT.noDefaultEngine}</option>
            {view.engines.map((engine) => (
              <option key={engine.engine} value={engine.engine} disabled={viaChoiceDisabled(engine, 'api')}>
                {engineShortLabel(engine.engine)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="ai-answers-note" id={chatNoteId} data-testid="ai-answers-chat-retention-setting-note">
        {TEXT.chatRetentionNote}
      </p>
      {pending !== null ? (
        <span className="ai-answers-confirm" role="group" aria-label={pending === 'off' ? TEXT.retentionOffConfirm : TEXT.retentionShorterConfirm} data-testid="ai-answers-retention-confirm-row">
          <span className="ai-answers-note">
            {AI_ANSWER_RETENTION_LABELS[pending]}: {pending === 'off' ? TEXT.retentionOffConfirm : TEXT.retentionShorterConfirm}
          </span>
          <button type="button" className="panel-button ai-answers-danger" data-testid="ai-answers-retention-confirm" onClick={() => saveRetention(pending)}>
            <span>{TEXT.retentionChange}</span>
          </button>
          <button ref={keep} type="button" className="panel-button" data-testid="ai-answers-retention-keep" onClick={answered}>
            <span>{TEXT.keep}</span>
          </button>
        </span>
      ) : null}
      <ul className="ai-answers-engines">
        {view.engines.map((engine) => (
          <li key={engine.engine} className="ai-answers-engine">
            <label className="ai-answers-field">
              <span>
                {engineShortLabel(engine.engine)} · {TEXT.viaLabel}
              </span>
              <select className="ai-answers-select" data-testid={`ai-answers-via-${engine.engine}`} value={engine.via ?? (engine.usable ? 'api' : 'off')} onChange={(event) => void setting(aiAnswersActions.setVia(engine.engine, event.target.value as AiSearchViaSetting))}>
                {AI_SEARCH_VIA_SETTINGS.map((via) => (
                  <option key={via} value={via} disabled={viaChoiceDisabled(engine, via)}>
                    {via === 'off' ? TEXT.viaOff : 'API'}
                  </option>
                ))}
              </select>
            </label>
            <p className="ai-answers-note" data-testid={`ai-answers-engine-note-${engine.engine}`}>
              {engineNote(engine)}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** `list`: from its start, so the rows there may be old; `more`: only what comes after them. */
const NOTHING_UNREAD = { settings: false, list: false, more: false, answer: false };

type SheetProps = HelpSheetProps & { readonly tab: (HelpSheetProps['tab'] & { readonly url?: string }) | undefined };

/** The App slot: the AI answers sheet while it is open. */
export function AiAnswersSheet(props: SheetProps) {
  const { open, request } = useAiAnswersSheet();
  return open ? <OpenAiAnswers {...props} request={request} /> : null;
}

/** One opening: what it read, asked and was answered goes with it, an answer that comes after it closed included. */
function OpenAiAnswers({ tab, historySeq, onOpen, request }: SheetProps & Pick<ReturnType<typeof useAiAnswersSheet>, 'request'>) {
  const [view, setView] = useState<AiAnswersView | null>(null);
  const [rows, setRows] = useState<AiAnswerSummary[]>([]);
  const [more, setMore] = useState(false);
  const [total, setTotal] = useState(0);
  /** Whether the list was ever read since the sheet opened, and whether its last read failed. */
  const [listRead, setListRead] = useState({ ever: false, failed: false });
  /** The answer open in the table. */
  const [shown, setShown] = useState<Shown | null>(null);
  /** The last question's answer, open or not: with keeping off nothing else holds it. */
  const [latest, setLatest] = useState<Shown | null>(null);
  /** What an action said. */
  const [status, setStatus] = useState<string | null>(null);
  /** The reads that failed last, each until it works: said after `status`. */
  const [unread, setUnread] = useState(NOTHING_UNREAD);
  const [watch, setWatch] = useState('');
  const confirmAll = useInlineConfirm();
  const resetConfirmAll = useRef(confirmAll.reset);
  resetConfirmAll.current = confirmAll.reset;
  const statusLine = useRef<HTMLParagraphElement>(null);
  const answers = useRef<HTMLTableElement>(null);
  /** What takes focus once it is drawn: the open answer's question, or the status line. */
  const takes = useRef<'answer' | 'status' | null>(null);
  const [panel, setPanel] = useState<'answers' | 'settings'>('answers');
  const latestOnOpen = useRef(onOpen);
  latestOnOpen.current = onOpen;
  const latestTabUrl = useRef(tab?.url);
  latestTabUrl.current = tab?.url;
  const watched = watchedDomainOf(watch);

  const show = useCallback(async (id: number) => {
    const record = await aiAnswersActions.get(id);
    if (record !== null) setShown(record);
    setUnread((was) => ({ ...was, answer: record === null }));
  }, []);

  const say = useCallback((text: string | null, take = false) => {
    if (take) takes.current = 'status';
    setStatus(text);
  }, []);
  useEffect(() => {
    if (takes.current === null) return;
    const target = takes.current === 'status' ? statusLine.current : (answers.current?.querySelector<HTMLElement>('.ai-answers-pick[aria-expanded="true"]') ?? null);
    takes.current = null;
    target?.focus();
  }, [status, shown]);

  const load = useCallback(async () => {
    const [nextView, page] = await Promise.all([aiAnswersActions.view(), aiAnswersActions.list({ limit: AI_ANSWERS_LIMITS.defaultPageSize })]);
    // A failed read keeps what was read before, and says so.
    if (nextView !== null) setView(nextView);
    setUnread((was) => ({ ...was, settings: nextView === null, list: page === null, more: false }));
    setListRead((was) => ({ ever: was.ever || page !== null, failed: page === null }));
    if (page === null) return;
    setRows(page.rows);
    setMore(page.more);
    setTotal(page.total);
    return page;
  }, []);

  /** Read again by hand, or after a setting that may have deleted some: an open answer no longer listed closes. */
  const refresh = async () => {
    const page = await load();
    if (page === undefined) return;
    const listed = (was: Shown | null) => (was === null || was.id === null || page.rows.some((row) => row.id === was.id) ? was : null);
    setShown(listed);
    setLatest(listed);
  };

  // Each open request: the other sheets close (one at a time); the answers are read again.
  useEffect(() => {
    if (request === null) return;
    if (!askSettingsToClose()) {
      closeAiAnswers();
      return;
    }
    closeProjects();
    closeScreenshotEditor();
    closeCrawl();
    latestOnOpen.current();
    setStatus(null);
    setUnread(NOTHING_UNREAD);
    resetConfirmAll.current();
    setPanel('answers');
    setWatch(watchedDomainOf(latestTabUrl.current) ?? '');
    void load().then((page) => {
      const newest = page?.rows[0];
      if (newest !== undefined) void show(newest.id);
      else setShown(null);
    });
  }, [request, load, show]);
  // Another sheet opening closes this one.
  useEffect(() => onSettingsOpened(closeAiAnswers), []);
  useEffect(() => onScreenshotEditorOpened(closeAiAnswers), []);
  useEffect(() => onProjectsOpened(closeAiAnswers), []);
  useEffect(() => onCrawlOpened(closeAiAnswers), []);
  useSeqChange(historySeq, closeAiAnswers);
  // Another tab, or a new document in this one, closes it (as the Help sheets): the page shows again.
  const pageKey = tab ? `${tab.id} ${tab.documentSeq}` : '';
  const seenPage = useRef(pageKey);
  useEffect(() => {
    if (seenPage.current !== pageKey && seenPage.current !== '') closeAiAnswers();
    seenPage.current = pageKey;
  }, [pageKey]);

  const openUrl = useCallback((url: string) => void openInTab(url, { close: closeAiAnswers, navigate: actions.navigate }), []);

  const showMore = async () => {
    const last = rows[rows.length - 1];
    if (last === undefined) return;
    const waits = focusWaits();
    const page = await aiAnswersActions.list({ beforeId: last.id, limit: AI_ANSWERS_LIMITS.defaultPageSize });
    setUnread((was) => ({ ...was, more: page === null }));
    if (page === null) return;
    const drawn = answers.current?.querySelectorAll('.ai-answers-pick').length ?? 0;
    const waiting = waits();
    flushSync(() => {
      setRows((was) => [...was, ...page.rows.filter((row) => !was.some((seen) => seen.id === row.id))]);
      setMore(page.more);
      setTotal(page.total);
    });
    // The last ones: Show more is gone, so focus goes on to the first of them.
    if (waiting && !page.more) answers.current?.querySelectorAll<HTMLElement>('.ai-answers-pick')[drawn]?.focus();
  };

  const deleteOne = async (id: number) => {
    setStatus(null);
    const waits = focusWaits();
    const ok = await aiAnswersActions.delete(id);
    say(ok ? 'Answer deleted.' : 'The answer could not be deleted.', waits());
    if (ok) {
      setShown(null);
      setLatest((was) => (was?.id === id ? null : was));
    }
    await load();
  };

  const deleteAll = async () => {
    confirmAll.end();
    setStatus(null);
    const waits = focusWaits();
    const ok = await aiAnswersActions.deleteAll();
    say(ok ? 'Every kept AI answer was deleted.' : 'The answers could not be deleted.', waits());
    if (ok) {
      const unkept = (was: Shown | null) => (was !== null && was.id !== null ? null : was);
      setShown(unkept);
      setLatest(unkept);
    }
    await load();
  };

  const sheet = useRef<HTMLDivElement>(null);
  // A control went with what it did: focus goes to the heading of its part, or to the question.
  useFocusKept(sheet, (near) => (near.closest('.ai-answers-foot') !== null ? sheet.current?.querySelector<HTMLElement>('.ai-answers-question') : (near.closest('.ai-answers-section')?.querySelector('h2') ?? statusLine.current)));

  const table: TableRow[] = rows.map(({ id, query, engine, createdAt, citedHosts }) => ({ id, query, engine, createdAt, hosts: citedHosts }));
  // The last answer, while it is not in the list (not kept, or newer than the list), has a row of its own on top.
  const unlisted = latest !== null && (latest.id === null || latest.id > (rows[0]?.id ?? 0)) ? latest : null;
  if (unlisted !== null) table.unshift({ id: unlisted.id, query: unlisted.query, engine: unlisted.engine, createdAt: unlisted.createdAt, hosts: citationRows(unlisted.citations, null).map((row) => row.host) });
  const said = [status, (unread.list || unread.more) && TEXT.listUnread, unread.settings && TEXT.settingsUnread, unread.answer && TEXT.answerUnread].filter(Boolean).join(' ');
  const toggle = (id: number | null, isOpen: boolean) => {
    if (isOpen) setShown(null);
    else if (unlisted !== null && unlisted.id === id) setShown(unlisted);
    else if (id !== null) void show(id);
  };
  return (
    <HelpSheetFrame
      testId="ai-answers-view"
      title={TEXT.title}
      closeLabel={TEXT.close}
      focusSeq={request?.focus === 'ask' ? -1 : (request?.seq ?? 0)}
      onClose={closeAiAnswers}
      actions={
        <div className="seo-segmented ai-answers-tabs" role="group" aria-label="View">
          <button type="button" className="seo-segment" data-testid="ai-answers-tab-answers" aria-pressed={panel === 'answers'} onClick={() => setPanel('answers')}>
            {TEXT.answersTitle}
          </button>
          <button type="button" className="seo-segment" data-testid="ai-answers-tab-settings" aria-pressed={panel === 'settings'} onClick={() => setPanel('settings')}>
            {TEXT.settingsTitle}
          </button>
        </div>
      }
    >
      <div ref={sheet} className="ai-answers">
        <p ref={statusLine} className="ai-answers-status" role="status" aria-live="polite" tabIndex={-1} data-testid="ai-answers-status">
          {said}
        </p>
        <div className="ai-answers-panel" hidden={panel !== 'answers'}>
          <section className="ai-answers-section" aria-labelledby="ai-answers-list-title">
            <div className="ai-answers-row ai-answers-row-spread">
              <h2 className="ai-answers-headline" id="ai-answers-list-title" tabIndex={-1} data-testid="ai-answers-headline">
                {listRead.ever ? citedHeadline(rows, { more, total }, watched) : TEXT.answersTitle}
              </h2>
              <label className="ai-answers-field ai-answers-field-inline">
                <span>{TEXT.watchLabel}</span>
                <input className="ai-answers-input" data-testid="ai-answers-watch" type="text" maxLength={AI_ANSWERS_LIMITS.maxDomainChars} placeholder={TEXT.watchPlaceholder} value={watch} onChange={(event) => setWatch(event.target.value)} />
              </label>
            </div>
            {listRead.ever && listRead.failed ? (
              <p className="ai-answers-note" data-testid="ai-answers-list-stale">
                {TEXT.listStale}
              </p>
            ) : null}
            {table.length > 0 ? (
              <table ref={answers} className="ai-answers-table">
                <thead>
                  <tr>
                    <th scope="col">{TEXT.queryLabel}</th>
                    <th scope="col">{TEXT.engineLabel}</th>
                    <th scope="col" className="ai-answers-sources">
                      {TEXT.sourcesColumn}
                    </th>
                    <th scope="col">{TEXT.positionColumn}</th>
                    <td />
                  </tr>
                </thead>
                <tbody>
                  {table.map((row) => {
                    const isOpen = shown !== null && shown.id === row.id;
                    return (
                      <AnswerRow key={row.id ?? 'unkept'} row={row} watched={watched} open={isOpen} onToggle={() => toggle(row.id, isOpen)}>
                        {isOpen ? <AiAnswer answer={shown} watched={watched} onOpenUrl={openUrl} onDelete={shown.id === null ? undefined : () => void deleteOne(shown.id!)} /> : null}
                      </AnswerRow>
                    );
                  })}
                </tbody>
              </table>
            ) : null}
            {more ? (
              <div className="ai-answers-row">
                <button type="button" className="panel-button" data-testid="ai-answers-more" onClick={() => void showMore()}>
                  <span>{TEXT.more}</span>
                </button>
                <span className="ai-answers-note">
                  {rows.length} of {total}
                </span>
              </div>
            ) : null}
            <div className="ai-answers-row ai-answers-keeping">
              <p className="ai-answers-note" data-testid="ai-answers-chat-retention-note">
                {TEXT.chatRetentionNote}
              </p>
              <button type="button" className="panel-button" data-testid="ai-answers-refresh" onClick={() => void refresh()}>
                <span>{TEXT.refresh}</span>
              </button>
              {confirmAll.confirming ? (
                <span className="ai-answers-confirm" role="group" aria-label={TEXT.deleteAllConfirm} data-testid="ai-answers-delete-all-confirm-row">
                  <span className="ai-answers-note">{TEXT.deleteAllConfirm}</span>
                  <button type="button" className="panel-button ai-answers-danger" data-testid="ai-answers-delete-all-confirm" onClick={() => void deleteAll()}>
                    <span>{TEXT.deleteAll}</span>
                  </button>
                  <button ref={confirmAll.keep} type="button" className="panel-button" data-testid="ai-answers-delete-all-keep" onClick={confirmAll.end}>
                    <span>{TEXT.keep}</span>
                  </button>
                </span>
              ) : (
                <button ref={confirmAll.control} type="button" className="panel-button ai-answers-danger" data-testid="ai-answers-delete-all" disabled={total === 0} onClick={confirmAll.ask}>
                  <span>{TEXT.deleteAll}</span>
                </button>
              )}
            </div>
          </section>
          <AskForm
            view={view}
            visible={panel === 'answers'}
            focusSeq={request?.focus === 'ask' ? request.seq : null}
            say={say}
            onAnswer={(answer, take) => {
              if (take) takes.current = 'answer';
              setShown(answer);
              setLatest(answer);
              if (answer.id === null) setStatus(view?.retention === 'off' ? TEXT.shownNotKept : TEXT.notKept);
              void load();
            }}
          />
        </div>
        {panel === 'settings' ? <Settings view={view} reload={() => void refresh()} say={setStatus} /> : null}
      </div>
    </HelpSheetFrame>
  );
}
