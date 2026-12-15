// Specs: specs/serp-selector-pack.spec.ts (SERP_E2E_PACK_URL_SWITCH, SERP_E2E_PACK_KEY_SWITCH, PACK_UPDATE_MESSAGES,
// packSignatureUrl), specs/serp-service.spec.ts (SERP_OUTLINE_KEY, SERP_NOT_SERP_MESSAGE), specs/serp.spec.ts
// (SERP_WORLD_ID, SERP_UNREADABLE_MESSAGES), specs/intent-classifier.spec.ts (INTENT_E2E_FAKE_SWITCH,
// INTENT_LABEL_NAMES), specs/fetcher.spec.ts (E2E_PUBLIC_HOSTS_SWITCH)
// Acceptance: specs/serp-panels.feature.md (End to end)
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { E2E_PUBLIC_HOSTS_SWITCH } from '@app/specs/fetcher.spec';
import { INTENT_E2E_FAKE_SWITCH, INTENT_LABEL_NAMES } from '@app/specs/intent-classifier.spec';
import { PACK_UPDATE_MESSAGES, SERP_E2E_PACK_KEY_SWITCH, SERP_E2E_PACK_URL_SWITCH, packSignatureUrl } from '@app/specs/serp-selector-pack.spec';
import { SERP_NOT_SERP_MESSAGE, SERP_OUTLINE_KEY } from '@app/specs/serp-service.spec';
import { SERP_UNREADABLE_MESSAGES, SERP_WORLD_ID } from '@app/specs/serp.spec';
import { NARROW_WINDOW } from '@app/specs/workspace-layout.spec';
import { closeApp, launchApp } from './harness';
import { atNarrowestPanel, chromeHelpers, cutText, sidewaysScroll } from './helpers';
import { LONG_DOMAINS, PACK_PATH, PACK_VERSION, SEARCH_HOST, engineAnswer, signedTestPack } from './serp-fixtures';

const READ_WAIT = 20_000;

type Seen = { host: string; path: string; userAgent: string };

