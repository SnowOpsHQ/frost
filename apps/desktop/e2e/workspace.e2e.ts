// Specs: specs/workspace-layout.spec.ts (WORKSPACE_GAP, pageViewRadius) · Acceptance: specs/workspace-layout.feature.md
// (page-view-matches-the-card, narrow-window-keeps-the-sheets-whole, default-width-keeps-its-layout,
// page-view-corner-is-drawn-rounded). It runs on
// Linux, Windows and macOS and proves, on each, the view's bounds against the page card, the radius main passed to
// setBorderRadius (a spy: Electron has no getter), and, from a screen capture, that the corner is drawn rounded.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { BROWSER_MENU_IDS } from '@app/specs/browser-menu.spec';
import { COMMAND_PALETTE_MENU_ID } from '@app/specs/command-palette.spec';
import { DEVTOOLS_MENU_ID } from '@app/specs/devtools.spec';
import { fitRenderViewport } from '@app/specs/render-profile.spec';
import { AGENT_PANEL_WIDTH, AGENT_PANEL_WIDTH_STORAGE_KEY } from '@app/specs/agent-panel.spec';
import { SEO_CATEGORIES } from '@app/specs/seo-rules.spec';
import { PAGE_MIN_WIDTH, SIDEBAR_PANEL_WIDTH, SIDEBAR_RAIL_NAMED_WIDTH, SIDEBAR_TOGGLE_MENU_ID } from '@app/specs/seo-sidebar.spec';
import { NARROW_WINDOW, PAGE_SHEET_INSET, pageViewRadius, TIGHT_WORKSPACE_BELOW, WORKSPACE_GAP, WORKSPACE_GAP_TIGHT, workspaceGap, workspaceRowChrome, workspaceRowWidth } from '@app/specs/workspace-layout.spec';
import { floatingHelpers } from './floating-helpers';
import { closeApp, launchApp } from './harness';
import { chromeHelpers, cutText } from './helpers';
import { RC, renderHelpers } from './render-helpers';

let app: ElectronApplication;
let page: Page;
const render = renderHelpers(
  () => app,
  () => page,
);
const { go, menu, press, realClick, run, contentsIdAt } = chromeHelpers(
  () => app,
  () => page,
);
const { findBar, floatingPlace } = floatingHelpers(() => app);

const html = (title: string, body = '') => `<!doctype html><title>${title}</title><body style="margin:0"><button id="go" style="margin:24px" onclick="document.documentElement.requestFullscreen()">Fullscreen</button><h1>${title}</h1>${body}</body>`;
/** The corner test's page colour: magenta reads the same in an RGBA and a BGRA bitmap. */
const CORNER_PAGE = '#ff00ff';
let server: ReturnType<typeof createServer>;
let origin = '';

