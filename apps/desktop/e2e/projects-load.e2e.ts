// Acceptance: specs/desktop-performance.feature.md — Projects Sheet, Rankings and Compare.
import { expect, test, type Page } from '@playwright/test';
import { COMMAND_PALETTE_MENU_ID } from '@app/specs/command-palette.spec';
import { closeApp, launchApp } from './harness';
import { chromeHelpers, withHeldModule } from './helpers';

const reports = /^app:\/\/app\/assets\/project-reports-[^/]+\.js$/;

async function openProject(page: Page) {
  await page.getByTestId('projects-open').press('Enter');
  const create = page.getByTestId('projects-create-name');
  await create.fill('Summer guide');
  await create.press('Enter');
  await expect(page.getByTestId('projects-name')).toHaveText('Summer guide');
  await page.getByTestId('projects-view-overview').focus();
}

test('project-reports-on-first-use loads once and keeps the tablist focused', async () => {
  const { app, page } = await launchApp();
  try {
    await page.getByTestId('start-view').waitFor();
    const cdp = await page.context().newCDPSession(page);
    const modules: string[] = [];
    cdp.on('Debugger.scriptParsed', ({ url }) => {
      if (url.startsWith('app://app/assets/')) modules.push(url);
    });
    await cdp.send('Debugger.enable');
    expect(modules.length).toBeGreaterThan(0);
    expect(modules.filter((url) => reports.test(url))).toHaveLength(0);
    await openProject(page);
    await expect.poll(() => modules.filter((url) => reports.test(url))).toHaveLength(1);
    for (const tab of ['rankings', 'compare']) {
      await page.keyboard.press('ArrowRight');
      await expect(page.getByTestId(tab + '-view')).toBeVisible();
      await expect(page.getByRole('tab', { selected: true, name: new RegExp(tab, 'i') })).toBeFocused();
    }
    await page.getByTestId('projects-close').click();
    await page.getByTestId('projects-open').press('Enter');
    await page.getByTestId('projects-view-rankings').click();
    await expect(page.getByTestId('rankings-range')).toBeVisible();
    expect(modules.filter((url) => reports.test(url))).toHaveLength(1);
    await cdp.detach();
  } finally {
    await closeApp(app);
  }
});

for (const [query, tab] of [['Open rankings', 'rankings'], ['Compare searches', 'compare']] as const) {
  test('project-reports-on-first-use opens ' + tab + ' directly from the Command Palette', async () => {
    const { app, page } = await launchApp();
    try {
      await page.getByTestId('start-view').waitFor();
      await withHeldModule(app, page, reports, async (wait, release) => {
        await chromeHelpers(() => app, () => page).menu(COMMAND_PALETTE_MENU_ID);
        const input = page.getByTestId('command-palette-input');
        await input.fill(query);
        await input.press('Enter');
        await wait();
        const selected = page.getByTestId('projects-view-' + tab);
        await expect(selected).toHaveAttribute('aria-selected', 'true');
        await selected.focus();
        await release();
        await expect(page.getByTestId(tab + '-view')).toBeVisible();
        await expect(selected).toBeFocused();
      });
    } finally {
      await closeApp(app);
    }
  });
}

for (const outcome of ['switch', 'close', 'fail']) {
  test('project-reports-pending lets the user ' + (outcome === 'fail' ? 'continue on failure' : outcome), async () => {
    const { app, page } = await launchApp();
    try {
      await withHeldModule(app, page, reports, async (wait, release) => {
        await openProject(page);
        await wait();
        const panel = page.getByTestId('projects-view-panel');
        await page.keyboard.press('ArrowRight');
        await expect(panel.getByRole('status')).toContainText('Rankings');
        if (outcome === 'close') {
          await page.keyboard.press('Escape');
          await expect(page.getByTestId('projects-view')).toHaveCount(0);
          await page.getByTestId('address').focus();
          await release();
          await expect(page.getByTestId('address')).toBeFocused();
          await expect(page.getByTestId('projects-view')).toHaveCount(0);
          return;
        }
        await page.keyboard.press('ArrowRight');
        await expect(panel.getByRole('status')).toContainText('Compare');
        await release(outcome === 'fail');
        if (outcome === 'fail') await expect(panel.getByRole('alert')).toContainText('Compare');
        else await expect(page.getByTestId('compare-view')).toBeVisible();
        await expect(page.getByTestId('rankings-view')).toHaveCount(0);
        await expect(page.getByTestId('projects-view-compare')).toBeFocused();
        await page.keyboard.press('End');
        await expect(page.getByTestId('projects-site-input')).toBeVisible();
        await expect(panel.getByRole('alert')).toHaveCount(0);
      });
    } finally {
      await closeApp(app);
    }
  });
}
