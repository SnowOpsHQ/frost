// Specs: specs/seo-sidebar.spec.ts (Links, Images, Social, HIGHLIGHT_MODES, HIGHLIGHT_STYLES), specs/seo-snapshot.spec.ts,
// specs/seo-limits.spec.ts (SEO_WORLD_ID, SNAPSHOT_LIMITS), specs/seo-rules.spec.ts, specs/browser.spec.ts
// Acceptance: specs/seo-panels.feature.md (End to end); Phase 11 Task 13: specs/page-commands.spec.ts
// (CONTEXT_MENU_COPY_SEO_*), specs/seo-exports.spec.ts (SEO_EXPORT_KINDS, HEADINGS_CSV_COLUMNS), acceptance specs/seo-exports.feature.md
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { crc32, deflateSync } from 'node:zlib';
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { AUDIT_DEBOUNCE_MS, EXTRACT_TIMEOUT_MS, SEO_WORLD_ID, SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { CONTEXT_MENU_COPY_SEO_LABELS, CONTEXT_MENU_COPY_SEO_VALUES, CONTEXT_MENU_LABELS } from '@app/specs/page-commands.spec';
import { HEADINGS_CSV_COLUMNS, SEO_EXPORT_KINDS } from '@app/specs/seo-exports.spec';
import { HIGHLIGHT_STYLES, LINKS_CSV_COLUMNS } from '@app/specs/seo-sidebar.spec';
import { closeApp, launchApp } from './harness';
import { accessibleTree } from './accessible-tree';
import { checkTableMarkSpacing, chromeHelpers } from './helpers';

/** A valid grayscale PNG of `width` × `height` (so the page's images have real intrinsic sizes). */
function png(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  const rows = Buffer.alloc((width + 1) * height, 0x80);
  for (let y = 0; y < height; y++) rows[y * (width + 1)] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const IMAGES: Record<string, [number, number]> = {
  '/img/hero.png': [800, 400],
  '/img/top-lazy.png': [200, 100],
  '/img/nosize.png': [120, 60],
  '/img/no-alt.png': [50, 50],
  '/img/below.png': [300, 150],
  '/img/srcset-w.png': [1600, 800],
  '/img/srcset-x.png': [900, 450],
  '/img/picture.png': [1200, 600],
  '/img/fallback.png': [40, 20],
  '/img/css-sized.png': [64, 32],
};

const LINKS_PAGE = (origin: string, other: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Links on a page about tea and coffee</title></head>
<body><h1>Links</h1><h2>Section</h2><h3>Subsection</h3><p>
<a href="/guides/tea">Tea guide</a>
<a href="${origin}/guides/coffee" target="_blank">Coffee guide</a>
<a href="${other}/target-page" rel="nofollow noopener">Partner, "quoted"</a>
<a href="https://ads.example.net/offer" rel="sponsored">=HYPERLINK("http://evil.example","win")</a>
<a href="/forum/42" rel="ugc">A forum reply</a>
<a href="mailto:hello@example.com">Email us</a>
<a href="javascript:void(0)">Menu</a>
</p></body></html>`;

const MANY_LINKS = SNAPSHOT_LIMITS.maxLinks + 100;
const MANY_LINKS_PAGE = `<!doctype html><html lang="en"><head><title>A page with more links than frost lists</title></head><body><h1>Many</h1>${Array.from({ length: MANY_LINKS }, (_, i) => `<a href="/m/${i}">m${i}</a>`).join(' ')}</body></html>`;

const IMAGES_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Images: sizes, alt text and lazy loading</title>
<style>body { margin: 0; } img { display: block; } #hero { width: 100px; height: 50px; } .css-sized { width: 64px; height: 32px; } .spacer { height: 3000px; }</style></head>
<body><h1>Images</h1>
<img id="hero" src="/img/hero.png" alt="A hero picture" width="800" height="400">
<img src="/img/top-lazy.png" alt="" loading="lazy" width="200" height="100">
<img src="/img/nosize.png" alt="Without size attributes">
<img src="/img/no-alt.png" width="50" height="50">
<img src="/img/srcset-w.png" srcset="/img/srcset-w.png 1600w" sizes="400px" alt="A w-descriptor candidate" width="400" height="200">
<img srcset="/img/srcset-x.png 3x" alt="An x-descriptor candidate" width="300" height="150">
<picture><source srcset="/img/picture.png 1200w" sizes="300px"><img src="/img/fallback.png" alt="A picture source" width="300" height="150"></picture>
<img class="css-sized" src="/img/css-sized.png" alt="Sized by CSS">
<div class="spacer"></div>
<img src="/img/below.png" alt="Far below" loading="lazy" width="300" height="150">
</body></html>`;

const SOCIAL_PAGE = (origin: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Sharing a page with Open Graph tags</title>
<meta name="description" content="A page whose share card frost draws from its tags.">
<meta property="og:title" content="Share me: the open graph card">
<meta property="og:description" content="What the card says under its headline.">
<meta property="og:image" content="${origin}/og-image.png">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:type" content="article"><meta property="og:site_name" content="Loopback Times">
<meta property="og:url" content="${origin}/social">
<meta name="twitter:site" content="@loopback"><meta name="twitter:image" content="${origin}/tw-image.png">
<meta name="twitter:title" content="A shorter title for the summary card">
</head><body><h1>Share me</h1><p>Some text.</p></body></html>`;

/** Markup and bidi overrides in every value the new panels show. */
const INERT_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Inert values in the panels</title>
<meta property="og:title" content="&lt;img src=x onerror=top.__pwned=5&gt; card">
<meta property="og:description" content="&lt;script&gt;top.__pwned=6&lt;/script&gt; ‮reversed">
<meta property="og:image" content="javascript:top.__pwned=7">
<meta name="twitter:card" content="&lt;b&gt;bold&lt;/b&gt;"></head>
<body><h1>Inert</h1>
<a href="javascript:top.__pwned=8">&lt;img src=x onerror=top.__pwned=9&gt; ‮link</a>
<a href="/fine" target="&lt;script&gt;">&lt;script&gt;top.__pwned=10&lt;/script&gt;</a>
<img src="/img/no-alt.png" alt="&lt;img src=x onerror=top.__pwned=11&gt; ‮alt" width="50" height="50" loading="&lt;b&gt;">
</body></html>`;

/** A strict CSP: no styles, no scripts, no images, Trusted Types required. */
const STRICT_CSP = "default-src 'none'; style-src 'none'; script-src 'none'; img-src 'none'; require-trusted-types-for 'script'; trusted-types 'none'";
const CSP_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>A page with a strict content security policy</title></head>
<body><h1>Strict CSP</h1><p><a href="/a">Internal</a> <a href="https://example.org/">External</a> <a href="/n" rel="nofollow">Nofollow</a></p><h2>Second</h2><h3>Third</h3></body></html>`;

/** Loopback pages for the panels; every request path is logged. */
async function startPanelServer() {
  const requests: string[] = [];
  let origin = '';
  let other = '';
  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://x').pathname;
    requests.push(pathname);
    const html = (body: string, headers: Record<string, string> = {}) => response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...headers }).end(body);
    const size = IMAGES[pathname];
    if (size) response.writeHead(200, { 'Content-Type': 'image/png' }).end(png(size[0], size[1]));
    else if (pathname === '/links') html(LINKS_PAGE(origin, other));
    else if (pathname === '/many-links') html(MANY_LINKS_PAGE);
    else if (pathname === '/long-link') html(`<!doctype html><title>Long link</title><h1>Long link</h1>
      <a href="/${'path-'.repeat(36)}end" target="_blank">Begin ${'important '.repeat(16)}end</a>`);
    else if (pathname === '/mixed-links') html(`<!doctype html><title>Mixed sites</title><h1>Mixed sites</h1>
      <a href="/start">Start</a>
      <a href="https://example.org/post">First match</a>
      <a href="/next">Second match</a>
      <a href="https://example.org/final">Last match</a>
      ${Array.from({ length: 100 }, (_, i) => `<a href="https://example.net/no/${i}">Other ${i}</a>`).join(' ')}`);
    else if (pathname === '/many-images') html(`<!doctype html><title>Gallery</title><h1>Gallery</h1>${Array.from({ length: 100 }, (_, i) =>
      `<img src="/img/fallback.png?id=${i}" width="40" height="20" alt="View ${i}">`).join('')}`);
    else if (pathname === '/images') html(IMAGES_PAGE);
    else if (pathname === '/logo') html('<title>Sample site</title><link rel="icon" href="/img/hero.png"><body><h1><picture><img src="/img/hero.png" alt="Watch Baywatch 2027"></picture></h1></body>');
    else if (pathname === '/social') html(SOCIAL_PAGE(origin));
    else if (pathname === '/inert') html(INERT_PAGE);
    else if (pathname === '/csp') html(CSP_PAGE, { 'Content-Security-Policy': STRICT_CSP });
    else if (pathname === '/og-image.png' || pathname === '/tw-image.png') response.writeHead(200, { 'Content-Type': 'image/png' }).end(png(pathname === '/og-image.png' ? 12 : 8, 6));
    else html(`<!doctype html><html lang="en"><title>loopback ${pathname}</title><h1>loopback</h1>`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  origin = `http://127.0.0.1:${port}`;
  // The same server under another host name: an external site for the page on 127.0.0.1.
  other = `http://localhost:${port}`;
  return {
    origin,
    other,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

let app: ElectronApplication;
let page: Page;
let site: Awaited<ReturnType<typeof startPanelServer>>;
const { go, contentsIdAt, menu, press, run, strip, activeTab, browseContents, realClick } = chromeHelpers(
  () => app,
  () => page,
);

const sidebar = () => page.getByTestId('seo-sidebar');
const railItem = (panel: string) => page.locator(`[data-testid="seo-rail-item"][data-panel="${panel}"]`);
const AUDIT_WAIT = AUDIT_DEBOUNCE_MS + EXTRACT_TIMEOUT_MS + 5_000;

async function showPanel(panel: 'overview' | 'on-page' | 'links' | 'images' | 'social'): Promise<void> {
  if ((await sidebar().getAttribute('data-open')) !== 'true' || (await page.getByTestId('seo-panel').getAttribute('data-panel')) !== panel) await railItem(panel).click();
  await expect(page.getByTestId('seo-panel')).toHaveAttribute('data-panel', panel);
  if (panel === 'links' && (await page.getByTestId('seo-highlight-links').isHidden())) {
    await page.locator('.seo-links summary').filter({ hasText: 'Highlight on page' }).click();
  }
}

/** Loads `url` in the active tab and waits for its ready audit (On-Page shows its URL). */
async function audit(url: string): Promise<number> {
  await go(url);
  await showPanel('on-page');
  await expect(page.getByTestId('seo-fact-url')).toHaveText(url, { timeout: AUDIT_WAIT });
  return contentsIdAt(url);
}

/** The highlight overlay's state, read in the SEO isolated world (the page itself cannot see it). */
function overlay(id: number): Promise<{ mode: string; boxes: number; draws: number; style: Record<string, string> | null; kinds: string[] } | null> {
  return app.evaluate(
    ({ webContents }, { id, world }) =>
      webContents.fromId(id)!.executeJavaScriptInIsolatedWorld(world, [
        {
          code: `(() => {
            const s = globalThis.__frostSeoHighlight;
            if (!s) return null;
            const first = s.root.firstElementChild;
            const label = first && first.firstElementChild;
            const cs = first && getComputedStyle(first);
            const ls = label && getComputedStyle(label);
            return {
              mode: s.mode,
              boxes: s.boxes(),
              draws: s.draws(),
              kinds: [...s.root.children].map((box) => box.textContent),
              style: cs && { position: cs.position, borderTopWidth: cs.borderTopWidth, borderTopStyle: cs.borderTopStyle, borderTopColor: cs.borderTopColor, labelColor: ls.color, labelBackground: ls.backgroundColor, labelFontSize: ls.fontSize },
            };
          })()`,
        },
      ]) as Promise<{ mode: string; boxes: number; draws: number; style: Record<string, string> | null; kinds: string[] } | null>,
    { id, world: SEO_WORLD_ID },
  );
}

/** What the page's own (main) world sees of its document. */
const pageDom = (id: number) =>
  run(
    id,
    `(() => ({ html: document.documentElement.outerHTML, children: document.documentElement.childElementCount, styled: [...document.querySelectorAll('[style]')].filter((el) => el.parentElement !== document.documentElement).length, sheets: document.styleSheets.length }))()`,
  ) as Promise<{ html: string; children: number; styled: number; sheets: number }>;

/** What the sidebar's DOM holds that page text must never become. */
const sidebarElements = () =>
  sidebar().evaluate((root) => ({
    img: root.querySelectorAll('img:not([src^="data:image/"])').length,
    script: root.querySelectorAll('script').length,
    a: root.querySelectorAll('a').length,
    iframe: root.querySelectorAll('iframe').length,
    style: root.querySelectorAll('[style]').length,
  }));

test.beforeAll(async () => {
  site = await startPanelServer();
  ({ app, page } = await launchApp());
  await page.waitForLoadState('domcontentloaded');
});

test.afterAll(async () => {
  await closeApp(app);
  await site?.close();
});

test('links-table-and-filters', async () => {
  await audit(`${site.origin}/links`);
  await showPanel('links');
  await expect(page.getByTestId('seo-links-total-count')).toHaveText('7');
  await expect(page.getByTestId('seo-links-count-internal')).toHaveText('3');
  await expect(page.getByTestId('seo-links-count-external')).toHaveText('2');
  await expect(page.getByTestId('seo-links-count-other')).toHaveText('2');
  expect(await page.getByTestId('seo-links-rel').locator('option').allTextContents()).toEqual(['Any rel', 'nofollow (1)', 'sponsored (1)', 'ugc (1)', 'Followed (none of them) (4)']);
  const rows = page.getByTestId('seo-link-row');
  await expect(rows).toHaveCount(7);
  await expect(rows.nth(1)).toContainText('target _blank');
  // One table, the links by site in the order the page first links to it; a link nobody checked says so.
  await expect(page.getByTestId('seo-links-table')).toHaveRole('table');
  expect(await page.getByTestId('seo-link-site').allTextContents()).toEqual([`${new URL(site.origin).host} · 3 internal links`, `${new URL(site.other).host} · 1 external link`, 'ads.example.net · 1 external link', 'Other links · 2']);
  await expect(rows.first().getByTestId('seo-link-status')).toHaveText('Not checked');
  await expect(page.getByTestId('seo-links-capped')).toHaveCount(0);
  // The rail's Links dot comes from the links rules (javascript: href is a warning).
  await expect(railItem('links')).toHaveAttribute('data-status', 'warn');

  await page.locator('[data-testid="seo-links-type"][data-type="external"]').click();
  await expect(rows).toHaveCount(2);
  expect(await rows.evaluateAll((items) => items.map((item) => item.getAttribute('data-kind')))).toEqual(['external', 'external']);
  await page.getByTestId('seo-links-rel').selectOption('sponsored');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toHaveAttribute('data-rel', 'sponsored');
  await page.locator('[data-testid="seo-links-type"][data-type="all"]').click();
  await page.getByTestId('seo-links-rel').selectOption('followed');
  await expect(rows).toHaveCount(4);
  await page.getByTestId('seo-links-rel').selectOption('all');
  await page.getByTestId('seo-links-search').fill('GUIDE');
  await expect(rows).toHaveCount(2);
  await expect(page.getByTestId('seo-links-shown')).toHaveText('2 of 7 links match');
  await page.getByTestId('seo-links-search').fill('');
  await expect(rows).toHaveCount(7);

  // More links than the snapshot keeps: the table says how many it shows.
  await audit(`${site.origin}/many-links`);
  await showPanel('links');
  await expect(page.getByTestId('seo-links-capped')).toHaveText(`Showing the first 1,000 of ${MANY_LINKS.toLocaleString('en-US')} links.`);
  await expect(page.getByTestId('seo-link-row')).toHaveCount(SNAPSHOT_LIMITS.maxLinks);
});

test('links-copy-csv', async () => {
  await audit(`${site.origin}/links`);
  await showPanel('links');
  await app.evaluate(({ clipboard }) => clipboard.writeText('before'));
  await page.locator('[data-testid="seo-links-type"][data-type="external"]').click();
  await page.getByTestId('seo-links-copy-csv').click();
  await expect(page.getByTestId('seo-links-flash')).toHaveText('Copied 2 links as CSV');
  const csv = await app.evaluate(({ clipboard }) => clipboard.readText());
  expect(csv.split('\r\n')).toEqual([
    LINKS_CSV_COLUMNS.join(','),
    `${site.other}/target-page,"Partner, ""quoted""",external,nofollow noopener,yes,no,no,`,
    // Page text that looks like a formula is never one in a spreadsheet.
    `https://ads.example.net/offer,"'=HYPERLINK(""http://evil.example"",""win"")",external,sponsored,no,yes,no,`,
    '',
  ]);
  await page.locator('[data-testid="seo-links-type"][data-type="all"]').click();
});

test('links-open-in-new-tab', async () => {
  const url = `${site.origin}/links`;
  await audit(url);
  await showPanel('links');
  const tabs = await strip().count();
  const opener = await activeTab().getAttribute('data-tab-id');
  const row = page.getByTestId('seo-link-row').filter({ hasText: 'Partner' });
  const detail = page.getByTestId('seo-link-detail');
  await row.getByRole('button').click();
  // The open row shows its whole URL and its actions, one row at a time.
  await expect(detail.getByTestId('seo-link-url')).toHaveText(`${site.other}/target-page`);
  await expect(detail.getByTestId('seo-open-url')).toBeEnabled();
  await detail.getByTestId('seo-open-url').click();
  // A background tab: the strip grows, the page's tab stays active, the new one loads the link.
  await expect(strip()).toHaveCount(tabs + 1);
  expect(await activeTab().getAttribute('data-tab-id')).toBe(opener);
  await expect.poll(async () => (await browseContents()).some((c) => c.url === `${site.other}/target-page`)).toBe(true);
  // Copy URL writes the row's href through main.
  await detail.getByTestId('seo-copy-url').click();
  await expect(page.getByTestId('seo-links-flash')).toHaveText('URL copied');
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe(`${site.other}/target-page`);
  // A mailto: or javascript: link is never openable.
  for (const index of [5, 6]) {
    await page.getByTestId('seo-link-row').nth(index).getByRole('button').click();
    await expect(detail).toHaveCount(1);
    await expect(detail.getByTestId('seo-link-url')).toHaveText(/^(mailto|javascript):/);
    await expect(detail.getByTestId('seo-open-url')).toBeDisabled();
  }
  expect(await sidebarElements()).toMatchObject({ a: 0 });
  await menu('close-tab');
  await expect(strip()).toHaveCount(tabs);
});

test('images-table', async () => {
  const url = `${site.origin}/images`;
  await audit(url);
  await showPanel('images');
  // The worst check's result is the heading; its images come first, then the others, six at a time.
  await expect(page.getByTestId('seo-images-shown')).toHaveText('warning: 1 of 9 images has no alt text');
  await expect(page.getByTestId('seo-images-named').getByTestId('seo-image-row')).toHaveCount(1);
  await expect(page.getByTestId('seo-images-rest').getByTestId('seo-image-row')).toHaveCount(6);
  const more = page.getByTestId('seo-images-show-all');
  await expect(more).toHaveText('Show all 8');
  await more.click();
  await expect(page.getByTestId('seo-image-row')).toHaveCount(9);
  // The button that asked is gone: focus is on the first image it added.
  await expect(page.getByTestId('seo-images-rest').getByTestId('seo-image-row').nth(6).locator('.images-open')).toBeFocused();
  const name = (file: string) => page.getByTestId('seo-image-row').filter({ hasText: file });
  // The lazy image at the top may finish loading after the audit: audited again until it has a size.
  await expect
    .poll(
      async () => {
        const natural = await name('top-lazy.png').getByTestId('seo-image-natural').textContent();
        if (natural === 'not loaded') await page.getByTestId('seo-rerun').click();
        return natural;
      },
      { timeout: 15_000 },
    )
    .toBe('200 × 100');
  // A new audit starts with the first six again.
  if (await more.isVisible()) await more.click();
  await expect(name('hero.png')).toHaveAttribute('data-oversized', 'true');
  await expect(name('hero.png').getByTestId('seo-open-url')).toHaveAccessibleName('Open in new tab');
  await expect(name('hero.png').getByTestId('seo-image-rendered')).toHaveText('100 × 50');
  await expect(name('hero.png').getByTestId('seo-image-natural')).toHaveText('800 × 400');
  await expect(name('hero.png').getByTestId('seo-image-declared')).toHaveText('800 × 400');
  await expect(name('hero.png').getByTestId('seo-image-oversized')).toHaveText('oversized 8×');
  await expect(name('top-lazy.png')).toHaveAttribute('data-lazy-first-viewport', 'true');
  await expect(name('top-lazy.png')).toHaveAttribute('data-alt', 'decorative');
  await expect(name('nosize.png')).toHaveAttribute('data-no-dimensions', 'true');
  await expect(name('nosize.png').getByTestId('seo-image-declared')).toHaveText('none');
  await expect(name('no-alt.png')).toHaveAttribute('data-alt', 'missing');
  // srcset: the browser reports a density-corrected natural size; frost shows the file's.
  for (const [source, shown, file, ratio] of [
    ['srcset-w.png', '400 × 200', '1,600 × 800', '4×'],
    ['srcset-x.png', '300 × 150', '900 × 450', '3×'],
    ['picture.png', '300 × 150', '1,200 × 600', '4×'],
  ] as const) {
    await expect(name(source).getByTestId('seo-image-rendered'), source).toHaveText(shown);
    await expect(name(source).getByTestId('seo-image-natural'), source).toHaveText(file);
    await expect(name(source).getByTestId('seo-image-oversized'), source).toHaveText(`oversized ${ratio}`);
  }
  // No width or height attribute, but CSS fixes its box: not flagged.
  await expect(name('css-sized.png')).toHaveAttribute('data-no-dimensions', 'false');
  // Far below the first screen: lazy is right there.
  await expect(name('below.png')).toHaveAttribute('data-lazy-first-viewport', 'false');
  await expect(name('below.png')).toHaveAttribute('data-oversized', 'false');
  for (const [filter, count, rule] of [
    ['oversized', 4, 'images-oversized'],
    ['lazy-first-viewport', 1, 'images-lazy-in-first-viewport'],
    ['no-dimensions', 1, 'images-missing-dimensions'],
    ['missing-alt', 1, 'images-missing-alt'],
    ['all', 9, 'images-missing-alt'],
  ] as const) {
    await page.locator(`[data-testid="seo-images-filter"][data-filter="${filter}"]`).click();
    await expect(page.getByTestId('seo-images-lead')).toHaveAttribute('data-rule-id', rule);
    await expect(page.getByTestId('seo-images-shown'), filter).toHaveAttribute('data-count', String(count));
    await expect(page.getByTestId('seo-images-shown')).toBeFocused();
    // As many rows as it says, once each group shows all of its own.
    const showAll = page.getByTestId('seo-images-show-all');
    while ((await showAll.count()) > 0) await showAll.first().click();
    await expect(page.getByTestId('seo-image-row'), filter).toHaveCount(count);
    // The chosen check's rule, its why and its fix.
    await expect(page.getByTestId('seo-images-fix')).not.toHaveText('');
  }
  await expect(railItem('images')).toHaveAttribute('data-status', 'warn');
  // The chrome never points an image element at a remote URL.
  expect(await sidebarElements()).toEqual({ img: 0, script: 0, a: 0, iframe: 0, style: 0 });
});

// specs/workspace-feedback.feature.md — preview-images, minimal-tabs, image-headings
test('preview-images restores the Page Card and focus without opening a tab', async () => {
  await audit(`${site.origin}/logo`);
  await expect(page.getByTestId('seo-heading')).toContainText('Image alt');
  await expect(page.getByTestId('seo-heading')).toContainText('Watch Baywatch 2027');
  await expect(activeTab().locator('img')).toHaveAttribute('src', /^data:image\/png;base64,/);
  await showPanel('overview');
  await expect(page.getByTestId('seo-image-heading')).toContainText('Watch Baywatch 2027');
  await expect(page.locator('[data-rule-id="h1-empty"], [data-rule-id="h1-missing"]')).toHaveCount(0);
  await showPanel('images');
  const thumbnail = page.getByRole('button', { name: 'Preview hero.png' });
  await expect(thumbnail).toBeEnabled();
  const count = await strip().count();
  const height = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.contentView.children[0]?.getBounds().height ?? 0);
  const original = await height();
  expect(original).toBeGreaterThan(0);
  await thumbnail.click();
  const dialog = page.getByRole('dialog', { name: 'Image preview' });
  await expect(dialog).toBeVisible();
  await expect.poll(height).toBe(0);
  await expect.poll(() => dialog.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(800);
  // Find doesn't open under it, nor close it (specs/floating-view.feature.md, Focus).
  const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName);
  await press('chrome', 'F', ['mod']);
  await expect(page.getByTestId('command-palette-status')).toHaveText('Find works on the page. Close Image preview first.');
  await expect(dialog).toBeVisible();
  expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName)).toBe(focused);
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.contentView.children.length)).toBe(1);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(thumbnail).toBeFocused();
  await expect.poll(height).toBe(original);
  // specs/workspace-feedback.feature.md — preview-controls
  await thumbnail.click();
  await dialog.getByRole('button', { name: 'Close preview' }).click();
  await expect(thumbnail).toBeFocused();
  await thumbnail.click();
  await page.mouse.click(5, 5);
  await expect(dialog).toHaveCount(0);
  await expect(thumbnail).toBeFocused();
  await expect.poll(height).toBe(original);
  await expect(strip()).toHaveCount(count);
});

