// Spec: specs/tabs.spec.ts (MAX_TABS, NEW_TAB_LABEL, NOTICE_MESSAGES, RESERVED_TAB_SHORTCUTS, CHROME_ROW, PAGE_HEADER, CHROME_ROW_HEIGHT_PX, PAGE_HEADER_HEIGHT_PX, TAB_MIN_WIDTH_PX, ACTIVE_TAB_MIN_WIDTH_PX, ADDRESS_MIN_WIDTH_PX, ADDRESS_MAX_WIDTH_PX, TYPICAL_ORIGIN, CHROME_ROW_FIXED_PX, CHROME_ROW_MIN_FIT_PX, CHROME_MIN_CONTENT_WIDTH_PX, TAB_LAYOUT, PAGE_HEADER_LEAST_WIDTH_PX),
// specs/title-bar.spec.ts (chromeRowInset, TRAFFIC_LIGHT_POSITION, TRAFFIC_LIGHTS_ZONE_PX, CAPTION_BUTTONS_WIDTH_PX, WINDOW_DRAG_STRIP_PX) · Acceptance: specs/tabs.feature.md (End to end)
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import {
  ACTIVE_TAB_MIN_WIDTH_PX,
  ADDRESS_AUDIT,
  ADDRESS_MAX_WIDTH_PX,
  ADDRESS_MIN_WIDTH_PX,
  CHROME_MIN_CONTENT_WIDTH_PX,
  CHROME_ROW,
  CHROME_ROW_FIXED_PX,
  CHROME_ROW_HEIGHT_PX,
  CHROME_ROW_MIN_FIT_PX,
  TAB_LAYOUT,
  MAX_TABS,
  NEW_TAB_LABEL,
  NOTICE_MESSAGES,
  PAGE_HEADER,
  PAGE_HEADER_HEIGHT_PX,
  PAGE_HEADER_LEAST_WIDTH_PX,
  TAB_MIN_WIDTH_PX,
  TYPICAL_ORIGIN,
} from '@app/specs/browser.spec';
import { PAGE_MIN_WIDTH, SIDEBAR_PANEL_WIDTH_RANGE } from '@app/specs/seo-sidebar.spec';
import { PAGE_FRAME, PAGE_SHEET_INSET } from '@app/specs/workspace-layout.spec';
import { CAPTION_BUTTONS_WIDTH_PX, chromeRowInset, rowIsTitleBar, TRAFFIC_LIGHT_POSITION, TRAFFIC_LIGHTS_ZONE_PX, WIDE_TRAFFIC_LIGHT_POSITION, WINDOW_DRAG_STRIP_PX, type TitleBarPlatform } from '@app/specs/title-bar.spec';
import { closeApp, launchApp } from './harness';
import { chromeHelpers } from './helpers';

/**
 * Loopback pages: `/a` … `/c` (titled), `/untitled` (no <title>), `/slow` (held until released),
 * `/greedy` (cancels every keydown in the capture phase and counts the keys it saw).
 */
