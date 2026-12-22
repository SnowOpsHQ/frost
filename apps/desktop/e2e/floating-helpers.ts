import { expect, type ElectronApplication, type Page } from '@playwright/test';
import { FLOATING_VIEW_URL } from '@app/specs/floating-view.spec';
import { PROMPT_POINTER_SETTLE_MS, type PermissionDecision } from '@app/specs/permissions.spec';
import { pageAt } from './harness';

/** What the view's page reported of its card, at its own clock (ms since the epoch). */
export interface CardEvent {
  readonly at: number;
  readonly event: 'mount' | 'armed' | 'disarmed' | 'press' | 'visible' | 'hidden';
}

/**
 * Records every request card the floating view ever draws, from now on: call it before anything asks. A page of its
 * own document each time main makes the view, so it reports out to the test as it happens.
 */
export async function recordCards(app: ElectronApplication): Promise<{ cards(): number; latest(): CardEvent[] }> {
  const log: CardEvent[] = [];
  const context = app.context();
  await context.exposeBinding('__cardEvent', (_source, entry: CardEvent) => void log.push(entry));
  await context.addInitScript((url) => {
    if (location.href !== url) return;
    const say = (event: CardEvent['event']) => void (globalThis as unknown as { __cardEvent(entry: CardEvent): Promise<void> }).__cardEvent({ at: performance.timeOrigin + performance.now(), event });
    const CARD = '[data-testid="permission-prompt"]';
    new MutationObserver((records) => {
      for (const { type, target, addedNodes } of records) {
        if (type === 'attributes') {
          if (target instanceof Element && target.matches(CARD)) say(target.getAttribute('data-armed') === 'true' ? 'armed' : 'disarmed');
          continue;
        }
        for (const node of addedNodes) if (node instanceof Element && (node.matches(CARD) || node.querySelector(CARD))) say('mount');
      }
    }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-armed'] });
    addEventListener('pointerdown', () => say('press'), true);
    document.addEventListener('visibilitychange', () => say(document.visibilityState === 'visible' ? 'visible' : 'hidden'));
  }, FLOATING_VIEW_URL);
  return {
    cards: () => log.filter((entry) => entry.event === 'mount').length,
    latest: () => log.slice(Math.max(0, log.findLastIndex((entry) => entry.event === 'mount'))),
  };
}

/** The floating view over the page (specs/floating-view.feature.md): Playwright drives its page like any window's. */
export function floatingHelpers(getApp: () => ElectronApplication) {
  /** Its page, once main has made it (it is made on demand, and closed when idle). */
  const floating = (): Promise<Page> => pageAt(getApp(), FLOATING_VIEW_URL);

  /** Where main has it in the window, and whether it is above every other view; `null` while it is out. */
  const floatingPlace = () =>
    getApp().evaluate(({ BrowserWindow }, url) => {
      const { children } = BrowserWindow.getAllWindows()[0]!.contentView;
      const index = children.findIndex((child) => (child as Electron.WebContentsView).webContents?.getURL() === url);
      return index < 0 ? null : { ...children[index]!.getBounds(), onTop: index === children.length - 1 };
    }, FLOATING_VIEW_URL);

  /** The view is on screen with a permission request in it; answers its page. */
  const request = async (): Promise<Page> => {
    const view = await floating();
    await expect(view.getByTestId('permission-prompt')).toBeVisible();
    await expect.poll(floatingPlace).not.toBeNull();
    return view;
  };
  /** No request on screen, nor drawn in the view. */
  const noRequest = async (): Promise<void> => {
    await expect
      .poll(async () => {
        const drawn = getApp()
          .windows()
          .filter((window) => window.url() === FLOATING_VIEW_URL)
          .map((window) => window.getByTestId('permission-prompt').count().catch(() => 0));
        return (await Promise.all(drawn)).reduce((sum, count) => sum + count, 0);
      })
      .toBe(0);
  };

  /** Allow as a person gives it: the pointer rests on the card until it is armed, then presses. */
  const allow = async (): Promise<void> => {
    const view = await request();
    const button = view.getByTestId('permission-allow');
    await button.hover();
    await view.waitForTimeout(PROMPT_POINTER_SETTLE_MS + 100);
    await expect(view.getByTestId('permission-prompt')).toHaveAttribute('data-armed', 'true');
    await button.click();
  };
  const answer = async (decision: PermissionDecision): Promise<void> => {
    if (decision === 'allow') return allow();
    await (await request()).getByTestId(`permission-${decision}`).click();
  };

  /** The find bar, once it is on screen; answers the view's page. */
  const findBar = async (): Promise<Page> => {
    const view = await floating();
    await expect(view.getByTestId('find-bar')).toBeVisible();
    await expect.poll(floatingPlace).not.toBeNull();
    return view;
  };

  return { floating, floatingPlace, request, noRequest, answer, findBar };
}
