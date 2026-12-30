// Specs: specs/agent-scenery.spec.ts (SEASONS, SCENERY_ROOM, SCENERY_MIN_PANEL_HEIGHT, SCENERY_TEST_IDS)
// Acceptance: specs/agent-scenery.feature.md (In the app: scenery-on-the-box, scenery-clear-of-the-thread,
// scenery-setting-applies-and-stays, scenery-gives-way)
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { SETTINGS_MENU } from '@app/specs/account-settings.spec';
import { SCENERY_MIN_PANEL_HEIGHT, SCENERY_ROOM, SCENERY_TEST_IDS, SEASONS } from '@app/specs/agent-scenery.spec';
import { AGENT_E2E_SCRIPT_SWITCH } from '@app/specs/agent-session.spec';
import { closeApp, launchApp, removeDir, startLoopbackServer } from './harness';
import { chromeHelpers } from './helpers';

// The seasonal scene on the Agent Composer's message box, read back from its canvas: what is painted, and where.

const ANSWER = 'It is a little long: 62 characters, with the topic first.';

let app: ElectronApplication | undefined;
let page: Page;
let scratch: string;
const { menu, go, contentsIdAt } = chromeHelpers(
  () => app!,
  () => page,
);

const canvas = () => page.getByTestId(SCENERY_TEST_IDS.canvas);
const box = () => page.getByTestId('agent-composer');
const field = () => page.getByTestId('agent-input');
const toggle = () => page.getByTestId(SCENERY_TEST_IDS.switch);
const choice = () => page.getByTestId(SCENERY_TEST_IDS.season);
const foot = () => page.locator('.agent-foot');

async function launch(userDataDir?: string): Promise<void> {
  const file = path.join(scratch, 'script.json');
  await writeFile(file, JSON.stringify({ steps: [{ text: [ANSWER] }] }));
  ({ app, page } = await launchApp([`--${AGENT_E2E_SCRIPT_SWITCH}=${file}`, '--password-store=basic'], userDataDir === undefined ? {} : { userDataDir }));
  await page.waitForLoadState('domcontentloaded');
  await page.setViewportSize({ width: 1_280, height: 800 });
  if ((await page.getByTestId('seo-sidebar').getAttribute('data-open')) === 'true') await page.getByTestId('seo-toggle').click();
  if ((await page.getByTestId('agent-toggle').getAttribute('aria-pressed')) !== 'true') await page.getByTestId('agent-toggle').click();
  await expect(page.getByTestId('agent-panel')).toHaveAttribute('data-open', 'true');
}
/** App Settings replaces the page: the Agent Panel stays open beside it. */
async function openSettings(): Promise<void> {
  if (!(await toggle().isVisible())) await menu(SETTINGS_MENU.id);
  await expect(toggle()).toBeVisible();
}

/** The scene's canvas as it is now: its window position and, for each CSS px down it, the share of the box's width that is painted. */
const painted = () =>
  canvas().evaluate((el) => {
    const scene = el as HTMLCanvasElement;
    const { top, bottom, height } = scene.getBoundingClientRect();
    const scale = scene.height / height;
    const { data, width } = scene.getContext('2d')!.getImageData(0, 0, scene.width, scene.height);
    const rows = Array.from({ length: Math.round(height) }, (_, y) => {
      let ink = 0;
      const row = Math.min(scene.height - 1, Math.round(y * scale));
      for (let x = 0; x < width; x++) if (data[(row * width + x) * 4 + 3]! > 24) ink++;
      return ink / width;
    });
    return { top, bottom, rows, first: top + rows.findIndex((ink) => ink > 0) };
  });
/** The share of the box's top edge the scene stands on, at its fullest line. */
const footing = async () => {
  const { rows } = await painted();
  return Math.max(...rows.slice(SCENERY_ROOM.tall - 8, SCENERY_ROOM.tall + 3));
};
const top = async (target: Locator) => (await target.boundingBox())!.y;
/** The share painted of the box's own top edge, where the field's words are once it has scrolled. */
const overWords = () =>
  canvas().evaluate((el, [from, inset]) => {
    const scene = el as HTMLCanvasElement;
    const scale = scene.height / scene.getBoundingClientRect().height;
    const [x, y] = [inset! * scale, (from! + 1) * scale];
    const { data } = scene.getContext('2d')!.getImageData(x, y, scene.width - x * 2, scene.height - y);
    return data.filter((value, i) => i % 4 === 3 && value > 24).length / (data.length / 4);
  }, [SCENERY_ROOM.tall, 28]);
/** What is kept clear above the box, in the foot. */
const room = async () => (await top(box())) - (await top(foot()));

test.beforeAll(async () => {
  scratch = await mkdtemp(path.join(tmpdir(), 'frost-e2e-scenery-'));
});
test.afterAll(async () => removeDir(scratch));

