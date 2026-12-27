// Specs: specs/devtools.spec.ts (DEVTOOLS_MENU_ID, DEVTOOLS_STORAGE_KEYS, MASKED_VALUE, CLEAR_SITE_DATA; Phase 11 Task 4:
// EXPORT_URLS_REDACTED_NOTE, EXPORT_REDACTION_HINT, HAR_NO_BODY_COMMENT, REDACTED_VALUE), specs/devtools.schema.ts (HarLogSchema),
// specs/browser.spec.ts (BrowserState.devtoolsToggleSeq)
// Acceptance: specs/devtools.feature.md (End to end)
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { CLEAR_SITE_DATA, DEVTOOLS_HEIGHT, DEVTOOLS_MENU_ID, DEVTOOLS_STORAGE_KEYS, EXPORT_REDACTION_HINT, EXPORT_URLS_REDACTED_NOTE, HAR_NO_BODY_COMMENT, MASKED_VALUE, NETWORK_TYPE_FILTERS, REDACTED_VALUE } from '@app/specs/devtools.spec';
import { PAGE_SHEET_INSET, WORKSPACE_GAP, workspaceGap } from '@app/specs/workspace-layout.spec';
import { HarLogSchema } from '@app/specs/devtools.schema';
import { AUDIT_DEBOUNCE_MS, EXTRACT_TIMEOUT_MS } from '@app/specs/seo-limits.spec';
import { E2E_PUBLIC_HOSTS_SWITCH } from '@app/specs/fetcher.spec';
import { CHROME_MIN_CONTENT_WIDTH_PX } from '@app/specs/tabs.spec';
import { HISTORY_MENU_ID } from '@app/specs/browser-polish.spec';
import { closeApp, launchApp } from './harness';
import { accessibleTree } from './accessible-tree';
import { checkScrollBackground, checkTableMarkSpacing, chromeHelpers } from './helpers';

/** The site's public-looking name and a third party's (`--host-resolver-rules`), both served by the loopback server. */
const SITE_HOST = 'devtools.frost-e2e.net';
const THIRD_HOST = 'cdn.thirdparty-e2e.org';
const SECRET = 'e2e-secret-token-4711';
const COOKIE_SECRET = 'cookie-secret-value-0815';
/** Values the export page sends in URLs (Phase 11 Task 4): none may reach the exported file. */
const URL_SECRETS = ['pagesecret-e2e', 'fragsecret-e2e', 'tokensecret-e2e', 'jane%40mail.example', 'jane@mail.example', 'statesecret-e2e', 'codesecret-e2e', 'sigsecret-e2e'];
const LOCAL_SECRET = 'local-storage-secret-2718';
const SESSION_SECRET = 'session-storage-secret-3141';
/** A 1×1 PNG. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

/**
 * Loopback pages: `/page` (a stylesheet, scripts of its own, one robots.txt blocks, one third-party
 * script, two images (one missing), a fetch sent with an `Authorization` header and console
 * messages), a 301 → 302 → 200 chain at `/r301`, `/cookies` (sets two cookies), `/greedy` (cancels
 * every key) and `/robots.txt`.
 */