async function startEngine(pack: { bytes: Buffer; signature: string }) {
  const seen: Seen[] = [];
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    const host = (request.headers.host ?? '').split(':')[0]!;
    const url = new URL(request.url ?? '/', 'http://x');
    seen.push({ host, path: url.pathname, userAgent: request.headers['user-agent'] ?? '' });
    const answer = engineAnswer(url, pack);
    if (answer) return response.writeHead(answer.status, { 'Content-Type': answer.type }).end(answer.body);
    response.writeHead(404, { 'Content-Type': 'text/plain' }).end('not here');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://${SEARCH_HOST}:${port}`,
    seen,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

let app: ElectronApplication;
let page: Page;
let engine: Awaited<ReturnType<typeof startEngine>>;
/** The pack requests once the two checks of `serp-pack-update-installs` ran (`null` before). */
let packRequestsAfterChecks: number | null = null;
const h = chromeHelpers(
  () => app,
  () => page,
);

const sidebar = () => page.getByTestId('seo-sidebar');
const railItem = (panel: string) => page.locator(`[data-testid="seo-rail-item"][data-panel="${panel}"]`);
const panelState = () => page.getByTestId('serp-panel');
const searchUrl = (query: string, extra = '') => `${engine.origin}/search?q=${encodeURIComponent(query).replace(/%20/g, '+')}${extra}`;
const packRequests = () => engine.seen.filter((entry) => entry.path === PACK_PATH || entry.path === packSignatureUrl(PACK_PATH));
const crawlerRequests = () => engine.seen.filter((entry) => /googlebot|bingbot|gptbot|claudebot|perplexitybot|oai-searchbot|chatgpt-user/i.test(entry.userAgent));

/** Opens the sidebar on `panel` (if it is not open on it already). */
async function openPanel(panel: 'serp' | 'visibility'): Promise<void> {
  if ((await sidebar().getAttribute('data-open')) !== 'true' || (await page.getByTestId('seo-panel').getAttribute('data-panel')) !== panel) await railItem(panel).click();
  await expect(page.getByTestId('seo-panel')).toHaveAttribute('data-panel', panel);
}

/** Loads `url` in the active tab; resolves its WebContents id once it has loaded. */
async function load(url: string): Promise<number> {
  await h.go(url);
  const id = await h.contentsIdAt(url);
  await expect.poll(() => app.evaluate(({ webContents }, id) => webContents.fromId(id)!.isLoading(), id)).toBe(false);
  return id;
}

/** Installs the test pack through "Check for selector updates" unless it is in use already. */
async function ensurePack(): Promise<void> {
  await openPanel('serp');
  const status = page.getByTestId('serp-pack-status');
  if ((await status.getAttribute('data-version')) === String(PACK_VERSION)) return;
  if (await page.locator('.serp-toolbox:not([open])').count()) await page.locator('.serp-toolbox > summary').click();
  await page.getByTestId('serp-pack-update').click();
  await expect(status).toHaveAttribute('data-version', String(PACK_VERSION), { timeout: READ_WAIT });
}

/** Runs `code` in the tab's isolated SERP world (where the outlines live). */
const inSerpWorld = (id: number, code: string) =>
  app.evaluate(({ webContents }, { id, code, world }) => webContents.fromId(id)!.executeJavaScriptInIsolatedWorld(world, [{ code }]) as Promise<unknown>, { id, code, world: SERP_WORLD_ID });

test.beforeAll(async () => {
  const pack = signedTestPack();
  engine = await startEngine(pack);
  ({ app, page } = await launchApp([
    `--host-resolver-rules=MAP ${SEARCH_HOST} 127.0.0.1`,
    `--${E2E_PUBLIC_HOSTS_SWITCH}=${SEARCH_HOST}`,
    `--${SERP_E2E_PACK_URL_SWITCH}=${engine.origin}${PACK_PATH}`,
    `--${SERP_E2E_PACK_KEY_SWITCH}=${pack.spki}`,
    `--${INTENT_E2E_FAKE_SWITCH}`,
  ]));
  await page.waitForLoadState('domcontentloaded');
});

test.afterAll(async () => {
  await closeApp(app);
  await engine?.close();
});

test.beforeEach(async () => {
  await h.closeAllTabs();
});

test('serp-nothing-before-action', async () => {
  // With the bundled pack, the synthetic engine is no result page: nothing is read, nothing requested.
  await load(searchUrl('green tea', '&gl=uk&hl=en'));
  await openPanel('serp');
  await expect(page.getByTestId('serp-state')).toHaveAttribute('data-state', 'not-serp', { timeout: READ_WAIT });
  await openPanel('visibility');
  await expect(page.getByTestId('visibility-disclosure')).toBeVisible();
  await openPanel('serp');
  await expect(page.getByTestId('serp-pack-status')).toHaveAttribute('data-source', 'bundled');
  expect(packRequests()).toEqual([]);
  expect(crawlerRequests()).toEqual([]);
});

test('serp-pack-update-installs', async () => {
  await load(searchUrl('green tea', '&gl=uk&hl=en'));
  await openPanel('serp');
  expect(packRequests()).toEqual([]);
  if (await page.locator('.serp-toolbox:not([open])').count()) await page.locator('.serp-toolbox > summary').click();
  await page.getByTestId('serp-pack-update').click();
  await expect(page.getByTestId('serp-pack-status')).toHaveAttribute('data-version', String(PACK_VERSION), { timeout: READ_WAIT });
  await expect(page.getByTestId('serp-pack-status')).toHaveAttribute('data-source', 'remote');
  await expect(page.getByTestId('serp-pack-outcome')).toHaveText(PACK_UPDATE_MESSAGES.installed);
  // The pack and its signature, once each, only now.
  expect(packRequests().map((entry) => entry.path).sort()).toEqual([PACK_PATH, packSignatureUrl(PACK_PATH)].sort());
  // The active tab is read again with the new pack at once.
  await expect(panelState()).toHaveAttribute('data-state', 'ready', { timeout: READ_WAIT });
  // A second check finds nothing newer.
  if (await page.locator('.serp-toolbox:not([open])').count()) await page.locator('.serp-toolbox > summary').click();
  await page.getByTestId('serp-pack-update').click();
  await expect(page.getByTestId('serp-pack-outcome')).toHaveText(PACK_UPDATE_MESSAGES['not-newer'], { timeout: READ_WAIT });
  // Two checks: the pack and its signature twice, nothing more.
  expect(packRequests()).toHaveLength(4);
  packRequestsAfterChecks = packRequests().length;
  expect(crawlerRequests()).toEqual([]);
});

test('serp-composition-and-ownership', async () => {
  await ensurePack();
  await load(searchUrl('green tea'));
  await openPanel('serp');
  await expect(panelState()).toHaveAttribute('data-state', 'ready', { timeout: READ_WAIT });
  // The composition: a bar with its text equivalent, and a count per type.
  await expect(page.getByTestId('serp-composition-bar')).toHaveAttribute('aria-label', '7 results: Organic result 3, Ad 1, Featured snippet 1, Related questions 2');
  const counts = await page.getByTestId('serp-composition-count').evaluateAll((items) => items.map((item) => [item.getAttribute('data-type'), item.getAttribute('data-count')]));
  expect(counts).toEqual([
    ['organic', '3'],
    ['ad', '1'],
    ['featured-snippet', '1'],
    ['people-also-ask', '2'],
  ]);
  // Who owns page 1: organic results only (the ad and the snippet are not counted).
  await expect(page.getByTestId('serp-ownership')).toContainText('Who owns page 1');
  const rows = page.getByTestId('serp-ownership-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toHaveAttribute('data-domain', 'brewguide.example');
  await expect(rows.nth(0).getByTestId('serp-ownership-count')).toHaveText('2');
  await expect(rows.nth(0).getByTestId('serp-ownership-share')).toHaveText('67%');
  await expect(rows.nth(0).getByTestId('serp-ownership-positions')).toHaveText('1, 3');
  await expect(rows.nth(1)).toHaveAttribute('data-domain', 'leafhouse.example');
  await expect(rows.nth(1).getByTestId('serp-ownership-share')).toHaveText('33%');
  await expect(page.getByTestId('serp-ownership-note')).toHaveCount(0);
  // The results in page order.
  const results = await page.getByTestId('serp-result').evaluateAll((items) => items.map((item) => item.getAttribute('data-type')));
  // seo-sheet-workflows.feature.md 12B. Both an ad and an organic result have position 1.
  await expect(page.getByTestId('serp-result').first()).not.toContainText('Organic position');
  await expect(page.getByTestId('serp-result').nth(2)).toContainText('Organic position 1');
  expect(results).toEqual(['ad', 'featured-snippet', 'organic', 'organic', 'people-also-ask', 'people-also-ask', 'organic']);
  // The tables are real table markup with header cells.
  await expect(page.getByTestId('serp-ownership-table').locator('thead th')).toHaveCount(4);
  await expect(page.getByTestId('serp-ownership-table').locator('tbody th[scope="row"]')).toHaveCount(2);
  // At 300px (design-tokens.feature.md, The panels at 300px) the table stacks: nothing scrolls sideways and
  // no cell's text is cut; Chromium's accessibility tree still holds a table, its headers and its cells.
  // The parameter grid holds too (it broke twice at 300px).
  const table = page.getByTestId('serp-ownership-table');
  const wrap = page.locator('.serp-table-wrap').first();
  expect(await sidewaysScroll(wrap)).toBe(0);
  // At the default width it is the four-column table, each domain whole on its line.
  expect(await table.locator('tbody tr').first().evaluate((row) => getComputedStyle(row).display)).toBe('table-row');
  expect(await domainBreaks(table)).toEqual({ midLabel: [], wrapped: [] });
  await atNarrowestPanel(page, async () => {
    expect(await sidewaysScroll(wrap)).toBe(0);
    expect(await sidewaysScroll(page.locator('.seo-body'))).toBe(0);
    expect(await cutText(page.getByTestId('serp-ownership'))).toEqual([]);
    expect(await cutText(page.locator('.serp-params'))).toEqual([]);
    expect(await table.locator('tr').first().evaluate((row) => getComputedStyle(row).display)).toBe('grid');
    expect(await axRoles(table)).toEqual({ table: 1, columnheader: 4, rowheader: 2, cell: 6 });
  });
  // In the window's minimum (NARROW_WINDOW: the panel 280px) and at the 626px one before it (242px) a row is a
  // three-column grid; in a 544px chrome (a tiled window: the panel 160px, what the 588px minimum before that left
  // it beside the agent's rail) it takes three lines of two columns. Either way every header and cell is whole, nothing scrolls, and each count is under its header
  // (the same track's edges).
  const before = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  try {
    for (const [width, columns] of [
      [NARROW_WINDOW.width, 3],
      [626, 3],
      [544, 2],
    ] as const) {
      await page.setViewportSize({ width, height: Math.min(700, before.height) });
      await expect.poll(() => table.locator('tr').first().evaluate((row) => getComputedStyle(row).gridTemplateColumns.split(' ').length), `${width}px`).toBe(columns);
      expect(await sidewaysScroll(wrap), `${width}px`).toBe(0);
      expect(await cutText(table), `${width}px`).toEqual([]);
      const misplaced = await table.evaluate((t) => {
        const heads = [...t.querySelectorAll('thead th')].map((th) => th.getBoundingClientRect());
        const off: string[] = [];
        for (const row of t.querySelectorAll('tbody tr'))
          [...row.children].forEach((cell, i) => {
            const [c, h] = [cell.getBoundingClientRect(), heads[i]!];
            if (i > 0 && (Math.abs(c.left - h.left) > 1 || Math.abs(c.right - h.right) > 1)) off.push(`${row.getAttribute('data-domain')} ${i}`);
          });
        return off;
      });
      expect(misplaced, `${width}px`).toEqual([]);
    }
  } finally {
    // Back to the chrome's own size (dropping the emulation instead left the Visibility panel's query box
    // with no box in the next test, on CI and locally).
    await page.setViewportSize(before);
  }
  // Long real domains (LONG_DOMAINS, a 59-character one among them) at the default width: still the
  // four-column table, nothing scrolling, a domain wrapping only after a dot or a hyphen, never inside a
  // label, and the fixture's two whole on their lines.
  await load(searchUrl('green tea', '&domains=long'));
  await expect(panelState()).toHaveAttribute('data-state', 'ready', { timeout: READ_WAIT });
  await expect(page.getByTestId('serp-ownership-row')).toHaveCount(LONG_DOMAINS.length);
  expect(await table.locator('tbody tr').first().evaluate((row) => getComputedStyle(row).display)).toBe('table-row');
  expect(await sidewaysScroll(wrap)).toBe(0);
  const breaks = await domainBreaks(table);
  expect(breaks.midLabel).toEqual([]);
  expect(breaks.wrapped.filter((domain) => domain === 'brewguide.example' || domain === 'leafhouse.example')).toEqual([]);
});

/**
 * Where the ownership table's domains wrap: `midLabel`, each line break not right after a dot or a hyphen
 * (`domain: …end of line|start of next…`); `wrapped`, the domains on more than one line.
 */
function domainBreaks(table: Locator): Promise<{ midLabel: string[]; wrapped: string[] }> {
  return table.evaluate((t) => {
    const midLabel: string[] = [];
    const wrapped: string[] = [];
    for (const cell of t.querySelectorAll<HTMLElement>('tbody .serp-domain .seo-page-text')) {
      const domain = cell.textContent ?? '';
      const range = document.createRange();
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      let text = '';
      let top: number | null = null;
      let lines = 1;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (let i = 0; i < node.textContent!.length; i++) {
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const rect = range.getClientRects()[0];
          if (rect && top !== null && Math.abs(rect.top - top) > 2) {
            lines += 1;
            if (!/[.-]$/.test(text)) midLabel.push(`${domain}: …${text.slice(-6)}|${node.textContent!.slice(i, i + 6)}…`);
          }
          if (rect) top = rect.top;
          text += node.textContent![i];
        }
      }
      if (lines > 1) wrapped.push(domain);
    }
    return { midLabel, wrapped };
  });
}

/** The table, header and cell roles Chromium's accessibility tree holds for `table` and under it. */
async function axRoles(table: Locator): Promise<Record<string, number>> {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: `[data-testid="${await table.getAttribute('data-testid')}"]` });
    const counts: Record<string, number> = {};
    for (const role of ['table', 'columnheader', 'rowheader', 'cell']) {
      const { nodes } = await cdp.send('Accessibility.queryAXTree', { nodeId, role });
      counts[role] = nodes.filter((node) => !node.ignored).length;
    }
    return counts;
  } finally {
    await cdp.detach();
  }
}

