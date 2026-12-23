import { useEffect, useId, useRef, useState } from 'react';
import type { TabState } from '@app/specs/browser.spec';
import { MAX_HISTORY_PAGE, type ScreenshotKind } from '@app/specs/capture-db.spec';
import { AREA_SELECT_HINT, FULL_PAGE_SCROLL_NOTE, type ScreenshotEntry, type ScreenshotsCursor, type TakeScreenshotAnswer } from '@app/specs/screenshot.spec';
import { SCREENSHOTS_PAGE_SIZE, canScreenshot, countBadge, formatBytes, laneLabel, listedInPart, pixelSizeText, screenshotAlt, screenshotInput, screenshotKindLabel } from '../../changes-view';
import { ChevronIcon, ReloadIcon } from '../../icons';
import { ipc } from '../../ipc';
import { samePage } from '../../page-identity';
import { openScreenshotEditor, useScreenshotEdits } from '../../screenshot-editor';
import { ProjectPicker } from './ProjectPicker';
import { useProjectsGeneration } from './projects-sheet';
import { useKept } from '../seo/SheetSection';
import { onScreenshotFinished, runScreenshot, useScreenshotRun, type ScreenshotTab } from './screenshot-runs';

// Screenshots in the Changes panel (acceptance `screenshot.feature.md`, The Changes panel): the
// Screenshot group (Viewport, Full page, Select area, with the full page's scrolling note and the
// area selection's Cancel; what runs is per tab, `screenshot-runs.ts`), and the page's gallery. Images are `data:` URLs main makes from the
// stored file (`screenshots.image`); a screenshot is only ever named by its row id. No inline styles
// (strict CSP).

/** `screenshots.take` of `tabId` (into `projectId`, Unfiled when `undefined`); `null` on an IPC failure. */
export const takeScreenshot = (tabId: number, kind: ScreenshotKind, projectId?: string): Promise<TakeScreenshotAnswer | null> =>
  ipc.screenshots.take.mutate(screenshotInput(tabId, kind, projectId)).catch(() => null);

const KINDS: readonly { readonly kind: ScreenshotKind; readonly label: string }[] = [
  { kind: 'viewport', label: 'Viewport' },
  { kind: 'full', label: 'Full page' },
  { kind: 'area', label: 'Select area' },
];

/** Takes a screenshot through the tab's run (`screenshot-runs.ts`): the panel and the palette both start them here. */
export const startScreenshot = (tab: ScreenshotTab, kind: ScreenshotKind, projectId?: string): Promise<TakeScreenshotAnswer | null> =>
  runScreenshot((id, which) => takeScreenshot(id, which, projectId), tab, kind);

/**
 * The panel's last card: where a version and a screenshot are filed (the project picker) and, behind
 * "Screenshots · N", the Screenshot group and the page's gallery. `announce` gets each outcome (`undefined`
 * as one starts here) for the panel's live region; `saved` is called after a screenshot was saved (the
 * gallery reads again: `generation`). What runs is the tab's (`useScreenshotRun`), wherever it was started,
 * so a remounted panel still shows the area's Cancel, open or not, and announces the outcome of a run of its own page.
 */
