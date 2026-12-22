import path from 'node:path';
import { BrowserWindow, nativeTheme, WebContentsView } from 'electron';
import { APP_ENTRY_URL } from '@app/specs/app-protocol.spec';
import { FLOATING_VIEW_FILE, FLOATING_VIEW_URL } from '@app/specs/floating-view.spec';
import { BROWSE_PARTITION } from '@app/specs/browser.spec';
import type { WindowTheme } from '@app/specs/browser-polish.schema';
import { CHROME_MIN_CONTENT_WIDTH_PX } from '@app/specs/tabs.spec';
import { isLocationPartition, LOCATION_WEBRTC_POLICY } from '@app/specs/location-profiles.spec';
import { chromeRowInset, PAGE_NO_DRAG_CSS, rowIsTitleBar, titleBarOverlayColours, titleBarWindowOptions, type TitleBarPlatform } from '@app/specs/title-bar.spec';

/**
 * Creates the app's main window. The four security-critical webPreferences are set explicitly
 * (never left to Electron defaults) per `specs/window-hardening.spec.ts` / design doc §3.
 *
 * They are written as literals, inline in `new BrowserWindow({…})`, so the Electronegativity CI gate
 * can see them (it resolves neither `HARDENED_WEB_PREFERENCES.*` nor `satisfies`; spec
 * `ci-gates.feature.md`). `boot.test.ts` keeps them equal to `HARDENED_WEB_PREFERENCES`.
 *
 * On macOS and Windows the chrome row is the window's title bar (`tabs.feature.md`, The chrome row;
 * `title-bar.spec.ts`): a hidden title bar, the traffic lights or the caption buttons drawn over the
 * row's ends, the Window Controls Overlay on so the row can pad itself by them. Linux keeps its frame.
 */
export function createMainWindow(): BrowserWindow {
  const platform = process.platform as TitleBarPlatform;
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    // Drawn on no title bar on macOS and Windows; the taskbar, the Dock and Mission Control show it.
    title: 'frost',
    // Linux: the menu bar stays out of the way until Alt (spec `tabs.feature.md`, Window). Windows' hidden
    // title bar has no menu bar at all; its accelerators still work.
    autoHideMenuBar: platform !== 'darwin',
    ...titleBarWindowOptions(platform, nativeTheme.shouldUseDarkColors),
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      // Main and preload are bundled side by side into .vite/build as CommonJS; `__dirname` relies on
      // that CJS output (Forge 8 emits main as CJS).
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });
  keepChromeRowWhole(win, platform);
  if (platform === 'win32') overlayFollowsTheme(win);
  return win;
}

// Only Windows has a themed caption overlay. A global nativeTheme override would affect sites.
const captionThemes = new WeakMap<BrowserWindow, WindowTheme>();

export function setWindowTheme(win: BrowserWindow, theme: WindowTheme): void {
  if (!captionThemes.has(win)) return;
  captionThemes.set(win, theme);
  const dark = theme === 'system' ? nativeTheme.shouldUseDarkColors : theme === 'dark';
  win.setTitleBarOverlay(titleBarOverlayColours(dark));
}

function overlayFollowsTheme(win: BrowserWindow): void {
  captionThemes.set(win, 'system');
  const follow = () => {
    if (captionThemes.get(win) === 'system') setWindowTheme(win, 'system');
  };
  nativeTheme.on('updated', follow);
  win.once('closed', () => {
    captionThemes.delete(win);
    nativeTheme.off('updated', follow);
  });
}

/**
 * Keeps the window's content at least `CHROME_MIN_CONTENT_WIDTH_PX` wide, plus the room the row gives the
 * window's controls on this platform (`chromeRowInset`), what the chrome row needs to fit whole
 * (`tabs.feature.md`, The chrome row): the minimum size counts the frame, so it is that plus the frame's
 * width (size less content size); the minimum height stays as it is. (A `minWidth` with
 * `useContentSize` would be a content constraint Electron neither reports nor lets a test read.)
 */
function keepChromeRowWhole(win: BrowserWindow, platform: TitleBarPlatform): void {
  const [outer = 0] = win.getSize();
  const [inner = 0] = win.getContentSize();
  const [, minHeight = 0] = win.getMinimumSize();
  win.setMinimumSize(CHROME_MIN_CONTENT_WIDTH_PX + chromeRowInset(platform) + Math.max(0, outer - inner), minHeight);
}