async function startSiteServer() {
  const held: ServerResponse[] = [];
  const server = createServer((request, response) => {
    const html = (body: string) => response.writeHead(200, { 'Content-Type': 'text/html' }).end(`<!doctype html>${body}`);
    const path = new URL(request.url ?? '/', 'http://x').pathname;
    if (path === '/untitled') html('<p>no title here</p>');
    else if (path === '/greedy')
      html(`<title>Greedy</title><input id="field" autofocus><script>
        window.seen = [];
        addEventListener('keydown', (event) => { seen.push(event.key); event.preventDefault(); event.stopImmediatePropagation(); }, true);
      </script>`);
    else if (path === '/dragger')
      // A page that claims the window's drag area for itself, every way it can (page-cannot-drag-the-window).
      html(`<title>Dragger</title><style>html, body, button, button::before { app-region: drag !important; } button::before { content: 'x'; }</style>
        <button id="b" style="app-region: drag !important">Click me</button><div id="host"></div>
        <script>document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML = '<style>span { app-region: drag !important; }</style><span id="s">shadow</span>';</script>`);
    else if (path === '/slow') held.push(response);
    else {
      const name = path.slice(1).toUpperCase() || 'ROOT';
      html(`<title>Page ${name}</title><h1>Page ${name}</h1>`);
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    port,
    origin: `http://127.0.0.1:${port}`,
    releaseSlow: () => {
      for (const response of held.splice(0)) response.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>Slow</title>');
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
const { browseContents, attachedViewIds, contentsIdAt, menu, run, strip, activeTab, address, chromeCaughtUp, go, closeAllTabs, press } = chromeHelpers(
  () => app,
  () => page,
);
let site: Awaited<ReturnType<typeof startSiteServer>>;
/** The room the row gives the window's controls here (title-bar.spec.ts): the same row content needs this much more window. */
const INSET = chromeRowInset(process.platform as TitleBarPlatform);

test.beforeAll(async () => {
  site = await startSiteServer();
  ({ app, page } = await launchApp());
  await page.waitForLoadState('domcontentloaded');
});

test.afterAll(async () => {
  site?.releaseSlow();
  await closeApp(app);
  await site?.close();
});

/** A tab's close button: a sibling of the `role="tab"` element, inside the same strip item. */
const closeOf = (tab: Locator) => tab.locator('xpath=..').getByTestId('tab-close');
test.beforeEach(async () => {
  await closeAllTabs();
});

test('new-tab-button-opens-empty-tab', async () => {
  await go(`${site.origin}/a`);
  await expect(activeTab()).toHaveAttribute('title', 'Page A');
  await page.getByTestId('new-tab').click();
  await expect(strip()).toHaveCount(2);
  await expect(strip().nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(strip().nth(0)).toHaveAttribute('aria-selected', 'false');
  await expect(strip().nth(1)).toHaveAttribute('title', NEW_TAB_LABEL);
  await expect(page.getByTestId('start-view')).toBeVisible();
  await expect(address()).toBeFocused();
  await expect(address()).toHaveValue('');
  await expect.poll(attachedViewIds).toEqual([]);
});

/** Where New tab sits against the header's content box and the tablist's, and the tabs' widths. */
const newTabFacts = () =>
  page.getByTestId('page-header').evaluate((el) => {
    const list = el.querySelector('[role="tablist"]')!;
    const tabs = [...list.querySelectorAll('.tab')].map((tab) => ({ width: Math.round(tab.getBoundingClientRect().width), active: tab.querySelector('[aria-selected="true"]') !== null }));
    const last = [...list.querySelectorAll('.tab')].at(-1)!.getBoundingClientRect();
    const plus = el.querySelector('[data-testid="new-tab"]')!.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const contentRight = box.right - parseFloat(getComputedStyle(el).paddingRight);
    return {
      // Its right edge against the header's content edge.
      endGap: Math.round((contentRight - plus.right) * 2) / 2,
      left: Math.round(plus.left * 2) / 2,
      listRight: list.getBoundingClientRect().right,
      freeBeforePlus: plus.left - last.right,
      size: [plus.width, plus.height],
      inHeader: plus.left >= box.left - 0.5 && plus.right <= box.right + 0.5,
      scrolls: list.scrollWidth > list.clientWidth,
      tabs,
    };
  });

/** `newTabFacts` once the layout has settled: the same boxes two animation frames apart. */
async function settledNewTabFacts(): Promise<Awaited<ReturnType<typeof newTabFacts>>> {
  const frames = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
  let previous = await newTabFacts();
  await expect
    .poll(async () => {
      await frames();
      const next = await newTabFacts();
      const same = JSON.stringify(next) === JSON.stringify(previous);
      previous = next;
      return same;
    }, { message: 'the page header settles' })
    .toBe(true);
  return previous;
}

test('new-tab-button-is-at-the-header-end', async () => {
  await withHeaderWidth(1200, async () => {
    const lefts: number[] = [];
    // While the tabs fit: each 224px, and "+" at the header's end with the room before it free.
    for (const count of [1, 3]) {
      await openTabs(count);
      await expect(strip()).toHaveCount(count);
      const facts = await settledNewTabFacts();
      expect(facts.scrolls, `${count} tabs`).toBe(false);
      expect(facts.size, `${count} tabs`).toEqual([28, 28]);
      expect(facts.endGap, `${count} tabs`).toBeCloseTo(0, 1);
      expect(facts.inHeader, `${count} tabs`).toBe(true);
      expect(facts.tabs.map((tab) => tab.width), `${count} tabs`).toEqual(Array.from({ length: count }, () => 224));
      expect(facts.freeBeforePlus, `${count} tabs`).toBeGreaterThan(224);
      lefts.push(facts.left);
    }
    // Once the tablist scrolls: still at the header's end, whole, wherever the tabs are scrolled to; the tabs
    // narrower than 224px and equal (the active one may be wider).
    await openTabs(20);
    await expect(strip()).toHaveCount(20);
    for (const end of ['start', 'end'] as const) {
      await tablist().evaluate((list, to) => {
        list.scrollLeft = to === 'start' ? 0 : list.scrollWidth;
      }, end);
      const facts = await settledNewTabFacts();
      expect(facts.scrolls, end).toBe(true);
      expect(facts.inHeader, end).toBe(true);
      expect(facts.size, end).toEqual([28, 28]);
      expect(facts.endGap, end).toBeCloseTo(0, 1);
      expect(facts.left, end).toBeGreaterThanOrEqual(facts.listRight - 0.5);
      const background = new Set(facts.tabs.filter((tab) => !tab.active).map((tab) => tab.width));
      expect(background.size, end).toBe(1);
      expect([...background][0]!, end).toBeLessThan(224);
      lefts.push(facts.left);
    }
    // The same place every time.
    expect(new Set(lefts).size).toBe(1);
  });
});

test('tabs-keep-own-url-and-history', async () => {
  // Tab 1: /a then /b (can go back). Tab 2: /c only.
  await go(`${site.origin}/a`);
  await expect(activeTab()).toHaveAttribute('title', 'Page A');
  await go(`${site.origin}/b`);
  await expect(activeTab()).toHaveAttribute('title', 'Page B');
  await page.getByTestId('new-tab').click();
  await go(`${site.origin}/c`);
  await expect(activeTab()).toHaveAttribute('title', 'Page C');
  await expect(page.getByTestId('back')).toBeDisabled();

  await strip().nth(0).click();
  await expect(address()).toHaveValue(`${site.origin}/b`);
  await expect(page.getByTestId('back')).toBeEnabled();
  await page.getByTestId('back').click();
  await expect(address()).toHaveValue(`${site.origin}/a`);
  await expect(page.getByTestId('forward')).toBeEnabled();

  await strip().nth(1).click();
  await expect(address()).toHaveValue(`${site.origin}/c`);
  await expect(page.getByTestId('back')).toBeDisabled();
  await expect(page.getByTestId('forward')).toBeDisabled();
  const urls = (await browseContents()).map((c) => c.url).sort();
  expect(urls).toEqual([`${site.origin}/a`, `${site.origin}/c`]);
});

test('switching-shows-exactly-one-view', async () => {
  await go(`${site.origin}/a`);
  const a = await contentsIdAt(`${site.origin}/a`);
  await page.getByTestId('new-tab').click();
  await go(`${site.origin}/b`);
  const b = await contentsIdAt(`${site.origin}/b`);
  await page.getByTestId('new-tab').click();
  await expect.poll(attachedViewIds).toEqual([]);

  for (const [index, expected] of [
    [0, [a]],
    [1, [b]],
    [2, []],
    [1, [b]],
    [0, [a]],
  ] as const) {
    await strip().nth(index).click();
    await expect(strip().nth(index)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(attachedViewIds).toEqual(expected);
  }
  await expect(page.getByTestId('start-view')).toBeHidden();
});

test('tab-labels-and-tooltip', async () => {
  await go(`${site.origin}/a`);
  await expect(activeTab()).toHaveAttribute('title', 'Page A');
  await expect(activeTab().getByTestId('tab-label')).toHaveText('Page A');

  await page.getByTestId('new-tab').click();
  await expect(activeTab().getByTestId('tab-label')).toHaveText(NEW_TAB_LABEL);

  await go(`${site.origin}/untitled`);
  await expect(activeTab().getByTestId('tab-label')).toHaveText(`127.0.0.1:${site.port}`);
  await expect(activeTab()).toHaveAttribute('title', `127.0.0.1:${site.port}`);

  // A long title is truncated by CSS; the tooltip keeps all of it.
  const long = `Long ${'title '.repeat(40)}end`;
  const id = await contentsIdAt(`${site.origin}/untitled`);
  await app.evaluate(({ webContents }, { id, long }) => webContents.fromId(id)!.executeJavaScript(`document.title = ${JSON.stringify(long)}`), { id, long });
  await expect(activeTab()).toHaveAttribute('title', long);
  const label = activeTab().getByTestId('tab-label');
  const overflow = await label.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth, ellipsis: getComputedStyle(el).textOverflow }));
  expect(overflow.scroll).toBeGreaterThan(overflow.client);
  expect(overflow.ellipsis).toBe('ellipsis');

  // A loading tab shows the loading indicator (and no favicon image anywhere in the strip).
  await page.getByTestId('new-tab').click();
  await go(`${site.origin}/slow`);
  await expect(activeTab().getByTestId('tab-loading')).toBeVisible();
  await expect(page.getByTestId('tab-strip').locator('img')).toHaveCount(0);
  site.releaseSlow();
  await expect(activeTab().getByTestId('tab-loading')).toHaveCount(0);
});

test('close-tab-releases-webcontents', async () => {
  await go(`${site.origin}/a`);
  const a = await contentsIdAt(`${site.origin}/a`);
  await page.getByTestId('new-tab').click();
  await go(`${site.origin}/b`);
  const b = await contentsIdAt(`${site.origin}/b`);
  await page.getByTestId('new-tab').click();
  await go(`${site.origin}/c`);
  const c = await contentsIdAt(`${site.origin}/c`);

  // Close the active middle tab → its right neighbour.
  await strip().nth(1).click();
  await expect.poll(attachedViewIds).toEqual([b]);
  await closeOf(strip().nth(1)).click();
  await expect(strip()).toHaveCount(2);
  await expect.poll(async () => (await browseContents()).map((x) => x.id)).not.toContain(b);
  await expect(activeTab()).toHaveAttribute('title', 'Page C');
  await expect.poll(attachedViewIds).toEqual([c]);

  // Close the active rightmost tab → its left neighbour.
  await closeOf(activeTab()).click();
  await expect(strip()).toHaveCount(1);
  await expect.poll(async () => (await browseContents()).map((x) => x.id)).toEqual([a]);
  await expect(activeTab()).toHaveAttribute('title', 'Page A');
  await expect.poll(attachedViewIds).toEqual([a]);
  await expect(address()).toHaveValue(`${site.origin}/a`);
});

test('close-last-tab-leaves-empty-tab', async () => {
  await go(`${site.origin}/a`);
  await contentsIdAt(`${site.origin}/a`);
  await closeOf(activeTab()).click();
  await expect(strip()).toHaveCount(1);
  await expect(activeTab()).toHaveAttribute('title', NEW_TAB_LABEL);
  await expect.poll(browseContents).toEqual([]);
  await expect.poll(attachedViewIds).toEqual([]);
  await expect(page.getByTestId('start-view')).toBeVisible();
  await expect(address()).toBeFocused();
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed()).length)).toBe(1);
});

test('keyboard-shortcuts-drive-tabs', async () => {
  await go(`${site.origin}/a`);
  const a = await contentsIdAt(`${site.origin}/a`);

  // The menu items are clicked in main, which is what their accelerators do (synthetic key events
  // do not reach native menu accelerators; the key path is `page-cannot-block-tab-shortcuts`). The
  // page view has focus, as when a user presses the shortcut on a page.
  await app.evaluate(({ webContents }, id) => webContents.fromId(id)!.focus(), a);
  await menu('new-tab');
  await expect(strip()).toHaveCount(2);
  await expect(strip().nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(address()).toBeFocused();

  await go(`${site.origin}/b`);
  const b = await contentsIdAt(`${site.origin}/b`);
  await menu('new-tab');
  await expect(strip()).toHaveCount(3);
  await expect.poll(attachedViewIds).toEqual([]);

  await menu('select-tab-1');
  await expect(strip().nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect.poll(attachedViewIds).toEqual([a]);
  await menu('select-tab-2');
  await expect.poll(attachedViewIds).toEqual([b]);
  // Past the end: nothing changes.
  await menu('select-tab-8');
  await expect(strip().nth(1)).toHaveAttribute('aria-selected', 'true');
  await menu('select-last-tab');
  await expect(strip().nth(2)).toHaveAttribute('aria-selected', 'true');
  // Next / previous wrap around.
  await menu('next-tab');
  await expect(strip().nth(0)).toHaveAttribute('aria-selected', 'true');
  await menu('previous-tab');
  await expect(strip().nth(2)).toHaveAttribute('aria-selected', 'true');

  // Cmd/Ctrl+L focuses (and selects) the address bar, even while the page has focus.
  await menu('select-tab-1');
  await expect.poll(attachedViewIds).toEqual([a]);
  await app.evaluate(({ webContents }, id) => webContents.fromId(id)!.focus(), a);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect(address()).not.toBeFocused();
  await menu('focus-address-bar');
  await expect(address()).toBeFocused();
  expect(await address().evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, `${site.origin}/a`.length]);

  // Cmd/Ctrl+W closes the active tab.
  await menu('close-tab');
  await expect(strip()).toHaveCount(2);
  await expect.poll(async () => (await browseContents()).map((x) => x.id)).toEqual([b]);
  await expect(strip().nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect.poll(attachedViewIds).toEqual([b]);
});

test('max-tabs-shows-notice', async () => {
  await expect(page.getByTestId('status-notice')).toHaveCount(0);
  for (let i = 1; i < MAX_TABS; i++) await menu('new-tab');
  await expect(strip()).toHaveCount(MAX_TABS);
  await page.getByTestId('new-tab').click();
  await expect(page.getByTestId('status-notice')).toHaveText(NOTICE_MESSAGES['tab-limit']);
  await expect(strip()).toHaveCount(MAX_TABS);
  await menu('new-tab');
  await expect(strip()).toHaveCount(MAX_TABS);
  // The active tab stays in view in the scrolled strip.
  await expect(activeTab()).toBeInViewport();
});

/** The keys the greedy page's keydown listener saw (lower-cased). */
const pageSaw = (id: number) =>
  app.evaluate(
    ({ webContents }, id) => webContents.fromId(id)!.executeJavaScript('window.seen.map((k) => k.toLowerCase())') as Promise<string[]>,
    id,
  );

test('page-cannot-block-tab-shortcuts', async () => {
  await go(`${site.origin}/greedy`);
  const greedy = await contentsIdAt(`${site.origin}/greedy`);
  await app.evaluate(({ webContents }, id) => webContents.fromId(id)!.focus(), greedy);
  // Its URL commits before its script runs: wait for the key listener, or the control key is lost.
  await expect
    .poll(() => app.evaluate(({ webContents }, id) => webContents.fromId(id)!.executeJavaScript('Array.isArray(window.seen)') as Promise<boolean>, greedy))
    .toBe(true);
  // Control: the page really does swallow ordinary keys.
  await press(greedy, 'A');
  await expect.poll(() => pageSaw(greedy)).toEqual(['a']);

  // Mod+T from the greedy page: exactly one new tab (never twice), and the page never saw it.
  await press(greedy, 'T', ['mod']);
  await expect(strip()).toHaveCount(2);
  await expect(strip().nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(address()).toBeFocused();
  // Never a second one: the shortcut runs inside main's handling of the key events, so a state
  // taken after them still has two tabs.
  await chromeCaughtUp();
  await expect(strip()).toHaveCount(2);
  expect(await pageSaw(greedy)).toEqual(['a']);

  // The chrome's own WebContents: Mod+1 back to the greedy tab.
  await press('chrome', '1', ['mod']);
  await expect(strip().nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect.poll(attachedViewIds).toEqual([greedy]);

  // Ctrl+Tab from the page: next tab; Ctrl+Shift+Tab from the chrome: back.
  await app.evaluate(({ webContents }, id) => webContents.fromId(id)!.focus(), greedy);
  await press(greedy, 'Tab', ['control']);
  await expect(strip().nth(1)).toHaveAttribute('aria-selected', 'true');
  await press('chrome', 'Tab', ['control', 'shift']);
  await expect(strip().nth(0)).toHaveAttribute('aria-selected', 'true');

  // Mod+W from the page closes its tab.
  await app.evaluate(({ webContents }, id) => webContents.fromId(id)!.focus(), greedy);
  await press(greedy, 'W', ['mod']);
  await expect(strip()).toHaveCount(1);
  await expect.poll(browseContents).toEqual([]);
  await expect(activeTab()).toHaveAttribute('title', NEW_TAB_LABEL);
});

test('middle-click-closes-tab', async () => {
  await go(`${site.origin}/a`);
  const a = await contentsIdAt(`${site.origin}/a`);
  await page.getByTestId('new-tab').click();
  await go(`${site.origin}/b`);
  const b = await contentsIdAt(`${site.origin}/b`);
  await strip().nth(0).click({ button: 'middle' });
  await expect(strip()).toHaveCount(1);
  await expect.poll(async () => (await browseContents()).map((c) => c.id)).toEqual([b]);
  expect((await browseContents()).map((c) => c.id)).not.toContain(a);
  await expect(activeTab()).toHaveAttribute('title', 'Page B');
  await expect.poll(attachedViewIds).toEqual([b]);
});

test('tablist-keyboard-navigation', async () => {
  await page.getByTestId('new-tab').click();
  await page.getByTestId('new-tab').click();
  await expect(strip()).toHaveCount(3);
  // Roving tabindex: only the active tab is in the Tab order.
  expect(await strip().evaluateAll((tabs) => tabs.map((t) => t.getAttribute('tabindex')))).toEqual(['-1', '-1', '0']);
  // The close buttons are siblings of the tabs, never inside them.
  await expect(page.locator('[role="tab"] button')).toHaveCount(0);
  await expect(page.getByTestId('tab-close').first()).toHaveAttribute('aria-hidden', 'true');

  await strip().nth(2).focus();
  await page.keyboard.press('ArrowRight');
  await expect(strip().nth(0)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(strip().nth(2)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(strip().nth(0)).toBeFocused();
  await page.keyboard.press('End');
  await expect(strip().nth(2)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(strip().nth(1)).toBeFocused();
  // Moving focus does not activate; Enter does.
  await expect(strip().nth(2)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(strip().nth(1)).toHaveAttribute('aria-selected', 'true');
  // Delete closes the focused tab.
  await strip().nth(0).focus();
  await page.keyboard.press('Delete');
  await expect(strip()).toHaveCount(2);
  // Focus stays in the strip, on the neighbour that remains.
  await expect(strip().nth(0)).toBeFocused();
});

const row = () => page.getByTestId('chrome-row');
const tablist = () => page.getByRole('tablist', { name: 'Tabs' });
const header = () => page.getByTestId('page-header');
/** A `PAGE_HEADER` control: the tablist's is its one Tab stop, the active tab. */
const headerControl = (id: (typeof PAGE_HEADER)[number]) => (id === 'tab-strip' ? activeTab() : page.getByTestId(id));

test('chrome-row-holds-address-and-tools', async () => {
  await go(`${site.origin}/a`);
  await expect(activeTab()).toHaveAttribute('title', 'Page A');
  const facts = await row().evaluate((el, ids) => {
    const box = el.getBoundingClientRect();
    const controls = ids.map((id) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`));
    const below = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().top;
    const address = el.querySelector('.address')!.getBoundingClientRect();
    return {
      top: box.top,
      height: box.height,
      found: controls.map((c) => c !== null),
      inOrder: controls.every((c, i) => i === 0 || (controls[i - 1]!.compareDocumentPosition(c!) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0),
      // Each control's centre against the row's.
      offCentre: controls.map((c) => {
        const r = c!.getBoundingClientRect();
        return Math.abs(r.top + r.height / 2 - (box.top + box.height / 2));
      }),
      // No tab, tablist or New tab in the row: they are the page header's. The render control is the row's,
      // inside the address bar.
      tabsInRow: el.querySelectorAll('[role="tablist"], [role="tab"], [data-testid="new-tab"]').length,
      controlInAddress: el.querySelector('.address > [data-testid="render-control"]') !== null,
      // The address bar right after the navigation, and the toggles' fixed --space-6 margin plus the row's gap after it.
      address: { width: address.width, before: address.left - el.querySelector('.nav-buttons')!.getBoundingClientRect().right, after: el.querySelector('.chrome-tools')!.getBoundingClientRect().left - address.right },
      bands: ['.page-sheet'].map(below),
      bottom: box.bottom,
    };
  }, [...CHROME_ROW]);
  expect(facts.top).toBe(0);
  expect(facts.height).toBe(CHROME_ROW_HEIGHT_PX);
  expect(facts.found).toEqual(CHROME_ROW.map(() => true));
  expect(facts.inOrder).toBe(true);
  for (const [i, off] of facts.offCentre.entries()) expect(off, CHROME_ROW[i]).toBeLessThanOrEqual(1);
  expect(facts.tabsInRow).toBe(0);
  expect(facts.controlInAddress).toBe(true);
  expect(facts.address.width).toBeLessThanOrEqual(ADDRESS_MAX_WIDTH_PX + 0.5);
  expect(facts.address.before).toBeCloseTo(4, 0);
  expect(facts.address.after).toBeGreaterThanOrEqual(24 + 4 - 0.5);
  for (const top of facts.bands) expect(top).toBeGreaterThanOrEqual(facts.bottom);
});

test('page-header-heads-the-page-sheet', async () => {
  await go(`${site.origin}/a`);
  await expect(activeTab()).toHaveAttribute('title', 'Page A');
  const facts = await header().evaluate((el, ids) => {
    const box = el.getBoundingClientRect();
    const sheet = el.closest('.page-sheet')!.getBoundingClientRect();
    const controls = ids.map((id) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`));
    const list = el.querySelector('[role="tablist"]')!;
    const area = document.querySelector('[data-testid="page-area"]')!.getBoundingClientRect();
    return {
      // The header is the page sheet's first child, at its top, as wide as it.
      first: el.parentElement?.firstElementChild === el,
      atTop: [box.top - sheet.top, box.left - sheet.left, sheet.right - box.right],
      height: box.height,
      found: controls.map((c) => c !== null),
      inOrder: controls.every((c, i) => i === 0 || (controls[i - 1]!.compareDocumentPosition(c!) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0),
      // The tabs and New tab centred in the header; the tablist from the header's top down over the frame's lip under it.
      offCentre: [el.querySelector('.tab')!, controls[1]!].map((c) => {
        const r = c.getBoundingClientRect();
        return Math.abs(r.top + r.height / 2 - (box.top + box.height / 2));
      }),
      list: [list.getBoundingClientRect().top - box.top, list.getBoundingClientRect().bottom - box.bottom],
      // New tab right after the tablist, not inside it, and the header's last child: nothing else is in the header.
      newTabIsNextSibling: list.nextElementSibling === el.querySelector('[data-testid="new-tab"]'),
      newTabIsLast: el.lastElementChild === el.querySelector('[data-testid="new-tab"]') && el.querySelector('[data-testid="render-control"]') === null,
      listHoldsOnlyTabs: [...list.querySelectorAll('input, button:not([aria-hidden="true"]), [data-testid="new-tab"]')].length === 0,
      tabsInList: list.querySelectorAll('[role="tab"]').length,
      // The page frame right under the header; the page area under its lip, the sheet's inset in from its other three edges.
      frameTop: document.querySelector('.page-frame')!.getBoundingClientRect().top - box.bottom,
      area: { top: area.top - box.bottom, left: area.left - sheet.left, right: sheet.right - area.right, bottom: sheet.bottom - area.bottom },
      areaTop: area.top,
    };
  }, [...PAGE_HEADER]);
  expect(facts.first).toBe(true);
  expect(facts.atTop).toEqual([0, 0, 0]);
  expect(facts.height).toBe(PAGE_HEADER_HEIGHT_PX);
  expect(facts.found).toEqual(PAGE_HEADER.map(() => true));
  expect(facts.inOrder).toBe(true);
  for (const [i, off] of facts.offCentre.entries()) expect(off, PAGE_HEADER[i]).toBeLessThanOrEqual(1);
  expect(facts.newTabIsNextSibling).toBe(true);
  expect(facts.newTabIsLast).toBe(true);
  expect(facts.listHoldsOnlyTabs).toBe(true);
  expect(facts.tabsInList).toBe(1);
  expect(facts.list).toEqual([0, PAGE_FRAME.lip.px]);
  expect(facts.frameTop).toBeCloseTo(0, 0);
  for (const [edge, value] of Object.entries(facts.area)) expect(value, edge).toBeCloseTo(edge === 'top' ? PAGE_FRAME.lip.px : PAGE_SHEET_INSET.px, 0);
  // The tab's view starts at the page area's top, under the header and the frame's lip.
  await expect
    .poll(() => app.evaluate(({ BrowserWindow }) => (BrowserWindow.getAllWindows()[0]!.contentView.children[0] as Electron.WebContentsView).getBounds().y))
    .toBe(Math.round(facts.areaTop));
});

/**
 * How far the address bar starts from the page sheet: 0, also where the row has no room for that and says which way it
 * gives (tabs.feature.md, The chrome row: Width, step 2): left of it with the address bar at its minimum width (named rail,
 * caption buttons), right of it with the tools as close together as they get (traffic lights, a sheet under its minimum).
 */
const addressOffset = () =>
  page.evaluate((min) => {
    const address = document.querySelector('.address')!.getBoundingClientRect();
    const off = Math.round(address.left - document.querySelector('.page-sheet')!.getBoundingClientRect().left);
    const [panels, tools] = [...document.querySelectorAll('.nav-buttons > .nav-group')].map((group) => group.getBoundingClientRect());
    const together = Math.round(tools!.left - panels!.right) === 24;
    return (off < 0 && Math.round(address.width) === min) || (off > 0 && together) ? 0 : off;
  }, ADDRESS_MIN_WIDTH_PX);

test('address-bar-starts-with-the-page', async () => {
  const sidebar = page.getByTestId('seo-sidebar');
  const wasOpen = (await sidebar.getAttribute('data-open')) === 'true';
  try {
    if (!wasOpen) await page.getByTestId('seo-toggle').click();
    await expect(sidebar).toHaveAttribute('data-open', 'true');
    await expect.poll(addressOffset).toBe(0);
    // It follows the sheet's separator.
    const separator = page.getByTestId('seo-resize');
    const before = await page.evaluate(() => document.querySelector('.page-sheet')!.getBoundingClientRect().left);
    await separator.focus();
    await separator.press('ArrowRight');
    await expect.poll(() => page.evaluate(() => document.querySelector('.page-sheet')!.getBoundingClientRect().left)).toBeGreaterThan(before);
    await expect.poll(addressOffset).toBe(0);
    await separator.press('ArrowLeft');
    // And the SEO Rail, to its icons and back to its names (a window too narrow for them shows icons already).
    if ((await sidebar.getAttribute('data-rail')) === 'names') {
      for (const shown of ['icons', 'names']) {
        await page.getByTestId('seo-rail-names').click();
        await expect(sidebar).toHaveAttribute('data-rail', shown);
        await expect.poll(addressOffset).toBe(0);
      }
    }
    // Closed, the address bar comes right after the tools.
    await page.getByTestId('seo-toggle').click();
    await expect(sidebar).toHaveAttribute('data-open', 'false');
    await expect.poll(() => page.evaluate(() => Math.round(document.querySelector('.address')!.getBoundingClientRect().left - document.querySelector('[data-testid="reload"]')!.getBoundingClientRect().right))).toBe(12);
  } finally {
    if (((await sidebar.getAttribute('data-open')) === 'true') !== wasOpen) await page.getByTestId('seo-toggle').click();
  }
});

// Under the docks' minimums CSS draws the SEO Sheet narrower than the row's layout gives it: the address bar follows what is drawn.
test('address-bar-starts-with-the-page-below-the-docks-minimums', async () => {
  const sidebar = page.getByTestId('seo-sidebar');
  const wasOpen = (await sidebar.getAttribute('data-open')) === 'true';
  const before = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const panel = () => page.evaluate(() => document.querySelector('.seo-panel')!.getBoundingClientRect().width);
  try {
    await page.setViewportSize({ width: 1_280, height: before.height });
    if (!wasOpen) await page.getByTestId('seo-toggle').click();
    await page.getByTestId('agent-toggle').click();
    await expect(page.getByTestId('agent-panel')).toBeVisible();
    await expect(sidebar).toHaveAttribute('data-open', 'true');
    await expect.poll(addressOffset).toBe(0);
    await page.setViewportSize({ width: 900, height: before.height });
    await expect.poll(panel).toBeLessThan(SIDEBAR_PANEL_WIDTH_RANGE.min);
    await expect.poll(addressOffset).toBe(0);
    // With the room back, so is the sheet, and the address bar with it.
    await page.setViewportSize({ width: 1_280, height: before.height });
    await expect.poll(panel).toBeGreaterThanOrEqual(SIDEBAR_PANEL_WIDTH_RANGE.min);
    await expect.poll(addressOffset).toBe(0);
  } finally {
    await page.setViewportSize(before);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.disableDeviceEmulation());
    if ((await page.getByTestId('agent-panel').count()) > 0) await page.getByTestId('agent-toggle').click();
    if (((await sidebar.getAttribute('data-open')) === 'true') !== wasOpen) await page.getByTestId('seo-toggle').click();
  }
});

test('audit-result-follows-the-page', async () => {
  await go(`${site.origin}/a`);
  const pill = page.getByTestId(ADDRESS_AUDIT);
  await expect(pill).toBeVisible();
  // The same number in the address bar, on the tab and in the status bar.
  const count = Number.parseInt((await pill.textContent()) ?? '', 10);
  expect(count).toBeGreaterThan(0);
  await expect(page.locator(".tab[data-active='true'] .tab-audit")).toHaveText(String(count));
  // (The status bar shows the page's groups once it has loaded.)
  await expect.poll(() => page.getByTestId('status-finding').evaluateAll((items) => items.reduce((sum, item) => sum + Number.parseInt(item.textContent ?? '', 10), 0))).toBe(count);
  // It opens the SEO Sheet on Overview.
  const sidebar = page.getByTestId('seo-sidebar');
  if ((await sidebar.getAttribute('data-open')) === 'true') await page.getByTestId('seo-toggle').click();
  await expect(sidebar).toHaveAttribute('data-open', 'false');
  await pill.click();
  await expect(sidebar).toHaveAttribute('data-open', 'true');
  await expect(page.getByTestId('seo-panel')).toHaveAttribute('data-panel', 'overview');
  await page.getByTestId('seo-toggle').click();
  // A closing sheet leaves the layout only when its exit ends, and the tabs move with it: hover after that.
  await expect(page.getByTestId('seo-panel')).toHaveCount(0);
  // The next page has none until its own audit; an empty tab has none at all, and the first keeps its own.
  await page.getByTestId('new-tab').click();
  await expect(pill).toHaveCount(0);
  await expect(page.getByTestId('status-audit')).toHaveCount(0);
  await expect(page.locator(".tab:not([data-active='true']) .tab-audit")).toHaveText(String(count));
  // Its × takes the result's place under the pointer.
  await page.locator(".tab:not([data-active='true'])").hover();
  await expect(page.locator(".tab:not([data-active='true']) .tab-audit")).toBeHidden();
});

test('minimal-tabs', async () => {
  await go(`${site.origin}/a`);
  for (const name of ['b', 'c']) {
    await page.getByTestId('new-tab').click();
    await go(`${site.origin}/${name}`);
    await expect(activeTab()).toHaveAttribute('title', `Page ${name.toUpperCase()}`);
  }
  await strip().nth(1).click();
  await expect(strip().nth(1)).toHaveAttribute('aria-selected', 'true');
  await address().focus();
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    const style = await activeTab().evaluate((el) => {
      const tab = el.closest('.tab')!;
      const css = getComputedStyle(tab);
      return [css.borderBottomLeftRadius, css.boxShadow, getComputedStyle(tab, '::before').content, getComputedStyle(tab, '::after').content];
    });
    expect(style).toEqual([`${TAB_LAYOUT.radius.px}px`, 'none', 'none', 'none']);
  }
  await page.emulateMedia({ colorScheme: null });
});

test('chrome-row-tab-order', async () => {
  // A background tab, then the active one with somewhere to go back and forward to.
  await go(`${site.origin}/a`);
  await page.getByTestId('new-tab').click();
  for (const name of ['b', 'c', 'd']) {
    await go(`${site.origin}/${name}`);
    await expect(activeTab()).toHaveAttribute('title', `Page ${name.toUpperCase()}`);
  }
  await page.getByTestId('back').click();
  await expect(activeTab()).toHaveAttribute('title', 'Page C');
  await expect(page.getByTestId('back')).toBeEnabled();
  await expect(page.getByTestId('forward')).toBeEnabled();
  await expect(page.getByTestId('reload')).toBeEnabled();

  // The chrome row: Tab from the SEO Sheet toggle walks CHROME_ROW, with the page's audit result after the address, Shift+Tab walks it back.
  await expect(page.getByTestId(ADDRESS_AUDIT)).toBeVisible();
  const stops = CHROME_ROW.flatMap((id) => (id === 'address' ? [id, ADDRESS_AUDIT] : [id]));
  await page.getByTestId(CHROME_ROW[0]).focus();
  for (const id of stops.slice(1)) {
    await page.keyboard.press('Tab');
    await expect(page.getByTestId(id), `Tab to ${id}`).toBeFocused();
  }
  for (const id of stops.slice(0, -1).reverse()) {
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByTestId(id), `Shift+Tab to ${id}`).toBeFocused();
  }
  // The page header: the active tab (the tablist's one Tab stop), then New tab; and back.
  await activeTab().focus();
  for (const id of PAGE_HEADER.slice(1)) {
    await page.keyboard.press('Tab');
    await expect(headerControl(id), `Tab to ${id}`).toBeFocused();
  }
  for (const id of PAGE_HEADER.slice(0, -1).reverse()) {
    await page.keyboard.press('Shift+Tab');
    await expect(headerControl(id), `Shift+Tab to ${id}`).toBeFocused();
  }
  // The tablist's keys still work from the tab Shift+Tab lands on from New tab.
  await page.keyboard.press('Home');
  await expect(strip().nth(0)).toBeFocused();
  await page.keyboard.press('End');
  await expect(strip().nth(1)).toBeFocused();
  // DOM order is visual order: the chrome row, the SEO sidebar, the page header, the page.
  const inDomOrder = await page.evaluate(() => {
    const nodes = ['[data-testid="chrome-row"]', '[data-testid="seo-sidebar"]', '[data-testid="page-header"]', '[data-testid="page-area"]'].map((selector) => document.querySelector(selector));
    return nodes.every((node, i) => node !== null && (i === 0 || (nodes[i - 1]!.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0));
  });
  expect(inDomOrder).toBe(true);
  // Mod+L from the page (the menu item its accelerator runs) focuses the address bar.
  await menu('focus-address-bar');
  await expect(address()).toBeFocused();
});

/** Runs `body` with the window's content `width` wide (`expected`: what the window gives); restores it after. */
async function withContentWidth(width: number, body: () => Promise<void>, expected = width): Promise<void> {
  const original = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getContentSize());
  await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0]!.setContentSize(w, 700), width);
  try {
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(expected);
    await body();
  } finally {
    await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]!.setContentSize(w!, h!), original);
  }
}

/** Opens tabs until the strip holds `count`; each new tab focuses the address bar, which is waited for. */
async function openTabs(count: number): Promise<void> {
  const have = await strip().count();
  for (let i = have; i < count; i++) await menu('new-tab');
  await expect(strip()).toHaveCount(count);
  if (count > have) await expect(address()).toBeFocused();
}

/**
 * Runs `body` with the page header `width` wide (test-only: it measures its own width, so this is how a
 * narrower or wider page sheet lays it out); restores it after.
 */
async function withHeaderWidth(width: number, body: () => Promise<void>): Promise<void> {
  await header().evaluate((el, w) => el.style.setProperty('width', `${w}px`), width);
  try {
    await body();
  } finally {
    await header().evaluate((el) => el.style.removeProperty('width'));
  }
}

/**
 * Runs `body` with the row's content as in a row `width` wide without window controls (test-only: a tiled
 * window can be narrower than its minimum): on macOS and Windows the row is `INSET` wider, the room its
 * padding gives the controls.
 */
async function withRowWidth(width: number, body: () => Promise<void>): Promise<void> {
  await row().evaluate((el, w) => el.style.setProperty('width', `${w}px`), width + INSET);
  try {
    await body();
  } finally {
    await row().evaluate((el) => el.style.removeProperty('width'));
  }
}

/** The page header's least width (boot.test.ts): its padding, the active tab with its focus ring's room, a gap and New tab. */
const HEADER_MIN_PX = PAGE_HEADER_LEAST_WIDTH_PX;

/** Opens 12 tabs in a 560px page header: more than its tablist holds at their minimums; restores it after. */
async function withNarrowHeaderAndManyTabs(body: () => Promise<void>): Promise<void> {
  await withHeaderWidth(560, async () => {
    await openTabs(12);
    await body();
  });
}

/** The row's measurements: the address bar's width, each tool's box, and whether anything left the row. */
const rowFacts = () =>
  row().evaluate((el, ids) => {
    const box = el.getBoundingClientRect();
    // The tools: all but the address bar and the render control inside it.
    const tools = ids.filter((id) => id !== 'address' && id !== 'render-control').map((id) => {
      const r = el.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
      return { id, width: r.width, height: r.height, inside: r.left >= box.left - 0.5 && r.right <= box.right + 0.5 };
    });
    const parts = [...el.children].filter((c) => !c.classList.contains('progress')).map((c) => c.getBoundingClientRect());
    return {
      address: el.querySelector('[data-testid="address"]')!.closest('.address')!.getBoundingClientRect().width,
      tools,
      inside: parts.every((r) => r.left >= box.left - 0.5 && r.right <= box.right + 0.5),
    };
  }, [...CHROME_ROW]);

/** The header's measurements: each tab's width, whether the tablist scrolls, New tab's box, and whether anything left the header. */
const headerFacts = () =>
  header().evaluate((el) => {
    const box = el.getBoundingClientRect();
    const list = el.querySelector('[role="tablist"]')!;
    const parts = [...el.children].map((c) => c.getBoundingClientRect());
    const size = (id: string) => {
      const r = el.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
      return [r.width, r.height];
    };
    return {
      height: box.height,
      tabWidths: [...list.querySelectorAll('.tab')].map((t) => t.getBoundingClientRect().width),
      activeWidth: list.querySelector(".tab[data-active='true']")!.getBoundingClientRect().width,
      backgroundWidths: [...list.querySelectorAll(".tab:not([data-active='true'])")].map((t) => t.getBoundingClientRect().width),
      scrolls: list.scrollWidth > list.clientWidth,
      listWidth: list.getBoundingClientRect().width,
      newTab: size('new-tab'),
      inside: parts.every((r) => r.left >= box.left - 0.5 && r.right <= box.right + 0.5),
    };
  });

/** The whole focused tab (its × too) is inside the tablist's box. */
const focusedTabInside = () =>
  tablist().evaluate((list) => {
    const tab = document.activeElement?.closest('.tab')?.getBoundingClientRect();
    const box = list.getBoundingClientRect();
    return tab !== undefined && tab.left >= box.left - 0.5 && tab.right <= box.right + 0.5;
  });

test('narrow-header-tabs-scroll', async () => {
  await withNarrowHeaderAndManyTabs(async () => {
    // The active tab (the last one opened) is scrolled into view, whole.
    await expect
      .poll(() =>
        tablist().evaluate((list) => {
          const box = list.getBoundingClientRect();
          const active = list.querySelector('[role="tab"][aria-selected="true"]')!.closest('.tab')!.getBoundingClientRect();
          return active.left >= box.left && active.right <= box.right;
        }),
      )
      .toBe(true);
    const facts = await headerFacts();
    expect(facts.height).toBe(PAGE_HEADER_HEIGHT_PX);
    for (const width of facts.tabWidths) expect(width).toBeGreaterThanOrEqual(TAB_MIN_WIDTH_PX - 0.5);
    expect(facts.scrolls).toBe(true);
    expect(facts.inside).toBe(true);
    expect(facts.newTab).toEqual([28, 28]);
  });
});

test('tabs-shrink-then-scroll', async () => {
  await withHeaderWidth(1200, async () => {
    await openTabs(6);
    let facts = await headerFacts();
    // Six tabs at their preferred 224px do not fit: they shrink, and nothing scrolls yet.
    expect(Math.max(...facts.tabWidths)).toBeLessThan(224);
    expect(facts.scrolls).toBe(false);
    await openTabs(20);
    facts = await headerFacts();
    // Background tabs at their minimum, the active one at its readable minimum.
    expect(facts.backgroundWidths).toHaveLength(19);
    for (const width of facts.backgroundWidths) expect(width).toBeCloseTo(TAB_MIN_WIDTH_PX, 1);
    expect(facts.activeWidth).toBeCloseTo(ACTIVE_TAB_MIN_WIDTH_PX, 1);
    expect(facts.scrolls).toBe(true);
    expect(facts.newTab).toEqual([28, 28]);
    expect(facts.inside).toBe(true);
  });
  // The row is untouched by the tabs: the address bar at its most at the default width.
  await withRowWidth(1280, async () => {
    const facts = await rowFacts();
    expect(facts.address).toBeCloseTo(ADDRESS_MAX_WIDTH_PX, 0);
  });
});

test('narrowest-window-keeps-the-row-whole', async () => {
  // The minimum counts the frame, and is the OS's to enforce on a user's resize (Electron doesn't
  // clamp setContentSize): less the frame's width, it is the row's minimum.
  const minContent = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]!;
    return win.getMinimumSize()[0]! - (win.getSize()[0]! - win.getContentSize()[0]!);
  });
  // Never less; a fractional display scale may round the frame's width by a pixel. On macOS and Windows
  // the row also gives the window's controls their room.
  expect(minContent).toBeGreaterThanOrEqual(CHROME_MIN_CONTENT_WIDTH_PX + INSET);
  expect(minContent).toBeLessThanOrEqual(CHROME_MIN_CONTENT_WIDTH_PX + INSET + 1);
  await withContentWidth(CHROME_MIN_CONTENT_WIDTH_PX + INSET, async () => {
    await openTabs(4);
    const facts = await rowFacts();
    expect(facts.inside).toBe(true);
    // The minimum less the row's fixed part: the address bar's, more than its minimum.
    expect(facts.address).toBeCloseTo(CHROME_MIN_CONTENT_WIDTH_PX - CHROME_ROW_FIXED_PX, 0);
    expect(facts.address).toBeGreaterThanOrEqual(ADDRESS_MIN_WIDTH_PX);
    for (const tool of facts.tools) expect([tool.width, tool.height], tool.id).toEqual([34, 34]);
    // The page header, whole, its active tab whole.
    const head = await headerFacts();
    expect(head.inside).toBe(true);
    await activeTab().focus();
    await expect.poll(focusedTabInside).toBe(true);
  });
});