test.beforeAll(async () => {
  server = createServer((request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://x').pathname;
    // page-view-corner-is-drawn-rounded: one flat colour no chrome sheet uses, so each screen pixel says whether it is the page's.
    if (pathname === '/corner') return response.writeHead(200, { 'Content-Type': 'text/html' }).end(`<!doctype html><title>Corner</title><body style="margin:0;background:${CORNER_PAGE}">`);
    response.writeHead(200, { 'Content-Type': 'text/html' }).end(html(pathname === '/' ? 'Home' : 'Page'));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  ({ app, page } = await launchApp());
  await page.waitForLoadState('domcontentloaded');
  // Electron has no getter for a view's radius: a spy on the View prototype's setter records the last
  // value main passed for each view (installed before the first tab's view exists). That is the value
  // asked for on this OS, not proof that the compositor drew the corner rounded.
  const installed = await app.evaluate(({ WebContentsView }) => {
    let proto: object | null = WebContentsView.prototype;
    while (proto && !Object.prototype.hasOwnProperty.call(proto, 'setBorderRadius')) proto = Object.getPrototypeOf(proto) as object | null;
    if (!proto) return false;
    const radii = new WeakMap<object, number>();
    (globalThis as { __frostRadii?: WeakMap<object, number> }).__frostRadii = radii;
    const host = proto as { setBorderRadius: (radius: number) => void };
    const original = host.setBorderRadius;
    host.setBorderRadius = function (this: object, radius: number) {
      radii.set(this, radius);
      return original.call(this, radius);
    };
    return true;
  });
  expect(installed).toBe(true);
});

test.afterAll(async () => {
  await closeApp(app);
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

type Box = { x: number; y: number; width: number; height: number };

/** The attached view's bounds and the radius main last gave it, and the window's content size. */
const viewState = () =>
  app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]!;
    const view = win.contentView.children[0] as Electron.WebContentsView | undefined;
    const radii = (globalThis as { __frostRadii?: WeakMap<object, number> }).__frostRadii;
    const [width = 0, height = 0] = win.getContentSize();
    return { content: { width, height }, bounds: view ? view.getBounds() : null, radius: view ? (radii?.get(view) ?? null) : null };
  });

const box = (selector: string) =>
  page.evaluate((selector) => {
    const el = document.querySelector(selector);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }, selector);

const near = (a: number, b: number) => Math.abs(a - b) <= 1;
const sameBox = (a: Box, b: Box) => near(a.x, b.x) && near(a.y, b.y) && near(a.width, b.width) && near(a.height, b.height);

/**
 * The page card and the view line up (each edge within 1px), the view has `radius`, and the sheets
 * beside the page sheet (which holds the card) stand WORKSPACE_GAP off it: the SEO sidebar's right edge
 * on the left, the agent panel's left edge on the right; with the agent collapsed or folded
 * the page sheet reaches the workspace's right inset.
 */
async function cardMatches(radius: number, view: (card: Box) => Box = (card) => card): Promise<void> {
  await expect
    .poll(async () => {
      const [state, card, sheet, sidebar, agent, width] = await Promise.all([viewState(), box('.page-area'), box('.page-sheet'), box('.seo'), box('.agent:not([hidden])'), page.evaluate(() => innerWidth)]);
      // The workspace's gap at this width: tight under TIGHT_WORKSPACE_BELOW.
      const gap = workspaceGap(width);
      if (!state.bounds || !card || !sheet || !sidebar) return 'missing';
      const want = view(card);
      if (!sameBox(state.bounds, want)) return `view ${JSON.stringify(state.bounds)} card ${JSON.stringify(want)}`;
      if (state.radius !== radius) return `radius ${state.radius}`;
      if (!near(sheet.x - (sidebar.x + sidebar.width), gap)) return `left gap ${sheet.x - (sidebar.x + sidebar.width)}`;
      if (agent && !near(agent.x - (sheet.x + sheet.width), gap)) return `right gap ${agent.x - (sheet.x + sheet.width)}`;
      if (!agent && !near(width - (sheet.x + sheet.width), gap)) return `right inset ${width - (sheet.x + sheet.width)}`;
      return 'ok';
    })
    .toBe('ok');
}

const PLAIN = pageViewRadius({ fullscreen: false });

test('default-width-keeps-its-layout', async () => {
  // The default 1280px window (the chrome laid out at that width: a tiling window manager ignores the
  // window's own), the SEO sheet open at its default width beside the rail's names, which fit with the
  // agent open too (specs/workspace-layout.feature.md). `card` below is the
  // page sheet: the sheet beside the others, which holds the page card.
  await go(`${origin}/default`);
  await contentsIdAt(`${origin}/default`);
  if ((await page.getByTestId('seo-sidebar').getAttribute('data-open')) !== 'true') await page.getByTestId('seo-toggle').click();
  await expect(page.getByTestId('seo-panel')).toBeVisible();
  await expect(page.getByTestId('agent-panel')).toHaveCount(0);
  const { content } = await viewState();
  const height = Math.min(700, content.height);
  // Main clamps the view to the window: where the window is narrower than 1280px (a tiled one), only
  // the chrome's layout is checked, the view against the card in page-view-matches-the-card.
  const viewMatchesIfItFits = () => (content.width >= 1280 ? cardMatches(PLAIN) : Promise.resolve());
  const G = WORKSPACE_GAP.px;
  const measure = async () => {
    const [width, seoRail, panel, card, agent] = await Promise.all([page.evaluate(() => innerWidth), box('.seo-rail'), box('.seo-panel'), box('.page-sheet'), box('.agent')]);
    if (!seoRail || !panel || !card) return null;
    return { width, seoRail, panel, card, agent };
  };
  try {
    await page.setViewportSize({ width: 1280, height });
    const collapsed = { leftEdge: G, railToSheet: G, sheet: SIDEBAR_PANEL_WIDTH, sheetToCard: G, rightInset: G, card: workspaceRowWidth(1280) - workspaceRowChrome({ sidebar: true, agent: false }, G, SIDEBAR_RAIL_NAMED_WIDTH) - SIDEBAR_PANEL_WIDTH };
    await expect
      .poll(async () => {
        const m = await measure();
        if (!m) return 'missing';
        if (m.agent) return 'agent rendered';
        const got = { leftEdge: m.seoRail.x, railToSheet: m.panel.x - (m.seoRail.x + m.seoRail.width), sheet: m.panel.width, sheetToCard: m.card.x - (m.panel.x + m.panel.width), rightInset: m.width - (m.card.x + m.card.width), card: m.card.width };
        return (Object.keys(collapsed) as (keyof typeof collapsed)[]).every((k) => Math.abs(got[k] - collapsed[k]) <= 1) ? 'ok' : JSON.stringify(got);
      })
      .toBe('ok');
    await viewMatchesIfItFits();
    // Open, the agent panel is its default width, the gap past the card and from the window's edge; the
    // card is as much narrower as the panel and its gap.
    await page.getByTestId('agent-toggle').click();
    await expect(page.getByTestId('agent-panel')).toHaveAttribute('data-open', 'true');
    const open = { cardToAgent: G, agent: AGENT_PANEL_WIDTH, rightInset: G, card: collapsed.card - AGENT_PANEL_WIDTH - G };
    await expect
      .poll(async () => {
        const m = await measure();
        if (!m?.agent) return 'missing';
        const got = { cardToAgent: m.agent.x - (m.card.x + m.card.width), agent: m.agent.width, rightInset: m.width - (m.agent.x + m.agent.width), card: m.card.width };
        return (Object.keys(open) as (keyof typeof open)[]).every((k) => Math.abs(got[k] - open[k]) <= 1) ? 'ok' : JSON.stringify(got);
      })
      .toBe('ok');
    await viewMatchesIfItFits();
    await page.getByTestId('agent-collapse').click();
    await expect(page.getByTestId('agent-panel')).toHaveCount(0);
    await viewMatchesIfItFits();
  } finally {
    // Back to the window's own size: the emulated 1280px would otherwise stay for the next test.
    await page.setViewportSize(content);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.disableDeviceEmulation());
  }
});

