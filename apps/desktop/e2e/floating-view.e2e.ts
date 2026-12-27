// Specs: specs/floating-view.spec.ts (FLOATING_GEOMETRY, FLOATING_VIEW_URL), specs/permissions.spec.ts (PROMPT_ARMING_DELAY_MS)
// Acceptance: specs/floating-view.feature.md (End to end)
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { HISTORY_MENU_ID, POLISH_MENU_IDS } from '@app/specs/browser-polish.spec';
import { COMMAND_PALETTE_MENU_ID } from '@app/specs/command-palette.spec';
import { FLOATING_GEOMETRY } from '@app/specs/floating-view.spec';
import { IPC_CHANNEL } from '@app/specs/ipc-transport.spec';
import { PROMPT_ARMING_DELAY_MS } from '@app/specs/permissions.spec';
import { NARROW_WINDOW } from '@app/specs/workspace-layout.spec';
import { floatingHelpers } from './floating-helpers';
import { closeApp, launchApp } from './harness';
import { chromeHelpers, themeColourTransitions } from './helpers';

/**
 * `/hostile`: a page that covers itself with a fixed element at the top z-index, opens a modal `<dialog>` in the top
 * layer and takes focus every 50 ms, logging every pointer event it sees. `/typing`: a field that has the focus.
 * `/words`: "tea" 60 times. `/corner`: a page that can't scroll with "tea" in its top right corner, in a component's
 * heading, and "cocoa" far down a small scroller there. `/field`: a text area three times as high as the page, with "tea"
 * at the right end of its first line and "cocoa" at that of its 60th. `/late`: a page of tea whose load, and so its audit,
 * ends once `finishLoad` is called. Anything else a plain page.
 */
