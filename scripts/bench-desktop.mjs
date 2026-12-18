// Manual benchmark for specs/desktop-performance.feature.md. Run from the root after pnpm build.
// Copy this same file to scripts/ on both revisions. All traffic is local, each launch has a new profile.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve('apps/desktop');
const require = createRequire(join(root, 'package.json'));
const { _electron } = require('@playwright/test');
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const paragraph = 'Technical search engine optimization requires consistent canonical signals, structured data validation, fast server response times, and clean internal linking architecture. ';
const graph = JSON.stringify({
  '@context': 'https://schema.org',
  '@graph': Array.from({ length: 60 }, (_, i) => ({ '@type': 'Article', headline: 'Article ' + i, url: 'https://example.com/' + i })),
});
const robots = 'User-agent: *\n' + Array.from({ length: 3000 }, (_, i) => 'Disallow: /private/section-' + i + '/item-*.json').join('\n');
const body = Array.from({ length: 200 }, (_, i) =>
  `<section><h2>Topic ${i}</h2><p>${paragraph.repeat(2)}</p><a href="/topic-${i}">Link ${i}</a>
  <a href="https://external.example.org/doc-${i}" rel="nofollow">External ${i}</a>
  <img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" alt="Diagram ${i}" width="64" height="64"></section>`,
).join('\n');
const html = `<!doctype html><html lang="en"><title>Heavy SEO benchmark page</title>
<script type="application/ld+json">${graph}</script><main><h1>Heavy SEO benchmark</h1>${body}</main></html>`;

async function desktop(url) {
  const profile = mkdtempSync(join(tmpdir(), 'frost-bench-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(ELECTRON_RUN_AS_NODE|FROST_)/.test(key)));
  let app;
  try {
    const start = performance.now();
    app = await _electron.launch({ args: [root, '--user-data-dir=' + profile], cwd: root, env });
    const page = await app.firstWindow();
    page.setDefaultTimeout(15000);
    const address = page.getByTestId('address');
    await address.waitFor();
    const launch = performance.now() - start;
    const panel = (id) => page.locator(`[data-testid="seo-rail-item"][data-panel="${id}"]`);
    if (!(await page.getByTestId('seo-panel').isVisible())) await panel('overview').click();
    await address.fill(url);
    const nav = performance.now();
    await address.press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-testid="seo-score"]')?.getBoundingClientRect().height > 0);
    const score = performance.now() - nav;
    const cycle = performance.now();
    for (const id of ['links', 'images', 'schema', 'content', 'overview']) {
      await panel(id).click();
      await page.locator(`[data-testid="seo-panel"][data-panel="${id}"]`).waitFor();
    }
    const panels = performance.now() - cycle;
    const journey = performance.now() - start;
    await panel('links').click();
    const rows = page.getByTestId('seo-link-row');
    await rows.first().waitFor();
    assert.equal(await rows.count(), 400);
    // Synchronous click through React commit, excluding frame scheduling and Playwright transport.
    const toggle = await rows.first().evaluate(async (row) => {
      const button = row.querySelector('button');
      const times = [];
      for (let i = 0; i < 20; i++) {
        const t = performance.now();
        button.click();
        await Promise.resolve();
        if (button.getAttribute('aria-expanded') !== String(i % 2 === 0)) throw Error('Row did not toggle');
        times.push(performance.now() - t);
      }
      return times.reduce((a, b) => a + b, 0);
    });
    if (process.env.BENCH_SCREENSHOT) await page.screenshot({ path: process.env.BENCH_SCREENSHOT });
    return { launch, score, panels, journey, toggle };
  } finally {
    await app?.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

async function components() {
  const { createServer } = require('vite');
  const vite = await createServer({ root, configFile: join(root, 'vitest.config.ts'), server: { middlewareMode: true, watch: null }, optimizeDeps: { noDiscovery: true } });
  try {
    const load = (file) => vite.ssrLoadModule(resolve(file));
    const { runAudit, crawlAudit, copyValueOf } = await load('packages/seo-core/src/index.ts');
    const { cleanSnapshot, jsonLd, okRobots } = await load('packages/seo-core/src/__tests__/fixtures.ts');
    const { compositeOver } = await load('apps/desktop/src/main/screenshots/composite.ts');
    const page = cleanSnapshot();
    const context = { response: page.response, robots: okRobots(robots) };
    const fixture = { ...page, ...context, visibleText: { text: paragraph.repeat(400), truncated: false }, jsonLd: Array.from({ length: 8 }, () => jsonLd(graph)), jsonLdTotal: 8 };
    const audit = runAudit(fixture);
    function time(fn) {
      for (let i = 0; i < 3; i++) fn();
      return median(Array.from({ length: 11 }, () => {
        const start = performance.now();
        fn();
        return performance.now() - start;
      }));
    }
    const bitmap = () => ({ width: 1920, height: 1080, bitmap: Buffer.alloc(1920 * 1080 * 4) });
    const base = bitmap();
    const overlay = bitmap();
    overlay.bitmap.fill(255, 1920 * 100 * 4, 1920 * 900 * 4);
    overlay.bitmap.fill(128, 1920 * 900 * 4, 1920 * 940 * 4);
    return {
      audit: time(() => assert.ok(runAudit(structuredClone(fixture)).content.words > 5000)),
      crawl50: time(() => {
        for (let i = 0; i < 50; i++) {
          const result = crawlAudit({ ...page, url: page.url + i }, structuredClone(context));
          assert.ok(Number.isFinite(result.score));
        }
      }),
      copy20: time(() => {
        for (let i = 0; i < 20; i++) assert.ok(copyValueOf(audit, 'all-schema-json').length > 30000);
      }),
      screenshot: time(() => assert.ok(compositeOver(base, overlay))),
    };
  } finally {
    await vite.close();
  }
}

const server = createServer((req, res) => {
  const isRobots = req.url === '/robots.txt';
  res.setHeader('Content-Type', isRobots ? 'text/plain' : 'text/html');
  res.end(isRobots ? robots : html);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const runs = [];
try {
  for (let i = 0; i < 7; i++) runs.push(await desktop(`http://127.0.0.1:${server.address().port}/heavy`));
} finally {
  server.close();
}
const main = statSync(join(root, '.vite/build/main.cjs')).size;
const renderer = join(root, '.vite/renderer/main_window');
const sources = readFileSync(join(renderer, 'index.html'), 'utf8').matchAll(/(?:src|href)="([^"]+\.js)"/g);
const js = [...new Set([...sources].map((match) => match[1]))].reduce((n, asset) => n + statSync(join(renderer, asset)).size, 0);
const medians = Object.fromEntries(Object.keys(runs[0]).map((key) => [key, median(runs.map((r) => r[key]))]));
console.log(JSON.stringify({ bytes: { main, js }, medians, components: await components(), runs }, null, 2));
