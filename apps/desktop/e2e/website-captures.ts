// Acceptance: specs/website.feature.md (app-captures)
//
// Photographs the real app for the homepage preview: the whole window, the tab's page included, on a
// sample architecture site served from this machine. Everything shown is what frost made of that page,
// except the agent's reply (the scripted model of agent.e2e.ts) and the result pages rankings read
// (synthetic, as rankings.e2e.ts). Nothing leaves the machine. Run it as website/README.md says: on a
// virtual display, as the window must be the screen's only content.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { createServer as createHttpsServer } from 'node:https';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { AGENT_E2E_SCRIPT_SWITCH } from '@app/specs/agent-session.spec';
import { BROWSE_PARTITION } from '@app/specs/browser.spec';
import { E2E_PUBLIC_HOSTS_SWITCH } from '@app/specs/fetcher.spec';
import { AUDIT_DEBOUNCE_MS, EXTRACT_TIMEOUT_MS } from '@app/specs/seo-limits.spec';
import { SERP_E2E_PACK_KEY_SWITCH, SERP_E2E_PACK_URL_SWITCH } from '@app/specs/serp-selector-pack.spec';
import { APP_DIR, closeApp, launchApp, removeDir } from './harness';
import { chromeHelpers } from './helpers';
import { renderHelpers } from './render-helpers';
import { PACK_PATH, PACK_VERSION, SEARCH_HOST, engineAnswer, signedTestPack } from './serp-fixtures';
import { selfSignedCertificate } from './tls';

const WEBSITE = path.resolve(APP_DIR, '../../website');
const OUT = process.env['WEBSITE_CAPTURES'] ?? path.join(APP_DIR, 'test-results/website-captures');
/** The window (CSS px), photographed at twice its size. */
const WINDOW = { width: 1280, height: 800 } as const;
const SCALE = 2;
const DAY = 86_400_000;
const AUDIT_WAIT = AUDIT_DEBOUNCE_MS + EXTRACT_TIMEOUT_MS + 15_000;

const HOST = 'forma.studio';
const HOME = `https://${HOST}/`;
const PHOTO = readFileSync(path.join(APP_DIR, 'e2e/assets/forest-house.webp'));
const FONT = readFileSync(path.join(WEBSITE, 'node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2'));

