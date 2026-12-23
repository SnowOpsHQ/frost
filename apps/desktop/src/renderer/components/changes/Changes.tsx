import { useSheetStatus } from '../seo/sheet-status';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import type { SeoAuditResponse } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { DIFF_FIELD_LABELS, DIFF_REGION_LABELS, type Change, type SnapshotDiff } from '@app/specs/capture.spec';
import { CAPTURE_REFUSAL_MESSAGES, type CaptureAnswer, type HistoryAnswer, type HistoryCursor, type HistoryInput, type HistoryVersion } from '@app/specs/changes.spec';
import type { TakeScreenshotAnswer } from '@app/specs/screenshot.spec';
import { isWebUrl } from '@app/specs/web-url.spec';
import { capturePageAt, changesPaletteSources, onPageCaptured } from '../../changes-palette';
import {
  CHANGE_KIND_LABELS,
  FIRST_HISTORY_GOAL,
  MAX_HISTORY_READS,
  REGION_LINKS_MIN,
  VERSIONS_SHOWN,
  canCapture,
  captureCountText,
  betweenText,
  countBadge,
  listedInPart,
  captureInput,
  captureOutcomeKind,
  captureOutcomeText,
  changesText,
  compareFrom,
  contextLabel,
  diffRows,
  groupByLane,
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
  windowStart,
  type ChangeParts,
  type HistoryGoal,
  type Lane,
} from '../../changes-view';
import { ChevronIcon, ReloadIcon } from '../../icons';
import { ipc } from '../../ipc';
import { samePage } from '../../page-identity';
import { registerPaletteActions } from '../../palette/registry';
import { formatCount } from '../../seo-view';
import { captureProject, useCaptureProject } from './capture-project';
import { CaptureGlyph, ChangesIcon } from './changes-icons';
import { PageScreenshots, startScreenshot } from './Screenshots';
import { useProjectsGeneration } from './projects-sheet';
import { useKept } from '../seo/SheetSection';
import { useFocusKept } from '../../hooks/useFocusKept';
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
  ...changesPaletteSources({ capture: (tabId) => capturePage(tabId, captureProject()), screenshot: (tab, kind) => startScreenshot(tab, kind, captureProject()) }),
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
    <div className="seo-hint changes-hint" data-testid={testId} tabIndex={-1}>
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
  | { readonly status: 'ready'; readonly versions: readonly HistoryVersion[]; readonly next: HistoryCursor | null; readonly skipped: boolean; readonly loadingMore: boolean; readonly moreFailed: boolean };

/** One page of `url`'s history. Rejects when main could not read it (its answer is then empty, and says nothing of the page). */
async function historyPage(input: HistoryInput): Promise<HistoryAnswer> {
  const answer = await ipc.changes.history.query(input);
  if (answer.failed) throw new Error('the history could not be read');
  return answer;
}

/** Reads `url`'s history, newest first, following the cursor until `goal` is met (at most `MAX_HISTORY_READS` pages). */
async function readHistory(url: string, goal: HistoryGoal): Promise<{ versions: HistoryVersion[]; next: HistoryCursor | null; skipped: boolean }> {
  let skipped = false;
  let versions: HistoryVersion[] = [];
  let next: HistoryCursor | null = null;
  for (let read = 0; read < MAX_HISTORY_READS; read++) {
    const limit = historyReadLimit(versions.length, goal);
    const answer = await historyPage(next === null ? { url, limit } : { url, cursor: next, limit });
    skipped ||= answer.skipped === true;
    versions = mergeHistory(versions, answer.versions);
    next = answer.next;
    if (historyGoalMet(versions, next !== null, goal)) break;
  }
  return { versions, next, skipped };
}

/**
 * The page's history: read on mount, and again on `reload()` (after a capture, or a failure). Every read
 * goes as far as what was listed and as each version of `keep()` (the captured one, and both sides of the
 * choice), so none of them is lost to a newer version; `loadMore()` follows the cursor.
 */
