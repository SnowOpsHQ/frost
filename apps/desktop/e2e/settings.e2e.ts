// Specs: specs/account-settings.spec.ts (SETTINGS_MENU, SETTINGS_BUTTON, ACCOUNT_SETTINGS_TEXT, GSC_SETTINGS_TEXT), specs/account-state.schema.ts
// (ACCOUNT_CONFIG_ENV, AccountStateSchema), specs/account-api.schema.ts (requestFingerprint, DesktopAuthorizeQuerySchema),
// specs/telemetry-consent.schema.ts (TELEMETRY_CONFIG_ENV, TelemetryStateSchema), specs/gsc.schema.ts (GSC_SCOPE, GscStatusSchema)
// Acceptance: specs/account-settings.feature.md (End to end; the row's button: settings-opens-from-the-rail-button, settings-button-tab-order;
// UI polish round 2: settings-nav-follows-scroll, settings-fits-default-and-narrow, settings-unconfigured-build) ·
// specs/data-sources.feature.md (settings-data-sources-gated) · specs/browser-polish.feature.md (History retention) · review focus "Telemetry UI matches behaviour", the in-app
// sign-in confirmation · specs/diagnostics.feature.md (End to end: export-diagnostics-saves-reviewed-report;
// specs/diagnostics.spec.ts DIAGNOSTICS_TEXT, DIAGNOSTICS_REPORT_HEADER, DIAGNOSTICS_FORBIDDEN_CHARS)
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { ACCOUNT_SETTINGS_TEXT, SETTINGS_BUTTON, SETTINGS_MENU, SETTINGS_SECTIONS } from '@app/specs/account-settings.spec';
import { DesktopAuthorizeQuerySchema, requestFingerprint } from '@app/specs/account-api.schema';
import { ACCOUNT_CONFIG_ENV, AccountStateSchema, type AccountState } from '@app/specs/account-state.schema';
import { HISTORY_MENU_ID, HISTORY_RETENTIONS } from '@app/specs/browser-polish.spec';
import { LEGAL_GATE_NOTE } from '@app/specs/data-sources.spec';
import { DIAGNOSTICS_FORBIDDEN_CHARS, DIAGNOSTICS_REPORT_HEADER, DIAGNOSTICS_TEXT } from '@app/specs/diagnostics.spec';
import { GSC_SCOPE, GscStatusSchema, type GscStatus } from '@app/specs/gsc.schema';
import { IPC_BRIDGE_KEY } from '@app/specs/ipc-transport.spec';
import { TELEMETRY_CONFIG_ENV, TelemetryStateSchema, type TelemetryState } from '@app/specs/telemetry-consent.schema';
import { NARROW_WINDOW } from '@app/specs/workspace-layout.spec';
import { TITLE_BAR_OVERLAY_COLOURS } from '@app/specs/title-bar.spec';
import { startFakeBackend, type FakeBackend } from './fake-backend';
import { startFakeGoogle, type FakeGoogle } from './fake-google';
import { startFakeTelemetry, type FakeTelemetry } from './fake-telemetry';
import { closeApp, launchApp, startLoopbackServer } from './harness';
import { chromeHelpers, cutText, themeColourTransitions } from './helpers';

test.describe.configure({ mode: 'serial' });

let backend: FakeBackend;
let google: FakeGoogle;
let telemetry: FakeTelemetry;
let site: { origin: string; close(): Promise<void> };
let profile: string;
let app: ElectronApplication | undefined;
let page: Page;
const { go, contentsIdAt, run, menu, press, chromeCaughtUp } = chromeHelpers(
  () => app!,
  () => page,
);

/** Launches on the suite's profile with every fake configured and `shell.openExternal` replaced by a recorder. */
async function launch(): Promise<void> {
  ({ app, page } = await launchApp([], {
    userDataDir: profile,
    env: {
      [ACCOUNT_CONFIG_ENV.apiBaseUrl]: backend.origin,
      [ACCOUNT_CONFIG_ENV.entitlementJwks]: JSON.stringify(backend.jwks),
      [TELEMETRY_CONFIG_ENV.otelEndpoint]: telemetry.otelEndpoint,
      [TELEMETRY_CONFIG_ENV.sentryDsn]: telemetry.sentryDsn,
      ...google.env,
    },
  }));
  await page.waitForLoadState('domcontentloaded');
  await app.evaluate(({ shell }) => {
    const opened: string[] = [];
    (globalThis as unknown as { __frostOpened: string[] }).__frostOpened = opened;
    shell.openExternal = async (url: string) => {
      opened.push(url);
    };
  });
  // The chrome has its first state (a palette or menu request before that would read as history).
  await chromeCaughtUp();
}

