// Acceptance: specs/desktop-performance.feature.md — Agent Panel startup and first use.
import { expect, test, type Page } from '@playwright/test';
import { AGENT_PALETTE_SETTINGS_ID, AGENT_POLISH_TEST_IDS, AGENT_SKILLS_WORDS } from '@app/specs/agent-panel.spec';
import { COMMAND_PALETTE_MENU_ID } from '@app/specs/command-palette.spec';
import { SIDEBAR_TOGGLE_MENU_ID } from '@app/specs/seo-sidebar.spec';
import { closeApp, launchApp } from './harness';
import { chromeHelpers } from './helpers';

const views = /^app:\/\/app\/assets\/agent-views-[^/]+\.js$/;

// specs/desktop-performance.feature.md — agent-focus-visible-on-entry
test('agent-focus-visible-on-entry keeps keyboard focus in a stationary, visible field', async () => {
  const { app, page } = await launchApp();
  try {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const toggle = page.getByTestId('agent-toggle');
    await toggle.focus();
    const first = await page.evaluateHandle(() => ({
      frame: new Promise((resolve) => {
        document.addEventListener('focusin', function entered(event) {
          const field = event.target;
          if (!(field instanceof HTMLTextAreaElement) || field.dataset.testid !== 'agent-input') return;
          document.removeEventListener('focusin', entered);
          requestAnimationFrame(() => {
            const sheet = getComputedStyle(field.closest('.agent-main')!);
            resolve({
              focused: field === document.activeElement,
              visible: field.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
              opacity: sheet.opacity,
              transform: sheet.transform,
            });
          });
        });
      }),
    }));
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('agent-input')).toBeFocused();
    expect(await first.evaluate((sample) => sample.frame)).toEqual({ focused: true, visible: true, opacity: '1', transform: 'none' });
    await first.dispose();
    await page.getByTestId('address').focus();
    await expect(page.locator('.agent-main')).toHaveCSS('animation-name', 'none');
  } finally {
    await closeApp(app);
  }
});