function useHistory(url: string, keep: () => readonly string[]) {
  const [state, setState] = useState<HistoryState>({ status: 'loading' });
  const [generation, setGeneration] = useState(0);
  // Read again when projects change: a delete or a purge (`Retention.tsx`) may have removed versions.
  const projects = useProjectsGeneration();
  const listed = useRef(FIRST_HISTORY_GOAL.want);
  if (state.status === 'ready') listed.current = state.versions.length;
  const kept = useRef(keep);
  kept.current = keep;
  useEffect(() => {
    let live = true;
    const want = listed.current;
    readHistory(url, { want, include: kept.current() })
      .then((answer) => {
        if (!live) return;
        // More was loaded while this was read: it is read as far as that.
        if (listed.current > want && answer.next !== null) setGeneration((n) => n + 1);
        else setState({ status: 'ready', ...answer, loadingMore: false, moreFailed: false });
      })
      .catch(() => {
        if (live) setState({ status: 'error' });
      });
    return () => {
      live = false;
    };
  }, [url, generation, projects]);
  const reload = useCallback(() => setGeneration((n) => n + 1), []);
  const loadMore = () => {
    if (state.status !== 'ready' || state.next === null || state.loadingMore) return;
    const { next } = state;
    setState({ ...state, loadingMore: true, moreFailed: false });
    // Only the read this cursor started may settle it (a reload in between replaced the list).
    const settle = (change: (current: Extract<HistoryState, { status: 'ready' }>) => HistoryState) => setState((current) => (current.status === 'ready' && current.next === next ? change(current) : current));
    historyPage({ url, cursor: next, limit: FIRST_HISTORY_GOAL.want })
      .then((answer) => settle((current) => ({ ...current, versions: mergeHistory(current.versions, answer.versions), next: answer.next, skipped: current.skipped || answer.skipped === true, loadingMore: false })))
      .catch(() => settle((current) => ({ ...current, loadingMore: false, moreFailed: true })));
  };
  return { state, reload, loadMore };
}