test.describe('one app', () => {
  test.beforeAll(async () => {
    await launch();
    await page.evaluate(() => {
      const holder = window as unknown as { __refused: string[] };
      holder.__refused = [];
      document.addEventListener('securitypolicyviolation', (event) => holder.__refused.push(`${event.violatedDirective} ${event.blockedURI}`));
    });
  });
  test.afterAll(async () => {
    await closeApp(app);
    app = undefined;
  });

  test('scenery-on-the-box', async () => {
    await openSettings();
    const contrasts: Record<string, number> = {};
    for (const season of SEASONS) {
      await choice().selectOption(season);
      await expect(canvas()).toHaveAttribute('data-season', season);
      await expect.poll(footing, { message: `${season} stands on the box` }).toBeGreaterThan(0.6);
      // It rises over the blank part of an empty chat, higher than the strip a conversation leaves it.
      await expect.poll(async () => (await painted()).rows.slice(0, SCENERY_ROOM.tall - SCENERY_ROOM.low).some((ink) => ink > 0), { message: `${season} rises` }).toBe(true);
      for (const theme of ['light', 'dark']) {
        await page.locator(`[data-theme-choice="${theme}"]`).click();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        // The lowest contrast of the placeholder against the light on the box, from its first line down.
        contrasts[`${season} ${theme}`] = await page.getByTestId(SCENERY_TEST_IDS.glow).evaluate((el, input) => {
          const glow = el as HTMLCanvasElement;
          const rgb = (colour: string) => {
            const probe = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')!;
            probe.fillStyle = colour;
            probe.fillRect(0, 0, 1, 1);
            return [...probe.getImageData(0, 0, 1, 1).data].slice(0, 3);
          };
          const light = (colour: readonly number[]) => {
            const [r, g, b] = colour.map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
            return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
          };
          const words = document.querySelector(`[data-testid="${input}"]`)!;
          const text = light(rgb(getComputedStyle(words, '::placeholder').color));
          const under = rgb(getComputedStyle(glow.parentElement!).backgroundColor);
          const { data, width, height } = glow.getContext('2d')!.getImageData(0, 0, glow.width, glow.height);
          const scale = height / glow.getBoundingClientRect().height;
          let worst = 21;
          for (let y = Math.round(8 * scale); y < height; y++) {
            for (let x = 0; x < width; x += 4) {
              const at = (y * width + x) * 4;
              const share = data[at + 3]! / 255;
              const behind = light(under.map((value, i) => value * (1 - share) + data[at + i]! * share));
              worst = Math.min(worst, (Math.max(text, behind) + 0.05) / (Math.min(text, behind) + 0.05));
            }
          }
          return worst;
        }, 'agent-input');
      }
    }
    for (const [name, contrast] of Object.entries(contrasts)) expect.soft(contrast, `${name}: the placeholder over the light`).toBeGreaterThanOrEqual(4.5);
    // Presses go through it: to the thread above the box, and to the box.
    const { x, y, width } = (await box().boundingBox())!;
    const hit = (dy: number) => page.evaluate(([px, py]) => document.elementFromPoint(px!, py!)?.closest('.agent-body, [data-testid="agent-composer"]')?.className ?? null, [x + width / 2, y + dy]);
    expect(await hit(-60)).toContain('agent-body');
    expect(await hit(3)).not.toBeNull();
    expect(await hit(3)).not.toContain('agent-body');
    // The page's own policy allowed all of it.
    expect(await page.evaluate(() => (window as unknown as { __refused: string[] }).__refused)).toEqual([]);
  });

  test('scenery-clear-of-the-thread', async () => {
    await openSettings();
    await choice().selectOption('winter');
    const note = page.getByTestId('agent-panel').locator('.agent-chat > :last-child');
    const clear = async () => {
      const words = (await note.boundingBox())!;
      return (await painted()).first - (words.y + words.height);
    };
    // Empty: all of the room, then less of it as the window gets lower.
    for (const height of [800, 620, 590]) {
      await page.setViewportSize({ width: 1_280, height });
      await expect(canvas()).toBeVisible();
      for (let i = 0; i < 3; i++) await expect.poll(clear, { message: `${height} px` }).toBeGreaterThanOrEqual(0);
    }
    await page.setViewportSize({ width: 1_280, height: 800 });
    const before = await top(box());
    await field().fill('Is the title too long?');
    await field().press('Enter');
    await expect(page.getByTestId('agent-assistant-text').last()).toHaveText(ANSWER);
    await expect(page.getByTestId('agent-send')).toBeVisible();
    // A conversation: nothing above the thread's end, which is where the foot starts. The box hasn't moved.
    expect(await top(box())).toBeCloseTo(before, 0);
    const above = async () => (await painted()).first - (await top(foot()));
    await expect.poll(above).toBeGreaterThanOrEqual(0);
    expect(await room()).toBeGreaterThanOrEqual(SCENERY_ROOM.low);
    // The box grows by lines, and back: the scene stands on it all the way.
    for (const lines of [5, 1]) {
      await field().fill(Array.from({ length: lines }, (_, i) => `Line ${i + 1}`).join('\n'));
      await expect.poll(async () => Math.abs((await painted()).top + SCENERY_ROOM.tall - (await top(box())))).toBeLessThanOrEqual(1);
      expect(await above(), `${lines} lines`).toBeGreaterThanOrEqual(0);
    }
    // More lines than it shows: they scroll up to the box's edge, and nothing hangs over them.
    for (const season of SEASONS) {
      await choice().selectOption(season);
      await field().fill('');
      // The snow's lip and the leaves do otherwise.
      if (season === 'winter' || season === 'autumn') await expect.poll(overWords, { message: `${season} hangs over the edge` }).toBeGreaterThan(0);
      await field().fill(Array.from({ length: 30 }, (_, i) => `Line ${i + 1}`).join('\n'));
      await field().evaluate((el) => (el.scrollTop = 14));
      await expect.poll(overWords, { message: `${season} clears the words` }).toBe(0);
    }
    await field().fill('');
  });

  test('scenery-clear-of-the-thread in a foot that scrolls', async () => {
    const site = await startLoopbackServer();
    try {
      // Enough tabs to fill the menu, a long message, and a low panel: more than the foot can show.
      for (let i = 1; i <= 7; i++) {
        await page.getByTestId('new-tab').click();
        await go(`${site.origin}/${i}`);
        await contentsIdAt(`${site.origin}/${i}`);
      }
      const around = 800 - (await page.locator('.agent-main').evaluate((el) => el.clientHeight));
      await page.setViewportSize({ width: 1_280, height: around + SCENERY_MIN_PANEL_HEIGHT + 10 });
      await openSettings();
      for (const season of SEASONS) {
        await choice().selectOption(season);
        await field().fill(Array.from({ length: 5 }, (_, i) => `Line ${i + 1}`).join('\n'));
        await page.getByTestId('agent-attach').click();
        await expect(page.getByTestId('agent-attach-option').first()).toBeVisible();
        // The strip above the box scrolls away with the rest of the foot: the scene keeps to what is left of it.
        for (const by of [0, 12, 48]) {
          expect(await foot().evaluate((el, to) => ((el.scrollTop = to), el.scrollTop), by), 'the foot scrolls').toBe(by);
          const above = async () => {
            const { rows, first } = await painted();
            // Far enough down there is nothing left of it.
            return by > 0 && rows.every((ink) => ink === 0) ? 0 : first - (await top(foot()));
          };
          await expect.poll(above, { message: `${season}, ${by} px down` }).toBeGreaterThanOrEqual(0);
        }
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('agent-attach-menu')).toHaveCount(0);
      }
    } finally {
      await field().fill('');
      await page.setViewportSize({ width: 1_280, height: 800 });
      await site.close();
    }
  });

  test('scenery-gives-way', async () => {
    await expect(canvas()).toBeVisible();
    expect(await room()).toBeGreaterThanOrEqual(SCENERY_ROOM.low);
    // One px lower than it needs, then just enough.
    const around = 800 - (await page.locator('.agent-main').evaluate((el) => el.clientHeight));
    await page.setViewportSize({ width: 1_280, height: around + SCENERY_MIN_PANEL_HEIGHT - 1 });
    await expect(canvas()).toBeHidden();
    await expect(page.getByTestId(SCENERY_TEST_IDS.glow)).toBeHidden();
    expect(await room()).toBeLessThan(SCENERY_ROOM.low);
    await page.setViewportSize({ width: 1_280, height: around + SCENERY_MIN_PANEL_HEIGHT });
    await expect(canvas()).toBeVisible();
    await page.setViewportSize({ width: 1_280, height: 800 });
    await page.emulateMedia({ forcedColors: 'active' });
    try {
      await expect(canvas()).toBeHidden();
      await expect(page.getByTestId(SCENERY_TEST_IDS.glow)).toBeHidden();
      expect(await room()).toBeLessThan(SCENERY_ROOM.low);
    } finally {
      await page.emulateMedia({ forcedColors: 'none' });
    }
    await expect(canvas()).toBeVisible();
  });
});

