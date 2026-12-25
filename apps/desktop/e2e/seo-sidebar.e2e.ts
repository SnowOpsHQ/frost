// Specs: specs/seo-snapshot.spec.ts, specs/seo-limits.spec.ts, specs/seo-sidebar.spec.ts, specs/seo-rules.spec.ts, specs/design-tokens.spec.ts (PASS_CHECK)
// Acceptance: specs/seo-sidebar.feature.md (End to end; Resize and pins: drag-resize-moves-page-view, unpin-into-more)
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { PASS_CHECK } from '@app/specs/design-tokens.spec';
import { AUDIT_DEBOUNCE_MS, EXTRACT_TIMEOUT_MS, SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { NOINDEX_SCORE_CAP, NOT_INDEXABLE_LABEL } from '@app/specs/seo-rules.spec';
import {
  COMING_SOON_LABEL,
  MORE_PANELS_LABEL,
  PAGE_MIN_WIDTH,
  RAIL_TOGGLE_LABELS,
  RAIL_TOOLTIP_DELAY_MS,
  SEO_PANELS,
  SEO_UNAVAILABLE_MESSAGES,
  SIDEBAR_PANEL_WIDTH,
  SIDEBAR_PANEL_WIDTH_RANGE,
  SIDEBAR_PINS_STORAGE_KEY,
  SIDEBAR_RAIL_NAMED_WIDTH,
  SIDEBAR_RAIL_WIDTH,
  SIDEBAR_RESIZE_LABEL,
  SIDEBAR_TOGGLE_MENU_ID,
  SIDEBAR_WIDTH_STORAGE_KEY,
} from '@app/specs/seo-sidebar.spec';
import { NARROW_WINDOW, PAGE_SHEET_INSET, WORKSPACE_GAP, workspaceRowChrome, workspaceRowWidth } from '@app/specs/workspace-layout.spec';
import { closeApp, launchApp } from './harness';
import { chromeHelpers } from './helpers';

const TEN_MB = 10 * 1024 * 1024;
const HOSTILE_LINKS = 100_000;
/** The hostile page's own scripts count every call into what they overrode. */
const HOSTILE_OVERRIDES = `<script>
window.__hits = 0;
const hit = () => { window.__hits += 1; };
const qsa = Document.prototype.querySelectorAll;
document.querySelectorAll = function (...args) { hit(); return qsa.apply(this, args); };
Document.prototype.querySelectorAll = function () { hit(); throw new Error('hijacked'); };
Element.prototype.getAttribute = function () { hit(); return '<img src=x onerror=owned()>'; };
Array.prototype.push = function () { hit(); return 0; };
JSON.stringify = function () { hit(); return '{}'; };
Object.defineProperty(Object.prototype, 'text', { set() { hit(); }, get() { hit(); return 'polluted'; }, configurable: true });
</script>`;

/**
 * Links nested 1000 deep around a large hidden subtree: every link's subtree is the rest of the page.
 * Sized so that reading each link's whole subtree (the extractor before its per-element visit cap)
 * takes longer than EXTRACT_TIMEOUT_MS on its own (about 4.8 s measured on Linux), while the capped
 * extractor reads it in a few hundred ms.
 */
const NESTED_LINKS = 1_000;
const NESTED_SPANS = 600_000;
const NESTED_PAGE = `<!doctype html><html lang="en"><head><title>Deeply nested links around a large subtree</title></head><body><script>
let parent = document.body;
for (let i = 0; i < ${NESTED_LINKS}; i++) { const a = document.createElement('a'); a.href = '/n/' + i; parent.appendChild(a); parent = a; }
const box = document.createElement('span'); box.style.display = 'none';
const many = document.createDocumentFragment();
for (let i = 0; i < ${NESTED_SPANS}; i++) many.appendChild(document.createElement('i'));
box.appendChild(many); parent.appendChild(box);
</script></body></html>`;

/** About 480 Japanese words written without spaces. */
const JAPANESE_PAGE = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>東京で毎日働く人のための通勤ガイドと便利な情報</title></head>
<body><h1>通勤ガイド</h1><p>${'私は毎日東京の会社で働いています。'.repeat(60)}</p></body></html>`;

const words = (n: number) => Array.from({ length: n }, (_, i) => ['cold', 'brew', 'coffee', 'water', 'grind', 'steep', 'filter', 'jar'][i % 8]).join(' ');

/** Its text inside a layout wrapper (`display: contents`, no box of its own), and 50 words in a `display: none` one. */
const WRAPPED_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Cold brew inside a layout wrapper element</title></head>
<body><div style="display:contents"><h1>Cold brew in a wrapper</h1><p>${words(420)}</p></div><div style="display:none"><span style="display:contents">${words(50)}</span></div></body></html>`;

/** Loopback pages for the sidebar: a good one, a bad one, an SPA, a hostile one, one with markup in its text, a busy one. */
async function startSeoServer() {
  let origin = '';
  const goodPage = () => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>Cold-brew coffee at home: a simple guide</title>
<meta name="description" content="How to make smooth cold-brew coffee at home: the ratio, the grind, steeping times and storage, with no special kit.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="canonical" href="${origin}/guides/cold-brew"><meta property="og:url" content="${origin}/guides/cold-brew">
<meta property="og:title" content="Cold-brew coffee at home"><meta property="og:description" content="The ratio, the grind and the steeping time.">
<meta property="og:image" content="https://example.org/cold-brew.png"><meta name="twitter:card" content="summary_large_image"></head>
<body><div hidden><h1>Hidden duplicate headline</h1></div><h1 style="display:none">Hidden by CSS</h1><h1>Cold-brew coffee at home</h1><p>${words(420)}</p><h2>What you need</h2><h3>Grind</h3><h3>Ratio</h3><h2>Storing it</h2>
<p><a href="/guides/">All guides</a> <a href="https://example.org/coffee">Coffee science</a> <a href="/ads" rel="sponsored">Sponsor</a></p>
<img src="/jar.png" alt="A jar of cold brew" width="320" height="200"></body></html>`;
  const badPage = `<!doctype html><html><head><meta name="robots" content="noindex"></head>
<body><h1>Big sale</h1><h1>Another headline</h1><p>Short page.</p><img src="/a.png"><img src="/b.png"><a href="/x">x</a></body></html>`;
  const spaPage = `<!doctype html><html lang="en"><head><title>SPA home route of the single page app</title></head><body><h1>Home</h1></body></html>`;
  const inertPage = `<!doctype html><html lang="en"><head><title>&lt;img src=x onerror="top.__pwned=1"&gt; ‮evil</title></head>
<body><h1>&lt;script&gt;top.__pwned=2&lt;/script&gt; heading</h1>
<img src="/a.png" alt="<img src=x onerror=top.__pwned=3>"><a href="javascript:top.__pwned=4">&lt;a href=javascript:alert(1)&gt;click</a></body></html>`;
  // Busy as soon as its load event is over, well before the audit asks (`AUDIT_LOAD_DELAY_MS` after the load).
  const busyPage = `<!doctype html><html lang="en"><head><title>A page that keeps its main thread busy</title>
<script>addEventListener('load', () => setTimeout(() => { const end = Date.now() + ${EXTRACT_TIMEOUT_MS + 2_000}; while (Date.now() < end) {} }, 0));</script></head><body><h1>Busy</h1></body></html>`;
  let hostile: string | null = null;
  const hostilePage = () => {
    hostile ??= [
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>',
      'T'.repeat(TEN_MB),
      '</title>',
      HOSTILE_OVERRIDES,
      '</head><body><h1>Hostile</h1>',
      // Separated by spaces: 100 000 anchors with no break opportunity between them keep Chromium's
      // own line layout busy for many seconds (the page's cost, not the extractor's; a page busy past
      // the limit is the `timeout` case, busy-page-times-out-then-retries).
      Array.from({ length: HOSTILE_LINKS }, (_, i) => `<a href="/l/${i}">l</a>`).join(' '),
      '</body></html>',
    ].join('');
    return hostile;
  };
  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://x').pathname;
    const html = (body: string) => response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(body);
    if (pathname === '/guides/cold-brew') html(goodPage());
    else if (pathname === '/bad') html(badPage);
    else if (pathname.startsWith('/spa')) html(spaPage);
    else if (pathname === '/hostile') html(hostilePage());
    else if (pathname === '/inert') html(inertPage);
    else if (pathname === '/busy') html(busyPage);
    else if (pathname === '/nested') html(NESTED_PAGE);
    else if (pathname === '/ja') html(JAPANESE_PAGE);
    else if (pathname === '/wrapped') html(WRAPPED_PAGE);
    else if (pathname === '/googlebot-noindex') html(goodPage().replace('<meta name="viewport"', '<meta name="googlebot" content="noindex"><meta name="viewport"'));
    else if (pathname.endsWith('.png')) response.writeHead(404).end();
    else html('<!doctype html><title>loopback</title><p>loopback</p>');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    origin,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

let app: ElectronApplication;
let page: Page;
let site: Awaited<ReturnType<typeof startSeoServer>>;
const { go, contentsIdAt, menu, run, press, strip, realClick } = chromeHelpers(
  () => app,
  () => page,
);

const sidebar = () => page.getByTestId('seo-sidebar');
const railItem = (panel: string) => page.locator(`[data-testid="seo-rail-item"][data-panel="${panel}"]`);
const score = () => page.getByTestId('seo-score');

/** Opens the sidebar's `panel` (expanding the sidebar if needed). */
async function showPanel(panel: 'overview' | 'on-page'): Promise<void> {
  if ((await sidebar().getAttribute('data-open')) !== 'true' || (await page.getByTestId('seo-panel').getAttribute('data-panel')) !== panel) await railItem(panel).click();
  await expect(page.getByTestId('seo-panel')).toHaveAttribute('data-panel', panel);
}

/** The rule ids the Overview lists (all of them). */
async function issueIds(): Promise<string[]> {
  await showPanel('overview');
  const showAll = page.getByTestId('seo-show-all');
  if ((await showAll.count()) > 0 && (await showAll.getAttribute('aria-expanded')) === 'false') await showAll.click();
  return page.getByTestId('seo-issue').evaluateAll((items) => items.map((item) => item.getAttribute('data-rule-id') ?? ''));
}

/** Loads `url` in the active tab and waits for its audit (On-Page shows its URL). */
async function audit(url: string, timeout = AUDIT_DEBOUNCE_MS + EXTRACT_TIMEOUT_MS + 5_000): Promise<void> {
  await go(url);
  await showPanel('on-page');
  await expect(page.getByTestId('seo-fact-url')).toHaveText(url, { timeout });
}

/** The tab view's bounds (DIP), as main applied them. */
async function viewBounds(): Promise<{ x: number; y: number; width: number; height: number }> {
  return app.evaluate(({ BrowserWindow }) => {
    const [view] = BrowserWindow.getAllWindows()[0]!.contentView.children;
    return view!.getBounds();
  });
}

/** `viewBounds()` once main has put the view where the chrome now draws the page, and both stay there. */
async function settledBounds(): ReturnType<typeof viewBounds> {
  let at = await viewBounds();
  await expect(async () => {
    const area = Math.round((await page.getByTestId('page-area').boundingBox())!.x);
    at = await viewBounds();
    expect(at.x).toBe(area);
    await page.waitForTimeout(100);
    expect(await viewBounds()).toEqual(at);
    expect(Math.round((await page.getByTestId('page-area').boundingBox())!.x)).toBe(area);
  }).toPass();
  return at;
}

test.beforeAll(async () => {
  site = await startSeoServer();
  ({ app, page } = await launchApp());
  await page.waitForLoadState('domcontentloaded');
});

test.afterAll(async () => {
  await closeApp(app);
  await site?.close();
});

test('empty-tab-shows-hint', async () => {
  await expect(sidebar()).toHaveAttribute('data-open', 'false');
  await expect(page.getByTestId('agent-panel')).toHaveCount(0);
  await page.getByTestId('seo-toggle').click();
  await expect(sidebar()).toHaveAttribute('data-open', 'true');
  await expect(page.getByTestId('seo-empty')).toBeVisible();
  await expect(sidebar().locator('.seo-foot [role="status"]')).toHaveText('No page selected');
  await expect(page.getByTestId('seo-rerun')).toHaveCount(0);
  await expect(score()).toHaveCount(0);
  // The rail lists every panel, and every one is built now (Schema, Indexability, Page Speed and
  // Compliance have suites of their own: seo-schema, seo-indexability, seo-speed and
  // seo-compliance.e2e.ts): none is left disabled or "coming soon".
  await expect(page.getByTestId('seo-rail-item')).toHaveCount(SEO_PANELS.length);
  expect(SEO_PANELS.filter((panel) => !panel.available).map((panel) => panel.id)).toEqual([]);
  for (const panel of SEO_PANELS) await expect(railItem(panel.id)).toBeEnabled();
  await expect(page.locator(`[data-testid="seo-rail-item"][aria-label*="${COMING_SOON_LABEL}"]`)).toHaveCount(0);
});

test('good-page-scores-high', async () => {
  const url = `${site.origin}/guides/cold-brew`;
  await audit(url);
  await expect(page.getByTestId('seo-fact-title-value')).toHaveText('Cold-brew coffee at home: a simple guide');
  await expect(page.getByTestId('seo-fact-title-length-count')).toHaveText('40');
  await expect(page.getByTestId('seo-fact-title-length')).toHaveAttribute('data-indicator', 'ok');
  await expect(page.getByTestId('seo-fact-description-value')).toContainText('cold-brew coffee at home');
  await expect(page.getByTestId('seo-fact-canonical')).toHaveText(url);
  await expect(page.getByTestId('seo-fact-lang')).toHaveText('en');
  await expect(page.getByTestId('seo-fact-viewport')).toHaveText('width=device-width, initial-scale=1');
  await expect(page.getByTestId('seo-heading')).toHaveCount(5);
  expect(await page.getByTestId('seo-heading').evaluateAll((items) => items.map((item) => `${item.getAttribute('data-level')} ${item.textContent}`))).toEqual([
    '1 H1Cold-brew coffee at home',
    '2 H2What you need',
    '3 H3Grind',
    '3 H3Ratio',
    '2 H2Storing it',
  ]);
  await expect(page.getByTestId('seo-links-internal')).toHaveText('2');
  await expect(page.getByTestId('seo-links-external')).toHaveText('1');
  await expect(page.getByTestId('seo-images-missing-alt')).toHaveText('0');

  await showPanel('overview');
  expect(Number(await score().textContent())).toBeGreaterThanOrEqual(90);
  await expect(score()).toHaveAttribute('data-band', 'good');
  await expect(page.getByTestId('seo-count-error')).toHaveAttribute('data-count', '0');
  await expect(page.getByTestId('seo-count-warning')).toHaveAttribute('data-count', '0');
  await expect(railItem('on-page')).toHaveAttribute('data-status', 'pass');
  // A pass is a check on its dot (design-tokens' PASS_CHECK), not a filled disc.
  await expect(railItem('on-page').locator(`.seo-rail-dot ${PASS_CHECK.selector} path`)).toHaveAttribute('d', PASS_CHECK.d);
});

test('bad-page-shows-issues', async () => {
  await audit(`${site.origin}/bad`);
  const ids = await issueIds();
  for (const id of ['title-missing', 'h1-multiple', 'images-missing-alt', 'robots-noindex']) expect(ids).toContain(id);
  // Errors rank first.
  expect(ids[0]).toBe('title-missing');
  expect(Number(await score().textContent())).toBeLessThan(60);
  await expect(score()).toHaveAttribute('data-band', 'poor');
  await expect(railItem('on-page')).toHaveAttribute('data-status', 'error');
  await expect(railItem('overview')).toHaveAttribute('data-status', 'error');
  // An error is a square: no check.
  await expect(railItem('on-page').locator(`.seo-rail-dot ${PASS_CHECK.selector}`)).toHaveCount(0);

  // An issue expands to why it matters, how to fix it, and the offending values.
  const missingAlt = page.locator('[data-testid="seo-issue"][data-rule-id="images-missing-alt"]');
  // The worst one starts open; another takes its place.
  await expect(page.locator('[data-testid="seo-issue"][data-open="true"]')).toHaveAttribute('data-rule-id', 'title-missing');
  await missingAlt.getByTestId('seo-issue-toggle').click();
  await expect(page.locator('[data-testid="seo-issue"][data-open="true"]')).toHaveAttribute('data-rule-id', 'images-missing-alt');
  await missingAlt.locator('summary').click();
  await expect(missingAlt.getByTestId('seo-issue-why')).toContainText('screen readers');
  await expect(missingAlt.getByTestId('seo-issue-fix')).toContainText('alt=""');
  await expect(missingAlt.getByTestId('seo-issue-samples')).toContainText(`${site.origin}/a.png`);
  await expect(missingAlt.getByTestId('seo-issue-facts')).toContainText('2 of 2');
});

test('spa-pushstate-reaudits', async () => {
  await audit(`${site.origin}/spa`);
  await expect(page.getByTestId('seo-fact-title-value')).toHaveText('SPA home route of the single page app');
  const id = await contentsIdAt(`${site.origin}/spa`);
  await run(id, `document.title = 'The pricing route, rendered by the app'; document.querySelector('h1').textContent = 'Pricing'; history.pushState({}, '', '/spa/pricing'); true`);
  // The new URL's audit replaces the old one; the old audit is never shown against it.
  await expect(page.getByTestId('seo-fact-url')).toHaveText(`${site.origin}/spa/pricing`, { timeout: AUDIT_DEBOUNCE_MS + EXTRACT_TIMEOUT_MS + 2_000 });
  await expect(page.getByTestId('seo-fact-title-value')).toHaveText('The pricing route, rendered by the app');
  await expect(page.getByTestId('seo-heading')).toHaveText(['H1Pricing']);
});

test('hostile-page-snapshot-is-bounded', async () => {
  const url = `${site.origin}/hostile`;
  const started = Date.now();
  await audit(url, 30_000);
  const elapsed = Date.now() - started;
  // Bounded: the full counts are reported, at most the caps are analysed.
  await expect(page.getByTestId('seo-links-total')).toHaveText(`First ${SNAPSHOT_LIMITS.maxLinks.toLocaleString('en-US')} of ${HOSTILE_LINKS.toLocaleString('en-US')} links analysed.`);
  await expect(page.getByTestId('seo-fact-title-length-count')).toHaveText(TEN_MB.toLocaleString('en-US'));
  await expect(page.getByTestId('seo-fact-title-length')).toHaveAttribute('data-indicator', 'long');
  // The page's own words, without frost's hidden "Not shown: " at the mobile cut and the ellipsis that ends them.
  const titleShown = await page.getByTestId('seo-fact-title-value').evaluate((el) => {
    const copy = el.cloneNode(true) as HTMLElement;
    for (const hidden of copy.querySelectorAll('.visually-hidden')) hidden.remove();
    return copy.textContent!;
  });
  expect(titleShown.replace(/…$/, '').length).toBeLessThanOrEqual(SNAPSHOT_LIMITS.maxTextChars);
  expect(Number(await page.getByTestId('seo-duration').getAttribute('data-ms'))).toBeLessThan(EXTRACT_TIMEOUT_MS);
  expect(elapsed).toBeLessThan(30_000);
  const ids = await issueIds();
  expect(ids).toContain('title-too-wide');
  // The page's main-world overrides never ran for the extractor (its isolated world has its own).
  const id = await contentsIdAt(url);
  expect(await run(id, 'window.__hits')).toBe(0);
  // …though they are live there: the page's own call is caught by them.
  expect(await run(id, `document.querySelectorAll('a').length + ':' + window.__hits`)).toBe(`${HOSTILE_LINKS}:1`);
  // The app stays responsive.
  const tabs = await strip().count();
  await menu('new-tab');
  await expect(strip()).toHaveCount(tabs + 1);
  await expect(page.getByTestId('seo-empty')).toBeVisible();
  await menu('close-tab');
  await expect(strip()).toHaveCount(tabs);
  await expect(page.getByTestId('ping')).toHaveText('pong');
});

test('deep-nested-anchors-is-bounded-not-timeout', async () => {
  const url = `${site.origin}/nested`;
  await audit(url);
  await expect(page.getByTestId('seo-links-total')).toContainText(`${NESTED_LINKS.toLocaleString('en-US')}`);
  expect(Number(await page.getByTestId('seo-duration').getAttribute('data-ms'))).toBeLessThan(EXTRACT_TIMEOUT_MS);
  await showPanel('overview');
  await expect(page.getByTestId('seo-unavailable')).toHaveCount(0);
});

test('cjk-page-is-not-thin', async () => {
  await audit(`${site.origin}/ja`);
  expect(Number((await page.getByTestId('seo-fact-words').textContent())!.replace(/,/g, ''))).toBeGreaterThan(300);
  expect(await issueIds()).not.toContain('content-thin');
});

test('wrapped-page-is-not-thin', async () => {
  await audit(`${site.origin}/wrapped`);
  // The wrapper's 420 words and its heading's count; the hidden wrapper's 50 do not.
  const count = Number((await page.getByTestId('seo-fact-words').textContent())!.replace(/,/g, ''));
  expect(count).toBeGreaterThanOrEqual(420);
  expect(count).toBeLessThan(470);
  expect(await issueIds()).not.toContain('content-thin');
});

test('noindex-page-is-not-indexable', async () => {
  await audit(`${site.origin}/googlebot-noindex`);
  await showPanel('overview');
  expect(Number(await score().textContent())).toBeLessThanOrEqual(NOINDEX_SCORE_CAP);
  await expect(score()).toHaveAttribute('data-band', 'poor');
  await expect(page.getByTestId('seo-band')).toHaveText(NOT_INDEXABLE_LABEL);
  await expect(page.getByTestId('seo-not-indexable')).toContainText('googlebot');
  const noindex = page.locator('[data-testid="seo-issue"][data-rule-id="robots-noindex"]');
  if ((await noindex.getAttribute('data-open')) !== 'true') await noindex.getByTestId('seo-issue-toggle').click();
  await expect(noindex.getByTestId('seo-issue-facts')).toContainText('Meta robots (googlebot)');
});

test('page-text-is-inert-in-sidebar', async () => {
  await audit(`${site.origin}/inert`);
  const before = await sidebar().evaluate((root) => ({ img: root.querySelectorAll('img').length, script: root.querySelectorAll('script').length, a: root.querySelectorAll('a').length }));
  expect(before).toEqual({ img: 0, script: 0, a: 0 });
  await expect(page.getByTestId('seo-fact-title-value')).toHaveText('<img src=x onerror="top.__pwned=1"> ‮evil');
  await expect(page.getByTestId('seo-heading')).toHaveText(['H1<script>top.__pwned=2</script> heading']);
  // specs/margin.feature.md: Overview now expands one finding at a time. Check the DOM
  // while each set of facts and samples is present, including the link with hostile text.
  const ids = await issueIds();
  expect(ids).toContain('links-javascript-href');
  for (const id of ids) {
    const row = page.locator(`[data-rule-id="${id}"]`);
    if ((await row.getAttribute('data-open')) !== 'true') await row.getByTestId('seo-issue-toggle').click();
    await expect(page.getByTestId('seo-issue-details')).toHaveCount(1);
    await row.locator('summary').click();
    await expect(row.getByTestId('seo-issue-why')).toBeVisible();
    await expect(sidebar().locator('img, script, a, iframe, [style]')).toHaveCount(0);
    if (id === 'links-javascript-href') await expect(row).toContainText('<a href=javascript:alert(1)>click');
  }
  // Nothing from the page ran in the chrome.
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
});

test('busy-page-times-out-then-retries', async () => {
  await go(`${site.origin}/busy`);
  await expect(page.getByTestId('seo-unavailable')).toHaveAttribute('data-reason', 'timeout', { timeout: AUDIT_DEBOUNCE_MS + EXTRACT_TIMEOUT_MS + 5_000 });
  await expect(page.getByTestId('seo-unavailable-message')).toHaveText(SEO_UNAVAILABLE_MESSAGES.timeout);
  // Once the page is idle again, Retry audits it.
  const id = await contentsIdAt(`${site.origin}/busy`);
  await expect.poll(() => run(id, '1'), { timeout: 15_000 }).toBe(1);
  await page.getByTestId('seo-retry').click();
  await showPanel('on-page');
  await expect(page.getByTestId('seo-fact-title-value')).toHaveText('A page that keeps its main thread busy');
});

test('rail-tooltip-shows-quickly', async () => {
  await audit(`${site.origin}/guides/cold-brew`);
  // The icon rail's: with the names in sight there is none to show.
  await page.getByTestId('seo-rail-names').click();
  const tip = page.getByTestId('seo-rail-tip');
  const linkStatus = await railItem('links').getAttribute('data-status');
  await expect(railItem('links')).toHaveAccessibleDescription(linkStatus === 'error' ? 'Errors' : linkStatus === 'warn' ? 'Warnings' : 'Passed');
  await railItem('links').hover();
  await expect(tip).toHaveText('Links', { timeout: RAIL_TOOLTIP_DELAY_MS + 400 });
  await expect(railItem('links')).not.toHaveAttribute('title');
  // The tip sits beside its item, over the panel.
  const [item, box] = [(await railItem('links').boundingBox())!, (await tip.boundingBox())!];
  expect(box.x).toBeGreaterThanOrEqual(item.x + item.width);
  expect(Math.abs(box.y + box.height / 2 - (item.y + item.height / 2))).toBeLessThanOrEqual(2);
  // The next item's label replaces it at once.
  await railItem('images').hover();
  await expect(tip).toHaveText('Images', { timeout: 100 });
  await page.mouse.move(600, 400);
  await expect(tip).toHaveCount(0);
  // Collapsed: the page would cover a drawn tip, so the native one stays.
  await page.getByTestId('seo-toggle').click();
  await expect(railItem('links')).toHaveAttribute('title', 'Links');
  await railItem('links').hover();
  await expect(tip).toHaveCount(0);
  await page.getByTestId('seo-toggle').click();
  await page.getByTestId('seo-rail-names').click();
});

test('narrow-window-keeps-page-usable', async () => {
  const url = `${site.origin}/guides/cold-brew`;
  await audit(url);
  // The chrome laid out 500 px wide (a window tiled beside another): the page sheet keeps its minimum, the
  // view in it the sheet's inset less at both sides.
  await page.setViewportSize({ width: 500, height: 700 });
  try {
    await expect.poll(async () => (await viewBounds()).width).toBe(PAGE_MIN_WIDTH - 2 * PAGE_SHEET_INSET.px);
    await expect(page.getByTestId('seo-rail')).toBeVisible();
    const sidebarWidth = await sidebar().evaluate((el) => el.getBoundingClientRect().width);
    expect(sidebarWidth).toBeGreaterThanOrEqual(SIDEBAR_RAIL_WIDTH);
    expect(sidebarWidth).toBeLessThan(SIDEBAR_RAIL_WIDTH + SIDEBAR_PANEL_WIDTH);
    // A click in the page still lands.
    const id = await contentsIdAt(url);
    await run(id, `window.clicked = false; addEventListener('click', () => { window.clicked = true; }); true`);
    await realClick(id, 'h1');
    await expect.poll(() => run(id, 'window.clicked')).toBe(true);
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.disableDeviceEmulation());
  }
});

test('sidebar-toggle-resizes-page', async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'frost-e2e-seo-profile-'));
  try {
    await closeApp(app);
    ({ app, page } = await launchApp([], { userDataDir: profile }));
    const url = `${site.origin}/guides/cold-brew`;
    await audit(url);
    const id = await contentsIdAt(url);
    const open = await settledBounds();
    const panel = page.getByTestId('seo-panel');
    // Docked left: the rail and the panel sit between the window's edge and the page. Collapsing
    // gives the page the panel's width and the gap beside it (specs/workspace-layout.feature.md).
    expect(open.x).toBeGreaterThanOrEqual(SIDEBAR_RAIL_WIDTH + SIDEBAR_PANEL_WIDTH);
    const panelRoom = SIDEBAR_PANEL_WIDTH + WORKSPACE_GAP.px;

    // The toolbar button.
    await page.getByTestId('seo-toggle').click();
    await expect(panel).toHaveCount(0);
    await expect(page.getByTestId('seo-toggle')).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(async () => (await viewBounds()).width).toBe(open.width + panelRoom);
    expect((await viewBounds()).x).toBe(open.x - panelRoom);
    // The persistent rail keeps the page's status.
    await expect(railItem('on-page')).toHaveAttribute('data-status', 'pass');
    // Collapsing from the panel's own button leaves focus on its rail item.
    await page.getByTestId('seo-toggle').click();
    await expect(panel).toBeVisible();
    await page.getByTestId('seo-collapse').click();
    await expect(panel).toHaveCount(0);
    await expect(railItem('on-page')).toBeFocused();

    // The View menu item (its accelerator, Mod+Shift+S).
    await menu(SIDEBAR_TOGGLE_MENU_ID);
    await expect(panel).toBeVisible();
    await expect.poll(async () => (await viewBounds()).width).toBe(open.width);

    // The reserved shortcut, pressed in the page: taken before the page sees it.
    await run(id, `window.__keys = 0; addEventListener('keydown', () => { window.__keys += 1; }, true); true`);
    await press(id, 'S', ['mod', 'shift']);
    await expect(panel).toHaveCount(0);
    await expect.poll(async () => (await viewBounds()).width).toBe(open.width + panelRoom);
    expect(await run(id, 'window.__keys')).toBe(0);

    // Closed survives a relaunch on the same profile.
    await closeApp(app);
    ({ app, page } = await launchApp([], { userDataDir: profile }));
    await expect(sidebar()).toHaveAttribute('data-open', 'false');
    await expect(page.getByTestId('seo-rail')).toBeVisible();
    await page.getByTestId('seo-toggle').click();
    await expect(sidebar()).toHaveAttribute('data-open', 'true');
  } finally {
    await closeApp(app);
    await rm(profile, { recursive: true, force: true });
  }
});

/** Runs `body` in a fresh app on its own profile (closed and removed afterwards), with the chrome laid out `width` × 800. */
async function inFreshApp(width: number, body: (profile: string) => Promise<void>): Promise<void> {
  const profile = await mkdtemp(path.join(tmpdir(), 'frost-e2e-seo-layout-'));
  try {
    await closeApp(app);
    ({ app, page } = await launchApp([], { userDataDir: profile }));
    // Hyprland tiles the window: the chrome is laid out at a set size instead (as narrow-window does).
    await page.setViewportSize({ width, height: 800 });
    await body(profile);
  } finally {
    await closeApp(app);
    await rm(profile, { recursive: true, force: true });
  }
}

/** Drags `locator`'s centre by `dx` CSS px with the mouse (in steps, as a hand would). */
async function dragBy(locator: ReturnType<Page['getByTestId']>, dx: number): Promise<void> {
  const box = (await locator.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y, { steps: 4 });
  await page.mouse.move(x + dx, y, { steps: 4 });
  await page.mouse.up();
}

test('rail-names-fold-and-return', async () => {
  await inFreshApp(1_280, async (profile) => {
    await audit(`${site.origin}/guides/cold-brew`);
    const toggle = () => page.getByTestId('seo-rail-names');
    const railWidth = async () => Math.round((await page.getByTestId('seo-rail').boundingBox())!.width);
    // Every panel says its name, whole, its status in one column at the right.
    await expect(sidebar()).toHaveAttribute('data-rail', 'names');
    expect(await railWidth()).toBe(SIDEBAR_RAIL_NAMED_WIDTH);
    const labels = page.locator('[data-testid="seo-rail-item"] .seo-rail-label');
    expect(await labels.evaluateAll((all) => all.filter((label) => label.scrollWidth > label.clientWidth || label.clientWidth < 10).map((label) => label.textContent))).toEqual([]);
    const dots = await page.locator('[data-testid="seo-rail-item"] .seo-rail-dot').evaluateAll((all) => all.map((dot) => Math.round(dot.getBoundingClientRect().right)));
    expect(dots.length).toBeGreaterThan(3);
    expect(new Set(dots).size).toBe(1);
    // A name in sight needs no tooltip.
    await railItem('links').hover();
    await page.waitForTimeout(RAIL_TOOLTIP_DELAY_MS + 200);
    await expect(page.getByTestId('seo-rail-tip')).toHaveCount(0);
    // Folded: the page takes the room; the choice outlives the app.
    const named = await settledBounds();
    await expect(toggle()).toHaveAccessibleName(RAIL_TOGGLE_LABELS.names);
    await toggle().click();
    await expect(sidebar()).toHaveAttribute('data-rail', 'icons');
    await expect(toggle()).toHaveAccessibleName(RAIL_TOGGLE_LABELS.icons);
    expect(await railWidth()).toBe(SIDEBAR_RAIL_WIDTH);
    await expect.poll(async () => (await viewBounds()).x).toBe(named.x - (SIDEBAR_RAIL_NAMED_WIDTH - SIDEBAR_RAIL_WIDTH));
    await closeApp(app);
    ({ app, page } = await launchApp([], { userDataDir: profile }));
    await page.setViewportSize({ width: 1_280, height: 800 });
    await expect(sidebar()).toHaveAttribute('data-rail', 'icons');
    await toggle().click();
    await expect(sidebar()).toHaveAttribute('data-rail', 'names');
    // No room beside both docks: the rail folds itself, says why, and comes back with the room.
    if ((await sidebar().getAttribute('data-open')) !== 'true') await page.getByTestId('seo-toggle').click();
    await page.getByTestId('agent-toggle').click();
    await expect(sidebar()).toHaveAttribute('data-rail', 'names');
    await page.setViewportSize({ width: 1_200, height: 800 });
    await expect(sidebar()).toHaveAttribute('data-rail', 'icons');
    await expect(toggle()).toHaveAttribute('aria-disabled', 'true');
    await page.setViewportSize({ width: 1_280, height: 800 });
    await expect(sidebar()).toHaveAttribute('data-rail', 'names');
    // The window's minimum: the names alone; either dock leaves the icon rail and the page its minimum.
    await page.getByTestId('agent-toggle').click();
    await expect(page.getByTestId('agent-panel')).toHaveCount(0);
    await page.setViewportSize({ width: NARROW_WINDOW.width, height: 700 });
    await expect(sidebar()).toHaveAttribute('data-rail', 'icons');
    await expect(page.getByTestId('seo-panel')).toBeVisible();
    // Opening the agent borrows the sheet's room (margin.feature.md).
    await page.getByTestId('agent-toggle').click();
    await expect(page.getByTestId('agent-panel')).toBeVisible();
    await expect(page.getByTestId('seo-panel')).toBeHidden();
    await expect(sidebar()).toHaveAttribute('data-rail', 'icons');
    await expect(toggle()).toHaveAttribute('aria-disabled', 'true');
    expect(await railWidth()).toBe(SIDEBAR_RAIL_WIDTH);
    await expect.poll(async () => (await viewBounds()).width).toBeGreaterThanOrEqual(PAGE_MIN_WIDTH - 2 * PAGE_SHEET_INSET.px);
    // Both docks closed, the names are back.
    await page.getByTestId('agent-toggle').click();
    await expect(page.getByTestId('seo-panel')).toBeVisible();
    await page.getByTestId('seo-toggle').click();
    await expect(sidebar()).toHaveAttribute('data-rail', 'names');
    expect(await railWidth()).toBe(SIDEBAR_RAIL_NAMED_WIDTH);
  });
});

test('drag-resize-moves-page-view', async () => {
  await inFreshApp(1_280, async (profile) => {
    const url = `${site.origin}/guides/cold-brew`;
    await audit(url);
    // On the icon rail: the named one would put the view's edge 104px further right, over the parked cursor below.
    await page.getByTestId('seo-rail-names').click();
    await expect(sidebar()).toHaveAttribute('data-rail', 'icons');
    const separator = page.getByTestId('seo-resize');
    await expect(separator).toHaveAttribute('role', 'separator');
    await expect(separator).toHaveAttribute('aria-label', SIDEBAR_RESIZE_LABEL);
    await expect(separator).toHaveAttribute('aria-valuenow', String(SIDEBAR_PANEL_WIDTH));
    await expect(separator).toHaveAttribute('aria-valuemin', String(SIDEBAR_PANEL_WIDTH_RANGE.min));
    await expect(separator).toHaveAttribute('aria-valuemax', String(SIDEBAR_PANEL_WIDTH_RANGE.max));
    await expect.poll(async () => (await viewBounds()).x).toBeGreaterThanOrEqual(SIDEBAR_RAIL_WIDTH + SIDEBAR_PANEL_WIDTH);
    // From the default width (skipped on Windows: specs/seo-sidebar.feature.md, drag-resize-moves-page-view).
    // The runner parks the OS cursor at the screen's centre; when the tab view's left edge, moving with
    // the drag, crosses it, Windows gives the chrome a lostpointercapture and a trusted buttonless
    // pointermove at that point (CI probe 43893592708), which end the drag as a release over the view must.
    if (process.platform !== 'win32') {
      const fromDefault = await settledBounds();
      await dragBy(separator, 100);
      await expect(separator).toHaveAttribute('aria-valuenow', String(SIDEBAR_PANEL_WIDTH + 100));
      await expect.poll(async () => (await viewBounds()).x).toBe(fromDefault.x + 100);
      expect((await viewBounds()).width).toBe(fromDefault.width - 100);
      expect(await page.evaluate((key) => localStorage.getItem(key), SIDEBAR_WIDTH_STORAGE_KEY)).toBe(String(SIDEBAR_PANEL_WIDTH + 100));
    }
    // From the minimum, on every OS: the view's left edge (372 → 472) never crosses that cursor.
    await separator.focus();
    await page.keyboard.press('Home');
    const start = SIDEBAR_PANEL_WIDTH_RANGE.min;
    await expect(separator).toHaveAttribute('aria-valuenow', String(start));
    await expect.poll(async () => (await viewBounds()).x).toBe(Math.round((await page.getByTestId('page-area').boundingBox())!.x));
    const before = await viewBounds();

    // Dragged 100 px towards the page: the tab's view starts 100 px later and is 100 px narrower.
    await dragBy(separator, 100);
    await expect(separator).toHaveAttribute('aria-valuenow', String(start + 100));
    await expect.poll(async () => (await viewBounds()).x).toBe(before.x + 100);
    expect((await viewBounds()).width).toBe(before.width - 100);
    expect(await page.evaluate((key) => localStorage.getItem(key), SIDEBAR_WIDTH_STORAGE_KEY)).toBe(String(start + 100));

    // The keyboard: Left narrows by one step, and the view follows.
    await separator.focus();
    await page.keyboard.press('ArrowLeft');
    const stepped = start + 100 - SIDEBAR_PANEL_WIDTH_RANGE.keyboardStep;
    await expect(separator).toHaveAttribute('aria-valuenow', String(stepped));
    await expect.poll(async () => (await viewBounds()).x).toBe(before.x + 100 - SIDEBAR_PANEL_WIDTH_RANGE.keyboardStep);

    // In a narrower chrome, End stops where the page keeps its minimum.
    await page.setViewportSize({ width: 900, height: 800 });
    await page.keyboard.press('End');
    // The row less the page's minimum, the rails and the gaps (specs/workspace-layout.spec.ts).
    const room = workspaceRowWidth(900) - PAGE_MIN_WIDTH - workspaceRowChrome({ sidebar: true, agent: false });
    await expect(separator).toHaveAttribute('aria-valuenow', String(room));
    await expect(separator).toHaveAttribute('aria-valuemax', String(room));
    // The page sheet keeps its minimum, the view in it the sheet's inset less at both sides (borders are one
    // device pixel: a fraction of a CSS px on a scaled display). Wait for the change itself (the view was
    // already wider than the minimum before End).
    const minimum = PAGE_MIN_WIDTH - 2 * PAGE_SHEET_INSET.px;
    await expect.poll(async () => Math.abs((await viewBounds()).width - (minimum + 1))).toBeLessThanOrEqual(1);
    const atEnd = await viewBounds();
    // Dragging further does not take more.
    await dragBy(separator, 80);
    await expect(separator).toHaveAttribute('aria-valuenow', String(room));
    expect(await viewBounds()).toEqual(atEnd);
    // Home: the smallest width; the view moves left by what the panel gave back.
    await separator.focus();
    await page.keyboard.press('Home');
    await expect(separator).toHaveAttribute('aria-valuenow', String(SIDEBAR_PANEL_WIDTH_RANGE.min));
    await expect.poll(async () => (await viewBounds()).x).toBe(atEnd.x - (room - SIDEBAR_PANEL_WIDTH_RANGE.min));

    // The width survives a relaunch on the same profile (the minimum fits any window).
    await closeApp(app);
    ({ app, page } = await launchApp([], { userDataDir: profile }));
    await expect(sidebar()).toHaveAttribute('data-open', 'false');
    await page.getByTestId('seo-toggle').click();
    await expect(page.getByTestId('seo-resize')).toHaveAttribute('aria-valuenow', String(SIDEBAR_PANEL_WIDTH_RANGE.min));
    await expect.poll(async () => (await page.getByTestId('seo-panel').boundingBox())?.width ?? 0).toBe(SIDEBAR_PANEL_WIDTH_RANGE.min);
  });
});

test('unpin-into-more', async () => {
  await inFreshApp(1_280, async (profile) => {
    const url = `${site.origin}/guides/cold-brew`;
    await audit(url);
    // Nothing unpinned: no "More panels".
    await expect(page.getByTestId('seo-rail-more')).toHaveCount(0);
    await railItem('links').click();
    await expect(page.getByTestId('seo-panel')).toHaveAttribute('data-panel', 'links');
    const linksStatus = await railItem('links').getAttribute('data-status');
    expect(linksStatus).not.toBeNull();
    const pin = page.getByTestId('seo-pin');
    await expect(pin).toHaveAttribute('aria-pressed', 'true');
    await pin.click();
    await expect(pin).toHaveAttribute('aria-pressed', 'false');
    // Open, it stays on the rail; "More panels" holds it, with its dot.
    await expect(railItem('links')).toBeVisible();
    const more = page.getByTestId('seo-rail-more');
    await expect(more).toHaveAttribute('aria-label', MORE_PANELS_LABEL);
    await expect(more).toHaveAttribute('data-status', linksStatus!);
    // Another panel opens: Links leaves the rail. Overview has no pin toggle.
    await railItem('overview').click();
    await expect(railItem('links')).toHaveCount(0);
    await expect(page.getByTestId('seo-pin')).toHaveCount(0);
    // The menu lists it, focused, and opens it again (on the rail while open).
    await more.click();
    const menu = page.getByTestId('seo-more-menu');
    await expect(menu).toBeVisible();
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    const item = menu.locator('[data-testid="seo-more-item"][data-panel="links"]');
    await expect(item).toBeFocused();
    await expect(item).toHaveAttribute('data-status', linksStatus!);
    // Drawn over the panel, never under the tab's view.
    expect((await menu.boundingBox())!.x + (await menu.boundingBox())!.width).toBeLessThanOrEqual((await viewBounds()).x);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(more).toBeFocused();
    await more.click();
    await item.click();
    await expect(page.getByTestId('seo-panel')).toHaveAttribute('data-panel', 'links');
    await expect(railItem('links')).toBeFocused();
    // Collapsed with the menu's panel open: More expands the sidebar first.
    await page.getByTestId('seo-toggle').click();
    await expect(sidebar()).toHaveAttribute('data-open', 'false');
    await expect(railItem('links')).toHaveCount(0);
    await more.click();
    await expect(sidebar()).toHaveAttribute('data-open', 'true');
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');

    // Kept across a relaunch.
    expect(await page.evaluate((key) => localStorage.getItem(key), SIDEBAR_PINS_STORAGE_KEY)).toBe(JSON.stringify(['links']));
    await closeApp(app);
    ({ app, page } = await launchApp([], { userDataDir: profile }));
    await expect(page.getByTestId('seo-rail-more')).toBeVisible();
    await expect(railItem('links')).toHaveCount(0);
  });
});

// Acceptance: specs/seo-sheet-workflows.feature.md. Exercise actual transitions on a single audit.
test('seo-sheet-workflows', async () =>
  inFreshApp(1280, async () => {
    await audit(`${site.origin}/guides/cold-brew`);
    await expect(page.getByTestId('seo-onpage')).toContainText('Self-canonical');
    await expect(page.getByTestId('seo-rerun')).toContainText('Audit');
    await page.getByTestId('seo-address').click();
    await expect(page.getByTestId('seo-full-url')).toHaveText(`${site.origin}/guides/cold-brew`);
    await page.getByRole('button', { name: 'Copy URL', exact: true }).click();
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(`${site.origin}/guides/cold-brew`);
    await page.keyboard.press('Escape');
    // The fragment can change without a new audit, and can exceed the snapshot cap.
    const id = await contentsIdAt(`${site.origin}/guides/cold-brew`);
    const anchor = 'a'.repeat(2200);
    await run(id, `location.hash = "${anchor}"`);
    await page.getByTestId('seo-address').click();
    const current = `${site.origin}/guides/cold-brew#${anchor}`;
    await expect(page.getByTestId('seo-full-url')).toHaveText(current);
    await page.getByRole('button', { name: 'Copy URL', exact: true }).click();
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(current);
    await page.keyboard.press('Escape');
    const mobile = page.getByTestId('seo-mobile-cut');
    await mobile.click();
    await expect(page.getByTestId('seo-serp-mobile')).toBeVisible();
    await expect(page.getByTestId('seo-serp-desktop')).toBeHidden();
    await page.getByRole('button', { name: 'Both', exact: true }).click();
    await expect(page.getByTestId('seo-serp-desktop')).toBeVisible();
    await page.getByRole('button', { name: 'Back to On-Page' }).click();
    await expect(mobile).toBeFocused();
    // A closed section answers in its row, and opens to its totals and the way to its panel.
    await expect(page.getByTestId('seo-links-section-answer')).toHaveText('2 internal, 1 external');
    await expect(page.getByTestId('seo-jump-links')).toBeHidden();
    await page.getByTestId('seo-links-section').locator('summary').click();
    await page.getByTestId('seo-jump-links').click();
    await expect(page.getByTestId('seo-links')).toContainText('destinations not checked');
    await expect(page.getByTestId('seo-links-copy-csv')).toContainText('3');
    await page.getByRole('button', { name: 'Back to On-Page' }).click();
    await expect(page.getByTestId('seo-jump-links')).toBeFocused();
    await page.getByTestId('seo-images-section').locator('summary').click();
    await page.getByTestId('seo-jump-images').click();
    await expect(page.getByTestId('seo-image-row')).toContainText('jar.png');
    await expect(page.getByTestId('seo-image-natural')).toBeHidden();
    await railItem('social').click();
    await expect(page.getByTestId('seo-social-card-summary')).toBeHidden();
    await page.getByRole('button', { name: 'Both', exact: true }).click();
    await expect(page.getByTestId('seo-social-card-summary')).toBeVisible();
    await showPanel('overview');
    await expect(page.locator('.seo-category[data-category="accessibility"]')).toContainText('Not run');
    // The summary's strip leads to each check's row.
    await page.getByTestId('seo-check-strip').locator('[data-id="accessibility"]').click();
    await expect(page.locator('.seo-category[data-category="accessibility"]')).toBeFocused();
    await expect(page.locator('.seo-category[data-category="accessibility"]')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.seo-priorities')).not.toContainText('Health');
    await audit(`${site.origin}/bad`);
    await showPanel('overview');
    const fixes = await page.locator('[data-testid="seo-issue"]:not([data-severity="info"])').count();
    expect(fixes).toBeGreaterThan(3);
    await expect(page.locator('[data-testid="seo-issue"][data-severity="info"]')).toHaveCount(0);
    await page.getByTestId('seo-show-all').click();
    expect(await page.getByTestId('seo-issue').count()).toBeGreaterThan(fixes);
  }));

