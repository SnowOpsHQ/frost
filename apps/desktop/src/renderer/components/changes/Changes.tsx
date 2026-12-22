import { useSheetStatus } from '../seo/sheet-status';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import type { SeoAuditResponse } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { DIFF_FIELD_LABELS, DIFF_REGION_LABELS, type Change, type SnapshotDiff } from '@app/specs/capture.spec';
import { CAPTURE_REFUSAL_MESSAGES, type CaptureAnswer, type HistoryCursor, type HistoryVersion } from '@app/specs/changes.spec';
import type { TakeScreenshotAnswer } from '@app/specs/screenshot.spec';
import { isWebUrl } from '@app/specs/web-url.spec';
import { changesPaletteSources, onPageCaptured } from '../../changes-palette';
import {
  CHANGE_KIND_LABELS,
  FIRST_HISTORY_GOAL,
  MAX_HISTORY_READS,
  REGION_LINKS_MIN,
  canCapture,
  captureCountText,
  countBadge,
  captureInput,
  captureOutcomeKind,
  captureOutcomeText,
  changeParts,
  compareFrom,
  contextLabel,
  groupByLane,
  groupChangesByRegion,
  historyGoalMet,
  historyReadLimit,
  mergeHistory,
  olderInLane,
  pageUrlOf,
  regionCount,
  screenshotOutcomeKind,
  screenshotOutcomeText,
  shownLane,
  unchangedRegions,
  versionSummaryText,
  versionsBetween,
  type HistoryGoal,
  type Lane,
} from '../../changes-view';
import { ChevronIcon, ReloadIcon } from '../../icons';
import { ipc } from '../../ipc';
import { registerPaletteActions } from '../../palette/registry';
import { formatCount } from '../../seo-view';
import { captureProject, useCaptureProject } from './capture-project';
import { CaptureGlyph, ChangesIcon } from './changes-icons';
import { PageScreenshots, startScreenshot } from './Screenshots';
import { useProjectsGeneration } from './projects-sheet';
import { useFocusNext } from './focus-next';
import '../../changes-panel.css';

// The Changes panel (acceptance `changes-panel.feature.md`): the current page's captured versions,
// newest first and grouped into lanes, "Capture now", and the diff of two versions of a lane, by
// region. Its history is independent of the audit: the sidebar shows this panel before its audit
// states, and only capturing needs a ready audit. Screenshots (`Screenshots.tsx`,
// `screenshot.feature.md`) need only a web page, and announce in the same live region. Everything from the page is React text in a
// `<bdi>` (never markup, never a link); no inline styles (strict CSP).

/** `changes.capture` of `tabId` (into `projectId`, Unfiled when `undefined`); `null` on an IPC failure. */
const capturePage = (tabId: number, projectId?: string): Promise<CaptureAnswer | null> => ipc.changes.capture.mutate(captureInput(tabId, projectId)).catch(() => null);

// The command palette's Changes actions (`changes-palette.ts`), once per module instance. They capture
// and take screenshots into the same project as the panel (`capture-project.ts`, the one seam Task 6's
// picker sets).
const unregisterPaletteActions = registerPaletteActions(
  ...changesPaletteSources({ capture: (tabId) => capturePage(tabId, captureProject()), screenshot: (tabId, kind) => startScreenshot(tabId, kind, captureProject()) }),
);
import.meta.hot?.dispose(unregisterPaletteActions);

type AuditState = 'none' | SeoAuditResponse['status'];

/** A version's time, to the second (two captures in one minute read differently). */
const versionTime = (ms: number): string => new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' });

const dayText = (ms: number): string => new Date(ms).toLocaleDateString(undefined, { dateStyle: 'medium' });
const clockText = (ms: number): string => new Date(ms).toLocaleTimeString(undefined, { timeStyle: 'medium' });

/** Page text: inert, bidi-isolated, shown whole (wrapping anywhere). */
function Text({ value, testId }: { readonly value: string; readonly testId?: string }) {
  return (
    <bdi className="changes-text" dir="auto" data-testid={testId}>
      {value}
    </bdi>
  );
}

function Hint({ testId, title, message }: { readonly testId: string; readonly title: string; readonly message: string }) {
  return (
    <div className="seo-hint changes-hint" data-testid={testId}>
      <span className="seo-hint-art" aria-hidden="true">
        <ChangesIcon className="panel-art" />
      </span>
      <p className="seo-hint-title">{title}</p>
      <p className="seo-hint-message">{message}</p>
    </div>
  );
}

