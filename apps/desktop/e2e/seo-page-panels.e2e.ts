// Specs: specs/seo-limits.spec.ts; the panel's width range is specs/seo-sidebar.spec.ts's
// Acceptance: specs/seo-panels.feature.md (End to end: page-panels-hold-long-text)
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { AUDIT_DEBOUNCE_MS, EXTRACT_TIMEOUT_MS, SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { closeApp, launchApp } from './harness';
import { chromeHelpers, cutText, sidewaysScroll } from './helpers';

const AUDIT_WAIT = AUDIT_DEBOUNCE_MS + EXTRACT_TIMEOUT_MS + 5_000;
/** Where to put a picture of each panel at each width, to look at (unset in CI). */
const SHOTS = process.env['PANEL_SHOTS'];

const LONG = 'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft';
const JA = '自宅で作る水出しコーヒーの完全ガイド：豆の選び方から保存方法まで詳しく解説します';
const AR = 'دليل كامل لتحضير القهوة الباردة في المنزل خطوة بخطوة';
const SLUG = 'a-very-long-path-segment-that-never-seems-to-end-and-keeps-going'.repeat(2);
const attr = (text: string) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
const ld = (value: unknown) => `<script type="application/ld+json">${JSON.stringify(value).replaceAll('<', '\\u003c')}</script>`;

/** Every panel gets text it did not choose: long words, other scripts, markup, long addresses. */
const page_ = (origin: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${JA} ${LONG}</title>
<meta name="description" content="${attr(`${AR} <b>${LONG}</b>`)}"><meta name="robots" content="max-snippet:-1, max-image-preview:large, ${LONG}">
<link rel="canonical" href="${origin}/${SLUG}/canonical">
<link rel="alternate" hreflang="${LONG}" href="${origin}/${SLUG}"><link rel="alternate" hreflang="ja" href="${origin}/${encodeURI(JA)}">
<meta property="og:title" content="${attr(`<img src=x> ${LONG}${LONG}`)}"><meta property="og:description" content="${JA}${JA}"><meta property="og:image" content="${origin}/${SLUG}.png"><meta property="og:site_name" content="${LONG}">
${ld({ '@context': 'https://schema.org', '@type': 'Product', '@id': `${origin}/#${SLUG}`, name: `${JA}${LONG}`, url: `${origin}/${SLUG}`, [LONG]: LONG + LONG, brand: { '@type': [LONG, 'Brand'], name: AR }, offers: { '@type': 'Offer', price: 'twelve', priceCurrency: LONG, seller: { '@type': 'Organization', name: LONG, address: { '@type': 'PostalAddress', streetAddress: JA, addressCountry: { '@type': 'Country', name: LONG } } } } })}
<script type="application/ld+json">{ "@type": "${LONG}" "name": 1 }</script>
</head><body><h1>${LONG}</h1><p>${`${JA} ${AR} `.repeat(20)}</p>
<a href="/${SLUG}?q=${SLUG}#${SLUG}">${LONG}${LONG}</a> <a href="/ok" target="${LONG}" rel="nofollow sponsored ugc">${JA}</a> <a href="/missing">${AR}</a> <a href="mailto:${SLUG}@example.com"></a> <a href="javascript:void('${SLUG}')">x</a>
<a href="http://${`${'sub-domain.'.repeat(8)}localhost`}:9/a">Another site</a>
<img src="/${SLUG}.png" width="40" height="40"><img src="/${encodeURI(JA)}.png" alt="${JA}${LONG}" loading="lazy">
<script>document.title += ' ${LONG}'; const a = document.createElement('a'); a.href = '/${SLUG}/added'; a.textContent = '${LONG}'; document.body.append(a);</script>
</body></html>`;

let app: ElectronApplication;
let page: Page;
let origin = '';
let close = async () => {};
const { go } = chromeHelpers(
  () => app,
  () => page,
);
const railItem = (panel: string) => page.locator(`[data-testid="seo-rail-item"][data-panel="${panel}"]`);
const body = () => page.locator('.seo-body');

/** Every row, list and detail the panel can open, so all its text is measured. */
async function openAll(): Promise<void> {
  // `click()` in the page: a head may sit under the footer until it is scrolled to.
  await body().evaluate((root) => {
    for (const details of root.querySelectorAll('details')) details.open = true;
  });
}

/** Text that is cut without saying so: a one-line page value ends in an ellipsis and has its whole text elsewhere. */
async function cut(): Promise<string[]> {
  return (await cutText(body())).filter((line) => !/^\w+\.\S*(seo-page-text|seo-ellipsis|seo-hreflang-code|cut-|visually-hidden)/.test(line));
}

/** Values with no room: a short one that is cut all the same, or a finding's fact in a column of a few letters. */
async function squeezed(): Promise<string[]> {
  return body().evaluate((root) => {
    const short = [...root.querySelectorAll<HTMLElement>('.seo-page-text')].filter((text) => (text.textContent ?? '').length <= 20 && (text.scrollWidth > text.clientWidth + 1 || text.scrollHeight > text.clientHeight + 1) && text.clientWidth > 0 && getComputedStyle(text).display !== 'inline');
    const narrow = [...root.querySelectorAll<HTMLElement>('.seo-fact dd')].filter((value) => value.clientWidth > 0 && value.clientWidth < 88);
    return [...short, ...narrow].map((el) => `${el.className || el.tagName}: ${el.textContent}`);
  });
}

/** Runs what each panel only shows on request, and opens a row. */
async function fill(panel: string, first: boolean): Promise<void> {
  if (panel === 'links') {
    const checks = page.getByTestId('seo-link-checks');
    // Checked at the first width; a panel opened again says "idle" until main has answered with that run.
    if (first) await page.getByTestId('seo-link-checks-start').click();
    await expect(checks).toHaveAttribute('data-status', 'done', { timeout: 30_000 });
    await page.locator('.links-open').first().click();
  }
  if (panel === 'images') await page.locator('.images-open').first().click();
  if (panel === 'speed') await expect(page.getByTestId('seo-speed')).toHaveAttribute('data-source', 'live', { timeout: AUDIT_WAIT });
  if (panel === 'javascript') await expect(page.getByTestId('seo-js-state')).not.toHaveAttribute('data-state', 'pending', { timeout: 20_000 });
  if (panel === 'compliance') {
    const state = page.getByTestId('seo-a11y-state');
    if ((await state.getAttribute('data-state')) !== 'results') await page.getByTestId('seo-a11y-run').click();
    await expect(state).toHaveAttribute('data-state', 'results', { timeout: 30_000 });
  }
}

async function shoot(name: string): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 3000 });
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.getByTestId('seo-panel').screenshot({ path: `${SHOTS}/${name}-${colorScheme}.png` });
  }
  await page.emulateMedia({ colorScheme: 'light', forcedColors: 'active' });
  await page.getByTestId('seo-panel').screenshot({ path: `${SHOTS}/${name}-forced.png` });
  await page.emulateMedia({ colorScheme: null, forcedColors: null });
  await page.setViewportSize({ width: 1400, height: 900 });
}

test.beforeAll(async () => {
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://x');
    if (pathname === '/long') response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': `googlebot: max-snippet:20, ${LONG}`, 'Referrer-Policy': 'unsafe-url', 'Content-Security-Policy': `script-src 'unsafe-inline'; report-uri /${SLUG}` }).end(page_(origin));
    else if (pathname === '/robots.txt') response.writeHead(200, { 'Content-Type': 'text/plain' }).end(`User-agent: *\nAllow: /${SLUG}\nAllow: /\nSitemap: ${origin}/${SLUG}.xml\n`);
    else if (pathname === '/ok') response.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>ok</title>');
    else response.writeHead(404, { 'Content-Type': 'text/plain' }).end('not here');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  ({ app, page } = await launchApp());
  await page.waitForLoadState('domcontentloaded');
  // Room for the panel at its widest beside the page.
  await page.setViewportSize({ width: 1400, height: 900 });
});

test.afterAll(async () => {
  await closeApp(app);
  await close();
});

test('page-panels-hold-long-text', async () => {
  test.setTimeout(180_000);
  await go(`${origin}/long`);
  if ((await page.getByTestId('seo-sidebar').getAttribute('data-open')) !== 'true') await railItem('overview').click();
  await expect(page.getByTestId('seo-audit-url')).toHaveAttribute('title', `⁨${origin}/long⁩`, { timeout: AUDIT_WAIT });
  const separator = page.getByTestId('seo-resize');
  for (const [width, key] of [['default', null], ['narrowest', 'Home'], ['widest', 'End']] as const) {
    if (key !== null) {
      await separator.focus();
      await page.keyboard.press(key);
      await expect(separator).toHaveAttribute('aria-valuenow', (await separator.getAttribute(key === 'Home' ? 'aria-valuemin' : 'aria-valuemax'))!);
      await separator.blur();
    }
    for (const panel of ['links', 'images', 'social', 'schema', 'indexability', 'speed', 'compliance', 'javascript']) {
      await railItem(panel).click();
      await expect(page.getByTestId('seo-panel')).toHaveAttribute('data-panel', panel);
      await fill(panel, key === null);
      await openAll();
      if (panel === 'links') {
        const labels = body().locator('.links-open .seo-page-text, .links-open .seo-flag');
        await expect(labels.filter({ hasText: `target ${LONG.slice(0, SNAPSHOT_LIMITS.maxTargetChars)}` })).toHaveCount(1);
        const spill = await labels.evaluateAll((items) => Math.max(...items.map((item) => {
          const cell = item.closest('td')!.getBoundingClientRect();
          const box = item.getBoundingClientRect();
          return Math.max(cell.left - box.left, box.right - cell.right);
        })));
        expect.soft(spill, `Link column at its ${width} width`).toBeLessThan(1);
      }
      await expect.configure({ soft: true }).poll(() => sidewaysScroll(body()), { message: `${panel} at its ${width}: no sideways scroll` }).toBe(0);
      expect.soft(await cut(), `${panel} at its ${width}: nothing cut`).toEqual([]);
      expect.soft(await squeezed(), `${panel} at its ${width}: every short value has room`).toEqual([]);
      if (SHOTS) await shoot(`${panel}-${width}`);
    }
  }
});