test('serp-params-per-tab', async () => {
  await ensurePack();
  await load(searchUrl('green tea', '&gl=uk&hl=en'));
  await openPanel('serp');
  await expect(page.getByTestId('serp-param-gl')).toHaveText('uk', { timeout: READ_WAIT });
  await expect(page.getByTestId('serp-param-hl')).toHaveText('en');
  await expect(page.getByTestId('serp-param-engine')).toHaveText('Frost test search');
  await expect(page.getByTestId('serp-param-query')).toHaveText('green tea');
  await expect(page.getByTestId('serp-param-device')).toHaveText('Desktop');
  await expect(page.getByTestId('serp-param-page')).toHaveText('1');
  await h.menu('new-tab');
  await expect(h.strip()).toHaveCount(2);
  await load(searchUrl('green tea', '&gl=de&hl=de&start=10'));
  await expect(page.getByTestId('serp-param-gl')).toHaveText('de', { timeout: READ_WAIT });
  await expect(page.getByTestId('serp-param-hl')).toHaveText('de');
  await expect(page.getByTestId('serp-param-page')).toHaveText('2');
  // Back to the first tab: its own parameters.
  await h.strip().nth(0).click();
  await expect(page.getByTestId('serp-param-gl')).toHaveText('uk', { timeout: READ_WAIT });
  await expect(page.getByTestId('serp-param-hl')).toHaveText('en');
  await expect(page.getByTestId('serp-param-page')).toHaveText('1');
  await h.strip().nth(1).click();
  await expect(page.getByTestId('serp-param-gl')).toHaveText('de', { timeout: READ_WAIT });
});

