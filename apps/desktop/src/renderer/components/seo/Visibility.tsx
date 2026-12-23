import { useSheetFlash, useSheetStatus } from './sheet-status';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import type { SeoAudit } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import type { IntentAnswer } from '@app/specs/intent-classifier.spec';
import { PROBE_DISCLOSURE, type ProbeAgentId } from '@app/specs/visibility-probes.spec';
import type { ProbesState } from '@app/specs/visibility-probes.schema';
import { isWebUrl } from '@app/specs/web-url.spec';
import { useFocusKept } from '../../hooks/useFocusKept';
import { PAGE_CHANGED_MESSAGE, pageRefOf } from '@app/specs/page-ref.spec';
import { serpActions, useIntentState, useProbes } from '../../hooks/useSerp';
import { RobotIcon, SearchIcon, StopIcon, WarningGlyph } from '../../icons';
import { intentChip } from '../../serp-view';
import { isolatedTooltip } from '../../seo-view';
import { CLASSIFY_QUERY_MAX, classifyQueryInput, probeComparison, probeDifferences, probeNotes, probeSummary, probeTable, type ProbeCell, type ProbeColumn, type ProbeDifferences, type ProbeTable } from '../../visibility-view';
import { AiReadiness } from './AiReadiness';
import { PageText, Section } from './parts';
import { StatusMark } from '../StatusMark';
import { EnableIntent } from './Serp';
import { KeptDetails, useKept } from './SheetSection';
import '../../seo-sheet.css';
import '../../visibility-panel.css';

// The Visibility panel (acceptance `serp-panels.feature.md`): "Run visibility probes" for the active
// tab's page, with the disclosure shown before it; while it runs, Stop; then each crawler that differs with
// the facts that do, and the ones that match on one line; every fact, one crawler beside the browser at a
// time (a chip per crawler, a row per fact), with the notes on cut content, the AI crawlers' modelled
// directives and robots.txt as served to frost, a disclosure away. A query box
// classifies any typed query on this device. It renders from `serp.watchProbes` alone, never waiting
// for the audit. Server-derived text (URLs, directives) is React text. Phase 9 Task 8 mounts the
// AI-readiness section at the top (`ai-readiness.feature.md`, AI readiness views): it reads the tab's
// ready audit when there is one (pending until then) and the same probe run as the table.

/** A column's header: the agent's label, with `*` where its directives are frost's model. */
function AgentHeader({ column }: { readonly column: ProbeColumn }) {
  return (
    <th
      scope="col"
      data-testid="visibility-column"
      data-agent={column.agent}
      data-differs={column.differs}
      data-modelled={column.modelled}
      title={column.modelled ? 'Meta robots and X-Robots-Tag rows: frost’s model (see the note below)' : undefined}
    >
      {column.label}
      {column.modelled ? <span aria-hidden="true">*</span> : null}
    </th>
  );
}

function ProbeCellView({ agent, cell }: { readonly agent: ProbeAgentId; readonly cell: ProbeCell }) {
  return (
    <td data-testid="visibility-cell" data-agent={agent} data-diff={cell.diff} title={cell.title === undefined ? undefined : isolatedTooltip(cell.title)}>
      {cell.mono ? <PageText value={cell.text} className="seo-mono" /> : cell.text}
      {cell.diff ? <span className="visually-hidden"> (differs from the browser)</span> : null}
    </td>
  );
}

/**
 * The run compared one crawler at a time (`serp-panels.feature.md`, Decisions: the probes compare one agent
 * with the browser at a time): a chip per crawler, marked with how many facts differ, and a three-column
 * table (Fact, the browser, the chosen crawler) that fits the panel at every width.
 */