/** The listed versions, at most `VERSIONS_SHOWN` of them drawn; `children` follow the last one listed. */
/** `inPart`: the lane may have more than the `versions` listed; `skipped`: also among them. */
function VersionList({ versions, inPart, skipped, label, selected, onSelect, children }: { readonly versions: readonly HistoryVersion[]; readonly inPart: boolean; readonly skipped: boolean; readonly label: string; readonly selected: string; readonly onSelect: (versionId: string) => void; readonly children: ReactNode }) {
  const list = useRef<HTMLOListElement>(null);
  const selectedAt = versions.findIndex((version) => version.versionId === selected);
  const [wanted, setWanted] = useState(() => windowStart(versions.length, selectedAt, 0));
  // A list read again can be shorter.
  const start = windowStart(versions.length, wanted, wanted);
  const shown = versions.slice(start, start + VERSIONS_SHOWN);
  const older = versions.length - start - shown.length;
  const listedIds = useMemo(() => new Set(versions.map((version) => version.versionId)), [versions]);
  // Tab reaches the list once: on the selected version, or the first one drawn.
  const tabStop = shown.some((version) => version.versionId === selected) ? selected : shown[0]?.versionId;
  /** The version the keys go to, focused once it is drawn. */
  const going = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (going.current === null) return;
    list.current?.querySelector<HTMLElement>(`[data-version-id="${going.current}"]`)?.focus();
    going.current = null;
  });
  /** Moves focus between the versions with the arrow keys, Home and End (Enter and Space select: they are buttons). */
  const onKeyDown = (event: KeyboardEvent<HTMLOListElement>) => {
    const at = versions.findIndex((version) => version.versionId === (document.activeElement as HTMLElement | null)?.dataset.versionId);
    if (at < 0) return;
    const last = versions.length - 1;
    const to = { ArrowDown: Math.min(at + 1, last), ArrowUp: Math.max(at - 1, 0), Home: 0, End: last }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const next = windowStart(versions.length, to, start);
    if (next === start) event.currentTarget.querySelectorAll<HTMLElement>('.changes-version')[to - start]!.focus();
    else {
      going.current = versions[to]!.versionId;
      setWanted(next);
    }
  };
  return (
    <>
      {start > 0 ? (
        <button type="button" className="seo-action changes-load-more" data-testid="changes-newer" onClick={() => setWanted(Math.max(0, start - VERSIONS_SHOWN))}>
          {countBadge(start, skipped)} newer
        </button>
      ) : null}
      <ol ref={list} className="changes-versions" aria-label={label} onKeyDown={onKeyDown}>
        {shown.map((version, i) => {
          const isSelected = version.versionId === selected;
          return (
            <li key={version.versionId} aria-posinset={start + i + 1} aria-setsize={inPart ? -1 : versions.length}>
              <button
                type="button"
                className="changes-version"
                data-testid="changes-version"
                data-version-id={version.versionId}
                data-selected={isSelected}
                aria-pressed={isSelected}
                // Roving: the arrows move within the list.
                tabIndex={version.versionId === tabStop ? 0 : -1}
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
                  {versionSummaryText(version, inPart || listedIds.has(version.parentVersionId ?? ''))}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {older > 0 ? (
        <button type="button" className="seo-action changes-load-more" data-testid="changes-older" onClick={() => setWanted(start + VERSIONS_SHOWN)}>
          {countBadge(older, inPart)} older
        </button>
      ) : (
        children
      )}
    </>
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

/**
 * The line: the two versions compared, and Save version (`save`) as its next point, which stays the same control
 * whatever lane or versions the line shows (`null`: none yet).
 */
function Timeline({
  lane,
  from,
  to,
  onSelect,
  onCompare,
  more,
  save,
}: {
  readonly lane: Lane | null;
  readonly from: HistoryVersion | null;
  readonly to: HistoryVersion | null;
  readonly onSelect: (versionId: string) => void;
  readonly onCompare: (versionId: string) => void;
  readonly more: { readonly state: HistoryState; readonly load: () => void };
  readonly save: ReactNode;
}) {
  // Which point's versions are open, and in which lane: another lane's are closed.
  const [opened, setOpened] = useKept<{ readonly lane: string; readonly side: Side } | null>('changes-versions', null);
  const before = useRef<HTMLButtonElement>(null);
  const after = useRef<HTMLButtonElement>(null);
  if (lane === null || to === null)
    return (
      <div className="changes-timeline">
        <div className="changes-line" data-alone="none">
          {null}
          {null}
          {save}
        </div>
      </div>
    );
  const open = opened?.lane === lane.key ? opened.side : null;
  // The list's versions are Before's while its point has them, else After's.
  const side: Side = open === 'before' && from !== null ? 'before' : 'after';
  const toggle = (which: Side) => setOpened(open === which ? null : { lane: lane.key, side: which });
  const { state } = more;
  const skipped = state.status === 'ready' && state.skipped;
  const between = from === null ? null : betweenText(versionsBetween(lane, from.versionId, to.versionId), skipped);
  return (
    <div className="changes-timeline" data-testid="changes-history" data-lane={lane.key}>
      <div className="changes-line" data-alone={from === null}>
        {from ? <VersionPoint version={from} side="before" alone={false} open={open === 'before'} onToggle={() => toggle('before')} buttonRef={before} /> : null}
        <VersionPoint version={to} side="after" alone={from === null} open={open !== null && side === 'after'} onToggle={() => toggle('after')} buttonRef={after} />
        {save}
      </div>
      {between !== null ? (
        <p className="changes-note" data-testid="changes-between">
          {between}
        </p>
      ) : null}
      <div
        id="changes-versions"
        className="changes-line-versions"
        hidden={open === null}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.stopPropagation();
          setOpened(null);
          (side === 'before' ? before : after).current?.focus();
        }}
      >
        {/* Built only while it is open: a page can have thousands of versions. */}
        {open === null ? null : (
          <VersionList
            key={side}
            versions={side === 'before' ? olderInLane(lane, to.versionId) : lane.versions}
            inPart={state.status === 'ready' && listedInPart(state)}
            skipped={skipped}
            label={side === 'before' ? 'Before: versions older than After, newest first' : 'After: versions, newest first'}
            selected={side === 'before' ? from!.versionId : to.versionId}
            onSelect={side === 'before' ? onCompare : onSelect}
          >
            {state.status === 'ready' && state.next !== null ? (
              <button type="button" className="seo-action changes-load-more" data-testid="changes-load-more" data-busy={state.loadingMore} aria-disabled={state.loadingMore} onClick={more.load}>
                {state.loadingMore ? 'Loading…' : 'Load more'}
              </button>
            ) : null}
            {state.status === 'ready' && state.moreFailed ? <p className="seo-empty-line">More versions could not be read.</p> : null}
          </VersionList>
        )}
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
      .then((diff) => live && setState(diff !== null && 'failed' in diff ? { key, status: 'error' } : { key, status: 'ready', diff }))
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
function ChangeValue({ parts }: { readonly parts: ChangeParts }) {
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

const ChangeItem = memo(function ChangeItem({ change, parts, region }: { readonly change: Change; readonly parts: ChangeParts; readonly region: string }) {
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
        <ChangeValue parts={parts} />
        {change.context !== null && change.context !== '' ? (
          <p className="changes-context" data-testid="changes-change-context">
            {contextLabel(change.field)} <Text value={change.context} />
          </p>
        ) : null}
      </div>
    </li>
  );
});

/** A diff's rows, worked out once for each diff. Of captures cut short it says only what was seen. */
const DiffBody = memo(function DiffBody({ diff }: { readonly diff: SnapshotDiff }) {
  const [showUnchanged, setShowUnchanged] = useKept('changes-unchanged', false);
  const groups = useMemo(() => diffRows(diff), [diff]);
  const unchanged = unchangedRegions(diff);
  return (
    <>
      <header className="changes-diff-head">
        <h3 className="changes-diff-title" data-testid="changes-diff-count">
          {changesText(diff.changeCount, diff.partial)}
        </h3>
        {unchanged.length > 0 ? (
          <button type="button" className="seo-action changes-unchanged-toggle" data-testid="changes-unchanged-toggle" aria-expanded={showUnchanged} onClick={() => setShowUnchanged(!showUnchanged)}>
            {showUnchanged ? 'Hide' : 'Show'} {diff.partial ? 'other regions' : 'unchanged'}
          </button>
        ) : null}
      </header>
      {showUnchanged ? (
        <div className="changes-unchanged">
          <p id="changes-unchanged-label">{diff.partial ? 'No change found, in what was read of' : 'No change in'}</p>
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
          One of these captures was read only in part, so some changes and removals may be missing.
        </p>
      ) : null}
      {groups.length === 0 ? <p className="seo-empty-line" data-testid="changes-diff-same">{diff.partial ? 'What was read of both versions is the same. The rest was not compared.' : 'These versions read the same.'}</p> : null}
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
              <ChangeItem key={i} change={change} parts={group.rows[i]!} region={group.label} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
});

/** `further`: a version the user chose is not listed, though there is more to list: nothing else is compared in its place. */
function DiffView({ from, to, further, history, onLoadMore }: { readonly from: HistoryVersion | null; readonly to: HistoryVersion; readonly further: boolean; readonly history: Extract<HistoryState, { status: 'ready' }>; readonly onLoadMore: () => void }) {
  const { state, retry } = useDiff(further ? null : (from?.versionId ?? null), to.versionId);
  const shown = further ? 'further' : from === null ? (to.parentVersionId === null ? 'first' : history.next !== null ? 'more' : 'removed') : state === null || state.status === 'loading' ? 'loading' : state.status === 'error' ? 'error' : state.diff === null ? 'none' : 'ready';
  const diff = state?.status === 'ready' ? state.diff : null;
  return (
    <section tabIndex={-1} className="sheet-card changes-diff" aria-label="What changed" data-testid="changes-diff" data-state={shown} aria-busy={shown === 'loading'}>
      {shown === 'first' ? <p className="seo-empty-line">First capture: there is nothing to compare it with yet.</p> : null}
      {shown === 'removed' ? <p className="seo-empty-line">{history.skipped ? 'The version before this one is no longer kept, or could not be read back.' : 'Earlier versions removed: the version before this one is no longer kept.'}</p> : null}
      {shown === 'more' || shown === 'further' ? (
        <p className="seo-empty-line">
          {shown === 'more' ? 'The version before this one is further back.' : 'A version you chose is further back.'}{' '}
          <button type="button" className="seo-action" aria-disabled={history.loadingMore} onClick={onLoadMore}>
            Load more
          </button>
          {history.moreFailed ? ' More versions could not be read.' : null}
        </p>
      ) : null}
      {shown === 'loading' ? <p className="seo-empty-line">Comparing…</p> : null}
      {shown === 'error' ? (
        <div className="changes-error" data-testid="changes-diff-error">
          <p className="seo-empty-line">The diff could not be read.</p>
          <button type="button" className="panel-button" data-testid="changes-diff-retry" onClick={retry}>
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

/** What the user chose to compare (`null`: the newest lane, version or pair). */
interface Choice {
  readonly lane: string | null;
  readonly to: string | null;
  readonly from: string | null;
  /** When (`performance.now()`): what is saved by a capture started later replaces it. */
  readonly at: number;
}
const NO_CHOICE: Choice = { lane: null, to: null, from: null, at: Number.NEGATIVE_INFINITY };

function PageChanges({ tab, response: latest }: { readonly tab: TabState; readonly response: SeoAuditResponse | null }) {
  // The last page's audit says nothing of this one.
  const response = latest !== null && samePage(latest.url, tab.url) ? latest : null;
  const url = pageUrlOf(tab.url);
  // The project captures go to (`capture-project.ts`: the project picker sets it).
  const projectId = useCaptureProject();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ readonly text: string; readonly kind: string } | null>(null);
  const [choice, setChoice] = useKept<Choice>(`changes-choice:${url}`, NO_CHOICE);
  const chosen = useRef(choice);
  chosen.current = choice;
  const choose = (next: Omit<Choice, 'at'>) => setChoice({ ...next, at: performance.now() });
  const [captured, setCaptured] = useState<string | null>(null);
  /** The version of the last capture: listed, whatever is shown. */
  const lastCaptured = useRef<string | null>(null);
  const history = useHistory(url, () => [chosen.current.to, chosen.current.from, lastCaptured.current].filter((id) => id !== null));
  const { reload } = history;
  // Bumped after each saved screenshot: the gallery reads again.
  const [shots, setShots] = useState(0);
  const announceShot = useCallback((answer: TakeScreenshotAnswer | null | undefined) => setOutcome(answer === undefined ? null : { text: screenshotOutcomeText(answer), kind: screenshotOutcomeKind(answer) }), []);
  const shotSaved = useCallback(() => setShots((n) => n + 1), []);
  const audit: AuditState = response?.status ?? 'none';
  const capturable = canCapture(tab, response);
  const { state } = history;
  const versions = state.status === 'ready' ? state.versions : [];
  const inPart = state.status === 'ready' && listedInPart(state);

  // After a capture of this page, from here or the palette: the history is read again as far as it was listed, and the
  // capture's lane shown, newest first; but what was chosen since the capture was started stays.
  useEffect(
    () =>
      onPageCaptured((capture) => {
        if (capture.answer?.status !== 'captured' || pageUrlOf(capture.url) !== url) return;
        const { versionId } = capture.answer;
        if (chosen.current.at < capture.startedAt) {
          setCaptured(versionId);
          setChoice(NO_CHOICE);
          chosen.current = NO_CHOICE;
        }
        lastCaptured.current = versionId;
        reload();
      }),
    [reload, url],
  );

  const capture = async () => {
    if (!capturable || busy) return;
    setBusy(true);
    setOutcome(null);
    const answer = await capturePageAt(tab.url, () => capturePage(tab.id, projectId));
    setBusy(false);
    setOutcome({ text: captureOutcomeText(answer), kind: captureOutcomeKind(answer) });
  };

  const lanes = groupByLane(versions);
  const lane = shownLane(lanes, choice.lane ?? versions.find((version) => version.versionId === captured)?.laneKey ?? null);
  useSheetStatus(
    busy
      ? 'Saving version…'
      : state.status === 'loading'
        ? 'Reading versions…'
        : state.status === 'error'
          ? 'History unavailable'
          : `${countBadge(versions.length, inPart)} saved ${versions.length === 1 && !inPart ? 'version' : 'versions'}`,
  );
  const to = lane ? (lane.versions.find((version) => version.versionId === choice.to) ?? lane.versions[0]!) : null;
  const from = lane && to ? compareFrom(lane, to.versionId, choice.from) : null;
  const further = state.status === 'ready' && state.next !== null && [choice.to, choice.from].some((id) => id !== null && !versions.some((version) => version.versionId === id));
  // A choice says all of what is compared, so a version saved later moves none of it.
  const select = (versionId: string) => choose({ lane: lane!.key, to: versionId, from: null });
  const compare = (versionId: string) => choose({ lane: lane!.key, to: to!.versionId, from: versionId });
  const save = (
    // Busy or not possible yet, it keeps the focus it has (aria-disabled); the line under it says why.
    <button
      type="button"
      className="panel-button panel-button-primary changes-capture"
      data-testid="changes-capture"
      data-busy={busy}
      aria-disabled={!capturable || busy}
      aria-describedby={capturable ? undefined : 'changes-capture-hint'}
      onClick={() => void capture()}
    >
      <CaptureGlyph />
      <span>{busy ? 'Capturing…' : 'Save version'}</span>
    </button>
  );

  return (
    <>
      <section tabIndex={-1} className="sheet-card changes-capture-card" aria-label="Versions">
        {lanes.length > 1 && lane !== null ? (
          <LaneChips
            lanes={lanes}
            shown={lane.key}
            more={inPart}
            onChoose={(key) => choose({ lane: key, to: lanes.find((other) => other.key === key)!.versions[0]!.versionId, from: null })}
          />
        ) : null}
        <Timeline lane={lane} from={further ? null : from} to={to} onSelect={select} onCompare={compare} more={{ state, load: history.loadMore }} save={save} />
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
          <button type="button" className="panel-button" data-testid="changes-retry" onClick={reload}>
            <ReloadIcon />
            <span>Retry</span>
          </button>
        </div>
      ) : null}
      {state.status === 'ready' && state.skipped ? (
        <p className="changes-note" data-tone="warn" data-testid="changes-skipped">
          Some versions of this page could not be read back.
        </p>
      ) : null}
      {state.status === 'ready' && lane === null && !state.skipped ? (
        <Hint
          testId="changes-empty"
          title="No captures of this page yet"
          message="Save version keeps what this page tells search engines, so later captures can show what changed, region by region."
        />
      ) : null}
      {state.status === 'ready' && to !== null ? <DiffView from={from} to={to} further={further} history={state} onLoadMore={history.loadMore} /> : null}
      <PageScreenshots tab={tab} url={pageUrlOf(tab.url)} projectId={projectId} announce={announceShot} saved={shotSaved} generation={shots} />
    </>
  );
}

/** Where the focus of a control that went away goes, from what is left around it (`useFocusKept`). */
function focusAfter(near: Element, panel: HTMLElement | null): HTMLElement | null | undefined {
  const find = (selector: string, inside: string) => near.closest(inside)?.querySelector<HTMLElement>(selector);
  return (
    // A closed preview's: what opens it. The gallery's and the comparison's: that card.
    find('.changes-shot-actions button', '.changes-shot-item') ??
    near.closest<HTMLElement>('.changes-shots, .changes-diff') ??
    // An area selection's Cancel: what starts one, or what shows it.
    find('.changes-shot-panel:not([hidden]) [data-shot="area"]', '.changes-shot') ??
    find('.changes-project-select', '.changes-project-row') ??
    find('.changes-shots-toggle', '.changes-shot') ??
    find('.changes-version[tabindex="0"]', '#changes-versions') ??
    panel?.querySelector<HTMLElement>('.changes-capture-card, .changes-hint')
  );
}

/** The Changes panel for the active tab (`response`: its audit as the sidebar shows it; history does not wait for it). */
export function Changes({ tab, response }: { readonly tab: TabState | undefined; readonly response: SeoAuditResponse | null }) {
  const panel = useRef<HTMLDivElement>(null);
  useFocusKept(panel, (near) => focusAfter(near, panel.current));
  return (
    <div ref={panel} className="changes" data-testid="changes" data-audit={response?.status ?? 'none'} data-audit-at={response?.status === 'ready' ? response.audit.takenAt : undefined}>
      {!tab || !isWebUrl(tab.url) || tab.error !== null || tab.crashed ? (
        <Hint testId="changes-no-page" title="No page to track" message="Open a web page (http or https) to capture it and see how it changes over time." />
      ) : (
        // A new tab or page starts afresh: its own history, lanes, selection and capture outcome. An
        // in-page anchor (`#fragment`) is the same page.
        <PageChanges key={`${tab.id} ${pageUrlOf(tab.url)}`} tab={tab} response={response} />
      )}
    </div>
  );
}
