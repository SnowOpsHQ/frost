import { useSheetStatus } from './sheet-status';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { TabState } from '@app/specs/browser.spec';
import { INTENT_ENABLE_MESSAGES, INTENT_ENABLE_PROMPT, type IntentState } from '@app/specs/intent-classifier.spec';
import { PACK_UPDATE_MESSAGES, type PackUpdateOutcome } from '@app/specs/serp-selector-pack.spec';
import type { PackStatus, SerpTabState } from '@app/specs/serp-service.schema';
import type { SearchParams } from '@app/specs/serp-search-params.schema';
import type { SerpReady } from '@app/specs/serp-snapshot.schema';
import { useFocusKept } from '../../hooks/useFocusKept';
import { serpActions, useIntentState, useSerp } from '../../hooks/useSerp';
import { ReloadIcon } from '../../icons';
import { registerPaletteActions } from '../../palette/registry';
import { formatCount } from '../../seo-view';
import { requestSerpEditor } from '../../serp-editor-view';
import { serpPaletteSources } from '../../serp-palette';
import {
  compositionSegments,
  compositionSummary,
  domainLabels,
  domainSwitch,
  forgetSerp,
  intentChip,
  knownIntent,
  knownSerp,
  noOwnersText,
  ownerCountText,
  ownershipLabel,
  ownershipNote,
  ownershipRows,
  ownershipWords,
  unknownOwners,
  packStatusText,
  packUpdateLine,
  readAtText,
  resultRows,
  searchContext,
  serpFooter,
  truncatedNote,
  serpIsCurrent,
  searchShown,
  serpParams,
  serpStateView,
  type SerpStateView,
} from '../../serp-view';
import { knownProbes } from '../../visibility-view';
import { Flash, useFlash } from './actions';
import { PageText, Section } from './parts';
import { OpenInAi, SearchTools } from './SerpEditor';
import { useKept } from './SheetSection';
import { OutlineIcon, SerpIcon } from './serp-icons';
import '../../seo-sheet.css';
import '../../serp-panel.css';

// The SERP panel (acceptance `serp-panels.feature.md`): the tab's search parameters (with "Edit
// search" and "Track this search…", `SerpEditor.tsx`), "Open in" an AI engine (Phase 10 Task 10,
// `OpenInAi`: on the user's click only), the query's intent, the result page as one map (who owns
// it, what it is made of, its results in page order), the outlines toggle, and the selector pack with
// "Check for selector updates"; or the page's state (not a result page, being read, couldn't read this layout,
// reading off). It renders from `serp.watch` alone, never
// waiting for the audit. Page-derived text (queries, titles, domains) is React text (`PageText`).

// The command palette's SERP and Visibility actions (`serp-palette.ts`), once per module instance.
const unregisterPaletteActions = registerPaletteActions(...serpPaletteSources({ ...serpActions, refreshIntent: serpActions.intentState, openEditor: requestSerpEditor, knownSerp, knownProbes, knownIntent }));
import.meta.hot?.dispose(unregisterPaletteActions);

/** The map's head: the query, how and from where it was asked, and when the page was read. */
function SearchHead({ params, readAt, edit }: { readonly params: SearchParams; readonly readAt: number | null; readonly edit: ReactNode }) {
  const context = searchContext(params);
  return (
    <header className="serp-head" data-testid="serp-params">
      <div className="serp-head-text">
        <h3 className="serp-query">
          <PageText value={params.query} testId="serp-param-query" />
        </h3>
        <p className="serp-context">
          <span data-testid="serp-param-engine">{context.engine}</span> · <span data-testid="serp-param-device">{context.device}</span> · Page <span data-testid="serp-param-page">{context.page}</span>
        </p>
        <p className="serp-context">
          {context.country === null && context.language === null ? (
            'Country and language not set'
          ) : (
            <>
              Country <PageText value={context.country ?? 'not set'} testId="serp-param-gl" /> · Language <PageText value={context.language ?? 'not set'} testId="serp-param-hl" />
            </>
          )}
        </p>
        <p className="serp-context">
          <PageText value={context.place} testId="serp-place" />
          {readAt === null ? null : (
            <>
              {' · '}
              <time dateTime={new Date(readAt).toISOString()} data-testid="serp-read-at">
                {readAtText(readAt, Date.now())}
              </time>
            </>
          )}
        </p>
      </div>
      {edit}
    </header>
  );
}