/** The sample site's homepage. `version` 1 is last week's; the second adds a section and renames the page. */
const homePage = (version: 1 | 2) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>${version === 1 ? 'Forma — Home' : 'Forma — Forest homes and modern architecture'}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="canonical" href="${HOME}"><link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Crect width='16' height='16' rx='4' fill='%23efeae1'/%3E%3Cpath d='M5 12V4h6v2H7v1.5h3.4v2H7V12z' fill='%23222'/%3E%3C/svg%3E">
<meta property="og:title" content="Forma"><meta property="og:type" content="website"><meta property="og:url" content="${HOME}">
<meta property="og:image" content="${HOME}forest-house.webp"><meta property="og:description" content="Homes built into the forest.">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'Organization', name: 'Forma', url: HOME, logo: `${HOME}logo.webp` })}</script>
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebSite', name: 'Forma', url: HOME })}</script>
<style>
@font-face { font-family: Geist; src: url(/geist.woff2) format("woff2"); font-weight: 100 900; }
* { box-sizing: border-box; margin: 0; }
html { scrollbar-width: none; }
body { font: 500 17px/1.5 Geist, sans-serif; color: #20211e; background: #f4f1eb; letter-spacing: -.01em; }
.hero { position: relative; height: 100vh; min-height: 560px; color: #fff; overflow: hidden; }
.hero > img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 62% 40%; }
.hero::after { content: ""; position: absolute; inset: 0; background: linear-gradient(#0a0f0a80, transparent 26%, transparent 52%, #0a0f0ac4); }
header, .intro { position: relative; z-index: 1; padding: 30px 34px; }
header { display: flex; align-items: center; gap: 26px; }
.brand { margin-right: auto; font-size: 30px; font-weight: 720; letter-spacing: -.05em; }
a { color: inherit; text-decoration: none; }
.intro { position: absolute; inset: auto 0 0; }
h1 { font-size: clamp(38px, 6.4vw, 60px); line-height: 1.02; letter-spacing: -.045em; font-weight: 620; max-width: 11em; }
.intro p { margin-top: 12px; max-width: 32em; }
main section { padding: 60px 34px; max-width: 900px; }
h2 { font-size: 32px; letter-spacing: -.035em; margin-bottom: .4em; }
@media (width < 500px) { header { padding: 22px; gap: 16px; font-size: 15px; } .brand { font-size: 25px; } .intro { padding: 24px 22px; } }
</style></head><body>
<div class="hero"><img src="/forest-house.webp" width="1586" height="992" fetchpriority="high">
<header><a class="brand" href="/">Forma</a><a href="/work">Work</a><a href="/studio">Studio</a><a href="/contact">Contact</a></header>
<div class="intro"><h1>Homes that belong to the forest.</h1><p>Concrete, timber and glass, shaped around the trees that were there first.</p></div></div>
<main><section><h2>Selected work</h2><p>We design houses that sit lightly on difficult ground. Each project starts with a season of walking the site, mapping its light, its water and its oldest trees. <a href="/work/ridge-house">See Ridge House</a>, a concrete and timber home above a mossy slope, or <a href="/work/lake-cabin">Lake Cabin</a>, our smallest building so far.</p>
<p>Ridge House stands on six concrete piers so rainwater can keep its old path to the stream. The living rooms face south across the clearing, and the bedrooms sit back under the canopy where the mornings stay cool. Every wall is either board-marked concrete or local pine, left to weather without paint. Lake Cabin is forty square metres of larch and glass on a granite shelf. It was built by four people over one summer, and nothing heavier than a hand cart crossed the site.</p></section>
<section><h2>How we work</h2><p>We take on three houses a year. The first months are spent outdoors with a surveyor and an arborist, and we draw only when we know which trees will stay. Then we build a model at one to fifty, cut the openings by hand and watch how the light moves through them. Clients visit the studio every other week, and every drawing they see is one we would be glad to build.</p>
<p>Our builders join before the design is fixed. They tell us what the slope will carry, how far a crane can reach and which details will still look right in thirty years. The result is a house with fewer parts, a smaller footprint and a budget that holds.</p></section>
${version === 2 ? '<section><h2>Forest homes</h2><p>A forest home has to work with shade, damp and falling branches. We raise floors above the roots, keep the roofs wide and let the building disappear behind the pines. <a href="/work/pine-house">Visit Pine House</a>.</p></section>' : ''}
<section id="journal"></section></main>
<script>document.getElementById('journal').innerHTML = '<h2>From the journal</h2><p><a href="/journal/building-with-pine">Building with pine</a> and <a href="/journal/winter-light">Winter light</a>, two notes from the studio.</p>';</script>
</body></html>`;

/** Reserved for examples, and a domain the project's settings take (they refuse `.example`). */
const RIVAL = 'example.com';
/** The sample searches: each result page's domains on the four days they are captured, `HOST` among them. */
const OTHERS = [RIVAL, 'timberline.example', 'cabinjournal.example', 'pineandplane.example', 'openground.example', 'woodworks.example', 'hillside.example', 'slowhouse.example'];
const SEARCHES: Readonly<Record<string, readonly number[]>> = {
  'forest homes': [7, 6, 4, 3],
  'timber house architects': [9, 8, 8, 6],
  'concrete and wood house': [4, 4, 5, 5],
  'forma studio': [1, 1, 1, 1],
};
let day = 0;
function searchPage(query: string): string {
  const position = SEARCHES[query]?.[day] ?? 5;
  const domains = OTHERS.slice();
  domains.splice(position - 1, 0, HOST);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${query} · sample search</title></head><body>
<form action="/search"><input name="q" value="${query}"></form><main id="results">${domains.map((domain, i) => `<div class="result"><a href="https://${domain}/"><h3>Result ${i + 1}</h3></a></div>`).join('')}</main></body></html>`;
}

let version: 1 | 2 = 2;
let app: ElectronApplication | undefined;
let page: Page;
const h = chromeHelpers(
  () => app!,
  () => page,
);
const renders = renderHelpers(
  () => app!,
  () => page,
);
const servers: { close(): void; closeAllConnections(): void }[] = [];
let args: string[] = [];
let searchOrigin = '';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  mkdirSync(OUT, { recursive: true });
  const site = createHttpsServer(selfSignedCertificate(), (request, response) => {
    const { pathname } = new URL(request.url ?? '/', HOME);
    const send = (type: string, body: string | Buffer, status = 200) =>
      response
        .writeHead(status, {
          'Content-Type': type,
          'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'strict-origin-when-cross-origin',
        })
        .end(body);
    if (pathname === '/') send('text/html; charset=utf-8', homePage(version));
    else if (pathname.endsWith('.webp')) send('image/webp', PHOTO);
    else if (pathname === '/geist.woff2') send('font/woff2', FONT);
    else if (pathname === '/robots.txt') send('text/plain', `User-agent: *\nAllow: /\nSitemap: ${HOME}sitemap.xml\n`);
    else if (pathname === '/sitemap.xml') send('application/xml', `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${HOME}</loc></url></urlset>`);
    else send('text/plain', 'not here', 404);
  });
  const pack = signedTestPack('Google');
  const search = createServer((request, response) => {
    const url = new URL(request.url ?? '/', `http://${SEARCH_HOST}`);
    if (url.pathname === '/search') return void response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(searchPage(url.searchParams.get('q') ?? ''));
    const answer = engineAnswer(url, pack);
    if (answer) response.writeHead(answer.status, { 'Content-Type': answer.type }).end(answer.body);
    else response.writeHead(404).end();
  });
  for (const server of [site, search]) {
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  }
  const port = (server: typeof site | typeof search) => (server.address() as AddressInfo).port;
  searchOrigin = `http://${SEARCH_HOST}:${port(search)}`;
  args = [
    `--host-resolver-rules=MAP ${HOST} 127.0.0.1:${port(site)}, MAP ${SEARCH_HOST} 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE localhost`,
    `--${E2E_PUBLIC_HOSTS_SWITCH}=${HOST},${SEARCH_HOST}`,
    `--${SERP_E2E_PACK_URL_SWITCH}=${searchOrigin}${PACK_PATH}`,
    `--${SERP_E2E_PACK_KEY_SWITCH}=${pack.spki}`,
    '--ozone-platform=x11',
    `--force-device-scale-factor=${SCALE}`,
    '--password-store=basic',
  ];
});