test('narrowest-page-keeps-the-header-whole', async () => {
  // At the page's minimum (PAGE_MIN_WIDTH, the sheet's outer width) and at the header's own least width.
  expect(HEADER_MIN_PX).toBeLessThanOrEqual(PAGE_MIN_WIDTH);
  for (const width of [PAGE_MIN_WIDTH, HEADER_MIN_PX]) {
    await withHeaderWidth(width, async () => {
      await openTabs(4);
      const facts = await headerFacts();
      expect(facts.inside, `${width}px`).toBe(true);
      expect(facts.scrolls, `${width}px`).toBe(true);
      // The active tab, whole at its readable minimum, and its focus ring's room.
      expect(facts.listWidth, `${width}px`).toBeGreaterThanOrEqual(ACTIVE_TAB_MIN_WIDTH_PX + 2 * TAB_LAYOUT.listPadding.px - 0.5);
      expect(facts.activeWidth, `${width}px`).toBeGreaterThanOrEqual(ACTIVE_TAB_MIN_WIDTH_PX - 0.5);
      expect(facts.newTab).toEqual([28, 28]);
      await activeTab().focus();
      await expect.poll(focusedTabInside, `${width}px`).toBe(true);
    });
  }
});

/** The Window Controls Overlay as the chrome sees it: whether it is visible, and the free title bar area's rect. */
const overlay = () =>
  page.evaluate(() => {
    const wco = (navigator as unknown as { windowControlsOverlay?: { visible: boolean; getTitlebarAreaRect(): DOMRect } }).windowControlsOverlay;
    const rect = wco?.visible ? wco.getTitlebarAreaRect() : null;
    return { visible: wco?.visible === true, rect: rect && { x: rect.x, width: rect.width, height: rect.height }, innerWidth };
  });