/**
 * "Enable on-device intent", with what it downloads stated before the click (`INTENT_ENABLE_PROMPT`):
 * the size, the host, the model and its licence.
 */
export function EnableIntent({ onDone, testId }: { readonly onDone: () => void; readonly testId: string }) {
  const [busy, setBusy] = useState(false);
  const [message, flash] = useFlash();
  return (
    <div className="serp-enable" data-testid={testId}>
      <p className="seo-note serp-enable-prompt" data-testid={`${testId}-prompt`}>
        {INTENT_ENABLE_PROMPT}
      </p>
      <div className="seo-panel-tools">
        <button
          type="button"
          className="panel-button"
          data-testid={`${testId}-button`}
          data-busy={busy}
          aria-disabled={busy || undefined}
          onClick={() => {
            if (busy) return;
            setBusy(true);
            void serpActions.enableIntent().then((outcome) => {
              setBusy(false);
              flash(INTENT_ENABLE_MESSAGES[outcome ?? 'unreachable']);
              onDone();
            });
          }}
        >
          <span>{busy ? 'Downloading…' : 'Enable on-device intent'}</span>
        </button>
        <Flash message={message} testId={`${testId}-flash`} />
      </div>
    </div>
  );
}

/** The query's intent: its label and confidence, the classifier's state, or "Enable on-device intent". */
function IntentLine({ state, intentState, onEnabled }: { readonly state: SerpTabState; readonly intentState: IntentState | null; readonly onEnabled: () => void }) {
  const chip = intentChip(state.intent);
  if (chip.kind === 'ready') {
    return (
      <div className="serp-intent" data-testid="serp-intent" data-state="ready">
        <span className="seo-eyebrow">Intent</span>
        <span className="serp-intent-chip" data-testid="serp-intent-label" title={chip.definition}>
          {chip.label}
        </span>
        <span className="serp-intent-confidence">
          <span className="visually-hidden">Confidence </span>
          <span data-testid="serp-intent-confidence">{chip.confidence}</span>
        </span>
      </div>
    );
  }
  if (chip.kind === 'state') {
    return (
      <div className="serp-intent" data-testid="serp-intent" data-state={chip.state}>
        <span className="seo-eyebrow">Intent</span>
        <p className="seo-note serp-intent-message" data-testid="serp-intent-message">
          {chip.message}
        </p>
        {chip.enable ? <EnableIntent testId="serp-enable-intent" onDone={onEnabled} /> : null}
      </div>
    );
  }
  // A ready reading whose query is being classified (the model is there).
  if (state.serp.status === 'ready' && intentState === 'ready' && state.intent === null) {
    return (
      <div className="serp-intent" data-testid="serp-intent" data-state="classifying">
        <span className="seo-eyebrow">Intent</span>
        <span className="seo-note">Classifying…</span>
      </div>
    );
  }
  return null;
}

