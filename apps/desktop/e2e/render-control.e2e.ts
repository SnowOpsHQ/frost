// Specs: specs/render-profile.spec.ts (RENDER_CONTROL_TEST_IDS, RENDER_STATUS_TEXT, RENDER_CONTROL_TEXT,
// RENDER_LABEL_MIN_ADDRESS_WIDTH_PX, RENDER_CUSTOM_FIELD_LABELS, NOT_THE_REAL_CRAWLER_LABEL, RELOAD_TO_APPLY_LABEL),
// specs/browser-menu.spec.ts (BROWSER_MENU_IDS), specs/browser.spec.ts (browser.popupRenderMenu,
// BrowserState.renderCustomRequest), specs/command-palette.spec.ts (PALETTE_TOO_SHORT_MESSAGE)
// Acceptance: specs/render-profile.feature.md (The render control; The status bar's render chip; The notes row; The
// custom field), the Browser-menu plan's D6 as lane L5 moved it.
// Native menus cannot be driven by a pointer here: `Menu.prototype.popup` is a spy that records the popup and answers it
// (dismissed, or an item chosen after its callback), and the Browser menu's items are clicked by id in main.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { SETTINGS_BUTTON } from '@app/specs/account-settings.spec';
import { BROWSER_MENU_IDS } from '@app/specs/browser-menu.spec';
import type { TabOverrides } from '@app/specs/render-profile.spec';
import { PALETTE_TOO_SHORT_MESSAGE } from '@app/specs/command-palette.spec';
import { DEVTOOLS_MENU_ID } from '@app/specs/devtools.spec';
import { PAGE_MIN_WIDTH } from '@app/specs/seo-sidebar.spec';
import { chromeRowInset, type TitleBarPlatform } from '@app/specs/title-bar.spec';
import { NARROW_WINDOW } from '@app/specs/workspace-layout.spec';
import {
  COOKIES_OFF_HINT,
  CRAWLER_HONESTY_NOTE,
  DEFAULT_TAB_OVERRIDES,
  NOT_THE_REAL_CRAWLER_LABEL,
  PROFILE_FAILED_NOTE,
  RELOAD_TO_APPLY_LABEL,
  RENDER_CONTROL_TEXT,
  RENDER_CUSTOM_FIELD_LABELS,
  RENDER_LABEL_MIN_ADDRESS_WIDTH_PX,
  RENDER_NOTES_CLOSE_LABEL,
  RENDER_STATUS_TEXT,
  TAB_OVERRIDES_FAILED_NOTE,
} from '@app/specs/render-profile.spec';
import { closeApp, launchApp } from './harness';
import { chromeHelpers } from './helpers';
import { RC, renderHelpers } from './render-helpers';

const ids = BROWSER_MENU_IDS;

const requests: { path: string; userAgent: string }[] = [];
let server: Server;
let origin: string;
let app: ElectronApplication;
let page: Page;
const h = chromeHelpers(
  () => app,
  () => page,
);
const r = renderHelpers(
  () => app,
  () => page,
);