// ---- History -------------------------------------------------------------------------------------

type HistoryState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly versions: readonly HistoryVersion[]; readonly next: HistoryCursor | null; readonly loadingMore: boolean; readonly moreFailed: boolean };

/** Reads `url`'s history, newest first, following the cursor until `goal` is met (at most `MAX_HISTORY_READS` pages). */
async function readHistory(url: string, goal: HistoryGoal): Promise<{ versions: HistoryVersion[]; next: HistoryCursor | null }> {
  let versions: HistoryVersion[] = [];
  let next: HistoryCursor | null = null;
  for (let read = 0; read < MAX_HISTORY_READS; read++) {
    const limit = historyReadLimit(versions.length, goal);
    const answer = await ipc.changes.history.query(next === null ? { url, limit } : { url, cursor: next, limit });
    versions = mergeHistory(versions, answer.versions);
    next = answer.next;
    if (historyGoalMet(versions, next !== null, goal)) break;
  }
  return { versions, next };
}

/**
 * The page's history: read on mount, and again on `reload(goal)` (after a capture: as many versions
 * as were listed, and the captured one, so neither "Load more" nor the captured lane is lost);
 * `loadMore()` follows the cursor.
 */
function useHistory(url: string) {
  const [state, setState] = useState<HistoryState>({ status: 'loading' });
  const [generation, setGeneration] = useState(0);
  // Read again when projects change: a delete or a purge (`Retention.tsx`) may have removed versions.
  const projects = useProjectsGeneration();
  const goal = useRef<HistoryGoal>(FIRST_HISTORY_GOAL);
  useEffect(() => {
    let live = true;
    readHistory(url, goal.current)
      .then((answer) => {
        if (live) setState({ status: 'ready', versions: answer.versions, next: answer.next, loadingMore: false, moreFailed: false });
      })
      .catch(() => {
        if (live) setState({ status: 'error' });
      });
    return () => {
      live = false;
    };
  }, [url, generation, projects]);
  const reload = useCallback((next: HistoryGoal = FIRST_HISTORY_GOAL) => {
    goal.current = next;
    setGeneration((n) => n + 1);
  }, []);
  const loadMore = () => {
    if (state.status !== 'ready' || state.next === null || state.loadingMore) return;
    const { next } = state;
    setState({ ...state, loadingMore: true, moreFailed: false });
    // Only the read this cursor started may settle it (a reload in between replaced the list).
    const settle = (change: (current: Extract<HistoryState, { status: 'ready' }>) => HistoryState) => setState((current) => (current.status === 'ready' && current.next === next ? change(current) : current));
    ipc.changes.history
      .query({ url, cursor: next, limit: FIRST_HISTORY_GOAL.want })
      .then((answer) => settle((current) => ({ ...current, versions: mergeHistory(current.versions, answer.versions), next: answer.next, loadingMore: false })))
      .catch(() => settle((current) => ({ ...current, loadingMore: false, moreFailed: true })));
  };
  return { state, reload, loadMore };
}

/** Moves focus between the versions with the arrow keys, Home and End (Enter and Space select: they are buttons). */
function onVersionKey(event: KeyboardEvent<HTMLOListElement>): void {
  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('.changes-version')];
  const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
  if (at < 0) return;
  const last = buttons.length - 1;
  const to = { ArrowDown: Math.min(at + 1, last), ArrowUp: Math.max(at - 1, 0), Home: 0, End: last }[event.key];
  if (to === undefined) return;
  event.preventDefault();
  buttons[to]!.focus();
}

