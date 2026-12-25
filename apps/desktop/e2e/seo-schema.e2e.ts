// Specs: specs/schema-types.spec.ts, specs/seo-limits.spec.ts (SNAPSHOT_LIMITS), specs/seo-snapshot.spec.ts
// (JsonLdBlockSchema, MarkupItemSchema, SeoCopySchemaInputSchema), specs/seo-rules.spec.ts (schema rules)
// Acceptance: specs/seo-schema.feature.md (End to end)
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { SCHEMA_PANEL_LIMITS } from '@app/specs/schema-types.spec';
import { AUDIT_DEBOUNCE_MS, EXTRACT_TIMEOUT_MS, SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { closeApp, launchApp } from './harness';
import { accessibleTree } from './accessible-tree';
import { checkReadingKeys, chromeHelpers } from './helpers';

const AUDIT_WAIT = AUDIT_DEBOUNCE_MS + EXTRACT_TIMEOUT_MS + 5_000;
const ld = (value: unknown) => `<script type="application/ld+json">${JSON.stringify(value)}</script>`;

const ORGANIZATION = (origin: string) => ({
  '@context': 'https://schema.org',
  '@type': 'Organization',
  '@id': `${origin}/#org`,
  name: 'Loopback Outfitters',
  url: `${origin}/`,
  logo: `${origin}/logo.png`,
  sameAs: ['https://social.example/loopback-outfitters'],
});
const BREADCRUMBS = (origin: string) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: ['Home', 'Shoes', 'Trail shoe'].map((name, i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${origin}/${['', 'shoes', 'shoes/trail'][i]}` })),
});
const PRODUCT = (origin: string) => ({
  '@context': 'https://schema.org',
  '@type': 'Product',
  name: 'Trail shoe',
  image: `${origin}/img/shoe.png`,
  description: 'A light shoe for rough paths.',
  sku: 'TS-100',
  brand: { '@type': 'Brand', name: 'Loopback' },
  offers: { '@type': 'Offer', price: '89.00', priceCurrency: 'EUR', availability: 'https://schema.org/InStock', url: `${origin}/shoes/trail` },
});
const page_ = (title: string, head: string, body = '<h1>Page</h1>') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>${head}</head><body>${body}</body></html>`;

const VALID_PAGE = (origin: string) => page_('A product page with valid structured data', ld(ORGANIZATION(origin)) + ld(BREADCRUMBS(origin)) + ld(PRODUCT(origin)));

/** Line 4, column 3: a missing comma before "name". */
const MALFORMED = '{\n  "@context": "https://schema.org",\n  "@type": "Organization"\n  "name": "Broken"\n}';
const MALFORMED_PAGE = page_('A page whose JSON-LD has a syntax error', `<script type="application/ld+json">${MALFORMED}</script>`);

const MICRODATA_PAGE = page_(
  'A product described with microdata',
  '',
  `<div itemscope itemtype="https://schema.org/Product">
    <h1 itemprop="name">Microdata boot</h1>
    <img itemprop="image" src="/img/boot.png" alt="A boot" width="10" height="10">
    <p itemprop="description">Waterproof and warm.</p>
    <meta itemprop="sku" content="MB-7">
    <div itemprop="brand" itemscope itemtype="https://schema.org/Brand"><span itemprop="name">Loopback</span></div>
    <div itemprop="offers" itemscope itemtype="https://schema.org/Offer">
      <span itemprop="price" content="129.50">€129.50</span><meta itemprop="priceCurrency" content="EUR">
      <link itemprop="availability" href="https://schema.org/InStock"><a itemprop="url" href="/boots/microdata">Buy</a>
    </div>
    <div itemprop="aggregateRating" itemscope itemtype="https://schema.org/AggregateRating"><span itemprop="ratingValue">4.6</span> from <span itemprop="reviewCount">212</span> reviews</div>
  </div>`,
);

const FIVE_MB = 5 * 1024 * 1024;
const DEEP = 10_000;
const HOSTILE_PAGE = page_(
  'A page whose structured data fights the extractor',
  `<script type="application/ld+json">{"@context":"https://schema.org","@type":"Thing","name":"${'x'.repeat(FIVE_MB)}"}</script>` +
    `<script type="application/ld+json">{"@context":"https://schema.org","@type":"Thing","name":"Deep","a":${'['.repeat(DEEP)}${']'.repeat(DEEP)}}</script>` +
    '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Proto","__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted":"yes"}},"offers":{"@type":"Offer","price":"1","priceCurrency":"USD","__proto__":{"polluted":"yes"}}}</script>' +
    // Nodes sharing one @id, each referencing it: inside every cap, quadratic for a naive check (600
    // of them leave room in the page's node budget for the markup below).
    ld({ '@context': 'https://schema.org', '@graph': Array.from({ length: 600 }, () => ({ '@id': 'a', '@type': 'ListItem', position: 1, item: { '@id': 'a' } })) }),
  // 400 items of long values (the markup text cap bounds them together), then 10 000 nested items.
  `<h1>Hostile</h1>${Array.from({ length: 400 }, (_, i) => `<div itemscope itemtype="https://schema.org/Thing"><p itemprop="name">Item ${i}</p><p itemprop="description">${'long text '.repeat(200)}</p></div>`).join('')}` +
    `${'<div itemscope itemtype="https://schema.org/Thing" itemprop="part">'.repeat(DEEP)}${'</div>'.repeat(DEEP)}`,
);

/** Markup, bidi overrides and javascript: URLs in JSON-LD values, types and names (`</script>` written `<\/script>`, valid JSON). */
const INERT_PAGE = page_(
  'Inert structured data values',
  '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"<img src=x onerror=top.__pwned=1> ‮evil","url":"javascript:top.__pwned=2",' +
    '"description":"<script>top.__pwned=3<\\/script>","logo":"https://ok.example/logo.png","sameAs":["javascript:alert(1)"],"<b>key</b>":"<i>v</i>",' +
    '"founder":{"@type":"<script>top.__pwned=4<\\/script>","name":"<a href=javascript:top.__pwned=5>F</a>"}}</script>',
);

async function startSchemaServer() {
  let origin = '';
  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://x').pathname;
    const html = (body: string) => response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(body);
    if (pathname === '/valid') html(VALID_PAGE(origin));
    else if (pathname === '/optional') html(page_('Organization', ld({ ...ORGANIZATION(origin), sameAs: undefined })));
    else if (pathname === '/long-outline') {
      const graph = Array.from({ length: SCHEMA_PANEL_LIMITS.outlineShown + 2 }, (_, i) => ({ '@type': 'Thing', name: `Shoe ${i + 1}` }));
      html(page_('Shoes', ld({ '@context': 'https://schema.org', '@graph': graph })));
    }
    else if (pathname === '/many-items') html(page_('A long list', ld({ '@context': 'https://schema.org', '@type': 'ItemList', name: 'Shoes', itemListElement: Array.from({ length: SCHEMA_PANEL_LIMITS.valuesShown + 2 }, (_, i) => ({ '@type': 'ListItem', position: i + 1, name: `Shoe ${i + 1}`, url: `${origin}/shoes/${i + 1}` })) })));
    else if (pathname === '/malformed') html(MALFORMED_PAGE);
    else if (pathname === '/microdata') html(MICRODATA_PAGE);
    else if (pathname === '/hostile') html(HOSTILE_PAGE);
    else if (pathname === '/inert') html(INERT_PAGE);
    else if (pathname.startsWith('/img/')) response.writeHead(404).end();
    else html(page_(`loopback ${pathname}`, ''));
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
let site: Awaited<ReturnType<typeof startSchemaServer>>;
const { go, menu, strip, run, contentsIdAt } = chromeHelpers(
  () => app,
  () => page,
);

const sidebar = () => page.getByTestId('seo-sidebar');
const railItem = (panel: string) => page.locator(`[data-testid="seo-rail-item"][data-panel="${panel}"]`);
const block = (index: number) => page.locator(`[data-testid="seo-schema-block"][data-block="${index}"]`);
const entity = (types: string) => page.locator(`[data-testid="seo-entity"][data-types="${types}"]`);
/** An outline line's own button (not the ones of the nodes under it). */
const line = (item: ReturnType<Page['locator']>) => item.locator(':scope > [data-testid="seo-entity-choose"]');
/** The chosen node's card. */
const node = () => page.getByTestId('seo-schema-node');
const prop = (name: string) => node().locator(`[data-testid="seo-prop"][data-name="${name}"]`);
const view = (name: 'fields' | 'raw') => node().locator(`[data-testid="seo-schema-view"][data-view="${name}"]`);
const rawText = () => node().getByTestId('seo-schema-raw').evaluate((pre) => pre.textContent);

/** Chooses an outline line and waits for its card. */
async function choose(item: ReturnType<Page['locator']>): Promise<void> {
  await line(item).click();
  await expect(line(item)).toHaveAttribute('aria-current', 'true');
  await expect(node()).toHaveAttribute('data-key', (await item.getAttribute('data-key'))!);
}

async function showPanel(panel: string): Promise<void> {
  if ((await sidebar().getAttribute('data-open')) !== 'true' || (await page.getByTestId('seo-panel').getAttribute('data-panel')) !== panel) await railItem(panel).click();
  await expect(page.getByTestId('seo-panel')).toHaveAttribute('data-panel', panel);
}

/** Loads `url`, waits for its ready audit (On-Page shows its URL), then opens the Schema panel. */
async function audit(url: string, timeout = AUDIT_WAIT): Promise<void> {
  await go(url);
  await showPanel('on-page');
  await expect(page.getByTestId('seo-fact-url')).toHaveText(url, { timeout });
  await showPanel('schema');
  await expect(page.getByTestId('seo-schema')).toBeVisible();
}

const issueIds = () => page.locator('[data-testid="seo-schema"] > .seo-issues [data-testid="seo-issue"]').evaluateAll((items) => items.map((item) => item.getAttribute('data-rule-id')));
const sidebarElements = () =>
  sidebar().evaluate((root) => ({
    img: root.querySelectorAll('img').length,
    script: root.querySelectorAll('script').length,
    a: root.querySelectorAll('a').length,
    iframe: root.querySelectorAll('iframe').length,
    style: root.querySelectorAll('[style]').length,
  }));
const clipboardText = () => app.evaluate(({ clipboard }) => clipboard.readText());

test.beforeAll(async () => {
  site = await startSchemaServer();
  ({ app, page } = await launchApp());
  await page.waitForLoadState('domcontentloaded');
});

test.afterAll(async () => {
  await closeApp(app);
  await site?.close();
});

test('schema-valid-page-shows-clean-tree', async () => {
  await audit(`${site.origin}/valid`);
  // No schema issue at all, and a passing dot.
  expect(await issueIds()).toEqual([]);
  await expect(railItem('schema')).toHaveAttribute('data-status', 'pass');
  await expect(page.getByTestId('seo-schema-status')).toHaveAttribute('data-status', 'pass');
  for (const severity of ['error', 'warning', 'info']) await expect(page.getByTestId(`seo-schema-count-${severity}`)).toHaveAttribute('data-count', '0');
  // The header counts the top-level nodes by type.
  expect(await page.getByTestId('seo-schema-type').evaluateAll((items) => items.map((item) => `${item.getAttribute('data-type')}:${item.getAttribute('data-count')}`))).toEqual(['Organization:1', 'BreadcrumbList:1', 'Product:1']);
  await expect(page.getByTestId('seo-schema-syntaxes')).toHaveText('JSON-LD 3 · Microdata 0 · RDFa 0');
  await expect(page.getByTestId('seo-schema-block')).toHaveCount(3);
  for (let i = 0; i < 3; i++) await expect(block(i)).toHaveAttribute('data-status', 'valid');
  await expect(page.locator('[data-testid="seo-entity-issue"], [data-testid="seo-entity-issue-count"]')).toHaveCount(0);

  // The outline: every node under the one that holds it.
  await expect(page.getByTestId('seo-schema-outline')).toHaveAttribute('data-shown', '8');
  const items = entity('BreadcrumbList').getByTestId('seo-entity');
  await expect(items).toHaveCount(3);
  expect(await items.getByTestId('seo-entity-name').allTextContents()).toEqual(['Home', 'Shoes', 'Trail shoe']);
  await expect(entity('Product').locator('[data-testid="seo-entity"][data-types="Offer"]')).toHaveCount(1);
  // With nothing to fix, the first node is chosen; its values as text.
  await expect(line(entity('Organization'))).toHaveAttribute('aria-current', 'true');
  await expect(line(entity('Organization')).getByTestId('seo-entity-name')).toHaveText('Loopback Outfitters');
  await expect(node().getByTestId('seo-schema-block-status')).toContainText('JSON-LD block 1 of 3 · Valid JSON');
  await expect(prop('url').getByTestId('seo-prop-value')).toHaveText(`${site.origin}/`);
  await expect(prop('url').getByTestId('seo-schema-open-url')).toBeEnabled();
  // A field that holds a node leads to it, and the focus goes with it.
  await choose(entity('Product'));
  await prop('offers').getByTestId('seo-schema-follow').click();
  await expect(line(entity('Offer'))).toHaveAttribute('aria-current', 'true');
  await expect(node().getByRole('heading', { name: 'Offer' })).toBeFocused();
  await expect(prop('price').getByTestId('seo-prop-value')).toHaveText('89.00');
  await expect(prop('priceCurrency').getByTestId('seo-prop-value')).toHaveText('EUR');

  // Raw: the block pretty-printed; Copy JSON puts exactly that on the clipboard.
  const pretty = JSON.stringify(PRODUCT(site.origin), null, 2);
  await view('raw').click();
  await expect(node().getByTestId('seo-schema-raw')).toBeVisible();
  await checkReadingKeys(node().getByTestId('seo-schema-copy'), node().getByTestId('seo-schema-raw'), 'Raw JSON-LD');
  expect(await rawText()).toBe(pretty);
  await app.evaluate(({ clipboard }) => clipboard.writeText('before'));
  await node().getByTestId('seo-schema-copy').click();
  await expect.poll(clipboardText).toBe(pretty);
  await expect(page.getByTestId('seo-schema-flash')).toHaveText('JSON copied');
  // Back to the same node's fields.
  await view('fields').click();
  await expect(prop('price').getByTestId('seo-prop-value')).toHaveText('89.00');
});

// seo-sheet-workflows.feature.md 07B: an optional property is a field that is not set, on its own node.
test('schema-optional-property-is-a-field', async () => {
  await audit(`${site.origin}/optional`);
  const tag = entity('Organization').getByTestId('seo-entity-issue-count');
  await expect(tag).toHaveText('1 optional');
  // specs/design-tokens.feature.md — the notice keeps its contrast on the active row.
  const chosen = entity('Organization').getByTestId('seo-entity-choose');
  await expect(chosen).toHaveAttribute('aria-current', 'true');
  expect(await tag.evaluate((el) => getComputedStyle(el).color)).toBe(await chosen.evaluate((el) => getComputedStyle(el).color));
  const optional = node().getByTestId('seo-prop-optional');
  await expect(optional).toHaveCount(1);
  await expect(optional).toHaveAttribute('data-name', 'sameAs');
  await expect(optional).toContainText('Optional, could be added.');
  // Once: not an issue on the node, nor in the panel's list.
  await expect(page.locator('[data-testid="seo-entity-issue"][data-rule-id="schema-recommended-missing"]')).toHaveCount(0);
  expect(await issueIds()).not.toContain('schema-recommended-missing');
  // 07C. The view is the reader's: Raw hides it, Fields brings it back.
  await view('raw').click();
  await expect(optional).toHaveCount(0);
  await view('fields').click();
  await expect(view('fields')).toBeFocused();
  await expect(optional).toHaveCount(1);
});

test('schema-show-more-keeps-the-focus', async () => {
  await audit(`${site.origin}/many-items`);
  await choose(entity('ItemList'));
  const values = prop('itemListElement').getByTestId('seo-schema-follow');
  await expect(values).toHaveCount(SCHEMA_PANEL_LIMITS.valuesShown);
  await prop('itemListElement').getByTestId('seo-schema-show-more').focus();
  await page.keyboard.press('Enter');
  // The button had nothing more to show, so it is gone: focus is on the first value it added.
  await expect(values).toHaveCount(SCHEMA_PANEL_LIMITS.valuesShown + 2);
  await expect(prop('itemListElement').getByTestId('seo-schema-show-more')).toHaveCount(0);
  await expect(values.nth(SCHEMA_PANEL_LIMITS.valuesShown)).toBeFocused();
});

// specs/seo-schema.feature.md (schema-outline-keyboard-after-expanding)
test('schema-outline-keyboard-after-expanding', async () => {
  await audit(`${site.origin}/long-outline`);
  const outline = page.getByTestId('seo-schema-outline');
  const lines = outline.getByTestId('seo-entity-choose');
  await expect(lines).toHaveCount(SCHEMA_PANEL_LIMITS.outlineShown);
  await page.getByTestId('seo-schema-summary').getByTestId('seo-schema-show-more').press('Enter');
  const firstAdded = lines.nth(SCHEMA_PANEL_LIMITS.outlineShown);
  await expect(firstAdded).toBeFocused();
  await expect(firstAdded).toBeInViewport({ ratio: 1 });
  const height = await outline.evaluate((el) => el.scrollHeight);
  await page.keyboard.press('Tab');
  await expect(lines.last()).toBeFocused();
  await expect(lines.last()).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Enter');
  await expect(lines.last()).toHaveAttribute('aria-current', 'true');
  await expect(node()).toContainText(`Shoe ${SCHEMA_PANEL_LIMITS.outlineShown + 2}`);
  expect(await outline.evaluate((el) => el.scrollHeight)).toBe(height);
  const names = await accessibleTree(page, '[data-testid="seo-schema-outline"]');
  expect(names('button').filter((name) => name.includes('Shoe ')).length).toBe(await lines.count());
});

test('schema-syntax-error-shows-location', async () => {
  await audit(`${site.origin}/malformed`);
  expect(await issueIds()).toContain('schema-json-invalid');
  await expect(railItem('schema')).toHaveAttribute('data-status', 'error');
  await expect(block(0)).toHaveAttribute('data-status', 'invalid');
  // The block is the outline's line, chosen as the worst one, with its raw text shown at once: the
  // error's position, and its character marked.
  await expect(block(0).getByTestId('seo-schema-choose-block')).toHaveText(/Block 1.*Invalid JSON.*1 error/);
  await expect(node()).toHaveAttribute('data-status', 'invalid');
  await expect(node().getByTestId('seo-schema-block-status')).toContainText('Invalid JSON');
  await expect(node()).toHaveAttribute('data-view', 'raw');
  await expect(node().getByTestId('seo-schema-error-location')).toContainText('Line 4, column 3');
  await expect(node().getByTestId('seo-schema-error-location')).toContainText('Expected "," or "}"');
  await expect(node().getByTestId('seo-schema-error-mark')).toHaveText('"');
  expect(await rawText()).toBe(MALFORMED);
  await expect(view('fields')).toBeDisabled();
  // The issue's facts name the block and the position.
  const issue = page.locator('[data-testid="seo-issue"][data-rule-id="schema-json-invalid"]');
  await issue.getByTestId('seo-issue-toggle').click();
  await expect(issue.getByTestId('seo-issue-facts')).toContainText('Line 4, column 3');
  // Copy JSON copies the text as written.
  await node().getByTestId('seo-schema-copy').click();
  await expect.poll(clipboardText).toBe(MALFORMED);
});

test('schema-microdata-product-tree', async () => {
  await audit(`${site.origin}/microdata`);
  await expect(page.getByTestId('seo-schema-block')).toHaveCount(0);
  await expect(page.getByTestId('seo-schema-syntaxes')).toHaveText('JSON-LD 0 · Microdata 1 · RDFa 0');
  const markup = page.locator('[data-testid="seo-schema-markup"][data-syntax="microdata"]');
  await expect(markup).toBeVisible();
  const product = markup.locator('[data-testid="seo-entity"][data-types="Product"]');
  await expect(product).toHaveAttribute('data-syntax', 'microdata');
  await expect(line(product).getByTestId('seo-entity-name')).toHaveText('Microdata boot');
  for (const type of ['Brand', 'Offer', 'AggregateRating']) await expect(product.locator(`[data-testid="seo-entity"][data-types="${type}"]`)).toHaveCount(1);
  await choose(product);
  // Markup is on the page itself: no block, no raw view.
  await expect(node().getByTestId('seo-schema-block-status')).toHaveText('Microdata');
  await expect(node().getByTestId('seo-schema-view')).toHaveCount(0);
  await expect(prop('image').getByTestId('seo-prop-value')).toHaveText(`${site.origin}/img/boot.png`);
  await expect(prop('sku').getByTestId('seo-prop-value')).toHaveText('MB-7');
  for (const name of ['brand', 'offers', 'aggregateRating']) await expect(prop(name).getByTestId('seo-schema-follow')).toHaveCount(1);
  await choose(entity('Offer'));
  // The price from `content`, not the shown text; the URL resolved against the page.
  await expect(prop('price').getByTestId('seo-prop-value')).toHaveText('129.50');
  await expect(prop('url').getByTestId('seo-prop-value')).toHaveText(`${site.origin}/boots/microdata`);
  expect(await issueIds()).not.toContain('schema-price-invalid');
  expect(await issueIds()).not.toContain('schema-required-missing');
});

test('schema-hostile-page-is-bounded', async () => {
  const url = `${site.origin}/hostile`;
  // Main answers round trips throughout: the page's data is analysed in the worker, never here.
  let polling = true;
  let worst = 0;
  const poll = (async () => {
    while (polling) {
      const sent = Date.now();
      await app.evaluate(() => 1);
      worst = Math.max(worst, Date.now() - sent);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  })();
  const started = Date.now();
  await audit(url, 30_000);
  polling = false;
  await poll;
  expect(worst).toBeLessThan(250);
  expect(Date.now() - started).toBeLessThan(30_000);
  expect(Number(await page.getByTestId('seo-duration').getAttribute('data-ms'))).toBeLessThan(EXTRACT_TIMEOUT_MS);
  expect(await issueIds()).toContain('schema-over-limit');
  // The 5 MB block was cut (not parsed), the deep one read to its bound, the payload's keys dropped.
  await expect(block(0)).toHaveAttribute('data-status', 'cut');
  await expect(block(1)).toHaveAttribute('data-status', 'valid');
  await expect(block(2)).toHaveAttribute('data-status', 'valid');
  const proto = entity('Product');
  await choose(proto);
  await expect(node().getByTestId('seo-schema-dropped')).toHaveText('Ignored 3 keys named __proto__, constructor or prototype.');
  for (const name of ['__proto__', 'constructor', 'prototype', 'polluted']) await expect(prop(name)).toHaveCount(0);
  await expect(prop('name').getByTestId('seo-prop-value')).toHaveText('Proto');
  const overLimit = page.locator('[data-testid="seo-issue"][data-rule-id="schema-over-limit"]');
  await overLimit.getByTestId('seo-issue-toggle').click();
  await expect(overLimit.getByTestId('seo-issue-samples')).toContainText(`characters (frost reads blocks of up to ${SNAPSHOT_LIMITS.maxJsonLdChars.toLocaleString('en-US')}): not read`);
  await expect(overLimit.getByTestId('seo-issue-samples')).toContainText('nested deeper than 32 levels');
  // The 1 000 shared-@id nodes are one group: its issues sit on its first node only.
  expect(await block(3).locator('[data-testid="seo-entity"][data-status="error"], [data-testid="seo-entity"][data-status="warning"]').count()).toBeLessThanOrEqual(1);
  // The outline is drawn bounded, then as many more when asked; it says how much markup the page has.
  const outline = page.getByTestId('seo-schema-outline');
  await expect(outline).toHaveAttribute('data-shown', String(SCHEMA_PANEL_LIMITS.outlineShown));
  const lines = outline.locator('.schema-line');
  await expect(lines).toHaveCount(SCHEMA_PANEL_LIMITS.outlineShown);
  await page.getByTestId('seo-schema-summary').getByTestId('seo-schema-show-more').click();
  await expect(lines).toHaveCount(2 * SCHEMA_PANEL_LIMITS.outlineShown);
  await expect(page.getByTestId('seo-schema-microdata-capped')).toContainText(`${(DEEP + 400).toLocaleString('en-US')} Microdata items`);
  // Every value the audit kept of the markup, node by node: bounded together, of the later ones nothing ("Not read").
  const kept = await page.getByTestId('seo-schema').evaluate(async (panel) => {
    const at = (id: string) => panel.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    const drawn = () => new Promise((resolve) => setTimeout(resolve));
    for (let more = at('seo-schema-summary')!.querySelector<HTMLElement>('[data-testid="seo-schema-show-more"]'); more; more = at('seo-schema-summary')!.querySelector<HTMLElement>('[data-testid="seo-schema-show-more"]')) {
      more.click();
      await drawn();
    }
    const found = { items: 0, chars: 0, unread: 0, blank: 0 };
    for (const line of panel.querySelectorAll<HTMLElement>('[data-testid="seo-entity"][data-syntax="microdata"] > [data-testid="seo-entity-choose"]')) {
      line.click();
      await drawn();
      const values = [...at('seo-schema-node')!.querySelectorAll('[data-testid="seo-prop-value"]')].map((value) => value.textContent ?? '');
      if (values.length > 0) found.items += 1;
      const read = values.filter((text) => text !== 'Not read');
      found.chars += read.reduce((sum, text) => sum + text.length, 0);
      found.unread += values.length - read.length;
      found.blank += read.filter((text) => text === '').length;
    }
    return found;
  });
  expect(kept.items).toBeGreaterThan(SCHEMA_PANEL_LIMITS.outlineShown);
  expect(kept.unread).toBeGreaterThan(0);
  expect(kept.blank).toBe(0);
  expect(kept.chars).toBeGreaterThan(0);
  expect(kept.chars).toBeLessThanOrEqual(SNAPSHOT_LIMITS.maxMarkupTotalChars);
  // Copy JSON on the cut block copies what was kept, and says so.
  await block(0).getByTestId('seo-schema-choose-block').click();
  await expect(node().getByTestId('seo-schema-block-status')).toContainText('Not read to its end');
  await node().getByTestId('seo-schema-copy').click();
  await expect(page.getByTestId('seo-schema-flash')).toHaveText('Partial text copied (the block was cut)');
  // Nothing polluted: main, the chrome, and the page's own world.
  expect(await app.evaluate(() => (({}) as Record<string, unknown>)['polluted'])).toBeUndefined();
  expect(await page.evaluate(() => (({}) as Record<string, unknown>)['polluted'])).toBeUndefined();
  expect(await run(await contentsIdAt(url), "typeof ({}).polluted + ':' + typeof Object.prototype.polluted")).toBe('undefined:undefined');
  // The app stays responsive.
  const tabs = await strip().count();
  await menu('new-tab');
  await expect(strip()).toHaveCount(tabs + 1);
  await menu('close-tab');
  await expect(strip()).toHaveCount(tabs);
  await expect(page.getByTestId('ping')).toHaveText('pong');
});

test('schema-values-are-inert', async () => {
  await audit(`${site.origin}/inert`);
  const org = entity('Organization');
  await choose(org);
  await expect(line(org).getByTestId('seo-entity-name')).toHaveText('<img src=x onerror=top.__pwned=1> ‮evil');
  await expect(prop('description').getByTestId('seo-prop-value')).toHaveText('<script>top.__pwned=3</script>');
  await expect(prop('<b>key</b>').getByTestId('seo-prop-value')).toHaveText('<i>v</i>');
  // javascript: URLs are text that cannot be opened; an https one can.
  await expect(prop('url').getByTestId('seo-prop-value')).toHaveText('javascript:top.__pwned=2');
  await expect(prop('url').getByTestId('seo-schema-open-url')).toBeDisabled();
  await expect(prop('sameAs').getByTestId('seo-schema-open-url')).toBeDisabled();
  await expect(prop('logo').getByTestId('seo-schema-open-url')).toBeEnabled();
  // Every node chosen, every issue open, and the raw view: still nothing but text.
  await expect(page.locator('[data-testid="seo-entity-type"]', { hasText: '<script>top.__pwned=4</script>' })).toHaveCount(1);
  for (const item of await page.getByTestId('seo-entity').all()) {
    await choose(item);
    expect(await sidebarElements()).toEqual({ img: 0, script: 0, a: 0, iframe: 0, style: 0 });
  }
  await expect(prop('name').getByTestId('seo-prop-value')).toHaveText('<a href=javascript:top.__pwned=5>F</a>');
  for (const toggle of await page.getByTestId('seo-issue-toggle').all()) await toggle.click();
  expect(await sidebarElements()).toEqual({ img: 0, script: 0, a: 0, iframe: 0, style: 0 });
  await view('raw').click();
  await expect(node().getByTestId('seo-schema-raw')).toContainText('"description": "<script>top.__pwned=3<\\/script>"');
  // The bidi override shows as a marker in the raw view, never as itself.
  await expect(node().getByTestId('seo-raw-marker')).toHaveText(['U+202E']);
  expect(await rawText()).not.toContain('\u202E');
  expect(await sidebarElements()).toEqual({ img: 0, script: 0, a: 0, iframe: 0, style: 0 });
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
});