test('page-view-matches-the-card', async () => {
  const url = `${origin}/page`;
  await go(url);
  const id = await contentsIdAt(url);
  const sidebarOpen = () => page.getByTestId('seo-sidebar').getAttribute('data-open');
  if ((await sidebarOpen()) !== 'true') await page.getByTestId('seo-toggle').click();
  await expect(page.getByTestId('seo-panel')).toBeVisible();
  await cardMatches(PLAIN);
  // Two more layouts, inside the window (main clamps the view to it): the chrome is laid out at a set
  // size, as the sidebar's suites do (a tiling window manager ignores the window's own size).
  const { content } = await viewState();
  for (const size of [
    { width: content.width - 60, height: content.height - 20 },
    { width: Math.max(700, content.width - 160), height: content.height - 60 },
  ]) {
    await page.setViewportSize(size);
    await cardMatches(PLAIN);
  }
  try {
    // The SEO sidebar at its narrowest and widest, then collapsed to its rail.
    const separator = page.getByTestId('seo-resize');
    await separator.focus();
    await page.keyboard.press('Home');
    await cardMatches(PLAIN);
    await page.keyboard.press('End');
    await cardMatches(PLAIN);
    await page.keyboard.press('Home');
    await page.getByTestId('seo-toggle').click();
    await expect(page.getByTestId('seo-panel')).toHaveCount(0);
    await cardMatches(PLAIN);
    // The agent panel open, then collapsed: it renders nothing and the card reaches the right inset.
    await page.getByTestId('agent-toggle').click();
    await expect(page.getByTestId('agent-panel')).toHaveAttribute('data-open', 'true');
    await cardMatches(PLAIN);
    await page.getByTestId('agent-collapse').click();
    await expect(page.getByTestId('agent-panel')).toHaveCount(0);
    await cardMatches(PLAIN);
    await page.getByTestId('seo-toggle').click();
    await expect(page.getByTestId('seo-panel')).toBeVisible();
    await cardMatches(PLAIN);
    // The find bar floats over the page and leaves the card where it is; the render notes row in the page
    // sheet (cookies off opens it) pushes it down.
    const still = await box('.page-area');
    await press(id, 'F', ['mod']);
    const view = await findBar();
    await cardMatches(PLAIN);
    expect(await box('.page-area')).toEqual(still);
    await render.setOverrides({ cookies: true });
    await expect(page.getByTestId(RC.notes)).toBeVisible();
    await cardMatches(PLAIN);
    await view.getByTestId('find-close').click();
    await expect.poll(floatingPlace).toBeNull();
    await cardMatches(PLAIN);
    // A render profile with no device preset: no frame, the view still fills the card at its corner.
    await render.applyProfile({ js: true });
    await expect(page.getByTestId('tab-render-profile')).toBeVisible();
    await cardMatches(PLAIN, (card) => {
      const { view } = fitRenderViewport(card, 'none');
      return { x: card.x + view.x, y: card.y + view.y, width: view.width, height: view.height };
    });
    // Reset (the Browser menu's), twice: the profile, then the overrides; the notes row goes with them.
    await render.click(BROWSER_MENU_IDS.resetProfile);
    await expect(page.getByTestId('tab-render-profile')).toHaveCount(0);
    await render.click(BROWSER_MENU_IDS.resetOverrides);
    await expect(page.getByTestId(RC.notes)).toHaveCount(0);
    await expect(page.getByTestId('status-render-profile')).toHaveCount(0);
    await cardMatches(PLAIN);
    // The DevTools drawer under the row.
    await menu(DEVTOOLS_MENU_ID);
    await expect(page.getByTestId('devtools')).toBeVisible();
    await cardMatches(PLAIN);
    // The page card ends the page sheet's inset above the sheet's foot, and the sheet one gap above the drawer.
    const [card, sheet, drawer] = await Promise.all([box('.page-area'), box('.page-sheet'), box('.devtools')]);
    expect(near(sheet!.y + sheet!.height - (card!.y + card!.height), PAGE_SHEET_INSET.px)).toBe(true);
    expect(near(drawer!.y - (sheet!.y + sheet!.height), workspaceGap(await page.evaluate(() => innerWidth)))).toBe(true);
    await menu(DEVTOOLS_MENU_ID);
    await expect(page.getByTestId('devtools')).toHaveCount(0);
    // The command palette's band pushes the card down.
    await menu(COMMAND_PALETTE_MENU_ID);
    await expect(page.getByTestId('command-palette')).toBeVisible();
    await cardMatches(PLAIN);
    // Measured once its opening animation (a slight scale) is over.
    await page.getByTestId('command-palette').evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
    const [band, below] = await Promise.all([box('[data-testid="command-palette"]'), box('.page-area')]);
    // The page sheet's inset between the palette's card and the page card.
    expect(near(below!.y - (band!.y + band!.height), PAGE_SHEET_INSET.px)).toBe(true);
    await page.getByTestId('command-palette-input').press('Escape');
    await expect(page.getByTestId('command-palette')).toHaveCount(0);
    await cardMatches(PLAIN);
    // A chrome too narrow for both panels: the page is held at its minimum, so the agent panel opening
    // and collapsing beside the SEO sheet moves the card without resizing it, and the view follows.
    await page.setViewportSize({ width: 600, height: content.height - 60 });
    await cardMatches(PLAIN);
    await page.getByTestId('agent-toggle').click();
    await expect(page.getByTestId('agent-panel')).toHaveAttribute('data-open', 'true');
    await cardMatches(PLAIN);
    await page.getByTestId('agent-collapse').click();
    await expect(page.getByTestId('agent-panel')).toHaveCount(0);
    await cardMatches(PLAIN);
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.disableDeviceEmulation());
  }
  // HTML fullscreen: the view fills the window, with no corner; leaving gives the card's back.
  await realClick(id, '#go');
  await expect.poll(() => run(id, 'document.fullscreenElement !== null')).toBe(true);
  await expect
    .poll(async () => {
      const { content, bounds, radius } = await viewState();
      return bounds !== null && bounds.x === 0 && bounds.width === content.width && bounds.y + bounds.height === content.height && radius === 0;
    })
    .toBe(true);
  await press(id, 'Escape');
  await expect.poll(() => run(id, 'document.fullscreenElement === null')).toBe(true);
  await cardMatches(PLAIN);
});