test.afterAll(() => {
  for (const server of servers) {
    server.closeAllConnections();
    server.close();
  }
});

test.afterEach(async () => {
  await closeApp(app);
  app = undefined;
});

async function launch(extra: readonly string[] = []): Promise<void> {
  ({ app, page } = await launchApp([...args, ...extra], { mainPreload: [path.join(APP_DIR, 'e2e/shift-clock.cjs')] }));
  await page.waitForLoadState('domcontentloaded');
  await app.evaluate(({ BrowserWindow, app: electron, nativeTheme, session }, { size, host, partition }) => {
    nativeTheme.themeSource = 'dark';
    const trust = (target: Electron.Session) => target.setCertificateVerifyProc((request, callback) => callback(request.hostname === host ? 0 : -3));
    trust(session.defaultSession);
    electron.on('session-created', trust);
    trust(session.fromPartition(partition));
    BrowserWindow.getAllWindows()[0]!.setBounds({ x: 0, y: 0, ...size });
  }, { size: WINDOW, host: HOST, partition: BROWSE_PARTITION });
  await expect.poll(() => page.evaluate(() => ({ width: innerWidth, height: innerHeight, scale: devicePixelRatio }))).toEqual({ ...WINDOW, scale: SCALE });
  // Playwright emulates the light scheme in each page it drives.
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
}