async function startSite() {
  let held: (() => void)[] = [];
  let holds = false;
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://x');
    if (pathname === '/late.png') {
      const end = () => void response.writeHead(404).end();
      return holds ? void held.push(end) : end();
    }
    const body =
      pathname === '/hostile'
        ? `<title>Hostile</title><style>#all{position:fixed;inset:0;z-index:2147483647;background:#f0f}dialog{inset:0;margin:0;width:100vw;height:100vh;max-width:none;max-height:none;background:#0ff}</style>
           <input id="field"><div id="all"></div><dialog id="top">Click here</dialog><script>
           window.seen = []; for (const type of ['pointerdown','pointermove','click']) addEventListener(type, (event) => seen.push(type), true);
           document.getElementById('top').showModal(); setInterval(() => { window.focus(); document.getElementById('field').focus(); }, 50);</script>`
        : pathname === '/typing'
          ? '<title>Typing</title><input id="field" autofocus>'
          : pathname === '/words'
            ? `<title>Words</title>${'<p>A pot of tea for everyone at the long table by the window.</p>'.repeat(60)}`
            : pathname === '/corner'
              ? `<title>Corner</title><style>html,body{margin:0;height:100%;overflow:hidden}#here{position:fixed;top:16px;right:40px}#box{position:fixed;top:60px;right:40px;width:200px;height:70px;overflow:auto}#deep{margin:900px 0}</style>
                 <x-heading id="here"><span>A pot of tea</span></x-heading><div id="box"><p id="deep">Hot cocoa</p></div><script>
                 document.getElementById('here').attachShadow({ mode: 'open' }).innerHTML = '<h2><slot></slot></h2>';</script>`
              : pathname === '/field'
                ? `<title>Field</title><style>body{margin:0}textarea{display:block;box-sizing:border-box;width:100%;height:300vh;padding:0;border:0;font:16px/20px monospace;text-align:right}</style><textarea>${Array.from({ length: 70 }, (_, line) => (line === 0 ? 'tea' : line === 59 ? 'cocoa' : '-')).join('\n')}</textarea>`
                : pathname === '/late'
                  ? '<title>Late</title><p>A pot of tea, and <a href="/tea">more tea</a>.</p><img src="/late.png" alt="">'
                  : `<title>Plain ${pathname}</title><p>plain</p>`;
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<!doctype html><html lang="en">${body}</html>`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    holdLoad: () => void (holds = true),
    finishLoad: () => {
      holds = false;
      for (const end of held) end();
      held = [];
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

let app: ElectronApplication;
let page: Page;
let site: Awaited<ReturnType<typeof startSite>>;
const { go, contentsIdAt, menu, press, run, runInFrame, closeAllTabs, address, activeTab } = chromeHelpers(
  () => app,
  () => page,
);
const { floating, floatingPlace, request, noRequest, answer, findBar } = floatingHelpers(() => app);

const ASK = 'Notification.requestPermission()';
/** Loads `path` (a fresh site per test: decisions last the app session); answers its WebContents id. */
async function open(path: string): Promise<number> {
  await go(`${site.origin}${path}`);
  const id = await contentsIdAt(`${site.origin}${path}`);
  await expect.poll(() => run(id, 'document.readyState')).toBe('complete');
  return id;
}
const isFocused = (id: number) => app.evaluate(({ webContents }, id) => webContents.fromId(id)!.isFocused(), id);
const focus = (id: number) => app.evaluate(({ webContents }, id) => webContents.fromId(id)!.focus(), id);
/** The WebContents id of one of frost's own pages: the chrome, the floating view. */
const idOf = (own: Page) => app.evaluate(({ webContents }, url) => webContents.getAllWebContents().find((one) => one.getURL() === url)!.id, own.url());
const state = (promise: Promise<unknown>) => Promise.race([promise, new Promise((resolve) => setTimeout(resolve, 300, 'pending'))]);

test.beforeAll(async () => {
  ({ app, page } = await launchApp());
  await page.waitForLoadState('domcontentloaded');
});
test.afterAll(async () => closeApp(app));
test.beforeEach(async () => {
  site = await startSite();
  await closeAllTabs();
});
test.afterEach(async () => site.close());

test('request-over-a-hostile-page', async () => {
  const id = await open('/hostile');
  const asked = runInFrame(id, ASK);
  const view = await request();
  const place = (await floatingPlace())!;
  // Above the page's view, whatever is in that page's top layer, and over the tab strip, where no page can draw.
  expect(place.onTop).toBe(true);
  expect(place.y).toBe(FLOATING_GEOMETRY.cardTop);
  const bar = (await page.locator('.chrome-row .address').boundingBox())!;
  expect(Math.abs(place.x - bar.x)).toBeLessThanOrEqual(1);
  // What is painted is the view, edge to edge: nothing beside the card takes a click meant for the page.
  // (Once the first card's font is there: it can change the height, and the view follows.)
  await expect(async () => {
    const place = (await floatingPlace())!;
    const painted = await view.locator('.floating').evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x, y, width, height, view: [innerWidth, innerHeight], scrolls: el.scrollHeight - el.clientHeight };
    });
    // (Within the pixel a fractional display scale rounds away.)
    expect([painted.x, painted.y, painted.scrolls]).toEqual([0, 0, 0]);
    for (const [css, dip] of [[painted.width, place.width], [painted.height, place.height], [painted.view[0]!, place.width], [painted.view[1]!, place.height]] as const) expect(Math.abs(css - dip)).toBeLessThanOrEqual(1);
  }).toPass();
  await run(id, 'window.seen.length = 0');
  await answer('allow');
  await expect(asked).resolves.toBe('granted');
  // The page saw nothing of the pointer over the card, nor of the press.
  expect(await run(id, 'window.seen')).toEqual([]);
  await expect.poll(floatingPlace).toBeNull();
});

test('early-allow-is-refused', async () => {
  const id = await open('/plain');
  const asked = run(id, ASK);
  const view = await request();
  const box = (await view.getByTestId('permission-allow').boundingBox())!;
  const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
  await view.mouse.click(...at);
  // The early press does nothing, and starts the wait again.
  expect(await state(asked)).toBe('pending');
  await expect(view.getByTestId('permission-allow')).toHaveAttribute('aria-disabled', 'true');
  await expect(view.getByTestId('permission-prompt')).toHaveAttribute('data-armed', 'true', { timeout: PROMPT_ARMING_DELAY_MS + 3_000 });
  await view.mouse.click(...at);
  await expect(asked).resolves.toBe('granted');
  await noRequest();
});

test('allow-refused-after-the-view-moves', async () => {
  const id = await open('/plain');
  const asked = run(id, ASK);
  const view = await request();
  const allow = view.getByTestId('permission-allow');
  await allow.hover();
  await view.waitForTimeout(PROMPT_ARMING_DELAY_MS + 200);
  await expect(view.getByTestId('permission-prompt')).toHaveAttribute('data-armed', 'true');
  const box = (await allow.boundingBox())!;
  // The window moves and the press comes in the same tick: the card can't know, main does.
  await app.evaluate(
    ({ BrowserWindow, webContents }, { url, x, y }) => {
      const contents = webContents.getAllWebContents().find((one) => one.getURL() === url)!;
      BrowserWindow.getAllWindows()[0]!.emit('move');
      contents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
      contents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
    },
    { url: view.url(), x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) },
  );
  expect(await state(asked)).toBe('pending');
  await expect(view.getByTestId('permission-prompt')).toBeVisible();
  // It stands still again: it counts.
  await answer('allow');
  await expect(asked).resolves.toBe('granted');
});

test('floating-view-calls-nothing-else', async () => {
  const id = await open('/plain');
  const asked = run(id, ASK);
  const view = await request();
  const call = (from: Page, path: string, input: unknown, type = 'mutation') =>
    from.evaluate(
      async ({ path, input, type }) => {
        const { frostIpc } = globalThis as unknown as { frostIpc: { invoke(envelope: unknown): Promise<unknown> } };
        try {
          return JSON.stringify(await frostIpc.invoke({ type, path, input }));
        } catch (error) {
          return `threw ${String(error)}`;
        }
      },
      { path, input, type },
    );
  /** The view's own frame asks main's handler directly: what a view whose bridge was got round would hear. */
  const refusedByMain = (path: string, input: unknown, type: string) =>
    app.evaluate(
      async ({ ipcMain, webContents }, { url, channel, envelope }) => {
        const sender = webContents.getAllWebContents().find((one) => one.getURL() === url)!;
        const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, (event: unknown, envelope: unknown) => Promise<unknown>> })._invokeHandlers;
        return JSON.stringify(await handlers.get(channel)!({ sender, senderFrame: sender.mainFrame }, envelope));
      },
      { url: view.url(), channel: IPC_CHANNEL, envelope: { type, path, input } },
    );
  // The same way in, its own procedures answer.
  expect(await refusedByMain('floating.watch', { sinceVersion: 0 }, 'query')).toContain('"result"');
  for (const [path, input, type] of [
    ['browser.newTab', undefined, 'mutation'],
    ['browser.navigate', { input: `${site.origin}/other` }, 'mutation'],
    ['browser.watch', { sinceVersion: 0 }, 'query'],
    ['browser.enterFloating', { at: 'start' }, 'mutation'],
    ['browser.setPageBounds', { x: 0, y: 0, width: 1, height: 1 }, 'mutation'],
    ['settings.get', undefined, 'query'],
    ['ping', undefined, 'query'],
  ] as const) {
    // Its own bridge doesn't send it…
    expect(await call(view, path, input, type), path).toMatch(/FORBIDDEN|threw/);
    // …and main would refuse it if it did: the same call from its page's own frame, past the bridge.
    expect(await refusedByMain(path, input, type), path).toContain('FORBIDDEN');
  }
  await expect(activeTab()).toHaveAttribute('title', 'Plain /plain');
  // And the chrome can't answer the request, for all it could learn of it.
  const promptId = await page.evaluate(async () => {
    const { frostIpc } = globalThis as unknown as { frostIpc: { invoke(envelope: unknown): Promise<unknown> } };
    return JSON.stringify(await frostIpc.invoke({ type: 'query', path: 'browser.watch', input: { sinceVersion: 0 } })).match(/"permissionPrompt":\{"id":"([^"]+)"/)?.[1];
  });
  expect(promptId).toBeTruthy();
  expect(await call(page, 'floating.answerPermission', { promptId, decision: 'block', placement: 0 })).toContain('FORBIDDEN');
  expect(await state(asked)).toBe('pending');
  await answer('dismiss');
  await expect(asked).resolves.toBe('denied');

  // Its page leads nowhere, and opens nothing. (Asked and seen from main: Playwright waits for ever for a refused navigation.)
  const left = await app.evaluate(async ({ BrowserWindow, webContents }, url) => {
    const contents = webContents.getAllWebContents().find((one) => one.getURL() === url)!;
    const before = [webContents.getAllWebContents().length, BrowserWindow.getAllWindows().length];
    await contents.executeJavaScript(`window.stays = true; window.open('https://example.com/'); location.href = 'app://app/index.html'; 0`, true);
    await new Promise((resolve) => setTimeout(resolve, 500));
    const after = [webContents.getAllWebContents().length, BrowserWindow.getAllWindows().length];
    const seen = { url: contents.getURL(), stays: (await contents.executeJavaScript('window.stays === true')) as boolean, opened: after.map((count, i) => count - before[i]!) };
    contents.close();
    return seen;
  }, view.url());
  expect(left).toEqual({ url: view.url(), stays: true, opened: [0, 0] });
});

test('request-leaves-the-typing-alone', async () => {
  const id = await open('/typing');
  await focus(id);
  await expect.poll(() => isFocused(id)).toBe(true);
  await press(id, 'a');
  const asked = run(id, ASK);
  await request();
  expect(await isFocused(id)).toBe(true);
  await expect(page.getByTestId('permission-announcement')).toContainText('wants to show notifications');
  await app.evaluate(({ webContents }, id) => webContents.fromId(id)!.sendInputEvent({ type: 'char', keyCode: 'b' }), id);
  await expect.poll(() => run(id, 'document.getElementById("field").value')).toBe('b');
  await answer('block');
  await expect(asked).resolves.toBe('denied');
  await noRequest();
});

test('keyboard-reaches-the-request', async () => {
  const id = await open('/plain');
  const asked = run(id, ASK);
  const view = await request();
  await menu('focus-address-bar');
  await expect(address()).toBeFocused();
  const cardFocused = () => view.getByTestId('permission-prompt').evaluate((el) => document.activeElement === el && document.hasFocus());
  // The address bar's own audit result may come first.
  for (let i = 0; i < 3 && !(await cardFocused()); i++) {
    await page.keyboard.press('Tab');
    await page.waitForTimeout(200);
  }
  expect(await cardFocused()).toBe(true);
  // Shift+Tab goes back to the address bar; and in again.
  await view.keyboard.press('Shift+Tab');
  await expect(address()).toBeFocused();
  for (let i = 0; i < 3 && !(await cardFocused()); i++) {
    await page.keyboard.press('Tab');
    await page.waitForTimeout(200);
  }
  await view.keyboard.press('Tab');
  await expect(view.getByTestId('permission-allow')).toBeFocused();
  // Too early: refused. The focus stays on it.
  await view.keyboard.press('Enter');
  expect(await state(asked)).toBe('pending');
  await expect(view.getByTestId('permission-allow')).toBeFocused();
  await expect(view.getByTestId('permission-prompt')).toHaveAttribute('data-armed', 'true');
  await view.keyboard.press('Enter');
  await expect(asked).resolves.toBe('granted');
  // Focus goes back where it came from.
  await expect(address()).toBeFocused();
});

test('floating-fits-the-narrow-window', async () => {
  const before = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const sidebar = page.getByTestId('seo-sidebar');
  const wasOpen = (await sidebar.getAttribute('data-open')) === 'true';
  try {
    const id = await open('/words');
    await page.setViewportSize({ width: NARROW_WINDOW.width, height: 480 });
    if (!wasOpen) await page.getByTestId('seo-toggle').click();
    if ((await page.getByTestId('agent-panel').count()) === 0) await page.getByTestId('agent-toggle').click();
    await press('chrome', 'F', ['mod']);
    let view = await findBar();
    await view.getByTestId('find-input').fill('tea');
    await expect(view.getByTestId('find-count')).toHaveText('1 of 60');
    await expect(view.getByTestId('find-match').first()).toBeVisible();
    const inside = async () => {
      const place = (await floatingPlace())!;
      expect(place.x).toBeGreaterThanOrEqual(0);
      expect(place.x + place.width).toBeLessThanOrEqual(NARROW_WINDOW.width);
      expect(place.width).toBeGreaterThanOrEqual(FLOATING_GEOMETRY.minWidth);
      return view.locator('.floating').evaluate((el) => el.scrollWidth - el.clientWidth);
    };
    expect(await inside()).toBe(0);
    // The last sentence can be scrolled to and pressed, under the field that stays.
    await view.getByTestId('find-match').last().click();
    await expect(view.getByTestId('find-count')).toHaveText('50 of 60');
    await expect(view.getByTestId('find-input')).toBeInViewport();

    // A request, asked under the field.
    const asked = run(id, ASK);
    view = await request();
    expect(await inside()).toBe(0);
    await expect(view.getByTestId('find-match')).toHaveCount(0);
    await view.getByTestId('permission-block').click();
    await expect(asked).resolves.toBe('denied');
    await expect(view.getByTestId('find-match').first()).toBeVisible();
    await view.getByTestId('find-close').click();
    await expect.poll(floatingPlace).toBeNull();
  } finally {
    await page.setViewportSize(before);
    if ((await page.getByTestId('agent-panel').count()) > 0) await page.getByTestId('agent-toggle').click();
    if (!wasOpen && (await sidebar.getAttribute('data-open')) === 'true') await page.getByTestId('seo-toggle').click();
  }
});

test('held-escape-answers-one-request', async () => {
  const id = await open('/plain');
  const first = run(id, ASK);
  const view = await request();
  const second = run(id, "new Promise((resolve) => navigator.geolocation.getCurrentPosition(() => resolve('granted'), (error) => resolve(error.code === 1 ? 'denied' : 'other')))");
  await view.getByTestId('permission-prompt').focus();
  await view.keyboard.down('Escape');
  await expect(first).resolves.toBe('denied');
  // The next request is drawn, with the key still down: its repeats don't answer it.
  await expect(view.getByTestId('permission-prompt')).toHaveAttribute('data-permission', 'geolocation');
  await expect.poll(floatingPlace).not.toBeNull();
  for (let repeat = 0; repeat < 5; repeat += 1) await view.keyboard.down('Escape');
  await view.keyboard.up('Escape');
  await expect(view.getByTestId('permission-prompt')).toHaveAttribute('data-armed', 'true');
  expect(await state(second)).toBe('pending');
  await view.getByTestId('permission-prompt').focus();
  await view.keyboard.press('Escape');
  await expect(second).resolves.toBe('denied');
  await expect.poll(floatingPlace).toBeNull();
});

// specs/margin.feature.md, App Settings
test('theme-colours-change-together in the Floating View', async () => {
  const id = await open('/words');
  await focus(id);
  await press(id, 'F', ['mod']);
  const view = await findBar();
  await view.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  await expect(view.locator('html')).toHaveAttribute('data-theme', 'light');
  try {
    expect(await themeColourTransitions(view, 'dark', () => view.emulateMedia({ colorScheme: 'dark' }))).toEqual([]);
    await expect(view.getByTestId('find-input')).toBeFocused();
  } finally {
    await view.emulateMedia({ colorScheme: null, reducedMotion: null });
    await view.getByTestId('find-input').press('Escape');
  }
});

test('find-has-the-focus-again-after-the-palette', async () => {
  const id = await open('/words');
  await focus(id);
  await press(id, 'F', ['mod']);
  const view = await findBar();
  const viewId = () => app.evaluate(({ webContents }, url) => webContents.getAllWebContents().find((one) => one.getURL() === url)!.id, view.url());
  await expect.poll(async () => isFocused(await viewId())).toBe(true);
  await expect(view.getByTestId('find-input')).toBeFocused();
  let typed = '';
  for (const [name, cover, letter] of [
    ['the palette', async () => press(await viewId(), 'K', ['mod']), 't'],
    ['History', () => menu(HISTORY_MENU_ID), 'e'],
    ['a Help sheet', () => menu('help-shortcuts'), 'a'],
  ] as const) {
    await cover();
    await expect.poll(floatingPlace, name).toBeNull();
    await expect.poll(() => isFocused(id), name).toBe(false);
    await page.keyboard.press('Escape');
    await expect.poll(floatingPlace, name).not.toBeNull();
    await expect.poll(async () => isFocused(await viewId()), name).toBe(true);
    // What is typed next goes on in Find's field.
    await app.evaluate(({ webContents }, keyCode) => {
      for (const type of ['keyDown', 'char', 'keyUp'] as const) webContents.getFocusedWebContents()!.sendInputEvent({ type, keyCode });
    }, letter);
    typed += letter;
    await expect(view.getByTestId('find-input'), name).toHaveValue(typed);
  }
  // And closing it still goes to the page, where it all began.
  await view.getByTestId('find-input').press('Escape');
  await expect.poll(() => isFocused(id)).toBe(true);
});

/** Opens `name` from the palette. */
const fromPalette = async (name: string) => {
  await menu(COMMAND_PALETTE_MENU_ID);
  const field = page.getByTestId('command-palette-input');
  await expect(field).toBeFocused();
  await field.fill(name);
  await page.getByRole('option').filter({ hasText: name }).first().click();
  await expect(field, name).toHaveCount(0);
};
const sheet = () => page.locator('.page-column > section');
/** Find is asked for over `sheet()`, with the palette over that, or in `every` way: it stays as it is, focus and what was typed too, and Find stays shut. */
const findStaysShut = async (name: string, every = false) => {
  const was = await sheet().evaluate((el) => {
    document.activeElement!.setAttribute('data-was-focused', '');
    // (A section still loading can add a field of its own later.)
    const fields = [...el.querySelectorAll<HTMLInputElement>('input, textarea, select')];
    for (const field of fields) field.setAttribute('data-was', field.value);
    return fields.length;
  });
  const status = page.getByTestId('command-palette-status');
  const ways: [string, () => Promise<void>][] = [
    [
      'the palette over it, and the shortcut',
      async () => {
        await menu(COMMAND_PALETTE_MENU_ID);
        await expect(page.getByTestId('command-palette-input')).toBeFocused();
        await press('chrome', 'F', ['mod']);
      },
    ],
    ['the shortcut', () => press('chrome', 'F', ['mod'])],
    ['the menu', () => menu(POLISH_MENU_IDS.find)],
    ['the palette\u2019s own action', () => fromPalette('Find in page')],
  ];
  for (const [way, ask] of every ? ways : ways.slice(0, 1)) {
    const what = `${name}: ${way}`;
    // (What was said last time has gone.)
    await expect(status, what).toHaveText('');
    await ask();
    await expect(status, what).toHaveText(/^Find works on the page\. Close .+ first\.$/);
    await expect(page.getByTestId('command-palette'), what).toHaveCount(0);
    await expect(sheet(), what).toBeVisible();
    expect(await page.evaluate(() => document.activeElement?.hasAttribute('data-was-focused')), what).toBe(true);
    // The very same fields, with the same in them.
    const kept = await sheet().evaluate((el) => [...el.querySelectorAll<HTMLInputElement>('[data-was]')].filter((field) => field.value === field.getAttribute('data-was')).length);
    expect(kept, what).toBe(was);
    expect(await floatingPlace(), what).toBeNull();
  }
  await page.evaluate(() => document.querySelector('[data-was-focused]')?.removeAttribute('data-was-focused'));
};

test('find-takes-the-place-of-the-palette-only', async () => {
  const id = await open('/words');
  await focus(id);
  const overPage = async () => {
    await menu(COMMAND_PALETTE_MENU_ID);
    await expect(page.getByTestId('command-palette-input')).toBeFocused();
  };
  const ways = [async () => (await overPage(), await press('chrome', 'F', ['mod'])), async () => (await overPage(), await menu(POLISH_MENU_IDS.find)), () => fromPalette('Find in page')];
  for (const ask of ways) {
    await ask();
    const view = await findBar();
    await expect(page.getByTestId('command-palette')).toHaveCount(0);
    await expect.poll(() => app.evaluate(({ webContents }, url) => webContents.getAllWebContents().find((one) => one.getURL() === url)!.isFocused(), view.url())).toBe(true);
    await view.getByTestId('find-input').press('Escape');
    await expect.poll(floatingPlace).toBeNull();
    await expect.poll(() => isFocused(id)).toBe(true);
  }
  // Opened from a control of the chrome's, by the shortcut or by Overview's own button: Esc gives that its focus back, whatever
  // the palette before it was opened from.
  const sidebar = page.getByTestId('seo-sidebar');
  const wasOpen = (await sidebar.getAttribute('data-open')) === 'true';
  const shows = async () => (await sidebar.getAttribute('data-open')) === 'true' && (await page.getByTestId('seo-panel').getAttribute('data-panel')) === 'overview';
  if (!(await shows())) await page.locator('[data-testid="seo-rail-item"][data-panel="overview"]').click();
  const quick = page.getByRole('button', { name: 'Quick open' });
  const chromeFocused = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.isFocused());
  for (const [name, control, open] of [
    ['the Address Bar', address(), async () => (await focus(id), await menu('focus-address-bar'), await expect(address()).toBeFocused(), await press('chrome', 'K', ['mod']))],
    // (A real press gives the chrome the focus; Playwright's doesn't.)
    ['Quick open', quick, async () => (await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.focus()), await quick.click())],
  ] as const)
    for (const find of [async () => press('chrome', 'F', ['mod']), async () => (await page.getByTestId('command-palette-input').fill('Find in page'), await page.keyboard.press('Enter'))]) {
      // The last palette was opened from the page.
      await focus(id);
      await press(id, 'K', ['mod']);
      await expect(page.getByTestId('command-palette-input')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect.poll(() => isFocused(id)).toBe(true);
      await open();
      await expect(page.getByTestId('command-palette-input'), name).toBeFocused();
      await find();
      const view = await findBar();
      await expect.poll(chromeFocused, name).toBe(false);
      await view.getByTestId('find-input').press('Escape');
      await expect.poll(floatingPlace, name).toBeNull();
      await expect.poll(chromeFocused, name).toBe(true);
      await expect(control, name).toBeFocused();
    }
  if (!wasOpen) await page.getByTestId('seo-toggle').click();
});

test('find-left-for-the-chrome-stays-left', async () => {
  const id = await open('/words');
  await focus(id);
  await press(id, 'F', ['mod']);
  const view = await findBar();
  const viewFocused = () => app.evaluate(({ webContents }, url) => webContents.getAllWebContents().find((one) => one.getURL() === url)!.isFocused(), view.url());
  await expect.poll(viewFocused).toBe(true);
  await view.keyboard.press('Shift+Tab');
  await expect(address()).toBeFocused();
  await expect.poll(viewFocused).toBe(false);
  await menu(HISTORY_MENU_ID);
  await expect.poll(floatingPlace).toBeNull();
  await page.keyboard.press('Escape');
  await expect.poll(floatingPlace).not.toBeNull();
  await expect.poll(() => isFocused(id)).toBe(true);
  expect(await viewFocused()).toBe(false);
});

test('a-late-button-of-the-seo-sheet-takes-no-focus', async () => {
  const id = await open('/late');
  const sidebar = page.getByTestId('seo-sidebar');
  if ((await sidebar.getAttribute('data-open')) !== 'true') await page.getByTestId('seo-toggle').click();
  await page.locator('[data-testid="seo-rail-item"][data-panel="links"]').click();
  const button = page.getByTestId('seo-link-checks-start');
  const chrome = await idOf(page);
  for (const shows of ['find', 'request'] as const) {
    // The focus is on a button of the sheet as the page is loaded again: it goes, and is back once the new audit is.
    await expect(button).toBeVisible();
    await focus(chrome);
    await button.focus();
    site.holdLoad();
    await app.evaluate(async ({ webContents }, id) => {
      const contents = webContents.fromId(id)!;
      const committed = new Promise((resolve) => contents.once('did-navigate', resolve));
      contents.reload();
      await committed;
    }, id);
    await expect(button).toHaveCount(0);
    // In a window that is in front, the page that is loaded takes the focus: the reader is back in the sheet.
    await focus(chrome);
    const asked = shows === 'request' ? runInFrame(id, ASK) : null;
    if (shows === 'find') await press('chrome', 'F', ['mod']);
    const view = shows === 'find' ? await findBar() : await request();
    const viewId = await idOf(view);
    if (shows === 'find') await expect.poll(() => isFocused(viewId)).toBe(true);
    else expect(await isFocused(chrome)).toBe(true);
    site.finishLoad();
    await expect(button).toBeVisible();
    // The keyboard stayed in the sheet for a request: the button has it back.
    if (shows === 'request') await expect(button).toBeFocused();
    await page.waitForTimeout(300);
    // Find has kept the focus and what is typed. A request never had it.
    expect(await isFocused(viewId), shows).toBe(shows === 'find');
    expect(await isFocused(chrome), shows).toBe(shows === 'request');
    if (shows === 'find') {
      await app.evaluate(({ webContents }, id) => webContents.fromId(id)!.sendInputEvent({ type: 'char', keyCode: 't' }), viewId);
      await expect(view.getByTestId('find-input')).toHaveValue('t');
      await press(viewId, 'Escape');
    } else {
      await answer('block');
      await expect(asked).resolves.toBe('denied');
    }
    await expect.poll(floatingPlace).toBeNull();
    // Closed, the focus is in the sheet: on the button that is there now; after Find, on what held it as Find opened.
    // (That one can't be told here: the chrome never hears that it lost the focus, as Playwright pretends it has it.)
    await expect.poll(() => isFocused(chrome), shows).toBe(true);
    if (shows === 'request') await expect(button).toBeFocused();
    else await expect(page.getByTestId('seo-panel').locator(':focus')).toHaveCount(1);
  }
});

test('find-leaves-a-sheet-as-it-is', async () => {
  test.setTimeout(90_000);
  await open('/words');
  for (const name of ['Settings', 'Show history', 'Keyboard shortcuts', 'Send feedback', 'About frost', 'Show site crawl', 'Show AI answers']) {
    await fromPalette(name);
    await expect(sheet()).toBeVisible();
    const field = sheet().locator('input:is([type="text"], [type="search"], [type="url"], :not([type])), textarea').locator('visible=true').first();
    const typed = `https://typed.example/${name.length}`;
    // (Site crawl puts the page's address in as it opens, which can come after this.)
    if ((await field.count()) > 0) {
      await expect(async () => {
        await field.fill(typed);
        await page.waitForTimeout(100);
        expect(await field.inputValue()).toBe(typed);
      }).toPass();
    }
    await findStaysShut(name);
    await page.keyboard.press('Escape');
    await expect(sheet(), name).toHaveCount(0);
  }
  // A long form, not saved yet.
  await fromPalette('Open projects');
  await page.getByTestId('projects-create-name').fill('Teas');
  await page.getByTestId('projects-create').click();
  await page.getByTestId('projects-bulk-open').click();
  await page.getByTestId('projects-bulk-text').fill('sencha\nmatcha\noolong');
  await findStaysShut('Projects', true);
  await expect(page.getByTestId('projects-bulk-text')).toHaveValue('sencha\nmatcha\noolong');
  await page.getByTestId('projects-close').click();
  await expect(sheet()).toHaveCount(0);
});