test('social-card-previews', async () => {
  const url = `${site.origin}/social`;
  await audit(url);
  await showPanel('social');
  await expect(page.getByTestId('seo-social-og-title')).toHaveText('Share me: the open graph card');
  await expect(page.getByTestId('seo-social-og-image')).toHaveText(`${site.origin}/og-image.png`);
  await expect(page.getByTestId('seo-social-og-site_name')).toHaveText('Loopback Times');
  await expect(page.getByTestId('seo-social-og-url')).toHaveText(url);
  await expect(page.getByTestId('seo-social-twitter-card')).toHaveAttribute('data-missing', 'true');
  await expect(page.getByTestId('seo-social-twitter-image')).toHaveText(`${site.origin}/tw-image.png`);
  // The cards are drawn from the text, each from its own chain, with their own images and declared sizes.
  await expect(page.getByTestId('seo-social-card-title')).toHaveText('Share me: the open graph card');
  await expect(page.getByTestId('seo-social-card-large')).toContainText('What the card says under its headline.');
  await expect(page.getByTestId('seo-social-large-sources')).toHaveText('Title from Open Graph · description from Open Graph · image from Open Graph');
  await page.getByRole('button', { name: 'Both' }).click();
  await expect(page.getByTestId('seo-social-summary-title')).toHaveText('A shorter title for the summary card');
  await expect(page.getByTestId('seo-social-summary-sources')).toHaveText('Title from Twitter tags · description from Open Graph · image from Twitter tags');
  await expect(page.getByTestId('seo-social-card-summary')).toContainText('Loopback Times');
  await expect(page.getByTestId('seo-social-summary-image-url')).toHaveText(`${site.origin}/tw-image.png`);
  await expect(page.getByTestId('seo-social-image-size')).toHaveText('Declared 1200 × 630 px');
  await expect(page.locator('[data-rule-id="twitter-card-missing"]')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Warning: This image needs a secure URL' })).toBeVisible();
  await expect(page.getByTestId('seo-social-warning-url')).toHaveText(`${site.origin}/og-image.png`);
  // Each list's row says how many of its tags are set, open or closed.
  await expect(page.getByTestId('seo-social-og-answer')).toHaveText(/^\d+ of \d+ set$/);
  await expect(railItem('social')).toHaveAttribute('data-status', 'warn');
  expect(await sidebarElements()).toEqual({ img: 0, script: 0, a: 0, iframe: 0, style: 0 });
  for (const [kind, width] of [['large', 12], ['summary', 8]] as const) {
    const img = page.getByTestId('seo-social-card-' + kind).locator('img');
    await expect(img).toHaveAttribute('src', /^data:image\/png;base64,/);
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(width);
  }
  expect(site.requests).toContain('/og-image.png');
  expect(site.requests).toContain('/tw-image.png');
});

test('highlight-links-leaves-no-residue', async () => {
  const id = await audit(`${site.origin}/links`);
  await showPanel('links');
  const before = await pageDom(id);
  const toggle = page.getByTestId('seo-highlight-links');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await overlay(id))?.boxes).toBe(7);
  expect((await overlay(id))!.kinds).toEqual(['int', 'int', 'nofollow', 'ext', 'int', 'other', 'other']);
  // One toggle on a still page: one drawing pass (the observer's initial callback is skipped).
  await page.waitForTimeout(400);
  expect((await overlay(id))!.draws).toBe(1);
  // Nothing of it reaches the page's own world.
  expect(await run(id, "typeof window.__frostSeoHighlight === 'undefined'")).toBe(true);
  // The page sees one element of frost's own (a closed shadow root: nothing inside it), and none of its own changed.
  const on = await pageDom(id);
  expect(on.children).toBe(before.children + 1);
  expect(on.styled).toBe(before.styled);
  expect(on.sheets).toBe(before.sheets);
  expect(await run(id, 'document.documentElement.lastElementChild.shadowRoot')).toBeNull();
  expect(await run(id, 'document.documentElement.lastElementChild.childElementCount')).toBe(0);
  // Off: the page's DOM is exactly as it was.
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => (await pageDom(id)).html).toBe(before.html);
  expect(await overlay(id)).toBeNull();

  // On again, then a navigation (the Links panel stays open): the mode resets and nothing is left in the new page either.
  await toggle.click();
  await expect.poll(async () => (await overlay(id))?.boxes).toBe(7);
  await go(`${site.origin}/images`);
  await expect(page.getByTestId('seo-links-total-count')).toHaveText('0', { timeout: AUDIT_WAIT });
  await expect(page.getByTestId('seo-highlight-links')).toHaveAttribute('aria-pressed', 'false');
  const next = await contentsIdAt(`${site.origin}/images`);
  expect(await overlay(next)).toBeNull();
  expect((await pageDom(next)).html).not.toContain('aria-hidden');

  // On, then another tab becomes active: removed from the page it was on.
  const id2 = await audit(`${site.origin}/links`);
  await showPanel('links');
  const clean = await pageDom(id2);
  await page.getByTestId('seo-highlight-links').click();
  await expect.poll(async () => (await overlay(id2))?.boxes).toBe(7);
  await menu('new-tab');
  await expect.poll(async () => (await pageDom(id2)).html).toBe(clean.html);
  expect(await overlay(id2)).toBeNull();
  await menu('close-tab');
  await showPanel('links');
  await expect(page.getByTestId('seo-highlight-links')).toHaveAttribute('aria-pressed', 'false');
});