async function startSiteServer() {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://x');
    const path = url.pathname;
    const html = (body: string, headers: Record<string, string | string[]> = {}) => response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...headers }).end(`<!doctype html>${body}`);
    const text = (type: string, body: string | Buffer) => response.writeHead(200, { 'Content-Type': type, 'Content-Length': String(Buffer.byteLength(body)), 'Cache-Control': 'no-store' }).end(body);
    if (path === '/robots.txt') return text('text/plain', 'User-agent: *\nDisallow: /blocked/\n');
    if (path === '/site.css') return text('text/css', 'body { margin: 0 }');
    if (path === '/app.js' || path === '/blocked/tracker.js' || path === '/lib.js') return text('text/javascript', '/* ok */');
    if (path === '/logo.png') return text('image/png', PNG);
    if (path === '/api') return text('application/json', '{"ok":true}');
    if (path === '/r301') return response.writeHead(301, { Location: '/r302', 'Cache-Control': 'max-age=60' }).end();
    if (path === '/r302') return response.writeHead(302, { Location: '/final', 'X-Robots-Tag': 'noarchive' }).end();
    if (path === '/no-content') return response.writeHead(204).end();
    // Electron logs warnings for missing CSP and HTTP subresources. Authorize only the fixture's own script.
    const consolePage = (title: string, script: string) => {
      const hash = createHash('sha256').update(script).digest('base64');
      return html(`<title>${title}</title><script>${script}</script>`, { 'Content-Security-Policy': `default-src 'self'; script-src 'sha256-${hash}'` });
    };
    if (path === '/one-message') return consolePage('One message', 'console.log("Just one")');
    if (path === '/long-log') return consolePage('Long log', 'for(let i=0;i<401;i++)console.info("Entry "+i);console.warn("Warning")');
    if (path === '/many-requests') return html(`<title>Requests</title><script>
      async function load() {
        for (let i = 0; i < 512; i += 16) {
          await Promise.all(Array.from({ length: 16 }, (_, j) => {
            const n = i + j;
            return fetch('/api?batch=' + n + (n === 511 ? '&path=' + 'a'.repeat(250) : '')).then(r => r.json());
          }));
        }
      }
      load();
    </script>`);
    if (path === '/final') return html('<html lang="en"><title>Final</title><h1>Final</h1></html>');
    // Phase 11 Task 4: a page whose URLs, Referer, Location and Link carry secrets, and one with web storage.
    if (path === '/r-token') return response.writeHead(302, { Location: '/final?code=codesecret-e2e&lang=en' }).end();
    if (path === '/export')
      return html(
        `<html lang="en"><title>Export</title><h1>Export</h1><script>
          fetch('/api?access_token=tokensecret-e2e&q=ok&to=jane%40mail.example');
          fetch('/r-token?state=statesecret-e2e');
        </script></html>`,
        { Link: '</site.css?sig=sigsecret-e2e>; rel=preload; as=style' },
      );
    if (path === '/storage')
      return html(`<html lang="en"><title>Storage</title><h1>Storage</h1><script>
        localStorage.setItem('auth_token', '${LOCAL_SECRET}');
        localStorage.setItem('theme', 'dark');
        sessionStorage.setItem('cart', '${SESSION_SECRET}');
      </script></html>`);
    if (path === '/cookies')
      return html('<html lang="en"><title>Cookies</title><h1>Cookies</h1></html>', { 'Set-Cookie': [`session_id=${COOKIE_SECRET}; Path=/; HttpOnly`, 'theme=dark; Path=/; SameSite=Lax; Max-Age=3600'] });
    // One request of every type the log can hold (`NETWORK_RESOURCE_TYPES`; main observes http(s) only, so no WebSocket).
    if (path === '/every-type')
      return html(`<html lang="en"><head><title>Every type</title><link rel="stylesheet" href="/site.css"><script src="/app.js"></script>
        <style>@font-face { font-family: probe; src: url(/probe.woff2) } h1 { font-family: probe }</style></head>
        <body><h1>Every type</h1><img src="/logo.png" alt=""><iframe src="/final" title="Frame"></iframe><video src="/clip.mp4" preload="auto"></video><script>
          fetch('/api');
          navigator.sendBeacon('/beacon', 'x');
        </script></body></html>`);
    if (path === '/greedy')
      return html(`<html lang="en"><title>Greedy</title><input id="field" autofocus><script>
        window.seen = [];
        addEventListener('keydown', (event) => { seen.push(event.key); event.preventDefault(); event.stopImmediatePropagation(); }, true);
      </script></html>`);
    if (path === '/page') {
      const port = (server.address() as AddressInfo).port;
      return html(`<html lang="en"><head><meta charset="utf-8"><title>Devtools page</title>
        <link rel="stylesheet" href="/site.css">
        <script src="/app.js"></script><script src="/blocked/tracker.js"></script>
        <script src="http://${THIRD_HOST}:${port}/lib.js"></script></head>
        <body><h1>Devtools</h1><img src="/logo.png" alt="Logo"><img src="/missing.png" alt="Missing">
        <script>
          for (let i = 0; i < 3; i++) console.log('repeat me');
          console.warn('only once');
          fetch('/api', { headers: { Authorization: 'Bearer ${SECRET}' } });
        </script></body></html>`);
    }
    response.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    port,
    origin: `http://${SITE_HOST}:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

let app: ElectronApplication;
let page: Page;
let site: Awaited<ReturnType<typeof startSiteServer>>;
const { go, contentsIdAt, menu, press, closeAllTabs, run } = chromeHelpers(
  () => app,
  () => page,
);
const AUDIT_WAIT = AUDIT_DEBOUNCE_MS + EXTRACT_TIMEOUT_MS + 5_000;

const drawer = () => page.getByTestId('devtools');
const tabButton = (id: string) => page.locator(`[data-testid="devtools-tab"][data-tab="${id}"]`);
const rows = () => page.getByTestId('devtools-network-row');
const typeChip = (type: string) => page.locator(`[data-testid="devtools-network-type"][data-type="${type}"]`);
const rowFor = (suffix: string) => page.locator('[data-testid="devtools-network-row"]').filter({ has: page.locator(`[title$="${suffix}"]`) });
/** The attached tab view's bounds, as main laid it out. */
const viewBounds = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.contentView.children.map((child) => child.getBounds())[0] ?? null);

async function setDrawer(open: boolean): Promise<void> {
  if ((await drawer().count()) === (open ? 1 : 0)) return;
  await menu(DEVTOOLS_MENU_ID);
  await expect(drawer()).toHaveCount(open ? 1 : 0);
}

async function showTab(id: string): Promise<void> {
  await tabButton(id).click();
  await expect(page.getByTestId('devtools-panel')).toHaveAttribute('data-tab', id);
}

/** Main's message box answers `index` from now on (`restore` puts Electron's back). */
const answerDialogs = (index: number) =>
  app.evaluate(({ dialog }, index) => {
    const holder = globalThis as { __devtoolsBoxes?: number; __devtoolsBox?: typeof dialog.showMessageBox };
    holder.__devtoolsBox ??= dialog.showMessageBox;
    holder.__devtoolsBoxes = 0;
    dialog.showMessageBox = (async () => {
      holder.__devtoolsBoxes! += 1;
      return { response: index, checkboxChecked: false };
    }) as typeof dialog.showMessageBox;
  }, index);
/** Main's save dialog answers `filePath` from now on (`restoreSaveDialog` puts Electron's back); the offered names are kept. */
const answerSaveDialog = (filePath: string) =>
  app.evaluate(({ dialog }, filePath) => {
    const holder = globalThis as { __devtoolsSave?: typeof dialog.showSaveDialog; __devtoolsSaveNames?: string[] };
    holder.__devtoolsSave ??= dialog.showSaveDialog;
    holder.__devtoolsSaveNames = [];
    dialog.showSaveDialog = (async (...args: unknown[]) => {
      const options = args.find((a): a is { defaultPath?: string } => typeof a === 'object' && a !== null && 'defaultPath' in a);
      holder.__devtoolsSaveNames!.push(options?.defaultPath ?? '');
      return { canceled: false, filePath };
    }) as typeof dialog.showSaveDialog;
  }, filePath);
const saveNames = () => app.evaluate(() => (globalThis as { __devtoolsSaveNames?: string[] }).__devtoolsSaveNames ?? []);
const restoreSaveDialog = () =>
  app.evaluate(({ dialog }) => {
    const holder = globalThis as { __devtoolsSave?: typeof dialog.showSaveDialog };
    if (holder.__devtoolsSave) dialog.showSaveDialog = holder.__devtoolsSave;
  });
const dialogsAsked = () => app.evaluate(() => (globalThis as { __devtoolsBoxes?: number }).__devtoolsBoxes ?? 0);
const restoreDialogs = () =>
  app.evaluate(({ dialog }) => {
    const holder = globalThis as { __devtoolsBox?: typeof dialog.showMessageBox };
    if (holder.__devtoolsBox) dialog.showMessageBox = holder.__devtoolsBox;
  });

test.beforeAll(async () => {
  site = await startSiteServer();
  ({ app, page } = await launchApp([`--host-resolver-rules=MAP ${SITE_HOST} 127.0.0.1,MAP ${THIRD_HOST} 127.0.0.1`, `--${E2E_PUBLIC_HOSTS_SWITCH}=${SITE_HOST},${THIRD_HOST}`]));
  await page.waitForLoadState('domcontentloaded');
});

test.afterAll(async () => {
  await closeApp(app);
  await site?.close();
});

test.beforeEach(async () => {
  await closeAllTabs();
});

test('drawer-toggles-and-page-shrinks', async () => {
  await setDrawer(false);
  await go(`${site.origin}/final`);
  await contentsIdAt(`${site.origin}/final`);
  await expect.poll(async () => (await viewBounds())?.height ?? 0).toBeGreaterThan(0);
  const full = (await viewBounds())!;
  // The shortcut, from the chrome.
  await press('chrome', 'D', ['mod', 'shift']);
  await expect(drawer()).toBeVisible();
  // A sheet WORKSPACE_GAP under the workspace row (specs/workspace-layout.feature.md): the page gives up
  // the drawer's height and the gap.
  const band = (await drawer().boundingBox())!;
  await expect.poll(async () => (await viewBounds())!.height).toBe(full.height - Math.round(band.height) - WORKSPACE_GAP.px);
  expect((await viewBounds())!.y).toBe(full.y);
  // The page area ends one gap and the page sheet's inset above where the drawer starts.
  expect(Math.abs(full.y + (await viewBounds())!.height + PAGE_SHEET_INSET.px + WORKSPACE_GAP.px - band.y)).toBeLessThanOrEqual(1);
  expect(await page.evaluate((key) => localStorage.getItem(key), DEVTOOLS_STORAGE_KEYS.open)).toBe('1');
  // The menu item closes it; the page gets its height back.
  await menu(DEVTOOLS_MENU_ID);
  await expect(drawer()).toHaveCount(0);
  await expect.poll(async () => (await viewBounds())!.height).toBe(full.height);
  // The palette's action opens it again; its close button closes it.
  await press('chrome', 'K', ['mod']);
  await page.getByTestId('command-palette-input').fill('toggle seo devtools');
  await expect(page.locator('[data-testid="command-palette-option"][aria-selected="true"]')).toHaveAttribute('data-action', 'devtools.toggle');
  await page.getByTestId('command-palette-input').press('Enter');
  await expect(drawer()).toBeVisible();
  await expect(page.getByTestId('command-palette')).toHaveCount(0);
  const reopened = (await drawer().boundingBox())!;
  await expect.poll(async () => (await viewBounds())!.height).toBe(full.height - Math.round(reopened.height) - WORKSPACE_GAP.px);
  // Resizing from the keyboard moves the page's bottom edge.
  const before = (await viewBounds())!.height;
  await page.getByTestId('devtools-resize').focus();
  await page.keyboard.press('ArrowUp');
  await expect.poll(async () => (await viewBounds())!.height).toBeLessThan(before);
  // The separator states its range: the most the drawer may take of its column (without a maximum the
  // range would default to 0–100, below any drawer height); its column is the stack less the gap.
  const column = await drawer().evaluate((el) => el.parentElement!.clientHeight) - WORKSPACE_GAP.px;
  await expect(page.getByTestId('devtools-resize')).toHaveAttribute('aria-valuemax', String(Math.max(DEVTOOLS_HEIGHT.min, Math.floor(column - DEVTOOLS_HEIGHT.pageMinVisible))));
  await expect(page.getByTestId('devtools-resize')).toHaveAttribute('aria-valuemin', String(DEVTOOLS_HEIGHT.min));
  await page.getByTestId('devtools-close').click();
  await expect(drawer()).toHaveCount(0);
  await expect.poll(async () => (await viewBounds())!.height).toBe(full.height);
});

test('network-lists-requests-and-filters', async () => {
  await setDrawer(true);
  await showTab('network');
  await go(`${site.origin}/page`);
  await contentsIdAt(`${site.origin}/page`);
  await expect(rowFor('/api')).toHaveCount(1);
  await expect(rowFor('/page')).toHaveAttribute('data-type', 'document');
  await expect(rowFor('/page')).toHaveAttribute('data-status', '200');
  await expect(rowFor('/app.js')).toHaveAttribute('data-type', 'script');
  await expect(rowFor('/site.css')).toHaveAttribute('data-type', 'stylesheet');
  await expect(rowFor('/logo.png')).toHaveAttribute('data-type', 'image');
  await expect(rowFor('/missing.png')).toHaveAttribute('data-status', '404');
  await expect(rowFor('/lib.js')).toHaveAttribute('data-third-party', 'true');
  await expect(rowFor('/app.js')).toHaveAttribute('data-third-party', 'false');
  // robots.txt: the page's own crawlable requests only.
  await expect(rowFor('/blocked/tracker.js')).toHaveAttribute('data-robots', 'blocked', { timeout: AUDIT_WAIT });
  await expect(rowFor('/app.js')).toHaveAttribute('data-robots', 'allowed');
  await expect(rowFor('/lib.js')).toHaveAttribute('data-robots', 'not-checked');
  await expect(rowFor('/api')).toHaveAttribute('data-robots', 'not-checked');

  const all = await rows().count();
  // Wide enough for the type chips, whatever the runner's screen (network-toolbar-one-row-with-every-type has the select).
  const before = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await page.setViewportSize({ width: 1280, height: 800 });
  try {
    await typeChip('script').click();
    await expect(rows()).toHaveCount(3);
    for (const type of await rows().evaluateAll((els) => els.map((el) => el.getAttribute('data-type')))) expect(type).toBe('script');
    await expect(typeChip('script')).toContainText('3');
    await expect(page.getByTestId('devtools-network-count')).toHaveText(`3 of ${all} requests`);
    await typeChip('all').click();
  } finally {
    await page.setViewportSize(before);
  }
  await page.getByTestId('devtools-network-third-party').click();
  await expect(page.getByTestId('devtools-network-third-party')).toHaveAttribute('aria-pressed', 'true');
  await expect(rows()).toHaveCount(1);
  await expect(rowFor('/lib.js')).toHaveCount(1);
  // Not the page's host: its name says whose it is.
  await expect(rowFor('/lib.js').getByTestId('devtools-network-name')).toHaveText(`${THIRD_HOST}:${site.port}/lib.js`);
  await page.getByTestId('devtools-network-third-party').click();
  await page.getByTestId('devtools-network-failed').click();
  await expect(rows()).toHaveCount(1);
  await expect(rowFor('/missing.png')).toHaveCount(1);
  await page.getByTestId('devtools-network-failed').click();
  await page.getByTestId('devtools-network-search').fill('LOGO');
  await expect(rows()).toHaveCount(1);
  await page.getByTestId('devtools-network-search').fill('');
  await expect(rows()).toHaveCount(all);
});

// specs/desktop-performance.feature.md — network-filter-restores-rows, network-excluded-groups
test('network-filter-restores-rows', async () => {
  await setDrawer(true);
  await showTab('network');
  await go(`${site.origin}/many-requests`);
  await contentsIdAt(`${site.origin}/many-requests`);
  await expect(rows().and(page.locator('[data-type="fetch"][data-status="200"]'))).toHaveCount(512, { timeout: 30_000 });
  const search = page.getByTestId('devtools-network-search');
  const table = page.locator('.devtools-network-table');
  const names = rows().getByTestId('devtools-network-name');
  const initial = await table.evaluateHandle((el) => [...el.querySelectorAll('tbody button, tbody td')]);
  const bars = () => rows().locator('rect').evaluateAll((rects) => rects.map((rect) => [rect.getAttribute('x'), rect.getAttribute('width')]));
  const original = await bars();
  const all = await accessibleTree(page, '.devtools-network-table');
  try {
    // A single row, then eleven in nonadjacent groups.
    await search.fill('batch=101');
    await expect(rows()).toHaveCount(1);
    const one = await accessibleTree(page, '.devtools-network-table');
    expect(one('button')).toEqual(all('button').filter((name) => name.includes('batch=101')));
    expect(one('cell')).toHaveLength(7);
    expect(await table.evaluate((el) => el.getBoundingClientRect().height)).toBeLessThan(100);
    const groups = await table.locator('tbody').evaluateAll((bodies) => bodies.map((body) => {
      const css = getComputedStyle(body);
      return body.querySelector('tr:not([hidden])') ? css.tableLayout : css.contentVisibility;
    }));
    expect(groups.filter((value) => value === 'fixed')).toHaveLength(1);
    expect(groups.filter((value) => value === 'hidden')).toHaveLength(groups.length - 1);
    expect((await bars())[0]![0]).toBe('0');
    await search.press('ArrowDown');
    await expect(names.first()).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('devtools-network-details')).toContainText('batch=101');
    await search.fill('batch=10');
    await expect(rows()).toHaveCount(11);
    const few = await accessibleTree(page, '.devtools-network-table');
    expect(few('button')).toEqual(all('button').filter((name) => name.includes('batch=10')));
    expect(few('cell')).toHaveLength(77);
    await search.press('ArrowDown');
    await expect(names.first()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(names.nth(1)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(names.first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(names.nth(1)).toBeFocused();
    await page.keyboard.press('End');
    await expect(names.last()).toBeFocused();
    await page.keyboard.press('Home');
    await expect(names.first()).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(search).toBeFocused();
    await search.fill('not a request');
    await expect(rows()).toHaveCount(0);
    await expect(page.getByTestId('devtools-network-details')).toHaveCount(0);
    expect((await accessibleTree(page, '.devtools-network'))('cell')).toHaveLength(0);
    await search.press('ArrowDown');
    await expect(search).toBeFocused();
    await page.locator('.devtools-empty').getByRole('button', { name: 'Clear filters' }).click();
    await expect(search).toBeFocused();
    await expect(rows()).toHaveCount(original.length);
    expect(await bars()).toEqual(original);
    const restored = await accessibleTree(page, '.devtools-network-table');
    expect(restored('button')).toEqual(all('button'));
    expect(restored('cell')).toEqual(all('cell'));
    await expect(page.getByTestId('devtools-network-details')).toContainText('batch=101');
    await page.getByRole('button', { name: 'Close request details' }).click();
    await expect(rowFor('batch=101').getByTestId('devtools-network-name')).toBeFocused();
    expect(await table.evaluate((el, previous) => {
      const now = el.querySelectorAll('tbody button, tbody td');
      return previous.length === now.length && previous.every((item, i) => item === now[i]);
    }, initial)).toBe(true);
  } finally {
    await initial.dispose();
  }
});

// specs/devtools.feature.md — Following a Network request
// specs/desktop-performance.feature.md (shared-table-check, single-box-table-check, table-status-text)
test('shared-table-check in Network uses a single-box-table-check and table-status-text', async () => {
  await setDrawer(true);
  await showTab('network');
  await go(`${site.origin}/page`);
  await contentsIdAt(`${site.origin}/page`);
  const status = rowFor('/app.js').getByTestId('devtools-network-status');
  await expect(status).toHaveAccessibleName('200');
  await checkTableMarkSpacing(status, false);
  expect(await status.evaluate((el) => {
    const style = getComputedStyle(el, '::before');
    const space = parseFloat(style.width) + parseFloat(style.marginLeft) + parseFloat(style.marginRight) - parseFloat(style.getPropertyValue('--space-2'));
    return [style.width, style.height, space, style.content, style.maskImage];
  })).toEqual(['10px', '10px', 8, '"" / ""', expect.stringMatching(/app:\/\//)]);
});

test('network-request-targets', async () => {
  await setDrawer(true);
  await showTab('network');
  await go(`${site.origin}/page`);
  await contentsIdAt(`${site.origin}/page`);
  await rowFor('/api').getByTestId('devtools-network-name').click();
  await expect(page.getByTestId('devtools-network-details')).toBeVisible();
  for (const path of ['/site.css', '/app.js', '/lib.js']) {
    const row = rowFor(path);
    const button = row.getByTestId('devtools-network-name');
    const frame = (await row.boundingBox())!;
    const hit = (await button.boundingBox())!;
    expect(Math.min(hit.width, hit.height), path).toBeGreaterThanOrEqual(24);
    expect(hit.y).toBeGreaterThanOrEqual(frame.y);
    expect(hit.y + hit.height).toBeLessThanOrEqual(frame.y + frame.height);
    expect(frame.height).toBeLessThanOrEqual(30);
    const type = (await row.getByTestId('devtools-network-type-cell').boundingBox())!;
    expect(hit.x + hit.width).toBeLessThanOrEqual(type.x);
  }
});

test('network-masks-authorization', async () => {
  await setDrawer(true);
  await showTab('network');
  await go(`${site.origin}/page`);
  await contentsIdAt(`${site.origin}/page`);
  await expect(rowFor('/api')).toHaveCount(1);
  await rowFor('/api').getByTestId('devtools-network-name').click();
  const details = page.getByTestId('devtools-network-details');
  await expect(details).toBeVisible();
  const auth = details.getByTestId('devtools-request-headers').locator('[data-testid="devtools-header"][data-name="authorization"]');
  await expect(auth).toHaveAttribute('data-masked', 'true');
  await expect(auth.locator('dd')).toHaveText(MASKED_VALUE);
  // The secret is nowhere in the chrome.
  expect(await page.content()).not.toContain(SECRET);
});

test('network-log-survives-uncommitted-navigation', async () => {
  await setDrawer(true);
  await showTab('network');
  await go(`${site.origin}/page`);
  const id = await contentsIdAt(`${site.origin}/page`);
  await expect(rowFor('/api')).toHaveCount(1);
  await showTab('console');
  await expect(page.getByTestId('devtools-console-row').filter({ hasText: 'repeat me' })).toHaveCount(1);
  await showTab('network');
  // A navigation to a 204 never commits: the page, its log and its console stay.
  await go(`${site.origin}/no-content`);
  await expect(rowFor('/no-content')).toHaveCount(1);
  expect(await run(id, 'location.pathname')).toBe('/page');
  await expect(rowFor('/api')).toHaveCount(1);
  await expect(rowFor('/page')).toHaveCount(1);
  await showTab('console');
  await expect(page.getByTestId('devtools-console-row').filter({ hasText: 'repeat me' })).toHaveCount(1);
});

test('redirects-show-the-chain', async () => {
  await setDrawer(true);
  await showTab('redirects');
  await go(`${site.origin}/r301`);
  await contentsIdAt(`${site.origin}/final`);
  const hops = page.getByTestId('devtools-redirect-hop');
  await expect(hops).toHaveCount(2);
  await expect(hops.nth(0)).toHaveAttribute('data-status', '301');
  await expect(hops.nth(1)).toHaveAttribute('data-status', '302');
  await expect(hops.nth(1)).toContainText(`${site.origin}/r302`);
  await expect(hops.nth(0).locator('[data-testid="devtools-header"][data-name="cache-control"]')).toContainText('max-age=60');
  await expect(hops.nth(1).locator('[data-testid="devtools-header"][data-name="x-robots-tag"]')).toContainText('noarchive');
  await expect(page.getByTestId('devtools-redirect-final')).toHaveAttribute('data-status', '200');
  await expect(page.getByTestId('devtools-redirect-final')).toContainText(`${site.origin}/final`);
  // An opened hop says where it redirected.
  await hops.nth(0).getByTestId('devtools-redirect-open').click();
  await expect(page.getByTestId('devtools-redirect-details')).toContainText(`Redirected to ${site.origin}/r302`);
  // A route change in place, which logs nothing: its own row, and no claim of an answer.
  await run(await contentsIdAt(`${site.origin}/final`), `history.pushState({}, '', '/route')`);
  await expect(page.getByTestId('devtools-redirect-final')).toContainText(`${site.origin}/route`);
  await expect(page.getByTestId('devtools-redirect-final')).toContainText('Not recorded');
  await expect(hops).toHaveCount(0);
  await expect(page.getByTestId('devtools-redirects-answer')).toHaveCount(0);
});

test('console-dedupes-messages', async () => {
  await setDrawer(true);
  await showTab('console');
  await go(`${site.origin}/page`);
  await contentsIdAt(`${site.origin}/page`);
  const repeated = page.getByTestId('devtools-console-row').filter({ hasText: 'repeat me' });
  await expect(repeated).toHaveCount(1);
  await expect(repeated.getByTestId('devtools-console-count')).toHaveText('3');
  const once = page.getByTestId('devtools-console-row').filter({ hasText: 'only once' });
  await expect(once).toHaveAttribute('data-level', 'warning');
  await expect(once.getByTestId('devtools-console-count')).toHaveText('1');
  // The warning, logged last, stands first.
  await expect(page.getByTestId('devtools-console-row').first()).toHaveAttribute('data-level', 'warning');
});

test('cookies-masked-reveal-resets', async () => {
  await setDrawer(true);
  await showTab('storage');
  await go(`${site.origin}/cookies`);
  await contentsIdAt(`${site.origin}/cookies`);
  const session = page.locator('[data-testid="devtools-cookie"][data-name="session_id"]');
  await expect(session).toHaveAttribute('data-masked', 'true');
  await expect(page.locator('[data-testid="devtools-cookie"][data-name="theme"]')).toHaveAttribute('data-masked', 'true');
  await expect(session.getByTestId('devtools-cookie-value')).toHaveText(MASKED_VALUE);
  expect(await page.content()).not.toContain(COOKIE_SECRET);
  await session.getByTestId('devtools-cookie-reveal').click();
  await expect(session.getByTestId('devtools-cookie-value')).toHaveText(COOKIE_SECRET);
  await expect(page.locator('[data-testid="devtools-cookie"][data-name="theme"]')).toHaveAttribute('data-masked', 'true');
  // Another document: masked again.
  await go(`${site.origin}/cookies?again=1`);
  await contentsIdAt(`${site.origin}/cookies?again=1`);
  await expect(session).toHaveAttribute('data-masked', 'true');
  expect(await page.content()).not.toContain(COOKIE_SECRET);
});

test('clear-site-data-asks', async () => {
  await setDrawer(true);
  await showTab('storage');
  await go(`${site.origin}/cookies`);
  await contentsIdAt(`${site.origin}/cookies`);
  const cookies = page.getByTestId('devtools-cookie');
  await expect(cookies).toHaveCount(2);
  try {
    await answerDialogs(CLEAR_SITE_DATA.dialog.cancelId);
    await page.getByTestId('devtools-clear-site-data').click();
    await expect(page.getByTestId('devtools-storage-status')).toHaveText('Nothing was cleared.');
    expect(await dialogsAsked()).toBe(1);
    await expect(cookies).toHaveCount(2);

    await answerDialogs(CLEAR_SITE_DATA.confirmIndex);
    await page.getByTestId('devtools-clear-site-data').click();
    await expect(page.getByTestId('devtools-storage-status')).toHaveText('This site’s data was cleared.');
    expect(await dialogsAsked()).toBe(1);
    const left = () =>
      app.evaluate(async ({ session }, url) => (await session.fromPartition('persist:frost-browser').cookies.get({ url })).length, site.origin);
    await expect.poll(left).toBe(0);
    await expect(cookies).toHaveCount(0);
  } finally {
    await restoreDialogs();
  }
});

test('issues-jump-to-panel', async () => {
  await setDrawer(true);
  await showTab('issues');
  await go(`${site.origin}/page`);
  await contentsIdAt(`${site.origin}/page`);
  const issues = page.getByTestId('devtools-issue');
  await expect(issues.first()).toBeVisible({ timeout: AUDIT_WAIT });
  // Sortable: by rule id, A to Z.
  await page.locator('[data-testid="devtools-issue-sort"][data-key="rule"]').click();
  const rules = await issues.evaluateAll((els) => els.map((el) => el.getAttribute('data-rule') ?? ''));
  expect(rules).toEqual([...rules].sort());
  // Collapse the sidebar first: the jump opens it on the issue's panel.
  if ((await page.getByTestId('seo-sidebar').getAttribute('data-open')) === 'true') await menu('toggle-seo-sidebar');
  await expect(page.getByTestId('seo-sidebar')).toHaveAttribute('data-open', 'false');
  const target = issues.filter({ has: page.locator('[data-panel]:not([data-panel="on-page"])') }).first();
  const row = (await target.count()) > 0 ? target : issues.first();
  const panel = (await row.getAttribute('data-panel'))!;
  await row.getByTestId('devtools-issue-select').click();
  await expect(page.getByTestId('devtools-issue-details')).toContainText((await row.getByTestId('devtools-issue-select').textContent())!);
  await page.getByTestId('devtools-issue-open').click();
  await expect(page.getByTestId('seo-sidebar')).toHaveAttribute('data-open', 'true');
  await expect(page.getByTestId('seo-panel')).toHaveAttribute('data-panel', panel);
});

// specs/devtools.feature.md (issue-sort-stays-visible)
test('issue-sort-stays-visible', async () => {
  await setDrawer(true);
  await showTab('issues');
  await go(`${site.origin}/page`);
  await contentsIdAt(`${site.origin}/page`);
  const selected = page.getByTestId('devtools-issue-details');
  await expect(selected).toBeVisible({ timeout: AUDIT_WAIT });
  const title = await selected.getByRole('heading').innerText();
  const before = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  try {
    await page.setViewportSize({ width: CHROME_MIN_CONTENT_WIDTH_PX, height: 540 });
    const sort = page.getByTestId('devtools-issue-sort');
    const row = page.getByTestId('devtools-issue-select').first();
    const category = sort.nth(1);
    const rule = sort.nth(2);
    await sort.first().focus();
    for (const key of ['Tab', 'Shift+Tab']) {
      for (const button of key === 'Tab' ? [category, rule, row] : [rule, category, sort.first()]) {
        await page.keyboard.press(key);
        await expect(button).toBeFocused();
        await expect(button).toBeInViewport({ ratio: 1, timeout: 2_000 });
      }
    }
    await expect(selected.getByRole('heading')).toHaveText(title);
  } finally {
    await page.setViewportSize(before);
  }
});

test('devtools-fits-narrow-and-default', async () => {
  await setDrawer(true);
  await go(`${site.origin}/cookies`);
  await contentsIdAt(`${site.origin}/cookies`);
  await go(`${site.origin}/page`);
  await contentsIdAt(`${site.origin}/page`);
  const before = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  try {
    for (const [width, narrow] of [[1280, false], [CHROME_MIN_CONTENT_WIDTH_PX, true]] as const) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
      const toolbars: number[] = [];
      for (const [id, ready] of [['network', 'devtools-network-row'], ['redirects', 'devtools-redirect-final'], ['console', 'devtools-console-row'], ['storage', 'devtools-cookie'], ['issues', 'devtools-issue-details']] as const) {
        await showTab(id);
        await expect(page.getByTestId(ready).first()).toBeVisible({ timeout: AUDIT_WAIT });
        // Nothing is wider than the drawer but a table inside its own scrolling frame.
        await expect
          .poll(() => page.getByTestId('devtools-panel').evaluate((panel) => [panel, ...panel.querySelectorAll('.devtools-toolbar, .devtools-split, .devtools-details, .devtools-kinds')].filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.className)), { message: `${id} ${narrow}` })
          .toEqual([]);
        toolbars.push((await page.locator('.devtools-toolbar').boundingBox())!.height);
        if (id !== 'network') continue;
        await expect(typeChip('all')).toBeVisible({ visible: !narrow });
        await expect(page.getByTestId('devtools-network-type-select')).toBeVisible({ visible: narrow });
      }
      // One row of one height, so changing tab never moves the content.
      expect(new Set(toolbars), `${width}: ${toolbars.join(', ')}`).toEqual(new Set([41]));
    }
  } finally {
    await page.setViewportSize(before);
  }
});

test('network-toolbar-one-row-with-every-type', async () => {
  await setDrawer(true);
  await showTab('network');
  await go(`${site.origin}/every-type`);
  await contentsIdAt(`${site.origin}/every-type`);
  await expect(page.getByTestId('devtools-network-type')).toHaveCount(NETWORK_TYPE_FILTERS.length - 1);
  const before = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const select = page.getByTestId('devtools-network-type-select');
  const toolbar = async () => (await page.locator('.devtools-toolbar').boundingBox())!.height;
  try {
    for (const [width, chips] of [[1280, false], [1800, true], [CHROME_MIN_CONTENT_WIDTH_PX, false], [1800, true], [1280, false]] as const) {
      await page.setViewportSize({ width, height: 800 });
      await expect(typeChip('all'), String(width)).toBeVisible({ visible: chips });
      await expect(select, String(width)).toBeVisible({ visible: !chips });
      expect(await toolbar(), String(width)).toBe(41);
      // Narrowing the list says its count in the same row, without swapping the chips under the pointer.
      await page.getByTestId('devtools-network-failed').click();
      await expect(page.getByTestId('devtools-network-count')).toContainText(' of ');
      expect(await toolbar(), `${width}, narrowed`).toBe(41);
      await expect(select, `${width}, narrowed`).toBeVisible({ visible: !chips });
      for (const id of ['devtools-network-count', 'devtools-network-export']) {
        const [inner, outer] = [(await page.getByTestId(id).boundingBox())!, (await page.locator('.devtools-toolbar').boundingBox())!];
        expect(inner.x + inner.width, `${width} ${id}`).toBeLessThanOrEqual(outer.x + outer.width);
        expect(await page.getByTestId(id).evaluate((el) => el.scrollWidth - el.clientWidth), `${width} ${id} whole`).toBeLessThanOrEqual(0);
      }
      if (width === CHROME_MIN_CONTENT_WIDTH_PX) {
        // A full log's numbers (`NETWORK_LIMITS.maxPerDocument`), written in: the widest the row gets.
        await page.getByTestId('devtools-network').evaluate((root) => {
          root.querySelector('option')!.textContent = 'All types (2,000)';
          const [some, , all] = root.querySelector('[data-testid="devtools-network-count"]')!.childNodes;
          some!.textContent = '1999';
          all!.textContent = '2000';
        });
        expect(await toolbar(), 'a full log').toBe(41);
      }
      await page.getByTestId('devtools-network-failed').click();
    }
  } finally {
    await page.setViewportSize(before);
  }
});

test('devtools-usable-at-its-shortest', async () => {
  await setDrawer(true);
  await go(`${site.origin}/cookies`);
  await contentsIdAt(`${site.origin}/cookies`);
  await go(`${site.origin}/storage`);
  await contentsIdAt(`${site.origin}/storage`);
  const before = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const grip = page.getByTestId('devtools-resize');
  try {
    await grip.focus();
    for (let i = 0; i < 40 && (await grip.getAttribute('aria-valuenow')) !== String(DEVTOOLS_HEIGHT.min); i++) await page.keyboard.press('ArrowDown');
    await expect(grip).toHaveAttribute('aria-valuenow', String(DEVTOOLS_HEIGHT.min));
    for (const width of [1280, CHROME_MIN_CONTENT_WIDTH_PX]) {
      await page.setViewportSize({ width, height: 800 });
      // Each table keeps its head and a whole row in view.
      for (const [id, row] of [['network', 'devtools-network-row'], ['redirects', 'devtools-redirect-final'], ['issues', 'devtools-issue']] as const) {
        await showTab(id);
        await expect(page.getByTestId(row).first()).toBeVisible({ timeout: AUDIT_WAIT });
        const [first, frame] = [(await page.getByTestId(row).first().boundingBox())!, (await page.locator('.devtools-table-wrap').boundingBox())!];
        expect(first.y + first.height, `${width} ${id}`).toBeLessThanOrEqual(frame.y + frame.height);
      }
      // The export menu's note is read to its end.
      await showTab('network');
      await page.getByTestId('devtools-network-export').click();
      const note = page.getByTestId('devtools-network-export-note');
      await note.evaluate((el) => el.scrollIntoView({ block: 'end' }));
      const [end, panel] = [(await note.boundingBox())!, (await page.getByTestId('devtools-panel').boundingBox())!];
      expect(end.y + end.height, String(width)).toBeLessThanOrEqual(panel.y + panel.height);
      expect(await page.getByTestId('devtools-network').evaluate((el) => el.scrollTop + el.parentElement!.scrollTop), 'only the menu scrolled').toBe(0);
      await page.getByTestId('devtools-network-export').click();
      // Storage scrolls as one, its footnote included; nothing inside it scrolls down by itself.
      await showTab('storage');
      await expect(page.getByTestId('devtools-web-storage-item').first()).toBeAttached();
      const scrollers = () =>
        page.getByTestId('devtools-storage').evaluate((root) => [...root.querySelectorAll('*')].filter((el) => el.scrollHeight > el.clientHeight + 1 && ['auto', 'scroll'].includes(getComputedStyle(el).overflowY)).map((el) => el.className));
      await expect.poll(scrollers, { message: String(width) }).toEqual(['devtools-storage-body']);
      const frame = (await page.locator('.devtools-storage-body').boundingBox())!;
      expect(frame.height, String(width)).toBeGreaterThan(50);
      for (const target of [page.getByTestId('devtools-cookie').first(), page.getByTestId('devtools-web-storage-item').last(), page.getByTestId('devtools-storage-usage')]) {
        await target.evaluate((el) => el.scrollIntoView({ block: 'end' }));
        const box = (await target.boundingBox())!;
        expect(box.height).toBeGreaterThan(0);
        expect(box.y + box.height, String(width)).toBeLessThanOrEqual(frame.y + frame.height + 1);
        expect(box.y + box.height, String(width)).toBeGreaterThan(frame.y);
      }
    }
  } finally {
    await page.setViewportSize(before);
    // The other tests' height.
    await grip.focus();
    for (let i = 0; i < 40 && Number(await grip.getAttribute('aria-valuenow')) < DEVTOOLS_HEIGHT.default; i++) await page.keyboard.press('ArrowUp');
  }
});

test('devtools-shortcut-not-swallowed', async () => {
  await setDrawer(false);
  await go(`${site.origin}/greedy`);
  const greedy = await contentsIdAt(`${site.origin}/greedy`);
  await app.evaluate(({ webContents }, id) => webContents.fromId(id)!.focus(), greedy);
  // Its URL commits before its script runs: wait for the key listener, or the control key is lost.
  await expect.poll(() => run(greedy, 'Array.isArray(window.seen)')).toBe(true);
  // Control: the page really does swallow ordinary keys.
  await press(greedy, 'A');
  await expect.poll(() => run(greedy, 'window.seen.map((k) => k.toLowerCase())')).toEqual(['a']);
  await press(greedy, 'D', ['mod', 'shift']);
  await expect(drawer()).toBeVisible();
  await press(greedy, 'D', ['mod', 'shift']);
  await expect(drawer()).toHaveCount(0);
  // The page never saw the shortcut.
  expect(await run(greedy, 'window.seen.map((k) => k.toLowerCase())')).toEqual(['a']);
});

test('network-export-har-without-bodies-and-redacted', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'frost-har-'));
  const file = join(dir, 'export.har');
  try {
    await setDrawer(true);
    await showTab('network');
    const url = `${site.origin}/export?session=pagesecret-e2e#fragsecret-e2e`;
    await go(url);
    await contentsIdAt(url);
    await expect(rowFor('/api?access_token=tokensecret-e2e&q=ok&to=jane%40mail.example')).toHaveCount(1);
    await expect(rowFor('/final?code=codesecret-e2e&lang=en')).toHaveCount(1);
    await answerSaveDialog(file);
    await page.getByTestId('devtools-network-export').click();
    // The menu says what the file is: best-effort redaction, with the hint.
    const note = page.getByTestId('devtools-network-export-note');
    await expect(note).toContainText(EXPORT_URLS_REDACTED_NOTE);
    await expect(note).toContainText(EXPORT_REDACTION_HINT);
    await page.locator('[data-testid="devtools-network-export-format"][data-format="har"]').click();
    await expect(page.getByTestId('devtools-network-export-status')).toHaveText('Saved.');
    expect((await saveNames()).at(-1)).toMatch(/frost-network-devtools\.frost-e2e\.net-\d{8}-\d{6}\.har$/);

    const text = await readFile(file, 'utf8');
    const parsed = HarLogSchema.safeParse(JSON.parse(text));
    expect(parsed.success, JSON.stringify(parsed.error?.issues?.slice(0, 3))).toBe(true);
    const har = parsed.data!;
    expect(har.log.comment.startsWith(EXPORT_URLS_REDACTED_NOTE)).toBe(true);
    for (const secret of URL_SECRETS) expect(text, secret).not.toContain(secret);
    expect(har.log.pages.map((p) => p.title)).toContain(`${site.origin}/export?session=${REDACTED_VALUE}`);
    for (const entry of har.log.entries) {
      expect(entry.request.bodySize).toBe(-1);
      expect(entry.response.bodySize).toBe(-1);
      expect(entry.response.content.size).toBe(-1);
      expect(entry.response.content).not.toHaveProperty('text');
      expect(entry.response.content.comment).toBe(HAR_NO_BODY_COMMENT);
    }
    const api = har.log.entries.find((e) => e.request.url.includes('/api?'))!;
    expect(api.request.url).toBe(`${site.origin}/api?access_token=${REDACTED_VALUE}&q=ok&to=${REDACTED_VALUE}`);
    // Chromium may keep the referrer out of `onSendHeaders`; when the log has it, it is redacted (the unit tests cover it).
    const referer = api.request.headers.find((h) => h.name === 'referer');
    if (referer) expect(referer.value).toBe(`${site.origin}/export?session=${REDACTED_VALUE}`);
    const hop = har.log.entries.find((e) => e.request.url.includes('/r-token'))!;
    expect(hop.response.redirectURL).toBe(`${site.origin}/final?code=${REDACTED_VALUE}&lang=en`);
    expect(hop.response.headers).toContainEqual({ name: 'location', value: `${site.origin}/final?code=${REDACTED_VALUE}&lang=en` });
    const doc = har.log.entries.find((e) => e._resourceType === 'document')!;
    expect(doc.response.headers).toContainEqual({ name: 'link', value: `<${site.origin}/site.css?sig=${REDACTED_VALUE}>; rel=preload; as=style` });
  } finally {
    await restoreSaveDialog();
    await rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('storage-shows-local-and-session-keys-masked', async () => {
  await setDrawer(true);
  await showTab('network');
  await go(`${site.origin}/storage`);
  await contentsIdAt(`${site.origin}/storage`);
  // Opening the Storage tab runs main's reader once: keys and sizes, values masked.
  await showTab('storage');
  const local = page.locator('[data-testid="devtools-web-storage"][data-area="local"]');
  const session = page.locator('[data-testid="devtools-web-storage"][data-area="session"]');
  const token = local.locator('[data-testid="devtools-web-storage-item"][data-key="auth_token"]');
  await expect(token).toHaveAttribute('data-masked', 'true');
  await expect(token).toContainText(`${LOCAL_SECRET.length} characters`);
  await expect(local.locator('[data-testid="devtools-web-storage-item"][data-key="theme"]')).toHaveAttribute('data-masked', 'true');
  const cart = session.locator('[data-testid="devtools-web-storage-item"][data-key="cart"]');
  await expect(cart).toHaveAttribute('data-masked', 'true');
  await expect(token.getByTestId('devtools-web-storage-value')).toHaveText(MASKED_VALUE);
  let content = await page.content();
  expect(content).not.toContain(LOCAL_SECRET);
  expect(content).not.toContain(SESSION_SECRET);
  // Reveal: that one value only.
  await token.getByTestId('devtools-web-storage-reveal').click();
  await expect(token.getByTestId('devtools-web-storage-value')).toHaveText(LOCAL_SECRET);
  await expect(cart).toHaveAttribute('data-masked', 'true');
  expect(await page.content()).not.toContain(SESSION_SECRET);
  // Another document: nothing of the old one stays (Refresh reads the new one).
  await go(`${site.origin}/final`);
  await contentsIdAt(`${site.origin}/final`);
  await expect(page.getByTestId('devtools-web-storage-unread')).toBeVisible();
  content = await page.content();
  expect(content).not.toContain(LOCAL_SECRET);
  await page.getByTestId('devtools-storage-refresh').click();
  // Same origin: the keys are still there, masked.
  await expect(page.locator('[data-testid="devtools-web-storage"][data-area="local"] [data-key="auth_token"]')).toHaveAttribute('data-masked', 'true');
  expect(await page.content()).not.toContain(LOCAL_SECRET);
});

// specs/devtools.feature.md (Resizing and returning to the page)
test('drawer-resize-keeps-up', async () => {
  await setDrawer(true);
  const edge = page.getByTestId('devtools-resize');
  const saved = () => page.evaluate((key) => localStorage.getItem(key), DEVTOOLS_STORAGE_KEYS.height);
  const height = Number(await edge.getAttribute('aria-valuenow'));
  const previous = await saved();
  const box = (await edge.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  try {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 36, { steps: 6 });
    await expect(edge).toHaveAttribute('aria-valuenow', String(height + 36));
    expect(await saved()).toBe(previous);
  } finally {
    await page.mouse.up();
  }
  await expect.poll(saved).toBe(String(height + 36));
  const before = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  try {
    await edge.press('End');
    const preferred = await edge.getAttribute('aria-valuenow');
    await page.setViewportSize({ width: before.width, height: before.height - 140 });
    await expect.poll(async () => Number(await edge.getAttribute('aria-valuenow'))).toBeLessThan(Number(preferred));
    expect(await saved()).toBe(preferred);
    const shown = Number(await edge.getAttribute('aria-valuemax'));
    await edge.press('ArrowDown');
    await expect(edge).toHaveAttribute('aria-valuenow', String(shown - DEVTOOLS_HEIGHT.keyboardStep));
  } finally {
    await page.setViewportSize(before);
    await setDrawer(false);
  }
});

// specs/desktop-performance.feature.md (drawer-live-height, drawer-resize-takeover)
test('drawer-resize-takeover keeps screen and accessibility values together', async () => {
  await setDrawer(true);
  const edge = page.getByTestId('devtools-resize');
  const strut = page.locator('.devtools-strut');
  const saved = () => page.evaluate((key) => localStorage.getItem(key), DEVTOOLS_STORAGE_KEYS.height);
  await edge.press('Home');
  await expect.poll(saved).toBe(String(DEVTOOLS_HEIGHT.min));
  const box = (await edge.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const next = DEVTOOLS_HEIGHT.min + 60 - DEVTOOLS_HEIGHT.keyboardStep;
  const check = async (height: number) => {
    await expect(edge).toBeFocused();
    await expect(edge).toHaveAttribute('aria-valuenow', String(height));
    await expect(strut).toHaveAttribute('height', String(height));
    await expect.poll(async () => (await edge.boundingBox())!.y).toBeCloseTo(box.y + DEVTOOLS_HEIGHT.min - height, 0);
  };
  try {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 60, { steps: 4 });
    await check(DEVTOOLS_HEIGHT.min + 60);
    expect(await saved()).toBe(String(DEVTOOLS_HEIGHT.min));
    await page.keyboard.press('ArrowDown');
    await check(next);
    await page.mouse.move(x, y - 90);
  } finally {
    await page.mouse.up();
  }
  await check(next);
  await expect.poll(saved).toBe(String(next));
  await edge.press('End');
  await expect.poll(async () => edge.getAttribute('aria-valuenow')).toBe(await edge.getAttribute('aria-valuemax'));
  await setDrawer(false);
});

// specs/devtools.feature.md (drawer-interrupted-drag)
test('drawer-interrupted-drag', async () => {
  await setDrawer(true);
  const edge = page.getByTestId('devtools-resize');
  const next = String(DEVTOOLS_HEIGHT.min + 42);
  await edge.press('Home');
  await edge.hover();
  const box = (await edge.boundingBox())!;
  try {
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 42, { steps: 4 });
    await expect(edge).toHaveAttribute('aria-valuenow', next);
    await setDrawer(false);
    await expect.soft(page.getByTestId('status-devtools')).toBeFocused({ timeout: 1000 });
    expect.soft(await page.evaluate((key) => localStorage.getItem(key), DEVTOOLS_STORAGE_KEYS.height)).toBe(next);
    await setDrawer(true);
    await edge.hover();
    await page.mouse.move(box.x + box.width / 2, box.y);
    await expect(edge).toHaveAttribute('aria-valuenow', next, { timeout: 1000 });
  } finally {
    await page.mouse.up();
  }
  const address = page.getByTestId('address');
  await address.focus();
  await setDrawer(false);
  await expect(address).toBeFocused();
});

