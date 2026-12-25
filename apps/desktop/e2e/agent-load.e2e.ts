// Acceptance: specs/desktop-performance.feature.md — Agent Panel startup and first use.
import { expect, test } from '@playwright/test';
import { AGENT_PALETTE_SETTINGS_ID } from '@app/specs/agent-panel.spec';
import { COMMAND_PALETTE_MENU_ID } from '@app/specs/command-palette.spec';
import { closeApp, launchApp } from './harness';
import { chromeHelpers } from './helpers';

const views = /^app:\/\/app\/assets\/agent-views-[^/]+\.js$/;

// specs/desktop-performance.feature.md — agent-views-on-key-press
test('agent-views-on-key-press', async () => {
  const { app, page } = await launchApp();
  try {
    const toggle = page.getByTestId('agent-toggle');
    const requests: string[] = [];
    page.on('request', (request) => { if (views.test(request.url())) requests.push(request.url()); });
    await toggle.focus();
    expect(requests).toEqual([]);
    await page.keyboard.down('Space');
    await expect.poll(() => requests.length).toBe(1);
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    const address = page.getByTestId('address');
    await address.focus();
    await page.keyboard.up('Space');
    await expect(address).toBeFocused();
    await expect(page.getByTestId('agent-panel')).toHaveCount(0);
    await toggle.press('Enter');
    await expect(page.getByTestId('agent-input')).toBeFocused();
    expect(requests).toHaveLength(1);
  } finally {
    await closeApp(app);
  }
});

// specs/desktop-performance.feature.md — agent-first-keystrokes
test('agent-first-keystrokes', async () => {
  const { app, page } = await launchApp();
  try {
    // Observe the first commit with agent state. An IPC wait before the
    // selected chat is known is separate from the local menu import.
    const first = await page.evaluateHandle(() => {
      const seen: { field?: Element | null } = {};
      const observer = new MutationObserver(() => {
        const panel = document.querySelector('[data-testid="agent-panel"]');
        if (!panel || panel.querySelector('[data-testid="agent-loading"]')) return;
        seen.field = panel.querySelector('[data-testid="agent-input"]');
        observer.disconnect();
      });
      observer.observe(document.body, { childList: true, subtree: true });
      return seen;
    });
    await page.getByTestId('agent-toggle').press('Enter');
    const input = page.getByTestId('agent-input');
    await expect(input).toBeFocused();
    expect(await first.evaluate(({ field }) => field === document.activeElement)).toBe(true);
    await page.keyboard.type('Inspect this');
    await page.keyboard.press('Shift+ArrowLeft');
    await expect(page.getByTestId('agent-chat')).toBeVisible();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('Inspect this');
    expect(await input.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([11, 12]);
    await expect(page.getByTestId('agent-send')).toBeEnabled();
    await first.dispose();
  } finally {
    await closeApp(app);
  }
});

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
