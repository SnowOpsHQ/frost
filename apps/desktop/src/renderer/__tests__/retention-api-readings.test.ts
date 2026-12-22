// @vitest-environment jsdom
// Spec: specs/retention.spec.ts (PurgeCountsView.readings, purgeCountsText, purgesNothing)
// Acceptance: specs/retention.feature.md (Preview and Purge now: API readings (Phase 12 Task 4);
// api-only-purge-counts-show-readings: the preview line and the "Purge now" button of an API-only project)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { RETENTION_FILTERS_NOTE } from '@app/specs/capture-db.spec';
import { PURGE_LOG_LIMIT, PURGE_LOG_NOTE, type RetentionPreviewAnswer } from '@app/specs/retention.spec';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const P1 = '01920000-0000-7000-8000-0000000000a1';
const fakes = vi.hoisted(() => ({ retentionPreview: vi.fn(), purgeNow: vi.fn(), purgeLog: vi.fn() }));
vi.mock('../ipc', () => ({
  ipc: {
    projects: {
      retentionPreview: { query: fakes.retentionPreview },
      usage: { query: vi.fn(async () => ({ status: 'refused', reason: 'store-failed' })) },
      purgeLog: { query: fakes.purgeLog },
      purgeNow: { mutate: fakes.purgeNow },
    },
  },
}));

const { Retention } = await import('../components/changes/Retention');

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  fakes.purgeLog.mockResolvedValue({ entries: [] });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

let refreshKey = 0;
async function render(preview: RetentionPreviewAnswer) {
  refreshKey += 1;
  fakes.retentionPreview.mockResolvedValue(preview);
  await act(async () => root.render(createElement(Retention, { projectId: P1, retention: { mode: 'days', value: 30 }, refreshKey, busy: false, say: vi.fn(), onChanged: vi.fn() })));
  await act(async () => {});
  // "Purge and compact…" opens the preview and Purge now.
  if (purgeButton() === null) await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="retention-open"]')!.click());
}
const purgeButton = () => host.querySelector<HTMLButtonElement>('[data-testid="retention-purge"]')!;

test('api-only-purge-counts-show-readings', async () => {
  // A project with only API readings: the preview names them and Purge now is enabled.
  await render({ status: 'ok', policy: { mode: 'days', value: 30 }, counts: { captures: 0, versions: 0, diffs: 0, screenshots: 0, readings: 2 }, bytes: 1_500 });
  expect(host.textContent).toContain('0 screenshots and 2 API readings');
  expect(host.textContent).not.toContain('would remove nothing');
  expect(purgeButton().getAttribute('aria-disabled')).toBeNull();
  // Truly nothing: disabled, as before.
  await render({ status: 'ok', policy: { mode: 'days', value: 30 }, counts: { captures: 0, versions: 0, diffs: 0, screenshots: 0 }, bytes: 0 });
  expect(host.textContent).toContain('Purging now would remove nothing.');
  expect(purgeButton().getAttribute('aria-disabled')).toBe('true');
});

// Acceptance: specs/retention.feature.md (The project view: purge-log-says-its-limit)
test('purge-log-says-its-limit', async () => {
  const entry = (index: number) => ({ id: `01920000-0000-7000-8000-0000000000${String(index).padStart(2, '0')}`, projectId: P1, reason: 'retention', policy: { mode: 'days', value: 30 }, counts: { captures: 1, versions: 1, diffs: 0, screenshots: 0 }, bytes: 10, createdAt: 1_000 + index });
  const preview = { status: 'ok' as const, policy: { mode: 'days' as const, value: 30 }, counts: { captures: 0, versions: 0, diffs: 0, screenshots: 0 }, bytes: 0 };
  const limit = () => host.querySelector('[data-testid="retention-log-limit"]')?.textContent ?? null;
  fakes.purgeLog.mockResolvedValue({ entries: Array.from({ length: PURGE_LOG_LIMIT - 1 }, (_, index) => entry(index)) });
  await render(preview);
  expect([host.querySelectorAll('[data-testid="retention-log-entry"]').length, limit()]).toEqual([PURGE_LOG_LIMIT - 1, null]);
  fakes.purgeLog.mockResolvedValue({ entries: Array.from({ length: PURGE_LOG_LIMIT }, (_, index) => entry(index)) });
  await render(preview);
  expect([host.querySelectorAll('[data-testid="retention-log-entry"]').length, limit()]).toEqual([PURGE_LOG_LIMIT, PURGE_LOG_NOTE]);
});

// Acceptance: specs/retention.feature.md (The project view: retention-rule-says-what-save-starts)
test('retention-rule-says-what-save-starts', async () => {
  // An API-only project keeping everything, its purge preview closed.
  fakes.retentionPreview.mockResolvedValue({ status: 'ok', policy: { mode: 'forever', value: null }, counts: { captures: 0, versions: 0, diffs: 0, screenshots: 0 }, bytes: 0 });
  await act(async () => root.render(createElement(Retention, { projectId: P1, retention: { mode: 'forever', value: null }, refreshKey: 0, busy: false, say: vi.fn(), onChanged: vi.fn() })));
  const rule = () => host.querySelector('[data-testid="retention-rule"]')!.textContent!;
  expect(purgeButton()).toBeNull();
  expect(rule()).toMatch(/^Nothing is deleted: .*API readings/);
  const mode = host.querySelector<HTMLSelectElement>('[data-testid="retention-mode"]')!;
  const choose = (value: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(mode, value);
      mode.dispatchEvent(new Event('change', { bubbles: true }));
    });
  const typeValue = (value: string) =>
    act(async () => {
      const input = host.querySelector<HTMLInputElement>('[data-testid="retention-value"]')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  // Chosen, not saved yet: what saving starts, with the number typed.
  await choose('versions');
  expect(rule()).toContain('deletes older ones by itself, without asking');
  expect(rule()).toContain('the newest 10 versions of each page or search in each render profile');
  expect(rule()).toContain('the newest 10 screenshots of each kind');
  expect(rule()).toContain('the newest 10 API readings of each search');
  await typeValue('3');
  expect(rule()).toContain('the newest 3 API readings of each search');
  // A number that cannot be saved is not promised.
  await typeValue('0');
  expect(rule()).toContain('the newest N versions');
  await choose('days');
  await typeValue('1200');
  expect(rule()).toContain('captures, screenshots and API readings older than 1,200 days by itself, without asking');
  expect(rule()).toContain('always keeps the newest version of each page or search in each render profile');
  expect(rule()).toContain('the newest API reading of each search');
  // Two searches in the rankings, one lane in the purge: said before Save.
  expect(rule()).toContain(RETENTION_FILTERS_NOTE);
  expect(mode.getAttribute('aria-describedby')).toBe(host.querySelector('[data-testid="retention-rule"]')!.id);
  expect(host.textContent).toContain('Captures, screenshots and API readings');
});
