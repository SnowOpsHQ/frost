// @vitest-environment jsdom
// Spec: specs/update-client.spec.ts (Chrome)
// Acceptance: specs/update-client.feature.md (update-notice-keeps-focus)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { UpdateState, UpdateStatus } from '@app/specs/update-client.spec';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const hoisted = vi.hoisted(() => ({ state: null as unknown, download: vi.fn(), install: vi.fn() }));
vi.mock('../ipc', () => ({ ipc: {}, actions: {} }));
vi.mock('../hooks/useUpdate', () => ({ useUpdate: () => hoisted.state, knownUpdate: () => hoisted.state, updateActions: { download: hoisted.download, install: hoisted.install, check: vi.fn(), setChecks: vi.fn() } }));
const { UpdateNotice } = await import('../components/UpdateNotice');

let host: HTMLElement;
let root: Root;
const byId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const show = (status: UpdateStatus) => {
  hoisted.state = { version: 1, currentVersion: '1.2.0', electronVersion: '', chromiumVersion: '', canStage: false, checks: 'off', lastCheckedAt: null, status } satisfies UpdateState;
  act(() => root.render(createElement(UpdateNotice, { livePage: false, sheetOpen: false, openSheet: () => undefined })));
};
const AVAILABLE: UpdateStatus = { kind: 'available', version: '1.3.0', notes: 'New.', releasedAt: '2026-10-28T00:00:00Z', required: false, size: 100 };

beforeEach(() => {
  hoisted.download.mockReset();
  hoisted.install.mockReset();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

test('update-notice-keeps-focus', async () => {
  show(AVAILABLE);
  const download = byId('update-download')!;
  download.focus();
  let focused: Element | null = null;
  hoisted.download.mockImplementation(async () => void (focused = document.activeElement));
  await act(async () => download.click());
  // Download goes away with the offer: focus was already on the button that stays.
  expect(focused).toBe(byId('update-dismiss'));
  show({ kind: 'downloading', version: '1.3.0', bytes: 1, total: 100 });
  expect(byId('update-download')).toBeNull();
  expect(document.activeElement).toBe(byId('update-dismiss'));
  // So Escape still closes the notice, back to its button.
  act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
  expect(byId('update-notice')).toBeNull();
  expect(document.activeElement).toBe(byId('update-trigger'));
});

test('update-notice-keeps-focus: an action that stays is never disabled, only guarded', async () => {
  show({ kind: 'ready', version: '1.3.0', install: 'manual', fileName: 'f' });
  const file = byId('update-show-file') as HTMLButtonElement;
  file.focus();
  let finish = () => undefined as void;
  hoisted.install.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
  act(() => file.click());
  expect(file.disabled).toBe(false);
  expect(file.getAttribute('aria-disabled')).toBe('true');
  expect(document.activeElement).toBe(file);
  act(() => file.click());
  expect(hoisted.install).toHaveBeenCalledOnce();
  await act(async () => finish());
  expect(file.getAttribute('aria-disabled')).toBeNull();
  await act(async () => file.click());
  expect(hoisted.install).toHaveBeenCalledTimes(2);
});