test('highlight-follows-the-sidebar-and-the-page', async () => {
  const id = await audit(`${site.origin}/links`);
  await showPanel('links');
  const clean = await pageDom(id);
  const toggle = page.getByTestId('seo-highlight-links');
  const on = async () => {
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await overlay(id))?.boxes).toBe(7);
  };
  // Collapsing the sidebar turns it off and clears the page.
  await on();
  await page.getByTestId('seo-collapse').click();
  await expect.poll(async () => (await pageDom(id)).html).toBe(clean.html);
  await showPanel('links');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  // Leaving the panel that owns the toggle too.
  await on();
  await showPanel('overview');
  await expect.poll(async () => (await pageDom(id)).html).toBe(clean.html);
  await showPanel('links');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  // The page removes the overlay's host itself: the overlay stops and the toggle unpresses.
  await on();
  await run(id, "document.documentElement.lastElementChild.remove(); window.dispatchEvent(new Event('resize'))");
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  expect(await overlay(id)).toBeNull();
  expect((await pageDom(id)).html).toBe(clean.html);
});

test('highlight-external-only', async () => {
  const id = await audit(`${site.origin}/links`);
  await showPanel('links');
  const before = await pageDom(id);
  const toggle = page.getByTestId('seo-highlight-external');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  // The two links to other sites only (the nofollow one drawn as nofollow); none of the internal or other links.
  await expect.poll(async () => (await overlay(id))?.kinds).toEqual(['nofollow', 'ext']);
  expect((await overlay(id))!.mode).toBe('external');
  await expect(page.getByTestId('seo-highlight-links')).toHaveAttribute('aria-pressed', 'false');
  // Internal replaces it: the three same-site links.
  await page.getByTestId('seo-highlight-internal').click();
  await expect.poll(async () => (await overlay(id))?.kinds).toEqual(['int', 'int', 'int']);
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  // Off: the page's DOM is exactly as it was.
  await page.getByTestId('seo-highlight-internal').click();
  await expect.poll(async () => (await pageDom(id)).html).toBe(before.html);
  expect(await overlay(id)).toBeNull();
});