test('serp-outlines-isolated', async () => {
  await ensurePack();
  const id = await load(searchUrl('green tea'));
  await openPanel('serp');
  await expect(panelState()).toHaveAttribute('data-state', 'ready', { timeout: READ_WAIT });
  // What the page's main world has before the outlines.
  const globals = (await h.run(id, 'Object.getOwnPropertyNames(window).sort()')) as string[];
  const children = (await h.run(id, 'document.documentElement.children.length')) as number;
  await page.getByTestId('serp-outlines').click();
  await expect(page.getByTestId('serp-outlines')).toHaveAttribute('aria-pressed', 'true');
  // Drawn in the SERP world: one box per organic result and ad, one per feature block.
  await expect.poll(() => inSerpWorld(id, `(() => { const s = globalThis[${JSON.stringify(SERP_OUTLINE_KEY)}]; return s ? s.boxes() : null; })()`), { timeout: READ_WAIT }).toBe(6);
  // The main world sees no new global and nothing of the overlay but its host element, whose root is closed.
  expect(((await h.run(id, 'Object.getOwnPropertyNames(window).sort()')) as string[]).filter((name) => !globals.includes(name))).toEqual([]);
  expect(await h.run(id, `typeof window[${JSON.stringify(SERP_OUTLINE_KEY)}]`)).toBe('undefined');
  const host = (await h.run(
    id,
    `(() => { const extra = [...document.documentElement.children].slice(${children}); return extra.map((el) => ({ shadow: el.shadowRoot === null, children: el.childElementCount, text: el.textContent })); })()`,
  )) as { shadow: boolean; children: number; text: string }[];
  expect(host.length).toBeLessThanOrEqual(1);
  for (const el of host) expect(el).toEqual({ shadow: true, children: 0, text: '' });
  // The page's text is untouched: no label is in its DOM.
  expect(await h.run(id, 'document.body.innerText.includes("Organic 1")')).toBe(false);
  // A navigation removes them, and the toggle is off.
  const next = await load(searchUrl('black tea'));
  await expect(panelState()).toHaveAttribute('data-state', 'ready', { timeout: READ_WAIT });
  await expect(page.getByTestId('serp-outlines')).toHaveAttribute('aria-pressed', 'false');
  expect(await inSerpWorld(next, `(() => { const s = globalThis[${JSON.stringify(SERP_OUTLINE_KEY)}]; return s ? s.boxes() : null; })()`)).toBeNull();
  expect(await h.run(next, `document.documentElement.children.length`)).toBe(children);
  // Leaving the panel turns them off too.
  await page.getByTestId('serp-outlines').click();
  await expect(page.getByTestId('serp-outlines')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => inSerpWorld(next, `(() => { const s = globalThis[${JSON.stringify(SERP_OUTLINE_KEY)}]; return s ? s.boxes() : null; })()`), { timeout: READ_WAIT }).toBe(6);
  await railItem('overview').click();
  await expect.poll(() => inSerpWorld(next, `(() => { const s = globalThis[${JSON.stringify(SERP_OUTLINE_KEY)}]; return s ? s.boxes() : null; })()`), { timeout: READ_WAIT }).toBeNull();
  await openPanel('serp');
  await expect(page.getByTestId('serp-outlines')).toHaveAttribute('aria-pressed', 'false');
});