test('chrome-row-is-the-title-bar', async () => {
  await go(`${site.origin}/a`);
  const win = await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0]!;
    return { bounds: w.getBounds(), content: w.getContentBounds(), lights: process.platform === 'darwin' ? w.getWindowButtonPosition() : null };
  });
  const facts = await row().evaluate((el, ids) => {
    // The nearest app-region set on the element or an ancestor inside the row (app-region is not inherited).
    const region = (node: Element) => {
      for (let at: Element | null = node; at !== null && at !== el.parentElement; at = at.parentElement) {
        const value = getComputedStyle(at).getPropertyValue('app-region').trim();
        if (value === 'drag' || value === 'no-drag') return value;
      }
      return 'none';
    };
    const named = ids.map((id) => el.querySelector(`[data-testid="${id}"]`)!);
    const focusable = [...el.querySelectorAll('button, input, select, textarea, a[href], [tabindex]')];
    const controls = [...new Set([...named, ...focusable])];
    const label = (node: Element) => node.getAttribute('data-testid') ?? node.getAttribute('aria-label') ?? node.className;
    const style = getComputedStyle(el);
    const parts = [...el.children].filter((child) => !child.classList.contains('progress'));
    return {
      row: region(el),
      dragging: controls.filter((node) => region(node) !== 'no-drag').map(label),
      count: controls.length,
      padding: [parseFloat(style.paddingLeft), parseFloat(style.paddingRight)],
      first: parts[0]!.getBoundingClientRect().left,
      last: parts.at(-1)!.getBoundingClientRect().right,
    };
  }, [...CHROME_ROW]);
  // Dragging (every platform): the row drags the window, none of its controls does.
  expect(facts.row).toBe('drag');
  expect(facts.count).toBeGreaterThanOrEqual(CHROME_ROW.length);
  expect(facts.dragging).toEqual([]);
  // Nothing in the page header, nor any ancestor of it, drags: the tabs are plain controls below the title bar.
  await openTabs(3);
  const headerDrags = await header().evaluate((el) => {
    const nodes = [...el.querySelectorAll('*'), el];
    for (let at = el.parentElement; at !== null; at = at.parentElement) nodes.push(at);
    return nodes.filter((node) => getComputedStyle(node).getPropertyValue('app-region').trim() === 'drag').map((node) => node.getAttribute('data-testid') ?? node.className);
  });
  expect(headerDrags).toEqual([]);
  const { visible, rect, innerWidth } = await overlay();
  if (process.platform === 'linux') {
    // Linux keeps its native frame: no overlay, --space-4 at both ends.
    expect(visible).toBe(false);
    expect(facts.padding).toEqual([12, 12]);
    return;
  }
  // macOS and Windows: no title bar strip above the row (the content is the whole window), and the
  // overlay, as high as the row, says where the window's controls are.
  expect(win.content).toEqual(win.bounds);
  expect(visible).toBe(true);
  expect(rect!.height).toBe(CHROME_ROW_HEIGHT_PX);
  if (process.platform === 'darwin') {
    expect([TRAFFIC_LIGHT_POSITION, WIDE_TRAFFIC_LIGHT_POSITION]).toContainEqual(win.lights);
    // The traffic lights' zone, and Back right of it.
    expect(rect!.x).toBe(TRAFFIC_LIGHTS_ZONE_PX);
    expect(facts.first).toBe(TRAFFIC_LIGHTS_ZONE_PX);
    expect(facts.padding[1]).toBe(12);
  } else {
    // The caption buttons at the end, and the drag strip between them and the last tool.
    expect(rect!.x).toBe(0);
    expect(innerWidth - (rect!.x + rect!.width)).toBeCloseTo(CAPTION_BUTTONS_WIDTH_PX, 0);
    expect(rect!.x + rect!.width - facts.last).toBeGreaterThanOrEqual(WINDOW_DRAG_STRIP_PX - 0.5);
    expect(facts.padding[0]).toBe(12);
  }
});