test('scenery-setting-applies-and-stays', async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'frost-e2e-scenery-profile-'));
  try {
    await launch(profile);
    await expect(canvas()).toBeVisible();
    await openSettings();
    await expect(toggle()).toHaveAttribute('aria-checked', 'true');
    await choice().selectOption('spring');
    const withScene = await top(box());
    await toggle().click();
    await expect(canvas()).toHaveCount(0);
    await expect(page.getByTestId(SCENERY_TEST_IDS.glow)).toHaveCount(0);
    // The room above the box went with it: the foot is that much lower.
    expect(await room()).toBeLessThan(SCENERY_ROOM.low);
    expect(await top(box())).toBeCloseTo(withScene, 0);

    await closeApp(app);
    await launch(profile);
    await expect(field()).toBeVisible();
    await expect(canvas()).toHaveCount(0);
    await openSettings();
    await expect(toggle()).toHaveAttribute('aria-checked', 'false');
    await expect(choice()).toBeDisabled();
    await expect(choice()).toHaveValue('spring');
    await toggle().click();
    await expect(canvas()).toHaveAttribute('data-season', 'spring');
    await expect.poll(footing).toBeGreaterThan(0.6);
  } finally {
    await closeApp(app);
    app = undefined;
    await removeDir(profile);
  }
});