test('serp-unreadable-layout', async () => {
  await ensurePack();
  await load(searchUrl('green tea', '&layout=new'));
  await openPanel('serp');
  await expect(page.getByTestId('serp-state')).toHaveAttribute('data-state', 'unreadable', { timeout: READ_WAIT });
  await expect(page.getByTestId('serp-state')).toHaveAttribute('data-reason', 'no-container');
  await expect(page.getByTestId('serp-state-title')).toHaveText('Couldn’t read this layout');
  await expect(page.getByTestId('serp-state-message')).toHaveText(SERP_UNREADABLE_MESSAGES['no-container']);
  // The search parameters are still shown, and the update check is offered.
  await expect(page.getByTestId('serp-param-query')).toHaveText('green tea');
  await expect(page.getByTestId('serp-pack-update')).toBeEnabled();
  // Nothing is guessed: no composition.
  await expect(page.getByTestId('serp-composition')).toHaveCount(0);
});

test('serp-not-a-result-page', async () => {
  await ensurePack();
  await load(`${engine.origin}/about`);
  await openPanel('serp');
  await expect(page.getByTestId('serp-state')).toHaveAttribute('data-state', 'not-serp', { timeout: READ_WAIT });
  await expect(page.getByTestId('serp-state-title')).toHaveText(SERP_NOT_SERP_MESSAGE);
  await expect(page.getByTestId('serp-params')).toHaveCount(0);
});

