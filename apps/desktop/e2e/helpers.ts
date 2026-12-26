import { expect, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { BROWSE_PARTITION, NEW_TAB_LABEL } from '@app/specs/browser.spec';
import { SIDEBAR_PANEL_WIDTH_RANGE } from '@app/specs/seo-sidebar.spec';

/** A modifier for `press`: `mod` is Cmd on macOS and Ctrl elsewhere. */
export type KeyModifier = 'mod' | 'control' | 'shift' | 'alt';

/** Observe the theme change itself. Looking after a click can miss a low-contrast frame. */
export async function themeColourTransitions(page: Page, next: 'light' | 'dark', change: () => Promise<unknown>) {
  const observation = await page.evaluateHandle((next) => ({
    sample: new Promise<string[]>((resolve) => {
      const root = document.documentElement;
      const observer = new MutationObserver(() => {
        if (root.dataset.theme !== next) return;
        observer.disconnect();
        resolve(document.getAnimations().flatMap((a) =>
          a instanceof CSSTransition && a.playState === 'running' && /color|shadow/.test(a.transitionProperty)
            ? [a.transitionProperty + ' on ' + (a.effect instanceof KeyframeEffect ? a.effect.target?.getAttribute('class') : '')]
            : [],
        ));
      });
      observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    }),
  }), next);
  try {
    await change();
    await expect(page.locator('html')).toHaveAttribute('data-theme', next);
    return await observation.evaluate(({ sample }) => sample);
  } finally {
    await observation.dispose();
  }
}

/** Hold only the local views module, after the app's request checks.
 * The app:// request guard and security response headers stay installed. */
export async function withHeldModule(
  app: ElectronApplication,
  page: Page,
  pattern: RegExp,
  check: (wait: () => Promise<void>, release: (fail?: boolean) => Promise<void>) => Promise<void>,
): Promise<void> {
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
  }, pattern.source);
  try {
    const wait = () => expect.poll(() => gate.evaluate((hold) => hold.waiting())).toBe(true);
    await check(wait, async (fail = false) => {
      const loaded = fail ? null : page.waitForResponse(pattern);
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
}

/** specs/desktop-performance.feature.md — table-status-text, table-check-direction */
export async function checkTableMarkSpacing(cell: Locator, hanging: boolean): Promise<void> {
  await expect(cell).toHaveAttribute('data-status-mark', 'pass');
  await expect(cell.locator('*')).toHaveCount(0);
  const offsets = await cell.evaluate((cell) => {
    const original = cell.getAttribute('dir');
    try {
      return ['ltr', 'rtl'].map((direction) => {
        cell.setAttribute('dir', direction);
        const style = getComputedStyle(cell, '::before');
        const gap = parseFloat(style.getPropertyValue('--space-2'));
        return { start: parseFloat(style.marginInlineStart), end: parseFloat(style.marginInlineEnd), gap };
      });
    } finally {
      if (original === null) cell.removeAttribute('dir');
      else cell.setAttribute('dir', original);
    }
  });
  for (const { start, end, gap } of offsets) {
    expect(start).toBe(hanging ? -9 - gap : -1);
    expect(end).toBe(gap - 1);
  }
}

/** specs/desktop-performance.feature.md — long-list-repaint */
export async function checkScrollBackground(scroll: Locator, sheet: Locator): Promise<void> {
  const background = await sheet.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(background).toMatch(/^rgb\(/);
  expect(await scroll.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(background);
}

/** specs/design-tokens.feature.md · keyboard-reading-blocks. A read-only scroller in the tab order. */
export async function checkReadingKeys(previous: Locator, block: Locator, name: string): Promise<void> {
  await previous.press('Tab');
  await expect(block).toBeFocused();
  await expect(block).toHaveAccessibleName(name);
  expect(await block.evaluate((el) => el.tabIndex)).toBe(0);
  await expect(block).not.toHaveCSS('box-shadow', 'none');
  await expect(block).toHaveCSS('outline-width', '2px');
  const clearance = await block.evaluate((el) => {
    const frame = el.closest('.seo-body, .help-body')!.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return Math.min(box.top - frame.top, frame.bottom - box.bottom);
  });
  expect(clearance).toBeGreaterThanOrEqual(4);
  expect(await block.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);
  await block.press('End');
  await expect.poll(() => block.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThan(1);
  await block.press('Shift+Tab');
  await expect(previous).toBeFocused();
}

/**
 * The e2e helpers the suites share, bound to a suite's current app and chrome page (getters, as
 * suites relaunch). Everything acts through main (`app.evaluate`) or the chrome page; nothing here
 * is a production test hook.
 */
export function chromeHelpers(getApp: () => ElectronApplication, getPage: () => Page) {
  const app = (): ElectronApplication => getApp();
  const page = (): Page => getPage();

  /** Every live browse-session WebContents (the tabs' pages), as main sees them. */
  const browseContents = (): Promise<{ id: number; url: string }[]> =>
    app().evaluate(({ session, webContents }, partition) => {
      const browse = session.fromPartition(partition);
      return webContents
        .getAllWebContents()
        .filter((c) => !c.isDestroyed() && c.session === browse)
        .map((c) => ({ id: c.id, url: c.getURL() }));
    }, BROWSE_PARTITION);

  /** The WebContents id showing `url`, once exactly one does. */
  const contentsIdAt = async (url: string): Promise<number> => {
    await expect.poll(async () => (await browseContents()).filter((c) => c.url === url).length).toBe(1);
    return (await browseContents()).find((c) => c.url === url)!.id;
  };

  /** WebContents ids of the views attached to the app window's contentView (all visible ones). */
  const attachedViewIds = (): Promise<number[]> =>
    app().evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.contentView.children.map((child) => (child as Electron.WebContentsView).webContents.id),
    );

  /** Clicks an application-menu item in main, as its accelerator would. */
  const menu = async (id: string): Promise<void> => {
    await app().evaluate(({ Menu }, id) => {
      const item = Menu.getApplicationMenu()?.getMenuItemById(id);
      if (!item) throw new Error(`no menu item ${id}`);
      item.click();
    }, id);
  };

  /** Runs `script` in a tab (`webContents.executeJavaScript`, which waits for a loading page); resolves its value. */
  const run = (id: number, script: string): Promise<unknown> =>
    app().evaluate(({ webContents }, { id, script }) => webContents.fromId(id)!.executeJavaScript(script) as Promise<unknown>, { id, script });

  /**
   * Runs `script` in a tab's main frame, or in its first subframe whose URL starts with
   * `framePrefix` (`WebFrameMain.executeJavaScript`, which does not wait for a load); resolves its
   * (awaited) value.
   */
  const runInFrame = (id: number, script: string, framePrefix?: string): Promise<unknown> =>
    app().evaluate(
      ({ webContents }, { id, script, framePrefix }) => {
        const main = webContents.fromId(id)!.mainFrame;
        const frame = framePrefix === undefined ? main : main.frames.find((f) => f.url.startsWith(framePrefix));
        if (!frame) throw new Error(`no frame at ${framePrefix}`);
        return frame.executeJavaScript(script) as Promise<unknown>;
      },
      { id, script, framePrefix },
    );

  const urlOf = (id: number): Promise<string> => app().evaluate(({ webContents }, id) => webContents.fromId(id)!.getURL(), id);

  /** A real click (trusted `input-event`s, so a user gesture) at the centre of `selector` in a tab. */
  const realClick = async (id: number, selector: string, button: 'left' | 'right' = 'left'): Promise<void> => {
    const [x, y] = (await run(
      id,
      `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]; })()`,
    )) as [number, number];
    await app().evaluate(
      ({ webContents }, { id, x, y, button }) => {
        const contents = webContents.fromId(id)!;
        contents.sendInputEvent({ type: 'mouseDown', x, y, button, clickCount: 1 });
        contents.sendInputEvent({ type: 'mouseUp', x, y, button, clickCount: 1 });
      },
      { id, x, y, button },
    );
  };

  /** Sends a real key press (down + up) to a tab's or the chrome's WebContents; it passes through `before-input-event`. */
  const press = async (target: number | 'chrome', keyCode: string, modifiers: KeyModifier[] = []): Promise<void> => {
    await app().evaluate(
      ({ BrowserWindow, webContents }, { target, keyCode, modifiers }) => {
        const contents = target === 'chrome' ? BrowserWindow.getAllWindows()[0]!.webContents : webContents.fromId(target)!;
        const mods = modifiers.map((m) => (m === 'mod' ? (process.platform === 'darwin' ? 'meta' : 'control') : m));
        contents.sendInputEvent({ type: 'keyDown', keyCode, modifiers: mods });
        contents.sendInputEvent({ type: 'keyUp', keyCode, modifiers: mods });
      },
      { target, keyCode, modifiers },
    );
  };

  const strip = () => page().getByTestId('tab');
  const activeTab = () => page().locator('[data-testid="tab"][aria-selected="true"]');
  const address = () => page().getByTestId('address');

  /** Types `input` into the address bar and presses Enter. */
  const go = async (input: string): Promise<void> => {
    await address().click();
    await address().fill(input);
    await address().press('Enter');
  };

  /**
   * A barrier: once this returns, the chrome has rendered a browser state main took after
   * everything that happened before the call (it asks main to focus the address bar, which bumps the
   * state's version, and waits for the chrome to do it).
   */
  const chromeCaughtUp = async (): Promise<void> => {
    await page().evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await menu('focus-address-bar');
    await expect(address()).toBeFocused();
  };

  /** Closes every tab (the last close leaves one fresh empty tab) and waits until no page is left. */
  const closeAllTabs = async (): Promise<void> => {
    const count = await strip().count();
    for (let i = 0; i < count; i++) await menu('close-tab');
    await expect(strip()).toHaveCount(1);
    await expect(activeTab()).toHaveAttribute('title', NEW_TAB_LABEL);
    await expect.poll(browseContents).toEqual([]);
  };

  return { browseContents, contentsIdAt, attachedViewIds, menu, run, runInFrame, urlOf, realClick, press, strip, activeTab, address, go, chromeCaughtUp, closeAllTabs };
}

/**
 * The text cut inside its own box under `root` (specs/design-tokens.feature.md, The panels at 300px): each
 * element laid out as a box that holds text of its own (a visually hidden one aside) whose text runs past
 * its box (`scrollWidth > clientWidth`: text clipped inside its box counts, which comparing boxes with the
 * panel's edge missed), and each select whose chosen option needs more room than it has (a copy holding
 * only that option, at its own width). Each as `tag.class "text" +px`; none is `[]`.
 */
export function cutText(root: Locator): Promise<string[]> {
  return root.evaluate((top) => {
    const cut: string[] = [];
    for (const el of [top, ...top.querySelectorAll('*')] as HTMLElement[]) {
      if (!(el instanceof HTMLElement) || el.closest('.visually-hidden') || el.tagName === 'OPTION' || el.getClientRects().length === 0) continue;
      const style = getComputedStyle(el);
      if (style.display === 'inline' || style.display === 'contents') continue;
      let over: number;
      let text: string;
      if (el instanceof HTMLSelectElement) {
        text = el.options[el.selectedIndex]?.text ?? '';
        const copy = el.cloneNode(false) as HTMLSelectElement;
        copy.append(new Option(text));
        // CSSOM, not a style attribute (the chrome's CSP).
        copy.style.position = 'absolute';
        copy.style.width = 'auto';
        copy.style.minWidth = '0';
        copy.style.maxWidth = 'none';
        el.after(copy);
        over = Math.ceil(copy.getBoundingClientRect().width - el.getBoundingClientRect().width);
        copy.remove();
      } else {
        if (![...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== '')) continue;
        text = el.textContent!.trim();
        over = el.scrollWidth - el.clientWidth;
      }
      if (over > 0) cut.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${text.slice(0, 40)}" +${over}px`);
    }
    return cut;
  });
}

/** How far `scroller` scrolls sideways (0: it doesn't). */
export const sidewaysScroll = (scroller: Locator): Promise<number> => scroller.evaluate((el) => el.scrollWidth - el.clientWidth);

/**
 * Sets the SEO panel to its narrowest width (Home on its separator) for `body`, then gives it back the width
 * it had: keyboard steps up to the last one under it, then a drag for the rest (the default, 360px, isn't a
 * whole number of steps from either end). The drag starts at the minimum plus those steps and is under one
 * step (24px), so the tab view's edge moves too little to cross a parked cursor (seo-sidebar.e2e.ts,
 * drag-resize-moves-page-view). A failure in `body` is the one reported, even if restoring then fails too.
 */
export async function atNarrowestPanel(page: Page, body: () => Promise<void>): Promise<void> {
  const separator = page.getByTestId('seo-resize');
  const found = Number(await separator.getAttribute('aria-valuenow'));
  const { min, keyboardStep } = SIDEBAR_PANEL_WIDTH_RANGE;
  await separator.focus();
  await page.keyboard.press('Home');
  await expect(separator).toHaveAttribute('aria-valuenow', String(min));
  await separator.blur();
  let failure: unknown = null;
  try {
    await body();
  } catch (error) {
    failure = error;
  }
  try {
    const steps = Math.floor((found - min) / keyboardStep);
    await separator.focus();
    for (let i = 0; i < steps; i++) await page.keyboard.press('ArrowRight');
    await separator.blur();
    // A loaded runner (Windows most of all) sometimes delivers only part of a drag: drag again for what is left.
    for (let tries = 0; tries < 3; tries++) {
      const rest = found - Number(await separator.getAttribute('aria-valuenow'));
      if (rest <= 0) break;
      const box = (await separator.boundingBox())!;
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + rest / 2, y, { steps: 4 });
      await page.mouse.move(x + rest, y, { steps: 4 });
      await page.mouse.up();
    }
    await expect(separator).toHaveAttribute('aria-valuenow', String(found));
  } catch (error) {
    if (failure === null) throw error;
  }
  if (failure !== null) throw failure;
}