test('find-makes-way-for-the-match', async () => {
  const id = await open('/corner');
  await focus(id);
  await press(id, 'F', ['mod']);
  const view = await findBar();
  const count = view.getByTestId('find-count');
  /** Whether Find is over `words` in `selector` of the page: the match alone, as in a narrow page it may lie over the rest. */
  const meets = async (selector: string, words: string) => {
    const at = (await floatingPlace())!;
    const page = await pageBounds();
    const [x, y, width, height] = (await run(
      id,
      `(() => {
        const text = document.querySelector('${selector}').firstChild;
        const range = document.createRange();
        range.setStart(text, text.data.indexOf('${words}'));
        range.setEnd(text, text.data.indexOf('${words}') + ${words.length});
        const r = range.getBoundingClientRect();
        return [r.x, r.y, r.width, r.height];
      })()`,
    )) as [number, number, number, number];
    return at.x < page.x + x + width && page.x + x < at.x + at.width && at.y < page.y + y + height && page.y + y < at.y + at.height;
  };
  const pageBounds = async () => (await page.locator('.page-column > .page-area').boundingBox())!;
  await expect.poll(() => meets('#here span', 'tea')).toBe(true);
  for (const [words, selector, note] of [
    ['tea', '#here span', 'In the headings. Not in the title or meta description.'],
    // Chromium scrolls the box to it: where it was before that says nothing.
    ['cocoa', '#deep', 'Not in the title or meta description.'],
  ] as const) {
    await view.getByTestId('find-input').fill(words);
    await expect(count).toHaveText('1 of 1');
    await expect(view.getByTestId('find-note')).toHaveText(note);
    // (Before the box has scrolled Find isn't over it either.)
    if (selector === '#deep') await expect.poll(() => run(id, `document.querySelector('#box').scrollTop`)).toBeGreaterThan(0);
    await expect.poll(() => meets(selector, words), words).toBe(false);
  }
  await view.getByTestId('find-input').press('Escape');

  // In a text area higher than the page, the match is where Chromium says, not all over it.
  const field = await open('/field');
  await focus(field);
  await press(field, 'F', ['mod']);
  await findBar();
  await expect.poll(async () => (await floatingPlace())!.x).toBeGreaterThan((await pageBounds()).x + 100);
  /** Whether Find is over the last 60 px of `line`. */
  const overLine = async (line: number) => {
    const at = (await floatingPlace())!;
    const area = await pageBounds();
    const [right, top] = (await run(field, `(() => { const r = document.querySelector('textarea').getBoundingClientRect(); return [r.right, r.y + ${line * 20}]; })()`)) as [number, number];
    return at.x < area.x + right && area.x + right - 60 < at.x + at.width && at.y < area.y + top + 20 && area.y + top < at.y + at.height;
  };
  // (It opened with the last words, and the page went to them.)
  await view.getByTestId('find-input').fill('');
  await run(field, 'scrollTo(0, 0)');
  await expect.poll(() => overLine(0)).toBe(true);
  for (const [words, line] of [['tea', 0], ['cocoa', 59]] as const) {
    await view.getByTestId('find-input').fill(words);
    await expect(count).toHaveText('1 of 1');
    await expect(view.getByTestId('find-note')).toHaveAttribute('data-quotes', 'shown');
    await expect.poll(() => overLine(line), words).toBe(false);
  }
  await view.getByTestId('find-input').press('Escape');

  // Matches it doesn't cover: it stays where it is.
  const words = await open('/words');
  await focus(words);
  await press(words, 'F', ['mod']);
  await findBar();
  await view.getByTestId('find-input').fill('tea');
  await expect(count).toHaveText('1 of 60');
  await expect(view.getByTestId('find-match').first()).toBeVisible();
  const { x, y } = (await floatingPlace())!;
  for (let match = 2; match <= 30; match += 1) {
    await view.getByTestId('find-input').press('Enter');
    await expect(count).toHaveText(`${match} of 60`);
    // (And each step keeps its sentences.)
    await expect(view.locator('[data-testid="find-match"][aria-current="true"]')).toHaveCount(1);
    await expect(view.getByTestId('find-note')).toHaveAttribute('data-quotes', 'shown');
    expect(await floatingPlace(), `match ${match}`).toMatchObject({ x, y });
  }
  await view.getByTestId('find-input').press('Escape');
});