const openedUrls = (): Promise<string[]> => app!.evaluate(() => [...(globalThis as unknown as { __frostOpened: string[] }).__frostOpened]);

/** Reads a procedure from the chrome page (to check main agrees with what the view shows). */
async function query(name: string): Promise<unknown> {
  const response = (await page.evaluate(
    ([key, envelope]) => (window as unknown as Record<string, { invoke(e: unknown): Promise<unknown> }>)[key as string]!.invoke(envelope),
    [IPC_BRIDGE_KEY, { type: 'query', path: name }] as const,
  )) as { result?: { data: unknown }; error?: unknown };
  if (!response.result) throw new Error(`${name} failed: ${JSON.stringify(response.error)}`);
  return response.result.data;
}
const accountState = async (): Promise<AccountState> => AccountStateSchema.parse(await query('account.state'));
const telemetryState = async (): Promise<TelemetryState> => TelemetryStateSchema.parse(await query('telemetry.state'));
const gscStatus = async (): Promise<GscStatus> => GscStatusSchema.parse(await query('gsc.status'));

const settings = () => page.getByTestId('settings-view');
const history = () => page.getByTestId('history-view');
const gear = () => page.getByTestId(SETTINGS_BUTTON.testId);
const toggle = (channel: 'usage' | 'errors') => page.getByTestId(`telemetry-toggle-${channel}`);
const viewHeight = () => app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.contentView.children[0]?.getBounds().height ?? 0);

/** Runs a palette action by clicking its option. */
async function palette(actionId: string, query: string): Promise<void> {
  await press('chrome', 'K', ['mod']);
  await expect(page.getByTestId('command-palette')).toBeVisible();
  await page.getByTestId('command-palette-input').fill(query);
  await page.locator(`[data-testid="command-palette-option"][data-action="${actionId}"]`).click();
  await expect(page.getByTestId('command-palette')).toHaveCount(0);
}

test.beforeAll(async () => {
  backend = await startFakeBackend();
  google = await startFakeGoogle();
  telemetry = await startFakeTelemetry();
  site = await startLoopbackServer();
  google.sites = [{ siteUrl: `${site.origin}/`, permissionLevel: 'siteOwner' }];
  profile = await mkdtemp(path.join(tmpdir(), 'frost-e2e-settings-'));
  await launch();
});

test.afterAll(async () => {
  await closeApp(app);
  await backend?.close();
  await google?.close();
  await telemetry?.close();
  await site?.close();
  if (profile) await rm(profile, { recursive: true, force: true });
});

// specs/margin.feature.md, Relief selection
test('relief-settings-menu', async () => {
  await openSettled();
  await page.getByTestId('settings-nav-locations').click();
  await page.getByTestId('location-add').click();
  const scheme = page.getByTestId('location-scheme');
  const open = page.locator('select:open');
  const saved = await scheme.inputValue();
  await expect(scheme).toHaveCSS('appearance', 'base-select');
  await scheme.click();
  await expect(open).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(open).toHaveCount(0);
  await expect(scheme).toBeFocused();
  await expect(scheme).toHaveValue(saved);
  await page.keyboard.press('Space');
  await expect(open).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(scheme).not.toHaveValue(saved);
  try {
    await page.emulateMedia({ forcedColors: 'active' });
    await expect(scheme).toHaveCSS('appearance', 'auto');
  } finally {
    await page.emulateMedia({ forcedColors: null });
  }
  await page.getByTestId('location-cancel').click();
  await page.getByTestId('settings-close').click();
});

/** One of Appearance's three themes. */
const theme = (name: 'System' | 'Light' | 'Dark') => page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name });

// specs/margin.feature.md, App Settings
test('theme-colours-change-together in the SEO Rail, Start View and App Settings', async () => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.getByTestId('start-view')).toBeVisible();
  try {
    expect(await themeColourTransitions(page, 'dark', () => page.emulateMedia({ colorScheme: 'dark' }))).toEqual([]);
    await gear().click();
    await theme('Light').focus();
    expect(await themeColourTransitions(page, 'light', () => theme('Light').press('Space'))).toEqual([]);
    await expect(theme('Light')).toBeFocused();
    await theme('System').click();
    await page.getByTestId('settings-close').click();
  } finally {
    await page.emulateMedia({ colorScheme: null, reducedMotion: null });
  }
});

