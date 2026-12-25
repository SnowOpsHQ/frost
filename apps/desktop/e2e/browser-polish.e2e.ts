// Specs: specs/browser-polish.spec.ts (FIND_*, CLEAR_HISTORY, HISTORY_MENU_ID, JUMP_BACK_IN_TITLE, SEARCH_ENGINES),
// specs/tabs.spec.ts (RESERVED_TAB_SHORTCUTS['find-in-page' | 'reopen-closed-tab']), specs/browser.spec.ts (BROWSE_PARTITION)
// Acceptance: specs/browser-polish.feature.md (End to end; History retention, ranges and projects:
// history-project-filter-and-clear-hour); specs/help.feature.md (End to end: help-shortcuts-sheet,
// whats-new-after-version-change, whats-new-changelog, explore-sample-audit, explore-return; specs/help.spec.ts, specs/browser-session-db.spec.ts
// DB_FILE_NAME); specs/browser-polish.feature.md (New-tab page: start-view-column)
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { BROWSE_PARTITION } from '@app/specs/browser.spec';
import { CLEAR_HISTORY, CLEAR_HISTORY_RANGE, clearHistoryRangeMessage, FIND_IN_FIELD, FIND_PAGE_MOVED, FIND_QUOTES_UNAVAILABLE, HISTORY_ALL_PAGES_LABEL, HISTORY_EMPTY_MESSAGE, HISTORY_MENU_ID, HISTORY_NO_MATCHES, HISTORY_VIEW_TEXT, JUMP_BACK_IN_TITLE, searchEngineUrl } from '@app/specs/browser-polish.spec';
import { DB_FILE_NAME } from '@app/specs/browser-session-db.spec';
import { FLOATING_GEOMETRY } from '@app/specs/floating-view.spec';
import { EXPLORE_FROST, HELP_URLS, KEYBOARD_SHORTCUTS, SHORTCUTS_TEXT, WHATS_NEW_SEEN_SETTING_KEY } from '@app/specs/help.spec';
import { NARROW_WINDOW } from '@app/specs/workspace-layout.spec';
import type { ReleaseNotes } from '@app/specs/whats-new.schema';
import { floatingHelpers } from './floating-helpers';
import { APP_DIR, closeApp, launchApp } from './harness';
import { chromeHelpers, cutText, sidewaysScroll } from './helpers';

/**
 * Loopback pages: `/find` (three "tea"s; it logs every key and input event it sees), `/sentences` ("tea" in every
 * kind of place), `/framed` and `/closed-shadow` (one where a script can't read it), `/greedy`
 * (cancels every keydown), `/h/<name>` (a page titled `<Name> page`), anything else a plain page.
 */