test('highlight-lazy-images', async () => {
  const id = await audit(`${site.origin}/images`);
  await showPanel('images');
  const before = await pageDom(id);
  const toggle = page.getByTestId('seo-highlight-lazy-images');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  // The lazy image at the top is the one to fix; the one far below is lazy as it should be; eager images are not drawn.
  await expect.poll(async () => (await overlay(id))?.kinds).toEqual([HIGHLIGHT_STYLES['lazy-first-viewport'].label, HIGHLIGHT_STYLES.lazy.label]);
  // Leaving the panel that owns it removes it.
  await showPanel('links');
  await expect.poll(async () => (await pageDom(id)).html).toBe(before.html);
  expect(await overlay(id)).toBeNull();
  await showPanel('images');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
});

test('highlight-headings-on-strict-csp-page', async () => {
  const id = await audit(`${site.origin}/csp`);
  // The page really is locked down: its own inline style attribute is refused.
  expect(await run(id, `(() => { const d = document.createElement('div'); d.setAttribute('style', 'position: absolute'); document.body.append(d); const p = getComputedStyle(d).position; d.remove(); return p; })()`)).toBe('static');
  const before = await pageDom(id);
  await showPanel('on-page');
  await page.getByTestId('seo-highlight-headings').click();
  await expect(page.getByTestId('seo-highlight-headings')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await overlay(id))?.boxes).toBe(3);
  const state = (await overlay(id))!;
  expect(state.kinds).toEqual(['H1', 'H2', 'H3']);
  // Its CSSOM styles apply under the page's CSP: positioned, outlined, labelled.
  expect(state.style).toMatchObject({ position: 'absolute', borderTopStyle: 'solid', borderTopColor: 'rgb(124, 58, 237)', labelColor: 'rgb(255, 255, 255)', labelFontSize: '10px' });
  // Snapped to device pixels, but there.
  expect(Number.parseFloat(state.style!['borderTopWidth']!)).toBeGreaterThan(0);
  expect(await run(id, 'getComputedStyle(document.documentElement.lastElementChild).position')).toBe('absolute');
  // Links on the same page too, then off: no residue.
  await showPanel('links');
  await page.getByTestId('seo-highlight-links').click();
  await expect.poll(async () => (await overlay(id))?.kinds).toEqual(['int', 'ext', 'nofollow']);
  await page.getByTestId('seo-highlight-links').click();
  await expect.poll(async () => (await pageDom(id)).html).toBe(before.html);
});