test('sheet-stays-put-over-an-audit', async () => {
  await inFreshApp(1280, async () => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await audit(`${site.origin}/guides/cold-brew`);
    const body = page.locator('.seo-body');
    const links = page.getByTestId('seo-links-section');
    const isOpen = () => links.evaluate((el) => (el as HTMLDetailsElement).open);
    /** To the CSS pixel: a scaled screen scrolls by its own. */
    const top = () => body.evaluate((el) => Math.round(el.scrollTop));
    const id = await contentsIdAt(`${site.origin}/guides/cold-brew`);
    await links.locator('summary').click();
    await body.evaluate((el) => el.scrollTo(0, 150));
    await expect.poll(top).toBe(150);
    // The skeleton is shorter than the panel: the browser itself would leave it at the top.
    // A page that is busy for a second keeps it there long enough to see.
    const busy = run(id, 'for (const end = Date.now() + 1000; Date.now() < end; );');
    await page.getByTestId('seo-rerun').click();
    await expect(page.getByTestId('seo-pending')).toBeVisible();
    await busy;
    await expect(links).toBeVisible();
    expect(await isOpen()).toBe(true);
    await expect.poll(top).toBe(150);
    await expect(page.getByTestId('seo-rerun')).toBeFocused();
    // The same address loaded again is another document.
    await run(id, 'location.reload()');
    await expect.poll(isOpen).toBe(false);
    await expect.poll(top).toBe(0);
  });
});