async function startSiteServer() {
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://x');
    const html = (body: string) => response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<!doctype html><html lang="en">${body}</html>`);
    if (url.pathname === '/find')
      html(`<title>Find page</title><body><p>Green tea is calm.</p><p>Black TEA is bold.</p><p>White tea is light.</p><p>${'Filler text. '.repeat(400)}</p><script>
        window.seen = [];
        for (const type of ['keydown', 'keypress', 'input', 'beforeinput']) addEventListener(type, (event) => seen.push(type + ':' + (event.key ?? event.data ?? '')), true);
      </script></body>`);
    else if (url.pathname.startsWith('/sentences'))
      html(`<title>Tea and more</title><body><main><h1>The tea list</h1><p>First, warm the pot. Steep the <b>tea</b> for three minutes. Then pour.</p><p>Split <i>te</i>a here.</p><p>Accented téa counts.</p>
        <p style="display:none">hidden tea</p><p style="visibility:hidden">hidden tea</p><input type="password" value="hidden tea"><input value="my secret tea"><div id="host"></div>
        <table><tr><td>cell tea</td><td>cof</td><td>fee</td></tr></table><div id="scroller" style="height:80px;overflow:auto"><p style="margin-top:400px">deep in a scroller, tea.</p></div>
        <p>&lt;img src=x onerror=alert(1)&gt;</p><p style="margin-top:3000px">The last tea of the day.</p></main><script>
        document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML = '<p>From a shadow root: tea.</p>';
      </script></body>`);
    else if (url.pathname === '/framed') html(`<title>Framed</title><p>One tea here.</p><iframe srcdoc="<p>And a framed tea.</p>"></iframe>`);
    else if (url.pathname === '/closed-shadow') html(`<title>Closed</title><p>One tea here.</p><div id="host"></div><script>document.getElementById('host').attachShadow({ mode: 'closed' }).innerHTML = '<p>And a closed tea.</p>';</script>`);
    else if (url.pathname === '/greedy')
      html(`<title>Greedy</title><input id="field" autofocus><script>
        window.seen = [];
        addEventListener('keydown', (event) => { seen.push(event.key); event.preventDefault(); event.stopImmediatePropagation(); }, true);
      </script>`);
    else if (url.pathname.startsWith('/h/')) {
      const name = url.pathname.slice(3);
      html(`<title>${name.charAt(0).toUpperCase()}${name.slice(1)} page</title><p>${name}</p>`);
    } else html(`<title>Plain ${url.pathname}</title><p>plain</p>`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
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
const { go, browseContents, contentsIdAt, menu, press, run, strip, activeTab, closeAllTabs, chromeCaughtUp } = chromeHelpers(
  () => app,
  () => page,
);

const floatingView = floatingHelpers(() => app);
/** The floating view's page with the find bar on screen (set by `findOpen`). */
let view: Page;
const findOpen = async () => {
  view = await floatingView.findBar();
  await expect(findInput()).toBeFocused();
};
const findInput = () => view.getByTestId('find-input');
const findCount = () => view.getByTestId('find-count');
const sentences = () => view.getByTestId('find-match');
const findClosed = async () => {
  await expect.poll(floatingView.floatingPlace).toBeNull();
  await expect(view.getByTestId('find-bar')).toHaveCount(0);
};
const history = () => page.getByTestId('history-view');
const rows = () => page.getByTestId('history-row');
const pageSaw = (id: number) => run(id, 'window.seen') as Promise<string[]>;
const isPageFocused = (id: number) => app.evaluate(({ webContents }, id) => webContents.fromId(id)!.isFocused(), id);

/** Answers every `https:` request of the browse session locally (nothing reaches a real engine); records each URL. */
async function stubHttps(): Promise<void> {
  await app.evaluate(({ session }, partition) => {
    const holder = globalThis as { __polishHttps?: string[] };
    holder.__polishHttps = [];
    session.fromPartition(partition).protocol.handle('https', (request) => {
      holder.__polishHttps!.push(request.url);
      return new Response('<!doctype html><title>stub search</title><p>stub</p>', { headers: { 'Content-Type': 'text/html' } });
    });
  }, BROWSE_PARTITION);
}
async function unstubHttps(): Promise<void> {
  await app.evaluate(({ session }, partition) => session.fromPartition(partition).protocol.unhandle('https'), BROWSE_PARTITION);
}
const httpsRequests = () => app.evaluate(() => (globalThis as { __polishHttps?: string[] }).__polishHttps ?? []);

/** Main's message box answers `index` for the test; every question is counted. */
async function answerDialogs(index: number): Promise<void> {
  await app.evaluate(({ dialog }, index) => {
    const holder = globalThis as { __polishBoxes?: number; __polishBox?: typeof dialog.showMessageBox };
    holder.__polishBox ??= dialog.showMessageBox;
    holder.__polishBoxes = 0;
    dialog.showMessageBox = (async () => {
      holder.__polishBoxes! += 1;
      return { response: index, checkboxChecked: false };
    }) as typeof dialog.showMessageBox;
  }, index);
}
const dialogsAsked = () => app.evaluate(() => (globalThis as { __polishBoxes?: number }).__polishBoxes ?? 0);
async function restoreDialogs(): Promise<void> {
  await app.evaluate(({ dialog }) => {
    const holder = globalThis as { __polishBox?: typeof dialog.showMessageBox };
    if (holder.__polishBox) dialog.showMessageBox = holder.__polishBox;
  });
}

test.beforeAll(async () => {
  site = await startSiteServer();
  ({ app, page } = await launchApp());
  await page.waitForLoadState('domcontentloaded');
});

test.afterAll(async () => {
  await closeApp(app);
  await site?.close();
});

test.beforeEach(async () => {
  await closeAllTabs();
});

// The invitation or Jump Back In shares the Start Search column at both window widths.
async function expectStartViewLayout(): Promise<void> {
  const view = page.getByTestId('start-view');
  const sidebar = page.getByTestId('seo-sidebar');
  const wasOpen = (await sidebar.getAttribute('data-open')) === 'true';
  const before = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  try {
    for (const width of [1280, NARROW_WINDOW.width]) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
      for (const open of [true, false]) {
        if (((await sidebar.getAttribute('data-open')) === 'true') !== open) await page.getByTestId('seo-toggle').click();
        await expect(sidebar).toHaveAttribute('data-open', String(open));
        const at = `${width}px, sidebar ${open ? 'open' : 'closed'}`;
        await expect.poll(() => view.evaluate((start) => {
          const field = start.querySelector('.start-search')!.getBoundingClientRect();
          const below = start.querySelector('.jump, .start-invite')!.getBoundingClientRect();
          return Math.max(Math.abs(field.left - below.left), Math.abs(field.right - below.right));
        }), at).toBeLessThanOrEqual(1);
        expect(await sidewaysScroll(view), at).toBe(0);
        // A "Jump back in" tile's title and address, and a site's name, ellipsise by design (the full URL is the tile's tooltip).
        expect((await cutText(view)).filter((cut) => !/\.jump-(label|place|site) /.test(cut)), at).toEqual([]);
      }
    }
  } finally {
    await page.setViewportSize(before);
    if (((await sidebar.getAttribute('data-open')) === 'true') !== wasOpen) await page.getByTestId('seo-toggle').click();
  }
}

test('start-view-column', async () => {
  await expect(page.getByTestId('start-invite')).toBeVisible();
  await expect(page.getByTestId('jump-back-in')).toHaveCount(0);
  await expectStartViewLayout();
});

test('explore-sample-audit', async () => {
  const sheet = page.getByTestId('explore-view');
  const sidebar = page.getByTestId('seo-sidebar');
  const start = page.getByTestId('start-search-input');
  await chromeCaughtUp();
  await expect(page.getByTestId('start-sample')).toBeVisible();
  await start.focus();
  // Past the four tools under the field.
  for (const name of ['Projects', 'Site Crawl', 'AI Answers', 'History']) {
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('start-view').getByRole('button', { name, exact: true })).toBeFocused();
  }
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('start-sample')).toBeFocused();
  await page.getByTestId('start-sample').press('Enter');
  await expect(page.locator('#explore-view-title')).toBeFocused();
  // specs/workspace-feedback.feature.md — cold-start-docks. Practice also works with the SEO Sheet closed.
  if ((await sidebar.getAttribute('data-open')) !== 'true') await page.getByTestId('seo-toggle').click();
  await expect(page.getByTestId('sample-outline')).toContainText('H3');
  await expect(sidebar.getByTestId('seo-audit-url')).toHaveText('Sample audit');
  await expect(sidebar.getByTestId('seo-rerun')).toHaveCount(0);
  await expect(sidebar.locator('.seo-foot')).toContainText('Practice only');
  const before = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  try {
    await page.setViewportSize({ width: NARROW_WINDOW.width, height: 800 });
    // The skipped level shows in the outline and on the page, until "Show headings" is off.
    const article = page.getByTestId('sample-article');
    await expect(page.getByTestId('sample-result')).toContainText('Missing level');
    await expect(article).toContainText('H3, expected H2');
    await page.getByTestId('sample-highlight').click();
    await expect(article).not.toContainText('H3');
    await page.getByTestId('sample-highlight').click();
    await expect(article).toContainText('H3, expected H2');
    expect(await sidewaysScroll(sheet)).toBe(0);
    expect(await cutText(sheet)).toEqual([]);
    await page.getByTestId('sample-fix').click();
    await expect(article).not.toContainText('H3');
    await expect(page.getByTestId('sample-outline')).not.toContainText('H3');
    await expect(page.getByTestId('sample-result')).toContainText('in order');
    expect(await sidewaysScroll(sheet)).toBe(0);
    expect(await cutText(sheet)).toEqual([]);
    await page.getByTestId('seo-toggle').click();
    await expect(sidebar).toHaveAttribute('data-open', 'false');
    await page.getByTestId('sample-fix').click();
    await expect(page.getByTestId('sample-result')).toContainText('H3');
    await page.getByTestId('sample-fix').press('Escape');
    await expect(sheet).toHaveCount(0);
  } finally {
    await page.setViewportSize(before);
    if ((await sidebar.getAttribute('data-open')) === 'false') await page.getByTestId('seo-toggle').click();
  }
  await menu('new-tab');
  await chromeCaughtUp();
  await expect(page.getByTestId('start-invite')).toBeVisible();
  await expect(page.getByTestId('jump-back-in')).toHaveCount(0);
  expect(await page.evaluate((key) => localStorage.getItem(key), EXPLORE_FROST.hiddenKey)).toBeNull();
  await page.getByTestId('start-dismiss').click();
  await expect(start).toBeFocused();
  await menu('new-tab');
  await expect(page.getByTestId('address')).toBeFocused();
  await expect(page.getByTestId('start-invite')).toHaveCount(0);
  await menu('help-explore');
  await expect(sheet).toBeVisible();
  await page.getByTestId('explore-view-close').click();
  await expect(sheet).toHaveCount(0);
});

test('find-counts-steps-and-clears', async () => {
  const url = `${site.origin}/find`;
  await go(url);
  const id = await contentsIdAt(url);
  await expect(activeTab()).toHaveAttribute('title', 'Find page');
  await app.evaluate(({ webContents }, id) => webContents.fromId(id)!.focus(), id);
  // Record how main clears the find.
  await app.evaluate(({ webContents }, id) => {
    const contents = webContents.fromId(id)!;
    const holder = globalThis as { __polishStops?: string[] };
    holder.__polishStops = [];
    const stop = contents.stopFindInPage.bind(contents);
    contents.stopFindInPage = (action) => {
      holder.__polishStops!.push(action);
      stop(action);
    };
  }, id);

  const pageView = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.contentView.children[0]!.getBounds());
  const before = await pageView();
  await press(id, 'F', ['mod']);
  await findOpen();
  // The bar floats at the page's corner: the page's own view hasn't moved.
  expect(await pageView()).toEqual(before);
  const place = (await floatingView.floatingPlace())!;
  expect(place.onTop).toBe(true);
  expect([place.x + place.width, place.y]).toEqual([before.x + before.width - FLOATING_GEOMETRY.inset, before.y + FLOATING_GEOMETRY.inset]);

  await findInput().fill('tea');
  await expect(findCount()).toHaveText('1 of 3');
  await findInput().press('Enter');
  await expect(findCount()).toHaveText('2 of 3');
  await findInput().press('Enter');
  await expect(findCount()).toHaveText('3 of 3');
  await findInput().press('Shift+Enter');
  await expect(findCount()).toHaveText('2 of 3');
  // Mod+G / Mod+Shift+G while the bar is open, from the chrome or the page.
  await press('chrome', 'G', ['mod']);
  await expect(findCount()).toHaveText('3 of 3');
  await press(id, 'G', ['mod', 'shift']);
  await expect(findCount()).toHaveText('2 of 3');
  // Match case: only the two lower-case ones (a new session starts from the active match).
  await view.getByTestId('find-case').click();
  await expect(findCount()).toHaveText(/^[12] of 2$/);
  await view.getByTestId('find-case').click();
  await expect(findCount()).toHaveText(/^[1-3] of 3$/);
  await findInput().fill('no such words');
  await expect(findCount()).toHaveText('No results');
  await findInput().fill('tea');
  await expect(findCount()).toHaveText('1 of 3');

  // Esc closes the bar, clears the page's find highlight and gives the page focus back.
  await findInput().press('Escape');
  await findClosed();
  await expect.poll(() => app.evaluate(() => (globalThis as { __polishStops?: string[] }).__polishStops ?? [])).toContain('clearSelection');
  await expect.poll(() => isPageFocused(id)).toBe(true);
  // The find text never reached the page: it saw no key or input event of it.
  expect((await pageSaw(id)).filter((entry) => /:(t|e|a|tea|no such words)$/i.test(entry))).toEqual([]);
  // Mod+F again: the text is kept (selected) and found again.
  await press(id, 'F', ['mod']);
  await findOpen();
  await expect(findInput()).toHaveValue('tea');
  await expect(findCount()).toHaveText('1 of 3');
  // A new document closes the bar.
  await go(`${site.origin}/plain`);
  await contentsIdAt(`${site.origin}/plain`);
  await findClosed();
});

test('find-lists-sentences-and-goes-to-them', async () => {
  const url = `${site.origin}/sentences`;
  await go(url);
  const id = await contentsIdAt(url);
  await app.evaluate(({ webContents }, id) => webContents.fromId(id)!.focus(), id);
  await press(id, 'F', ['mod']);
  await findOpen();
  // Every kind of place Chromium finds text in, in its order (it is what puts the list on screen at all).
  await findInput().fill('tea');
  await expect(findCount()).toHaveText('1 of 9');
  await expect(sentences()).toHaveText([/^The tea list$/, /^Steep the tea for three minutes\.$/, /^Split tea here\.$/, /^Accented téa counts\.$/, FIND_IN_FIELD, /^From a shadow root: tea\.$/, /^cell tea$/, /^deep in a scroller, tea\.$/, /^The last tea of the day\.$/]);
  await expect(view.getByTestId('find-note')).toHaveText('In the title and headings. Not in the meta description.');
  // Nothing typed in a field is read out, nor is anything Chromium doesn't find.
  const drawn = await view.locator('body').innerText();
  expect(drawn).not.toMatch(/my secret|hidden/);
  // Under forced colours the current one has a second line, not only an edge of another hue.
  await view.emulateMedia({ forcedColors: 'active' });
  const outline = (row: number) => sentences().nth(row).evaluate((el) => getComputedStyle(el).outlineStyle);
  expect([await outline(0), await outline(1)]).toEqual(['solid', 'none']);
  await view.emulateMedia({ forcedColors: null });
  // A sentence goes to its match: the count, the mark and the page follow.
  await sentences().nth(8).click();
  await expect(findCount()).toHaveText('9 of 9');
  await expect(sentences().nth(8)).toHaveAttribute('aria-current', 'true');
  await expect.poll(() => run(id, 'scrollY')).toBeGreaterThan(1_000);
  await sentences().nth(1).click();
  await expect(findCount()).toHaveText('2 of 9');
  await expect.poll(() => run(id, 'scrollY')).toBe(0);
  await sentences().nth(7).click();
  await expect(findCount()).toHaveText('8 of 9');
  await expect.poll(() => run(id, 'document.getElementById("scroller").scrollTop')).toBeGreaterThan(0);
  // Page text is text: it draws no markup of its own.
  await findInput().fill('onerror');
  await expect(findCount()).toHaveText('1 of 1');
  await expect(sentences()).toHaveCount(1);
  await expect(sentences()).toContainText('<img src=x onerror=alert(1)>');
  expect(await view.locator('img').count()).toBe(0);

  // The page moves on without a new document: its old sentences go, until it is searched again.
  await findInput().fill('tea');
  await expect(sentences()).toHaveCount(9);
  await run(id, `document.querySelector('main').innerHTML = '<p>Another tea page.</p>'; history.pushState({}, '', '/sentences/2')`);
  await expect(view.getByTestId('find-note')).toHaveText(FIND_PAGE_MOVED);
  await expect(sentences()).toHaveCount(0);
  await findInput().press('Enter');
  await expect(sentences()).toHaveText([/^Another tea page\.$/]);
  await findInput().press('Escape');
  await findClosed();
});

test('find-says-less-when-it-cannot-see-a-match', async () => {
  for (const path of ['/framed', '/closed-shadow']) {
    const url = `${site.origin}${path}`;
    await go(url);
    const id = await contentsIdAt(url);
    await app.evaluate(({ webContents }, id) => webContents.fromId(id)!.focus(), id);
    await press(id, 'F', ['mod']);
    await findOpen();
    await findInput().fill('tea');
    // Chromium counts the one inside too; frost can't read it, so it lists none rather than a wrong one.
    await expect(findCount()).toHaveText('1 of 2');
    await expect(view.getByTestId('find-note')).toHaveText(FIND_QUOTES_UNAVAILABLE);
    await expect(sentences()).toHaveCount(0);
    await findInput().press('Enter');
    await expect(findCount()).toHaveText('2 of 2');
    await findInput().press('Escape');
    await findClosed();
  }
});

test('find-shortcuts-beat-a-greedy-page', async () => {
  await go(`${site.origin}/a`);
  await contentsIdAt(`${site.origin}/a`);
  await menu('new-tab');
  await go(`${site.origin}/greedy`);
  const greedy = await contentsIdAt(`${site.origin}/greedy`);
  await app.evaluate(({ webContents }, id) => webContents.fromId(id)!.focus(), greedy);
  // Its URL commits before its script runs: wait for the key listener, or the control key is lost.
  await expect.poll(() => run(greedy, 'Array.isArray(window.seen)')).toBe(true);
  // Control: the page really does swallow ordinary keys.
  await press(greedy, 'A');
  await expect.poll(() => pageSaw(greedy)).toEqual(['a']);

  await press(greedy, 'F', ['mod']);
  await findOpen();

  // Close the other tab, then Mod+Shift+T from the greedy page brings it back.
  // (The close button shows on hover; a dispatched click runs it.)
  await page.getByTestId('tab-item').nth(0).getByTestId('tab-close').dispatchEvent('click');
  await expect(strip()).toHaveCount(1);
  await app.evaluate(({ webContents }, id) => webContents.fromId(id)!.focus(), greedy);
  await press(greedy, 'T', ['mod', 'shift']);
  await expect(strip()).toHaveCount(2);
  await contentsIdAt(`${site.origin}/a`);
  // The page saw neither shortcut.
  expect(await pageSaw(greedy)).toEqual(['a']);
});

test('reopen-closed-tab-restores-url-and-history', async () => {
  await go(`${site.origin}/one`);
  await contentsIdAt(`${site.origin}/one`);
  await go(`${site.origin}/two`);
  await contentsIdAt(`${site.origin}/two`);
  await menu('close-tab');
  await expect(activeTab()).toHaveAttribute('title', 'New Tab');
  await expect.poll(async () => (await app.evaluate(({ webContents }) => webContents.getAllWebContents().map((c) => c.getURL()))).some((u) => u.endsWith('/two'))).toBe(false);

  await press('chrome', 'T', ['mod', 'shift']);
  const reopened = await contentsIdAt(`${site.origin}/two`);
  await expect(strip()).toHaveCount(2);
  await expect(activeTab()).toHaveAttribute('title', 'Plain /two');
  // Its back / forward history came back with it. Back once the restored page has loaded, as a
  // person would: on macOS, Back within the first few milliseconds of the history restore's own
  // load can crash the renderer (a second later, mid-load, it does not).
  await expect.poll(() => app.evaluate(({ webContents }, id) => webContents.fromId(id)!.isLoading(), reopened)).toBe(false);
  await expect(page.getByTestId('back')).toBeEnabled();
  await page.getByTestId('back').click();
  await contentsIdAt(`${site.origin}/one`);
  // File › Reopen Closed Tab does the same.
  await menu('close-tab');
  await expect(strip()).toHaveCount(1);
  await menu('reopen-closed-tab');
  await expect(strip()).toHaveCount(2);
  await contentsIdAt(`${site.origin}/one`);
});

test('new-tab-page-jump-back-in', async () => {
  for (const name of ['kiwi', 'lime', 'kiwi', 'kiwi']) {
    await go(`${site.origin}/h/${name}`);
    await contentsIdAt(`${site.origin}/h/${name}`);
  }
  await menu('new-tab');
  const jump = page.getByTestId('jump-back-in');
  await expect(jump).toBeVisible();
  await expect(jump).toContainText(JUMP_BACK_IN_TITLE);
  const kiwi = page.locator(`[data-testid="jump-tile"][data-url="${site.origin}/h/kiwi"]`);
  await expect(kiwi).toContainText('Kiwi page');
  // Two pages of one site: its name once, each tile's path.
  await expect(kiwi).toContainText('/h/kiwi');
  await expect(jump.locator('.jump-site').first()).toContainText('127.0.0.1');
  // No images at all, no favicon.
  expect(await jump.locator('img').count()).toBe(0);
  await expect(page.locator(`[data-testid="jump-tile"][data-url="${site.origin}/h/lime"]`)).toBeVisible();
  await kiwi.click();
  // The tab before shows it too.
  await expect.poll(async () => (await browseContents()).filter((c) => c.url === `${site.origin}/h/kiwi`).length).toBe(2);
  await expect(activeTab()).toHaveAttribute('title', 'Kiwi page');
});

test('history-lists-searches-deletes-clears', async () => {
  for (const name of ['alpha', 'beta', 'gamma']) {
    await go(`${site.origin}/h/${name}`);
    await contentsIdAt(`${site.origin}/h/${name}`);
  }
  await menu(HISTORY_MENU_ID);
  await expect(history()).toBeVisible();
  await expect(page.getByTestId('history-search')).toBeFocused();
  // The sheet fills the page column: the tab's view is laid out zero-high.
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.contentView.children[0]?.getBounds().height ?? 0)).toBe(0);
  const row = (name: string) => page.locator(`[data-testid="history-row"][data-url="${site.origin}/h/${name}"]`);
  await expect(row('gamma')).toContainText('Gamma page');
  // Newest first, under today's heading.
  const listed = await rows().evaluateAll((els) => els.map((el) => el.getAttribute('data-url')));
  expect(listed.indexOf(`${site.origin}/h/gamma`)).toBeLessThan(listed.indexOf(`${site.origin}/h/alpha`));
  await expect(page.getByTestId('history-list')).toContainText('Today');
  // Page text is inert: no links, no images.
  expect(await history().locator('a, img').count()).toBe(0);

  await page.getByTestId('history-search').fill('BETA');
  await expect(rows()).toHaveCount(1);
  await expect(rows().first()).toContainText('Beta page');
  // specs/browser-polish.feature.md (history-search-to-visit)
  await page.keyboard.press('ArrowDown');
  await expect(row('beta')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByTestId('history-search')).toBeFocused();
  await page.getByTestId('history-delete').click();
  await expect(rows()).toHaveCount(0);
  await expect(page.getByTestId('history-empty')).toBeVisible();
  await page.getByTestId('history-search').fill('');
  await expect(row('alpha')).toBeVisible();
  await expect(row('beta')).toHaveCount(0);

  // The details name the chosen visit; "Open here" loads it in this tab and closes the sheet.
  await row('alpha').click();
  await expect(row('alpha')).toHaveAttribute('aria-selected', 'true');
  await expect(history()).toBeVisible();
  const details = page.getByTestId('history-details');
  await expect(details).toContainText(`${site.origin}/h/alpha`);
  await expect(page.getByTestId('history-details-project')).toHaveText(HISTORY_VIEW_TEXT.noProject);
  await expect(page.getByTestId('history-details-versions')).toHaveText(HISTORY_VIEW_TEXT.noVersions);
  await page.getByTestId('history-open').click();
  await expect(history()).toHaveCount(0);
  await contentsIdAt(`${site.origin}/h/alpha`);
  await expect(activeTab()).toHaveAttribute('title', 'Alpha page');

  // Clear all history asks in main: Cancel keeps everything, Clear removes it all.
  await menu(HISTORY_MENU_ID);
  await expect(row('gamma')).toBeVisible();
  try {
    await page.getByTestId('history-clear-open').click();
    await answerDialogs(CLEAR_HISTORY.dialog.cancelId);
    await page.getByTestId('history-clear-all').click();
    await expect.poll(dialogsAsked).toBe(1);
    await expect(row('gamma')).toBeVisible();
    await answerDialogs(CLEAR_HISTORY.confirmIndex);
    await page.getByTestId('history-clear-all').click();
    await expect(page.getByTestId('history-empty')).toHaveText(HISTORY_EMPTY_MESSAGE);
    expect(await dialogsAsked()).toBe(1);
  } finally {
    await restoreDialogs();
  }
  await page.keyboard.press('Escape');
  await expect(history()).toHaveCount(0);
});

// Phase 11 Task 10 (Decision 13): the project filter and clearing the last hour (main asks first).
test('history-project-filter-and-clear-hour', async () => {
  for (const name of ['kiwi', 'mango']) {
    await go(`${site.origin}/h/${name}`);
    await contentsIdAt(`${site.origin}/h/${name}`);
  }
  // A project listing one of them, made in the Projects sheet (from the Changes panel).
  const sidebar = page.getByTestId('seo-sidebar');
  if ((await sidebar.getAttribute('data-open')) !== 'true' || (await page.getByTestId('seo-panel').getAttribute('data-panel')) !== 'changes')
    await page.locator('[data-testid="seo-rail-item"][data-panel="changes"]').click();
  await page.getByTestId('changes-open-projects').click();
  await page.getByTestId('projects-create-name').fill('Fruit stand');
  await page.getByTestId('projects-create').click();
  await expect(page.getByTestId('projects-name')).toHaveText('Fruit stand');
  await page.getByTestId('projects-page-open-form').click();
  await page.getByTestId('projects-page-url').fill(`${site.origin}/h/mango`);
  await page.getByTestId('projects-page-add').click();
  await expect(page.getByTestId('projects-status')).toHaveText('Page added.');
  await page.getByTestId('projects-close').click();

  await menu(HISTORY_MENU_ID);
  await expect(history()).toBeVisible();
  const row = (name: string) => page.locator(`[data-testid="history-row"][data-url="${site.origin}/h/${name}"]`);
  await expect(row('kiwi')).toBeVisible();
  await expect(row('mango')).toBeVisible();
  // The project's pages only; back to every page.
  const filter = page.getByTestId('history-project');
  await expect(filter.getByRole('button').first()).toHaveText(HISTORY_ALL_PAGES_LABEL);
  await filter.getByRole('button', { name: 'Fruit stand' }).click();
  await expect(rows()).toHaveCount(1);
  await expect(row('mango')).toContainText('Mango page');
  await expect(page.getByTestId('history-details-project')).toHaveText('Fruit stand');
  // Never captured: no change count.
  await expect(row('mango').getByTestId('history-changes')).toHaveCount(0);
  await page.getByTestId('history-search').fill('kiwi');
  await expect(page.getByTestId('history-empty')).toHaveText(HISTORY_NO_MATCHES);
  // specs/browser-polish.feature.md (history-empty-recovery)
  await page.getByTestId('history-reset').click();
  await expect(page.getByTestId('history-search')).toBeFocused();
  await expect(page.getByTestId('history-search')).toHaveValue('');
  await expect(filter.getByRole('button', { name: HISTORY_ALL_PAGES_LABEL })).toHaveAttribute('aria-pressed', 'true');
  await expect(row('mango')).toBeVisible();
  await expect(row('kiwi')).toBeVisible();

  // "Last hour" asks in main, naming the range: Cancel keeps everything, Clear removes the hour's visits.
  await app.evaluate(({ dialog }) => {
    const holder = globalThis as { __rangeBoxes?: string[]; __rangeAnswer?: number; __rangeBox?: typeof dialog.showMessageBox };
    holder.__rangeBox ??= dialog.showMessageBox;
    holder.__rangeBoxes = [];
    dialog.showMessageBox = (async (...args: unknown[]) => {
      const options = args.find((arg): arg is { message: string } => typeof arg === 'object' && arg !== null && 'message' in arg);
      holder.__rangeBoxes!.push(options?.message ?? '');
      return { response: holder.__rangeAnswer ?? 1, checkboxChecked: false };
    }) as typeof dialog.showMessageBox;
  });
  const asked = () => app.evaluate(() => (globalThis as { __rangeBoxes?: string[] }).__rangeBoxes ?? []);
  const answer = (index: number) => app.evaluate((_electron, index) => void ((globalThis as { __rangeAnswer?: number }).__rangeAnswer = index), index);
  try {
    await page.getByTestId('history-clear-open').click();
    await expect(page.getByTestId('history-clear-range')).toHaveValue('hour');
    await answer(CLEAR_HISTORY_RANGE.dialog.cancelId);
    await page.getByTestId('history-clear-range-run').click();
    await expect.poll(asked).toEqual([clearHistoryRangeMessage('hour')]);
    await expect(row('kiwi')).toBeVisible();
    await answer(CLEAR_HISTORY_RANGE.confirmIndex);
    await page.getByTestId('history-clear-range-run').click();
    await expect(page.getByTestId('history-empty')).toHaveText(HISTORY_EMPTY_MESSAGE);
    expect(await asked()).toHaveLength(2);
  } finally {
    await app.evaluate(({ dialog }) => {
      const holder = globalThis as { __rangeBox?: typeof dialog.showMessageBox };
      if (holder.__rangeBox) dialog.showMessageBox = holder.__rangeBox;
    });
  }
  await page.keyboard.press('Escape');
  await expect(history()).toHaveCount(0);
});

// specs/browser-polish.feature.md — List and details: a row's title keeps its room at every sheet width.
test('history-row-keeps-its-title', async () => {
  const url = `${site.origin}/h/papaya`;
  await go(url);
  await contentsIdAt(url);
  await menu(HISTORY_MENU_ID);
  const row = page.locator(`[data-testid="history-row"][data-url="${url}"]`);
  await expect(row).toBeVisible();
  const before = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  /** The sheet at `wanted` px wide, then the row with both notes: the title's and the address's width, and whether any two parts overlap. */
  const at = async (wanted: number) => {
    const { width, inner } = await history().evaluate((el) => ({ width: el.clientWidth, inner: innerWidth }));
    await page.setViewportSize({ width: inner + wanted - width, height: 800 });
    await expect.poll(() => history().evaluate((el) => el.clientWidth)).toBe(wanted);
    return row.evaluate((el) => {
      // The widest a row gets: a change count and an audit beside the time (this page has neither, or only the audit).
      const note = (className: string, text: string) => {
        const span = document.createElement('span');
        span.className = className;
        span.textContent = text;
        el.insertBefore(span, el.querySelector('.history-time'));
        return span;
      };
      const added = [note('history-changes', '12 changes'), ...(el.querySelector('.history-audit') ? [] : [note('history-audit', '12 to fix')])];
      const boxes = [...el.children].map((child) => child.getBoundingClientRect());
      const page = el.querySelector('.history-page')!.getBoundingClientRect().width;
      const outer = el.getBoundingClientRect();
      const overlap = boxes.some((a, i) => boxes.some((b, j) => i < j && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1));
      const outside = boxes.some((box) => box.right > outer.right + 1 || box.left < outer.left - 1);
      for (const span of added) span.remove();
      return { page, overlap, outside };
    });
  };
  try {
    if ((await page.getByTestId('seo-sidebar').getAttribute('data-open')) === 'true') await page.getByTestId('seo-toggle').click();
    // A closing sheet keeps its width until its exit ends, then leaves in one step: measure after that.
    await expect(page.getByTestId('seo-panel')).toHaveCount(0);
    // Just above the width where the details go under the list, where the list is narrowest beside them.
    for (const width of [681, 760, 840, 900, 1000]) {
      const found = await at(width);
      expect(found, `${width}px`).toMatchObject({ overlap: false, outside: false });
      expect(found.page, `${width}px`).toBeGreaterThanOrEqual(110);
    }
  } finally {
    await page.setViewportSize(before);
    if ((await page.getByTestId('seo-sidebar').getAttribute('data-open')) !== 'true') await page.getByTestId('seo-toggle').click();
  }
  // Focus is on the SEO button by now, outside the sheet: its own button closes it.
  await page.getByTestId('history-close').click();
  await expect(history()).toHaveCount(0);
});

test('d-prefix-searches-duckduckgo', async () => {
  await stubHttps();
  try {
    await go('d test');
    const expected = searchEngineUrl('duckduckgo', 'test');
    expect(expected).toBe('https://duckduckgo.com/?q=test');
    await contentsIdAt(expected);
    await expect(activeTab()).toHaveAttribute('title', 'stub search');
    expect(await httpsRequests()).toContain(expected);
    // `javascript:` after a prefix is still only a search.
    await go('b javascript:alert(1)');
    await contentsIdAt(searchEngineUrl('bing', 'javascript:alert(1)'));
  } finally {
    await unstubHttps();
  }
});

test('search-engine-persists-across-relaunch', async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'frost-e2e-polish-'));
  const [mainApp, mainPage] = [app, page];
  try {
    ({ app, page } = await launchApp([], { userDataDir: profile }));
    await page.waitForLoadState('domcontentloaded');
    await stubHttps();
    await chromeCaughtUp();
    await press('chrome', 'K', ['mod']);
    await page.getByTestId('command-palette-input').fill('search with bing');
    await expect(page.locator('[data-testid="command-palette-option"][aria-selected="true"]')).toHaveAttribute('data-action', 'settings.search-engine.bing');
    await page.getByTestId('command-palette-input').press('Enter');
    await expect(page.getByTestId('command-palette')).toHaveCount(0);
    await go('green tea');
    await contentsIdAt(searchEngineUrl('bing', 'green tea'));
    await closeApp(app);

    ({ app, page } = await launchApp([], { userDataDir: profile }));
    await page.waitForLoadState('domcontentloaded');
    await stubHttps();
    await chromeCaughtUp();
    await go('black tea');
    await contentsIdAt(searchEngineUrl('bing', 'black tea'));
    // The palette no longer offers the engine in use.
    await press('chrome', 'K', ['mod']);
    await page.getByTestId('command-palette-input').fill('search with');
    await expect(page.locator('[data-action="settings.search-engine.google"]')).toBeVisible();
    await expect(page.locator('[data-action="settings.search-engine.bing"]')).toHaveCount(0);
  } finally {
    await closeApp(app);
    [app, page] = [mainApp, mainPage];
    await rm(profile, { recursive: true, force: true });
  }
});

// ---- Help, shortcuts, What's New and Explore frost (Phase 11 Task 11, specs/help.feature.md) ----

/** Replaces main's `shell.openExternal` with a recorder (nothing opens); answers what it was called with. */
async function stubOpenExternal(): Promise<void> {
  await app.evaluate(({ shell }) => {
    const holder = globalThis as { __helpOpened?: string[]; __helpOpen?: typeof shell.openExternal };
    holder.__helpOpen ??= shell.openExternal;
    holder.__helpOpened = [];
    shell.openExternal = async (url: string) => {
      holder.__helpOpened!.push(url);
    };
  });
}
const openedExternally = () => app.evaluate(() => (globalThis as { __helpOpened?: string[] }).__helpOpened ?? []);
async function restoreOpenExternal(): Promise<void> {
  await app.evaluate(({ shell }) => {
    const holder = globalThis as { __helpOpen?: typeof shell.openExternal };
    if (holder.__helpOpen) shell.openExternal = holder.__helpOpen;
  });
}

test('explore-return', async () => {
  const sheet = page.getByTestId('explore-view');
  await page.evaluate((key) => localStorage.removeItem(key), EXPLORE_FROST.hiddenKey);
  await menu('help-explore');
  await expect(sheet).toBeVisible();
  await page.getByTestId('explore-browse').click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId('address')).toBeFocused();
  const url = `${site.origin}/h/fig`;
  await go(url);
  await contentsIdAt(url);
  // The history project test may have left the Changes panel selected.
  if ((await page.getByTestId('seo-sidebar').getAttribute('data-open')) !== 'true' || (await page.getByTestId('seo-panel').getAttribute('data-panel')) !== 'overview')
    await page.locator('[data-testid="seo-rail-item"][data-panel="overview"]').click();
  await expect(page.getByTestId('seo-score')).toBeVisible();
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), EXPLORE_FROST.hiddenKey)).toBe('1');
  await menu('help-explore');
  await expect(sheet).toBeVisible();
  await expect(page.getByTestId('sample-outline')).toHaveCount(0);
  await menu('new-tab');
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId('jump-back-in')).toBeVisible();
  await expect(page.getByTestId('start-invite')).toHaveCount(0);
  await expectStartViewLayout();

  await chromeCaughtUp();
  await press('chrome', 'K', ['mod']);
  const palette = page.getByTestId('command-palette-input');
  await palette.fill(EXPLORE_FROST.title);
  await palette.press('Enter');
  await expect(sheet).toBeVisible();
  await page.getByTestId('explore-privacy').click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId('settings-content')).not.toContainText('Loading…');
  const telemetry = page.locator('#settings-section-telemetry');
  await expect(telemetry).toBeFocused();
  await expect(page.getByTestId('settings-nav-telemetry')).toHaveAttribute('aria-current', 'true');
  await expect(telemetry).toBeInViewport();
  await page.getByTestId('settings-close').click();
});

test('help-shortcuts-sheet', async () => {
  const sheet = page.getByTestId('shortcuts-view');
  // Help › Keyboard Shortcuts.
  await menu('help-shortcuts');
  await expect(sheet).toBeVisible();
  await expect(page.locator('#shortcuts-view-title')).toBeFocused();
  await expect(sheet).toContainText(SHORTCUTS_TEXT.title);
  await expect(page.getByTestId('shortcuts-group')).toHaveCount(KEYBOARD_SHORTCUTS.length);
  const mac = process.platform === 'darwin';
  await expect(sheet.locator('[data-shortcut="command-palette"]')).toContainText(mac ? '⌘K' : 'Ctrl+K');
  await expect(sheet.locator('[data-shortcut="shortcuts"]')).toContainText(mac ? '⌘/' : 'Ctrl+/');
  await expect(sheet.locator('[data-shortcut="select-tab"]')).toContainText(mac ? '⌘1to8' : 'Ctrl+1to8');
  // The page area is laid out zero-high while the sheet shows (the tab's view never covers it).
  expect(await page.locator('.page-area').evaluate((el) => el.getBoundingClientRect().height)).toBe(0);
  // Esc closes it.
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);

  // The filter, in the narrowest window too; Esc in the field closes the sheet, and it opens unfiltered.
  await menu('help-shortcuts');
  const before = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  try {
    await page.setViewportSize({ width: NARROW_WINDOW.width, height: 700 });
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(NARROW_WINDOW.width);
    expect(await sidewaysScroll(sheet)).toBe(0);
    expect(await cutText(sheet)).toEqual([]);
    const find = page.getByTestId('shortcuts-find');
    await find.fill('zoom');
    await expect(page.getByTestId('shortcuts-group')).toHaveCount(1);
    await expect(page.getByTestId('shortcut')).toHaveCount(3);
    await find.fill('no such shortcut');
    await expect(page.getByTestId('shortcuts-status')).toHaveText(SHORTCUTS_TEXT.none);
    await find.press('Escape');
    await expect(sheet).toHaveCount(0);
  } finally {
    await page.setViewportSize(before);
  }

  // The palette's "Keyboard shortcuts".
  await chromeCaughtUp();
  await press('chrome', 'K', ['mod']);
  await page.getByTestId('command-palette-input').fill('keyboard shortcuts');
  await expect(page.locator('[data-testid="command-palette-option"][aria-selected="true"]')).toHaveAttribute('data-action', 'help.shortcuts');
  await page.getByTestId('command-palette-input').press('Enter');
  await expect(sheet).toBeVisible();
  // One sheet at a time: History opening closes it, and it closes History.
  await menu(HISTORY_MENU_ID);
  await expect(history()).toBeVisible();
  await expect(sheet).toHaveCount(0);
  await menu('help-shortcuts');
  await expect(sheet).toBeVisible();
  await expect(history()).toHaveCount(0);
  // Settings likewise.
  await menu('settings');
  await expect(page.getByTestId('settings-view')).toBeVisible();
  await expect(sheet).toHaveCount(0);
  await menu('help-shortcuts');
  await expect(sheet).toBeVisible();
  await expect(page.getByTestId('settings-view')).toHaveCount(0);
  // A page load in the tab closes it.
  await go(`${site.origin}/h/shortcuts`);
  await contentsIdAt(`${site.origin}/h/shortcuts`);
  await expect(sheet).toHaveCount(0);

  // Help › frost Help opens the fixed README.
  await stubOpenExternal();
  try {
    await menu('help-frost');
    await expect.poll(openedExternally).toEqual([HELP_URLS.help]);
  } finally {
    await restoreOpenExternal();
  }
});

// Acceptance: specs/feedback.feature.md. Never open a browser or touch the system clipboard.
test('feedback-entry-and-draft', async () => {
  const sheet = page.getByTestId('feedback-view');
  const message = sheet.getByRole('textbox', { name: 'What’s on your mind?' });
  const before = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await page.getByRole('button', { name: 'Send feedback' }).click();
  await expect(message).toBeFocused();
  await expect(sheet.getByRole('button', { name: 'Review draft' })).toBeDisabled();
  await message.fill('More detail in Page Speed');
  await message.press('Escape');
  await expect(sheet).toHaveCount(0);
  await menu('help-feedback');
  await expect(message).toHaveValue('More detail in Page Speed');
  await menu('help-shortcuts');
  await expect(sheet).toHaveCount(0);
  await press('chrome', 'K', ['mod']);
  await page.getByTestId('command-palette-input').fill('send feedback');
  await page.getByTestId('command-palette-input').press('Enter');
  await expect(message).toBeFocused();
  await expect(page.getByTestId('shortcuts-view')).toHaveCount(0);
  await sheet.getByText('Feature request', { exact: true }).click();
  await expect(sheet.getByRole('textbox', { name: 'What would you like to do?' })).toHaveValue('More detail in Page Speed');
  await sheet.getByRole('button', { name: 'Review draft' }).click();
  await expect(sheet.getByLabel('Issue title')).toHaveValue('[Feature] More detail in Page Speed');
  await expect(sheet.getByTestId('feedback-body')).toHaveText('More detail in Page Speed');
  try {
    await page.setViewportSize({ width: NARROW_WINDOW.width, height: 700 });
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(NARROW_WINDOW.width);
    expect(await sidewaysScroll(sheet)).toBe(0);
    expect(await cutText(sheet)).toEqual([]);
    await sheet.getByText('Edit feedback').click();
    // Where it goes is stated before the first field, in view.
    await expect(sheet.getByText('This becomes a public issue on GitHub.')).toBeInViewport();
    expect(await sidewaysScroll(sheet)).toBe(0);
    expect(await cutText(sheet)).toEqual([]);
  } finally {
    await page.setViewportSize(before);
  }
  await sheet.getByText('Discard draft').click();
  await sheet.getByText('Discard', { exact: true }).click();
  await expect(message).toHaveValue('');
  await page.getByTestId('feedback-view-close').click();
});

test('feedback-review-before-open', async () => {
  await chromeCaughtUp();
  await stubOpenExternal();
  try {
    await menu('help-report-issue');
    const sheet = page.getByTestId('feedback-view');
    const message = sheet.getByRole('textbox', { name: 'What went wrong?' });
    await expect(message).toBeFocused();
    await message.fill('Links disappear after reload');
    await sheet.getByRole('button', { name: 'Add steps' }).click();
    const steps = sheet.getByRole('textbox', { name: 'Steps to reproduce' });
    await steps.fill('Start over');
    await steps.clear();
    await expect(steps).toBeFocused({ timeout: 1500 });
    await steps.fill('Open Links, then reload the page.');
    await sheet.getByRole('switch', { name: 'Include app details' }).click();
    await message.press('ControlOrMeta+Enter');
    const title = sheet.getByLabel('Issue title');
    await expect(title).toHaveValue('[Bug] Links disappear after reload');
    const body = sheet.getByTestId('feedback-body');
    await expect(body).toContainText('### Steps to reproduce');
    await expect(body).toContainText('Open Links, then reload the page.');
    await expect(body).toContainText('Frost ');
    await title.fill('The link list is blank & empty');
    expect(await openedExternally()).toEqual([]);
    await sheet.getByRole('button', { name: 'Open in GitHub' }).click();
    await expect.poll(async () => (await openedExternally()).length).toBe(1);
    const opened = new URL((await openedExternally())[0]!);
    expect(opened.origin + opened.pathname).toBe(HELP_URLS.issue);
    expect([...opened.searchParams]).toEqual([['title', await title.inputValue()], ['body', await body.textContent()]]);
    await expect(sheet.getByRole('status')).toContainText('Nothing has been posted');
    await sheet.getByText('Edit feedback').click();
    await expect(message).toHaveValue('Links disappear after reload');
    await sheet.getByText('Discard draft').click();
    await sheet.getByText('Discard', { exact: true }).click();
    await page.getByTestId('feedback-view-close').click();
  } finally {
    await restoreOpenExternal();
  }
});

// specs/feedback.feature.md: exercise actual PNG processing, with the clipboard and browser stubbed.
test('feedback-clipboard-and-length', async () => {
  await chromeCaughtUp();
  await stubOpenExternal();
  await app.evaluate(({ clipboard }) => {
    const { write, writeText } = clipboard;
    const copies: string[] = [];
    Object.assign(globalThis, { feedbackCopies: copies, restoreCopies: () => Object.assign(clipboard, { write, writeText }) });
    clipboard.writeText = async (text) => { copies.push(text); };
    clipboard.write = async (items) => { copies.push(items[0]!.types.join(',')); };
  });
  const copies = () => app.evaluate(() => (globalThis as unknown as { feedbackCopies: string[] }).feedbackCopies);
  try {
    await menu('help-feedback');
    const sheet = page.getByTestId('feedback-view');
    const message = sheet.locator('#feedback-message');
    const picker = sheet.locator('input[type=file]');
    await message.fill('A screenshot of the problem');
    await picker.setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('bad png') });
    await expect(sheet.getByRole('alert')).toBeVisible();
    const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1]!);
    await picker.setInputFiles({ name: 'secret-file.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await expect(sheet.getByRole('img')).toBeVisible();
    await sheet.getByText('Remove', { exact: true }).click();
    await expect(sheet.getByRole('img')).toHaveCount(0);
    await message.evaluate((el, png) => {
      const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
      const clipboardData = new DataTransfer();
      clipboardData.items.add(new File([bytes], 'private.png', { type: 'image/png' }));
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    }, png);
    await expect(sheet.getByRole('img')).toBeVisible();
    await sheet.getByText('Review draft').click();
    await expect(sheet.getByText(/copy the screenshot for you/)).toBeVisible();
    expect(await copies()).toEqual([]);
    await sheet.getByText('Open in GitHub').click();
    await expect(sheet.getByRole('status')).toContainText('Paste the copied screenshot');
    expect(await copies()).toEqual(['image/png']);
    const opened = new URL((await openedExternally())[0]!);
    expect(opened.searchParams.get('body')).toBe('A screenshot of the problem');
    expect([...opened.searchParams.keys()]).toEqual(['title', 'body']);
    await sheet.getByText('Edit feedback').click();
    const long = '雪'.repeat(1000);
    await message.fill(long);
    await sheet.getByText('Review draft').click();
    await expect(sheet.getByText(/too long for a link/)).toBeVisible();
    await sheet.getByText('Open in GitHub').click();
    await expect(sheet.getByRole('status')).toContainText('Paste the copied body');
    expect(await copies()).toEqual(['image/png', long]);
    expect(new URL((await openedExternally())[1]!).searchParams.has('body')).toBe(false);
    await sheet.getByText('Copy screenshot').click();
    await expect(sheet.getByRole('status')).toContainText('Screenshot copied');
    expect(await copies()).toEqual(['image/png', long, 'image/png']);
    await sheet.getByText('Edit feedback').click();
    await sheet.getByText('Discard draft').click();
    await sheet.getByText('Discard', { exact: true }).click();
    await page.getByTestId('feedback-view-close').click();
  } finally {
    await app.evaluate(() => { (globalThis as unknown as { restoreCopies: () => void }).restoreCopies(); });
    await restoreOpenExternal();
  }
});

test('whats-new-changelog', async () => {
  await chromeCaughtUp();
  await press('chrome', 'K', ['mod']);
  const input = page.getByTestId('command-palette-input');
  await input.fill('changelog');
  await expect(page.locator('[data-testid="command-palette-option"][aria-selected="true"]')).toHaveAttribute('data-action', 'help.whats-new');
  await input.press('Enter');

  const sheet = page.getByTestId('whats-new-view');
  const latest = sheet.getByRole('article').getByRole('list');
  const earlier = sheet.locator('details').first();
  const summary = earlier.locator('summary');
  await expect(latest).toBeVisible();
  await expect(summary).toBeVisible();
  await expect(earlier.locator('ul')).toBeHidden();
  await summary.press('Enter');
  await expect(earlier.locator('ul')).toBeVisible();
  await expect(latest).toBeVisible();
  await summary.press('Space');
  await expect(earlier.locator('ul')).toBeHidden();
  await summary.click();
  await expect(earlier.locator('ul')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await menu('help-whats-new');
  await expect(summary).toBeVisible();
  await expect(earlier.locator('ul')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
});

test('whats-new-after-version-change', async () => {
  const version = (JSON.parse(readFileSync(path.join(APP_DIR, 'package.json'), 'utf8')) as { version: string }).version;
  const notes = JSON.parse(readFileSync(path.join(APP_DIR, 'release-notes.json'), 'utf8')) as ReleaseNotes;
  const current = notes.releases.find((release) => release.version === version)!;
  expect(current).toBeDefined();
  const profile = await mkdtemp(path.join(tmpdir(), 'frost-e2e-whats-new-'));
  const stored = () => {
    const db = new DatabaseSync(path.join(profile, DB_FILE_NAME), { readOnly: true, timeout: 5_000 });
    try {
      return (db.prepare('SELECT value FROM app_settings WHERE key = ?').get(WHATS_NEW_SEEN_SETTING_KEY)?.['value'] as string | undefined) ?? null;
    } finally {
      db.close();
    }
  };
  const whatsNew = () => page.getByTestId('whats-new-view');
  const [mainApp, mainPage] = [app, page];
  try {
    // A first run records the version and shows nothing.
    ({ app, page } = await launchApp([], { userDataDir: profile }));
    await page.waitForLoadState('domcontentloaded');
    await expect.poll(stored).toBe(version);
    await chromeCaughtUp();
    await expect(whatsNew()).toHaveCount(0);
    await closeApp(app);

    // The version changed since What's New was last shown: the next launch shows it once.
    const db = new DatabaseSync(path.join(profile, DB_FILE_NAME), { timeout: 5_000 });
    db.prepare('UPDATE app_settings SET value = ? WHERE key = ?').run('0.0.0-earlier', WHATS_NEW_SEEN_SETTING_KEY);
    db.close();
    ({ app, page } = await launchApp([], { userDataDir: profile }));
    await page.waitForLoadState('domcontentloaded');
    await expect(whatsNew()).toBeVisible();
    await expect(page.getByTestId('whats-new-version')).toContainText(version);
    const release = page.locator(`[data-testid="whats-new-release"][data-version="${version}"]`);
    await expect(release).toContainText(current.title);
    const first = current.items[0]!;
    await expect(release).toContainText(typeof first === 'string' ? first : `${first.lead} ${first.text}`);
    await expect.poll(stored).toBe(version);
    await page.getByTestId('whats-new-view-close').click();
    await expect(whatsNew()).toHaveCount(0);
    // Help › What's New shows it again on request.
    await menu('help-whats-new');
    await expect(whatsNew()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(whatsNew()).toHaveCount(0);
    await closeApp(app);

    // The launch after: nothing (the version was recorded).
    ({ app, page } = await launchApp([], { userDataDir: profile }));
    await page.waitForLoadState('domcontentloaded');
    await chromeCaughtUp();
    await go(`${site.origin}/h/after`);
    await contentsIdAt(`${site.origin}/h/after`);
    await expect(whatsNew()).toHaveCount(0);
    expect(stored()).toBe(version);
  } finally {
    await closeApp(app);
    [app, page] = [mainApp, mainPage];
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  }
});

// specs/help.feature.md and specs/feedback.feature.md
async function compactHelp(item: 'shortcuts' | 'feedback', check: () => Promise<void>): Promise<void> {
  const before = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const opened = (await page.getByTestId('seo-sidebar').getAttribute('data-open')) === 'true';
  try {
    if (!opened) await page.getByTestId('seo-toggle').click();
    await page.setViewportSize({ width: NARROW_WINDOW.width, height: 540 });
    // A new empty tab can replace another empty tab between these tests.
    // Wait for the chrome to receive the new tab before opening its sheet.
    await chromeCaughtUp();
    await menu('help-' + item);
    await expect(page.getByTestId(item + '-view')).toBeVisible();
    await check();
  } finally {
    await page.keyboard.press('Escape');
    await page.setViewportSize(before);
    if (!opened) await page.getByTestId('seo-toggle').click();
  }
}

test('shortcuts-compact-header', async () => {
  await compactHelp('shortcuts', async () => {
    const field = page.getByTestId('shortcuts-find');
    const title = page.locator('#shortcuts-view-title');
    expect(await title.evaluate((el) => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight))).toBeLessThan(1.1);
    expect((await field.boundingBox())!.width).toBeGreaterThan(170);
    const list = page.getByRole('region', { name: 'Shortcut list' });
    await field.press('Tab');
    await page.keyboard.press('Tab');
    await expect(list).toBeFocused();
    await page.keyboard.press('End');
    await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await field.fill('zoom');
    await expect(page.getByTestId('shortcut')).toHaveCount(3);
  });
});

// specs/feedback.feature.md (feedback-compact-writing)
test('feedback-compact-writing', async () => {
  await compactHelp('feedback', async () => {
    const sheet = page.getByTestId('feedback-view');
    const message = sheet.locator('#feedback-message');
    await expect(message).toBeFocused();
    await expect(sheet.locator('#feedback-public')).toBeInViewport({ ratio: 1 });
    await expect(sheet.locator('.feedback-type small')).toHaveCount(3);
    for (const hint of await sheet.locator('.feedback-type small').all()) await expect(hint).toBeInViewport({ ratio: 1 });
    await expect(message).toBeInViewport({ ratio: 1, timeout: 2_000 });
    const emptyHeight = await message.evaluate((el) => {
      const css = getComputedStyle(el);
      const room = el.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
      return { height: el.clientHeight, lines: room / parseFloat(css.lineHeight) };
    });
    expect(emptyHeight.lines).toBeGreaterThanOrEqual(3);
    const draft = 'The page title disappeared.\n'.repeat(6);
    await message.fill(draft);
    expect(await message.evaluate((el) => el.clientHeight)).toBeGreaterThan(emptyHeight.height);
    await sheet.getByRole('radio').first().press('ArrowDown');
    await expect(sheet.getByRole('radio').nth(1)).toBeChecked();
    await expect(message).toHaveValue(draft);
    await message.fill('');
    expect(await cutText(sheet)).toEqual([]);
  });
});