test('narrow-window-keeps-the-sheets-whole', async () => {
  // The chrome laid out at the window's minimum width (a tiling window manager ignores the window's own
  // size), the SEO sheet open on Overview, the agent collapsed (specs/workspace-layout.feature.md).
  await go(`${origin}/narrow`);
  await contentsIdAt(`${origin}/narrow`);
  if ((await page.getByTestId('seo-sidebar').getAttribute('data-open')) !== 'true') await page.getByTestId('seo-toggle').click();
  if ((await page.getByTestId('seo-panel').getAttribute('data-panel')) !== 'overview') await page.locator('[data-testid="seo-rail-item"][data-panel="overview"]').click();
  await expect(page.getByTestId('seo-panel')).toHaveAttribute('data-panel', 'overview');
  await expect(page.getByTestId('agent-panel')).toHaveCount(0);
  // The audit is in: Overview shows its summary.
  await expect(page.locator('.overview-hero')).toBeVisible({ timeout: 30_000 });
  const padding = () => page.locator('.seo-body').evaluate((el) => getComputedStyle(el).paddingLeft);
  // Inside the window's own height (main clamps the view to the window; a tiling window manager sets it).
  const height = Math.min(700, (await viewState()).content.height);
  try {
    // A width the panel's minimum fits: the canvas's 16px.
    await page.setViewportSize({ width: 900, height });
    await expect.poll(padding).toBe('16px');
    // Overview's summary at the default panel width: one card, the score beside its words, nothing cut, and
    // the findings straight below it, --space-4 (12px) down (seo-sidebar.feature.md, Overview, the summary).
    expect(await summaryLayout()).toEqual({ beside: true, marks: SEO_CATEGORIES.length, issuesGap: 12 });
    expect(await cutText(page.locator('.overview-hero'))).toEqual([]);
    // The window's minimum, and the earlier ones (626px before the Settings button joined the chrome row,
    // 588px before the agent's toggle did), which a tiling window manager may still impose: the same rules
    // hold at each.
    for (const width of [NARROW_WINDOW.width, 626, 588]) {
      if ((await page.getByTestId('seo-panel').getAttribute('data-panel')) !== 'overview') await page.locator('[data-testid="seo-rail-item"][data-panel="overview"]').click();
      await expect(page.getByTestId('seo-panel')).toHaveAttribute('data-panel', 'overview');
      await page.setViewportSize({ width, height });
      // Each within a pixel: on a scaled display the chrome's width is a fraction off the one asked for.
      // Tight gaps everywhere: the window's edges and between every two sheets; the collapsed agent takes
      // no room, so the page sheet ends the inset from the window's right edge.
      const T = WORKSPACE_GAP_TIGHT.px;
      const seoSheet = workspaceRowWidth(width) - PAGE_MIN_WIDTH - workspaceRowChrome({ sidebar: true, agent: false }, workspaceGap(width));
      if (width === NARROW_WINDOW.width) expect(seoSheet).toBe(NARROW_WINDOW.seoSheet);
      const want = { rightEdge: T, leftEdge: T, railToSheet: T, sheetToCard: T, panel: seoSheet, card: PAGE_MIN_WIDTH };
      await expect
        .poll(async () => {
          // `card`: the page sheet, PAGE_MIN_WIDTH at its outer width (the page card in it the inset less at both sides).
          const [chrome, agent, seoRail, panel, card] = await Promise.all([page.evaluate(() => innerWidth), box('.agent'), box('.seo-rail'), box('.seo-panel'), box('.page-sheet')]);
          if (agent) return 'agent rendered';
          if (!seoRail || !panel || !card) return 'missing';
          const got = {
            rightEdge: chrome - (card.x + card.width),
            leftEdge: seoRail.x,
            railToSheet: panel.x - (seoRail.x + seoRail.width),
            sheetToCard: card.x - (panel.x + panel.width),
            panel: panel.width,
            card: card.width,
          };
          return (Object.keys(want) as (keyof typeof want)[]).every((k) => Math.abs(got[k] - want[k]) <= 1) ? 'ok' : JSON.stringify(got);
        })
        .toBe('ok');
      // Under the panel's minimum the body gives its content the padding back, Overview's first card fits
      // inside the body's padding edge (boxes), and no text is cut inside its own box either: the body
      // doesn't scroll sideways, the score card's text column and each of its lines, and the first toggle
      // or action, are no wider inside than their boxes (scrollWidth <= clientWidth).
      await expect.poll(padding).toBe('4px');
      if (width === NARROW_WINDOW.width) {
        // Measure both clock widths without changing the live audit or depending on the runner's time.
        const rows = await page.locator('.seo-foot').evaluate((footer) => {
          const sample = footer.cloneNode(true) as HTMLElement;
          footer.after(sample);
          try {
            const summary = sample.querySelector('[data-testid="seo-duration"]')!;
            const quick = sample.querySelector('.finding-quick')!;
            return ['9:59:59 AM', '12:59:59 PM'].map((time) => {
              // React's text nodes: "Audited ", the time, a space.
              summary.childNodes[1]!.textContent = time;
              const audit = summary.getBoundingClientRect();
              const button = quick.getBoundingClientRect();
              return audit.right <= button.left && audit.top >= button.top && audit.bottom <= button.bottom;
            });
          } finally {
            sample.remove();
          }
        });
        expect(rows).toEqual([true, true]);
      }
      const facts = await page.locator('.seo-body').evaluate((body) => {
        const limit = body.getBoundingClientRect().right - parseFloat(getComputedStyle(body).paddingRight);
        const card = body.querySelector('.overview-hero')!;
        const text = card.querySelector('.overview-score-text') as HTMLElement | null;
        const control = body.querySelector('.seo-toggle, .seo-action') as HTMLElement | null;
        const cut = (el: Element) => el.scrollWidth > el.clientWidth;
        return {
          cardInside: [card, ...card.querySelectorAll('*:not(.visually-hidden)')].every((el) => el.getBoundingClientRect().right <= limit + 0.5),
          bodyScrolls: body.scrollWidth > body.clientWidth,
          textCut: text === null ? 'missing' : [text, ...text.children].filter(cut).map((el) => el.className.toString()),
          controlCut: control === null ? 'missing' : cut(control),
        };
      });
      expect(facts).toEqual({ cardInside: true, bodyScrolls: false, textCut: [], controlCut: false });
      // The summary's score stays beside its words, every mark of its strip in the card.
      expect(await summaryLayout(), `${width}px`).toEqual({ beside: true, marks: SEO_CATEGORIES.length, issuesGap: 12 });
      expect(await cutText(page.locator('.overview-hero')), `${width}px`).toEqual([]);
      // Changes: its capture card's Screenshot row and Project picker stack, so the body doesn't scroll
      // sideways and no screenshot kind (nor its label) or Project picker part is cut inside its own box
      // (overlapping kinds were cut that way, inside a body that only just fitted).
      await page.locator('[data-testid="seo-rail-item"][data-panel="changes"]').click();
      await expect(page.getByTestId('seo-panel')).toHaveAttribute('data-panel', 'changes');
      await page.getByTestId('screenshots-toggle').click();
      await expect(page.locator('.changes-shot-kinds .seo-segment')).toHaveCount(3);
      const changes = await page.locator('.seo-body').evaluate((body) => {
        const cut = (el: Element) => el.scrollWidth > el.clientWidth;
        const name = (el: Element) => `${el.className.toString()}: ${(el.textContent ?? '').trim()}`;
        const kinds = [...body.querySelectorAll('.changes-shot-kinds .seo-segment')].flatMap((el) => [el, ...el.querySelectorAll('*')]);
        const picker = [...body.querySelectorAll('.changes-project, .changes-project > *')];
        return { bodyScrolls: body.scrollWidth > body.clientWidth, kindsCut: kinds.filter(cut).map(name), pickerCut: picker.length === 0 ? ['missing'] : picker.filter(cut).map(name) };
      });
      expect(changes).toEqual({ bodyScrolls: false, kindsCut: [], pickerCut: [] });
    }
    // The view still lines up with the card.
    await cardMatches(PLAIN);
    // The tight gaps apply exactly under the threshold, and not in a 776px (tiled) chrome.
    // The chrome's own (fractional) width decides; at a 1x scale (CI) it is exactly the width asked for,
    // on a fractional one it can land a little off, so the gap is checked against the width measured.
    const scale = await page.evaluate(() => devicePixelRatio);
    for (const [width, gap] of [
      [TIGHT_WORKSPACE_BELOW - 1, WORKSPACE_GAP_TIGHT.px],
      [TIGHT_WORKSPACE_BELOW, WORKSPACE_GAP.px],
      [776, WORKSPACE_GAP.px],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect.poll(async () => Math.abs((await box('.chrome'))!.width - width)).toBeLessThanOrEqual(1);
      const measured = (await box('.chrome'))!.width;
      if (scale === 1) expect(measured).toBe(width);
      const used = await page.locator('.workspace').evaluate((el) => getComputedStyle(el).columnGap);
      expect(used, `chrome ${measured}px`).toBe(`${workspaceGap(measured)}px`);
      if (scale === 1) expect(used).toBe(`${gap}px`);
    }
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.disableDeviceEmulation());
  }
});

