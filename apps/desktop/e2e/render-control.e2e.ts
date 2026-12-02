// Specs: specs/render-profile.spec.ts (RENDER_CONTROL_TEST_IDS, RENDER_STATUS_TEXT, RENDER_RESET_LABELS, RENDER_CUSTOM_FIELD_LABELS,
// NOT_THE_REAL_CRAWLER_LABEL, RELOAD_TO_APPLY_LABEL), specs/browser-menu.spec.ts (BROWSER_MENU_IDS), specs/browser.spec.ts
// (browser.popupRenderMenu, BrowserState.renderCustomRequest), specs/command-palette.spec.ts (PALETTE_TOO_SHORT_MESSAGE)
// Acceptance: specs/render-profile.feature.md (The render control; The notes row; The custom field), the Browser-menu plan's D6.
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
import { NARROW_WINDOW } from '@app/specs/workspace-layout.spec';
import {
  COOKIES_OFF_HINT,
  CRAWLER_HONESTY_NOTE,
  DEFAULT_TAB_OVERRIDES,
  NOT_THE_REAL_CRAWLER_LABEL,
  PROFILE_FAILED_NOTE,
  RELOAD_TO_APPLY_LABEL,
  RENDER_CUSTOM_FIELD_LABELS,
  RENDER_RESET_LABELS,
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
const notesToggle = () => page.getByTestId(RC.notesToggle);

test('render-control-opens-the-render-menu', async () => {
  await openPage('/a');
  await r.spyOnPopups();
  const control = r.control();
  await expect(control).toHaveAttribute('aria-haspopup', 'menu');
  await expect(control).toHaveAccessibleName('Render profile');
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
  // With a profile, the chip opens the same menu, and keeps focus after it.
  await r.applyProfile({ js: true });
  const before = (await r.popups()).length;
  await r.chip().click();
  await expect.poll(async () => (await r.popups()).length).toBe(before + 1);
  await expect(r.chip()).toBeFocused();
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
  await expect(r.chip()).toBeFocused();
  // Custom location…: latitude first, then Set: the tab's location.
  await r.choosePopupItem(ids.locationOption.custom);
  await r.chip().click();
  await expect(page.getByTestId(RC.customLatitude)).toBeFocused();
  await page.getByTestId(RC.customLatitude).fill('48.8566');
  await page.getByTestId(RC.customLongitude).fill('2.3522');
  await page.getByTestId(RC.customAccuracy).fill('50');
  await page.getByTestId(RC.customSet).click();
  await expect.poll(async () => (await r.activeTabState()).tabOverrides.geolocation).toEqual({ latitude: 48.8566, longitude: 2.3522, accuracy: 50 });
  await r.expectSummary('Location 48.85660, 2.35220', 'contains');
});

test('reload-to-apply', async () => {
  const id = await openPage('/a');
  await r.roomy();
  await r.applyProfile({ device: 'phone', userAgent: 'mobile' });
  const reload = page.getByTestId(RC.reload);
  await expect(reload).toHaveText(RELOAD_TO_APPLY_LABEL);
  await expect(r.chip()).toHaveAccessibleName(`Render profile: Phone 412×915 · Mobile browser · ${RELOAD_TO_APPLY_LABEL}`);
  const before = requests.filter((q) => q.path === '/a').length;
  await reload.click();
  await expect.poll(() => requests.filter((q) => q.path === '/a').length).toBeGreaterThan(before);
  await expect(reload).toHaveCount(0);
  expect(await h.run(id, 'navigator.userAgent')).toContain('Mobile');
});

test('failure-states', async () => {
  const tabId = await openPage('/a');
  const contents = await contentsOf('/a');
  // Overrides only, refused: a danger chip, "not applied", announced on its own; the notes row opens.
  await refuse(contents, 'Emulation.setGeolocationOverride');
  await r.setOverrides({ location: 'berlin' });
  await expect.poll(async () => (await r.activeTabState()).overridesStatus).toBe('failed');
  await expect(r.chip()).toHaveAttribute('data-failed', 'true');
  await r.expectSummary('Location 52.52000, 13.40500 · not applied');
  await expect(page.getByTestId(RC.status)).toHaveText(RENDER_STATUS_TEXT.overridesFailed);
  await expect(page.getByTestId(RC.reset)).toHaveAccessibleName(RENDER_RESET_LABELS.overrides);
  await expect(notes()).toBeVisible();
  await expect(page.getByTestId('render-note-overrides-failed')).toHaveText(TAB_OVERRIDES_FAILED_NOTE);
  // A profile refused too: both announced, each in its own words, and its note.
  await refuse(contents, 'Emulation.setScriptExecutionDisabled');
  await r.applyProfile({ js: true });
  await expect.poll(async () => (await r.activeTabState()).renderProfile?.status).toBe('failed');
  await expect(page.getByTestId(RC.status)).toHaveText(`${RENDER_STATUS_TEXT.profileFailed}. ${RENDER_STATUS_TEXT.overridesFailed}`);
  await r.expectSummary('JavaScript off · not applied', 'contains');
  await expect(page.getByTestId('render-note-profile-failed')).toHaveText(PROFILE_FAILED_NOTE);
  await expect(page.getByTestId(RC.reset)).toHaveAccessibleName(RENDER_RESET_LABELS.profile);
  // A failed profile offers no Reload to apply.
  await expect(page.getByTestId(RC.reload)).toHaveCount(0);
  expect(tabId).toBeGreaterThan(0);
});

test('crawler-tag-with-notes-closed', async () => {
  await openPage('/a');
  await r.roomy();
  await r.applyProfile({ device: 'phone', userAgent: 'googlebot-smartphone' });
  // The tag is on the chip with the notes row closed (a crawler does not open it); its text is said apart.
  await expect(page.getByTestId(RC.crawler)).toHaveText(NOT_THE_REAL_CRAWLER_LABEL);
  await expect(page.getByTestId(RC.status)).toHaveText(RENDER_STATUS_TEXT.crawler);
  await expect(notes()).toBeHidden();
  await expect(notesToggle()).toHaveAttribute('aria-expanded', 'false');
  // The toggle shows the caveat in full.
  await notesToggle().click();
  await expect(notes()).toBeVisible();
  await expect(page.getByTestId('render-note-crawler')).toHaveText(CRAWLER_HONESTY_NOTE);
  await expect(page.getByTestId(RC.crawler)).toBeVisible();
});

test('folded-chip-keeps-its-name', async () => {
  await openPage('/a');
  await r.roomy();
  // Pinned last (a later edit makes it the tab's own again).
  await r.applyProfile({ device: 'phone', userAgent: 'googlebot-smartphone', network: 'slow-3g', pin: true });
  await expect(page.getByTestId(RC.pin)).toBeVisible();
  await expect(page.getByTestId(RC.reload)).toBeVisible();
  const name = await r.chip().getAttribute('aria-label');
  const header = page.getByTestId('page-header');
  await expect(r.control()).toHaveAttribute('data-folded', 'false');
  await header.evaluate((el) => el.style.setProperty('width', '320px'));
  try {
    // Folded: the icon with its warning and pin marks, Reload to apply an icon button; the name and tooltip unchanged.
    await expect(r.control()).toHaveAttribute('data-folded', 'true');
    await expect(r.chip()).toHaveAttribute('aria-label', name!);
    await expect(r.chip()).toHaveAttribute('title', name!);
    await expect(r.summary()).toHaveCount(0);
    await expect(page.getByTestId(RC.warning)).toBeVisible();
    await expect(page.getByTestId(RC.pin)).toBeVisible();
    await expect(page.getByTestId(RC.crawler)).toHaveCount(0);
    await expect(page.getByTestId(RC.reload)).toHaveAccessibleName(RELOAD_TO_APPLY_LABEL);
    // Every button of the control is whole inside the header, Reset included.
    const whole = await header.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return [...el.querySelectorAll('[data-testid="render-control"] button')].every((b) => {
        const rect = b.getBoundingClientRect();
        return rect.left >= box.left - 0.5 && rect.right <= box.right + 0.5 && rect.width > 0;
      });
    });
    expect(whole).toBe(true);
    await expect(page.getByTestId(RC.reset)).toBeVisible();
  } finally {
    await header.evaluate((el) => el.style.removeProperty('width'));
  }
  // Room again: it unfolds.
  await expect(r.control()).toHaveAttribute('data-folded', 'false');
  await expect(r.summary()).toBeVisible();
});

