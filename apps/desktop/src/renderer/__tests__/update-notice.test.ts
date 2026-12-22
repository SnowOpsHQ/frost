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
/** The rail's Settings button, under the notice in the same rail. */
let gear: HTMLElement;
const byId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const show = (status: UpdateStatus) => {
  hoisted.state = { version: 1, currentVersion: '1.2.0', electronVersion: '', chromiumVersion: '', canStage: false, checks: 'off', lastCheckedAt: null, status } satisfies UpdateState;
  return act(async () => root.render(createElement(UpdateNotice, { livePage: false, sheetOpen: false, openSheet: () => undefined })));
};
const AVAILABLE: UpdateStatus = { kind: 'available', version: '1.3.0', notes: 'New.', releasedAt: '2026-10-28T00:00:00Z', required: false, size: 100 };

beforeEach(() => {
  hoisted.download.mockReset().mockResolvedValue(undefined);
  hoisted.install.mockReset();
  host = document.body.appendChild(document.createElement('nav'));
  host.className = 'seo-rail';
  root = createRoot(host.appendChild(document.createElement('div')));
  gear = host.appendChild(document.createElement('button'));
  gear.className = 'tool seo-rail-settings';
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

test('update-notice-keeps-focus', async () => {
  await show(AVAILABLE);
  const download = byId('update-download')!;
  download.focus();
  await act(async () => download.click());
  expect(hoisted.download).toHaveBeenCalledOnce();
  // Download goes away with the offer: focus goes to the button that stays.
  await show({ kind: 'downloading', version: '1.3.0', bytes: 1, total: 100 });
  expect(byId('update-download')).toBeNull();
  expect(document.activeElement).toBe(byId('update-dismiss'));
  // So Escape still closes the notice, back to its button.
  act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
  expect(byId('update-notice')).toBeNull();
  expect(document.activeElement).toBe(byId('update-trigger'));
});

test('update-notice-keeps-focus: a scheduled check takes the whole notice away', async () => {
  // Nothing was clicked: main starts a check, and the offer, its card and its trigger all go.
  for (const id of ['update-download', 'update-dismiss', 'update-trigger']) {
    await show(AVAILABLE);
    byId(id)!.focus();
    expect(document.activeElement, id).toBe(byId(id));
    await show({ kind: 'checking' });
    expect(byId('update-trigger')).toBeNull();
    expect(document.activeElement, id).toBe(gear);
    // The offer comes back: focus stays where the user now is.
    await show(AVAILABLE);
    expect(document.activeElement, id).toBe(gear);
  }
  // Another check found nothing, or focus elsewhere: left alone.
  const other = host.appendChild(document.createElement('button'));
  other.focus();
  await show({ kind: 'checking' });
  expect(document.activeElement).toBe(other);
  // The card alone goes (a download that ends in an error has no buttons but Dismiss, which stays).
  await show({ kind: 'ready', version: '1.3.0', install: 'manual', fileName: 'f' });
  byId('update-show-file')!.focus();
  await show({ kind: 'error', reason: 'disk', version: '1.3.0' });
  expect(document.activeElement).toBe(byId('update-dismiss'));
});

test('update-notice-keeps-focus: Download never turns into another action under the focus', async () => {
  // A quick download: the chrome sees `ready` right after the offer.
  await show(AVAILABLE);
  const download = byId('update-download')!;
  download.focus();
  await show({ kind: 'ready', version: '1.3.0', install: 'manual', fileName: 'f' });
  expect(byId('update-show-file')).not.toBe(download);
  expect(document.activeElement).toBe(byId('update-dismiss'));
});

test('update-notice-keeps-focus: an action that stays is never disabled, only guarded', async () => {
  await show({ kind: 'ready', version: '1.3.0', install: 'manual', fileName: 'f' });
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