test('rail-manages-pins-at-short-height', async () => {
  await inFreshApp(1280, async () => {
    await audit(`${site.origin}/guides/cold-brew`);
    await page.setViewportSize({ width: 1280, height: 600 });
    for (const id of ['changes', 'images']) {
      await railItem(id).click();
      await page.getByTestId('seo-pin').click();
    }
    await railItem('overview').click();
    const more = page.getByTestId('seo-rail-more');
    await expect(more).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('seo-rail-down')).toBeVisible();
    await page.getByTestId('seo-rail-down').click();
    await expect(railItem('inspector')).toBeInViewport({ ratio: 1 });
    // Keyboard navigation scrolls the focused item into view and keeps its label visible.
    await page.getByTestId('seo-rail-down').click();
    await page.keyboard.press('Shift+Tab');
    await expect(railItem('inspector')).toBeFocused();
    await expect(railItem('inspector')).toBeInViewport({ ratio: 1 });
    await expect(railItem('inspector').locator('.seo-rail-label')).toBeInViewport({ ratio: 1 });
    await more.click();
    await page.getByRole('menuitem', { name: 'Manage pins' }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Images' }).click();
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
    await expect(railItem('images')).toHaveCount(0);
    await more.click();
    await page.getByRole('menuitem', { name: 'Manage pins' }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Changes' }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Images' }).click();
    await page.getByRole('menuitem', { name: 'Done' }).click();
    await expect(more).toHaveCount(0);
    await expect(railItem('overview')).toBeFocused();
    await expect(railItem('changes')).toHaveCount(1);
  });
});