export function PageScreenshots({ tab, url, projectId, generation, announce, saved }: {
  readonly tab: TabState;
  readonly url: string;
  readonly projectId: string | undefined;
  readonly generation: number;
  readonly announce: (answer: TakeScreenshotAnswer | null | undefined) => void;
  readonly saved: () => void;
}) {
  const tabId = tab.id;
  const running = useScreenshotRun(tabId);
  const panelId = useId();
  const noteId = useId();
  const [open, setOpen] = useKept('screenshots', false);
  /** The gallery's count badge (`null`: not read). */
  const [count, setCount] = useState<string | null>(null);
  // The latest callbacks, so the listener is set up once per tab.
  const latest = useRef({ announce, saved });
  latest.current = { announce, saved };
  useEffect(
    () =>
      onScreenshotFinished((of, answer) => {
        // The tab can have gone to another page while the file was written: what ended is not this page's.
        if (of.id !== tabId || !samePage(of.url, url)) return;
        latest.current.announce(answer);
        if (answer?.status === 'saved') latest.current.saved();
      }),
    [tabId, url],
  );

  const enabled = canScreenshot(tab) && running === null;
  const take = (kind: ScreenshotKind) => {
    if (!enabled) return;
    announce(undefined);
    void startScreenshot(tab, kind, projectId);
  };

  return (
    <section className="sheet-card changes-shot" aria-label="Project and screenshots" data-testid="screenshot-controls" data-running={running ?? ''}>
      <div className="changes-foot-row">
        <ProjectPicker url={url} />
        <button type="button" className="panel-button changes-shots-toggle" data-testid="screenshots-toggle" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
          <span>
            Screenshots
            {running !== null ? ' · In progress' : count === null ? '' : ` · ${count}`}
          </span>
          <ChevronIcon />
        </button>
      </div>
      {running === 'area' ? (
        <div className="changes-shot-selecting" role="status" aria-live="polite" data-testid="screenshot-area-hint">
          <span>{AREA_SELECT_HINT}</span>
          <button
            type="button"
            className="seo-action"
            data-testid="screenshot-area-cancel"
            onClick={() => void ipc.screenshots.cancelArea.mutate({ tabId }).catch(() => false)}
          >
            Cancel
          </button>
        </div>
      ) : null}
      <div id={panelId} className="changes-shot-panel" hidden={!open}>
        <p className="changes-note changes-shot-note" id={noteId} data-testid="screenshot-full-note">
          {FULL_PAGE_SCROLL_NOTE}
        </p>
        <div className="seo-segmented changes-shot-kinds" role="group" aria-label="Take a screenshot">
          {KINDS.map(({ kind, label }) => (
            <button
              key={kind}
              data-shot={kind}
              type="button"
              className="seo-segment changes-shot-kind-button"
              data-testid={`screenshot-${kind}`}
              data-busy={running === kind}
              // Under way it keeps the focus it was pressed with (aria-disabled, and `take` answers nothing).
              aria-disabled={!enabled}
              // Explain scrolling before capture.
              title={kind === 'full' ? FULL_PAGE_SCROLL_NOTE : undefined}
              aria-describedby={kind === 'full' ? noteId : undefined}
              onClick={() => take(kind)}
            >
              {running === kind && kind !== 'area' ? 'Saving…' : label}
            </button>
          ))}
        </div>
        <ScreenshotGallery url={url} generation={generation} onCount={setCount} />
      </div>
    </section>
  );
}

/** A screenshot's time, to the minute. */
const shotTime = (ms: number): string => new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

type ImageState = { readonly status: 'loading' } | { readonly status: 'ready'; readonly src: string } | { readonly status: 'missing' };

/** `screenshots.image` of `id` at `size` while `wanted`; `missing` when main has none (the file is gone or changed). */
function useImage(id: string, size: 'thumb' | 'preview', wanted: boolean): ImageState {
  const [state, setState] = useState<ImageState>({ status: 'loading' });
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    setState({ status: 'loading' });
    ipc.screenshots.image
      .query({ id, size })
      .then((src) => live && setState(src === null ? { status: 'missing' } : { status: 'ready', src }))
      .catch(() => live && setState({ status: 'missing' }));
    return () => {
      live = false;
    };
  }, [id, size, wanted]);
  return state;
}