/**
 * Overview's summary card: whether the score sits beside its words (it ends where they start or before,
 * their vertical extents overlapping), the strip's marks a pointer can hit inside the card, and the gap to
 * the findings below it.
 */
async function summaryLayout(): Promise<{ beside: boolean; marks: number; issuesGap: number }> {
  return page.locator('.overview-hero').evaluate((summary) => {
    const card = summary.getBoundingClientRect();
    const score = summary.querySelector('.overview-score-value')!.getBoundingClientRect();
    const text = summary.querySelector('.overview-score-text')!.getBoundingClientRect();
    const marks = [...summary.querySelectorAll('.result-pick')].map((mark) => mark.getBoundingClientRect()).filter((mark) => mark.width >= 8 && mark.left >= card.left && mark.right <= card.right);
    const issues = summary.parentElement!.querySelector('.seo-issues')!.getBoundingClientRect();
    return { beside: score.right <= text.left + 0.5 && score.top < text.bottom && text.top < score.bottom, marks: marks.length, issuesGap: Math.round(issues.top - card.bottom) };
  });
}

/**
 * The view's corners as the screen shows them (`page-view-corner-is-drawn-rounded`): the screen captured by
 * main (`desktopCapturer`, `types: ['screen']`, at the display's device pixels), sampled at each corner of
 * the view's bounds. Per corner, in device pixels from the corner along its diagonal: whether the pixel one
 * in is the page's colour, whether the pixel `expected / 2` in is, and the first pixel that is (looked for up
 * to `expected` in).
 */