function ProbeResults({ table }: { readonly table: ProbeTable }) {
  // `null`: the comparison's own choice (the first crawler that differs).
  const [chosen, setChosen] = useKept<ProbeAgentId | null>('probe-agent', null);
  const [diffFirst, setDiffFirst] = useKept('probe-differences', true);
  const tableId = useId();
  const comparison = probeComparison(table, chosen);
  if (comparison === null) return null;
  const { baseline, column } = comparison;
  return (
    <>
      <div className="seo-chips visibility-agents" role="group" aria-label="Compare with the browser">
        {comparison.choices.map((choice) => (
          <button
            key={choice.agent}
            type="button"
            className="seo-chip-button"
            data-testid="visibility-agent"
            data-agent={choice.agent}
            data-differs={choice.differences > 0}
            data-differences={choice.differences}
            data-modelled={choice.modelled}
            aria-pressed={choice.agent === column.agent}
            aria-controls={tableId}
            onClick={() => setChosen(choice.agent)}
          >
            <span>{choice.label}</span>
            {choice.differences > 0 ? (
              <span className="visibility-agent-differs">
                <WarningGlyph />
                <span aria-hidden="true">{choice.differences}</span>
                <span className="visually-hidden">
                  , differs from the browser in {choice.differences} {choice.differences === 1 ? 'fact' : 'facts'}
                </span>
              </span>
            ) : null}
          </button>
        ))}
      </div>
      <button type="button" className="seo-chip-button" aria-pressed={diffFirst} onClick={() => setDiffFirst(!diffFirst)}>
        Differences first
      </button>
      <table className="visibility-table" id={tableId} data-testid="visibility-table" data-agent={column.agent}>
        <caption className="visually-hidden">{`${column.label} compared with the browser`}</caption>
        <thead>
          <tr>
            <th scope="col">Fact</th>
            <AgentHeader column={baseline} />
            <AgentHeader column={column} />
          </tr>
        </thead>
        <tbody>
          {(diffFirst ? [...comparison.rows].sort((a, b) => Number(b.cell.diff) - Number(a.cell.diff)) : comparison.rows).map((row) => (
            <tr key={row.fact} data-testid="visibility-fact" data-fact={row.fact}>
              <th scope="row">{row.label}</th>
              <ProbeCellView agent={baseline.agent} cell={row.baseline} />
              <ProbeCellView agent={column.agent} cell={row.cell} />
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Notes({ probes }: { readonly probes: ProbesState }) {
  const notes = probeNotes(probes);
  return (
    <>
      {notes.truncated ? (
        <p className="seo-note" data-testid="visibility-truncated-note">
          {notes.truncated}
        </p>
      ) : null}
      {notes.modelled ? (
        <p className="seo-note" data-testid="visibility-modelled-note">
          <span aria-hidden="true">* </span>
          {notes.modelled}
        </p>
      ) : null}
      {notes.robots.length > 0 ? (
        <div className="visibility-robots" data-testid="visibility-robots">
          <ul className="visibility-robots-list" aria-label="robots.txt files">
            {notes.robots.map((file) => (
              <li key={file.url} className="visibility-robots-file">
                <PageText value={file.url} className="seo-mono" />
                <span className="seo-note">{` · ${file.text}`}</span>
              </li>
            ))}
          </ul>
          <p className="seo-note" data-testid="visibility-robots-note">
            {notes.robotsNote}
          </p>
        </div>
      ) : null}
    </>
  );
}

/** Agents by name on one line, `*` where their directives are frost's model, each with its reason if it has one. */
function AgentNames({ label, agents, testId }: { readonly label: string; readonly agents: readonly (ProbeColumn & { readonly why?: string | null })[]; readonly testId: string }) {
  if (agents.length === 0) return null;
  return (
    <p className="visibility-names" data-testid={testId}>
      <strong>{label}</strong>
      <span>{agents.map((agent) => `${agent.label}${agent.modelled ? '*' : ''}${agent.why ? ` (${agent.why})` : ''}`).join(', ')}</span>
    </p>
  );
}

function Differences({ found }: { readonly found: ProbeDifferences }) {
  return (
    <>
      {found.browser === null ? null : (
        <p className="visibility-names" data-testid="visibility-browser-problem">
          <strong>The browser’s own request, which the agents are compared with</strong>
          <span>{found.browser}</span>
        </p>
      )}
      {found.differ.length === 0 ? null : (
        <ul className="visibility-differ" aria-label="Agents that differ from the browser">
          {found.differ.map((agent) => (
            <li key={agent.agent} data-testid="visibility-differs" data-agent={agent.agent}>
              <h4 className="visibility-differ-name">
                <StatusMark status="warning" />
                <span>
                  {agent.label}
                  {agent.modelled ? '*' : ''}
                </span>
              </h4>
              <dl>
                {agent.facts.map((fact) => (
                  <div key={fact.fact} data-testid="visibility-difference" data-fact={fact.fact}>
                    <dt>{fact.label}</dt>
                    <dd title={fact.title === undefined ? undefined : isolatedTooltip(fact.title)}>
                      {fact.from === null ? null : (
                        <>
                          <span className="visually-hidden">Browser: </span>
                          {fact.mono ? <PageText value={fact.from} className="seo-mono" /> : fact.from}
                          <span aria-hidden="true"> → </span>
                          <span className="visually-hidden">, this agent: </span>
                        </>
                      )}
                      <strong>{fact.mono ? <PageText value={fact.to} className="seo-mono" /> : fact.to}</strong>
                    </dd>
                  </div>
                ))}
              </dl>
              {agent.limit === null ? null : (
                <p className="seo-note" data-testid="visibility-limit">
                  {agent.limit}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      <AgentNames label="No difference in the facts compared" agents={found.same} testId="visibility-same" />
      <AgentNames label="No difference in the part read" agents={found.sameInPart} testId="visibility-same-in-part" />
      <AgentNames label="Page could not be compared" agents={found.unread} testId="visibility-unread" />
      <AgentNames label="Not compared yet" agents={found.waiting} testId="visibility-waiting" />
      <AgentNames label="Stopped before it could be compared" agents={found.stopped} testId="visibility-stopped" />
    </>
  );
}

/** A run's result: where it stands, the agents that differ and how, and every fact a disclosure away. */
function Result({ tabId, probes, table, found, summary, stop }: { readonly tabId: number; readonly probes: ProbesState; readonly table: ProbeTable; readonly found: ProbeDifferences; readonly summary: RefObject<HTMLHeadingElement | null>; readonly stop: RefObject<HTMLButtonElement | null> }) {
  return (
    <section className="sheet-card visibility-result" data-testid="visibility-result">
      <header className="visibility-result-head">
        <h3 ref={summary} tabIndex={-1} className="sheet-section-title" data-testid="visibility-summary" data-status={probes.status} aria-live="polite">
          {probeSummary(probes)}
        </h3>
        {probes.status === 'running' ? (
          <button ref={stop} type="button" className="seo-toggle" data-testid="visibility-stop" onClick={() => void serpActions.stopProbes(tabId)}>
            <StopIcon />
            <span>Stop</span>
          </button>
        ) : null}
      </header>
      <Differences found={found} />
      <KeptDetails id="visibility-all" className="sheet-details visibility-all" data-testid="visibility-all">
        <summary>All facts, one agent at a time</summary>
        <ProbeResults key={tabId} table={table} />
        <Notes probes={probes} />
      </KeptDetails>
    </section>
  );
}

function Probes({ tab, probes }: { readonly tab: TabState; readonly probes: ProbesState | null }) {
  const page = `${tab.id}:${tab.documentSeq}:${tab.url.split('#')[0]}`;
  // The page whose run could not start (so the line resets with the page).
  const [refusedPage, setRefusedPage] = useState<string | null>(null);
  const summary = useRef<HTMLHeadingElement>(null);
  const stop = useRef<HTMLButtonElement>(null);
  const run = useRef<HTMLButtonElement>(null);
  /** The page whose Run was just pressed here: its result comes into view once there is one. */
  const pressed = useRef<string | null>(null);
  /** Which press of Run is the last: an earlier one that ends later says nothing. */
  const presses = useRef(0);
  const refused = refusedPage === page;
  const say = useSheetFlash();
  const onWebPage = isWebUrl(tab.url) && tab.error === null && !tab.crashed;
  const running = probes?.status === 'running';
  const table = probes ? probeTable(probes) : null;
  const found = probes ? probeDifferences(probes) : null;
  const shown = table !== null && found !== null;
  // A run started here: its result to the top, and focus from Run to Stop, unless it went elsewhere.
  useEffect(() => {
    if (!shown || !running || pressed.current !== page) return;
    pressed.current = null;
    if (document.activeElement !== run.current) return;
    summary.current?.closest('section')?.scrollIntoView({ block: 'start' });
    stop.current?.focus({ preventScroll: true });
  }, [shown, running, page]);
  const status = !onWebPage ? 'Probes run on web pages (http and https) only.' : refused ? 'The probes could not start on this tab.' : probes ? probeSummary(probes) : 'Looking for a run of this page…';
  return (
    <>
      {shown && probes ? <Result tabId={tab.id} probes={probes} table={table} found={found} summary={summary} stop={stop} /> : null}
      <Section title="Visibility probes" testId="visibility-probes">
        {/* Above the button that starts a run, whole, before the first run and after it. */}
        <p className="seo-note visibility-disclosure" tabIndex={-1} data-testid="visibility-disclosure">
          {PROBE_DISCLOSURE}
        </p>
        <div className="seo-panel-tools">
          <button
            ref={run}
            type="button"
            className="seo-toggle"
            data-testid="visibility-run"
            disabled={!onWebPage}
            aria-disabled={running || undefined}
            onClick={() => {
              if (running) return;
              setRefusedPage(null);
              pressed.current = page;
              const press = ++presses.current;
              void serpActions.runProbes(pageRefOf(tab)).then((outcome) => {
                if (outcome === 'page-changed') say(PAGE_CHANGED_MESSAGE);
                if (outcome === 'started' || press !== presses.current) return;
                pressed.current = null;
                if (outcome === 'not-started') setRefusedPage(page);
              });
            }}
          >
            <RobotIcon />
            <span>{running ? 'Probing…' : shown ? 'Run again' : 'Run visibility probes'}</span>
          </button>
        </div>
        {shown ? (
          // The result says where the run stands; here only what keeps another from starting.
          <p className="seo-checks-summary" role="status" data-testid="visibility-refused" hidden={onWebPage && !refused}>
            {onWebPage && !refused ? '' : status}
          </p>
        ) : (
          <p className="seo-checks-summary" data-testid="visibility-summary" data-status={probes?.status ?? 'loading'} aria-live="polite">
            {status}
          </p>
        )}
      </Section>
    </>
  );
}

/** The query box: classifies any typed query on this device (`serp.classify`, local only). */
export function QueryIntent() {
  const [value, setValue] = useState('');
  const [answer, setAnswer] = useState<IntentAnswer | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const [intentState, refreshIntent] = useIntentState(asked);
  // Only the latest query's answer is shown: an earlier one that answers late is dropped.
  const seq = useRef(0);
  const chip = intentChip(answer);
  const classify = (query: string) => {
    const mine = ++seq.current;
    setAsked(query);
    // The shown answer always belongs to `asked`: the previous query's never shows beside this one.
    setAnswer(null);
    void serpActions.classify(query).then((next) => {
      if (mine === seq.current) setAnswer(next ?? { state: 'unavailable' });
    });
  };
  // What the panel shows as a model that was asked for some queries ago finishes downloading.
  const shown = useRef({ asked, ready: false });
  shown.current = { asked, ready: chip.kind === 'ready' };
  const enabled = () => {
    refreshIntent();
    if (shown.current.asked !== null && !shown.current.ready) classify(shown.current.asked);
  };
  return (
    <Section title="Query intent" testId="visibility-intent">
      <form
        className="visibility-query"
        onSubmit={(event) => {
          event.preventDefault();
          const query = classifyQueryInput(value);
          if (query !== null) classify(query);
        }}
      >
        <label className="seo-search">
          <SearchIcon />
          <input
            type="search"
            className="seo-search-input"
            data-testid="visibility-query-input"
            placeholder="Type any search query"
            aria-label="Query to classify"
            value={value}
            maxLength={CLASSIFY_QUERY_MAX}
            spellCheck={false}
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
        <button type="submit" className="panel-button" data-testid="visibility-classify" disabled={classifyQueryInput(value) === null}>
          <span>Classify</span>
        </button>
      </form>
      {chip.kind === 'ready' ? (
        <p className="serp-intent" data-testid="visibility-intent-result" data-state="ready">
          <span className="serp-intent-chip" data-testid="visibility-intent-label" title={chip.definition}>
            {chip.label}
          </span>
          <span className="serp-intent-confidence">
            <span className="visually-hidden">Confidence </span>
            <span data-testid="visibility-intent-confidence">{chip.confidence}</span>
          </span>
          {asked ? <PageText value={asked} className="serp-intent-query" /> : null}
        </p>
      ) : chip.kind === 'state' ? (
        <div data-testid="visibility-intent-result" data-state={chip.state}>
          <p className="seo-note">{chip.message}</p>
          {chip.enable ? (
            <EnableIntent testId="visibility-enable-intent" onDone={enabled} />
          ) : null}
        </div>
      ) : intentState === 'model-missing' ? (
        <EnableIntent testId="visibility-enable-intent" onDone={enabled} />
      ) : (
        <p className="seo-note">Classified on this device; the query never leaves it.</p>
      )}
    </Section>
  );
}

/** Where focus goes when its control does: to what the run found, a disclosure's own row, or the words above Run (never Run: it sends requests). */
function focusAfter(panel: HTMLElement | null, near: Element): HTMLElement | null | undefined {
  return near.closest('details')?.querySelector('summary') ?? panel?.querySelector<HTMLElement>(near.closest('.visibility-result') ? 'h3[data-testid="visibility-summary"]' : '.visibility-disclosure');
}

/** `audit`: the tab's ready audit as the sidebar shows it (`null`: none yet). */
export function Visibility({ tab, audit }: { readonly tab: TabState; readonly audit: SeoAudit | null }) {
  const probes = useProbes(tab);
  const panel = useRef<HTMLDivElement>(null);
  useFocusKept(panel, (near) => focusAfter(panel.current, near));
  useSheetStatus(probes === null ? 'Looking for probes…' : probes.status === 'running' ? 'Probes running…' : probes.status === 'done' ? 'Probes complete' : probes.status === 'stopped' ? 'Probes stopped' : 'Probes not run');
  return (
    <div ref={panel} className="visibility" data-testid="visibility-panel">
      <AiReadiness audit={audit} probes={probes} />
      <Probes tab={tab} probes={probes} />
      <KeptDetails id="query-intent" className="sheet-details">
        <summary>Query intent</summary>
        <QueryIntent />
      </KeptDetails>
    </div>
  );
}