// specs/devtools.feature.md (drawer-release-without-capture)
test('drawer-release-without-capture', async () => {
  await setDrawer(true);
  const edge = page.getByTestId('devtools-resize');
  const errors: string[] = [];
  const record = (error: Error) => errors.push(error.message);
  page.on('pageerror', record);
  try {
    await edge.press('Home');
    // The pointer has already gone. Chromium rejects capture of that id.
    await edge.evaluate((el) => {
      const pointer = (type: string, buttons: number, clientY: number) =>
        el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 380, button: 0, buttons, clientY }));
      pointer('pointerdown', 1, 200);
      pointer('pointermove', 1, 182);
      pointer('pointermove', 0, 150);
      pointer('pointermove', 1, 100);
      pointer('lostpointercapture', 0, 100);
    });
    expect.soft(errors).toEqual([]);
    await expect.soft(edge).toHaveAttribute('aria-valuenow', String(DEVTOOLS_HEIGHT.min + 18), { timeout: 1000 });
    // No capture: the release can go to another target. An unrelated
    // pointer must leave this drag alone.
    await edge.evaluate((el) => {
      const event = (type: string, pointerId: number, clientY = 200) =>
        new PointerEvent(type, { bubbles: true, pointerId, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientY });
      el.dispatchEvent(event('pointerdown', 381));
      document.body.dispatchEvent(event('pointerup', 280));
      el.dispatchEvent(event('pointermove', 381, 180));
      document.body.dispatchEvent(event('pointerup', 381));
    });
    const saved = () => page.evaluate((key) => localStorage.getItem(key), DEVTOOLS_STORAGE_KEYS.height);
    await expect.poll(saved, { timeout: 1500 }).toBe(String(DEVTOOLS_HEIGHT.min + 38));
    // A pointer already gone may send nothing else. The next press (a new
    // touch id) must still work, and cancellation elsewhere ends it.
    await edge.evaluate((el) => {
      const point = (pointerId: number, clientY: number) => ({ bubbles: true, button: 0, buttons: 1, pointerId, clientY });
      el.dispatchEvent(new PointerEvent('pointerdown', point(382, 170)));
      el.dispatchEvent(new PointerEvent('pointerdown', point(383, 160)));
      el.dispatchEvent(new PointerEvent('pointermove', point(383, 150)));
      document.body.dispatchEvent(new PointerEvent('pointercancel', point(383, 150)));
    });
    await expect.poll(saved).toBe(String(DEVTOOLS_HEIGHT.min + 48));
    // A captured pointer can also report the button up before pointerup.
    await edge.evaluate((el) => el.addEventListener('pointerdown', (event) => {
      el.setAttribute('data-drag-id', String((event as PointerEvent).pointerId));
    }, { once: true }));
    await edge.hover();
    await page.mouse.down();
    expect(await edge.evaluate((el) => {
      const pointerId = Number(el.getAttribute('data-drag-id'));
      el.removeAttribute('data-drag-id');
      const captured = el.hasPointerCapture(pointerId);
      el.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId, buttons: 0 }));
      return [captured, el.hasPointerCapture(pointerId)];
    })).toEqual([true, false]);
  } finally {
    await page.mouse.up();
    page.off('pageerror', record);
    await setDrawer(false);
  }
});