function route(request: IncomingMessage, response: ServerResponse): void {
  const url = new URL(request.url ?? '/', 'http://x');
  if (url.pathname === '/favicon.ico') return void response.writeHead(404).end();
  requests.push({ path: url.pathname, userAgent: String(request.headers['user-agent'] ?? '') });
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Render ${url.pathname}</title></head><body><h1>${url.pathname}</h1></body></html>`);
}

test.beforeAll(async () => {
  server = createServer(route);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test.beforeEach(async () => {
  requests.length = 0;
  ({ app, page } = await launchApp());
});

test.afterEach(async () => {
  await closeApp(app);
});

/** Opens `path` in the active tab and waits for it to load; resolves the tab's id. */
async function openPage(path: string): Promise<number> {
  await h.go(`${origin}${path}`);
  await expect.poll(async () => (await r.activeTabState()).url).toBe(`${origin}${path}`);
  await expect.poll(async () => (await r.activeTabState()).loading).toBe(false);
  return (await r.browserState()).activeTabId!;
}

/** Makes the debugger of the tab's WebContents (`contentsId`) refuse `method` (a real refusal path: main's state machine marks what it carried failed). */
const refuse = (contentsId: number, method: string) =>
  app.evaluate(
    ({ webContents }, { contentsId, method }) => {
      const contents = webContents.fromId(contentsId)!;
      const dbg = contents.debugger;
      const send = dbg.sendCommand.bind(dbg);
      dbg.sendCommand = ((name: string, params?: object, sessionId?: string) => (name === method ? Promise.reject(new Error('refused by the test')) : send(name, params, sessionId))) as typeof dbg.sendCommand;
    },
    { contentsId, method },
  );

/** The tab's WebContents id (the debugger's). */
const contentsOf = async (path: string) => h.contentsIdAt(`${origin}${path}`);

/** `tabOverrides.set` from the chrome, for any tab (as the menu does for the active one). */
const setOverridesOf = (tabId: number, overrides: TabOverrides) =>
  page.evaluate(
    (input) => (window as unknown as { frostIpc: { invoke(envelope: unknown): Promise<unknown> } }).frostIpc.invoke({ type: 'mutation', path: 'tabOverrides.set', input }),
    { tabId, overrides },
  );

const notes = () => page.getByTestId(RC.notes);

/** Lays the chrome out at `width` (the window's minimum is NARROW_WINDOW.width), its height kept. */
async function viewportWidth(width: number): Promise<void> {
  const height = (await page.evaluate(() => innerHeight)) || 800;
  await page.setViewportSize({ width, height });
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
}

/** The room the row gives the window's controls here (title-bar.spec.ts): the same row content needs this much more window. */
const INSET = chromeRowInset(process.platform as TitleBarPlatform);

/**
 * Resizes the window's content to `width` for real (`setContentSize`; locally the chrome's viewport too, as
 * visual.e2e.ts does, since a tiling window manager resizes windows as it likes).
 */
async function windowWidth(width: number): Promise<void> {
  const height = (await page.evaluate(() => innerHeight)) || 800;
  await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]!.setContentSize(size.width, size.height), { width, height });
  if (!process.env['CI']) await page.setViewportSize({ width, height });
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
}

test('render-control-opens-the-render-menu', async () => {
  await openPage('/a');
  await r.spyOnPopups();
  const control = r.control();
  // A real button at the address bar's start, before its input.
  expect(await control.evaluate((el) => [el.tagName, el.parentElement?.classList.contains('address'), el.parentElement?.firstElementChild === el])).toEqual(['BUTTON', true, true]);
  await expect(control).toHaveAttribute('aria-haspopup', 'menu');
  await expect(control).toHaveAccessibleName('Render profile');
  await expect(control).toHaveAttribute('data-state', 'rest');
  const box = (await control.boundingBox())!;
  await control.click();
  // At the control's bottom-left, the fresh render menu; focus is back on the control once it closes.
  await expect.poll(async () => (await r.popups()).length).toBe(1);
  const [opened] = await r.popups();
  expect(Math.abs(opened!.x - box.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(opened!.y - (box.y + box.height))).toBeLessThanOrEqual(1);
  expect(opened!.labels.length).toBeGreaterThan(5);
  await expect(control).toBeFocused();
  await expect(control).toHaveAttribute('aria-expanded', 'false');
  // ArrowDown, Enter and Space open it too.
  for (const key of ['ArrowDown', 'Enter', ' ']) {
    const before = (await r.popups()).length;
    await control.press(key);
    await expect.poll(async () => (await r.popups()).length).toBe(before + 1);
    // Closed again before the next key (a press while it is open does nothing).
    await expect(control).toHaveAttribute('aria-expanded', 'false');
    await expect(control).toBeFocused();
  }
  // With a profile it is "on": the state in its name, no summary on it (the status bar writes that); it opens the same menu.
  await r.applyProfile({ js: true });
  await expect(control).toHaveAttribute('data-state', 'on');
  await expect(control).toHaveAccessibleName(/^Render profile: JavaScript off/);
  expect((await control.textContent())?.trim()).toBe(RENDER_CONTROL_TEXT);
  await r.expectChips('JavaScript off', 'contains');
  const before = (await r.popups()).length;
  await control.click();
  await expect.poll(async () => (await r.popups()).length).toBe(before + 1);
  // Closed, focus back on the control (before focus moves on: the late return would take it back).
  await expect(control).toHaveAttribute('aria-expanded', 'false');
  await expect(control).toBeFocused();
  // Tab order: Reload, the control, then the address input.
  await page.getByTestId('reload').focus();
  await page.keyboard.press('Tab');
  await expect(control).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('address')).toBeFocused();
});

test('render-label-drops-in-a-narrow-address-bar', async () => {
  await openPage('/a');
  const label = page.getByTestId(RC.label);
  const facts = () =>
    page.evaluate(() => {
      const address = document.querySelector('.address')!.getBoundingClientRect().width;
      const input = document.querySelector<HTMLElement>('[data-testid="address"]')!.getBoundingClientRect().width;
      return { address: Math.round(address), input: Math.round(input) };
    });
  // A wide window: the address bar is past the threshold, and "Render" shows.
  await windowWidth(1280 + INSET);
  await expect.poll(async () => (await facts()).address).toBeGreaterThanOrEqual(RENDER_LABEL_MIN_ADDRESS_WIDTH_PX);
  await expect(label).toBeVisible();
  // The window's minimum: the bar is 364px, the label drops (icon and chevron stay), the name is unchanged,
  // and the input keeps a usable width. The minimum counts the room the row gives the window's controls
  // (macOS's traffic lights, Windows's caption buttons: title-bar.spec.ts), so the window is resized for real
  // (the overlay follows the window, not an emulated viewport), as tabs.e2e.ts narrowest-window-keeps-the-row-whole.
  await windowWidth(NARROW_WINDOW.width + INSET);
  await expect.poll(async () => (await facts()).address).toBeLessThan(RENDER_LABEL_MIN_ADDRESS_WIDTH_PX);
  await expect(label).toBeHidden();
  await expect(r.control()).toBeVisible();
  await expect(r.control()).toHaveAccessibleName('Render profile');
  const narrow = await facts();
  expect(narrow.address).toBe(364);
  expect(narrow.input).toBeGreaterThanOrEqual(260);
  // The control still opens the menu there.
  await r.spyOnPopups();
  await r.control().click();
  await expect.poll(async () => (await r.popups()).length).toBe(1);
});

test('custom-field-set-cancel-escape', async () => {
  await openPage('/a');
  await r.spyOnPopups();
  const field = page.getByTestId(RC.customField);
  // Custom user agent…: the field opens in the header, its input focused.
  await r.choosePopupItem(ids.userAgentOption.custom);
  await r.control().click();
  await expect(field).toBeVisible();
  await expect(field).toHaveAccessibleName(RENDER_CUSTOM_FIELD_LABELS['user-agent']);
  const input = page.getByTestId(RC.customUserAgent);
  await expect(input).toBeFocused();
  // Esc: closed, nothing applied, focus on the control.
  await input.fill('Ignored/1');
  await input.press('Escape');
  await expect(field).toHaveCount(0);
  await expect(r.control()).toBeFocused();
  expect((await r.activeTabState()).renderProfile).toBeNull();
  // Cancel: the same.
  await r.choosePopupItem(ids.userAgentOption.custom);
  await r.control().click();
  await expect(input).toBeFocused();
  await page.getByTestId(RC.customCancel).click();
  await expect(field).toHaveCount(0);
  await expect(r.control()).toBeFocused();
  // Set: an invalid value is refused in place; a valid one is the tab's custom user agent.
  await r.choosePopupItem(ids.userAgentOption.custom);
  await r.control().click();
  await input.fill('   ');
  await page.getByTestId(RC.customSet).click();
  await expect(page.getByTestId('render-custom-error')).toBeVisible();
  await expect(field).toBeVisible();
  await input.fill('FrostTest/1.0');
  await input.press('Enter');
  await expect(field).toHaveCount(0);
  await expect.poll(async () => (await r.activeTabState()).renderProfile?.profile).toMatchObject({ userAgent: 'custom', customUserAgent: 'FrostTest/1.0' });
  await expect(r.control()).toBeFocused();
  await expect(r.control()).toHaveAttribute('data-state', 'on');
  // Custom location…: latitude first, then Set: the tab's location.
  await r.choosePopupItem(ids.locationOption.custom);
  await r.control().click();
  await expect(page.getByTestId(RC.customLatitude)).toBeFocused();
  // A city fills the fields and applies nothing yet.
  await page.getByTestId('render-custom-city-berlin').click();
  await expect(page.getByTestId(RC.customLatitude)).toHaveValue('52.52');
  expect((await r.activeTabState()).tabOverrides.geolocation).toBeNull();
  await page.getByTestId(RC.customLatitude).fill('48.8566');
  await page.getByTestId(RC.customLongitude).fill('2.3522');
  await page.getByTestId(RC.customAccuracy).fill('50');
  await page.getByTestId(RC.customSet).click();
  await expect.poll(async () => (await r.activeTabState()).tabOverrides.geolocation).toEqual({ latitude: 48.8566, longitude: 2.3522, accuracy: 50 });
  await r.expectChips('Location 48.85660, 2.35220', 'contains');
  await expect(r.control()).toBeFocused();
});

test('reload-to-apply', async () => {
  const id = await openPage('/a');
  await r.applyProfile({ device: 'phone', userAgent: 'mobile' });
  // The status bar's profile chip says it, and the control's name; the toolbar's Reload applies it.
  await r.expectChips(`Phone 412×915 · Mobile browser · ${RELOAD_TO_APPLY_LABEL}`);
  await expect(r.control()).toHaveAccessibleName(`Render profile: Phone 412×915 · Mobile browser · ${RELOAD_TO_APPLY_LABEL}`);
  const before = requests.filter((q) => q.path === '/a').length;
  await page.getByTestId('reload').click();
  await expect.poll(() => requests.filter((q) => q.path === '/a').length).toBeGreaterThan(before);
  await r.expectChips('Phone 412×915 · Mobile browser');
  expect(await h.run(id, 'navigator.userAgent')).toContain('Mobile');
});

test('failure-states', async () => {
  const tabId = await openPage('/a');
  const contents = await contentsOf('/a');
  // Overrides only, refused: the control drawn failed with its warning, "not applied", announced on its own;
  // the notes row opens.
  await refuse(contents, 'Emulation.setGeolocationOverride');
  await r.setOverrides({ location: 'berlin' });
  await expect.poll(async () => (await r.activeTabState()).overridesStatus).toBe('failed');
  await expect(r.control()).toHaveAttribute('data-state', 'failed');
  await expect(page.getByTestId(RC.warning)).toBeVisible();
  await r.expectChips('Location 52.52000, 13.40500 · not applied');
  await expect(page.getByTestId(RC.status)).toHaveText(RENDER_STATUS_TEXT.overridesFailed);
  await expect(notes()).toBeVisible();
  await expect(page.getByTestId('render-note-overrides-failed')).toHaveText(TAB_OVERRIDES_FAILED_NOTE);
  // A profile refused too: both announced, each in its own words, and its note.
  await refuse(contents, 'Emulation.setScriptExecutionDisabled');
  await r.applyProfile({ js: true });
  await expect.poll(async () => (await r.activeTabState()).renderProfile?.status).toBe('failed');
  await expect(page.getByTestId(RC.status)).toHaveText(`${RENDER_STATUS_TEXT.profileFailed}. ${RENDER_STATUS_TEXT.overridesFailed}`);
  await r.expectChips('JavaScript off · not applied', 'contains');
  await expect(page.getByTestId('render-note-profile-failed')).toHaveText(PROFILE_FAILED_NOTE);
  // A failed profile is not "Reload to apply".
  await expect(r.chip()).not.toContainText(RELOAD_TO_APPLY_LABEL);
  // Reset lives in the menus only: the Browser menu's two items take it back to rest.
  await r.click(ids.resetProfile);
  await r.click(ids.resetOverrides);
  await expect(r.control()).toHaveAttribute('data-state', 'rest');
  await expect(page.getByTestId(RC.warning)).toHaveCount(0);
  await expect(r.chip()).toHaveCount(0);
  expect(tabId).toBeGreaterThan(0);
});

test('crawler-tag-is-in-the-notes-row', async () => {
  await openPage('/a');
  // A crawler alone: the status bar's chip names it and says it is not the real one, with the notes row closed
  // (a crawler does not open it); its text is said apart. The pin mark is there too.
  await r.applyProfile({ userAgent: 'googlebot-smartphone', pin: true });
  const chip = r.chip();
  await expect(chip).toContainText(`Googlebot smartphone · ${NOT_THE_REAL_CRAWLER_LABEL}`);
  await expect(page.getByTestId(RC.pin)).toBeVisible();
  await expect(page.getByTestId(RC.status)).toHaveText(RENDER_STATUS_TEXT.crawler);
  await expect(notes()).toBeHidden();
  // With a device too the chip counts them, and its title still says all of it.
  await r.applyProfile({ device: 'phone', userAgent: 'googlebot-smartphone', pin: true });
  await expect(chip).toContainText('2 render changes');
  await expect(chip).toHaveAttribute('title', new RegExp(`Googlebot smartphone[^]*${NOT_THE_REAL_CRAWLER_LABEL}`));
  // The chip toggles the row: the tag is on the crawler's cell, the caveat in full under Limits and exceptions.
  await expect(chip).toHaveAttribute('aria-expanded', 'false');
  await expect(chip).toHaveAttribute('aria-controls', 'render-notes');
  await chip.click();
  await expect(notes()).toBeVisible();
  await expect(chip).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('render-change-user-agent').getByTestId(RC.crawler)).toHaveText(NOT_THE_REAL_CRAWLER_LABEL);
  await expect(page.getByTestId('render-change-device')).toContainText('412×915');
  await expect(page.getByTestId('render-note-crawler')).toBeHidden();
  await page.getByTestId(RC.notesLimits).click();
  await expect(page.getByTestId('render-note-crawler')).toBeVisible();
  await expect(page.getByTestId('render-note-crawler')).toHaveText(CRAWLER_HONESTY_NOTE);
  // Its own close button closes it and hands focus back to the chip.
  const close = page.getByTestId(RC.notesClose);
  await expect(close).toHaveAccessibleName(RENDER_NOTES_CLOSE_LABEL);
  await close.click();
  await expect(notes()).toBeHidden();
  await expect(chip).toHaveAttribute('aria-expanded', 'false');
  await expect(chip).toBeFocused();
  // And the chip again, from the keyboard.
  await chip.press('Enter');
  await expect(notes()).toBeVisible();
});

test('notes-row-height-moves-the-page', async () => {
  await openPage('/a');
  const viewBounds = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.contentView.children.map((child) => child.getBounds())[0] ?? null);
  // The native page starts where the page area does, right under the row, whatever its height.
  const followed = async (): Promise<number> => {
    const area = async () => (await page.getByTestId('page-area').boundingBox())!;
    await expect.poll(async () => (await viewBounds())!.y).toBe(Math.round((await area()).y));
    const [row, view, box] = [(await notes().count()) > 0 ? await notes().boundingBox() : null, (await viewBounds())!, await area()];
    if (row) expect(view.y).toBeGreaterThanOrEqual(Math.round(row.y + row.height));
    expect(view.y + view.height).toBe(Math.round(box.y + box.height));
    return view.y;
  };
  const plain = await followed();
  // Cookies off alone (no device: the view fills the area): the row opens, and the page moves down.
  await r.setOverrides({ cookies: true, location: 'berlin' });
  await expect(notes()).toBeVisible();
  const open = await followed();
  expect(open).toBeGreaterThan(plain);
  // Its limits unfolded: taller, and the page follows; folded: back exactly.
  await page.getByTestId(RC.notesLimits).click();
  await expect(page.getByTestId('render-note-cookies-off')).toBeVisible();
  await expect.poll(async () => (await viewBounds())!.y).toBeGreaterThan(open);
  await followed();
  await page.getByTestId(RC.notesLimits).click();
  await expect.poll(async () => (await viewBounds())!.y).toBe(open);
  // Closed: the page has its whole area back.
  await page.getByTestId(RC.notesClose).click();
  await expect.poll(async () => (await viewBounds())!.y).toBe(plain);
});

test('status-bar-fits-the-narrowest-window', async () => {
  await openPage('/a');
  await viewportWidth(NARROW_WINDOW.width);
  // Before a reload: the longest chip there is, a lone crawler (its name and its tag) with "Reload to apply".
  await r.applyProfile({ userAgent: 'googlebot-smartphone' });
  await r.expectChips(`Googlebot smartphone · ${RELOAD_TO_APPLY_LABEL}`);
  await expect(page.getByTestId('render-reload-mark')).toBeVisible();
  const facts = await page.evaluate(() => {
    const width = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    const chips = [...document.querySelectorAll('[data-testid="status-render-profile"]')].map((chip) => {
      const text = chip.querySelector<HTMLElement>('.status-render-profile-text')!;
      return { right: chip.getBoundingClientRect().right, title: chip.getAttribute('title') ?? '', text: text.textContent ?? '', cut: text.scrollWidth > text.clientWidth, ellipsis: getComputedStyle(text).textOverflow };
    });
    // The chip clips what is inside it: its fixed parts are whole only while they end inside its padding box.
    const profileChip = document.querySelector('[data-testid="status-render-profile"]')!;
    const inner = profileChip.getBoundingClientRect().right - parseFloat(getComputedStyle(profileChip).borderRightWidth);
    const mark = document.querySelector('[data-testid="render-reload-mark"]');
    const box = mark?.getBoundingClientRect();
    return {
      innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      status: width('.status-bar').right,
      chrome: width('.chrome').width,
      workspace: width('.workspace').right,
      chips,
      // The reload mark: drawn, and inside the chip, so "Reload to apply" is still shown once the text is cut.
      reloadMark: box ? { width: box.width, inside: box.right <= inner + 0.5 } : null,
    };
  });
  // Nothing is wider than the window: the status bar, the chrome's column and the workspace end at its edge.
  expect(facts.innerWidth).toBe(NARROW_WINDOW.width);
  expect(facts.scrollWidth).toBeLessThanOrEqual(facts.innerWidth);
  expect(facts.chrome).toBeLessThanOrEqual(facts.innerWidth + 0.5);
  expect(facts.status).toBeLessThanOrEqual(facts.innerWidth + 0.5);
  expect(facts.workspace).toBeLessThanOrEqual(facts.innerWidth + 0.5);
  // The one chip inside it, cut with an ellipsis where it must, all it says in its title.
  expect(facts.chips).toHaveLength(1);
  for (const chip of facts.chips) {
    expect(chip.right).toBeLessThanOrEqual(facts.innerWidth + 0.5);
    expect(chip.ellipsis).toBe('ellipsis');
    for (const part of chip.text.split(' · ')) expect(chip.title).toContain(part);
  }
  expect(facts.reloadMark?.width).toBeGreaterThan(0);
  expect(facts.reloadMark?.inside).toBe(true);
  // specs/feedback.feature.md: share the status text's room, keeping the chip in place.
  const feedback = page.getByRole('button', { name: 'Send feedback' });
  await expect(feedback).toBeVisible();
  const layout = await feedback.evaluate((button) => {
    const text = document.querySelector('.status-text')!.getBoundingClientRect();
    const gap = button.getBoundingClientRect().left - text.right;
    const chip = document.querySelector('[data-testid="status-render-profile"]')!;
    const width = chip.getBoundingClientRect().width;
    const parent = button.parentNode!;
    const after = button.nextSibling;
    button.remove();
    const without = chip.getBoundingClientRect().width;
    parent.insertBefore(button, after);
    return { gap, width, without };
  });
  expect(layout.gap).toBeGreaterThan(0);
  expect(layout.width).toBeCloseTo(layout.without, 0);
});

test('notes-open-rule-across-a-tab-switch', async () => {
  const first = await openPage('/a');
  // Cookies off opens the row; closed by its close button, it stays closed across a tab switch.
  await r.setOverrides({ cookies: true });
  await expect(notes()).toBeVisible();
  await expect(page.getByTestId('render-change-cookies')).toBeVisible();
  await page.getByTestId(RC.notesLimits).click();
  await expect(page.getByTestId('render-note-cookies-off')).toBeVisible();
  await expect(page.getByTestId('render-note-cookies-off')).toHaveText(COOKIES_OFF_HINT);
  await page.getByTestId(RC.notesClose).click();
  await expect(notes()).toBeHidden();
  await h.menu('new-tab');
  await expect(h.strip()).toHaveCount(2);
  const second = (await r.browserState()).activeTabId!;
  await expect(notes()).toHaveCount(0);
  await h.strip().first().click();
  await expect.poll(async () => (await r.browserState()).activeTabId).toBe(first);
  await expect(r.chip()).toHaveAttribute('aria-expanded', 'false');
  await expect(notes()).toBeHidden();
  // A warning that starts to apply in the background opens the row for when its tab is shown.
  await h.strip().nth(1).click();
  await expect.poll(async () => (await r.browserState()).activeTabId).toBe(second);
  await setOverridesOf(second, { ...DEFAULT_TAB_OVERRIDES, cookiesDisabled: true });
  await setOverridesOf(first, DEFAULT_TAB_OVERRIDES);
  await expect(notes()).toBeVisible();
  await setOverridesOf(first, { ...DEFAULT_TAB_OVERRIDES, cookiesDisabled: true });
  await h.strip().first().click();
  await expect.poll(async () => (await r.browserState()).activeTabId).toBe(first);
  await expect(notes()).toBeVisible();
  await expect(r.chip()).toHaveAttribute('aria-expanded', 'true');
});

test('notes-palette-and-drawer-together', async () => {
  await openPage('/a');
  await r.setOverrides({ cookies: true });
  await expect(notes()).toBeVisible();
  await h.menu(DEVTOOLS_MENU_ID);
  await expect(page.getByTestId('devtools')).toBeVisible();
  await h.press('chrome', 'K', ['mod']);
  // The palette is whole inside the column under the notes row, or it closed and said why: never clipped.
  const palette = page.getByTestId('command-palette');
  await expect.poll(async () => (await palette.count()) > 0 || (await page.getByTestId('command-palette-status').textContent()) === PALETTE_TOO_SHORT_MESSAGE).toBe(true);
  if ((await palette.count()) > 0) {
    await palette.evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
    const facts = await page.locator('.page-column').evaluate((el) => {
      const box = el.getBoundingClientRect();
      const bottom = box.bottom - parseFloat(getComputedStyle(el).paddingBottom);
      const card = el.querySelector('[data-testid="command-palette"]')!.getBoundingClientRect();
      const row = document.querySelector('[data-testid="render-notes"]')!.getBoundingClientRect();
      return { inside: card.top >= box.top - 0.5 && card.bottom <= bottom + 0.5, belowNotes: card.top >= row.bottom - 0.5 };
    });
    expect(facts).toEqual({ inside: true, belowNotes: true });
  }
  // Growing the drawer to its most: the palette closes with the message rather than being cut.
  if ((await palette.count()) > 0) {
    await page.getByTestId('devtools-resize').evaluate((el) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true })));
    await expect(palette).toHaveCount(0);
    await expect(page.getByTestId('command-palette-status')).toHaveText(PALETTE_TOO_SHORT_MESSAGE);
  }
  await expect(notes()).toBeVisible();
});

test('a-note-opening-after-the-palette-leaves-it-whole-or-closes-it', async () => {
  await openPage('/a');
  await expect(notes()).toHaveCount(0);
  await h.press('chrome', 'K', ['mod']);
  const palette = page.getByTestId('command-palette');
  await expect(palette).toBeVisible();
  await palette.evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
  // Cookies off, from the menu in main: the row opens by itself and takes its height from the column the palette is in.
  await r.setOverrides({ cookies: true });
  await expect(notes()).toBeVisible();
  const status = page.getByTestId('command-palette-status');
  // The palette's resize observer has had its turn (two frames) before the palette is judged.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
  if ((await palette.count()) > 0) {
    // Still open: whole inside the column's content box, under the row. Never clipped.
    const facts = await page.locator('.page-column').evaluate((el) => {
      const box = el.getBoundingClientRect();
      const bottom = box.bottom - parseFloat(getComputedStyle(el).paddingBottom);
      const card = el.querySelector('[data-testid="command-palette"]')!.getBoundingClientRect();
      const row = document.querySelector('[data-testid="render-notes"]')!.getBoundingClientRect();
      return { inside: card.top >= box.top - 0.5 && card.bottom <= bottom + 0.5, belowNotes: card.top >= row.bottom - 0.5 };
    });
    expect(facts).toEqual({ inside: true, belowNotes: true });
  } else {
    await expect(status).toHaveText(PALETTE_TOO_SHORT_MESSAGE);
  }
});

test('notes-over-settings', async () => {
  await openPage('/a');
  await r.setOverrides({ cookies: true });
  await expect(notes()).toBeVisible();
  await page.getByTestId(SETTINGS_BUTTON.testId).click();
  await expect(page.getByTestId('settings-view')).toBeVisible();
  // The row still shows, above the column that holds Settings.
  await expect(notes()).toBeVisible();
  const [row, settings] = await Promise.all([notes().boundingBox(), page.getByTestId('settings-view').boundingBox()]);
  expect(settings!.y).toBeGreaterThanOrEqual(row!.y + row!.height - 0.5);
});

test('notes-row-never-widens-the-page-sheet', async () => {
  await openPage('/a');
  if ((await page.getByTestId('seo-sidebar').getAttribute('data-open')) !== 'true') await page.getByTestId('seo-toggle').click();
  await expect(page.getByTestId('seo-sidebar')).toHaveAttribute('data-open', 'true');
  // The chrome laid out at the window's minimum width (as workspace.e2e.ts narrow-window-keeps-the-sheets-whole).
  const height = (await page.evaluate(() => innerHeight)) || 800;
  await page.setViewportSize({ width: NARROW_WINDOW.width, height });
  const widths = () =>
    page.evaluate(() => ({
      sheet: Math.round(document.querySelector('.page-sheet')!.getBoundingClientRect().width),
      seo: Math.round(document.querySelector('.seo-panel')!.getBoundingClientRect().width),
    }));
  await expect.poll(async () => (await widths()).sheet).toBe(PAGE_MIN_WIDTH);
  const before = await widths();
  // A crawler profile and cookies off, not reloaded: the notes row opens with three cells, then with its
  // long notes unfolded.
  await r.applyProfile({ device: 'phone', userAgent: 'googlebot-smartphone' });
  await r.setOverrides({ cookies: true });
  await expect(notes()).toBeVisible();
  await expect.poll(widths).toEqual(before);
  await page.getByTestId(RC.notesLimits).click();
  await expect(page.getByTestId('render-note-crawler')).toHaveText(CRAWLER_HONESTY_NOTE);
  // The row wraps inside the sheet, and the sheets keep their widths.
  await expect.poll(widths).toEqual(before);
  const fits = await notes().evaluate((el) => el.getBoundingClientRect().right <= document.querySelector('.page-sheet')!.getBoundingClientRect().right + 0.5);
  expect(fits).toBe(true);
});