// Acceptance: specs/tabs.feature.md (Dragging: only the chrome drags, never a page)
test('page-cannot-drag-the-window', async () => {
  // The page's own `app-region: drag !important` (style sheet, inline, a pseudo-element, a shadow tree) loses to
  // the user sheet main inserts where the row is the title bar; Linux's frame ignores regions, so nothing is inserted.
  const expected = Array<string>(5).fill(rowIsTitleBar(process.platform as TitleBarPlatform) ? 'none' : 'drag');
  const regions = (id: number) =>
    run(
      id,
      `(() => {
        const region = (el, pseudo) => getComputedStyle(el, pseudo).getPropertyValue('app-region').trim();
        const button = document.getElementById('b');
        return [region(document.documentElement), region(document.body), region(button), region(button, '::before'), region(document.getElementById('host').shadowRoot.getElementById('s'))];
      })()`,
    );
  for (const url of [`${site.origin}/dragger`, `${site.origin}/dragger?next`]) {
    // Each a new document in the same tab (its URL names it, so the check never reads the one before).
    await go(url);
    const id = await contentsIdAt(url);
    await expect.poll(() => regions(id)).toEqual(expected);
  }
});

test('fullscreen-row-takes-the-full-width', async () => {
  test.skip(process.platform !== 'darwin', 'the traffic lights leave the row only in macOS native fullscreen');
  const start = () => row().evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft));
  const fullScreen = (flag: boolean) => app.evaluate(({ BrowserWindow }, on) => BrowserWindow.getAllWindows()[0]!.setFullScreen(on), flag);
  const isFullScreen = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isFullScreen());
  expect(await start()).toBe(TRAFFIC_LIGHTS_ZONE_PX);
  await fullScreen(true);
  try {
    await expect.poll(isFullScreen, { timeout: 15_000 }).toBe(true);
    await expect.poll(start, { timeout: 15_000 }).toBe(12);
    expect((await overlay()).visible).toBe(false);
  } finally {
    await fullScreen(false);
    await expect.poll(isFullScreen, { timeout: 15_000 }).toBe(false);
  }
  await expect.poll(start, { timeout: 15_000 }).toBe(TRAFFIC_LIGHTS_ZONE_PX);
  expect((await overlay()).visible).toBe(true);
});