function ScreenshotItem({ entry }: { readonly entry: ScreenshotEntry }) {
  const thumb = useImage(entry.id, 'thumb', true);
  const [previewing, setPreviewing] = useKept(`screenshot-preview:${entry.id}`, false);
  const preview = useImage(entry.id, 'preview', previewing);
  const [note, setNote] = useState<string | null>(null);
  const alt = screenshotAlt(entry);
  /** Which press the note is of: an earlier one that ends later says nothing. */
  const pressed = useRef(0);
  const tell = async (run: () => Promise<boolean>, done: string | null, failed: string) => {
    const press = ++pressed.current;
    setNote(null);
    const ok = await run().catch(() => false);
    if (pressed.current === press) setNote(ok ? done : failed);
  };
  const reveal = () => tell(() => ipc.screenshots.reveal.mutate({ id: entry.id }), null, 'The file could not be shown.');
  const copy = () => tell(() => ipc.screenshots.copy.mutate({ id: entry.id }), 'Image copied.', 'The image could not be copied.');
  return (
    <li className="changes-shot-item" data-testid="screenshot" data-id={entry.id} data-kind={entry.kind}>
      <div className="changes-shot-thumb" data-state={thumb.status}>
        {thumb.status === 'ready' ? <img src={thumb.src} alt={alt} data-testid="screenshot-thumb" /> : <span className="changes-shot-missing">{thumb.status === 'loading' ? 'Loading…' : 'Image unavailable'}</span>}
      </div>
      <div className="changes-shot-meta">
        <span className="changes-shot-head">
          <span className="changes-shot-kind" data-testid="screenshot-kind">
            {screenshotKindLabel(entry.kind)}
          </span>
          <span className="changes-shot-time">{shotTime(entry.createdAt)}</span>
        </span>
        <span className="changes-shot-size" data-testid="screenshot-size">
          {pixelSizeText(entry.width, entry.height)} · {formatBytes(entry.bytes)}
        </span>
        <span className="changes-shot-chips">
          <span className="seo-chip changes-shot-profile" data-testid="screenshot-profile">
            {laneLabel(entry)}
          </span>
          {entry.editedFrom !== null ? (
            <span className="seo-chip changes-shot-edited" data-testid="screenshot-edited" title="An edited copy; saving it left the original unchanged">
              Edited
            </span>
          ) : null}
        </span>
        <span className="changes-shot-actions">
          <button type="button" className="seo-action" data-testid="screenshot-preview-toggle" aria-expanded={previewing} onClick={() => setPreviewing(!previewing)}>
            {previewing ? 'Hide preview' : 'Preview'}
          </button>
          <button type="button" className="seo-action" data-testid="screenshot-edit" onClick={() => openScreenshotEditor(entry)}>
            Edit
          </button>
          <button type="button" className="seo-action" data-testid="screenshot-reveal" onClick={() => void reveal()}>
            Reveal in folder
          </button>
          <button type="button" className="seo-action" data-testid="screenshot-copy" onClick={() => void copy()}>
            Copy image
          </button>
        </span>
        <span className="changes-note changes-shot-feedback" role="status" aria-live="polite" data-testid="screenshot-feedback">
          {note ?? ''}
        </span>
      </div>
      {previewing ? (
        <figure className="changes-shot-preview" data-testid="screenshot-preview" data-state={preview.status}>
          {preview.status === 'ready' ? <img src={preview.src} alt={alt} data-testid="screenshot-preview-image" /> : <p className="seo-empty-line">{preview.status === 'loading' ? 'Loading the preview…' : 'The image could not be read.'}</p>}
          <button type="button" className="panel-button changes-shot-close" data-testid="screenshot-preview-close" onClick={() => setPreviewing(false)}>
            Close preview
          </button>
        </figure>
      ) : null}
    </li>
  );
}

type GalleryState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly screenshots: readonly ScreenshotEntry[]; readonly next: ScreenshotsCursor | null; readonly skipped: boolean; readonly loadingMore: boolean; readonly moreFailed: boolean };