test('serp-intent-fake', async () => {
  await ensurePack();
  await load(searchUrl('buy green tea'));
  await openPanel('serp');
  await expect(panelState()).toHaveAttribute('data-state', 'ready', { timeout: READ_WAIT });
  // The real utility process, running the deterministic fake engine.
  await expect(page.getByTestId('serp-intent')).toHaveAttribute('data-state', 'ready', { timeout: READ_WAIT });
  await expect(page.getByTestId('serp-intent-label')).toHaveText(INTENT_LABEL_NAMES.transactional);
  await expect(page.getByTestId('serp-intent-confidence')).toHaveText(/^\d{1,3}%$/);
  // The Visibility panel's query box classifies any typed query, locally.
  await openPanel('visibility');
  await page.locator('.visibility > details > summary').filter({ hasText: 'Query intent' }).click();
  await page.getByTestId('visibility-query-input').fill('how to brew green tea');
  await page.getByTestId('visibility-classify').click();
  await expect(page.getByTestId('visibility-intent-result')).toHaveAttribute('data-state', 'ready', { timeout: READ_WAIT });
  await expect(page.getByTestId('visibility-intent-label')).toHaveText(INTENT_LABEL_NAMES.informational);
  await expect(page.getByTestId('visibility-intent-confidence')).toHaveText(/^\d{1,3}%$/);
  expect(crawlerRequests()).toEqual([]);
});

test('serp-pack-requested-only-on-check', async () => {
  // Reading, outlining, switching tabs and classifying never asked for the pack again.
  expect(packRequestsAfterChecks).not.toBeNull();
  expect(packRequests()).toHaveLength(packRequestsAfterChecks!);
});
