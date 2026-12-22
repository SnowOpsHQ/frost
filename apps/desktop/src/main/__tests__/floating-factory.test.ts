// Spec: specs/floating-view.spec.ts · Acceptance: specs/floating-view.feature.md (the factory)
import path from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { FLOATING_VIEW_URL } from '@app/specs/floating-view.spec';
import { HARDENED_WEB_PREFERENCES } from '@app/specs/window-hardening.spec';
import { fakeEvent, type FakeWebContentsView } from '../../test/electron-fake';
import { createFloatingView, loadFloatingView } from '../window';

vi.mock('electron', async () => (await import('../../test/electron-fake')).electronFake());

const create = () => createFloatingView() as unknown as FakeWebContentsView;

describe('createFloatingView', () => {
  test('floating-view-is-hardened', () => {
    const { preload, ...prefs } = create().options.webPreferences!;
    // Exactly these: no partition (the chrome's session: its CSP and `app://` rules), nothing loosened.
    expect(prefs).toEqual({ ...HARDENED_WEB_PREFERENCES, disableDialogs: true, focusOnNavigation: false });
    expect(path.basename(preload!)).toBe('floating.cjs');
  });

  test('floating-view-never-navigates', () => {
    const { webContents } = create();
    for (const url of [FLOATING_VIEW_URL, 'app://app/index.html', 'https://a.test/', 'about:blank', 'javascript:alert(1)']) {
      for (const isMainFrame of [true, false]) {
        expect(webContents.simulateNavigation(url, { isMainFrame }), url).toBe(true);
        expect(webContents.simulateRedirect(url, { isMainFrame }), url).toBe(true);
      }
      // `will-navigate` alone too: the fake doesn't reach it once the frame's is refused.
      const direct = fakeEvent({ url });
      webContents.emit('will-navigate', direct, url);
      expect(direct.defaultPrevented).toBe(true);
      expect(webContents.windowOpenHandler!({ url } as never)).toEqual({ action: 'deny' });
    }
    const webview = fakeEvent();
    webContents.emit('will-attach-webview', webview, {}, {});
    expect(webview.defaultPrevented).toBe(true);
  });

  test('floating-view-loads-one-page', async () => {
    const loadURL = vi.fn(async (_url: string) => {});
    const view = { webContents: { loadURL } } as never;
    await loadFloatingView(view, { devServerUrl: undefined });
    await loadFloatingView(view, { devServerUrl: 'http://localhost:5173' });
    expect(loadURL.mock.calls).toEqual([[FLOATING_VIEW_URL], ['http://localhost:5173/floating.html']]);
  });
});