// specs/margin.feature.md, App Settings
test('theme-follows-system-until-overridden', async () => {
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.emulateMedia({ colorScheme: 'light' });
  await gear().click();
  await expect(theme('System')).toBeChecked();
  const light = await background();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(background).not.toBe(light);
  const dark = await background();
  await theme('Light').click();
  await expect.poll(background).toBe(light);
  await page.emulateMedia({ colorScheme: 'light' });
  await theme('Dark').click();
  await expect.poll(background).toBe(dark);
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  await theme('System').click();
  await expect.poll(background).toBe(light);
  await page.emulateMedia({ colorScheme: null });
  await page.getByTestId('settings-close').click();
});

test('theme-survives-reload', async () => {
  await gear().click();
  await theme('Dark').click();
  await page.reload();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  await gear().click();
  await expect(theme('Dark')).toBeChecked();
  await closeApp(app);
  app = undefined;
  await launch();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  await gear().click();
  await expect(theme('Dark')).toBeChecked();
  await theme('System').click();
  await page.getByTestId('settings-close').click();
});

test('theme-respects-forced-colors', async () => {
  await gear().click();
  await theme('Dark').click();
  try {
    await page.emulateMedia({ forcedColors: 'active', colorScheme: 'light' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light', { timeout: 2000 });
    await expect(theme('Dark')).toBeChecked();
    await page.emulateMedia({ forcedColors: 'none', colorScheme: 'light' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  } finally {
    await page.emulateMedia({ forcedColors: null, colorScheme: null });
  }
  await theme('System').click();
  await page.getByTestId('settings-close').click();
});

// specs/margin.feature.md. The Chrome Row can change color independently of the active site.
test('theme-keeps-page-appearance', async () => {
  const url = `${site.origin}/appearance`;
  await go(url);
  const id = await contentsIdAt(url);
  await expect.poll(viewHeight).toBeGreaterThan(0);
  await run(id, 'document.body.append(...Array.from({length: 200}, () => document.createElement("br"))); window.scrollTo(0, 560)');
  const state = () => run(id, '({ dark: matchMedia("(prefers-color-scheme: dark)").matches, start: performance.timeOrigin, y: scrollY })');
  const before = await state();
  expect(before).toMatchObject({ y: 560 });
  await gear().click();
  for (const choice of ['Dark', 'Light', 'System'] as const) {
    await theme(choice).click();
    expect(await state()).toEqual(before);
  }
  await page.keyboard.press('Escape');
  await expect.poll(viewHeight).toBeGreaterThan(0);
  expect(await state()).toEqual(before);
});

test('theme-matches-window-controls', async () => {
  test.skip(process.platform !== 'win32', 'Only Windows draws the colored caption overlay');
  // Record the real call after it succeeds. Restore the method even on a failed assertion.
  await app!.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]!;
    const original = win.setTitleBarOverlay;
    const record = { last: {}, restore: () => { win.setTitleBarOverlay = original; } };
    Object.assign(globalThis, { __frostCaption: record });
    win.setTitleBarOverlay = function (options) {
      original.call(this, options);
      record.last = options;
    };
  });
  try {
    await gear().click();
    for (const choice of ['Dark', 'Light', 'System'] as const) {
      await theme(choice).click();
      const dark = choice === 'System' ? await app!.evaluate(({ nativeTheme }) => nativeTheme.shouldUseDarkColors) : choice === 'Dark';
      await expect.poll(() => app!.evaluate(() => (globalThis as unknown as { __frostCaption: { last: object } }).__frostCaption.last))
        .toEqual(TITLE_BAR_OVERLAY_COLOURS[dark ? 'dark' : 'light']);
    }
    await page.keyboard.press('Escape');
  } finally {
    await app!.evaluate(() => {
      const g = globalThis as unknown as { __frostCaption?: { restore(): void } };
      g.__frostCaption?.restore();
      delete g.__frostCaption;
    });
  }
});

test('settings-opens-from-palette-and-menu', async () => {
  await palette('settings.open', 'settings');
  await expect(settings()).toBeVisible();
  await expect(page.locator('#settings-section-account')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(settings()).toHaveCount(0);

  // Mod+, is the menu item's accelerator (a synthetic key event does not reach the native menu, so its
  // item is clicked, as the History suite does for Mod+Y).
  const accelerator = await app!.evaluate(({ Menu }, id) => Menu.getApplicationMenu()?.getMenuItemById(id)?.accelerator ?? null, SETTINGS_MENU.id);
  expect(accelerator).toBe('CmdOrCtrl+,');
  await menu(SETTINGS_MENU.id);
  await expect(settings()).toBeVisible();
  await expect(page.locator('#settings-section-account')).toBeFocused();
  await page.getByTestId('settings-close').click();
  await expect(settings()).toHaveCount(0);

  // The menu item itself; History and Settings never show together.
  await menu(SETTINGS_MENU.id);
  await expect(settings()).toBeVisible();
  await menu(HISTORY_MENU_ID);
  await expect(history()).toBeVisible();
  await expect(settings()).toHaveCount(0);
  await palette('settings.telemetry', 'telemetry settings');
  await expect(settings()).toBeVisible();
  await expect(history()).toHaveCount(0);
  await expect(page.locator('#settings-section-telemetry')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(settings()).toHaveCount(0);
});

test('settings-opens-from-the-rail-button', async () => {
  await expect(gear()).toBeVisible();
  await expect(gear()).toHaveAccessibleName(SETTINGS_BUTTON.label);
  await expect(gear()).toHaveAttribute('title', SETTINGS_BUTTON.title);
  await gear().click();
  await expect(settings()).toBeVisible();
  await expect(page.locator('#settings-section-account')).toBeFocused();
  // Another section, then the gear again: it asks again (focus returns to Account); it does not close the sheet.
  await page.getByTestId('settings-nav-telemetry').click();
  await expect(page.locator('#settings-section-telemetry')).toBeFocused();
  await gear().click();
  await expect(page.locator('#settings-section-account')).toBeFocused();
  await expect(settings()).toBeVisible();
  // Esc closes it, as it does for every other way in.
  await page.keyboard.press('Escape');
  await expect(settings()).toHaveCount(0);
});

test('settings-button-tab-order', async () => {
  const previous = page.getByTestId('seo-rail').locator('button:visible').nth(-3);
  await previous.focus();
  await page.keyboard.press('Tab');
  await expect(gear()).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(previous).toBeFocused();
  // Enter on it opens the sheet like a click does (a plain button).
  await gear().focus();
  await page.keyboard.press('Enter');
  await expect(settings()).toBeVisible();
  await expect(page.locator('#settings-section-account')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(settings()).toHaveCount(0);
});

test('settings-sheet-not-covered-by-page', async () => {
  const url = `${site.origin}/page`;
  await go(url);
  await contentsIdAt(url);
  await expect.poll(viewHeight).toBeGreaterThan(0);
  // A new document closes Settings: the chrome has to know this one first.
  await chromeCaughtUp();
  await menu(SETTINGS_MENU.id);
  await expect(settings()).toBeVisible();
  // The page's view is laid out zero-high: nothing is drawn over the sheet.
  await expect.poll(viewHeight).toBe(0);
  const sheet = (await settings().boundingBox())!;
  expect(sheet.height).toBeGreaterThan(200);
  await page.keyboard.press('Escape');
  await expect.poll(viewHeight).toBeGreaterThan(0);
});

const current = () => page.locator('.settings-nav-item[aria-current="true"]');
/** Opens Settings from the gear and waits until every section has answered (their heights settle). */
async function openSettled(): Promise<void> {
  if ((await settings().count()) === 0) await gear().click();
  await expect(settings()).toBeVisible();
  await expect(page.getByTestId('settings-content')).not.toContainText('Loading…');
}

test('settings-nav-follows-scroll', async () => {
  await openSettled();
  await expect(current()).toHaveCount(1);
  await expect(current()).toHaveAttribute('data-testid', 'settings-nav-account');
  const content = page.getByTestId('settings-content');
  // Scrolled to the end: Locations is current, Account is not.
  await content.evaluate((box) => box.scrollTo({ top: box.scrollHeight }));
  await expect(current()).toHaveAttribute('data-testid', 'settings-nav-locations');
  await expect(page.getByTestId('settings-nav-account')).not.toHaveAttribute('aria-current');
  // Data sources' heading at the top of the content: Data sources.
  await content.evaluate((box) => {
    const heading = box.querySelector('#settings-section-data-sources')!;
    box.scrollTop += heading.getBoundingClientRect().top - box.getBoundingClientRect().top;
  });
  await expect(current()).toHaveAttribute('data-testid', 'settings-nav-data-sources');
  // A click marks its section and focuses its heading; one on Locations (which cannot reach the top) too.
  await page.getByTestId('settings-nav-telemetry').click();
  await expect(current()).toHaveAttribute('data-testid', 'settings-nav-telemetry');
  await expect(page.locator('#settings-section-telemetry')).toBeFocused();
  await page.getByTestId('settings-nav-locations').click();
  await expect(page.locator('#settings-section-locations')).toBeFocused();
  await expect(current()).toHaveAttribute('data-testid', 'settings-nav-locations');
  await expect(current()).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(settings()).toHaveCount(0);
});

test('settings-fits-default-and-narrow', async () => {
  // A page with the SEO sidebar open (its sheet beside the page column), as at the narrow window.
  const url = `${site.origin}/page`;
  await go(url);
  await contentsIdAt(url);
  if ((await page.getByTestId('seo-sidebar').getAttribute('data-open')) !== 'true') await page.getByTestId('seo-toggle').click();
  await expect(page.getByTestId('seo-panel')).toBeVisible();
  const before = page.viewportSize() ?? (await page.evaluate(() => ({ width: innerWidth, height: innerHeight })));
  try {
    for (const width of [1280, NARROW_WINDOW.width]) {
      await page.setViewportSize({ width, height: 800 });
      await openSettled();
      const retention = page.getByTestId('history-retention');
      const group = page.getByTestId('history-settings').locator('.settings-segmented');
      await group.scrollIntoViewIfNeeded();
      await expect(retention).toHaveCount(HISTORY_RETENTIONS.length);
      // No text cut anywhere in History or Data sources, and nothing scrolls sideways.
      expect(await cutText(page.getByTestId('history-settings')), `history at ${width}`).toEqual([]);
      expect(await cutText(page.getByTestId('telemetry-section')), `telemetry at ${width}`).toEqual([]);
      expect(await cutText(page.getByTestId('data-sources-section')), `data sources at ${width}`).toEqual([]);
      expect(await page.getByTestId('settings-content').evaluate((box) => box.scrollWidth - box.clientWidth), `content at ${width}`).toBeLessThanOrEqual(0);
      // The control stays inside its row card.
      const card = (await group.evaluate((el) => {
        const outer = el.closest('.row-card-row')!.getBoundingClientRect();
        const inner = el.getBoundingClientRect();
        return { left: inner.left - outer.left, right: outer.right - inner.right };
      }))!;
      expect(card.left, `left inside at ${width}`).toBeGreaterThanOrEqual(0);
      expect(card.right, `right inside at ${width}`).toBeGreaterThanOrEqual(0);
      const tops = await retention.evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().top)));
      const label = page.locator('#history-retention-label');
      const labelBox = (await label.boundingBox())!;
      const groupBox = (await group.boundingBox())!;
      if (width === 1280) {
        // The default: four in one line, beside the label (one row card).
        expect(new Set(tops).size, 'one line').toBe(1);
        expect(Math.abs(groupBox.y + groupBox.height / 2 - (labelBox.y + labelBox.height / 2)), 'beside the label').toBeLessThanOrEqual(2);
        // A gated provider is one compact line: its name and why on one line.
        for (const row of await page.locator('.settings-data-source-unavailable').all()) {
          const [name, why] = [(await row.locator('.settings-toggle-label').boundingBox())!, (await row.getByTestId('data-source-reason').boundingBox())!];
          expect(Math.abs(name.y - why.y), 'the reason on the name\'s line').toBeLessThanOrEqual(3);
        }
      } else {
        // The narrow window: under the label, two by two.
        expect(groupBox.y, 'under the label').toBeGreaterThanOrEqual(labelBox.y + labelBox.height - 1);
        expect(new Set(tops).size, 'two lines').toBe(2);
      }
      await page.keyboard.press('Escape');
      await expect(settings()).toHaveCount(0);
    }
  } finally {
    await page.setViewportSize(before);
  }
});

// specs/account-settings.feature.md (App Settings in a compact Page Column)
test('settings-compact-controls', async () => {
  const before = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  if ((await page.getByTestId('seo-sidebar').getAttribute('data-open')) !== 'true') await page.getByTestId('seo-toggle').click();
  try {
    await page.setViewportSize({ width: NARROW_WINDOW.width, height: 540 });
    await openSettled();
    const rows = (selector: string) => settings().locator(selector).evaluateAll((items) => new Set(items.map((el) => el.getBoundingClientRect().y)).size);
    expect(await rows('[data-theme-choice]')).toBe(1);
    expect(await rows('[data-testid="history-retention"]')).toBe(2);
    expect(await rows('.settings-nav-item')).toBeLessThanOrEqual(Math.ceil((await settings().locator('.settings-nav-item').count()) / 3));
    // The three group captions are intentionally screen-reader-only here.
    for (const section of await settings().locator('.settings-nav-item').all()) {
      await expect(section).toBeInViewport({ ratio: 1 });
      expect(await section.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    }
    expect(await settings().locator('.settings-body').evaluate((el) => el.querySelector('.settings-content')!.clientHeight / el.clientHeight)).toBeGreaterThan(0.6);
  } finally {
    await page.getByTestId('settings-close').click();
    await page.setViewportSize(before);
  }
});

test('settings-keyboard-choices', async () => {
  await openSettled();
  await theme('System').click();
  const modes = page.getByTestId('ai-checks-section').getByRole('radiogroup');
  await expect(modes.getByRole('radio')).toHaveCount(3);
  await expect(modes.getByRole('listitem')).toHaveCount(0);
  await theme('System').press('ArrowLeft');
  await expect(theme('Dark')).toBeFocused();
  await expect(theme('Dark')).toBeChecked();
  await page.keyboard.press('ArrowDown');
  await expect(theme('System')).toBeChecked();
  await page.keyboard.press('End');
  await expect(theme('Dark')).toBeChecked();
  await page.keyboard.press('Home');
  await expect(theme('System')).toBeChecked();
  await page.keyboard.press('Tab');
  await expect(theme('Light')).not.toBeFocused();
  for (const testId of ['history-retention', 'ai-checks-mode']) {
    const choices = page.getByTestId(testId);
    const checked = () => choices.evaluateAll((items) => items.map((el) => el.getAttribute('aria-checked')));
    const initial = await checked();
    await choices.first().press('ArrowUp');
    await expect(choices.last()).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(choices.first()).toBeFocused();
    await page.keyboard.press('End');
    await expect(choices.last()).toBeFocused();
    expect(await checked()).toEqual(initial);
  }
  await page.getByTestId('settings-close').click();
});

test('settings-telemetry-toggles-follow-main', async () => {
  await palette('settings.telemetry', 'telemetry');
  for (const channel of ['usage', 'errors'] as const) await expect(toggle(channel)).toHaveAttribute('aria-checked', 'false');
  expect((await telemetryState()).consent).toEqual({ usage: false, errors: false });
  await expect(page.getByTestId('telemetry-section')).not.toContainText('no endpoint');

  await toggle('usage').click();
  await expect(toggle('usage')).toHaveAttribute('aria-checked', 'true');
  expect((await telemetryState()).consent).toEqual({ usage: true, errors: false });
  await toggle('errors').click();
  await expect(toggle('errors')).toHaveAttribute('aria-checked', 'true');
  await toggle('errors').click();
  await expect(toggle('errors')).toHaveAttribute('aria-checked', 'false');
  expect((await telemetryState()).consent).toEqual({ usage: true, errors: false });
  await expect(page.getByTestId('telemetry-run-only')).toHaveCount(0);

  // The same profile after a restart: what main kept.
  await closeApp(app);
  await launch();
  await palette('settings.telemetry', 'telemetry');
  await expect(toggle('usage')).toHaveAttribute('aria-checked', 'true');
  await expect(toggle('errors')).toHaveAttribute('aria-checked', 'false');
  expect((await telemetryState()).consent).toEqual({ usage: true, errors: false });
  // Off again (the rest of the suite sends nothing).
  await toggle('usage').click();
  await expect(toggle('usage')).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Escape');
});

test('settings-sign-in-needs-confirmation', async () => {
  await palette('settings.sign-in', 'sign in');
  await expect(settings()).toBeVisible();
  await expect(page.getByTestId('account-section')).toHaveAttribute('data-status', 'signed-out');
  const before = (await openedUrls()).length;
  await page.getByTestId('account-sign-in').click();
  await expect.poll(async () => (await openedUrls()).length).toBe(before + 1);
  const authorize = new URL((await openedUrls())[before]!);
  const { code_challenge: challenge } = DesktopAuthorizeQuerySchema.parse(Object.fromEntries(authorize.searchParams));
  // The code the browser page shows, prominently in the view while it waits.
  const fingerprint = requestFingerprint(challenge);
  await expect(page.getByTestId('account-section')).toHaveAttribute('data-status', 'awaiting-browser');
  await expect(page.getByTestId('account-fingerprint')).toHaveText(fingerprint);
  await expect(page.getByTestId('account-section')).toContainText(ACCOUNT_SETTINGS_TEXT.fingerprintHint);

  // The test is the browser.
  const toLoopback = await fetch(authorize, { redirect: 'manual' });
  expect(toLoopback.status).toBe(303);
  expect((await fetch(toLoopback.headers.get('location')!, { redirect: 'manual' })).status).toBe(303);

  // The in-app confirmation: the account named, the same code, the question focused, nothing signed in yet.
  const confirm = page.getByTestId('account-confirm');
  await expect(page.getByTestId('account-question')).toHaveText(`Sign in to frost as ${backend.user.email}?`);
  await expect(page.getByTestId('account-question')).toBeFocused();
  await expect(page.getByTestId('account-fingerprint')).toHaveText(fingerprint);
  await expect(confirm).toHaveText(ACCOUNT_SETTINGS_TEXT.confirmLabel);
  // A click or Enter right away (meant for the Sign in button before it) does nothing.
  await expect(confirm).toHaveAttribute('aria-disabled', 'true');
  await confirm.click({ force: true });
  await confirm.focus();
  await page.keyboard.press('Enter');
  expect(await accountState()).toMatchObject({ status: 'confirming', entitlements: { plan: 'free', status: 'none' } });
  await expect(page.getByTestId('account-section')).toHaveAttribute('data-status', 'confirming');

  // A deliberate click once it is armed signs in.
  await expect(confirm).not.toHaveAttribute('aria-disabled', 'true', { timeout: 5_000 });
  expect(await accountState()).toMatchObject({ status: 'confirming' });
  await confirm.click();
  await expect(page.getByTestId('account-plan')).toHaveText('Pro');
  await expect(page.getByTestId('account-email')).toHaveText(backend.user.email);
  await expect(page.getByTestId('account-plan-status')).toHaveText(ACCOUNT_SETTINGS_TEXT.status.active);
  expect(await accountState()).toMatchObject({ status: 'signed-in', entitlements: { plan: 'pro', status: 'active' } });

  // Signed in: the palette no longer offers "Sign in to frost".
  await press('chrome', 'K', ['mod']);
  await page.getByTestId('command-palette-input').fill('sign in to frost');
  await expect(page.locator('[data-testid="command-palette-option"][data-action="settings.sign-in"]')).toHaveCount(0);
  await page.getByTestId('command-palette-input').press('Escape');
  await expect(page.getByTestId('command-palette')).toHaveCount(0);
  await page.getByTestId('settings-nav-account').click();
});

test('settings-search-console-connect-disconnect', async () => {
  await page.getByTestId('settings-nav-search-console').click();
  await expect(page.getByTestId('gsc-section')).toHaveAttribute('data-kind', 'not-connected');
  const before = (await openedUrls()).length;
  await page.getByTestId('gsc-connect').click();
  await expect.poll(async () => (await openedUrls()).length).toBe(before + 1);
  const consent = new URL((await openedUrls())[before]!);
  expect(consent.searchParams.get('scope')).toBe(GSC_SCOPE);
  await expect(page.getByTestId('gsc-section')).toHaveAttribute('data-kind', 'connecting');
  const toLoopback = await fetch(consent, { redirect: 'manual' });
  expect(toLoopback.status).toBe(302);
  expect((await fetch(toLoopback.headers.get('location')!, { redirect: 'manual' })).status).toBe(303);
  await expect(page.getByTestId('gsc-headline')).toHaveText('Connected');
  expect(await gscStatus()).toMatchObject({ connected: true, entitled: true });

  const refresh = google.refreshTokens.at(-1)!;
  await page.getByTestId('gsc-disconnect').click();
  await expect(page.getByTestId('gsc-connect')).toBeVisible();
  await expect.poll(() => google.revoked.includes(refresh)).toBe(true);
  expect(await gscStatus()).toMatchObject({ connected: false, connecting: false });
});

// Phase 11 Task 12 (specs/diagnostics.feature.md): Help › Export Diagnostics… shows main's scrubbed
// report; Save… writes exactly that text through main's (stubbed) save dialog; nothing is sent.
test('export-diagnostics-saves-reviewed-report', async () => {
  const out = await mkdtemp(path.join(tmpdir(), 'frost-e2e-diagnostics-'));
  const file = path.join(out, 'report.txt');
  try {
    const userData = await app!.evaluate(({ app: electronApp }) => electronApp.getPath('userData'));
    // Main's own warnings and errors, carrying what a report must never hold.
    await app!.evaluate((_electron, userData) => {
      console.warn(`frost: fetch failed for https://shop.example.com/cart?token=abc123 for alice@example.com in ${userData}`);
      console.error(new Error(`could not open ${userData}${userData.includes('\\') ? '\\' : '/'}frost-session.db (http://127.0.0.1:9/x)`));
    }, userData);
    // The save dialog answers `file` (and records that it was asked).
    await app!.evaluate(({ dialog }, file) => {
      const holder = globalThis as { __diagnosticsSave?: typeof dialog.showSaveDialog; __diagnosticsAsked?: number };
      holder.__diagnosticsSave ??= dialog.showSaveDialog;
      holder.__diagnosticsAsked = 0;
      dialog.showSaveDialog = (async () => {
        holder.__diagnosticsAsked! += 1;
        return { canceled: false, filePath: file };
      }) as typeof dialog.showSaveDialog;
    }, file);

    // Help › Export Diagnostics…: the sheet (one at a time: Settings closes), with the report.
    await menu('help-diagnostics');
    const sheet = page.getByTestId('diagnostics-view');
    await expect(sheet).toBeVisible();
    await expect(settings()).toHaveCount(0);
    await expect(page.locator('#diagnostics-view-title')).toBeFocused();
    await expect(sheet).toContainText(DIAGNOSTICS_TEXT.intro);
    const text = page.getByTestId('diagnostics-text');
    await expect(text).toContainText(DIAGNOSTICS_REPORT_HEADER[0]);
    await expect(text).toContainText('[url]');
    const shown = (await text.textContent()) ?? '';
    expect(shown).toContain('fetch failed for [url] for [email] in [path]');
    // The report scrolls in its own frame: Save and what never happens to it stay in view.
    await expect(sheet.getByText(DIAGNOSTICS_TEXT.neverSent)).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('diagnostics-save')).toBeInViewport({ ratio: 1 });

    await page.getByTestId('diagnostics-save').click();
    await expect(page.getByTestId('diagnostics-note')).toHaveText(DIAGNOSTICS_TEXT.notes.saved);
    expect(await app!.evaluate(() => (globalThis as { __diagnosticsAsked?: number }).__diagnosticsAsked)).toBe(1);
    // The file is exactly the reviewed text, and holds no URL, address or profile path.
    const saved = await readFile(file, 'utf8');
    expect(saved).toBe(shown);
    expect(saved).not.toMatch(/http/i);
    expect(saved).not.toMatch(/[^\s@]+@[^\s@]+/);
    expect(saved).not.toMatch(DIAGNOSTICS_FORBIDDEN_CHARS);
    for (const folder of new Set([userData, profile, await realpath(profile), path.basename(profile)])) expect(saved).not.toContain(folder);
    expect(saved).not.toContain('example.com');
    expect(saved).not.toContain('abc123');

    // The palette opens it too (a fresh report); Esc closes it.
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await palette('help.diagnostics', 'export diagnostics');
    await expect(sheet).toBeVisible();
    await expect(text).toContainText(DIAGNOSTICS_REPORT_HEADER[0]);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
  } finally {
    await app!.evaluate(({ dialog }) => {
      const holder = globalThis as { __diagnosticsSave?: typeof dialog.showSaveDialog };
      if (holder.__diagnosticsSave) dialog.showSaveDialog = holder.__diagnosticsSave;
    });
    await rm(out, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('settings-unconfigured-build', async () => {
  // A second launch with no account service or Search Console client (as a build without them).
  await closeApp(app);
  const bare = await mkdtemp(path.join(tmpdir(), 'frost-e2e-settings-bare-'));
  try {
    ({ app, page } = await launchApp([], { userDataDir: bare }));
    await page.waitForLoadState('domcontentloaded');
    await chromeCaughtUp();
    await gear().click();
    await expect(settings()).toBeVisible();
    await expect(page.getByTestId('settings-content')).not.toContainText('Loading…');
    // Neither section nor its entry; the rest in order, and the gear's request lands on the top.
    const shown = SETTINGS_SECTIONS.map((entry) => entry.id).filter((id) => id !== 'account' && id !== 'search-console');
    await expect(page.locator('.settings-nav-item')).toHaveCount(shown.length);
    expect(await page.locator('.settings-nav-item').evaluateAll((items) => items.map((item) => (item as HTMLElement).dataset['testid']))).toEqual(shown.map((id) => `settings-nav-${id}`));
    await expect(page.locator('#settings-section-account, #settings-section-search-console')).toHaveCount(0);
    await expect(page.getByTestId('settings-content')).not.toContainText(ACCOUNT_SETTINGS_TEXT.unconfigured);
    await expect(current()).toHaveAttribute('data-testid', 'settings-nav-appearance');
    await expect(page.locator('#settings-section-appearance')).toBeFocused();
    // Every provider gated (as shipped): one compact line each, with nothing to fill in.
    await expect(page.locator('[data-testid="data-source"][data-available="false"]')).toHaveCount(5);
    await expect(page.getByTestId('data-source-input')).toHaveCount(0);
    for (const reason of await page.getByTestId('data-source-reason').all()) await expect(reason).toHaveText(LEGAL_GATE_NOTE);
    await page.keyboard.press('Escape');
    await expect(settings()).toHaveCount(0);
    // The palette offers "Settings" (it lands on the top) but not "Search Console settings".
    await press('chrome', 'K', ['mod']);
    await page.getByTestId('command-palette-input').fill('settings');
    await expect(page.locator('[data-testid="command-palette-option"][data-action="settings.open"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="command-palette-option"][data-action="settings.search-console"]')).toHaveCount(0);
    await page.locator('[data-testid="command-palette-option"][data-action="settings.open"]').click();
    await expect(page.locator('#settings-section-appearance')).toBeFocused();
    await page.keyboard.press('Escape');
  } finally {
    await closeApp(app);
    app = undefined;
    await rm(bare, { recursive: true, force: true, maxRetries: 5 });
  }
});