// specs/seo-sheet-workflows.feature.md — Reading the check results
test('overview-checks-round-trip', async () =>
  inFreshApp(1280, async () => {
    await audit(`${site.origin}/guides/cold-brew`);
    await showPanel('overview');
    const all = page.getByRole('button', { name: '19 check areas by worst result' });
    const checks = page.getByTestId('seo-categories');
    const quality = page.getByTestId('seo-score');
    const back = page.getByRole('button', { name: 'Back to score' });
    const mark = page.getByTestId('seo-check-strip').locator('[data-id="performance"]');
    const picked = checks.locator('[data-category="performance"]');
    for (const width of [1280, NARROW_WINDOW.width, 588]) {
      await page.setViewportSize({ width, height: 600 });
      await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
      await expect(checks.locator('.seo-category-name')).toHaveCount(19);
      const clipped = await checks.evaluate((el) =>
        [...el.querySelectorAll<HTMLElement>('.seo-category-name, .seo-category-state')]
          .filter((line) => line.scrollWidth > line.clientWidth + 1)
          .map((line) => line.textContent),
      );
      expect.soft(clipped, String(width)).toEqual([]);
      expect(await checks.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      await expect(all).toHaveCount(1);
      expect((await all.boundingBox())!.height).toBeGreaterThanOrEqual(24);
      await all.press('Enter');
      const first = checks.locator('li').first();
      await expect(first).toBeFocused();
      await expect(first).toBeInViewport({ ratio: 1 });
      await first.press('Tab');
      await expect(back).toBeFocused();
      await back.press('Enter');
      await expect(all).toBeFocused();
      await expect(quality).toBeInViewport({ ratio: 1 });
      await mark.press('Enter');
      await expect(picked).toBeFocused();
      await expect(picked).toBeInViewport({ ratio: 1 });
      expect(await picked.evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe('none');
      await picked.press('Escape');
      await expect(mark).toBeFocused();
      await expect(quality).toBeInViewport({ ratio: 1 });
    }
  }));