function VersionList({ versions, label, selected, onSelect }: { readonly versions: readonly HistoryVersion[]; readonly label: string; readonly selected: string; readonly onSelect: (versionId: string) => void }) {
  return (
    <ol className="changes-versions" aria-label={label} onKeyDown={onVersionKey}>
      {versions.map((version) => {
        const isSelected = version.versionId === selected;
        return (
          <li key={version.versionId}>
            <button
              type="button"
              className="changes-version"
              data-testid="changes-version"
              data-version-id={version.versionId}
              data-selected={isSelected}
              aria-pressed={isSelected}
              // Roving: Tab reaches the list once (on the selected version); the arrows move within it.
              tabIndex={isSelected ? 0 : -1}
              onClick={() => onSelect(version.versionId)}
            >
              <span className="changes-version-head">
                <span className="changes-version-time" data-testid="changes-version-time">
                  {versionTime(version.createdAt)}
                </span>
                <span className="changes-version-count" data-testid="changes-version-count">
                  {captureCountText(version.captureCount)}
                </span>
              </span>
              <span className="changes-version-summary" data-testid="changes-version-summary" data-first={version.parentVersionId === null}>
                {versionSummaryText(version)}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function LaneChips({ lanes, shown, more, onChoose }: { readonly lanes: readonly Lane[]; readonly shown: string; readonly more: boolean; readonly onChoose: (key: string) => void }) {
  return (
    <div className="seo-chips changes-lanes" role="group" aria-label="Capture lanes: render profile and search" data-testid="changes-lanes">
      {lanes.map((lane) => (
        <button key={lane.key} type="button" className="seo-chip-button" data-testid="changes-lane" data-lane={lane.key} aria-pressed={lane.key === shown} onClick={() => onChoose(lane.key)}>
          <span className="changes-lane-label">{lane.label}</span>
          <span className="seo-segment-count">{countBadge(lane.versions.length, more)}</span>
        </button>
      ))}
    </div>
  );
}

// ---- The timeline --------------------------------------------------------------------------------

type Side = 'before' | 'after';

/** A version on the line: its time, its day, and whether it is the first; it opens the versions for its side. */
function VersionPoint({ version, side, alone, open, onToggle, buttonRef }: { readonly version: HistoryVersion; readonly side: Side; readonly alone: boolean; readonly open: boolean; readonly onToggle: () => void; readonly buttonRef: RefObject<HTMLButtonElement | null> }) {
  return (
    <button ref={buttonRef} type="button" className="changes-point" data-side={side} data-testid={side === 'before' ? 'changes-compare' : 'changes-after'} aria-expanded={open} aria-controls="changes-versions" onClick={onToggle}>
      <span className="changes-point-side">
        {alone ? 'Version' : side === 'before' ? 'Before' : 'After'}
        <ChevronIcon />
      </span>
      <span className="changes-point-dot" aria-hidden="true" />
      <span className="changes-point-time">{clockText(version.createdAt)}</span>
      <span className="changes-point-day">{dayText(version.createdAt)}</span>
      {version.parentVersionId === null ? <span className="changes-point-first">First capture</span> : null}
    </button>
  );
}

function Timeline({
  lane,
  from,
  to,
  onSelect,
  onCompare,
  more,
  save,
}: {
  readonly lane: Lane;
  readonly from: HistoryVersion | null;
  readonly to: HistoryVersion;
  readonly onSelect: (versionId: string) => void;
  readonly onCompare: (versionId: string) => void;
  readonly more: Extract<HistoryState, { status: 'ready' }> & { readonly load: () => void };
  readonly save: ReactNode;
}) {
  const [open, setOpen] = useState<Side | null>(null);
  const before = useRef<HTMLButtonElement>(null);
  const after = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // The list's versions are Before's while its point has them, else After's.
  const side: Side = open === 'before' && from !== null ? 'before' : 'after';
  const toggle = (which: Side) => setOpen((now) => (now === which ? null : which));
  const between = from === null ? 0 : versionsBetween(lane, from.versionId, to.versionId);
  // "Load more" goes with the last page: focus stays in the list.
  const loadMore = useFocusNext(more.next === null, () => list.current?.querySelector<HTMLElement>('.changes-version[tabindex="0"]') ?? null);
  return (
    <div className="changes-timeline" data-testid="changes-history" data-lane={lane.key}>
      <div className="changes-line" data-alone={from === null}>
        {from ? <VersionPoint version={from} side="before" alone={false} open={open === 'before'} onToggle={() => toggle('before')} buttonRef={before} /> : null}
        <VersionPoint version={to} side="after" alone={from === null} open={open !== null && side === 'after'} onToggle={() => toggle('after')} buttonRef={after} />
        {save}
      </div>
      {between > 0 ? (
        <p className="changes-note" data-testid="changes-between">
          {between === 1 ? '1 version between these two is not compared.' : `${formatCount(between)} versions between these two are not compared.`}
        </p>
      ) : null}
      <div
        ref={list}
        id="changes-versions"
        className="changes-line-versions"
        hidden={open === null}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.stopPropagation();
          setOpen(null);
          (side === 'before' ? before : after).current?.focus();
        }}
      >
        <VersionList
          versions={side === 'before' ? olderInLane(lane, to.versionId) : lane.versions}
          label={side === 'before' ? 'Before: versions older than After, newest first' : 'After: versions, newest first'}
          selected={side === 'before' ? from!.versionId : to.versionId}
          onSelect={side === 'before' ? onCompare : onSelect}
        />
        {more.next !== null ? (
          <button
            type="button"
            className="seo-action changes-load-more"
            data-testid="changes-load-more"
            data-busy={more.loadingMore}
            aria-disabled={more.loadingMore}
            onClick={() => {
              loadMore();
              more.load();
            }}
          >
            {more.loadingMore ? 'Loading…' : 'Load more'}
          </button>
        ) : null}
        {more.moreFailed ? <p className="seo-empty-line">More versions could not be read.</p> : null}
      </div>
    </div>
  );
}

// ---- Diff ----------------------------------------------------------------------------------------

type DiffState = { readonly key: string } & ({ readonly status: 'loading' } | { readonly status: 'error' } | { readonly status: 'ready'; readonly diff: SnapshotDiff | null });

/** The diff of two versions of a lane (`null` pair: nothing to read), and a way to read it again. */
function useDiff(fromId: string | null, toId: string | null): { readonly state: DiffState | null; readonly retry: () => void } {
  const key = fromId === null || toId === null ? null : `${fromId}:${toId}`;
  const [state, setState] = useState<DiffState | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (fromId === null || toId === null) return;
    let live = true;
    const key = `${fromId}:${toId}`;
    setState({ key, status: 'loading' });
    ipc.changes.diff
      .query({ fromVersionId: fromId, toVersionId: toId })
      .then((diff) => live && setState({ key, status: 'ready', diff }))
      .catch(() => live && setState({ key, status: 'error' }));
    return () => {
      live = false;
    };
  }, [fromId, toId, attempt]);
  const retry = () => setAttempt((n) => n + 1);
  if (key === null) return { state: null, retry };
  return { state: state?.key === key ? state : { key, status: 'loading' }, retry };
}

/** What changed, once: a sentence with its removed and added words, or the old value, an arrow and the new. */
function ChangeValue({ change }: { readonly change: Change }) {
  const parts = changeParts(change);
  if (parts.as === 'sentence')
    return (
      <bdi className="changes-text" dir="auto" data-testid="changes-change-segments">
        {parts.segments.map((segment, i) => (
          <span key={i} className="changes-segment" data-op={segment.op} data-testid="changes-segment">
            {segment.text}
          </span>
        ))}
      </bdi>
    );
  const both = parts.before !== null && parts.after !== null;
  return (
    <>
      {parts.before !== null ? (
        <span className="changes-segment" data-op="del">
          <Text value={parts.before} testId="changes-change-before" />
        </span>
      ) : null}
      {both ? <span aria-hidden="true"> → </span> : null}
      {parts.after !== null ? (
        <span className="changes-segment" data-op="ins">
          <Text value={parts.after} testId="changes-change-after" />
        </span>
      ) : null}
    </>
  );
}

function ChangeItem({ change, region }: { readonly change: Change; readonly region: string }) {
  return (
    <li className="changes-change" data-testid="changes-change" data-field={change.field} data-kind={change.kind}>
      <div className="changes-change-head">
        <span className="changes-change-field" data-testid="changes-change-field">
          {DIFF_FIELD_LABELS[change.field]}
        </span>
        <span className="changes-change-region">{region}</span>
        {/* "Changed" is what a row's struck and underlined words say. */}
        <span className={change.kind === 'changed' ? 'visually-hidden' : 'changes-change-kind'} data-testid="changes-change-kind">
          {CHANGE_KIND_LABELS[change.kind]}
        </span>
      </div>
      <div className="changes-change-value">
        <ChangeValue change={change} />
        {change.context !== null && change.context !== '' ? (
          <p className="changes-context" data-testid="changes-change-context">
            {contextLabel(change.field)} <Text value={change.context} />
          </p>
        ) : null}
      </div>
    </li>
  );
}

function DiffBody({ diff }: { readonly diff: SnapshotDiff }) {
  const [showUnchanged, setShowUnchanged] = useState(false);
  const groups = groupChangesByRegion(diff.changes);
  const unchanged = unchangedRegions(diff);
  return (
    <>
      <header className="changes-diff-head">
        <h3 className="changes-diff-title" data-testid="changes-diff-count">
          {diff.changeCount === 0 ? 'No changes' : `${formatCount(diff.changeCount)} ${diff.changeCount === 1 ? 'change' : 'changes'}`}
        </h3>
        {unchanged.length > 0 ? (
          <button type="button" className="seo-action changes-unchanged-toggle" data-testid="changes-unchanged-toggle" aria-expanded={showUnchanged} onClick={() => setShowUnchanged(!showUnchanged)}>
            {showUnchanged ? 'Hide unchanged' : 'Show unchanged'}
          </button>
        ) : null}
      </header>
      {showUnchanged ? (
        <div className="changes-unchanged">
          <p id="changes-unchanged-label">No change in</p>
          <ul data-testid="changes-unchanged" aria-labelledby="changes-unchanged-label">
            {unchanged.map((region) => (
              <li key={region}>{DIFF_REGION_LABELS[region]}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {diff.truncated ? (
        <p className="changes-note" data-tone="warn" data-testid="changes-truncated">
          Showing the first {formatCount(diff.changes.length)} of {formatCount(diff.changeCount)} changes.
        </p>
      ) : null}
      {diff.partial ? (
        <p className="changes-note" data-tone="warn" data-testid="changes-partial">
          One of these captures was cut short (a cap or the deadline), so some changes may be missing and removals are not reported.
        </p>
      ) : null}
      {groups.length === 0 ? <p className="seo-empty-line" data-testid="changes-diff-same">These versions read the same.</p> : null}
      {groups.length > 1 && diff.changes.length > REGION_LINKS_MIN ? (
        <nav className="seo-chips changes-region-links" aria-label="Changed regions">
          {groups.map((group) => (
            <button
              key={group.region}
              type="button"
              className="seo-chip-button"
              onClick={(e) => {
                const section = e.currentTarget.closest('.changes-diff')?.querySelector<HTMLElement>(`[data-region="${group.region}"]`);
                section?.focus({ preventScroll: true });
                section?.scrollIntoView({ block: 'start' });
              }}
            >
              {group.label} · {formatCount(regionCount(diff.summary[group.region]))}
            </button>
          ))}
        </nav>
      ) : null}
      {groups.map((group) => (
        <section tabIndex={-1} key={group.region} className="changes-region" data-testid="changes-diff-region" data-region={group.region}>
          <h4 className="visually-hidden">
            {group.label}: {formatCount(regionCount(diff.summary[group.region]))}
          </h4>
          <ul className="changes-list">
            {group.changes.map((change, i) => (
              <ChangeItem key={i} change={change} region={group.label} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

function DiffView({ from, to, hasMore, loadingMore, onLoadMore }: { readonly from: HistoryVersion | null; readonly to: HistoryVersion; readonly hasMore: boolean; readonly loadingMore: boolean; readonly onLoadMore: () => void }) {
  const { state, retry } = useDiff(from?.versionId ?? null, to.versionId);
  const shown = from === null ? (to.parentVersionId === null ? 'first' : hasMore ? 'more' : 'removed') : state === null || state.status === 'loading' ? 'loading' : state.status === 'error' ? 'error' : state.diff === null ? 'none' : 'ready';
  const diff = state?.status === 'ready' ? state.diff : null;
  const card = useRef<HTMLElement>(null);
  // Retry and Load more go with what they asked for: focus stays on this card.
  const keepFocus = useFocusNext(shown, () => card.current);
  return (
    <section ref={card} tabIndex={-1} className="sheet-card changes-diff" aria-label="What changed" data-testid="changes-diff" data-state={shown} aria-busy={shown === 'loading'}>
      {shown === 'first' ? <p className="seo-empty-line">First capture: there is nothing to compare it with yet.</p> : null}
      {shown === 'removed' ? <p className="seo-empty-line">Earlier versions removed: the version before this one is no longer kept.</p> : null}
      {shown === 'more' ? (
        <p className="seo-empty-line">
          The version before this one is further back.{' '}
          <button
            type="button"
            className="seo-action"
            aria-disabled={loadingMore}
            onClick={() => {
              keepFocus();
              onLoadMore();
            }}
          >
            Load more
          </button>
        </p>
      ) : null}
      {shown === 'loading' ? <p className="seo-empty-line">Comparing…</p> : null}
      {shown === 'error' ? (
        <div className="changes-error" data-testid="changes-diff-error">
          <p className="seo-empty-line">The diff could not be read.</p>
          <button
            type="button"
            className="panel-button"
            data-testid="changes-diff-retry"
            onClick={() => {
              keepFocus();
              retry();
            }}
          >
            <ReloadIcon />
            <span>Retry</span>
          </button>
        </div>
      ) : null}
      {shown === 'none' ? <p className="seo-empty-line">These versions cannot be compared.</p> : null}
      {shown === 'ready' && diff ? <DiffBody key={`${from?.versionId}:${to.versionId}`} diff={diff} /> : null}
    </section>
  );
}

// ---- The panel -----------------------------------------------------------------------------------

/** Why Capture now is off (no settled, ready audit of the loaded page). */
function captureHint(audit: AuditState, loading: boolean): string {
  if (loading) return 'Wait for the page to finish loading, then capture it.';
  return audit === 'unavailable' ? 'This page has no audit, so it cannot be captured now.' : CAPTURE_REFUSAL_MESSAGES['no-audit'];
}

function PageChanges({ tab, response }: { readonly tab: TabState; readonly response: SeoAuditResponse | null }) {
  const history = useHistory(pageUrlOf(tab.url));
  const { reload } = history;
  // The project captures go to (`capture-project.ts`: the project picker sets it).
  const projectId = useCaptureProject();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ readonly text: string; readonly kind: string } | null>(null);
  const [chosenLane, setChosenLane] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [compareWith, setCompareWith] = useState<string | null>(null);
  const [captured, setCaptured] = useState<string | null>(null);
  // Bumped after each saved screenshot: the gallery reads again.
  const [shots, setShots] = useState(0);
  const announceShot = useCallback((answer: TakeScreenshotAnswer | null | undefined) => setOutcome(answer === undefined ? null : { text: screenshotOutcomeText(answer), kind: screenshotOutcomeKind(answer) }), []);
  const shotSaved = useCallback(() => setShots((n) => n + 1), []);
  const audit: AuditState = response?.status ?? 'none';
  const ready = response?.status === 'ready';
  const capturable = canCapture(tab, response);
  const { state } = history;
  const versions = state.status === 'ready' ? state.versions : [];

  /** After a capture (here or from the palette): its lane, newest first; the history re-read as far as it was listed. */
  const listed = useRef(0);
  listed.current = versions.length;
  const afterCapture = useCallback(
    (answer: CaptureAnswer | null) => {
      if (answer?.status !== 'captured') return;
      setCaptured(answer.versionId);
      setChosenLane(null);
      setSelected(null);
      setCompareWith(null);
      reload({ want: listed.current, include: answer.versionId });
    },
    [reload],
  );
  useEffect(() => onPageCaptured(afterCapture), [afterCapture]);

  const capture = async () => {
    if (!capturable || busy) return;
    setBusy(true);
    setOutcome(null);
    const answer = await capturePage(tab.id, projectId);
    setBusy(false);
    setOutcome({ text: captureOutcomeText(answer), kind: captureOutcomeKind(answer) });
    afterCapture(answer);
  };

  const lanes = groupByLane(versions);
  const lane = shownLane(lanes, chosenLane ?? versions.find((version) => version.versionId === captured)?.laneKey ?? null);
  useSheetStatus(
    busy
      ? 'Saving version…'
      : state.status === 'loading'
        ? 'Reading versions…'
        : state.status === 'error'
          ? 'History unavailable'
          : `${countBadge(versions.length, state.next !== null)} saved ${versions.length === 1 ? 'version' : 'versions'}`,
  );
  const to = lane ? (lane.versions.find((version) => version.versionId === selected) ?? lane.versions[0]!) : null;
  const from = lane && to ? compareFrom(lane, to.versionId, compareWith) : null;
  const select = (versionId: string) => {
    setSelected(versionId);
    setCompareWith(null);
  };
  const head = useRef<HTMLElement>(null);
  // Retry goes once the history is read: focus moves to the card that shows it.
  const keepFocus = useFocusNext(state.status, () => head.current);
  // Save version stands on the line of the lane shown: a new line (the first capture, another lane) draws it
  // again, and the focus it had goes with it (React says no blur for a control it takes away).
  const saveButton = useRef<HTMLButtonElement>(null);
  const saveFocused = useRef(false);
  useLayoutEffect(() => {
    if (saveFocused.current && (document.activeElement === null || document.activeElement === document.body)) saveButton.current?.focus();
  }, [state.status, lane?.key]);
  const save = (
    // Busy or not possible yet, it keeps the focus it has (aria-disabled); the line under it says why.
    <button
      ref={saveButton}
      type="button"
      className="panel-button panel-button-primary changes-capture"
      data-testid="changes-capture"
      data-busy={busy}
      aria-disabled={!capturable || busy}
      aria-describedby={capturable ? undefined : 'changes-capture-hint'}
      onFocus={() => {
        saveFocused.current = true;
      }}
      onBlur={() => {
        saveFocused.current = false;
      }}
      onClick={() => void capture()}
    >
      <CaptureGlyph />
      <span>{busy ? 'Capturing…' : 'Save version'}</span>
    </button>
  );

  return (
    <div className="changes" data-testid="changes" data-audit={audit} data-audit-at={ready ? response.audit.takenAt : undefined}>
      <section ref={head} tabIndex={-1} className="sheet-card changes-capture-card" aria-label="Versions">
        {lanes.length > 1 && lane !== null ? (
          <LaneChips
            lanes={lanes}
            shown={lane.key}
            more={state.status === 'ready' && state.next !== null}
            onChoose={(key) => {
              setChosenLane(key);
              setSelected(null);
              setCompareWith(null);
            }}
          />
        ) : null}
        {state.status === 'ready' && lane !== null && to !== null ? <Timeline key={lane.key} lane={lane} from={from} to={to} onSelect={select} onCompare={setCompareWith} more={{ ...state, load: history.loadMore }} save={save} /> : <div className="changes-line" data-alone="none">{save}</div>}
        {!capturable ? (
          <p className="changes-note" id="changes-capture-hint" data-testid="changes-capture-hint">
            {captureHint(audit, tab.loading)}
          </p>
        ) : null}
        <p className="changes-status" role="status" aria-live="polite" data-testid="changes-capture-status" data-outcome={outcome?.kind ?? ''}>
          {outcome?.text ?? ''}
        </p>
      </section>
      {state.status === 'loading' ? (
        <p className="seo-empty-line changes-loading" data-testid="changes-loading" aria-busy="true">
          Reading this page’s history…
        </p>
      ) : null}
      {state.status === 'error' ? (
        <div className="changes-error" data-testid="changes-error" role="alert">
          <p className="seo-empty-line">The history of this page could not be read.</p>
          <button
            type="button"
            className="panel-button"
            onClick={() => {
              keepFocus();
              reload();
            }}
          >
            <ReloadIcon />
            <span>Retry</span>
          </button>
        </div>
      ) : null}
      {state.status === 'ready' && lane === null ? (
        <Hint
          testId="changes-empty"
          title="No captures of this page yet"
          message="Save version keeps what this page tells search engines, so later captures can show what changed, region by region."
        />
      ) : null}
      {state.status === 'ready' && to !== null ? <DiffView from={from} to={to} hasMore={state.next !== null} loadingMore={state.loadingMore} onLoadMore={history.loadMore} /> : null}
      <PageScreenshots tab={tab} url={pageUrlOf(tab.url)} projectId={projectId} announce={announceShot} saved={shotSaved} generation={shots} />
    </div>
  );
}

/** The Changes panel for the active tab (`response`: its audit as the sidebar shows it; history does not wait for it). */
export function Changes({ tab, response }: { readonly tab: TabState | undefined; readonly response: SeoAuditResponse | null }) {
  if (!tab || !isWebUrl(tab.url) || tab.error !== null || tab.crashed) {
    return (
      <div className="changes" data-testid="changes" data-audit={response?.status ?? 'none'}>
        <Hint testId="changes-no-page" title="No page to track" message="Open a web page (http or https) to capture it and see how it changes over time." />
      </div>
    );
  }
  // A new tab or page starts afresh: its own history, lanes, selection and capture outcome. An
  // in-page anchor (`#fragment`) is the same page.
  return <PageChanges key={`${tab.id} ${pageUrlOf(tab.url)}`} tab={tab} response={response} />;
}