test('focus-never-scrolls-the-row', async () => {
  await openTabs(3);
  // A test-only width, narrower than the row's contents (the window's minimum keeps a real one whole).
  await row().evaluate((el) => el.style.setProperty('width', '300px'));
  try {
    // The row's last control, the furthest past its clipped right end.
    await page.getByTestId(CHROME_ROW.at(-1)!).focus();
    await expect(page.getByTestId(CHROME_ROW.at(-1)!)).toBeFocused();
    const facts = await row().evaluate((el) => ({
      scrollLeft: el.scrollLeft,
      first: el.querySelector('[data-testid="seo-toggle"]')!.getBoundingClientRect().left - el.getBoundingClientRect().left,
      padding: parseFloat(getComputedStyle(el).paddingLeft),
    }));
    // At the row's start padding: --space-4, or the traffic lights' zone on macOS.
    expect(facts).toEqual({ scrollLeft: 0, first: facts.padding, padding: process.platform === 'darwin' ? TRAFFIC_LIGHTS_ZONE_PX : 12 });
  } finally {
    await row().evaluate((el) => el.style.removeProperty('width'));
  }
});

test('arrow-focus-brings-the-whole-tab-in', async () => {
  await withContentWidth(1280, async () => {
    await openTabs(20);
    await strip().nth(0).click();
    await expect(strip().nth(0)).toHaveAttribute('aria-selected', 'true');
    // Switching to an empty tab focuses the address bar (asynchronously): let it, then take focus back.
    await expect(address()).toBeFocused();
    await activeTab().focus();
    for (let i = 1; i < 20; i++) {
      await page.keyboard.press('ArrowRight');
      await expect(strip().nth(i)).toBeFocused();
      await expect.poll(focusedTabInside, `ArrowRight to tab ${i}`).toBe(true);
    }
    for (let i = 18; i >= 0; i--) {
      await page.keyboard.press('ArrowLeft');
      await expect(strip().nth(i)).toBeFocused();
      await expect.poll(focusedTabInside, `ArrowLeft to tab ${i}`).toBe(true);
    }
  });
});