test('drawer-navigation-and-return', async () => {
  await setDrawer(true);
  await showTab('console');
  await page.keyboard.press('End');
  await expect(tabButton('issues')).toBeFocused();
  await expect(tabButton('issues')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
  await expect(tabButton('network')).toBeFocused();
  await page.getByTestId('devtools-close').press('Enter');
  await expect(page.getByTestId('status-devtools')).toBeFocused();
  await expect(drawer()).toHaveCount(0);
});

test('console-message-count', async () => {
  await setDrawer(true);
  await go(`${site.origin}/one-message`);
  await showTab('console');
  await expect(page.getByTestId('devtools-console-row')).toHaveCount(1);
  await expect(page.getByTestId('devtools-console').locator('.devtools-count')).toHaveText('1 message, 1 distinct');
});

// specs/desktop-performance.feature.md (long-console-scrolls-in-groups, clipped-log-cells)
test('long-console-scrolls-in-groups', async () => {
  await setDrawer(true);
  await go(`${site.origin}/long-log`);
  await showTab('console');
  const log = page.getByTestId('devtools-console');
  const entries = log.getByTestId('devtools-console-row');
  await expect(entries).toHaveCount(402);
  await expect(entries.first()).toContainText('Warning');
  await expect(entries.last()).toContainText('Entry 400');
  expect(await log.locator('tbody').count()).toBeGreaterThan(1);
  await checkScrollBackground(log.locator('.devtools-table-wrap'), page.getByTestId('devtools'));
  await entries.last().scrollIntoViewIfNeeded();
  await expect(entries.last()).toBeInViewport();
  expect(await entries.last().locator('td').evaluateAll((cells) => cells.map((cell) => getComputedStyle(cell).overflow))).toEqual(Array(4).fill('clip'));
  const header = log.getByRole('columnheader', { name: 'Message' });
  await expect(header).toBeInViewport();
  const title = (await header.boundingBox())!;
  const last = (await entries.last().getByTestId('devtools-console-message').boundingBox())!;
  expect(Math.abs(title.x - last.x)).toBeLessThanOrEqual(1);
  expect(title.y + title.height).toBeLessThanOrEqual(last.y);
  const names = await accessibleTree(page, '.devtools-console-table');
  expect(names('table')).toHaveLength(1);
  expect(names('columnheader')).toEqual(['Level', 'Times', 'Message', 'Source']);
  expect(names('row').length).toBe(403);
  expect(names('cell').length).toBe(402 * 4);
  expect(names('cell').at(-2)).toContain('Entry 400');
  await log.locator('[data-level="warning"][data-testid="devtools-console-level"]').click();
  await expect(entries).toHaveCount(1);
  await expect(entries.first()).toContainText('Warning');
  await expect(log.locator('tbody')).toHaveCount(1);
  await log.locator('[data-level="all"][data-testid="devtools-console-level"]').click();
  await expect(entries).toHaveCount(402);
});

// specs/devtools.feature.md — Following a Network request
test('network-details-and-filter-recovery', async () => {
  await setDrawer(true);
  await showTab('network');
  await go(`${site.origin}/page`);
  await contentsIdAt(`${site.origin}/page`);
  const input = page.getByTestId('devtools-network-search');
  const details = page.getByTestId('devtools-network-details');
  const failed = page.getByTestId('devtools-network-failed');
  const other = page.getByTestId('devtools-network-third-party');
  const preserve = page.getByTestId('devtools-network-preserve');
  await rowFor('/api').getByTestId('devtools-network-name').click();
  await expect(details).toBeVisible();
  const was = await preserve.getAttribute('aria-pressed');
  await input.fill('LOGO');
  await expect(rows()).toHaveCount(1);
  await expect.soft(details).toHaveCount(0, { timeout: 1_000 });
  await other.click();
  await failed.click();
  await expect(rows()).toHaveCount(0);
  if (await typeChip('image').isVisible()) await typeChip('image').click();
  else await page.getByTestId('devtools-network-type-select').selectOption('image');
  await expect(drawer().getByText('No requests match these filters.')).toBeVisible();
  await drawer().getByRole('button', { name: 'Clear filters' }).press('Enter');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('');
  await expect(page.getByTestId('devtools-network-type-select')).toHaveValue('all');
  for (const chip of [failed, other]) await expect(chip).toHaveAttribute('aria-pressed', 'false');
  await expect(preserve).toHaveAttribute('aria-pressed', was!);
  await expect(details).toContainText('/api');
});

test('network-keyboard-details', async () => {
  await setDrawer(true);
  await showTab('network');
  await go(`${site.origin}/page`);
  await contentsIdAt(`${site.origin}/page`);
  const request = rowFor('/app.js').getByTestId('devtools-network-name');
  const region = drawer().getByRole('region', { name: 'Request details' });
  await request.press('Enter');
  await expect(request).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Tab');
  await expect(region).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(request).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await expect(request).toBeFocused();
  await expect(request).toHaveAttribute('aria-expanded', 'false');
  await request.press('Enter');
  await region.getByRole('button', { name: 'Close request details' }).click();
  await expect(request).toBeFocused();
  await expect(region).toHaveCount(0);
});

// specs/devtools.feature.md (network-long-log)
// specs/desktop-performance.feature.md (clipped-table-names, clipped-log-cells)
test('network-long-log', async () => {
  await setDrawer(true);
  await showTab('network');
  await go(`${site.origin}/many-requests`);
  await contentsIdAt(`${site.origin}/many-requests`);
  const fetches = rows().and(page.locator('[data-type="fetch"]'));
  await expect(fetches).toHaveCount(512, { timeout: 30_000 });
  const table = page.locator('.devtools-network-table');
  const search = page.getByTestId('devtools-network-search');
  await checkScrollBackground(page.locator('.devtools-network .devtools-table-wrap'), page.getByTestId('devtools'));
  const initial = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  try {
    await page.setViewportSize({ ...initial, width: CHROME_MIN_CONTENT_WIDTH_PX });
    await search.fill('batch=511');
    await expect(rows()).toHaveCount(1);
    const request = rows().getByTestId('devtools-network-name');
    await expect(request).toHaveAccessibleName(/batch=511&path=a{250}/);
    expect(await request.locator('.devtools-path-name').evaluate((el) => {
      el.scrollLeft = 50;
      return [el.scrollWidth > el.clientWidth, getComputedStyle(el).textOverflow, el.scrollLeft];
    })).toEqual([true, 'ellipsis', 0]);
    const widths = () => table.locator('th').evaluateAll((headers) => headers.map((cell) => cell.getBoundingClientRect().width));
    const single = await widths();
    await search.fill('');
    await expect(fetches).toHaveCount(512);
    expect(await widths()).toEqual(single);
    const groups = await table.locator('tbody').evaluateAll((bodies) =>
      bodies.map((body) => ({
        layout: getComputedStyle(body).tableLayout,
        row: getComputedStyle(body.firstElementChild!).display,
        widths: [...body.firstElementChild!.children].map((cell) => cell.getBoundingClientRect().width),
      })),
    );
    expect(groups.length).toBeGreaterThan(1);
    for (const group of groups) expect(group).toEqual({ layout: 'fixed', row: 'table-row', widths: single });
  } finally {
    await page.setViewportSize(initial);
  }
  const last = fetches.last();
  const name = last.getByTestId('devtools-network-name');
  await name.focus();
  await expect(name).toBeInViewport({ ratio: 1 });
  await expect(table.getByRole('columnheader')).toHaveCount(7);
  await expect(last.getByRole('cell')).toHaveCount(7);
  expect(await last.locator('td').evaluateAll((cells) => cells.map((cell) => getComputedStyle(cell).overflow))).toEqual(Array(7).fill('clip'));
  await expect(table.locator('th').first()).toBeInViewport({ ratio: 1 });
  const metrics = await last.evaluate((row) => {
    const heads = row.closest('table')!.querySelectorAll('th');
    const deltas = [...row.children].map((cell, i) => Math.abs(cell.getBoundingClientRect().left - heads[i]!.getBoundingClientRect().left));
    return Math.max(...deltas);
  });
  expect(metrics).toBeLessThan(1);
  const names = await accessibleTree(page, '.devtools-network-table');
  const total = await rows().count();
  expect(names('columnheader')).toHaveLength(7);
  expect(names('cell').length).toBe(7 * total);
  expect(names('button').filter(Boolean).length).toBe(total);
  await name.press('Enter');
  await expect(name).toBeFocused();
  await expect(page.getByTestId('devtools-network-details')).toContainText('/api?batch=');
  await search.fill('no match');
  await expect(rows()).toHaveCount(0);
});

// specs/devtools.feature.md — Following a Network request
test('network-move-through-requests', async () => {
  await setDrawer(true);
  await showTab('network');
  await go(`${site.origin}/many-requests`);
  await contentsIdAt(`${site.origin}/many-requests`);
  const input = page.getByTestId('devtools-network-search');
  await input.fill('batch=');
  const names = rows().getByTestId('devtools-network-name');
  await expect(names).toHaveCount(512, { timeout: 30_000 });
  await input.press('Shift+ArrowDown');
  await expect(input).toBeFocused();
  await input.press('ArrowDown');
  await expect(names.first()).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(input).toBeFocused();
  await names.nth(31).press('Enter');
  await page.keyboard.press('ArrowDown');
  await expect(names.nth(32)).toBeFocused();
  await expect(names.nth(31)).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('End');
  await expect(names.last()).toBeFocused();
  await expect(names.last()).toBeInViewport({ ratio: 1 });
  // network-request-targets — at the bottom there is no spare space for a clipped ring.
  const clearance = await names.last().evaluate((button) => {
    const ring = [button, ...button.querySelectorAll('*')].find((el) => getComputedStyle(el).boxShadow !== 'none')!;
    return button.closest('.devtools-table-wrap')!.getBoundingClientRect().bottom - ring.getBoundingClientRect().bottom;
  });
  expect(clearance).toBeGreaterThanOrEqual(4);
  await page.keyboard.press('Home');
  await expect(names.first()).toBeFocused();
  await expect(names.first()).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Enter');
  await expect(names.first()).toHaveAttribute('aria-expanded', 'true');
});

// specs/devtools.feature.md (drawer-and-sheet-restore-height)
// specs/browser-polish.feature.md (history-with-little-height)
test('drawer-and-sheet-restore-height', async () => {
  const initial = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  for (const visit of ['other', 'compact-history-a', 'compact-history-b', 'compact-history-c']) {
    const url = `${site.origin}/final?visit=${visit}`;
    await go(url);
    await contentsIdAt(url);
  }
  const grip = page.getByTestId('devtools-resize');
  const saved = () => page.evaluate((key) => localStorage.getItem(key), DEVTOOLS_STORAGE_KEYS.height);
  try {
    await page.setViewportSize({ width: CHROME_MIN_CONTENT_WIDTH_PX, height: 540 });
    if ((await page.getByTestId('seo-sidebar').getAttribute('data-open')) !== 'true') await page.getByTestId('seo-toggle').click();
    await setDrawer(true);
    // If the drawer was already open its ResizeObserver must see the smaller window first.
    const stack = await page.locator('.workspace-stack').evaluate((el) => el.clientHeight);
    const preferred = String(stack - workspaceGap(CHROME_MIN_CONTENT_WIDTH_PX) - DEVTOOLS_HEIGHT.pageMinVisible);
    await expect(grip).toHaveAttribute('aria-valuemax', preferred);
    await grip.press('Home');
    await grip.press('End');
    await expect(grip).toHaveAttribute('aria-valuenow', preferred);
    await expect.poll(saved).toBe(preferred);
    await menu(HISTORY_MENU_ID);
    const row = page.getByTestId('history-row').first();
    await expect(row).toBeVisible();
    const sheetHeight = () => page.locator('.page-sheet').evaluate((el) => el.getBoundingClientRect().height);
    await expect.poll(sheetHeight).toBeGreaterThanOrEqual(DEVTOOLS_HEIGHT.sheetMinVisible - 1);
    const bound = Number(await grip.getAttribute('aria-valuemax'));
    expect(bound).toBeLessThan(Number(preferred));
    await expect(grip).toHaveAttribute('aria-valuenow', String(bound));
    await grip.press('End');
    expect(await saved()).toBe(preferred);
    await page.getByTestId('history-clear-open').click();
    const search = page.getByTestId('history-search');
    await search.fill('compact-history');
    await expect(page.getByTestId('history-row')).toHaveCount(3);
    const list = page.getByTestId('history-list');
    await expect(list).toHaveAttribute('aria-busy', 'false');
    expect(await list.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    await search.press('ArrowDown');
    await expect(row).toBeFocused();
    await expect(row).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('ArrowUp');
    await expect(search).toBeFocused();
    await expect(search).toBeInViewport({ ratio: 1 });
    await page.getByTestId('history-close').click();
    await expect(grip).toHaveAttribute('aria-valuenow', preferred);
    await setDrawer(false);
    await menu('help-shortcuts');
    await setDrawer(true);
    await expect(grip).toHaveAttribute('aria-valuemax', String(bound));
    await expect.poll(sheetHeight).toBeGreaterThanOrEqual(DEVTOOLS_HEIGHT.sheetMinVisible - 1);
    await grip.press('Home');
    await page.locator('.help-close').click();
    await expect(grip).toHaveAttribute('aria-valuenow', String(DEVTOOLS_HEIGHT.min));
    await expect.poll(saved).toBe(String(DEVTOOLS_HEIGHT.min));
  } finally {
    await page.setViewportSize(initial);
    await setDrawer(false);
  }
});