/** The page's screenshots, newest first: read on mount and whenever `generation` changes (after a screenshot, as many as were listed and one more). */
function ScreenshotGallery({ url, generation, onCount }: { readonly url: string; readonly generation: number; readonly onCount: (count: string | null) => void }) {
  const [state, setState] = useState<GalleryState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const listed = useRef(0);
  // Read again when projects change: a delete or a purge (`Retention.tsx`) may have removed screenshots.
  const projects = useProjectsGeneration();
  // And after an edited copy is saved (Phase 11 Task 7).
  const edits = useScreenshotEdits();
  listed.current = state.status === 'ready' ? state.screenshots.length : 0;
  useEffect(() => {
    let live = true;
    const limit = Math.min(MAX_HISTORY_PAGE, Math.max(SCREENSHOTS_PAGE_SIZE, listed.current + 1));
    ipc.screenshots.list
      .query({ url, limit })
      .then((answer) => live && setState(answer.failed ? { status: 'error' } : { status: 'ready', screenshots: answer.screenshots, next: answer.next, skipped: answer.skipped === true, loadingMore: false, moreFailed: false }))
      .catch(() => live && setState({ status: 'error' }));
    return () => {
      live = false;
    };
  }, [url, generation, attempt, projects, edits]);
  const badge = state.status === 'ready' ? countBadge(state.screenshots.length, listedInPart(state)) : null;
  useEffect(() => onCount(badge), [badge, onCount]);
  const loadMore = () => {
    if (state.status !== 'ready' || state.next === null || state.loadingMore) return;
    const { next } = state;
    setState({ ...state, loadingMore: true, moreFailed: false });
    const settle = (change: (current: Extract<GalleryState, { status: 'ready' }>) => GalleryState) => setState((current) => (current.status === 'ready' && current.next === next ? change(current) : current));
    ipc.screenshots.list
      .query({ url, cursor: next, limit: SCREENSHOTS_PAGE_SIZE })
      .then((answer) =>
        settle((current) => {
          if (answer.failed) return { ...current, loadingMore: false, moreFailed: true };
          const seen = new Set(current.screenshots.map((shot) => shot.id));
          return { ...current, screenshots: [...current.screenshots, ...answer.screenshots.filter((shot) => !seen.has(shot.id))], next: answer.next, skipped: current.skipped || answer.skipped === true, loadingMore: false };
        }),
      )
      .catch(() => settle((current) => ({ ...current, loadingMore: false, moreFailed: true })));
  };

  return (
    <section tabIndex={-1} className="changes-shots" aria-label="Screenshots of this page" data-testid="screenshots" data-state={state.status}>
      {state.status === 'loading' ? <p className="seo-empty-line">Reading this page’s screenshots…</p> : null}
      {state.status === 'error' ? (
        <div className="changes-error">
          <p className="seo-empty-line">The screenshots of this page could not be read.</p>
          <button
            type="button"
            className="panel-button"
            onClick={() => setAttempt((n) => n + 1)}
          >
            <ReloadIcon />
            <span>Retry</span>
          </button>
        </div>
      ) : null}
      {state.status === 'ready' && state.screenshots.length === 0 && !state.skipped ? (
        <p className="seo-empty-line" data-testid="screenshots-empty">
          No screenshots of this page yet. They are kept on this computer, in frost’s profile folder.
        </p>
      ) : null}
      {state.status === 'ready' && state.screenshots.length > 0 ? (
        <ul className="changes-shot-list" aria-label="Screenshots, newest first">
          {state.screenshots.map((entry) => (
            <ScreenshotItem key={entry.id} entry={entry} />
          ))}
        </ul>
      ) : null}
      {state.status === 'ready' && state.next !== null ? (
        <button type="button" className="seo-action changes-load-more" data-testid="screenshots-load-more" data-busy={state.loadingMore} aria-disabled={state.loadingMore} onClick={loadMore}>
          {state.loadingMore ? 'Loading…' : 'Load more'}
        </button>
      ) : null}
      {state.status === 'ready' && state.skipped ? <p className="seo-empty-line">Some screenshots of this page could not be read back.</p> : null}
      {state.status === 'ready' && state.moreFailed ? <p className="seo-empty-line">More screenshots could not be read.</p> : null}
    </section>
  );
}