test('page-text-is-inert-in-new-panels', async () => {
  await audit(`${site.origin}/inert`);
  for (const panel of ['links', 'images', 'social'] as const) {
    await showPanel(panel);
    // Every row's actions (one open at a time) and every issue open: all the page text the panel can show.
    for (const row of await page.locator('[data-testid="seo-link-row"], [data-testid="seo-image-row"]').all()) {
      await row.locator('.links-open, .images-open').click();
      expect(await sidebarElements(), panel).toEqual({ img: 0, script: 0, a: 0, iframe: 0, style: 0 });
    }
    if (panel === 'links') await page.getByTestId('seo-links-section').locator('summary').first().click();
    for (const toggle of await page.getByTestId('seo-issue-toggle').all()) await toggle.click();
    expect(await sidebarElements(), panel).toEqual({ img: 0, script: 0, a: 0, iframe: 0, style: 0 });
  }
  await showPanel('links');
  // By site: the script URL has none, so it is in the last group.
  await expect(page.getByTestId('seo-link-text').last()).toHaveText('<img src=x onerror=top.__pwned=9> ‮link');
  // The last row opened above is open still: what the reader opened is kept while another panel is shown.
  await expect(page.getByTestId('seo-link-row').last()).toHaveAttribute('data-open', 'true');
  await expect(page.getByTestId('seo-link-detail').getByTestId('seo-open-url')).toBeDisabled();
  await expect(page.getByTestId('seo-link-row').first()).toContainText('target <script>');
  await showPanel('images');
  await expect(page.getByTestId('seo-image-alt')).toHaveText('<img src=x onerror=top.__pwned=11> ‮alt');
  await expect(page.getByTestId('seo-image-loading')).toHaveText('<b>');
  await showPanel('social');
  await expect(page.getByTestId('seo-social-card-title')).toHaveText('<img src=x onerror=top.__pwned=5> card');
  await expect(page.getByTestId('seo-social-twitter-card')).toHaveText('<b>bold</b>');
  // A javascript: image URL is text, with no way to open it.
  await expect(page.getByTestId('seo-social-warning-url')).toHaveText('javascript:top.__pwned=7');
  await expect(page.getByTestId('seo-social-warning').getByTestId('seo-open-url')).toBeDisabled();
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
});

test('context-menu-copy-seo-data', async () => {
  // Main's ready audit first: the menu offers Copy SEO Data only then.
  const id = await audit(`${site.origin}/links`);
  // No native menu in the test: record each one main pops up instead of showing it (put back after).
  await app.evaluate(({ Menu }) => {
    const record = globalThis as unknown as { __contextMenus: Electron.Menu[]; __popup?: typeof Menu.prototype.popup };
    record.__contextMenus = [];
    record.__popup ??= Menu.prototype.popup;
    Menu.prototype.popup = function (this: Electron.Menu) {
      record.__contextMenus.push(this);
    };
  });
  try {
    await app.evaluate(({ clipboard }) => clipboard.writeText('before'));
    await realClick(id, 'h1', 'right');
    await expect.poll(() => app.evaluate(() => (globalThis as unknown as { __contextMenus: Electron.Menu[] }).__contextMenus.length)).toBe(1);
    const shown = await app.evaluate(() => {
      const menu = (globalThis as unknown as { __contextMenus: Electron.Menu[] }).__contextMenus[0]!;
      const last = menu.items.at(-1)!;
      return {
        last: { id: last.id, label: last.label, separatorBefore: menu.items.at(-2)?.type === 'separator' },
        items: (last.submenu?.items ?? []).filter((item) => item.type !== 'separator').map((item) => ({ id: item.id, label: item.label, enabled: item.enabled })),
      };
    });
    // The menu's last group: the submenu of values, then the CSVs; what the audit lacks is shown disabled.
    expect(shown.last).toEqual({ id: 'context-copy-seo', label: CONTEXT_MENU_LABELS['copy-seo'], separatorBefore: true });
    const item = (id: string) => shown.items.find((i) => i.id === id);
    expect(shown.items.map((i) => i.id)).toEqual([...CONTEXT_MENU_COPY_SEO_VALUES.map((key) => `context-copy-seo-${key}`), ...SEO_EXPORT_KINDS.map((kind) => `context-copy-seo-csv-${kind}`)]);
    expect(item('context-copy-seo-title')).toEqual({ id: 'context-copy-seo-title', label: CONTEXT_MENU_COPY_SEO_LABELS.title, enabled: true });
    expect(item('context-copy-seo-h1')?.enabled).toBe(true);
    expect(item('context-copy-seo-meta-description')?.enabled).toBe(false);
    expect(item('context-copy-seo-csv-headings')?.enabled).toBe(true);
    // The page has no images: that CSV is shown disabled.
    expect(item('context-copy-seo-csv-images')).toEqual({ id: 'context-copy-seo-csv-images', label: CONTEXT_MENU_COPY_SEO_LABELS.images, enabled: false });

    const pick = (itemId: string) =>
      app.evaluate((_electron, itemId) => {
        const picked = (globalThis as unknown as { __contextMenus: Electron.Menu[] }).__contextMenus[0]!.getMenuItemById(itemId);
        if (!picked) throw new Error(`no context menu item ${itemId}`);
        picked.click();
      }, itemId);
    const clipboardText = () => app.evaluate(({ clipboard }) => clipboard.readText());
    // Picking a value: main writes it from its own audit.
    await pick('context-copy-seo-title');
    await expect.poll(clipboardText).toBe('Links on a page about tea and coffee');
    await pick('context-copy-seo-h1');
    await expect.poll(clipboardText).toBe('Links');
    // The headings CSV, in document order.
    await pick('context-copy-seo-csv-headings');
    await expect.poll(async () => (await clipboardText()).split('\r\n')).toEqual([HEADINGS_CSV_COLUMNS.join(','), '1,Links,1', '2,Section,2', '3,Subsection,3', '']);
  } finally {
    await app.evaluate(({ Menu }) => {
      const record = globalThis as unknown as { __popup?: typeof Menu.prototype.popup };
      if (record.__popup) Menu.prototype.popup = record.__popup;
    });
  }
});

// specs/margin.feature.md, Overview and Images
async function missingAltFinding() {
  // A fresh address prevents the previous case's ready audit from satisfying the wait during reload.
  const id = await audit(`${site.origin}/images?case=${test.info().title}`);
  await showPanel('overview');
  const all = page.getByTestId('seo-show-all');
  if (await all.isVisible()) await all.click();
  const finding = page.locator('[data-rule-id="images-missing-alt"]');
  const toggle = finding.getByTestId('seo-issue-toggle');
  // Opened by hand: the finding that starts open outlines nothing on the page.
  if ((await toggle.getAttribute('aria-expanded')) === 'true') await toggle.click();
  await toggle.click();
  return { id, finding, toggle };
}