// specs/desktop-performance.feature.md — agent-more-menu-fold
test('agent-more-menu-fold closes the popup and preserves Skills View', async () => {
  const { app, page } = await launchApp();
  try {
    const { menu } = chromeHelpers(() => app, () => page);
    await page.setViewportSize({ width: 780, height: 600 });
    const toggle = page.getByTestId('agent-toggle');
    await toggle.press('Enter');
    await page.getByTestId('agent-settings-toggle').click();
    await page.getByTestId('agent-open-skills').click();
    const search = page.getByTestId('agent-skills-search');
    await search.fill('links');
    const more = page.getByTestId(AGENT_POLISH_TEST_IDS.skillsMore);
    await more.press('Enter');
    await expect(page.getByTestId('agent-skills-import')).toBeFocused();
    await menu(SIDEBAR_TOGGLE_MENU_ID);
    await expect(page.getByTestId('agent-panel')).toBeHidden();
    await expect(page.getByRole('menu', { includeHidden: true })).toHaveCount(0, { timeout: 1500 });
    await expect(page.locator('[data-base-ui-inert]')).toHaveCount(0);
    await expect(toggle).toBeFocused();
    await menu(SIDEBAR_TOGGLE_MENU_ID);
    await expect(search).toBeVisible();
    await expect(search).toHaveValue('links');
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await more.press('ArrowDown');
    await expect(page.getByTestId('agent-skills-import')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
  } finally {
    await closeApp(app);
  }
});

// specs/desktop-performance.feature.md — agent-more-menu-on-demand
test('agent-more-menu-on-demand keeps the Skills button and skips disabled actions', async () => {
  const { app, page } = await launchApp();
  try {
    await page.getByTestId('agent-toggle').click();
    await page.getByTestId('agent-settings-toggle').click();
    await page.getByTestId('agent-open-skills').click();
    const more = page.getByTestId(AGENT_POLISH_TEST_IDS.skillsMore);
    const button = await more.elementHandle();
    const popup = page.getByRole('menu');
    await expect(more).toHaveAccessibleName(AGENT_SKILLS_WORDS.more);
    for (const key of ['ArrowUp', 'ArrowDown', 'Space', 'Enter']) {
      await more.press(key);
      await expect(page.getByTestId('agent-skills-import')).toBeFocused();
      await expect(page.getByTestId('agent-skills-export-all')).toBeDisabled();
      await expect(more).toHaveAttribute('aria-expanded', 'true');
      await expect(more).toHaveAttribute('aria-controls', (await popup.getAttribute('id'))!);
      await page.keyboard.press(key === 'Space' ? 'Shift+Tab' : 'Escape');
      await expect(popup).toHaveCount(0);
      await expect(more).toBeFocused();
    }
    await more.press('Enter');
    await expect(page.getByTestId('agent-skills-import')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId(AGENT_POLISH_TEST_IDS.skillOpen).first()).toBeFocused();
    await more.click();
    await expect(popup).toBeVisible();
    await page.mouse.click(10, 10);
    await expect(popup).toHaveCount(0);
    await expect(more).toBeFocused();
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    expect(await button.evaluate((el) => el === document.activeElement)).toBe(true);
  } finally {
    await closeApp(app);
  }
});

/** Hold only the local views module, after the app's request checks.
 * The app:// request guard and security response headers stay installed. */
async function withSlowViews(check: (page: Page, release: (fail?: boolean) => Promise<void>) => Promise<void>) {
  const { app, page } = await launchApp();
  try {
    const gate = await app.evaluateHandle(({ BrowserWindow }, pattern) => {
      const requests = BrowserWindow.getAllWindows()[0]!.webContents.session.webRequest;
      let resume: ((fail: boolean) => void) | undefined;
      const script = new RegExp(pattern);
      requests.onBeforeSendHeaders((details, respond) => {
        if (!script.test(details.url)) return respond({ requestHeaders: details.requestHeaders });
        resume = (cancel) => respond({ cancel, requestHeaders: details.requestHeaders });
      });
      return {
        waiting: () => !!resume,
        release: (fail: boolean) => {
          requests.onBeforeSendHeaders(null);
          resume?.(fail);
          resume = undefined;
        },
      };
    }, views.source);
    try {
      await page.getByTestId('agent-toggle').press('Enter');
      await expect.poll(() => gate.evaluate((hold) => hold.waiting())).toBe(true);
      await expect(page.getByTestId('agent-input')).toBeFocused();
      await check(page, async (fail = false) => {
        const loaded = fail ? null : page.waitForResponse(views);
        await gate.evaluate((hold, cancel) => hold.release(cancel), fail);
        if (loaded) {
          await (await loaded).finished();
          await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        }
      });
    } finally {
      await gate.evaluate((hold) => hold.release(true));
      await gate.dispose();
    }
  } finally {
    await closeApp(app);
  }
}

// specs/desktop-performance.feature.md — agent-toolbar-before-views
test('agent-toolbar-before-views accepts the first menu key and returns focus', async () => {
  await withSlowViews(async (page, release) => {
    const model = page.getByTestId('agent-model-menu');
    const input = page.getByTestId('agent-input');
    await input.fill('An unsent draft');
    await input.press('Shift+ArrowLeft');
    await input.press('Tab');
    await expect(page.getByTestId('agent-attach')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('agent-skill-picker')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(model).toBeFocused();
    await expect(model).toHaveAttribute('aria-haspopup', 'menu');
    await expect(model).toHaveAttribute('aria-expanded', 'false');
    await expect(model).toHaveAccessibleName(/^Choose the model: .+/);
    const label = await model.getAttribute('aria-label');
    await page.keyboard.press('ArrowDown');
    await expect(model).toHaveAttribute('aria-busy', 'true');
    await release();
    await expect(page.getByRole('menu')).toHaveCount(1);
    await expect(page.getByTestId('agent-model-option').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(model).toBeFocused();
    await expect(model).toHaveAccessibleName(label!);
    await expect(input).toHaveValue('An unsent draft');
    expect(await input.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([14, 15]);
  });
});

test('agent-toolbar-before-views respects Up and subsequent navigation', async () => {
  await withSlowViews(async (page, release) => {
    const model = page.getByTestId('agent-model-menu');
    await model.press('ArrowUp');
    await release();
    const options = page.getByTestId('agent-model-option');
    await expect(options.last()).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(options.nth((await options.count()) - 2)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(model).toBeFocused();
  });
});

test('agent-toolbar-before-views keeps a held Space on the same button', async () => {
  await withSlowViews(async (page, release) => {
    const model = page.getByTestId('agent-model-menu');
    await model.focus();
    const original = await model.elementHandle();
    await page.keyboard.down('Space');
    try {
      await release();
      await expect(model).toBeFocused();
      expect(await original.evaluate((node) => node === document.activeElement)).toBe(true);
      await expect(page.getByRole('menu')).toHaveCount(0);
    } finally {
      await page.keyboard.up('Space');
    }
    await expect(page.getByTestId('agent-model-option').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(model).toBeFocused();
  });
});

test('agent-toolbar-before-views honors Space and a held pointer', async () => {
  await withSlowViews(async (page, release) => {
    const skill = page.getByTestId('agent-skill-picker');
    await expect(skill).toHaveAttribute('aria-haspopup', 'dialog');
    await skill.press('Space');
    await expect(skill).toHaveAttribute('aria-busy', 'true');
    await page.keyboard.press('Escape');
    await expect(skill).toBeFocused();
    await expect(skill).not.toHaveAttribute('aria-busy', 'true');
    const effort = page.getByTestId('agent-effort-menu');
    await effort.hover();
    await page.mouse.down();
    try {
      await release();
      await expect(effort).toBeFocused();
      await expect(page.getByRole('menu')).toHaveCount(0);
      await expect(page.getByTestId('agent-skill-search')).toHaveCount(0);
    } finally {
      await page.mouse.up();
    }
    await expect(page.getByTestId('agent-effort-option').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(effort).toBeFocused();
  });
});

test('agent-toolbar-before-views opens a requested skill picker exactly once', async () => {
  await withSlowViews(async (page, release) => {
    const skill = page.getByTestId('agent-skill-picker');
    await skill.click();
    await expect(skill).toHaveAttribute('aria-busy', 'true');
    await release();
    await expect(page.getByTestId('agent-skill-search')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(skill).toBeFocused();
  });
});

// specs/desktop-performance.feature.md — agent-menu-on-demand
test('agent-menu-on-demand keeps the same controls and identifies the active popup', async () => {
  await withSlowViews(async (page, release) => {
    const model = page.getByTestId('agent-model-menu');
    const original = await model.elementHandle();
    await model.press('Enter');
    await release();
    await expect(page.getByTestId('agent-model-option').first()).toBeFocused();
    expect(await original.evaluate((el) => el.isConnected && el.getAttribute('aria-expanded'))).toBe('true');
    const menu = page.getByRole('menu');
    const popupId = await menu.getAttribute('id');
    expect(popupId).toBeTruthy();
    await expect(model).toHaveAttribute('aria-controls', popupId!);
    await page.keyboard.press('Escape');
    await expect(model).toBeFocused();
    expect(await original.evaluate((el) => el === document.activeElement)).toBe(true);
    await expect(model).toHaveAttribute('aria-expanded', 'false');
    await model.press('Space');
    await expect(page.getByTestId('agent-model-option').first()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(menu).toHaveCount(0);
    await expect(page.getByTestId('agent-effort-menu')).toBeFocused();
    await model.press('Enter');
    await expect(page.getByTestId('agent-model-option').first()).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(menu).toHaveCount(0);
    await expect(model).toBeFocused();
    await model.click();
    await expect(menu).toBeVisible();
    const box = await model.boundingBox();
    await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await expect(menu).toHaveCount(0);
    await expect(model).toBeFocused();
    await model.click();
    await expect(menu).toBeVisible();
    await page.mouse.click(10, 10);
    await expect(menu).toHaveCount(0);
    await expect(model).toHaveAttribute('aria-expanded', 'false');
    await expect(model).toBeFocused();
  });
});

test('agent-menu-on-demand keeps Skill search in toolbar tab order', async () => {
  await withSlowViews(async (page, release) => {
    const skill = page.getByTestId('agent-skill-picker');
    const search = page.getByTestId('agent-skill-search');
    const choices = page.getByTestId('agent-skill-option');
    await skill.press('Enter');
    await release();
    await expect(search).toBeFocused();
    await search.press('Shift+Tab');
    await expect(skill).toBeFocused({ timeout: 1000 });
    await page.keyboard.press('Tab');
    await expect(search).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(choices.first()).toBeFocused();
    await choices.last().press('Tab');
    await expect(search).toHaveCount(0);
    await expect(page.getByTestId('agent-model-menu')).toBeFocused();
    await skill.click();
    await expect(search).toBeFocused();
    await skill.click();
    await expect(search).toHaveCount(0);
    await expect(skill).toBeFocused();
    await skill.click();
    await expect(search).toBeFocused();
    await page.getByTestId('agent-model-menu').click();
    await expect(search).toHaveCount(0);
    await expect(page.getByRole('menu')).toBeVisible();
  });
});

// specs/desktop-performance.feature.md — agent-menu-first-navigation
test('agent-menu-first-navigation accepts immediate arrows after a pointer selection', async () => {
  await withSlowViews(async (page, release) => {
    await release();
    await page.getByTestId('agent-model-menu').click();
    await page.getByTestId('agent-model-option').filter({ hasText: 'Gemini 4 Argon' }).click();
    await expect(page.getByTestId('agent-model-menu')).toContainText('Gemini 4 Argon');
    const effort = page.getByTestId('agent-effort-menu');
    const items = page.getByTestId('agent-effort-option');
    const focusAtMount = await page.evaluateHandle(() => {
      const state = { index: -1 };
      const observer = new MutationObserver(() => {
        const choices = [...document.querySelectorAll('[data-testid="agent-effort-option"]')];
        if (!choices.length) return;
        observer.disconnect();
        // Observe the result of this commit before another input task.
        queueMicrotask(() => { state.index = choices.findIndex((item) => item === document.activeElement); });
      });
      observer.observe(document.body, { childList: true, subtree: true });
      return state;
    });
    await effort.press('Enter');
    await expect(items).toHaveCount(4);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    expect(await focusAtMount.jsonValue()).toEqual({ index: 0 });
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(items.nth(2)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(effort).toBeFocused();
  });
});

// Hold positioning callbacks without delaying real keyboard or pointer input.
async function beforePositioning(page: Page, press: () => Promise<void>) {
  const frame = await page.evaluateHandle(() => {
    const request = window.requestAnimationFrame;
    const cancel = window.cancelAnimationFrame;
    const held = new Map<number, FrameRequestCallback>();
    let id = 0;
    window.requestAnimationFrame = (callback) => {
      held.set(--id, callback);
      return id;
    };
    window.cancelAnimationFrame = (key) => { if (!held.delete(key)) cancel.call(window, key); };
    return () => {
      window.requestAnimationFrame = request;
      window.cancelAnimationFrame = cancel;
      held.forEach((callback) => requestAnimationFrame(callback));
      return new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    };
  });
  try {
    await press();
  } finally {
    await frame.evaluate((resume) => resume());
    await frame.dispose();
  }
}

// specs/desktop-performance.feature.md — agent-menu-first-navigation
test('agent-menu-first-navigation keeps the highlighted model across a late positioning frame', async () => {
  await withSlowViews(async (page, release) => {
    await release();
    const button = page.getByTestId('agent-model-menu');
    const options = page.getByTestId('agent-model-option');
    for (const key of ['Enter', 'ArrowDown', 'ArrowUp']) {
      await button.focus();
      const chosen = options.nth(key === 'ArrowUp' ? -2 : 2);
      await beforePositioning(page, async () => {
        await page.keyboard.press(key);
        if (key !== 'ArrowUp') await page.keyboard.press('ArrowDown');
        await page.keyboard.press(key === 'ArrowUp' ? 'ArrowUp' : 'ArrowDown');
        expect(await chosen.evaluate((el) => el === document.activeElement)).toBe(true);
      });
      await expect(chosen).toBeFocused({ timeout: 1000 });
      await expect(chosen).toHaveAttribute('data-highlighted', '');
      await page.keyboard.press('Escape');
      await expect(button).toBeFocused();
    }
  });
});

// specs/desktop-performance.feature.md — agent-menu-first-navigation
test('agent-menu-first-navigation accepts Tab immediately after a pointer press', async () => {
  await withSlowViews(async (page, release) => {
    await release();
    const effort = page.getByTestId('agent-effort-menu');
    for (const button of [page.getByTestId('agent-model-menu'), effort]) {
      const box = await button.boundingBox();
      await beforePositioning(page, async () => {
        await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
        expect(await button.getAttribute('aria-expanded')).toBe('true');
        await page.keyboard.press(button === effort ? 'Shift+Tab' : 'Tab');
        expect(await page.getByRole('menu').count()).toBe(0);
      });
      await expect(effort).toBeFocused();
    }
  });
});

// specs/desktop-performance.feature.md — agent-menu-skill-boundary
test('agent-menu-skill-boundary handles an early key and a click on the popup padding', async () => {
  await withSlowViews(async (page, release) => {
    await release();
    const button = page.getByTestId('agent-skill-picker');
    const search = page.getByTestId('agent-skill-search');
    await button.focus();
    await beforePositioning(page, async () => {
      await page.keyboard.press('Enter');
      await page.keyboard.press('Shift+Tab');
    });
    await expect(button).toBeFocused({ timeout: 1000 });
    await page.keyboard.press('Tab');
    await expect(search).toBeFocused();
    await page.getByTestId('agent-skill-menu').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Shift+Tab');
    await expect(button).toBeFocused({ timeout: 1000 });
    await page.keyboard.press('Tab');
    await expect(search).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(button).toBeFocused();
  });
});

// specs/desktop-performance.feature.md — agent-menu-focus-handoff
test('agent-menu-focus-handoff accepts the next key on a newly focused button', async () => {
  await withSlowViews(async (page, release) => {
    await release();
    const skill = page.getByTestId('agent-skill-picker');
    const model = page.getByTestId('agent-model-menu');
    await skill.press('Enter');
    await page.getByTestId('agent-skill-option').last().focus();
    await model.focus();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByTestId('agent-model-option').last()).toBeFocused({ timeout: 1000 });
    await expect(skill).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Escape');
    await expect(model).toBeFocused();
  });
});

// specs/desktop-performance.feature.md — agent-menu-focus-handoff
test('agent-menu-focus-handoff leaves the Address Bar ready to type', async () => {
  await withSlowViews(async (page, release) => {
    await release();
    await page.getByTestId('agent-skill-picker').click();
    await expect(page.getByTestId('agent-skill-search')).toBeFocused();
    const address = page.getByTestId('address');
    await address.click();
    await expect(page.getByTestId('agent-skill-menu')).toHaveCount(0);
    await page.keyboard.type('docs');
    await expect(address).toBeFocused({ timeout: 1000 });
    await expect(address).toHaveValue(/docs/);
  });
});

// specs/desktop-performance.feature.md — agent-menu-focus-handoff
test('agent-menu-focus-handoff dismisses the popup when the Command Palette takes focus', async () => {
  const { app, page } = await launchApp();
  try {
    const { menu } = chromeHelpers(() => app, () => page);
    await page.getByTestId('agent-toggle').press('Enter');
    for (const name of ['agent-model-menu', 'agent-skill-picker']) {
      const trigger = page.getByTestId(name);
      await trigger.press('Enter');
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      await menu(COMMAND_PALETTE_MENU_ID);
      const input = page.getByTestId('command-palette-input');
      await expect(input).toBeFocused();
      await expect(trigger).toHaveAttribute('aria-expanded', 'false', { timeout: 1000 });
      await expect(page.locator('[data-base-ui-inert]')).toHaveCount(0);
      await page.keyboard.type('History');
      await expect(input).toHaveValue('History');
      await input.press('Escape');
      await expect(input).toBeHidden();
    }
  } finally {
    await closeApp(app);
  }
});

// specs/desktop-performance.feature.md — agent-menu-leaves-with-composer
for (const fold of [false, true]) {
  test(`agent-menu-leaves-with-composer when the Command Palette ${fold ? 'folds the Agent Panel' : 'opens Agent Settings'}`, async () => {
    const { app, page } = await launchApp();
    try {
      const { menu } = chromeHelpers(() => app, () => page);
      if (fold) await page.setViewportSize({ width: 780, height: 600 });
      const toggle = page.getByTestId('agent-toggle');
      await toggle.press('Enter');
      const trigger = page.getByTestId(fold ? 'agent-skill-picker' : 'agent-model-menu');
      await trigger.press('Enter');
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      await menu(COMMAND_PALETTE_MENU_ID);
      const input = page.getByTestId('command-palette-input');
      await input.fill(fold ? 'Overview' : 'AI agent settings');
      await input.press('Enter');
      await expect(trigger).toBeHidden();
      await expect(page.getByTestId('agent-skill-menu')).toHaveCount(0, { timeout: 1000 });
      await expect(page.getByRole('menu', { includeHidden: true })).toHaveCount(0, { timeout: 1000 });
      await expect(page.locator('[data-base-ui-inert]')).toHaveCount(0);
      await (fold ? toggle : page.getByTestId('agent-settings-toggle')).click();
      await expect(trigger).toBeVisible();
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    } finally {
      await closeApp(app);
    }
  });
}

// specs/desktop-performance.feature.md — agent-menu-short-window
test('agent-menu-short-window keeps both ends of the lists within the viewport', async () => {
  await withSlowViews(async (page, release) => {
    await release();
    await page.setViewportSize({ width: 980, height: 360 });
    for (const name of ['model', 'skill']) {
      const isModel = name === 'model';
      const popup = isModel ? page.getByRole('menu') : page.getByTestId('agent-skill-menu');
      const options = page.getByTestId(`agent-${name}-option`);
      await page.getByTestId(isModel ? 'agent-model-menu' : 'agent-skill-picker').press(isModel ? 'ArrowUp' : 'Enter');
      await expect(popup).toBeVisible();
      await expect(popup).toBeInViewport({ ratio: 0.99, timeout: 1000 });
      if (isModel) await expect(options.last()).toBeFocused();
      else await options.last().focus();
      await expect(options.last()).toBeInViewport({ ratio: 0.99 });
      if (isModel) await page.keyboard.press('Home');
      else await options.first().focus();
      await expect(options.first()).toBeFocused();
      await expect(options.first()).toBeInViewport({ ratio: 0.99 });
      await page.keyboard.press('Escape');
      await expect(popup).toHaveCount(0);
    }
  });
});

// specs/desktop-performance.feature.md — agent-cancel-early-menu
test('agent-cancel-early-menu on a second click', async () => {
  await withSlowViews(async (page, release) => {
    const model = page.getByTestId('agent-model-menu');
    await model.click();
    await expect(model).toHaveAttribute('aria-busy', 'true');
    await model.click();
    await expect(model).not.toHaveAttribute('aria-busy', 'true', { timeout: 1000 });
    await release();
    await expect(model).toBeFocused();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await model.press('Enter');
    await expect(page.getByTestId('agent-model-option').first()).toBeFocused();
  });
});

test('agent-cancel-early-menu after moving focus', async () => {
  await withSlowViews(async (page, release) => {
    const input = page.getByTestId('agent-input');
    const model = page.getByTestId('agent-model-menu');
    await model.press('Enter');
    await expect(model).toHaveAttribute('aria-busy', 'true');
    await input.focus();
    await release();
    await expect(model).not.toHaveAttribute('aria-busy', 'true');
    await input.press('a');
    await expect(input).toHaveValue('a');
    await expect(input).toBeFocused();
    await expect(page.getByRole('menu')).toHaveCount(0);
  });
});

test('agent-cancel-early-menu on failure keeps the draft', async () => {
  await withSlowViews(async (page, release) => {
    const input = page.getByTestId('agent-input');
    await input.fill('Keep this text');
    await page.getByTestId('agent-model-menu').press('Enter');
    await release(true);
    await expect(page.getByTestId('agent-panel').getByRole('alert')).toContainText('couldn’t load');
    await expect(input).toHaveValue('Keep this text');
    await expect(input).toBeFocused({ timeout: 1000 });
    await expect(page.getByTestId('agent-send')).toBeDisabled();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Choose the model/ })).toHaveCount(0);
    await page.getByTestId('agent-collapse').press('Enter');
    await expect(page.getByTestId('agent-toggle')).toBeFocused();
  });
});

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