/** The results of one domain: every place it holds, by a button per organic owner (ads not counted). */
function DomainSwitch({ snapshot, picked, onPick }: { readonly snapshot: SerpReady; readonly picked: string | null; readonly onPick: (domain: string | null) => void }) {
  const [expanded, setExpanded] = useKept('serp-domains', false);
  const { ownership } = snapshot;
  const unknown = unknownOwners(snapshot);
  const { shown, more } = domainSwitch(ownershipRows(ownership), snapshot.results, picked, expanded, ownership.complete, unknown);
  if (shown.length === 0)
    return (
      <p className="seo-note serp-none" data-testid="serp-no-owners">
        {noOwnersText(ownership, unknown)}
      </p>
    );
  return (
    <div className="serp-domains" role="group" aria-label={ownershipLabel(ownership, unknown)} data-testid="serp-ownership">
      <p className="seo-note serp-owner-count" data-testid="serp-owner-count">
        {ownerCountText(ownership, unknown)}
      </p>
      {shown.map((row) => (
        <button
          key={row.domain}
          type="button"
          className="serp-domain"
          data-testid="serp-ownership-row"
          data-domain={row.domain}
          aria-pressed={row.domain === picked}
          onClick={() => onPick(row.domain === picked ? null : row.domain)}
        >
          <PageText value={row.domain} parts={domainLabels(row.domain)} className="serp-domain-name" />
          {row.absent === null ? (
            <span className="serp-domain-place">
              <strong data-testid="serp-ownership-share">{row.share}</strong> {ownershipWords(ownership, row.count, unknown).of} · <span data-testid="serp-ownership-count">{ownershipWords(ownership, row.count, unknown).results}</span> at{' '}
              <span className="visually-hidden">{row.count === 1 ? 'position ' : 'positions '}</span>
              <span data-testid="serp-ownership-positions">{row.positions}</span>
            </span>
          ) : (
            <span className="serp-domain-place" data-testid="serp-ownership-absent">
              {row.absent}
            </span>
          )}
        </button>
      ))}
      {more > 0 || expanded ? (
        <button type="button" className="seo-link-button serp-domains-more" data-testid="serp-ownership-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Fewer domains' : `${formatCount(more)} more ${more === 1 ? 'domain' : 'domains'}`}
        </button>
      ) : null}
    </div>
  );
}

/** The result page as one map: who owns it, what it is made of, and every result in page order. */
function PageMap({ snapshot, picked, onPick }: { readonly snapshot: SerpReady; readonly picked: string | null; readonly onPick: (domain: string | null) => void }) {
  // Without an owner to list, the line in the list's place says it.
  const note = ownershipNote(snapshot.ownership, snapshot.ownership.organic === 0 ? 0 : unknownOwners(snapshot));
  const rows = resultRows(snapshot);
  // A picked domain with no row here lights none, so every row keeps its own.
  const lit = rows.some((row) => row.domain === picked) ? picked : null;
  return (
    <>
      <DomainSwitch snapshot={snapshot} picked={picked} onPick={onPick} />
      {note ? (
        <p className="seo-note serp-none" data-testid="serp-ownership-note">
          {note}
        </p>
      ) : null}
      <ul className="serp-counts" aria-label={compositionSummary(snapshot.composition, snapshot.truncated)} data-testid="serp-composition">
        {compositionSegments(snapshot.composition).map((segment) => (
          <li key={segment.type} className="serp-count" data-testid="serp-composition-count" data-type={segment.type} data-count={segment.count}>
            <svg className="serp-swatch" viewBox="0 0 10 10" aria-hidden="true" focusable="false">
              <rect x="0" y="0" width="10" height="10" rx="2.5" fill={segment.color} />
            </svg>
            <span>{segment.label}</span>
            <span className="serp-count-value">{formatCount(segment.count)}</span>
          </li>
        ))}
      </ul>
      <ol className="serp-results" aria-label="Results in page order" data-testid="serp-results">
        {rows.map((row) => (
          <li key={row.rank} className="serp-result" data-testid="serp-result" data-type={row.type} data-rank={row.rank} data-lit={lit === null ? undefined : row.domain === lit}>
            <svg className="serp-result-bar" viewBox="0 0 4 10" preserveAspectRatio="none" aria-hidden="true" focusable="false">
              <rect width="4" height="10" fill={row.color} />
            </svg>
            <span className="serp-result-rank">
              <span className="visually-hidden">List position </span>
              {row.rank}
            </span>
            <span className="serp-result-main">
              <PageText value={row.title} className="serp-result-title" tooltip={lit === null || row.domain === lit || row.domain === null ? undefined : `${row.title}\n${row.domain}`} />
              {row.domain === null ? (
                <span className="seo-missing serp-result-domain">{row.noOwner}</span>
              ) : (
                <PageText value={row.domain} className="serp-result-domain" testId="serp-result-domain" />
              )}
            </span>
            <span className="serp-result-type">
              {row.typeLabel}
              {row.position === null ? null : (
                <>
                  <span className="visually-hidden"> position</span> {row.position}
                </>
              )}
            </span>
          </li>
        ))}
      </ol>
      {snapshot.truncated ? <p className="seo-note serp-none" data-testid="serp-cut">{truncatedNote(snapshot)}</p> : null}
    </>
  );
}