test('margin-inspects-and-returns', async () => {
  await showPanel('images');
  const pin = page.getByTestId('seo-pin');
  await pin.click();
  await expect(pin).toHaveAttribute('aria-pressed', 'false');
  const { finding, toggle } = await missingAltFinding();
  await expect(toggle).toHaveAccessibleName(/warning/i);
  await expect(finding.getByTestId('finding-source')).toHaveText('no-alt.png');
  await finding.getByRole('button', { name: 'Copy image URL' }).click();
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(`${site.origin}/img/no-alt.png`);
  const inspect = finding.getByRole('button', { name: 'Inspect image', exact: true });
  await inspect.scrollIntoViewIfNeeded();
  const scroll = () => page.locator('.seo-body').evaluate(el => el.scrollTop);
  const before = await scroll();
  await inspect.click();
  await expect(page.locator('[data-filter="missing-alt"]')).toHaveAttribute('aria-pressed', 'true');
  const image = page.getByTestId('seo-image-row');
  await expect(image).toHaveCount(1);
  await expect(image.locator('.images-open')).toBeFocused();
  await expect(image).toHaveAttribute('data-open', 'true');
  await expect(image).toContainText('no-alt.png');
  await pin.click();
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Back to findings' }).click();
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect.poll(scroll).toBe(before);
  await showPanel('images');
  await expect(page.locator('[data-filter="all"]')).toHaveAttribute('aria-pressed', 'true');
});

test('margin-highlights-only-the-audited-image', async () => {
  const { id, finding, toggle } = await missingAltFinding();
  await expect.poll(async () => (await overlay(id))?.kinds).toEqual(['Missing alt']);
  await run(id, 'window.scrollTo(0, 1800)');
  await expect.poll(() => run(id, 'window.scrollY')).toBe(1800);
  await finding.getByRole('button', { name: 'Show on page' }).click();
  await expect.poll(() => run(id, 'window.scrollY')).toBeLessThan(400);
  await toggle.click();
  await expect.poll(() => overlay(id)).toBeNull();
  await run(id, 'document.querySelector("img:not([alt])").alt = ""');
  await toggle.click();
  await expect(finding).toContainText('Check the page again');
  expect(await overlay(id)).toBeNull();
});

