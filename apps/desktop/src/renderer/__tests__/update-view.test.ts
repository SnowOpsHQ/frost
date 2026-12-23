// Spec: specs/update-client.spec.ts (Chrome: UPDATE_BAR_KINDS, UPDATE_ERROR_MESSAGES, UPDATE_PALETTE_LABELS)
// Acceptance: specs/update-client.feature.md (Chrome)
import { describe, expect, test, vi } from 'vitest';
import {
  UPDATE_BAR_KINDS,
  UPDATE_ERROR_MESSAGES,
  UPDATE_ERROR_REASONS,
  UPDATE_ERROR_STEPS,
  UPDATE_PALETTE_LABELS,
  UPDATE_PALETTE_MESSAGES,
  UPDATE_REQUIRED_TEXT,
  UPDATE_STATUS_KINDS,
  type UpdateChecks,
  type UpdateState,
  type UpdateStatus,
} from '@app/specs/update-client.spec';
import { createPaletteRegistry, type PaletteContext } from '../palette/registry';
import { updatePaletteSources } from '../update-palette';
import { checkOutcome, downloadPercent, formatBytes, updateBarView, updateTrack } from '../update-view';

const state = (status: UpdateStatus, checks: UpdateChecks = 'on', version = 5): UpdateState => ({ version, currentVersion: '1.2.0', electronVersion: '45.7.0', chromiumVersion: '156.0.0.0', canStage: false, checks, lastCheckedAt: null, status });
const AVAILABLE: UpdateStatus = { kind: 'available', version: '1.3.0', notes: 'frost 1.3.0\n\n- <b>Fixes</b>.', releasedAt: '2026-10-28T00:00:00Z', required: false, size: 84_213_000 };