/** "Outline features on the page": draws each result's box in the tab (main's SERP world). */
function OutlineToggle({ tab, on, onToggle }: { readonly tab: TabState; readonly on: boolean; readonly onToggle: (on: boolean) => void }) {
  return (
    <div className="serp-foot">
      <button
        type="button"
        className="seo-toggle"
        data-testid="serp-outlines"
        aria-pressed={on}
        onClick={() => {
          onToggle(!on);
          void serpActions.setOutlines(tab.id, !on);
        }}
      >
        <OutlineIcon />
        <span>Outline features on the page</span>
      </button>
      <span className="seo-note">Share excludes ads</span>
    </div>
  );
}

/** The selector pack in use and "Check for selector updates". */
function PackCard({ pack, testId = 'serp-pack' }: { readonly pack: PackStatus; readonly testId?: string }) {
  const [outcome, setOutcome] = useState<PackUpdateOutcome | null>(null);
  // The service's own record wins (it is what any other window or the palette saw too).
  const line = packUpdateLine(pack) ?? (outcome === null ? null : PACK_UPDATE_MESSAGES[outcome]);
  return (
    <Section title="Selectors" testId={testId}>
      <p className="serp-pack-status" data-testid="serp-pack-status" data-version={pack.version ?? ''} data-source={pack.source ?? ''}>
        {packStatusText(pack)}
      </p>
      <div className="seo-panel-tools">
        <button
          type="button"
          className="panel-button"
          data-testid="serp-pack-update"
          data-busy={pack.checking}
          disabled={pack.state === 'disabled'}
          aria-disabled={pack.checking || undefined}
          onClick={() => {
            if (!pack.checking) void serpActions.checkPackUpdate().then((next) => setOutcome(next ?? 'unreachable'));
          }}
        >
          <ReloadIcon />
          <span>Check for selector updates</span>
        </button>
      </div>
      <p className="seo-note" data-testid="serp-pack-outcome" role="status" aria-live="polite" data-outcome={pack.lastUpdate?.outcome ?? outcome ?? ''}>
        {line ?? 'Selectors are signed data. frost asks for an update only when you check.'}
      </p>
    </Section>
  );
}

/** A state that is not a reading: not a result page, being read, couldn't read, off. */
function StateCard({ view }: { readonly view: SerpStateView }) {
  return (
    <section className="seo-section serp-state" data-testid="serp-state" data-state={view.kind} data-reason={view.reason}>
      <div className="serp-state-head">
        <span className="serp-state-icon" aria-hidden="true">
          <SerpIcon />
        </span>
        <p className="serp-state-title" tabIndex={-1} data-testid="serp-state-title">
          {view.title}
        </p>
      </div>
      {view.message ? (
        <p className="seo-note serp-state-message" data-testid="serp-state-message">
          {view.message}
        </p>
      ) : null}
      {view.offerUpdate ? <p className="seo-note">A selector update may read it: “Check for selector updates” below.</p> : null}
    </section>
  );
}

/**
 * Where focus goes when its control does: in the domain switch to what says the same ("N more domains", else the
 * last domain), in the tools to their summary, else to what the panel says now.
 */