/** Focus has stayed on `tab` a moment after an action (nothing asynchronous took it). */
async function focusStaysOn(tab: Locator): Promise<void> {
  await expect(tab).toBeFocused();
  // Main's state change and the chrome's effects arrive asynchronously: give them time to act.
  await chromeSettled();
  await expect(tab).toBeFocused();
}

/** Two state round trips: whatever main sent for the last action has been rendered. */
async function chromeSettled(): Promise<void> {
  for (let i = 0; i < 2; i++) await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 150))));
}

test('delete-keeps-focus-on-the-neighbour-tab', async () => {
  // An empty neighbour: [A, B (active), empty]; Delete on B.
  await go(`${site.origin}/a`);
  await page.getByTestId('new-tab').click();
  await go(`${site.origin}/b`);
  await expect(activeTab()).toHaveAttribute('title', 'Page B');
  await openTabs(3);
  await strip().nth(1).click();
  await expect(strip().nth(1)).toHaveAttribute('aria-selected', 'true');
  await activeTab().focus();
  await page.keyboard.press('Delete');
  await expect(strip()).toHaveCount(2);
  await expect(strip().nth(1)).toHaveAttribute('aria-selected', 'true');
  await focusStaysOn(strip().nth(1));
  await expect(address()).not.toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(strip().nth(0)).toBeFocused();

  // A page neighbour: [A, C (active), D]; Delete on C.
  await strip().nth(1).click();
  await go(`${site.origin}/c`);
  await openTabs(3);
  await go(`${site.origin}/d`);
  const d = await contentsIdAt(`${site.origin}/d`);
  await strip().nth(1).click();
  await expect(activeTab()).toHaveAttribute('title', 'Page C');
  await activeTab().focus();
  await page.keyboard.press('Delete');
  await expect(strip()).toHaveCount(2);
  await expect(activeTab()).toHaveAttribute('title', 'Page D');
  await focusStaysOn(strip().nth(1));
  expect(await app.evaluate(({ webContents }, id) => webContents.fromId(id)!.isFocused(), d)).toBe(false);
  await page.keyboard.press('ArrowLeft');
  await expect(strip().nth(0)).toBeFocused();
});

test('delete-at-the-minimum-keeps-the-survivor-whole', async () => {
  await withHeaderWidth(PAGE_MIN_WIDTH, async () => {
    await openTabs(20);
    await strip().nth(0).click();
    await expect(strip().nth(0)).toHaveAttribute('aria-selected', 'true');
    await expect(address()).toBeFocused();
    await activeTab().focus();
    await page.keyboard.press('ArrowRight');
    await expect(strip().nth(1)).toBeFocused();
    await page.keyboard.press('Delete');
    await expect(strip()).toHaveCount(19);
    await expect(strip().nth(1)).toBeFocused();
    await expect.poll(focusedTabInside, "Delete's survivor").toBe(true);
    await chromeSettled();
    expect(await focusedTabInside()).toBe(true);
  });
});