// specs/margin.feature.md, Workspace
// specs/margin.feature.md — Relief selection
test('relief-finding-and-command', async () => {
  const { finding } = await missingAltFinding();
  // The open finding is one card; its head draws no face of its own.
  await expect(finding).not.toHaveCSS('box-shadow', 'none');
  // specs/seo-sheet-workflows.feature.md (Reading controls at compact widths)
  const quick = page.getByRole('button', { name: 'Quick open' });
  await expect(quick).toHaveAccessibleName(process.platform === 'darwin' ? '⌘K Quick open' : 'Ctrl+K Quick open');
  await quick.click();
  await page.getByTestId('command-palette-input').fill('settings');
  const active = page.locator(".palette-option[data-active='true']");
  await expect(active).toHaveAttribute('data-action', 'settings.open');
  await expect(active).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(active).not.toHaveCSS('box-shadow', 'none');
  await expect(active.locator('.palette-hit').first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.keyboard.press('Escape');
});

test('margin-opens-the-palette-locally', async () => {
  await audit(`${site.origin}/images`);
  await showPanel('overview');
  const quick = page.getByRole('button', { name: 'Quick open' });
  await quick.click();
  await expect(page.getByTestId('command-palette-input')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(quick).toBeFocused();
});

test('margin-lends-room-to-agent', async () => {
  const { toggle } = await missingAltFinding();
  try {
    await page.setViewportSize({ width: 1024, height: 720 });
    await page.getByTestId('agent-toggle').click();
    await expect(page.getByTestId('seo-rail')).toBeVisible();
    await expect(page.getByTestId('seo-panel')).toBeHidden();
    await page.getByTestId('agent-collapse').click();
    await expect(page.getByTestId('seo-panel')).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.disableDeviceEmulation());
  }
});

test('margin-rechecks-on-return', async () => {
  const { id, finding } = await missingAltFinding();
  await finding.getByRole('button', { name: 'Inspect image', exact: true }).click();
  await expect.poll(() => overlay(id)).toBeNull();
  const lazy = page.getByTestId('seo-highlight-lazy-images');
  await lazy.click();
  await expect(lazy).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Back to findings' }).click();
  await expect.poll(async () => (await overlay(id))?.kinds).toEqual(['Missing alt']);
  await run(id, 'document.querySelector("img:not([alt])").alt = "Description"');
  await expect.poll(() => overlay(id)).toBeNull();
  await expect(finding).toContainText('Check the page again');
});

test('margin-prioritises-findings without moving the Page Card', async () => {
  // specs/margin.feature.md, Overview and Images. The detail may ease into place while the
  // native view stays at its final size, and reduced motion still exposes the same evidence.
  await audit(`${site.origin}/images?case=motion`);
  await showPanel('overview');
  const row = page.getByTestId('seo-issue').first();
  const head = row.getByTestId('seo-issue-toggle');
  const body = row.getByTestId('seo-issue-details');
  const card = page.locator('.page-area');
  const before = await card.boundingBox();
  // The worst finding starts open: close it, to watch it open.
  await expect(head).toHaveAttribute('aria-expanded', 'true');
  await head.click();
  try {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await head.click();
    await expect(body).toHaveCSS('animation-duration', '0.12s');
    expect(await card.boundingBox()).toEqual(before);
    await head.click();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await head.click();
    await expect(body).toHaveCSS('animation-name', 'none');
    await expect(body.getByTestId('seo-issue-fix')).toBeVisible();
    expect(await card.boundingBox()).toEqual(before);
  } finally {
    await page.emulateMedia({ reducedMotion: null });
  }
});

// specs/desktop-performance.feature.md (long-list-entry)
test('long-list-entry keeps large results still and the SEO Sheet entrance intact', async () => {
  const body = page.locator('.seo-body');
  try {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await audit(`${site.origin}/many-links`);
    await showPanel('links');
    await expect(page.getByTestId('seo-link-row')).toHaveCount(SNAPSHOT_LIMITS.maxLinks);
    await expect(body).toHaveCSS('animation-name', 'none');
    await expect(page.getByTestId('seo-panel')).toHaveCSS('animation-name', 'seo-panel-in');
    const search = page.getByTestId('seo-links-search');
    await search.fill('/m/999');
    await expect(page.getByTestId('seo-link-row')).toHaveCount(1);
    await expect(search).toBeFocused();
    await expect(body).toHaveCSS('animation-name', 'none');
    await audit(`${site.origin}/many-images`);
    await showPanel('images');
    await expect(body).toHaveCSS('animation-name', 'none');
    await audit(`${site.origin}/links`);
    await showPanel('links');
    await expect(body).toHaveCSS('animation-name', 'sheet-in');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(body).toHaveCSS('animation-name', 'none');
  } finally {
    await page.emulateMedia({ reducedMotion: null });
  }
});

// specs/seo-panels.feature.md (Working through many links), specs/desktop-performance.feature.md
test('links-skip-to-tools, long-panels-keep-their-edges and restore-link-labels', async () => {
  await audit(`${site.origin}/many-links`);
  await railItem('links').click();
  const rows = page.getByTestId('seo-link-row');
  await expect(rows).toHaveCount(SNAPSHOT_LIMITS.maxLinks);
  const search = page.getByTestId('seo-links-search');
  await search.fill('/m/999');
  await expect(rows).toHaveCount(1);
  await search.fill('');
  await expect(rows).toHaveCount(SNAPSHOT_LIMITS.maxLinks);
  await expect(search).toBeFocused();
  const labels = rows.locator('.links-status');
  await expect(labels).toHaveCount(SNAPSHOT_LIMITS.maxLinks * 2);
  const names = await accessibleTree(page, '.links-table');
  expect(names('button').filter(Boolean).length).toBe(SNAPSHOT_LIMITS.maxLinks);
  expect(names('cell').filter(Boolean).length).toBe(SNAPSHOT_LIMITS.maxLinks * 3);
  expect(await labels.evaluateAll((items) => items.every((item) =>
    item.matches('td[data-status-mark]') && item.childElementCount === 0 && item.textContent!.trim() !== '' &&
    getComputedStyle(item, '::before').content === '"" / ""',
  ))).toBe(true);
  await page.getByTestId('seo-links-rel').press('Tab');
  const jump = page.getByTestId('seo-links-jump');
  await expect(jump).toBeFocused();
  await jump.press('Enter');
  const highlight = page.locator('.links-foot summary');
  await expect(highlight).toBeFocused();
  await expect(highlight).toBeInViewport();
  await expect(page.getByTestId('seo-link-checks')).toHaveAttribute('data-status', 'idle');
  await page.getByTestId('seo-links-back').click();
  await expect(search).toBeFocused();
  await expect(search).toBeInViewport();
  const last = rows.last().getByRole('button');
  await last.press('Enter');
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport();
  await expect(page.getByTestId('seo-link-url')).toContainText('/m/999');
  const body = page.locator('.seo-body');
  await expect(body).toHaveCSS('contain', 'strict');
  // specs/desktop-performance.feature.md — long-list-repaint
  await expect(body).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)', { timeout: 1000 });
  const width = () => body.evaluate((el) => getComputedStyle(el).getPropertyValue('--pane-width').trim());
  const initial = await width();
  const separator = page.getByTestId('seo-resize');
  const before = await separator.getAttribute('aria-valuenow');
  try {
    await separator.press('ArrowRight');
    await expect(separator).not.toHaveAttribute('aria-valuenow', before!);
    const live = await separator.getAttribute('aria-valuenow');
    expect(await page.getByTestId('seo-panel').evaluate((el) => getComputedStyle(el).getPropertyValue('--pane-width').trim())).toBe(live + 'px');
    expect(await width()).toBe(initial);
  } finally {
    await separator.press('ArrowLeft');
  }
  expect(await body.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

// specs/desktop-performance.feature.md — link-filter-style-scope
test('link-filter-style-scope leaves already excluded rows alone when typing', async () => {
  await audit(`${site.origin}/many-links`);
  await showPanel('links');
  const search = page.getByTestId('seo-links-search');
  const rows = page.getByTestId('seo-link-row');
  await expect(rows).toHaveCount(SNAPSHOT_LIMITS.maxLinks);
  await expect(rows.first().getByTestId('seo-link-status')).toHaveText('Not checked');
  await search.fill('/m/1');
  await expect(rows).toHaveCount(111);
  await expect(rows.first()).toBeVisible();

  // Chromium may record several reasons for the same element. Count it once.
  const affected = new Set<number>();
  const cdp = await page.context().newCDPSession(page);
  const finished = new Promise<void>((resolve) => cdp.once('Tracing.tracingComplete', () => resolve()));
  cdp.on('Tracing.dataCollected', ({ value }) => {
    for (const event of value) {
      if (event.name !== 'StyleRecalcInvalidationTracking') continue;
      // Playwright types the fields of every event as strings. Chromium
      // includes a nested object for style invalidations.
      const { data } = event.args as unknown as { data?: { nodeName?: string; nodeId?: number } };
      if (data?.nodeName?.includes('links-row') && typeof data.nodeId === 'number') affected.add(data.nodeId);
    }
  });
  try {
    await cdp.send('Tracing.start', {
      categories: 'devtools.timeline,disabled-by-default-devtools.timeline.invalidationTracking',
      transferMode: 'ReportEvents',
    });
    await page.keyboard.press('9');
    await expect(rows).toHaveCount(11);
    await expect(search).toBeFocused();
    await cdp.send('Tracing.end');
    await finished;
    expect(affected.size).toBeGreaterThan(0);
    expect(affected.size).toBeLessThanOrEqual(111);
  } finally {
    await cdp.detach();
  }
});

// specs/desktop-performance.feature.md (reuse-filtered-link-rows, link-button-text)
test('reuse-filtered-link-rows and link-button-text expose only matching results', async () => {
  await audit(`${site.origin}/many-links`);
  await showPanel('links');
  const search = page.getByTestId('seo-links-search');
  const rows = page.getByTestId('seo-link-row');
  const table = page.getByRole('table', { name: 'Links', exact: true });
  const reset = page.getByRole('button', { name: 'Clear filters' });
  await expect(rows).toHaveCount(SNAPSHOT_LIMITS.maxLinks);
  const original = await table.evaluateHandle((el) => [...el.querySelectorAll('tbody button, tbody td')]);
  try {
    await search.fill('/m/999');
    await expect(rows).toHaveCount(1);
    await expect(page.getByTestId('seo-link-site')).toHaveText(`${new URL(site.origin).host} · 1 internal link`);
    await expect(search).toBeFocused();
    const check = async () => {
      const names = await accessibleTree(page, '.links-table');
      expect(names('button')).toEqual(['m999 /m/999']);
      expect(names('cell')).toEqual(['m999 /m/999', 'OK', 'Not checked']);
      expect(await table.evaluate((el) => el.scrollHeight)).toBeLessThan(250);
    };
    await check();
    const label = await accessibleTree(page, '.links-row:not([inert]) .links-open');
    expect(label('button')).toEqual(['m999 /m/999']);
    expect(label('StaticText')).toEqual(['m999', '/m/999']);
    expect(label('generic')).toHaveLength(0);
    const separator = page.getByTestId('seo-resize');
    await separator.hover();
    await page.mouse.down();
    try {
      await expect(rows.first()).toHaveCSS('content-visibility', 'visible');
      await check();
    } finally {
      await page.mouse.up();
    }
    await reset.press('Tab');
    const only = rows.getByRole('button');
    await expect(only).toBeFocused();
    await only.press('Tab');
    await expect(page.locator('.links-foot summary')).toBeFocused();
    await search.fill('no such link');
    await expect(rows).toHaveCount(0);
    await expect(table).toBeHidden();
    const empty = await accessibleTree(page, '.seo-links');
    expect(empty('cell')).toHaveLength(0);
    await reset.press('Tab');
    await expect(page.locator('.links-foot summary')).toBeFocused();
    await reset.click();
    await expect(search).toBeFocused();
    await expect(rows).toHaveCount(SNAPSHOT_LIMITS.maxLinks);
    const named = await accessibleTree(page, '.links-table');
    expect(named('button')).toEqual(Array.from({ length: SNAPSHOT_LIMITS.maxLinks }, (_, i) => `m${i} /m/${i}`));
    expect(named('cell')).toEqual(named('button').flatMap((name) => [name, 'OK', 'Not checked']));
    expect(await table.evaluate((el, previous) => {
      const current = el.querySelectorAll('tbody button, tbody td');
      return previous.length === current.length && previous.every((item, i) => item === current[i]);
    }, original)).toBe(true);
  } finally {
    await original.dispose();
  }
});

// specs/desktop-performance.feature.md (link-table-first-layout, shared-table-check, shared-check-zoom, single-box-table-check, table-status-text)
test('link-table-first-layout and shared-table-check with a single-box-table-check and table-status-text', async () => {
  await audit(`${site.origin}/mixed-links`);
  await showPanel('links');
  const row = page.getByTestId('seo-link-row').last();
  const edge = page.getByTestId('seo-resize');
  const initial = await edge.getAttribute('aria-valuenow');
  await expect(page.locator('.seo-body')).toHaveCSS('scrollbar-gutter', 'stable');
  const aligned = () => row.evaluate((tr) => {
    const headers = tr.closest('table')!.querySelectorAll('thead th');
    return [...tr.children].every((child, i) => {
      const box = child.getBoundingClientRect();
      const head = headers[i]!.getBoundingClientRect();
      return Math.abs(box.x - head.x) < 1 && Math.abs(box.width - head.width) < 1 && child.scrollWidth <= child.clientWidth + 1;
    });
  });
  expect(await aligned()).toBe(true);
  const markup = row.getByTestId('seo-link-markup');
  await checkTableMarkSpacing(markup, true);
  await expect(markup).toHaveAccessibleName('OK');
  try {
    await edge.press('Home');
    await expect(edge).toHaveAttribute('aria-valuenow', (await edge.getAttribute('aria-valuemin'))!);
    expect(await aligned()).toBe(true);
    await expect(row.getByRole('button')).toHaveAccessibleName('Other 99 /no/99');
    await page.emulateMedia({ forcedColors: 'active' });
    const check = await markup.evaluate(async (el) => {
      const style = getComputedStyle(el, '::before');
      const src = /^url\("(.+)"\)$/.exec(style.maskImage)?.[1];
      if (!src) return null;
      const image = new Image();
      image.src = src;
      await image.decode();
      const space = parseFloat(style.height) + parseFloat(style.marginTop) + parseFloat(style.marginBottom);
      return [new URL(src).protocol, style.forcedColorAdjust, style.width, style.height, style.backgroundColor, style.maskRepeat, style.maskSize, style.maskPosition, space, style.content, getComputedStyle(el).forcedColorAdjust];
    });
    expect(check).toEqual(['app:', 'none', '10px', '10px', expect.stringMatching(/^rgb\(/), 'no-repeat', 'contain', '50% 50%', 8, '"" / ""', 'auto']);
    // The button's hit area extends over the status cells.
    await row.scrollIntoViewIfNeeded();
    const cell = (await row.getByTestId('seo-link-markup').boundingBox())!;
    await page.mouse.click(cell.x + cell.width / 2, cell.y + cell.height / 2);
    await expect(page.getByTestId('seo-link-url')).toHaveText('https://example.net/no/99');
  } finally {
    await page.emulateMedia({ forcedColors: null });
    const delta = Number(initial) - Number(await edge.getAttribute('aria-valuenow'));
    const box = (await edge.boundingBox())!;
    await edge.hover();
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + delta, box.y + box.height / 2);
    await page.mouse.up();
    await expect(edge).toHaveAttribute('aria-valuenow', initial!);
  }
});

// specs/desktop-performance.feature.md (clipped-table-names, link-button-text)
test('clipped-table-names keep long anchor text and paths readable', async () => {
  await audit(`${site.origin}/long-link`);
  await showPanel('links');
  const row = page.getByTestId('seo-link-row');
  const name = `Begin ${'important '.repeat(16)}end`;
  const path = `/${'path-'.repeat(36)}end`;
  const button = row.getByRole('button');
  await expect(button).toHaveAccessibleName(`${name} ${path} target _blank`);
  const contents = await accessibleTree(page, '.links-open');
  expect(contents('StaticText')).toEqual([name, path, 'target _blank']);
  expect.soft(contents('generic')).toHaveLength(0);
  for (const id of ['seo-link-text', 'seo-link-href']) {
    const label = row.getByTestId(id);
    await expect(label).toHaveAttribute('dir', 'auto');
    await expect(label).toHaveAttribute('title', /end/);
    expect(await label.evaluate((el) => {
      el.scrollLeft = 50;
      return [el.scrollWidth > el.clientWidth, getComputedStyle(el).textOverflow, el.scrollLeft];
    })).toEqual([true, 'ellipsis', 0]);
  }
  // The full-row hit area must let the native tooltip see the hovered text.
  const labels = button.locator('bdi');
  await expect(labels).toHaveCount(3);
  for (const label of await labels.all()) {
    const rect = (await label.boundingBox())!;
    const point = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    await page.mouse.move(point.x, point.y);
    await expect.poll(() => label.evaluate((el, p) => document.elementFromPoint(p.x, p.y) === el, point)).toBe(true);
  }
  await labels.last().click();
  await expect(button).toBeFocused();
  await expect(page.getByTestId('seo-link-url')).toHaveText(`${site.origin}${path}`);
  await button.press('Enter');
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(button).toBeFocused();
});

// specs/desktop-performance.feature.md (filtered-link-sites, one-visible-link-detail)
test('filtered-link-sites', async () => {
  await audit(`${site.origin}/mixed-links`);
  await showPanel('links');
  const rows = page.getByTestId('seo-link-row');
  await expect(rows).toHaveCount(104);
  const first = await rows.first().getByRole('button').elementHandle();
  await rows.first().getByRole('button').click();
  await expect(page.getByTestId('seo-link-detail')).toBeVisible();
  const search = page.getByTestId('seo-links-search');
  await search.fill('match');
  await expect(rows).toHaveCount(3);
  await expect(page.getByTestId('seo-link-detail')).toHaveCount(0);
  await expect(page.getByTestId('seo-link-site')).toHaveText(['example.org · 2 external links', `${new URL(site.origin).host} · 1 internal link`]);
  const names = await accessibleTree(page, '.links-table');
  expect(names('button')).toEqual(['First match /post', 'Last match /final', 'Second match /next']);
  expect(names('row')).toHaveLength(6); // column headings, two sites, three results
  await expect(page.locator('.links-table tbody:not([inert])')).toHaveCount(2);
  expect(await rows.evaluateAll((items) => items.map((row) => getComputedStyle(row).borderTopWidth))).toEqual(['0px', '1px', '0px']);
  expect(await first.evaluate((button) => {
    button.focus();
    return button.isConnected && !!button.closest('[inert]');
  })).toBe(true);
  await first.dispose();
  await expect(search).toBeFocused();
  await page.getByTestId('seo-links-copy-csv').click();
  await expect(page.getByTestId('seo-links-flash')).toHaveText('Copied 3 links as CSV');
  const csv = await app.evaluate(({ clipboard }) => clipboard.readText());
  expect(csv.trim().split('\r\n').slice(1).map((line) => line.split(',')[0])).toEqual(['https://example.org/post', `${site.origin}/next`, 'https://example.org/final']);
  await showPanel('overview');
  await showPanel('links');
  await expect(search).toHaveValue('match');
  await expect(page.locator('.links-row')).toHaveCount(3);
  await search.fill('');
  await expect(rows).toHaveCount(104);
  await expect(page.getByTestId('seo-link-detail')).toHaveCount(0);
  await expect(rows.first().getByRole('button')).toHaveAccessibleName('Start /start');
});

async function resizeAtMiddle(rows: Locator): Promise<void> {
  const middle = rows.nth(Math.floor(await rows.count() / 2));
  await middle.evaluate((row) => row.scrollIntoView({ block: 'center' }));
  await expect(middle).toBeInViewport({ ratio: 1 });
  const height = () => page.locator('.seo-body').evaluate((body) => body.scrollHeight);
  await expect(rows.first()).toHaveCSS('content-visibility', 'visible');
  const edge = page.getByTestId('seo-resize');
  await edge.hover();
  const box = (await edge.boundingBox())!;
  const y = (await middle.boundingBox())!.y;
  const x = box.x + box.width / 2;
  const start = await height();
  try {
    await page.mouse.down();
    await expect(rows.first()).toHaveCSS('content-visibility', 'auto');
    expect(await height()).toBe(start);
    expect(Math.abs((await middle.boundingBox())!.y - y)).toBeLessThanOrEqual(1);
    await page.mouse.move(x + 72, box.y + box.height / 2, { steps: 8 });
    expect(Math.abs((await middle.boundingBox())!.y - y)).toBeLessThanOrEqual(1);
    await page.mouse.move(x, box.y + box.height / 2, { steps: 8 });
  } finally {
    await page.mouse.up();
  }
  await expect(rows.first()).toHaveCSS('content-visibility', 'visible');
  expect(Math.abs((await middle.boundingBox())!.y - y)).toBeLessThanOrEqual(1);
}

// specs/desktop-performance.feature.md (distant-rows)
test('distant-rows keep the middle link in place through a drag', async () => {
  await audit(`${site.origin}/many-links`);
  await showPanel('links');
  const rows = page.getByTestId('seo-link-row');
  await expect(rows).toHaveCount(SNAPSHOT_LIMITS.maxLinks);
  await resizeAtMiddle(rows);
  const names = await accessibleTree(page, '.links-table');
  expect(names('button').filter(Boolean).length).toBe(SNAPSHOT_LIMITS.maxLinks);
});

// specs/desktop-performance.feature.md (distant-rows)
test('distant-rows keep image controls available by name', async () => {
  await audit(`${site.origin}/many-images`);
  await showPanel('images');
  await page.getByTestId('seo-images-show-all').press('Enter');
  const rows = page.getByTestId('seo-image-row');
  await expect(rows).toHaveCount(100);
  await rows.first().locator('.images-open').press('Enter');
  expect((await rows.first().boundingBox())!.height).toBeGreaterThan(150);
  await resizeAtMiddle(rows);
  const names = await accessibleTree(page, '.images-list');
  expect(names('button').filter(Boolean).length).toBe(await page.locator('.images-list button').count());
});

test('links-clear-filters', async () => {
  await audit(`${site.origin}/links`);
  await showPanel('links');
  // specs/desktop-performance.feature.md (long-panels-keep-their-edges)
  expect(await page.locator('.seo-body').evaluate((body) => getComputedStyle(body).contain)).toBe('none');
  const search = page.getByTestId('seo-links-search');
  const reset = page.getByRole('button', { name: 'Clear filters' });
  await expect(reset).toHaveCount(0);
  await page.locator('[data-testid="seo-links-type"][data-type="external"]').click();
  await page.getByTestId('seo-links-rel').selectOption('sponsored');
  await search.fill('no links like this');
  await expect(page.getByTestId('seo-link-row')).toHaveCount(0);
  await expect(reset).toBeVisible();
  await reset.click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await expect(page.getByTestId('seo-links-rel')).toHaveValue('all');
  await expect(page.getByTestId('seo-link-row')).toHaveCount(7);
  await expect(reset).toHaveCount(0);
});