async function cornerPixels(expected: number): Promise<{ scale: number; size: { width: number; height: number }; radius: number | null; corners: { corner: string; oneIn: string; halfRadiusIn: string; firstPage: number | null }[]; png: string }> {
  return app.evaluate(async ({ BrowserWindow, desktopCapturer, screen }, arc) => {
    const win = BrowserWindow.getAllWindows()[0]!;
    const view = win.contentView.children[0] as Electron.WebContentsView;
    const radius = (globalThis as { __frostRadii?: WeakMap<object, number> }).__frostRadii?.get(view) ?? null;
    const content = win.getContentBounds();
    const bounds = view.getBounds();
    const display = screen.getDisplayMatching(content);
    const scale = display.scaleFactor;
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(display.size.width * scale), height: Math.round(display.size.height * scale) } });
    const source = sources.find((s) => s.display_id === String(display.id)) ?? sources[0]!;
    const image = source.thumbnail;
    const size = image.getSize();
    const bitmap = image.toBitmap();
    // Device pixels per DIP in the capture (the display's scale when the thumbnail is full size).
    const ratio = size.width / display.size.width;
    const left = (content.x - display.bounds.x + bounds.x) * ratio;
    const top = (content.y - display.bounds.y + bounds.y) * ratio;
    const right = left + bounds.width * ratio - 1;
    const bottom = top + bounds.height * ratio - 1;
    const at = (x: number, y: number) => {
      const i = (Math.round(y) * size.width + Math.round(x)) * 4;
      return [bitmap[i]!, bitmap[i + 1]!, bitmap[i + 2]!];
    };
    // Magenta in either byte order: the red and blue channels high, green low.
    const isPage = ([a, g, b]: number[]) => a! > 200 && b! > 200 && g! < 80;
    const hex = (px: number[]) => px.map((c) => c.toString(16).padStart(2, '0')).join('');
    const corners = (
      [
        ['top-left', left, top, 1, 1],
        ['top-right', right, top, -1, 1],
        ['bottom-left', left, bottom, 1, -1],
        ['bottom-right', right, bottom, -1, -1],
      ] as const
    ).map(([corner, x, y, dx, dy]) => {
      const along = (d: number) => at(x + dx * d, y + dy * d);
      let firstPage: number | null = null;
      for (let d = 0; d <= arc * ratio && firstPage === null; d += 1) if (isPage(along(d))) firstPage = d;
      const half = (arc / 2) * ratio;
      return { corner, oneIn: `${hex(along(1))}${isPage(along(1)) ? ' page' : ''}`, halfRadiusIn: `${hex(along(half))}${isPage(along(half)) ? ' page' : ''}`, firstPage };
    });
    // The view and a margin round it, for the report.
    const margin = 8 * ratio;
    const crop = { x: Math.max(0, Math.round(left - margin)), y: Math.max(0, Math.round(top - margin)), width: 0, height: 0 };
    crop.width = Math.min(size.width - crop.x, Math.round(right - left + 1 + 2 * margin));
    crop.height = Math.min(size.height - crop.y, Math.round(bottom - top + 1 + 2 * margin));
    return { scale: ratio, size, radius, corners, png: image.crop(crop).toPNG().toString('base64') };
  }, expected);
}