function focusAfter(panel: HTMLElement | null, near: Element): HTMLElement | null | undefined {
  const domains = near.closest('.serp-domains');
  if (domains) return domains.querySelector<HTMLElement>('.serp-domains-more') ?? [...domains.querySelectorAll<HTMLElement>('.serp-domain')].at(-1);
  return near.closest('.serp-toolbox')?.querySelector('summary') ?? panel?.querySelector<HTMLElement>('.serp-state-title') ?? panel?.querySelector<HTMLElement>('.serp-foot button');
}

/** A choice kept over a search's pages, each a document of its own, and over a visit to another panel (`useKept`). */
function useKeptOverPages<T>(id: string, start: T): [T, (value: T) => void] {
  const [kept, keep] = useKept(id, start);
  const [value, setValue] = useState(kept);
  useEffect(() => {
    if (kept !== value) keep(value);
  }, [kept, value, keep]);
  return [value, setValue];
}

export function Serp({ tab }: { readonly tab: TabState }) {
  const answer = useSerp(tab);
  // Only a reading of the page the tab shows now: the last page's goes the moment the tab moves on.
  const state = answer !== null && serpIsCurrent(answer.serp, tab) ? answer : null;
  const panel = useRef<HTMLDivElement>(null);
  useFocusKept(panel, (near) => focusAfter(panel.current, near));
  /** The picked domain and the search (tab, engine, query) it was picked in. */
  const [pick, setPick] = useKeptOverPages<{ readonly search: string; readonly domain: string } | null>('serp-domain', null);
  const [toolsOpen, setToolsOpen] = useKeptOverPages('serp-tools-open', false);
  const [intentState, refreshIntent] = useIntentState(state?.version ?? null);
  useSheetStatus(serpFooter(state?.serp ?? null));
  // Leaving the panel (another panel, a collapsed sidebar) turns the tab's outlines off, and the
  // palette stops trusting a state no panel watches any more.
  // `requested` covers a toggle whose answer the watch has not brought back yet (an extra off is a no-op).
  const outlinesOn = useRef(false);
  const requested = useRef(false);
  outlinesOn.current = answer?.outlines === true;
  useEffect(
    () => () => {
      if (outlinesOn.current || requested.current) void serpActions.setOutlines(tab.id, false);
      requested.current = false;
      forgetSerp(tab.id);
    },
    [tab.id],
  );
  if (state === null) {
    return (
      <div ref={panel} className="serp" data-testid="serp-panel" data-state="loading" aria-busy="true">
        <StateCard view={{ kind: 'pending', title: 'Reading this tab…', message: null, offerUpdate: false }} />
      </div>
    );
  }
  const params = serpParams(state.serp);
  const shown = searchShown(state.serp);
  const view = serpStateView(state.serp);
  const ready = state.serp.status === 'ready' ? state.serp : null;
  const search = params ? `${tab.id}\n${params.engine}\n${params.query}` : null;
  return (
    <div ref={panel} className="serp" data-testid="serp-panel" data-state={state.serp.status}>
      <SearchTools
        state={state}
        open={toolsOpen}
        onOpen={setToolsOpen}
        tools={
          <>
            {shown && <OpenInAi key={`${shown.page.documentSeq}\n${shown.page.url}`} search={shown} testId="serp-open-in" />}
            {params && <IntentLine state={state} intentState={intentState} onEnabled={refreshIntent} />}
            <PackCard pack={state.pack} />
          </>
        }
      >
        {(edit, editor) => (
          <>
            {params ? (
              <section className="sheet-card serp-map" aria-label="Search">
                <SearchHead params={params} readAt={ready?.readAt ?? null} edit={edit} />
                {editor}
                {ready ? (
                  <>
                    <PageMap key={search} snapshot={ready.snapshot} picked={pick?.search === search ? pick.domain : null} onPick={(domain) => setPick(domain === null || search === null ? null : { search, domain })} />
                    <OutlineToggle
                      tab={tab}
                      on={state.outlines}
                      onToggle={(on) => {
                        requested.current = on;
                      }}
                    />
                  </>
                ) : null}
              </section>
            ) : null}
            {ready ? null : <StateCard view={view} />}
          </>
        )}
      </SearchTools>
    </div>
  );
}