test('covered-and-back', async () => {
  const id = await open('/plain');
  const asked = run(id, ASK);
  await request();
  // The palette, then a sheet, over the page: the request waits, and the tab says so.
  for (const item of [COMMAND_PALETTE_MENU_ID, HISTORY_MENU_ID]) {
    await menu(item);
    await expect.poll(floatingPlace, item).toBeNull();
    await expect(page.getByTestId('tab-permission-dot')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect.poll(floatingPlace, item).not.toBeNull();
    await expect(page.getByTestId('tab-permission-dot')).toHaveCount(0);
  }
  await answer('allow');
  await expect(asked).resolves.toBe('granted');
});

test('find-opens-at-once', async () => {
  const id = await open('/words');
  await focus(id);
  const times: number[] = [];
  for (let i = 0; i < 3; i++) {
    const from = Date.now();
    await press(id, 'F', ['mod']);
    const view = await floating();
    await expect(view.getByTestId('find-input')).toBeFocused();
    times.push(Date.now() - from);
    await view.getByTestId('find-input').press('Escape');
    await expect.poll(floatingPlace).toBeNull();
    await expect.poll(() => isFocused(id)).toBe(true);
  }
  test.info().annotations.push({ type: 'find opens in ms (the first makes the view)', description: times.join(', ') });
});
