import { useLayoutEffect, useRef, useState } from 'react';
import { UPDATE_BAR_LABELS as labels, UPDATE_TRACK_LABEL } from '@app/specs/update-client.spec';
import { requestHelpSheet, requestReleaseNotes } from '../help-palette';
import { useFocusKept } from '../hooks/useFocusKept';
import { knownUpdate, updateActions, useUpdate } from '../hooks/useUpdate';
import { AlertIcon, StopIcon } from '../icons';
import { registerPaletteActions } from '../palette/registry';
import { updatePaletteSources } from '../update-palette';
import { updateBarView, updateTrack, type UpdateBarView, type UpdateTrack } from '../update-view';
import '../update-notice.css';
import { SendIcon } from './agent/agent-icons';

const unregisterPaletteActions = registerPaletteActions(...updatePaletteSources({ check: updateActions.check, setChecks: updateActions.setChecks, known: knownUpdate }));
import.meta.hot?.dispose(unregisterPaletteActions);

type Notice = Exclude<UpdateBarView, { kind: 'hidden' }>;

// A live WebContentsView draws over the notice. A Page-Column Sheet collapses the
// Page Card to zero height and draws under the notice. Keep clear of both.
function useNoticeRoom(visible: boolean, livePage: boolean) {
  const slot = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<'free' | 'sheet' | 'rail'>('free');
  useLayoutEffect(() => {
    const rail = slot.current?.closest('.seo-rail');
    const page = document.querySelector('.page-area');
    const sidebar = rail?.closest('.seo');
    if (!visible || !page || !rail || !sidebar) {
      setRoom('free');
      return;
    }
    const measure = () => {
      const bounds = page.getBoundingClientRect();
      if (!livePage && bounds.height > 0) return setRoom('free');
      const gap = bounds.left - rail.getBoundingClientRect().right;
      setRoom(gap >= 264 ? 'sheet' : 'rail');
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(sidebar);
    observer.observe(page);
    return () => observer.disconnect();
  }, [visible, livePage]);
  return { slot, room };
}

// specs/update-client.feature.md. This stays mounted even at rest so the palette and
// About frost share a single update.watch subscription with the SEO Rail.
export function UpdateNotice({ livePage, sheetOpen, openSheet }: {
  readonly livePage: boolean;
  readonly sheetOpen: boolean;
  readonly openSheet: () => void;
}) {
  const state = useUpdate();
  const view = updateBarView(state);
  const visible = view.kind !== 'hidden';
  const { slot, room } = useNoticeRoom(visible, livePage);
  const trigger = useRef<HTMLButtonElement>(null);
  // Main can take any of this away at any time (a download starts, a scheduled check hides it all): focus that
  // was on it goes to the card's own button, else the trigger, else Settings under it, which is always there.
  useFocusKept(slot, () => slot.current?.querySelector<HTMLElement>('.update-dismiss') ?? trigger.current ?? slot.current?.closest('.seo-rail')?.querySelector<HTMLElement>('.seo-rail-settings'));
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const expanded = visible && room !== 'rail' && !dismissed.has(view.key);
  const toggle = () => {
    if (!visible) return;
    if (room === 'rail') {
      if (sheetOpen) return void requestHelpSheet('about');
      openSheet();
    }
    setDismissed((keys) => {
      const next = new Set(keys);
      if (expanded) next.add(view.key);
      else next.delete(view.key);
      return next;
    });
    if (expanded) trigger.current?.focus({ preventScroll: true });
  };
  return (
    <div ref={slot} className="update-slot" data-testid="update-slot" data-update-status={state?.status.kind ?? 'none'}
      aria-live="polite" onKeyDown={(event) => {
        if (expanded && event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          toggle();
        }
      }}>
      {visible && (
        <button ref={trigger} type="button" className="tool update-trigger" data-testid="update-trigger"
          data-compact={room === 'rail'} aria-label={labels.trigger} title={view.text}
          aria-expanded={expanded} aria-controls={expanded ? 'update-notice' : undefined} onClick={toggle}>
          {view.kind === 'error' ? <AlertIcon /> : <SendIcon />}
          <span className="update-trigger-label">{labels.trigger}</span>
        </button>
      )}
      {expanded && <NoticeContent view={view} track={updateTrack(state)} bounded={room === 'sheet'} onDismiss={toggle} />}
    </div>
  );
}

// One card from the offer to the restart: its title, its track and its action change in place.
function NoticeContent({ view, track, bounded, onDismiss }: { readonly view: Notice; readonly track: UpdateTrack | null; readonly bounded: boolean; readonly onDismiss: () => void }) {
  const [busy, setBusy] = useState(false);
  const act = (run: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    void run().finally(() => setBusy(false));
  };
  return (
    <section className="update-notice" id="update-notice" data-testid="update-notice" data-kind={view.kind}
      data-bounded={bounded} aria-labelledby="update-text">
      <div className="update-body">
        <div className="update-head">
          <p className="update-text" id="update-text" data-testid="update-text">
            {view.kind === 'available' ? labels.available : view.text}
          </p>
          <button type="button" className="update-dismiss" data-testid="update-dismiss" aria-label={labels.dismiss} title={labels.dismiss} onClick={onDismiss}>
            <StopIcon />
          </button>
        </div>
        {track && (
          <>
            <p className="update-versions" data-testid="update-versions">
              {track.from} <span aria-hidden="true">→</span><span className="visually-hidden"> to </span> <strong>{track.to}</strong>
            </p>
            <ol className="update-track" aria-label={UPDATE_TRACK_LABEL}>
              {track.steps.map((step) => (
                <li key={step.id} className="update-step" data-testid={`update-step-${step.id}`} data-state={step.state} aria-current={step.state === 'current' ? 'step' : undefined}>
                  {step.id === 'download' && view.kind === 'downloading'
                    ? <progress className="update-step-bar" data-testid="update-progress" max={Math.max(1, view.total)} value={Math.min(view.bytes, Math.max(1, view.total))} aria-label={view.text} />
                    : <span className="update-step-bar" />}
                  <span className="update-step-name">{step.label}</span>
                  <span>{step.note}</span>
                </li>
              ))}
            </ol>
          </>
        )}
        {view.kind === 'available' && view.requiredText && <p className="update-required" data-testid="update-required">{view.requiredText}</p>}
        {(view.kind === 'available' || view.kind === 'ready') && (
          <div className="update-actions">
            {/* A key each: a button never turns into another action while it has focus. */}
            {view.kind === 'available' ? (
              <button key="download" type="button" className="update-button update-primary" data-testid="update-download" aria-disabled={busy || undefined}
                onClick={() => act(updateActions.download)}>
                {labels.download}
              </button>
            ) : (
              <button key={view.canShowFile ? 'show-file' : 'restart'} type="button" className="update-button update-primary" data-testid={view.canShowFile ? 'update-show-file' : 'update-restart'} aria-disabled={busy || undefined} onClick={() => act(updateActions.install)}>
                {view.canShowFile ? labels.showFile : labels.restart}
              </button>
            )}
            {view.kind === 'available' && view.notes !== '' && (
              <button type="button" className="update-button update-quiet" data-testid="update-release-notes" onClick={requestReleaseNotes}>
                {labels.releaseNotes}
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