const sidebar = () => page.getByTestId('seo-sidebar');
async function showPanel(panel: string): Promise<void> {
  if ((await sidebar().getAttribute('data-open')) !== 'true' || (await page.getByTestId('seo-panel').getAttribute('data-panel')) !== panel) await page.locator(`[data-testid="seo-rail-item"][data-panel="${panel}"]`).click();
  await expect(page.getByTestId('seo-panel')).toHaveAttribute('data-panel', panel);
}
async function openHome(): Promise<void> {
  await h.go(HOME);
  await showPanel('on-page');
  await expect(page.getByTestId('seo-fact-url')).toHaveText(HOME, { timeout: AUDIT_WAIT });
}

/** The window as the screen shows it, once it has held still. */
async function photograph(name: string): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(WINDOW.width / 2, WINDOW.height - 3);
  await page.waitForTimeout(1_200);
  execFileSync('import', ['-window', 'root', '-crop', `${WINDOW.width * SCALE}x${WINDOW.height * SCALE}+0+0`, '+repage', path.join(OUT, `${name}.png`)]);
  // Where the rail's items, Render and the agent button are: the preview puts its own buttons there.
  const boxes = await page.locator('[data-testid="seo-rail-item"], [data-testid="render-control"], [data-testid="agent-toggle"], [data-testid="agent-panel"]').evaluateAll((items) =>
    items.map((item) => {
      const { x, y, width, height } = item.getBoundingClientRect();
      return [item.getAttribute('data-panel') ?? item.getAttribute('data-testid'), Math.round(x), Math.round(y), Math.round(width), Math.round(height)];
    }),
  );
  writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(boxes));
}

test('panels and render', async () => {
  await launch();
  await openHome();
  await showPanel('overview');
  await expect(page.getByTestId('ai-readiness-basis')).toBeVisible({ timeout: AUDIT_WAIT });
  await photograph('overview');
  const rail = await page.locator('[data-testid="seo-rail-item"]').evaluateAll((items) => items.map((item) => ({ id: item.getAttribute('data-panel') })));
  for (const { id } of rail) {
    // SERP reads result pages and Search Console needs an account: neither has anything to say here.
    if (id === null || ['overview', 'serp', 'search-console'].includes(id)) continue;
    await showPanel(id);
    await photograph(id);
  }
  await showPanel('javascript');
  await renders.applyProfile({ device: 'phone' });
  await page.getByTestId('reload').click();
  await expect(page.getByTestId('seo-js-state')).toBeVisible({ timeout: AUDIT_WAIT });
  await page.waitForTimeout(2_000);
  await photograph('render');
});