test('page-view-corner-is-drawn-rounded', async () => {
  // The screen of a Linux desktop under Wayland is read through a portal, which waits for a person: CI's xvfb has none.
  test.skip(process.platform === 'linux' && Boolean(process.env['WAYLAND_DISPLAY']), 'a Wayland desktop asks the user before a screen capture');
  await go(`${origin}/corner`);
  await contentsIdAt(`${origin}/corner`);
  // The whole window on the screen, in front, the chrome laid out at its own size.
  await app.evaluate(({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows()[0]!;
    const area = screen.getDisplayMatching(win.getBounds()).workArea;
    win.setBounds({ x: area.x + 20, y: area.y + 20, width: Math.min(1100, area.width - 40), height: Math.min(720, area.height - 40) });
    win.webContents.disableDeviceEmulation();
    win.moveTop();
    win.focus();
  });
  await cardMatches(PLAIN);
  // A frame or two for the compositor after the last bounds change.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const shot = await cornerPixels(PLAIN);
  const { png, ...pixels } = shot;
  test.info().annotations.push({ type: 'corners', description: JSON.stringify(pixels) });
  await test.info().attach('page-view-on-screen.png', { body: Buffer.from(png, 'base64'), contentType: 'image/png' });
  expect(shot.radius).toBe(PLAIN);
  for (const corner of shot.corners) {
    // One pixel in from the corner is outside the PLAIN (12px) arc: never the page's colour (a square corner would be).
    expect(corner.oneIn, `${corner.corner}: one pixel in`).not.toContain('page');
    // Half the radius in along the diagonal is inside it: the page.
    expect(corner.halfRadiusIn, `${corner.corner}: half the radius in`).toContain('page');
    // The arc crosses the diagonal at radius × (1 − 1/√2), 3.5px for 12px: the first page pixel is there, within a pixel or two.
    const crossing = PLAIN * (1 - Math.SQRT1_2) * shot.scale;
    expect(corner.firstPage, `${corner.corner}: where the arc crosses the diagonal`).not.toBeNull();
    expect(Math.abs(corner.firstPage! - crossing), `${corner.corner}: first page pixel ${corner.firstPage}, arc at ${crossing.toFixed(1)}`).toBeLessThanOrEqual(2 * shot.scale);
  }
});

// specs/workspace-feedback.feature.md — workspace-motion
test('workspace-motion respects reduced motion and rapid reopen', async () => {
  const toggle = page.getByTestId('seo-toggle');
  const sheet = page.getByTestId('seo-panel');
  const sidebar = page.getByTestId('seo-sidebar');
  if ((await sidebar.getAttribute('data-open')) === 'true') await toggle.click();
  await expect(sheet).toHaveCount(0);
  try {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await toggle.click();
    await expect(sheet).toHaveCSS('animation-name', 'seo-panel-in');
    // Observe the computed exit in the same task as the click, even on a slow runner.
    const exit = await toggle.evaluate(async (button: HTMLButtonElement) => {
      button.click();
      await Promise.resolve();
      const el = document.querySelector<HTMLElement>('.seo-panel');
      const state = el && [el.inert, getComputedStyle(el).animationName];
      button.click();
      return state;
    });
    expect(exit).toEqual([true, 'dock-out']);
    await expect(sidebar).toHaveAttribute('data-open', 'true');
    await sheet.evaluate((el) => Promise.allSettled(el.getAnimations().map((animation) => animation.finished)).then(() => undefined));
    await expect(sheet).toBeVisible();
    await expect(sheet).not.toHaveAttribute('inert');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(sheet).toHaveCSS('animation-name', 'none');
    await toggle.click();
    await expect(sheet).toHaveCount(0);
    await page.getByTestId('agent-toggle').click();
    await expect(page.locator('.agent-main')).toHaveCSS('animation-name', 'none');
    await page.getByTestId('agent-toggle').click();
    await expect(page.getByTestId('agent-panel')).toHaveCount(0);
  } finally {
    await page.emulateMedia({ reducedMotion: null });
  }
});

// specs/workspace-layout.feature.md (Switching docks on a narrow Workspace)
test('narrow-docks-preserve-work', async () => {
  await go(`${origin}/switch`);
  await contentsIdAt(`${origin}/switch`);
  const seo = page.getByTestId('seo-panel');
  const agent = page.getByTestId('agent-panel');
  const toggle = page.getByTestId('agent-toggle');
  const input = page.getByTestId('agent-input');
  const links = page.locator('[data-testid="seo-rail-item"][data-panel="links"]');
  const filter = page.getByTestId('seo-links-search');
  try {
    await page.setViewportSize({ width: NARROW_WINDOW.width, height: 560 });
    if (await agent.isVisible()) await toggle.click();
    await links.click();
    await filter.fill('keep search');
    await toggle.click();
    await expect(seo).toBeHidden();
    await input.fill('keep draft');
    await links.click();
    await expect(seo).toBeVisible();
    await expect(agent).toBeHidden();
    await expect(agent).toHaveAttribute('inert', '');
    expect(await agent.boundingBox()).toBeNull();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(filter).toHaveValue('keep search');
    await expect.poll(async () => (await box('.seo-panel'))?.width ?? 0).toBeGreaterThanOrEqual(NARROW_WINDOW.seoSheet - 1);
    await cardMatches(PLAIN);
    await toggle.press('Enter');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('keep draft');
    await expect(seo).toBeHidden();
    await page.getByTestId('agent-collapse').click();
    await expect(agent).toHaveCount(0);
    await expect(filter).toHaveValue('keep search');
    await cardMatches(PLAIN);
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.disableDeviceEmulation());
  }
});

