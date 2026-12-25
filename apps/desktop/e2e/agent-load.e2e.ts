// Acceptance: specs/desktop-performance.feature.md — Agent Panel startup and first use.
import { expect, test } from '@playwright/test';
import { AGENT_PALETTE_SETTINGS_ID } from '@app/specs/agent-panel.spec';
import { COMMAND_PALETTE_MENU_ID } from '@app/specs/command-palette.spec';
import { closeApp, launchApp } from './harness';
import { chromeHelpers } from './helpers';

const views = /^app:\/\/app\/assets\/agent-views-[^/]+\.js$/;

test('agent-views-on-press', async () => {
  const { app, page } = await launchApp();
  try {
    const toggle = page.getByTestId('agent-toggle');
    const requests: string[] = [];
    page.on('request', (request) => { if (views.test(request.url())) requests.push(request.url()); });
    await toggle.hover();
    expect(requests).toEqual([]);
    await page.mouse.down();
    await expect.poll(() => requests.length).toBe(1);
    await page.mouse.move(1, 1);
    await page.mouse.up();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('agent-panel')).toHaveCount(0);
    await toggle.click();
    await expect(page.getByTestId('agent-input')).toBeFocused();
    expect(requests).toHaveLength(1);
  } finally {
    await closeApp(app);
  }
});

test('agent-views-on-first-use', async () => {
  const { app, page } = await launchApp();
  try {
    const { menu } = chromeHelpers(() => app, () => page);
    await page.getByTestId('start-view').waitFor();
    // Resource Timing omits app:// scripts. Enabling the debugger reports
    // existing scripts as well, so this catches a preload at startup.
    const cdp = await page.context().newCDPSession(page);
    const scripts: string[] = [];
    cdp.on('Debugger.scriptParsed', ({ url }) => {
      if (url.startsWith('app://app/assets/')) scripts.push(url);
    });
    await cdp.send('Debugger.enable');
    expect(scripts.length).toBeGreaterThan(0);
    await menu(COMMAND_PALETTE_MENU_ID);
    const input = page.getByTestId('command-palette-input');
    await input.fill('AI agent settings');
    await expect(page.getByTestId('command-palette-option').first()).toHaveAttribute('data-action', AGENT_PALETTE_SETTINGS_ID);
    expect(scripts.filter((url) => views.test(url))).toEqual([]);
    await input.press('Enter');
    const settings = page.getByTestId('agent-settings-toggle');
    await expect(page.getByTestId('agent-settings')).toBeVisible();
    await expect(settings).toBeFocused();
    expect(scripts.filter((url) => views.test(url))).toHaveLength(1);
    await settings.press('Enter');
    await expect(page.getByTestId('agent-input')).toBeFocused();
    await page.getByTestId('agent-collapse').click();
    await expect(page.getByTestId('agent-toggle')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('agent-input')).toBeFocused();
    expect(scripts.filter((url) => views.test(url))).toHaveLength(1);
    await cdp.detach();
  } finally {
    await closeApp(app);
  }
});