test('tab-into-a-half-visible-active-tab', async () => {
  await openTabs(20);
  await strip().nth(0).click();
  await expect(strip().nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(address()).toBeFocused();
  // Half of the active (first) tab scrolled out past the tablist's left edge.
  await tablist().evaluate((list) => {
    list.scrollLeft = 60;
  });
  expect(await tablist().evaluate((list) => list.scrollLeft)).toBeCloseTo(60, 0);
  // From New tab (the tablist's next sibling, the header's last control) back into the active tab.
  await page.getByTestId('new-tab').focus();
  await page.keyboard.press('Shift+Tab');
  await expect(activeTab()).toBeFocused();
  await expect.poll(focusedTabInside).toBe(true);
});

/** The active tab's width, whether its label shows whole, and New tab's gap to the tablist's box. */
const activeTabFacts = () =>
  header().evaluate((el) => {
    const tab = el.querySelector(".tab[data-active='true']")!;
    const label = tab.querySelector<HTMLElement>('[data-testid="tab-label"]')!;
    return {
      tab: tab.getBoundingClientRect().width,
      label: label.textContent,
      labelWhole: label.scrollWidth <= label.clientWidth,
      plusAfterList: el.querySelector('[data-testid="new-tab"]')!.getBoundingClientRect().left - el.querySelector('[role="tablist"]')!.getBoundingClientRect().right,
    };
  });

/** The address bar's width and how much text its input shows: the URL's origin and a typical one's against the field. */
const addressFacts = () =>
  row().evaluate((el, typical) => {
    const input = el.querySelector<HTMLInputElement>('[data-testid="address"]')!;
    const context = document.createElement('canvas').getContext('2d')!;
    context.font = getComputedStyle(input).font;
    const textWidth = (text: string) => context.measureText(text).width;
    const value = input.value;
    return {
      address: input.closest('.address')!.getBoundingClientRect().width,
      origin: value === '' ? 0 : textWidth(new URL(value).origin),
      typical: textWidth(typical),
      inputWidth: input.clientWidth,
      inputScrolled: input.scrollLeft,
    };
  }, TYPICAL_ORIGIN);

test('narrowing-keeps-the-active-tab-in-view', async () => {
  await openTabs(3);
  await strip().nth(2).click();
  await expect(strip().nth(2)).toHaveAttribute('aria-selected', 'true');
  // Focus elsewhere: only the resize may bring the tab back, not a focus.
  await menu('focus-address-bar');
  await expect(address()).toBeFocused();
  /** The active tab, with its focus ring, is inside the tablist's box. */
  const activeTabInside = () =>
    tablist().evaluate((list, room) => {
      const tab = list.querySelector('[role="tab"][aria-selected="true"]')?.closest('.tab')?.getBoundingClientRect();
      const box = list.getBoundingClientRect();
      return tab !== undefined && tab.left - room >= box.left - 0.5 && tab.right + room <= box.right + 0.5;
    }, TAB_LAYOUT.focusRoom);
  const setHeaderWidth = (width: number) => header().evaluate((el, w) => el.style.setProperty('width', `${w}px`), width);
  await withHeaderWidth(1200, async () => {
    await expect.poll(activeTabInside).toBe(true);
    // Straight from 1200 to the header's least width (withHeaderWidth's own width, without restoring in between).
    await setHeaderWidth(HEADER_MIN_PX);
    await expect.poll(activeTabInside, 'the active tab after the header narrowed').toBe(true);
    await expect(address()).toBeFocused();
  });
  // Many tabs, the last one active at the tablist's end, its focus ring inside the end padding: narrowing by
  // the ring's width (less than that padding) leaves the tab's own box in view and would cut its ring.
  await withHeaderWidth(560, async () => {
    await openTabs(12);
    await menu('focus-address-bar');
    await expect(address()).toBeFocused();
    await expect.poll(activeTabInside).toBe(true);
    await setHeaderWidth(560 - TAB_LAYOUT.focusRoom);
    await expect.poll(activeTabInside, "the active tab's ring after the header narrowed by its width").toBe(true);
    await expect(address()).toBeFocused();
  });
});

test('narrow-header-keeps-one-tab-readable', async () => {
  await withHeaderWidth(HEADER_MIN_PX, async () => {
    // An empty tab: readable, its label whole.
    let facts = await activeTabFacts();
    expect(facts.tab).toBeCloseTo(ACTIVE_TAB_MIN_WIDTH_PX, 0);
    expect(facts.label).toBe(NEW_TAB_LABEL);
    expect(facts.labelWhole).toBe(true);
    expect(facts.plusAfterList).toBeCloseTo(4, 0);
    // A page: its title whole ("Page A").
    await go(`${site.origin}/a`);
    await expect(activeTab()).toHaveAttribute('title', 'Page A');
    facts = await activeTabFacts();
    expect(facts.tab).toBeCloseTo(ACTIVE_TAB_MIN_WIDTH_PX, 0);
    expect(facts.label).toBe('Page A');
    expect(facts.labelWhole).toBe(true);
    expect((await headerFacts()).inside).toBe(true);
  });
  // A wider header: the one tab at its preferred 224px.
  await withHeaderWidth(PAGE_MIN_WIDTH, async () => {
    const facts = await activeTabFacts();
    expect(facts.tab).toBeCloseTo(224, 0);
    expect(facts.labelWhole).toBe(true);
  });
});

test('narrow-row-keeps-the-address-readable', async () => {
  await go(`${site.origin}/a`);
  await expect(activeTab()).toHaveAttribute('title', 'Page A');
  await expect(address()).not.toBeFocused();
  // Where the address bar reaches its minimum: the URL's scheme and host show whole.
  expect(CHROME_ROW_MIN_FIT_PX).toBeLessThanOrEqual(CHROME_MIN_CONTENT_WIDTH_PX);
  await withRowWidth(CHROME_ROW_MIN_FIT_PX, async () => {
    const facts = await addressFacts();
    expect(facts.address).toBeCloseTo(ADDRESS_MIN_WIDTH_PX, 0);
    expect(facts.inputScrolled).toBe(0);
    expect(facts.origin).toBeGreaterThan(0);
    expect(facts.origin).toBeLessThanOrEqual(facts.inputWidth);
    expect(facts.typical).toBeLessThanOrEqual(facts.inputWidth);
    const row = await rowFacts();
    expect(row.inside).toBe(true);
    for (const tool of row.tools) expect([tool.width, tool.height], tool.id).toEqual([34, 34]);
  });
  // At the window's minimum it has more; at the default width it is at its most.
  await withRowWidth(CHROME_MIN_CONTENT_WIDTH_PX, async () => {
    expect((await addressFacts()).address).toBeGreaterThan(ADDRESS_MIN_WIDTH_PX);
  });
  await withRowWidth(1280, async () => {
    expect((await addressFacts()).address).toBeCloseTo(ADDRESS_MAX_WIDTH_PX, 0);
  });
});

test('below-the-minimum-the-address-bar-gives-way', async () => {
  await withRowWidth(480, async () => {
    const facts = await rowFacts();
    expect(facts.inside).toBe(true);
    for (const tool of facts.tools) expect([tool.width, tool.height], tool.id).toEqual([34, 34]);
    expect(facts.address).toBeLessThan(ADDRESS_MIN_WIDTH_PX);
  });
  // The address bar down to 24px (more than its padding and border, 10px): the tools stay whole down to the row's fixed part and that.
  const narrowest = CHROME_ROW_FIXED_PX + 24;
  expect(narrowest).toBe(328);
  await withRowWidth(narrowest, async () => {
    const facts = await rowFacts();
    for (const tool of facts.tools) expect(tool.inside, tool.id).toBe(true);
    for (const tool of facts.tools) expect([tool.width, tool.height], tool.id).toEqual([34, 34]);
  });
});

test('focused-tab-ring-shows-in-scrolled-tablist', async () => {
  await withNarrowHeaderAndManyTabs(async () => {
    /** The focused tab's box grown by the ring (4px), inside the tablist's box. */
    const ringInside = () =>
      tablist().evaluate((list) => {
        const tab = document.activeElement!.closest('.tab')!.getBoundingClientRect();
        const box = list.getBoundingClientRect();
        return tab.left - 4 >= box.left - 0.5 && tab.right + 4 <= box.right + 0.5 && tab.top - 4 >= box.top - 0.5 && tab.bottom + 4 <= box.bottom + 0.5;
      });
    await activeTab().focus();
    await page.keyboard.press('Home');
    await expect(strip().nth(0)).toBeFocused();
    await expect.poll(ringInside).toBe(true);
    await page.keyboard.press('End');
    await expect(strip().nth(11)).toBeFocused();
    await expect.poll(ringInside).toBe(true);
  });
});

test('background-page-close-closes-tab-e2e', async () => {
  await go(`${site.origin}/a`);
  const a = await contentsIdAt(`${site.origin}/a`);
  await page.getByTestId('new-tab').click();
  await go(`${site.origin}/b`);
  const b = await contentsIdAt(`${site.origin}/b`);
  await app.evaluate(({ webContents }, id) => {
    void webContents.fromId(id)!.executeJavaScript('window.close()').catch(() => {});
  }, a);
  await expect(strip()).toHaveCount(1);
  await expect.poll(async () => (await browseContents()).map((c) => c.id)).toEqual([b]);
  await expect(activeTab()).toHaveAttribute('title', 'Page B');
  await expect.poll(attachedViewIds).toEqual([b]);
  await expect(address()).toHaveValue(`${site.origin}/b`);
});