test('resizing-keeps-the-focused-dock', async () => {
  await go(`${origin}/resize`);
  await contentsIdAt(`${origin}/resize`);
  const seo = page.getByTestId('seo-panel');
  const agent = page.getByTestId('agent-panel');
  const size = (width: number) => page.setViewportSize({ width, height: 670 });
  try {
    await size(1280);
    if (!(await seo.isVisible())) await page.getByTestId('seo-toggle').click();
    if (!(await agent.isVisible())) await page.getByTestId('agent-toggle').click();
    await page.getByTestId('seo-collapse').focus();
    await size(NARROW_WINDOW.width);
    await expect(agent).toBeHidden();
    await expect(page.getByTestId('seo-collapse')).toBeFocused();
    await size(1280);
    await expect(agent).toBeVisible();
    await page.getByTestId('agent-input').focus();
    await size(NARROW_WINDOW.width);
    await expect(seo).toBeHidden();
    await expect(page.getByTestId('agent-input')).toBeFocused();
    await size(1280);
    await expect(seo).toBeVisible();
    await expect(page.getByTestId('agent-input')).toBeFocused();
    await cardMatches(PLAIN);
    await page.getByTestId('agent-collapse').click();
    await expect(agent).toHaveCount(0);
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.disableDeviceEmulation());
  }
});

// specs/workspace-layout.feature.md (folding-the-active-dock)
test('folding-the-active-dock', async () => {
  await go(`${origin}/fold`);
  await contentsIdAt(`${origin}/fold`);
  const agent = page.getByTestId('agent-panel');
  const toggle = page.getByTestId('agent-toggle');
  const input = page.getByTestId('agent-input');
  const grip = page.getByTestId('agent-resize');
  try {
    await page.setViewportSize({ width: 900, height: 600 });
    if (!(await agent.isVisible())) await toggle.click();
    await input.fill('Unsent');
    await menu(SIDEBAR_TOGGLE_MENU_ID);
    await expect(agent).toBeHidden();
    await expect.soft(toggle).toBeFocused({ timeout: 1500 });
    await toggle.press('Enter');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('Unsent');
    const address = page.getByTestId('address');
    await address.focus();
    await menu(SIDEBAR_TOGGLE_MENU_ID);
    await expect(agent).toBeHidden();
    await expect(address).toBeFocused();
    await toggle.press('Enter');
    await expect(input).toBeFocused();
    await input.blur();
    const neutral = () => page.evaluate(() => document.hasFocus() && document.activeElement === document.body);
    expect(await neutral()).toBe(true);
    await menu(SIDEBAR_TOGGLE_MENU_ID);
    await expect(agent).toBeHidden();
    expect.soft(await neutral()).toBe(true);
    await toggle.press('Enter');
    await expect(input).toBeFocused();
    // A menu command while the primary pointer is still down ends the drag.
    await grip.hover();
    const box = (await grip.boundingBox())!;
    const width = Number(await grip.getAttribute('aria-valuenow'));
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 32, box.y + box.height / 2);
    const changed = Number(await grip.getAttribute('aria-valuenow'));
    expect(changed).toBeGreaterThan(width);
    await menu(SIDEBAR_TOGGLE_MENU_ID);
    await expect(agent).toBeHidden();
    await expect.soft(grip).toHaveCount(0, { timeout: 1000 });
    await expect(toggle).toBeFocused({ timeout: 1500 });
    await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), AGENT_PANEL_WIDTH_STORAGE_KEY)).toBe(String(changed));
    await toggle.press('Enter');
    await expect(grip).toHaveAttribute('aria-valuenow', String(changed));
    await grip.hover();
    await page.mouse.move(box.x - 50, box.y + box.height / 2);
    await page.mouse.up();
    await expect(grip).toHaveAttribute('aria-valuenow', String(changed));
    await page.getByTestId('agent-collapse').click();
    await expect(agent).toHaveCount(0);
  } finally {
    await page.mouse.up();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.disableDeviceEmulation());
  }
});