test('notes-open-rule-across-a-tab-switch', async () => {
  const first = await openPage('/a');
  // Cookies off opens the row; closed by its toggle, it stays closed across a tab switch.
  await r.setOverrides({ cookies: true });
  await expect(notes()).toBeVisible();
  await expect(page.getByTestId('render-note-cookies-off')).toHaveText(COOKIES_OFF_HINT);
  await notesToggle().click();
  await expect(notes()).toBeHidden();
  await h.menu('new-tab');
  await expect(h.strip()).toHaveCount(2);
  const second = (await r.browserState()).activeTabId!;
  await expect(notes()).toHaveCount(0);
  await h.strip().first().click();
  await expect.poll(async () => (await r.browserState()).activeTabId).toBe(first);
  await expect(notesToggle()).toHaveAttribute('aria-expanded', 'false');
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
  // A crawler profile and cookies off, reloaded: the notes row opens with two long notes, and the chip has a
  // long summary. (Reloaded, so the status bar's profile chip loses "Reload to apply": unreloaded, its chips
  // are wider than this window by themselves.)
  await r.applyProfile({ device: 'phone', userAgent: 'googlebot-smartphone' });
  await r.setOverrides({ cookies: true });
  await page.getByTestId(RC.reload).click();
  await expect(page.getByTestId(RC.reload)).toHaveCount(0);
  await expect(notes()).toBeVisible();
  await expect(page.getByTestId('render-note-crawler')).toHaveText(CRAWLER_HONESTY_NOTE);
  // The row wraps inside the sheet; the sheets keep their widths, and the chip folds to fit the header.
  await expect.poll(widths).toEqual(before);
  await expect(r.control()).toHaveAttribute('data-folded', 'true');
  const fits = await notes().evaluate((el) => el.getBoundingClientRect().right <= document.querySelector('.page-sheet')!.getBoundingClientRect().right + 0.5);
  expect(fits).toBe(true);
});
