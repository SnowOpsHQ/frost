// Acceptance: specs/agent-cli.feature.md (cli-desktop-round-trip).
import { mkdtemp, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication } from '@playwright/test';
import { AGENT_POLISH_TEST_IDS } from '@app/specs/agent-panel.spec';
import { CLI_EXECUTABLES, CLI_ROUTES, cliModelId } from '@app/specs/agent-tools.spec';
import { closeApp, launchApp, removeDir } from './harness';

test('cli-desktop-round-trip', async () => {
  test.skip(process.platform === 'win32', 'POSIX executable fixtures');
  const dir = await mkdtemp(path.join(tmpdir(), 'frost-cli-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    // Only fixture executables on PATH. Exercise the real launcher and runtime in a fresh profile.
    await symlink(process.execPath, path.join(dir, 'node'));
    for (const route of CLI_ROUTES) {
      const name = CLI_EXECUTABLES[route];
      const reply = `Reply from ${name}`;
      const stdout = route === 'claude-code'
        ? JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: reply })
        : route === 'antigravity' ? JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: reply } }) : reply;
      const fixture = `#!/usr/bin/env node
${route === 'antigravity' ? "console.log(JSON.stringify({event:'init',init:{agent:'frost-chat',permission_mode:'request-review',tools:['search_web']}}));" : ''}
const input = require('node:fs').readFileSync(0, 'utf8');
const prompt = ${route === 'antigravity' ? 'JSON.parse(input).message.content' : 'input'};
if (!prompt.includes('Question for ${name}') || process.env.ANTHROPIC_API_KEY || process.argv.join(' ').includes('Question for')) process.exit(1);
console.log(${JSON.stringify(stdout)});
`;
      await writeFile(path.join(dir, name), fixture, { mode: 0o700 });
    }
    const launched = await launchApp([], { env: { PATH: dir, HOME: dir, ANTHROPIC_API_KEY: 'must-stay-in-main' } });
    app = launched.app;
    await app.evaluate(({ dialog }) => {
      const calls: Electron.MessageBoxOptions[] = [];
      Object.assign(globalThis, { agentCliDialogs: calls });
      dialog.showMessageBox = (async (...args: unknown[]) => {
        calls.push(args.at(-1) as Electron.MessageBoxOptions);
        // Decline the first Antigravity turn, then send the same draft.
        return { response: calls.length === 1 ? 0 : 1, checkboxChecked: false };
      }) as typeof dialog.showMessageBox;
    });
    const { page } = launched;
    await page.getByTestId('agent-toggle').click();
    const settings = page.getByTestId('agent-settings-toggle');
    const input = page.getByTestId('agent-input');
    const picker = page.getByTestId('agent-route');
    const back = page.getByTestId(AGENT_POLISH_TEST_IDS.back);
    const modelAndRoute = page.getByTestId(AGENT_POLISH_TEST_IDS.modelAction);
    for (const route of CLI_ROUTES) {
      await settings.click();
      await modelAndRoute.click();
      await picker.selectOption(route);
      await expect(page.getByTestId('agent-model')).toHaveValue(cliModelId(route));
      await expect(page.getByTestId('agent-cli-status')).toHaveAttribute('data-found', 'true');
      await expect(page.getByTestId('agent-key-input')).toHaveCount(0);
      await back.click();
      await back.click();
      await input.fill(`Question for ${CLI_EXECUTABLES[route]}`);
      await input.press('Enter');
      if (route === 'antigravity') {
        await expect(page.getByTestId('agent-notice')).toContainText('Nothing was sent to Antigravity.');
        await expect(input).toHaveValue('Question for agy');
        await expect(page.locator('[data-testid="agent-message"][data-kind="assistant"]')).toHaveCount(1);
        await input.press('Enter');
      }
      await expect(page.locator('[data-testid="agent-message"][data-kind="assistant"]').last()).toContainText(`Reply from ${CLI_EXECUTABLES[route]}`);
    }
    const dialogs = await app.evaluate(() => (globalThis as typeof globalThis & { agentCliDialogs: Electron.MessageBoxOptions[] }).agentCliDialogs);
    const confirmation = { message: expect.stringContaining('Antigravity'), defaultId: 0, cancelId: 0, buttons: ['Cancel', 'Send once'] };
    expect(dialogs).toMatchObject([confirmation, confirmation]);
    await settings.click();
    await modelAndRoute.click();
    await picker.selectOption('gateway');
    await expect(page.getByTestId('agent-cli')).toHaveCount(0);
    await back.click();
    await page.getByTestId('agent-open-keys').click();
    await expect(page.getByTestId('agent-key-input').first()).toBeVisible();
  } finally {
    await closeApp(app);
    await removeDir(dir);
  }
});