describe('update bar view', () => {
  test('update-bar-hidden-at-rest', () => {
    expect(updateBarView(null)).toEqual({ kind: 'hidden' });
    for (const kind of ['disabled', 'off', 'idle', 'checking', 'up-to-date'] as const) expect([kind, updateBarView(state({ kind })).kind]).toEqual([kind, 'hidden']);
    // Exactly the spec's kinds get a row.
    const shown = UPDATE_STATUS_KINDS.filter((kind) => {
      const status: UpdateStatus =
        kind === 'available' ? AVAILABLE : kind === 'downloading' ? { kind, version: '1.3.0', bytes: 1, total: 2 } : kind === 'ready' ? { kind, version: '1.3.0', install: 'manual', fileName: 'f' } : kind === 'error' ? { kind, reason: 'internal' } : { kind };
      return updateBarView(state(status)).kind !== 'hidden';
    });
    expect(shown).toEqual([...UPDATE_BAR_KINDS]);
  });

  test('update-bar-available', () => {
    const view = updateBarView(state(AVAILABLE));
    expect(view).toEqual({
      kind: 'available',
      key: 'available:1.3.0',
      version: '1.3.0',
      text: 'frost 1.3.0 is available',
      requiredText: null,
      canSkip: true,
      // The notes as they were signed: plain text (the bar puts them in a text node).
      notes: 'frost 1.3.0\n\n- <b>Fixes</b>.',
      sizeText: '84.2 MB',
    });
    // Required: it says so, and there is no Skip.
    const required = updateBarView(state({ ...AVAILABLE, required: true }));
    expect(required).toMatchObject({ kind: 'available', requiredText: UPDATE_REQUIRED_TEXT, canSkip: false });
    // Later hides this version's offer only (the key is per version).
    expect(updateBarView(state({ ...AVAILABLE, version: '1.3.1' }))).toMatchObject({ key: 'available:1.3.1' });
  });

  test('update-bar-downloading', () => {
    expect(updateBarView(state({ kind: 'downloading', version: '1.3.0', bytes: 21_000, total: 84_000 }))).toEqual({
      kind: 'downloading',
      key: 'downloading:1.3.0',
      text: 'Downloading frost 1.3.0…',
      bytes: 21_000,
      total: 84_000,
      percent: 25,
    });
    expect(downloadPercent(0, 0)).toBe(0);
    expect(downloadPercent(5, 0)).toBe(0);
    expect(downloadPercent(999, 1000)).toBe(99);
    expect(downloadPercent(1000, 1000)).toBe(100);
    expect(downloadPercent(2000, 1000)).toBe(100);
    expect(downloadPercent(Number.NaN, 1000)).toBe(0);
  });

  test('update-bar-ready', () => {
    expect(updateBarView(state({ kind: 'ready', version: '1.3.0', install: 'manual', fileName: 'frost-1.3.0-x64-setup.exe' }))).toEqual({
      kind: 'ready',
      key: 'ready:1.3.0',
      text: "frost 1.3.0 is downloaded and verified. Open the file to install it.",
      canShowFile: true,
    });
    expect(updateBarView(state({ kind: 'ready', version: '1.3.0', install: 'manual', fileName: 'frost.AppImage' })))
      .toMatchObject({ text: expect.stringMatching(/move the AppImage.*make it executable.*before opening/i) });
    expect(updateBarView(state({ kind: 'ready', version: '1.3.0', install: 'restart', fileName: 'x' }))).toEqual({ kind: 'ready', key: 'ready:1.3.0', text: 'frost 1.3.0 is ready. Restart to finish updating.', canShowFile: false });
  });

  test('update-error-says-only-what-main-knows', () => {
    const text = (deleted?: boolean) => {
      const view = updateBarView(state({ kind: 'error', reason: 'hash-mismatch', version: '1.3.0', ...(deleted === undefined ? {} : { deleted }) }));
      return view.kind === 'error' ? view.text : '';
    };
    // Staging can stop at the size, before any digest: no words about a checksum. "Deleted" only once main saw it go.
    for (const said of [text(), text(true), text(false)]) expect(said).not.toMatch(/checksum/i);
    expect(text(true)).toBe('The update file failed its check against the signed release, so it wasn’t used. It was deleted.');
    expect(text(false)).toBe('The update file failed its check against the signed release, so it wasn’t used. It may still be on this computer.');
    expect(text()).toBe(UPDATE_ERROR_MESSAGES['hash-mismatch']);
    for (const message of Object.values(UPDATE_ERROR_MESSAGES)) expect(message).not.toMatch(/deleted|discarded/);
  });

  test('update-bar-error', () => {
    for (const reason of UPDATE_ERROR_REASONS) {
      const view = updateBarView(state({ kind: 'error', reason }));
      expect(view).toEqual({ kind: 'error', key: `error:${reason}:5`, reason, text: UPDATE_ERROR_MESSAGES[reason] });
      // frost's own short line: one sentence, no placeholder left.
      expect(UPDATE_ERROR_MESSAGES[reason]).toMatch(/^[A-Z][^{}<>]{8,100}\.$/);
    }
    // The same error after a new check is a new notice (a dismissed one shows again), seen states in between or not.
    const first = updateBarView(state({ kind: 'error', reason: 'hash-mismatch', version: '1.3.0' }, 'on', 7));
    const again = updateBarView(state({ kind: 'error', reason: 'hash-mismatch', version: '1.3.0' }, 'on', 9));
    expect(first).toMatchObject({ key: 'error:hash-mismatch:7', text: UPDATE_ERROR_MESSAGES['hash-mismatch'] });
    expect(again.kind === 'error' && first.kind === 'error' && again.key !== first.key).toBe(true);
  });

  test('update-notice-track', () => {
    const read = (at: UpdateState) => updateTrack(at)?.steps.map((step) => `${step.label}: ${step.note} (${step.state})`);
    const staged = (status: UpdateStatus): UpdateState => ({ ...state(status), canStage: true });
    // Nothing offered: no track.
    expect(updateTrack(null)).toBeNull();
    for (const kind of ['disabled', 'off', 'idle', 'checking', 'up-to-date'] as const) expect(updateTrack(state({ kind }))).toBeNull();
    expect(updateTrack(state(AVAILABLE))).toMatchObject({ from: '1.2.0', to: '1.3.0' });
    expect(read(state(AVAILABLE))).toEqual(['Download: 84.2 MB (current)', 'Check: Signed checksum (todo)', 'Show file: When you choose (todo)']);
    expect(read(staged({ kind: 'downloading', version: '1.3.0', bytes: 21, total: 84 }))).toEqual(['Download: 25% (current)', 'Check: Signed checksum (todo)', 'Restart: When you choose (todo)']);
    // Verified only once main says ready; what the last step is comes from what main has ready.
    expect(read(state({ kind: 'ready', version: '1.3.0', install: 'manual', fileName: 'f' }))).toEqual(['Download: Done (done)', 'Check: Verified (done)', 'Show file: When you choose (current)']);
    expect(read(state({ kind: 'ready', version: '1.3.0', install: 'restart', fileName: 'f' }))?.[2]).toBe('Restart: When you choose (current)');
    // An error of an offered version: the step it stopped at, and nothing after it claimed.
    expect(read(state({ kind: 'error', reason: 'hash-mismatch', version: '1.3.0' }))).toEqual(['Download: Done (done)', 'Check: Failed (failed)', 'Show file: When you choose (todo)']);
    // Main says install-failed only once every check passed.
    expect(read(state({ kind: 'error', reason: 'install-failed', version: '1.3.0' }))).toEqual(['Download: Done (done)', 'Check: Verified (done)', 'Restart: Failed (failed)']);
    // A wrong size stops the download, perhaps before a byte arrived: it was never done.
    for (const reason of ['too-large', 'size-mismatch', 'download-failed'] as const) {
      expect(read(state({ kind: 'error', reason, version: '1.3.0' })), reason).toEqual(['Download: Failed (failed)', 'Check: Signed checksum (todo)', 'Show file: When you choose (todo)']);
    }
    for (const reason of UPDATE_ERROR_REASONS) {
      expect(updateTrack(state({ kind: 'error', reason })), reason).toBeNull();
      const track = updateTrack(state({ kind: 'error', reason, version: '1.3.0' }));
      expect(track?.steps.find((step) => step.state === 'failed')?.id, reason).toBe(UPDATE_ERROR_STEPS[reason]);
    }
  });

  test('format-bytes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(999)).toBe('999 B');
    expect(formatBytes(1000)).toBe('1.0 kB');
    expect(formatBytes(84_213_000)).toBe('84.2 MB');
    expect(formatBytes(1_073_741_824)).toBe('1.1 GB');
    expect(formatBytes(Number.NaN)).toBe('0 B');
  });
});