/**
 * Creates a tab's page view (spec `TAB_VIEW_WEB_PREFERENCES` in `specs/browser.spec.ts`): the four
 * hardened webPreferences as literals (for Electronegativity, as above), the caller's partition (the
 * browse partition unless it names another browse-class one, `browser.spec.ts`), JavaScript
 * dialogs off, and **no preload**, so browsed content never gets the IPC bridge. The caller picks
 * the partition only, never the preferences. `tab-view.test.ts` keeps the options equal to the
 * spec. The app-wide guard (`security/register.ts`) classifies the new WebContents by its session
 * (the browse-class registry) and applies the browse guard; on a session that is not browse-class
 * it keeps the app pin (fail closed). On a location partition (`frost-location-<id>`) the view's
 * WebContents also gets `LOCATION_WEBRTC_POLICY` before it is returned.
 */
export function createTabView(partition: string = BROWSE_PARTITION): WebContentsView {
  const view = new WebContentsView({
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      partition,
      // No native alert/confirm/prompt owned by frost with no origin on it (a Phase 1 limit:
      // `browse-guard.feature.md`, JavaScript dialogs).
      disableDialogs: true,
    },
  });
  // A location profile's tab (Phase 12 Task 10b, `location-profiles.spec.ts`): WebRTC may use only
  // proxied UDP. A WebContents setting (no session has it), applied here, before the caller can load
  // anything in the view.
  if (isLocationPartition(partition)) view.webContents.setWebRTCIPHandlingPolicy(LOCATION_WEBRTC_POLICY);
  // Only the chrome drags the window (`tabs.feature.md`, Dragging): without a native title bar
  // Electron takes drag regions from this view too, so every document the page commits gets
  // `PAGE_NO_DRAG_CSS` in the user origin, over the page's own `app-region`.
  if (rowIsTitleBar(process.platform as TitleBarPlatform)) {
    const { webContents } = view;
    webContents.on('did-navigate', () => void webContents.insertCSS(PAGE_NO_DRAG_CSS, { cssOrigin: 'user' }).catch(() => {}));
  }
  return view;
}

/**
 * Creates the floating view (`floating-view.feature.md`, `floating-view.spec.ts`): the small view over the page for
 * the Find Bar and the Permission Prompt Bar. The hardened webPreferences as literals (for Electronegativity, as
 * above), the app's own (default) session, so the chrome's CSP and `app://` rules, and a preload of its own whose
 * bridge sends `FLOATING_PROCEDURES` only. It shows one page, ever: every navigation is refused, no window opens
 * (and nothing opens outside: the app pin's external links are not this view's to use), and no `<webview>` attaches.
 */
export function createFloatingView(): WebContentsView {
  const view = new WebContentsView({
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      disableDialogs: true,
      // Made for a request while the user types in the page: loading it must not take their focus.
      focusOnNavigation: false,
      preload: path.join(__dirname, 'floating.cjs'),
    },
  });
  const { webContents } = view;
  const refuse = (event: { preventDefault(): void }): void => event.preventDefault();
  webContents.on('will-navigate', refuse);
  webContents.on('will-frame-navigate', refuse);
  webContents.on('will-redirect', refuse);
  webContents.on('will-attach-webview', refuse);
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  return view;
}

/** Loads the floating view's page: from the Vite dev server when `devServerUrl` is given, else over `app://`. */
export function loadFloatingView(view: Pick<WebContentsView, 'webContents'>, opts: { devServerUrl: string | undefined }): Promise<void> {
  return view.webContents.loadURL(opts.devServerUrl === undefined ? FLOATING_VIEW_URL : new URL(FLOATING_VIEW_FILE, opts.devServerUrl).href);
}

/**
 * Loads the renderer into `win`: the Vite dev server when `devServerUrl` is given (unpackaged
 * `electron-forge start` only), otherwise the bundled renderer over the privileged `app://` scheme
 * (spec `app-protocol.spec.ts`). Never `file://`.
 */
export function loadRenderer(win: BrowserWindow, opts: { devServerUrl: string | undefined }): Promise<void> {
  return win.loadURL(opts.devServerUrl ?? APP_ENTRY_URL);
}