test('changes and rankings', async () => {
  await launch();
  const now = (days: number) => app!.evaluate((_electron, ms) => (globalThis as unknown as { __shiftClock(ms: number): void }).__shiftClock(ms), -days * DAY);
  const save = async (outcome: string | RegExp, project?: string) => {
    await showPanel('changes');
    await expect(page.getByTestId('changes')).toHaveAttribute('data-audit', 'ready', { timeout: AUDIT_WAIT });
    await expect(page.getByTestId('changes-capture')).toBeEnabled({ timeout: AUDIT_WAIT });
    if (project) await page.getByTestId('changes-project').selectOption({ label: project });
    await page.getByTestId('changes-capture').click();
    await expect(page.getByTestId('changes-capture-status')).toHaveAttribute('data-outcome', outcome, { timeout: AUDIT_WAIT });
  };
  await now(7.12);
  version = 1;
  await openHome();
  await save('first');
  await now(0);
  version = 2;
  const before = await page.getByTestId('changes').getAttribute('data-audit-at');
  await page.getByTestId('reload').click();
  await expect(page.getByTestId('changes')).not.toHaveAttribute('data-audit-at', before ?? '', { timeout: AUDIT_WAIT });
  await save('new');
  await photograph('history');

  await page.getByTestId('changes-open-projects').click();
  await page.getByTestId('projects-create-name').fill('Forma');
  await page.getByTestId('projects-create').click();
  await page.getByTestId('projects-view-settings').click();
  await page.getByTestId('projects-site-input').fill(HOST);
  await page.getByTestId('projects-site-save').click();
  await expect(page.getByTestId('projects-site-clear')).toBeVisible();
  await page.getByTestId('projects-competitor-input').fill(RIVAL);
  await page.getByTestId('projects-competitor-add').click();
  await expect(page.getByTestId('projects-competitor')).toHaveCount(1);
  await page.getByTestId('projects-close').click();
  await showPanel('serp');
  await page.getByTestId('serp-pack-update').click();
  await expect(page.getByTestId('serp-pack-status')).toHaveAttribute('data-version', String(PACK_VERSION));
  for (const [index, daysAgo] of [21, 14, 7, 0].entries()) {
    day = index;
    await now(daysAgo);
    for (const query of Object.keys(SEARCHES)) {
      await h.go(`${searchOrigin}/search?q=${encodeURIComponent(query).replace(/%20/g, '+')}&gl=us&hl=en`);
      await showPanel('serp');
      await expect(page.getByTestId('serp-param-query')).toHaveText(query, { timeout: AUDIT_WAIT });
      await expect(page.getByTestId('serp-panel')).toHaveAttribute('data-state', 'ready', { timeout: AUDIT_WAIT });
      // The same order as last week is no new version, but it is a reading.
      await save(/^(first|new|same)$/, 'Forma');
    }
  }
  await openHome();
  await showPanel('changes');
  await page.getByTestId('changes-open-projects').click();
  await page.locator('[data-testid="projects-item"]').filter({ hasText: 'Forma' }).getByTestId('projects-item-open').click();
  await page.getByTestId('projects-view-rankings').click();
  await expect(page.getByTestId('rankings-row')).toHaveCount(4);
  await page.getByTestId('seo-toggle').click();
  await photograph('rank-list');
  await page.getByTestId('rankings-row').filter({ hasText: 'forest homes' }).getByTestId('rankings-row-open').click();
  await photograph('rank');
});

test('agent', async () => {
  const scripts = await mkdtemp(path.join(tmpdir(), 'frost-website-agent-'));
  try {
    const file = path.join(scripts, 'script.json');
    await writeFile(
      file,
      JSON.stringify({
        steps: [
          { toolCalls: [{ toolName: 'page_text', input: {} }] },
          {
            text: ['Two fixes will help this page most. The photo of the house is the first thing people see, but nothing describes it.'],
            toolCalls: [
              {
                toolName: 'show_surface',
                input: {
                  items: [
                    {
                      heading: 'Fix first',
                      issues: [
                        { severity: 'warning', title: 'Main photo has no alt text', detail: 'Try “A concrete and timber house above mossy rocks in a pine forest”.' },
                        { severity: 'warning', title: 'Meta description is missing', detail: 'Say who Forma is and what it builds, in 70 to 160 characters.' },
                      ],
                    },
                    { suggest: 'Draft the meta description' },
                    { suggest: 'Suggest a better title' },
                  ],
                },
              },
            ],
          },
          { text: ['Here is where I would start.'] },
        ],
      }),
    );
    await launch([`--${AGENT_E2E_SCRIPT_SWITCH}=${file}`]);
    await openHome();
    await page.getByTestId('seo-toggle').click();
    await page.getByTestId('agent-toggle').click();
    await expect(page.getByTestId('agent-panel')).toHaveAttribute('data-open', 'true');
    const input = page.getByTestId('agent-input');
    await expect(input).toBeEnabled();
    await input.fill('What should I fix first?');
    await input.press('Enter');
    await expect(page.getByTestId('agent-surface')).toBeVisible();
    await expect(page.getByTestId('agent-send')).toBeVisible();
    await photograph('agent');
  } finally {
    await removeDir(scripts);
  }
});