describe('update palette', () => {
  const ctx = { state: null, tab: undefined, audit: null, sidebarOpen: false, chrome: { openPanel: vi.fn(), setSidebarOpen: vi.fn() } } as PaletteContext;
  const setup = (known: UpdateState | undefined, answer: UpdateState | null = state({ kind: 'up-to-date' })) => {
    const api = { check: vi.fn(async () => answer), setChecks: vi.fn(async (checks: UpdateChecks) => (answer === null ? null : { ...answer, checks })), known: () => known };
    const registry = createPaletteRegistry();
    registry.register(...updatePaletteSources(api));
    return { api, offered: () => registry.resolve(ctx), labels: () => registry.resolve(ctx).map((action) => action.label) };
  };

  test('update-palette', async () => {
    // No feed, or no state yet: nothing update-related is offered.
    expect(setup(undefined).labels()).toEqual([]);
    expect(setup(state({ kind: 'disabled' })).labels()).toEqual([]);
    expect(setup(state({ kind: 'disabled' }, 'off')).labels()).toEqual([]);
    // With a feed: Check, and the toggle for the current setting.
    expect(setup(state({ kind: 'idle' })).labels()).toEqual([UPDATE_PALETTE_LABELS.check, UPDATE_PALETTE_LABELS.checksOff]);
    expect(setup(state({ kind: 'off' }, 'off')).labels()).toEqual([UPDATE_PALETTE_LABELS.check, UPDATE_PALETTE_LABELS.checksOn]);
    // Check answers what it found.
    const run = async (answer: UpdateState | null) => {
      const { offered } = setup(state({ kind: 'idle' }), answer);
      return offered()[0]!.run(ctx);
    };
    expect(await run(state({ kind: 'up-to-date' }))).toBe(UPDATE_PALETTE_MESSAGES.upToDate);
    expect(await run(state({ kind: 'up-to-date', skipped: '1.3.0' }))).toBe('You skipped frost 1.3.0. The next version will be offered.');
    expect(await run(state(AVAILABLE))).toBe('frost 1.3.0 is available');
    expect(await run(state({ kind: 'error', reason: 'bad-envelope' }))).toBe(UPDATE_ERROR_MESSAGES['bad-envelope']);
    expect(await run(state({ kind: 'ready', version: '1.3.0', install: 'manual', fileName: 'f' }))).toBe(UPDATE_PALETTE_MESSAGES.busy);
    expect(await run(null)).toBe(UPDATE_PALETTE_MESSAGES.failed);
    // The toggle saves the other setting.
    const on = setup(state({ kind: 'idle' }));
    expect(await on.offered()[1]!.run(ctx)).toBe(UPDATE_PALETTE_MESSAGES.checksOff);
    expect(on.api.setChecks).toHaveBeenCalledWith('off');
    const off = setup(state({ kind: 'off' }, 'off'));
    expect(await off.offered()[1]!.run(ctx)).toBe(UPDATE_PALETTE_MESSAGES.checksOn);
    expect(off.api.setChecks).toHaveBeenCalledWith('on');
    const failing = setup(state({ kind: 'idle' }), null);
    expect(await failing.offered()[1]!.run(ctx)).toBe(UPDATE_PALETTE_MESSAGES.settingFailed);
    expect(checkOutcome(state({ kind: 'checking' }))).toBe(UPDATE_PALETTE_MESSAGES.checking);
  });

  test('update-palette-says-what-a-check-does-now', async () => {
    const says = (status: Parameters<typeof state>[0]) => {
      const { description } = setup(state(status)).offered().find((action) => action.id === 'update.check')!;
      return typeof description === 'function' ? description(ctx) : description;
    };
    // At most one request a minute (`UPDATE_SCHEDULE.manualMinIntervalMs`).
    for (const kind of ['idle', 'off', 'up-to-date'] as const) expect(says({ kind }), kind).toBe('Asks whether a newer frost is out, unless frost asked less than a minute ago. Nothing is downloaded until you choose to.');
    // While one is asked, downloaded or ready, nothing new is asked (`update.check` answers the state).
    expect(says({ kind: 'checking' })).toBe('frost is already asking whether a newer version is out. Shows the answer.');
    expect(says({ kind: 'downloading', version: '1.3.0', bytes: 1, total: 2 })).toBe('Asks nothing now: an update is already downloading.');
    expect(says({ kind: 'ready', version: '1.3.0', install: 'manual', fileName: 'f' })).toBe('Asks nothing now: an update is already downloaded.');
    // Not asked, and nothing found to tell: it does not claim to be checking.
    for (const kind of ['idle', 'off'] as const) expect(checkOutcome(state({ kind })), kind).toBe('Not checked: frost asked less than a minute ago');
  });

  test('update-palette-says-what-automatic-checks-download', () => {
    const says = (known: UpdateState, id: string) => {
      const { description } = setup(known).offered().find((action) => action.id === id)!;
      return typeof description === 'function' ? description(ctx) : description;
    };
    // By hand: only the user's Download fetches anything.
    const manual = state({ kind: 'off' }, 'off');
    for (const id of ['update.check', 'update.checks-on']) expect(says(manual, id), id).toMatch(/Nothing is downloaded until you choose to\.$/);
    // Where frost stages updates, a scheduled check downloads what it finds by itself (`stage-verified-only`), and a
    // manual one can join one already running.
    const staged = { ...manual, canStage: true };
    for (const id of ['update.check', 'update.checks-on']) expect(says(staged, id), id).not.toMatch(/nothing is downloaded/i);
    expect(says(staged, 'update.checks-on')).toMatch(/downloads .* prepares .* next restart/);
    expect(says({ ...state({ kind: 'idle' }), canStage: true }, 'update.checks-off')).toMatch(/looking for updates and downloading them/);
  });
});
