// Specs: specs/agent-panel.spec.ts (AGENT_SET_KEY_MESSAGES, AGENT_TOOL_STATUS_LABELS, AGENT_APPROVAL_BUTTONS, AGENT_APPROVAL_WORDS, AGENT_POLISH_TEST_IDS),
// specs/agent-session.spec.ts (AGENT_E2E_SCRIPT_SWITCH, APPROVAL_ENABLE_DELAY_MS, EXECUTE_JS_APPROVAL_NOTE),
// specs/agent-e2e-script.schema.ts (the script format)
// specs/agent-data.spec.ts (AGENT_GRANTS_EXPLAINER, CHAT_EXPORT_MESSAGES, CHAT_EXPORT_UNTRUSTED_NOTE, SKILL_USER_LABEL, SKILL_LIBRARY_WORDS,
// SKILL_FILE_FORMAT, SKILL_FILE_VERSION, SKILL_EXPORT_MESSAGES, SKILL_IMPORT_MESSAGES, SKILL_FILE_WORDS, SKILL_IMPORT_CONFLICT_MESSAGES),
// specs/agent-mcp.spec.ts (MCP_NO_SANDBOX_SENTENCE)
// Acceptance: specs/agent-panel.feature.md (End to end, agent-model-and-reasoning-settings), specs/skills.feature.md (agent-skill-narrows-tools, agent-skill-pack-listed),
// specs/agent-data.feature.md (End to end), specs/agent-mcp.feature.md (End to end), specs/agent-mcp-presets.feature.md (End to end),
// specs/agent-attach.feature.md (attach-second-tab-and-read-it; specs/agent-panel.spec.ts AGENT_ATTACHMENT_STATE_LABELS)
import { realpathSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import {
  AGENT_APPROVAL_WORDS,
  AGENT_CHAT_LIST_WORDS,
  AGENT_ATTACHMENT_STATE_LABELS,
  AGENT_LOGO_FILES,
  AGENT_MODEL_PROVIDER_LABELS,
  AGENT_PANEL_RESIZE_LABEL,
  AGENT_PANEL_WIDTH,
  AGENT_PANEL_WIDTH_RANGE,
  AGENT_POLISH_TEST_IDS,
  AGENT_REASONING_HINT,
  AGENT_REASONING_UNAVAILABLE,
  AGENT_SET_KEY_MESSAGES,
  AGENT_CHAT_TEST_IDS,
  AGENT_MARKDOWN_IMAGE_LABEL,
  AGENT_TOOL_STATUS_LABELS,
  AGENT_TOOLBAR_WORDS,
} from '@app/specs/agent-panel.spec';
import { ALLOWED_MODEL_IDS, CLI_ROUTES, cliModelId } from '@app/specs/agent-tools.spec';
import { PAGE_MIN_WIDTH, SIDEBAR_PANEL_WIDTH } from '@app/specs/seo-sidebar.spec';
import { PAGE_SHEET_INSET, WORKSPACE_GAP, workspaceGap, workspaceRowChrome } from '@app/specs/workspace-layout.spec';
import {
  AGENT_GRANTS_EXPLAINER,
  CHAT_EXPORT_MESSAGES,
  CHAT_EXPORT_UNTRUSTED_NOTE,
  CHAT_HISTORY_WORDS,
  SKILL_EXPORT_MESSAGES,
  SKILL_FILE_FORMAT,
  SKILL_FILE_VERSION,
  SKILL_FILE_WORDS,
  SKILL_IMPORT_CONFLICT_MESSAGES,
  SKILL_IMPORT_MESSAGES,
  SKILL_LIBRARY_WORDS,
  SKILL_USER_LABEL,
} from '@app/specs/agent-data.spec';
import { IPC_BRIDGE_KEY } from '@app/specs/ipc-transport.spec';
import { BUILTIN_SKILL_CATEGORY, BUILTIN_SKILL_IDS, SKILL_CATEGORIES, SKILL_CATEGORY_LABELS, SKILL_USER_MARK } from '@app/specs/skills.spec';
import { AGENT_MCP_PARTITION, MCP_NO_SANDBOX_SENTENCE, mcpCommandLine } from '@app/specs/agent-mcp.spec';
import { MCP_PRESET_WORDS, MCP_PRESETS } from '@app/specs/agent-mcp-presets.spec';
import { AGENT_E2E_SCRIPT_SWITCH, APPROVAL_ENABLE_DELAY_MS, EXECUTE_JS_APPROVAL_NOTE } from '@app/specs/agent-session.spec';
import { BROWSE_PARTITION } from '@app/specs/browser.spec';
import { DEVTOOLS_MENU_ID } from '@app/specs/devtools.spec';
import { E2E_PUBLIC_HOSTS_SWITCH } from '@app/specs/fetcher.spec';
import { APP_DIR, closeApp, launchApp } from './harness';
import { floatingHelpers } from './floating-helpers';
import { chromeHelpers } from './helpers';
import { selfSignedCertificate } from './tls';
import { PACK_PATH, PACK_VERSION, SEARCH_HOST, engineAnswer, signedTestPack } from './serp-fixtures';
import { SERP_E2E_PACK_KEY_SWITCH, SERP_E2E_PACK_URL_SWITCH, packSignatureUrl } from '@app/specs/serp-selector-pack.spec';
import { INTENT_MODEL_DIR } from '@app/specs/intent-classifier.spec';
import { readdir } from 'node:fs/promises';

// The agent panel end to end, on the unpackaged build's scripted model seam
// (`--frost-e2e-agent-script=<file>`): the runtime plays a JSON script as its model, so no provider
// is called and no key is needed. Each test launches the app with its own script (the runtime
// keeps one cursor across turns). The site is a loopback server under a public-looking name
// (`--host-resolver-rules`), so read tools run on it without asking, as on the web.

const SITE_HOST = 'agent.frost-e2e.net';

/** `/start`, `/next`, and `/markup` (visible text that looks like HTML); `requested` lists every path asked for. */
async function startSite() {
  const requested: string[] = [];
  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://x').pathname;
    requested.push(pathname);
    const html = (title: string, body: string) =>
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`);
    if (pathname === '/next') html('Agent next', '<h1>The next page</h1>');
    else if (pathname === '/markup') html('Agent markup', '<h1>Markup</h1><p>Look: &lt;img src=x onerror=window.__pwned=1&gt; and &lt;b&gt;bold&lt;/b&gt; text.</p>');
    else if (pathname === '/start') html('Agent start', '<h1>Agent start</h1><p>Where the agent begins.</p>');
    else response.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://${SITE_HOST}:${port}`,
    requested,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/**
 * The same pages over https (a fresh self-signed certificate the browse session is told to trust
 * for `SITE_HOST` only): a standing grant needs a public `https:` origin.
 */
async function startTlsSite() {
  const server = createHttpsServer(selfSignedCertificate(), (request, response) => {
    const pathname = new URL(request.url ?? '/', 'https://x').pathname;
    const title = pathname === '/next' ? 'Secure next' : 'Secure start';
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body><h1>${title}</h1></body></html>`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `https://${SITE_HOST}:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

type Step = { text?: string[]; toolCalls?: { toolName: string; input: Record<string, unknown> }[]; usage?: { input: number; output: number } };

let app: ElectronApplication | undefined;
let page: Page;
let site: Awaited<ReturnType<typeof startSite>>;
let tlsSite: Awaited<ReturnType<typeof startTlsSite>>;
let scripts: string;
const { go, contentsIdAt, urlOf, strip, activeTab, menu } = chromeHelpers(
  () => app!,
  () => page,
);

const panel = () => page.getByTestId('agent-panel');
const approvalCard = () => page.getByTestId('agent-approval');
const toolCards = () => page.getByTestId('agent-tool-card');
const assistantTexts = () => page.getByTestId('agent-assistant-text');

/** Launches the app playing `steps`, opens `start` in the tab, and opens the agent panel (`userDataDir`: a profile the caller keeps). */
/** The composer's Skill menu (Decision 9): a popover whose choices portal to the body. */
const skillMenu = () => page.getByTestId(AGENT_CHAT_TEST_IDS.skillMenu);
const skillOption = (id: string) => page.locator(`[data-testid="${AGENT_CHAT_TEST_IDS.skillOption}"][data-skill="${id}"]`);
async function openSkillMenu(): Promise<void> {
  await page.getByTestId('agent-skill-picker').click();
  await expect(skillMenu()).toBeVisible();
}
async function closeSkillMenu(): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(skillMenu()).toHaveCount(0);
}

async function launchWith(steps: Step[], start: string | null = '/start', options: { userDataDir?: string } = {}): Promise<number | null> {
  const file = path.join(scripts, `script-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
  await writeFile(file, JSON.stringify({ steps }));
  ({ app, page } = await launchApp(
    [
      `--host-resolver-rules=MAP ${SITE_HOST} 127.0.0.1`,
      `--${E2E_PUBLIC_HOSTS_SWITCH}=${SITE_HOST}`,
      `--${AGENT_E2E_SCRIPT_SWITCH}=${file}`,
      // Chromium's fixed-key store: the key store answers `no-keychain` and never touches a real keychain.
      '--password-store=basic',
    ],
    options,
  ));
  // The https pages' certificate is trusted for the site's name only, in this app only.
  await app.evaluate(
    ({ session }, { partition, host }) => {
      session.fromPartition(partition).setCertificateVerifyProc((request, callback) => callback(request.hostname === host ? 0 : -3));
    },
    { partition: BROWSE_PARTITION, host: SITE_HOST },
  );
  await page.waitForLoadState('domcontentloaded');
  // The SEO sidebar's panel collapsed, so the agent panel has its full width whatever the window size.
  if ((await page.getByTestId('seo-sidebar').getAttribute('data-open')) === 'true') await page.getByTestId('seo-toggle').click();
  let id: number | null = null;
  if (start !== null) {
    await go(`${site.origin}${start}`);
    id = await contentsIdAt(`${site.origin}${start}`);
  }
  // A new profile starts closed: the panel renders nothing, its toggle (the chrome row's) unpressed.
  if (options.userDataDir === undefined) {
    await expect(panel()).toHaveCount(0);
    await expect(page.getByTestId('agent-toggle')).toHaveAttribute('aria-pressed', 'false');
  }
  // A kept profile remembers the panel open.
  if ((await page.getByTestId('agent-toggle').getAttribute('aria-pressed')) !== 'true') {
    await page.getByTestId('agent-toggle').click();
    await expect(panel()).toHaveAttribute('data-open', 'true');
    await expect(page.getByTestId('agent-input')).toBeFocused();
  }
  return id;
}

/** Sends `text` from the composer (Enter). */
async function send(text: string): Promise<void> {
  const input = page.getByTestId('agent-input');
  await expect(input).toBeEnabled();
  await input.fill(text);
  await input.press('Enter');
  await expect(page.locator('[data-testid="agent-message"][data-kind="user"]').last()).toHaveText(text);
}

type Arming = { appearedAt: number; disabledAtFirst: boolean; enabledAt: number | null };

/**
 * Records, in the chrome, for each approval card (by its id) when its "Allow once" first appears,
 * whether it was disabled then, and when it first became enabled.
 */
const watchArming = () =>
  page.evaluate(() => {
    const holder = window as unknown as { __arming: Record<string, Arming> };
    holder.__arming = {};
    const check = () => {
      const card = document.querySelector<HTMLElement>('[data-testid="agent-approval"]');
      const button = card?.querySelector<HTMLButtonElement>('[data-testid="agent-allow-once"]');
      const id = card?.dataset['approvalId'];
      if (!button || id === undefined) return;
      holder.__arming[id] ??= { appearedAt: performance.now(), disabledAtFirst: button.disabled, enabledAt: null };
      if (!button.disabled && holder.__arming[id].enabledAt === null) holder.__arming[id].enabledAt = performance.now();
    };
    new MutationObserver(check).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'data-approval-id'] });
  });
/** What `watchArming` saw for the card on screen now. */
const arming = async (): Promise<Arming | null> => {
  const id = await approvalCard().getAttribute('data-approval-id');
  return page.evaluate((id) => (window as unknown as { __arming: Record<string, Arming> }).__arming[id ?? ''] ?? null, id);
};

/** The attached tab view's bounds, as main laid it out. */
const viewBounds = () => app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.contentView.children.map((child) => child.getBounds())[0] ?? null);

test.beforeAll(async () => {
  site = await startSite();
  tlsSite = await startTlsSite();
  scripts = await mkdtemp(path.join(tmpdir(), 'frost-e2e-agent-'));
});

test.afterEach(async () => {
  await closeApp(app);
  app = undefined;
});

test.afterAll(async () => {
  await site?.close();
  await tlsSite?.close();
  await rm(scripts, { recursive: true, force: true });
});

test('agent-approval-flow', async () => {
  const next = `${site.origin}/next`;
  const id = await launchWith([{ text: ['I will open the next page.'], toolCalls: [{ toolName: 'navigate', input: { url: next } }] }, { text: ['Opened ', 'the next page ', 'for you.'], usage: { input: 1200, output: 40 } }]);
  await watchArming();
  await send('Open the next page');

  // The approval card shows the whole address, its site, and (one click away) the exact input.
  await expect(approvalCard()).toBeVisible();
  await expect(page.getByTestId('agent-approval-title')).toHaveText(AGENT_APPROVAL_WORDS.openAddress);
  await expect(page.getByTestId('agent-approval-destination')).toHaveText(next);
  await expect(page.getByTestId('agent-approval-destination')).toBeVisible();
  await expect(page.getByTestId(AGENT_POLISH_TEST_IDS.site)).toContainText(AGENT_APPROVAL_WORDS.sameSite);
  await page.getByTestId(AGENT_POLISH_TEST_IDS.exactInput).locator('summary').click();
  await expect(page.getByTestId('agent-approval-input')).toBeVisible();
  await expect(page.getByTestId('agent-approval-input')).toHaveText(JSON.stringify({ url: next }));
  // A plain-http origin can't carry a standing grant: no "Always allow on this site".
  await expect(page.getByTestId('agent-allow-always')).toHaveCount(0);
  await expect(toolCards().last()).toHaveAttribute('data-status', 'awaiting-approval');
  // Allow once was disabled when it appeared and stayed so for the delay.
  await expect.poll(async () => (await arming())?.enabledAt ?? null).not.toBeNull();
  const armed = (await arming())!;
  expect(armed.disabledAtFirst).toBe(true);
  expect(armed.enabledAt! - armed.appearedAt).toBeGreaterThanOrEqual(APPROVAL_ENABLE_DELAY_MS - 50);

  await page.getByTestId('agent-allow-once').click();
  await expect(approvalCard()).toHaveCount(0);
  // The tab navigates, and the scripted text streams into the chat.
  await expect.poll(() => urlOf(id!)).toBe(next);
  await expect(toolCards().last()).toHaveAttribute('data-status', 'done');
  await expect(toolCards().last().getByTestId('agent-tool-status')).toHaveText(AGENT_TOOL_STATUS_LABELS.done);
  await expect(assistantTexts().last()).toHaveText('Opened the next page for you.');
  await expect(page.getByTestId('agent-send')).toBeVisible();
  // The context meter shows the last step's tokens against the model's window.
  await expect(page.getByTestId('agent-context-meter-text')).toHaveText('1.2k of 1M tokens (0%)');
});

/** Where the approval card's parts are, in window pixels, and what each scrolling part holds. */
const approvalLayout = () =>
  page.evaluate(
    ({ site }) => {
      const box = (el: Element | null | undefined) => {
        if (!el) return null;
        const { x, y, width, height } = el.getBoundingClientRect();
        return { x, y, width, height };
      };
      const card = document.querySelector('[data-testid="agent-approval"]')!;
      const find = (id: string) => card.querySelector<HTMLElement>(`[data-testid="${id}"]`);
      const area = (id: string) => find(id)!.closest<HTMLElement>('[role="group"]')!;
      return {
        card: box(card)!,
        panel: box(document.querySelector('[data-testid="agent-panel"]'))!,
        title: box(find('agent-approval-title'))!,
        site: box(find(site))!,
        deny: box(find('agent-deny'))!,
        allow: box(find('agent-allow-once'))!,
        answers: box(card.lastElementChild)!,
        thread: box(document.querySelector('.agent-body'))!,
        threadClips: getComputedStyle(document.querySelector('.agent-body')!).overflowY === 'hidden',
        address: { ...box(area('agent-approval-destination'))!, holds: area('agent-approval-destination').scrollHeight },
        details: { ...box(area('agent-approval-page'))!, holds: area('agent-approval-page').scrollHeight },
        sideways: card.scrollWidth - card.clientWidth,
      };
    },
    { site: AGENT_POLISH_TEST_IDS.site },
  );

test('agent-approval-stays-put', async () => {
  // Another site than the page's, a sign-in name dressed as it, and an address far longer than the card.
  const long = `https://other.example/${'a-very-long-path/'.repeat(60)}?next=${'x'.repeat(600)}#end-of-address`;
  const id = await launchWith([{ text: ['I will open it.'], toolCalls: [{ toolName: 'navigate', input: { url: long } }] }, { text: ['Fine.'] }]);
  const setHash = (hash: string) =>
    app!.evaluate(({ webContents }, { id, hash }) => webContents.fromId(id)!.executeJavaScript(`location.hash = ${JSON.stringify(hash)}`), { id: id!, hash });
  await page.setViewportSize({ width: 1_280, height: 800 });
  try {
    await send('Open the other site');
    await expect(approvalCard()).toHaveAttribute('data-armed', 'true');
    const separator = page.getByTestId('agent-resize');
    const sizes = [
      { name: 'default', width: 1_280, height: 800, narrow: false },
      { name: '320 px', width: 1_280, height: 800, narrow: true },
      { name: '664 px window', width: 664, height: 560, narrow: true },
    ];
    for (const size of sizes) {
      await page.setViewportSize({ width: size.width, height: size.height });
      if (size.narrow) {
        // Dragged as narrow as it goes.
        const box = (await separator.boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y + 200);
        await page.mouse.down();
        await page.mouse.move(box.x + 300, box.y + 200, { steps: 4 });
        await page.mouse.up();
        await expect(separator).toHaveAttribute('aria-valuenow', String(AGENT_PANEL_WIDTH_RANGE.min));
      }
      await setHash('');
      await expect(page.getByTestId('agent-approval-page')).not.toContainText('grown');
      const before = await approvalLayout();
      // The question, the site as the browser reads it and both answers are in view, inside the card, with nothing sideways.
      const bottom = before.card.y + before.card.height;
      for (const part of [before.title, before.site, before.deny, before.allow]) {
        expect(part.y, size.name).toBeGreaterThanOrEqual(before.card.y);
        expect(part.y + part.height, size.name).toBeLessThanOrEqual(bottom);
      }
      expect(bottom, size.name).toBeLessThanOrEqual(size.height);
      expect(before.sideways, size.name).toBe(0);
      // Nothing shows under the answers, and a thread with no room left stays out of the card's way.
      expect(Math.abs(before.answers.y + before.answers.height - bottom), size.name).toBeLessThanOrEqual(2);
      expect(before.threadClips && before.thread.y + before.thread.height <= before.card.y + 1, size.name).toBe(true);
      expect(before.site.y + before.site.height, size.name).toBeLessThanOrEqual(before.address.y + 1);
      // The address is bounded, and scrolls to its last character.
      expect(before.address.holds, size.name).toBeGreaterThan(before.address.height);
      await page.getByTestId('agent-approval-destination').evaluate((el) => {
        const area = el.closest('[role="group"]')!;
        area.scrollTop = area.scrollHeight;
      });
      const end = await page.getByTestId('agent-approval-destination').evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const last = [...range.getClientRects()].at(-1)!;
        const area = el.closest('[role="group"]')!.getBoundingClientRect();
        return { last: last.bottom, area: area.bottom };
      });
      expect(end.last, size.name).toBeLessThanOrEqual(end.area + 1);
      expect(await page.getByTestId('agent-approval-destination').textContent()).toBe(long);
      // The page rewrites its own address while the card waits: "You are on" follows it, and nothing else moves.
      await setHash(`grown-${'y'.repeat(1_500)}`);
      await expect(page.getByTestId('agent-approval-page')).toContainText('grown');
      const after = await approvalLayout();
      expect(after.details.holds, size.name).toBeGreaterThan(before.details.holds);
      for (const part of ['card', 'title', 'site', 'deny', 'allow'] as const) expect(after[part], `${size.name}: ${part}`).toEqual(before[part]);
      await expect(approvalCard(), size.name).toHaveAttribute('data-armed', 'true');
    }
    await page.getByTestId('agent-deny').click();
    await expect(approvalCard()).toHaveCount(0);
  } finally {
    await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.disableDeviceEmulation());
  }
});

/**
 * Scrolls each line of `id`'s text into view, as a reader would (its own area first, then the card), and answers the
 * lines that something else covers wherever they are scrolled.
 */
const coveredLines = (id: string) =>
  page.getByTestId(id).evaluate((el) => {
    const card = el.closest<HTMLElement>('[data-testid="agent-approval"]')!;
    const answers = card.lastElementChild!;
    const scrollers: HTMLElement[] = [];
    for (let at: HTMLElement | null = el as HTMLElement; at !== null && at !== card.parentElement; at = at.parentElement) if (/auto|scroll/.test(getComputedStyle(at).overflowY)) scrollers.push(at);
    // Each text node's own lines: a range over elements answers their boxes too.
    const ranges: Range[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode() !== null) {
      const range = document.createRange();
      range.selectNodeContents(walker.currentNode);
      ranges.push(range);
    }
    const lines = () => ranges.flatMap((range) => [...range.getClientRects()]).filter((rect) => rect.width > 0);
    const seen = (index: number) => {
      const rect = lines()[index]!;
      return [rect.top + 1, rect.bottom - 1].every((y) => el.contains(document.elementFromPoint(rect.left + Math.min(4, rect.width / 2), y)));
    };
    const covered: number[] = [];
    for (let index = 0; index < lines().length; index += 1) {
      let found = false;
      // Wherever in the part of the card above the answers the line can stand: from its top to the answers.
      for (let at = 1; at >= 0 && !found; at -= 0.125) {
        for (const scroller of scrollers) {
          const rect = lines()[index]!;
          const box = scroller.getBoundingClientRect();
          const top = scroller === card ? box.top + (answers.getBoundingClientRect().top - box.top - rect.height) * at : box.top + (box.height - rect.height) / 2;
          scroller.scrollTop += rect.top - top;
        }
        found = seen(index);
      }
      if (!found) covered.push(index);
    }
    return { lines: lines().length, covered };
  });

test('agent-notice-and-skill-page-fit-a-short-panel', async () => {
  const next = `${tlsSite.origin}/next/${'a-long-path/'.repeat(20)}`;
  const id = await launchWith([{ text: ['Hello.'] }, { toolCalls: [{ toolName: 'navigate', input: { url: next } }] }, { text: ['Not opened.'] }], `/start?${'a-long-address-'.repeat(12)}`);
  const notice = page.getByTestId('agent-notice');
  /** A send main refuses, as from another window: the panel shows why. */
  const refused = (input: Record<string, unknown>) =>
    page.evaluate(({ key, input }) => (window as unknown as Record<string, { invoke(e: unknown): Promise<unknown> }>)[key]!.invoke({ type: 'mutation', path: 'agent.send', input }), { key: IPC_BRIDGE_KEY, input });
  /** Whether all of `id` is on screen in the panel, with nothing over its ends. */
  const whole = (id: string) =>
    page.getByTestId(id).evaluate((el) => {
      const box = el.getBoundingClientRect();
      const panel = el.closest('[data-testid="agent-panel"]')!.getBoundingClientRect();
      const seen = (y: number) => el.contains(document.elementFromPoint(box.left + box.width / 2, y));
      return box.height > 0 && box.top >= panel.top && box.bottom <= panel.bottom && box.left >= panel.left && box.right <= panel.right && seen(box.top + 3) && seen(box.bottom - 3);
    });
  const settled = () => page.waitForTimeout(300);
  await send('Hello');
  await expect(assistantTexts().last()).toHaveText('Hello.');
  await page.getByTestId('new-tab').click();
  await go(`${site.origin}/next`);
  await contentsIdAt(`${site.origin}/next`);
  await page.setViewportSize({ width: 1_280, height: 680 });
  try {
    await menu(DEVTOOLS_MENU_ID);
    await expect(page.getByTestId('devtools')).toBeVisible();
    // The other tab's page named, and a refusal over it: both can be read, and Run shows with the page it is about.
    await openSkillMenu();
    await skillOption('audit-this-page').click();
    await expect(page.getByTestId('agent-skill-target')).toContainText('“This page” is another tab: ');
    const chat = page.getByTestId('agent-chat');
    const jump = page.getByTestId('agent-latest');
    const conversationRoom = () => chat.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const foot = document.querySelector('.agent-foot')!.getBoundingClientRect();
      return { overlaps: box.bottom > foot.top, height: box.height };
    });
    for (const [width, height] of [[1_280, 680], [664, 560]] as const) {
      await page.setViewportSize({ width, height });
      await settled();
      const run = page.getByTestId('agent-skill-run');
      // specs/agent-panel.feature.md, agent-notice-and-skill-page-fit-a-short-panel.
      // A padded Chat View can extend outside a flex item that shrank to zero.
      await expect(assistantTexts().last()).toBeInViewport({ ratio: 1 });
      await chat.evaluate((el) => { el.scrollTop = 0; });
      await expect(jump).toBeInViewport({ ratio: 1 });
      const space = await conversationRoom();
      expect.soft(space.overlaps, `form at ${width}x${height}`).toBe(false);
      expect.soft(space.height, `reply at ${width}x${height}`).toBeGreaterThanOrEqual(44);
      await jump.press('Enter');
      await expect(jump).toBeHidden();
      await run.focus();
      await run.evaluate((el) => el.scrollIntoView({ block: 'end' }));
      for (const id of ['agent-skill-target', 'agent-skill-run']) expect.soft(await whole(id), `${id} at ${width}x${height}`).toBe(true);
      // Refused there, it comes into view by itself, and the focus stays on Run.
      await refused({ chatId: null, skillId: 'audit-this-page', page: { tabId: 1, documentSeq: 99, url: 'https://gone.example/' } });
      await expect.poll(() => whole('agent-notice'), `notice at ${width}x${height}`).toBe(true);
      expect((await conversationRoom()).overlaps).toBe(false);
      await expect(run).toBeFocused();
      // The chat's page moves on while the line is out of view: it comes into view, naming the new page.
      await run.evaluate((el) => el.scrollIntoView({ block: 'end' }));
      await app!.evaluate(({ webContents }, { id, to }) => webContents.fromId(id)!.executeJavaScript(`history.pushState({}, '', ${JSON.stringify(to)})`), { id: id!, to: `/start?moved=${width}` });
      await expect(page.getByTestId('agent-skill-target')).toContainText(`moved=${width}`);
      await expect.poll(() => whole('agent-skill-target'), `a changed page at ${width}x${height}`).toBe(true);
    }
    // A request waits: it has the room, and the refusal gives way to it until it is answered.
    await openSkillMenu();
    await skillOption('').click();
    await page.setViewportSize({ width: 1_280, height: 680 });
    await send('Open the secure next page');
    await expect(approvalCard()).toHaveAttribute('data-armed', 'true');
    await refused({ chatId: null, text: 'Another' });
    await expect(notice).toHaveCount(1);
    for (const [width, height] of [[1_280, 680], [664, 560]] as const) {
      await page.setViewportSize({ width, height });
      await settled();
      await expect(notice, `${width}x${height}`).toBeHidden();
      const room = await approvalCard().evaluate((el) => el.clientHeight - (el.lastElementChild as HTMLElement).offsetHeight);
      expect.soft(room, `${width}x${height}`).toBeGreaterThanOrEqual(34);
      expect.soft(await whole('agent-deny'), `Deny at ${width}x${height}`).toBe(true);
    }
    await page.setViewportSize({ width: 1_280, height: 680 });
    await page.getByTestId('agent-deny').click();
    await expect(assistantTexts().last()).toHaveText('Not opened.');
    await expect(notice).toBeVisible();
    await notice.getByRole('button', { name: 'Dismiss' }).click();
    await expect(notice).toHaveCount(0);
    await expect(page.getByTestId('agent-input')).toBeFocused();
  } finally {
    await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.disableDeviceEmulation());
  }
});

test('agent-approval-reads-in-a-short-panel', async () => {
  // The SEO Devtools Drawer open leaves the panel little height; a site that can be always allowed has the tallest answers.
  const next = `${tlsSite.origin}/next/${'a-long-path/'.repeat(20)}?q=${'z'.repeat(200)}`;
  const code = Array.from({ length: 30 }, (_, line) => `const line${line} = document.title;`).join('\n');
  const id = await launchWith(
    [{ toolCalls: [{ toolName: 'navigate', input: { url: next } }] }, { text: ['Not opened.'] }, { toolCalls: [{ toolName: 'execute_javascript', input: { code } }] }, { text: ['Not run.'] }],
    `/start?${'a-long-address-'.repeat(12)}`,
  );
  const setHash = (hash: string) =>
    app!.evaluate(({ webContents }, { id, hash }) => webContents.fromId(id)!.executeJavaScript(`location.hash = ${JSON.stringify(hash)}`), { id: id!, hash });
  const answers = () => page.evaluate(() => ['agent-deny', 'agent-allow-once', 'agent-allow-always'].map((id) => document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect().toJSON() as DOMRect | undefined));
  await page.setViewportSize({ width: 1_280, height: 680 });
  try {
    await menu(DEVTOOLS_MENU_ID);
    await expect(page.getByTestId('devtools')).toBeVisible();
    for (const [ask, parts] of [
      ['Open the secure next page', ['agent-approval-title', AGENT_POLISH_TEST_IDS.site, 'agent-approval-destination', AGENT_POLISH_TEST_IDS.path, AGENT_POLISH_TEST_IDS.data, 'agent-approval-page', 'agent-approval-input']],
      ['Read the title', ['agent-approval-title', AGENT_POLISH_TEST_IDS.site, 'agent-approval-page', 'agent-approval-code', 'agent-approval-note']],
    ] as const) {
      await send(ask);
      await expect(approvalCard()).toHaveAttribute('data-armed', 'true');
      const exact = page.getByTestId(AGENT_POLISH_TEST_IDS.exactInput);
      if ((await exact.count()) > 0) await exact.evaluate((el) => void ((el as HTMLDetailsElement).open = true));
      for (const [width, height] of [[1_280, 680], [664, 560]] as const) {
        await page.setViewportSize({ width, height });
        const name = `${ask} at ${width}x${height}`;
        await setHash('');
        // The panels around the card take their new sizes over a few frames (more of them on a slow runner): from there on it stands.
        let before = await answers();
        await expect(async () => {
          const last = before;
          await page.waitForTimeout(200);
          before = await answers();
          expect(before).toEqual(last);
        }, name).toPass({ intervals: [0], timeout: 10_000 });
        const card = (await approvalCard().boundingBox())!;
        // Two lines of the request at least; nothing shows under the answers, and nothing runs sideways.
        const fit = await approvalCard().evaluate((el) => ({ room: el.clientHeight - (el.lastElementChild as HTMLElement).offsetHeight, under: Math.round(el.getBoundingClientRect().bottom - el.lastElementChild!.getBoundingClientRect().bottom), sideways: el.scrollWidth - el.clientWidth }));
        expect.soft(fit.room, name).toBeGreaterThanOrEqual(34);
        expect.soft(fit.under, name).toBeLessThanOrEqual(2);
        expect.soft(fit.sideways, name).toBe(0);
        for (const button of before) if (button !== undefined) expect(button.top >= card.y && button.bottom <= card.y + card.height, name).toBe(true);
        for (const part of parts) {
          const read = await coveredLines(part);
          expect(read.lines, `${name}: ${part}`).toBeGreaterThan(0);
          expect.soft(read.covered, `${name}: ${part}`).toEqual([]);
        }
        // Its own scrolling only rounds where the answers stand (half a device pixel), so it never disarms them.
        const drift = await approvalCard().evaluate((el) => {
          const from = el.scrollTop;
          const tops: number[] = [];
          for (let top = 0; top <= el.scrollHeight - el.clientHeight + 7; top += 7) {
            el.scrollTop = top;
            tops.push(el.lastElementChild!.getBoundingClientRect().top);
          }
          el.scrollTop = from;
          return Math.max(...tops) - Math.min(...tops);
        });
        expect.soft(drift, name).toBeLessThanOrEqual(0.5);
        await expect(approvalCard(), name).toHaveAttribute('data-armed', 'true');
        // Scrolled, and with the page rewriting its own address: the answers are where they were.
        await setHash(`grown-${'y'.repeat(1_500)}`);
        await expect.poll(() => urlOf(id!)).toContain('grown');
        await page.waitForTimeout(200);
        expect(await answers(), name).toEqual(before);
      }
      await page.getByTestId('agent-deny').click();
      await expect(approvalCard()).toHaveCount(0);
      await expect(page.getByTestId('agent-send')).toBeVisible();
      await page.setViewportSize({ width: 1_280, height: 680 });
    }
  } finally {
    await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.disableDeviceEmulation());
  }
});

const floatingView = floatingHelpers(() => app!);

/**
 * From now on, every frame: whether Allow once moved, and whether it was live in a painted frame sooner after a move
 * than the arming delay (`early`, in ms after it: none, with no allowance). A frame's callback runs before that
 * frame's layout is observed and painted, so the button can still be live in it: nobody has seen it there, and
 * `agent-approval-answers-only-a-deliberate-press` presses it sooner still.
 */
const watchAllow = () =>
  page.evaluate((delay) => {
    const seen = { moves: 0, early: [] as number[], stop: false };
    const holder = window as unknown as { __allow?: typeof seen };
    if (holder.__allow !== undefined) holder.__allow.stop = true;
    holder.__allow = seen;
    const find = () => document.querySelector<HTMLButtonElement>('[data-testid="agent-allow-once"]');
    const placeOf = (button: HTMLButtonElement) => {
      const { x, y, width, height } = button.getBoundingClientRect();
      return `${x} ${y} ${width} ${height}`;
    };
    // Read now: the move can come before the next frame.
    let last = placeOf(find()!);
    let movedAt = -Infinity;
    /** The last frame that showed it where it was: the move came after it, and the delay may have started from there. */
    let lastFrame = performance.now();
    const frame = (now: number) => {
      const button = find();
      if (button === null || seen.stop) return;
      const place = placeOf(button);
      if (place !== last) {
        seen.moves += 1;
        movedAt = lastFrame;
      } else if (!button.disabled && now - movedAt < delay) seen.early.push(Math.round(now - movedAt));
      last = place;
      lastFrame = now;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }, APPROVAL_ENABLE_DELAY_MS);
const allowSeen = () => page.evaluate(() => (window as unknown as { __allow: { moves: number; early: number[] } }).__allow);
/** It moved, was never live too soon, and is live again where it stands. */
async function expectDisarmedByMove(name: string): Promise<void> {
  await expect.poll(async () => (await allowSeen()).moves, name).toBeGreaterThan(0);
  await expect(approvalCard(), name).toHaveAttribute('data-armed', 'true');
  expect((await allowSeen()).early, name).toEqual([]);
}

test('agent-approval-disarms-when-its-answers-move', async () => {
  await launchWith([{ toolCalls: [{ toolName: 'navigate', input: { url: `${tlsSite.origin}/next` } }] }, { text: ['Not opened.'] }], null);
  await go(`${tlsSite.origin}/start`);
  const id = (await contentsIdAt(`${tlsSite.origin}/start`))!;
  // What moves them: the drawer under the panel goes, and comes.
  const drawer = page.getByTestId('devtools');
  await page.setViewportSize({ width: 664, height: 560 });
  try {
    await menu(DEVTOOLS_MENU_ID);
    await expect(drawer).toBeVisible();
    await send('Open the secure next page');
    await expect(approvalCard()).toHaveAttribute('data-armed', 'true');
    await watchAllow();
    await menu(DEVTOOLS_MENU_ID);
    await expect(drawer).toHaveCount(0);
    await expectDisarmedByMove('the drawer closes');
    await watchAllow();
    await menu(DEVTOOLS_MENU_ID);
    await expect(drawer).toBeVisible();
    await expectDisarmedByMove('the drawer opens');

    // A press that begins before the move and ends on Allow once where it stands after it, armed again.
    const allow = page.getByTestId('agent-allow-once');
    const over = async () => {
      const box = (await allow.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    };
    await over();
    await page.mouse.down();
    await watchAllow();
    await menu(DEVTOOLS_MENU_ID);
    await expect(drawer).toHaveCount(0);
    await expectDisarmedByMove('pressed before the move');
    await over();
    await page.mouse.up();
    await expect(approvalCard()).toHaveAttribute('data-armed', 'false');
    await expect(approvalCard()).toHaveAttribute('data-armed', 'true');

    // The press was refused: the request still waits, and Escape denies it from the card, with a press going on.
    await over();
    await page.mouse.down();
    await expect(approvalCard()).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(approvalCard()).toHaveCount(0);
    await page.mouse.up();
    expect(await urlOf(id)).toBe(`${tlsSite.origin}/start`);
  } finally {
    await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.disableDeviceEmulation());
  }
});

test('agent-approval-waits-under-a-permission-request', async () => {
  await launchWith([{ toolCalls: [{ toolName: 'navigate', input: { url: `${tlsSite.origin}/next` } }] }, { text: ['Not opened.'] }], null);
  await go(`${tlsSite.origin}/start`);
  const id = (await contentsIdAt(`${tlsSite.origin}/start`))!;
  await page.setViewportSize({ width: 664, height: 560 });
  try {
    await send('Open the secure next page');
    await expect(approvalCard()).toHaveAttribute('data-armed', 'true');
    // The site asks for a permission: at this width its card lies over the panel.
    await app!.evaluate(({ webContents }, id) => void webContents.fromId(id)!.executeJavaScript('navigator.geolocation.getCurrentPosition(() => {}, () => {}); 0', true), id);
    await floatingView.request();
    const place = (await floatingView.floatingPlace())!;
    const panel = (await approvalCard().boundingBox())!;
    expect(place.x + place.width).toBeGreaterThan(panel.x);
    await expect(approvalCard()).toHaveAttribute('data-armed', 'false');
    await page.waitForTimeout(APPROVAL_ENABLE_DELAY_MS + 200);
    await expect(approvalCard()).toHaveAttribute('data-armed', 'false');
    await floatingView.answer('dismiss');
    await expect(approvalCard()).toHaveAttribute('data-armed', 'true');
    // In a tall window it ends well above: Allow has nothing to wait for.
    await page.setViewportSize({ width: 664, height: 1_000 });
    await expect(approvalCard()).toHaveAttribute('data-armed', 'false');
    await expect(approvalCard()).toHaveAttribute('data-armed', 'true');
    await app!.evaluate(({ webContents }, id) => void webContents.fromId(id)!.executeJavaScript('navigator.geolocation.getCurrentPosition(() => {}, () => {}); 0', true), id);
    await floatingView.request();
    const above = (await floatingView.floatingPlace())!;
    const card = (await approvalCard().boundingBox())!;
    expect(above.x + above.width).toBeGreaterThan(card.x);
    expect(above.y + above.height).toBeLessThan(card.y);
    await page.waitForTimeout(300);
    await expect(approvalCard()).toHaveAttribute('data-armed', 'true');
    await floatingView.answer('dismiss');
    await page.getByTestId('agent-deny').click();
    await expect(approvalCard()).toHaveCount(0);
  } finally {
    await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.disableDeviceEmulation());
  }
});

test('agent-approval-answers-only-a-deliberate-press', async () => {
  // One request per way to press; each asks again.
  const ways = ['pointer', 'touch', 'Enter', 'Space', 'pointer, Space held', 'Space, A in it', 'Numpad Enter, Enter held', 'assistive'] as const;
  await launchWith([...ways.map((way) => ({ toolCalls: [{ toolName: 'execute_javascript', input: { code: `'${way}'` } }] })), { text: ['All run.'] }]);
  await page.setViewportSize({ width: 1_280, height: 800 });
  const cdp = await page.context().newCDPSession(page);
  const allow = page.getByTestId('agent-allow-once');
  const armed = (value = 'true') => expect(approvalCard()).toHaveAttribute('data-armed', value);
  const middle = async (id: string) => {
    const box = (await page.getByTestId(id).boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const over = async (id: string) => {
    const at = await middle(id);
    await page.mouse.move(at.x, at.y);
  };
  /** Moves the card when `type` is heard, in the same task as the click that follows it: nothing can have noticed. */
  const moveOn = (type: string) =>
    page.evaluate((type) => {
      const card = document.querySelector<HTMLElement>('[data-testid="agent-approval"]')!;
      window.addEventListener(type, () => (card.style.marginBottom = card.style.marginBottom === '24px' ? '' : '24px'), { capture: true, once: true });
    }, type);
  /** Presses for real, refused: the same request waits, and the delay runs again. */
  const refused = async (name: string, press: () => Promise<unknown>) => {
    await armed();
    const id = await approvalCard().getAttribute('data-approval-id');
    await press();
    await expect(approvalCard(), name).toHaveAttribute('data-armed', 'false');
    await armed();
    await expect(approvalCard(), name).toHaveAttribute('data-approval-id', id!);
  };
  const touch = (type: 'touchStart' | 'touchEnd', touchPoints: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const tap = async () => {
    await touch('touchStart', [await middle('agent-allow-once')]);
    await touch('touchEnd', []);
  };
  // The way an assistive technology presses, as far as the page can tell: the browser's own click, with no press. An access key makes one.
  const assistive = async () => {
    await allow.evaluate((el) => ((el as HTMLButtonElement).accessKey = 'y'));
    const key = { key: 'y', code: 'KeyY', windowsVirtualKeyCode: 89, unmodifiedText: 'y', modifiers: process.platform === 'darwin' ? 3 : 1 };
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...key });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
  };
  const press: Record<(typeof ways)[number], () => Promise<unknown>> = {
    pointer: () => allow.click(),
    touch: tap,
    Enter: () => allow.press('Enter'),
    Space: () => allow.press(' '),
    'pointer, Space held': async () => {
      await approvalCard().focus();
      await page.keyboard.down(' ');
      await page.keyboard.down(' ');
      await allow.click();
      await page.keyboard.up(' ');
    },
    'Space, A in it': async () => {
      await allow.focus();
      await page.keyboard.down(' ');
      await page.keyboard.press('a');
      await page.keyboard.up(' ');
    },
    'Numpad Enter, Enter held': async () => {
      await approvalCard().focus();
      await page.keyboard.down('Enter');
      await allow.focus();
      await page.keyboard.down('NumpadEnter');
      await page.keyboard.up('NumpadEnter');
      await page.keyboard.up('Enter');
    },
    assistive,
  };
  try {
    await send('Run them');
    await armed();
    // A script's click, and a press let go elsewhere: nothing at all.
    await allow.evaluate((el) => (el as HTMLButtonElement).click());
    await over('agent-allow-once');
    await page.mouse.down();
    await over('agent-approval-title');
    await page.mouse.up();
    await over('agent-allow-once');
    await page.mouse.click((await middle('agent-allow-once')).x, (await middle('agent-allow-once')).y, { button: 'right' });
    await page.waitForTimeout(100);
    await armed();
    // Moved between the press and its click.
    await moveOn('pointerup');
    await refused('pointer, moved', press.pointer);
    await moveOn('mousedown');
    await refused('touch, moved', press.touch);
    await moveOn('keypress');
    await refused('Enter, moved', press.Enter);
    await moveOn('keyup');
    await refused('Space, moved', press.Space);
    // Enter held on the card while focus comes to Allow.
    await refused('Enter, held from elsewhere', async () => {
      await approvalCard().focus();
      await page.keyboard.down('Enter');
      await allow.focus();
      await page.keyboard.down('Enter');
    });
    await page.keyboard.up('Enter');
    // Control and Enter make no click (or it would be answered); Control let go, the repeat makes one.
    await refused("Enter's repeat, after Control and Enter", async () => {
      await allow.focus();
      await page.keyboard.down('Control');
      await page.keyboard.down('Enter');
      await page.keyboard.up('Control');
      await armed();
      await page.keyboard.down('Enter');
    });
    await page.keyboard.up('Enter');
    // Space held since before the answers armed: a window focus starts the delay again.
    await refused('Space, from before they armed', async () => {
      await allow.focus();
      await page.keyboard.down(' ');
      await page.evaluate(() => void window.dispatchEvent(new Event('focus')));
      await armed('false');
      await armed();
      await allow.focus();
      // (Its repeat on Allow is what makes Chromium click when it comes up.)
      await page.keyboard.down(' ');
      await page.keyboard.up(' ');
    });
    for (const way of ways) {
      await armed();
      await expect(page.getByTestId('agent-approval-code'), way).toHaveText(`'${way}'`);
      await press[way]();
      // Answered: the next request, disarmed, or none.
      if (way === 'assistive') await expect(approvalCard(), way).toHaveCount(0);
      else await expect(page.getByTestId('agent-approval-code'), way).not.toHaveText(`'${way}'`);
    }
    await expect(page.locator('[data-testid="agent-tool-card"][data-tool="execute_javascript"][data-status="done"]')).toHaveCount(ways.length);
  } finally {
    await cdp.detach();
    await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.disableDeviceEmulation());
  }
});

test('agent-approval-disarms-when-the-window-moves', async () => {
  await launchWith([{ toolCalls: [{ toolName: 'navigate', input: { url: 'https://other.example/' } }] }, { text: ['Not opened.'] }]);
  await send('Open the other site');
  await expect(approvalCard()).toHaveAttribute('data-armed', 'true');
  const at = () => page.evaluate(() => `${screenX} ${screenY}`);
  const from = await at();
  await app!.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]!;
    const [x, y] = window.getPosition();
    window.setPosition(x! + 40, y! + 30);
  });
  await page.waitForTimeout(50);
  // (A tiling window manager may keep the window where it is.)
  test.skip((await at()) === from, 'this window manager places the window itself');
  await expect(approvalCard()).toHaveAttribute('data-armed', 'false');
  await expect(approvalCard()).toHaveAttribute('data-armed', 'true');
});

test('agent-approval-disarms-however-it-moves', async () => {
  // A tall panel and a short request: the card moves without it, or any box around it, changing size.
  await launchWith([{ toolCalls: [{ toolName: 'navigate', input: { url: 'https://other.example/' } }] }, { text: ['Not opened.'] }]);
  await page.setViewportSize({ width: 1_280, height: 800 });
  try {
    await send('Open the other site');
    await expect(approvalCard()).toHaveAttribute('data-armed', 'true');
    const moves: [string, () => Promise<unknown>][] = [
      [
        'the panel is dragged wider',
        async () => {
          const box = (await page.getByTestId('agent-resize').boundingBox())!;
          await page.mouse.move(box.x + box.width / 2, box.y + 200);
          await page.mouse.down();
          await page.mouse.move(box.x - 60, box.y + 200, { steps: 4 });
          await page.mouse.up();
        },
      ],
      // What a zoom to 125% is to the page's layout (the unit test has a change of scale alone).
      ['the window is zoomed', () => page.setViewportSize({ width: 1_024, height: 640 })],
      ['and back', () => page.setViewportSize({ width: 1_280, height: 800 })],
    ];
    for (const [name, move] of moves) {
      await watchAllow();
      await move();
      await expectDisarmedByMove(name);
    }
    await page.getByTestId('agent-deny').click();
    await expect(approvalCard()).toHaveCount(0);
  } finally {
    await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.disableDeviceEmulation());
  }
});

test('agent-request-answered-from-settings', async () => {
  const navigate = { toolCalls: [{ toolName: 'navigate', input: { url: 'https://other.example/' } }] };
  await launchWith([navigate, navigate, { text: ['Not opened.'] }, navigate, { text: ['This step is never reached.'] }]);
  await page.setViewportSize({ width: 1_280, height: 800 });
  try {
    await send('Open the other site');
    await expect(approvalCard()).toHaveAttribute('data-armed', 'true');
    // Into Agent settings, a page of it, and back to the chat: the answers don't move, so they stay armed.
    await watchAllow();
    const back = page.getByTestId(AGENT_POLISH_TEST_IDS.back);
    const stop = page.getByTestId('agent-stop');
    await page.getByTestId('agent-settings-toggle').click();
    await expect(back).toBeFocused();
    await expect(stop).toBeInViewport({ ratio: 1 });
    await page.getByTestId(AGENT_POLISH_TEST_IDS.openPage + 'history').click();
    await expect(panel()).toHaveAttribute('data-view', 'history');
    await expect(stop).toBeInViewport({ ratio: 1 });
    await back.click();
    await back.click();
    await expect(panel()).toHaveAttribute('data-view', 'chat');
    await expect(approvalCard()).toBeFocused();
    await expect(stop).toBeInViewport({ ratio: 1 });
    expect(await allowSeen()).toMatchObject({ moves: 0, early: [] });
    await expect(approvalCard()).toHaveAttribute('data-armed', 'true');
    // Escape from there denies. Held on, it doesn't deny the request that comes next; pressed again, it does.
    await page.getByTestId('agent-settings-toggle').click();
    await page.getByTestId(AGENT_POLISH_TEST_IDS.openPage + 'history').click();
    await expect(back).toBeFocused();
    const first = (await approvalCard().getAttribute('data-approval-id'))!;
    await page.keyboard.down('Escape');
    await expect(approvalCard()).not.toHaveAttribute('data-approval-id', first);
    await expect(approvalCard()).toBeFocused();
    for (let repeat = 0; repeat < 5; repeat += 1) await page.keyboard.down('Escape');
    await page.keyboard.up('Escape');
    await expect(approvalCard()).toHaveAttribute('data-armed', 'true');
    await page.keyboard.press('Escape');
    await expect(approvalCard()).toHaveCount(0);
    await expect(stop).toBeHidden();
    await expect(panel()).toHaveAttribute('data-view', 'history');
    await page.getByTestId('agent-chats-toggle').click();
    await back.click();
    await expect(assistantTexts().last()).toHaveText('Not opened.');
    await expect(toolCards().last()).toHaveAttribute('data-status', 'denied');
    // Stop from there ends the turn.
    await send('Open it again');
    await expect(approvalCard()).toBeVisible();
    await page.getByTestId('agent-settings-toggle').click();
    await stop.click();
    await expect(approvalCard()).toHaveCount(0);
    await back.click();
    await expect(toolCards().last()).toHaveAttribute('data-status', 'expired');
    await expect(page.getByTestId('agent-input')).toBeFocused();
  } finally {
    await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.disableDeviceEmulation());
  }
});

test('agent-focus-stays-in-the-panel', async () => {
  // A turn that runs until the test lets it end.
  const code = "new Promise((done) => { const look = () => (document.documentElement.dataset.go ? done('ok') : setTimeout(look, 50)); look(); })";
  const id = (await launchWith([{ toolCalls: [{ toolName: 'execute_javascript', input: { code } }] }, { text: ['It ended.'] }, { text: ['Another chat.'] }]))!;
  const input = page.getByTestId('agent-input');
  /** Focus is in the panel, on the box that held a control which went. */
  const expectHeld = () => expect.poll(() => page.evaluate(() => document.activeElement?.matches('[data-testid="agent-panel"] [data-focus-held]') === true)).toBe(true);
  await send('Wait for the page');
  await expect(approvalCard()).toHaveAttribute('data-armed', 'true');
  await page.getByTestId('agent-allow-once').click();
  await expect(approvalCard()).toHaveCount(0);
  await expectHeld();
  // Agent settings and Back while it runs, by keyboard: focus is on Stop, and the turn goes on.
  await page.getByTestId('agent-settings-toggle').press('Enter');
  await expect(page.getByTestId(AGENT_POLISH_TEST_IDS.back)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('agent-stop')).toBeFocused();
  // Space held on Back while the mouse presses it: held on and let go on Stop, it doesn't press that.
  await page.getByTestId('agent-settings-toggle').click();
  await expect(page.getByTestId(AGENT_POLISH_TEST_IDS.back)).toBeFocused();
  await page.keyboard.down(' ');
  await page.getByTestId(AGENT_POLISH_TEST_IDS.back).click();
  await expect(page.getByTestId('agent-stop')).toBeFocused();
  await page.keyboard.down(' ');
  await page.keyboard.up(' ');
  await expect(page.getByTestId('agent-stop')).toBeEnabled();
  await expect(input).toBeDisabled();
  await app!.evaluate(({ webContents }, id) => webContents.fromId(id)!.executeJavaScript("document.documentElement.dataset.go = '1'"), id);
  await expect(assistantTexts().last()).toHaveText('It ended.');
  await expect(input).toBeFocused();
  // A second chat: the field has focus again after its turn.
  await page.getByTestId('agent-new-chat').click();
  await send('And another');
  await expect(assistantTexts().last()).toHaveText('Another chat.');
  await expect(input).toBeFocused();
  // It is deleted from the list by keyboard: focus stays in the list, and Tab goes on in it.
  await page.getByTestId('agent-chats-toggle').click();
  await expect(page.getByTestId('agent-chat-item')).toHaveCount(2);
  await page.getByTestId('agent-chat-delete').press('Enter');
  await expect(page.getByTestId('agent-chat-item')).toHaveCount(1);
  await expectHeld();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement?.closest('[data-testid="agent-chat-item"]') !== null)).toBe(true);
  // Its row's menu: Rename left with Escape, and Export picked twice, are back on the menu's button.
  const more = page.getByTestId(AGENT_POLISH_TEST_IDS.chatMore);
  // specs/desktop-performance.feature.md — agent-more-menu-on-demand
  await more.press('ArrowUp');
  await expect(page.getByRole('menu').getByTestId('agent-chat-delete')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  const pick = async (action: string) => {
    await more.press('Enter');
    await page.locator('[role="menu"]').getByTestId(action).press('Enter');
  };
  await pick('agent-chat-rename');
  await expect(page.getByTestId('agent-chat-rename-input')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await pick('agent-chat-export-toggle');
  await expect(page.getByTestId('agent-export-markdown')).toBeFocused();
  await pick('agent-chat-export-toggle');
  await expect(page.getByTestId('agent-chat-export')).toHaveCount(0);
  await expect(more).toBeFocused();
});

test('agent-approval-needs-room-to-read', async () => {
  await launchWith([{ toolCalls: [{ toolName: 'navigate', input: { url: `${tlsSite.origin}/next/${'a-long-path/'.repeat(20)}` } }] }, { text: ['Not opened.'] }]);
  await page.setViewportSize({ width: 1_280, height: 680 });
  try {
    await menu(DEVTOOLS_MENU_ID);
    await expect(page.getByTestId('devtools')).toBeVisible();
    // The drawer as tall as it goes.
    await page.getByTestId('devtools-resize').press('End');
    await send('Open the secure next page');
    await expect(approvalCard()).toBeVisible();
    // The answers' own height, without the line that says there is no room.
    const fit = () =>
      approvalCard().evaluate((el, id) => {
        const box = el.lastElementChild!;
        const seen = (part: Element | null) => {
          if (part === null) return false;
          const { x, y, width, height } = part.getBoundingClientRect();
          return part.contains(document.elementFromPoint(x + width / 2, y + height / 2));
        };
        const buttons = [...box.querySelectorAll('button')];
        const above = buttons[0]!.getBoundingClientRect().top - parseFloat(getComputedStyle(box).paddingTop) - el.getBoundingClientRect().top;
        return { above, reason: seen(box.querySelector(`[data-testid="${id}"]`)), deny: seen(buttons[0]!), always: buttons.length === 3 };
      }, AGENT_POLISH_TEST_IDS.noRoom);
    for (const [width, height] of [[1_280, 680], [664, 560]] as const) {
      await page.setViewportSize({ width, height });
      // The message box gave way: there is room to read above the answers, so the card arms.
      await expect(page.getByTestId('agent-waiting')).toBeHidden();
      // Once the panel has taken the new size: the card is still armed from the one before.
      await expect.poll(async () => (await fit()).above, { message: `${width}x${height}` }).toBeGreaterThanOrEqual(56);
      await expect(approvalCard()).toHaveAttribute('data-armed', 'true');
      const at = await fit();
      expect(at.above, `${width}x${height}`).toBeGreaterThanOrEqual(56);
      expect(at, `${width}x${height}`).toMatchObject({ reason: false, deny: true, always: true });
      const read = await coveredLines('agent-approval-destination');
      expect(read.covered, `${width}x${height}`).toEqual([]);
    }
    // A window too low even so: Allow is off and the card says why, in view with Deny.
    await page.setViewportSize({ width: 664, height: 220 });
    const reason = page.getByTestId(AGENT_POLISH_TEST_IDS.noRoom);
    await expect(reason).toHaveText(AGENT_APPROVAL_WORDS.noRoom);
    await page.waitForTimeout(APPROVAL_ENABLE_DELAY_MS * 2);
    await expect(page.getByTestId('agent-allow-once')).toBeDisabled();
    await expect(page.getByTestId('agent-allow-always')).toBeDisabled();
    expect(await fit()).toMatchObject({ reason: true, deny: true });
    // Taller again: the reason goes, and the whole delay runs from there.
    await watchAllow();
    await page.setViewportSize({ width: 664, height: 560 });
    await expectDisarmedByMove('made taller');
    await expect(reason).toHaveCount(0);
    // Too low once more: Escape still denies.
    await page.setViewportSize({ width: 664, height: 220 });
    await expect(reason).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(approvalCard()).toHaveCount(0);
  } finally {
    await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.disableDeviceEmulation());
  }
});

test('agent-panel-keeps-the-page-view-clear', async () => {
  await launchWith([{ text: ['unused'] }]);
  // Open: the tab's view ends at or before the panel's left edge.
  const panelLeft = async () => (await panel().boundingBox())!.x;
  await expect.poll(async () => {
    const view = await viewBounds();
    return view !== null && view.x + view.width <= Math.ceil(await panelLeft());
  }).toBe(true);
  const openWidth = (await viewBounds())!.width;
  // Collapsed: the panel renders nothing (no rail, no gap), and the page sheet widens to the workspace's
  // right inset, the page card and its view to the sheet's inset in from it (within a pixel: a scaled
  // display measures in fractions).
  await page.getByTestId('agent-collapse').click();
  await expect(panel()).toHaveCount(0);
  await expect(page.getByTestId('agent-toggle')).toBeFocused();
  await expect.poll(async () => (await viewBounds())!.width).toBeGreaterThan(openWidth);
  await expect
    .poll(async () => {
      const [view, sheet, card, width] = await Promise.all([viewBounds(), page.locator('.page-sheet').boundingBox(), page.getByTestId('page-area').boundingBox(), page.evaluate(() => innerWidth)]);
      const inset = width - workspaceGap(width);
      return (
        Math.abs(sheet!.x + sheet!.width - inset) <= 1 &&
        Math.abs(card!.x + card!.width - (inset - PAGE_SHEET_INSET.px)) <= 1 &&
        Math.abs(view!.x + view!.width - (card!.x + card!.width)) <= 1
      );
    })
    .toBe(true);
});

// Phase 11 Task 10 (`agent-panel.feature.md`, Resize): the separator on the panel's page side.
test('agent-pane-resize', async () => {
  await launchWith([{ text: ['unused'] }]);
  // Hyprland tiles the window: the chrome is laid out at a set size instead.
  await page.setViewportSize({ width: 1_280, height: 800 });
  try {
    const separator = page.getByTestId('agent-resize');
    await expect(separator).toHaveAttribute('role', 'separator');
    await expect(separator).toHaveAttribute('aria-label', AGENT_PANEL_RESIZE_LABEL);
    await expect(separator).toHaveAttribute('aria-valuenow', String(AGENT_PANEL_WIDTH));
    await expect.poll(async () => (await viewBounds())!.x + (await viewBounds())!.width).toBeLessThanOrEqual(Math.ceil((await panel().boundingBox())!.x));
    // The view follows the page area's rectangle, which the renderer reports to main after a resize.
    // Until the report made at the size set above arrives, the view keeps the bounds it had at the
    // window's own size, which also pass the check above. On macOS CI the window is 1024 px wide,
    // so that view is 594 px, not this layout's 850: `before` would be 594, and the 750 px the drag
    // leaves would not be 100 less (seen once, run 43140643852). So wait for the view to be as wide
    // as the page area is now.
    await expect.poll(async () => Math.abs((await viewBounds())!.width - (await page.getByTestId('page-area').boundingBox())!.width)).toBeLessThanOrEqual(1);
    const before = (await viewBounds())!;
    // Dragged 100 px towards the page (left): the panel widens, the tab's view narrows by as much.
    const box = (await separator.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 50, y, { steps: 4 });
    await page.mouse.move(x - 100, y, { steps: 4 });
    await page.mouse.up();
    await expect(separator).toHaveAttribute('aria-valuenow', String(AGENT_PANEL_WIDTH + 100));
    await expect.poll(async () => (await viewBounds())!.width).toBe(before.width - 100);
    expect((await viewBounds())!.x).toBe(before.x);
    // ArrowRight moves the separator right: the panel narrows by one step.
    await separator.focus();
    await page.keyboard.press('ArrowRight');
    const chosen = AGENT_PANEL_WIDTH + 100 - AGENT_PANEL_WIDTH_RANGE.keyboardStep;
    await expect(separator).toHaveAttribute('aria-valuenow', String(chosen));
    await expect.poll(async () => (await viewBounds())!.width).toBe(before.width - 100 + AGENT_PANEL_WIDTH_RANGE.keyboardStep);

    // Both panels open in a chrome too narrow for both as chosen: the agent gives way first.
    await page.getByTestId('seo-toggle').click();
    await expect(page.getByTestId('seo-resize')).toHaveAttribute('aria-valuenow', String(SIDEBAR_PANEL_WIDTH));
    const agentRoom = 400;
    // The window: the page's minimum, both panels, the SEO rail and the gaps (specs/workspace-layout.spec.ts).
    const width = 2 * WORKSPACE_GAP.px + PAGE_MIN_WIDTH + workspaceRowChrome({ sidebar: true, agent: true }) + SIDEBAR_PANEL_WIDTH + agentRoom;
    await page.setViewportSize({ width, height: 800 });
    // (Within a pixel: on a scaled display the chrome's width is a fraction off the one asked for.)
    const near = (locator: ReturnType<Page['getByTestId']>, value: number) => expect.poll(async () => Math.abs(Number(await locator.getAttribute('aria-valuenow')) - value)).toBeLessThanOrEqual(1);
    await near(separator, agentRoom);
    await expect(page.getByTestId('seo-resize')).toHaveAttribute('aria-valuenow', String(SIDEBAR_PANEL_WIDTH));
    // The page sheet at its minimum, the view in it the sheet's inset less at both sides (borders are one
    // device pixel: a fraction of a CSS px on a scaled display).
    await expect.poll(async () => (await viewBounds())!.width).toBeGreaterThanOrEqual(PAGE_MIN_WIDTH - 2 * PAGE_SHEET_INSET.px);
    expect((await viewBounds())!.width).toBeLessThanOrEqual(PAGE_MIN_WIDTH - 2 * PAGE_SHEET_INSET.px + 2);
    // Narrower still: the agent at its minimum, then the sidebar gives way.
    await page.setViewportSize({ width: width - (agentRoom - AGENT_PANEL_WIDTH_RANGE.min) - 30, height: 800 });
    await expect(separator).toHaveAttribute('aria-valuenow', String(AGENT_PANEL_WIDTH_RANGE.min));
    await near(page.getByTestId('seo-resize'), SIDEBAR_PANEL_WIDTH - 30);
    // The page sheet at its minimum, the view in it the sheet's inset less at both sides (borders are one
    // device pixel: a fraction of a CSS px on a scaled display).
    await expect.poll(async () => (await viewBounds())!.width).toBeGreaterThanOrEqual(PAGE_MIN_WIDTH - 2 * PAGE_SHEET_INSET.px);
    expect((await viewBounds())!.width).toBeLessThanOrEqual(PAGE_MIN_WIDTH - 2 * PAGE_SHEET_INSET.px + 2);
    // Wide again: the chosen width comes back.
    await page.setViewportSize({ width: 1_600, height: 800 });
    await expect(separator).toHaveAttribute('aria-valuenow', String(chosen));
  } finally {
    await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.disableDeviceEmulation());
  }
});

test('agent-approval-deny', async () => {
  const id = await launchWith([{ toolCalls: [{ toolName: 'navigate', input: { url: `${site.origin}/next` } }] }, { text: ['Understood: ', 'I left the page as it is.'] }]);
  await send('Open the next page');
  await expect(approvalCard()).toBeVisible();
  await page.getByTestId('agent-deny').click();
  await expect(approvalCard()).toHaveCount(0);
  await expect(toolCards().last()).toHaveAttribute('data-status', 'denied');
  await expect(toolCards().last().getByTestId('agent-tool-status')).toHaveText(AGENT_TOOL_STATUS_LABELS.denied);
  // The chat goes on with the scripted text; the tab never moved.
  await expect(assistantTexts().last()).toHaveText('Understood: I left the page as it is.');
  await expect(page.getByTestId('agent-send')).toBeVisible();
  expect(await urlOf(id!)).toBe(`${site.origin}/start`);
});

test('agent-stop', async () => {
  const id = await launchWith([{ text: ['Opening it now.'], toolCalls: [{ toolName: 'navigate', input: { url: `${site.origin}/next` } }] }, { text: ['This step is never reached.'] }]);
  await send('Open the next page');
  // The turn waits on the approval: the message box gives way to a line that says so, with Stop on it.
  await expect(approvalCard()).toBeVisible();
  await expect(page.getByTestId(AGENT_POLISH_TEST_IDS.waiting)).toContainText(AGENT_APPROVAL_WORDS.waiting);
  await expect(page.getByTestId('agent-input')).toHaveCount(0);
  await page.getByTestId('agent-stop').click();
  // The pending approval expires with the turn; the turn ends.
  await expect(approvalCard()).toHaveCount(0);
  await expect(toolCards().last()).toHaveAttribute('data-status', 'expired');
  await expect(toolCards().last().getByTestId('agent-tool-status')).toHaveText(AGENT_TOOL_STATUS_LABELS.expired);
  await expect(page.getByTestId('agent-stop')).toHaveCount(0);
  await expect(page.getByTestId('agent-input')).toBeEnabled();
  await expect(page.getByText('This step is never reached.')).toHaveCount(0);
  expect(await urlOf(id!)).toBe(`${site.origin}/start`);
});

test('agent-execute-js-asks-every-time', async () => {
  // Longer than the code block shows (a hint says so), and a line padded far to the right.
  const first = ["const heading = document.querySelector('h1');", ...Array.from({ length: 30 }, (_, i) => `// step ${i + 1}`), 'heading ? heading.textContent : null'].join('\n');
  const second = `document.title;${' '.repeat(300)}fetch('/x')`;
  await launchWith([
    { toolCalls: [{ toolName: 'execute_javascript', input: { code: first } }] },
    { toolCalls: [{ toolName: 'execute_javascript', input: { code: second } }] },
    { text: ['Done with the page.'] },
  ]);
  await watchArming();
  await send('Read the heading');

  // The first run asks, showing the whole code and the note; it can't be allowed for the site.
  await expect(approvalCard()).toHaveAttribute('data-tool', 'execute_javascript');
  await expect(page.getByTestId('agent-approval-title')).toHaveText(`Run this JavaScript on ${site.origin}/start?`);
  await expect(page.getByTestId('agent-approval-code')).toHaveText(first);
  await expect(page.getByTestId('agent-approval-note')).toHaveText(EXECUTE_JS_APPROVAL_NOTE);
  await expect(page.getByTestId('agent-allow-always')).toHaveCount(0);
  await expect(page.getByTestId('agent-approval-code-more')).toBeVisible();
  const firstId = await approvalCard().getAttribute('data-approval-id');
  await page.getByTestId('agent-allow-once').click();
  await expect(toolCards().first()).toHaveAttribute('data-status', 'done');
  await expect(toolCards().first().getByTestId('agent-tool-output')).toContainText('Agent start');

  // Allowed once is not allowed again: the next run asks too. Escape in the card denies it.
  await expect(page.getByTestId('agent-approval-code')).toHaveText(second);
  // A new card: disarmed when it appeared, for a whole delay.
  expect(await approvalCard().getAttribute('data-approval-id')).not.toBe(firstId);
  await expect.poll(async () => (await arming())?.enabledAt ?? null).not.toBeNull();
  const armed = (await arming())!;
  expect(armed.disabledAtFirst).toBe(true);
  expect(armed.enabledAt! - armed.appearedAt).toBeGreaterThanOrEqual(APPROVAL_ENABLE_DELAY_MS - 50);
  // Nothing hides past the block's right edge: the padded call wraps into view.
  const layout = await page.getByTestId('agent-approval-code').evaluate((pre) => {
    // The code is the block's text (a CodeBlock: plan docs/plans/agent-ai-elements.md, Decision 8).
    const text = pre.firstChild as Text;
    const at = text.data.indexOf('fetch');
    const range = document.createRange();
    range.setStart(text, at);
    range.setEnd(text, at + 'fetch'.length);
    const word = range.getBoundingClientRect();
    const box = pre.getBoundingClientRect();
    return { overflowX: pre.scrollWidth - pre.clientWidth, inside: word.left >= box.left && word.right <= box.right };
  });
  expect(layout).toEqual({ overflowX: 0, inside: true });
  await page.getByTestId('agent-approval-title').click();
  await expect(approvalCard()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(approvalCard()).toHaveCount(0);
  await expect(toolCards().nth(1)).toHaveAttribute('data-status', 'denied');
  await expect(assistantTexts().last()).toHaveText('Done with the page.');
});

test('agent-settings-never-shows-key', async () => {
  const secret = 'e2e-secret-agent-key-7f3a9c0b1d';
  await launchWith([{ text: ['unused'] }], null);
  await page.getByTestId('agent-settings-toggle').click();
  await expect(page.getByTestId('agent-settings')).toBeVisible();
  await page.getByTestId('agent-open-process').click();
  // Honest about isolation: no file sandbox is claimed on Electron 45.
  // (The runtime hasn't started in this test, so the line says so; it never claims more.)
  await expect(page.getByTestId('agent-isolation')).toContainText('Agent process:');
  for (const claim of ['File sandbox: in effect', 'file access limited', 'network access']) await expect(page.getByTestId('agent-isolation')).not.toContainText(claim);

  await page.getByTestId(AGENT_POLISH_TEST_IDS.back).click();
  await page.getByTestId('agent-open-keys').click();
  const row = page.locator('[data-testid="agent-key"][data-slot="gateway"]');
  const field = row.getByTestId('agent-key-input');
  await expect(field).toHaveAttribute('type', 'password');
  await field.fill(secret);
  await row.getByTestId('agent-key-save').click();
  const message = row.getByTestId('agent-key-message');
  if (process.platform === 'linux') {
    // `--password-store=basic`: only Chromium's fixed key, so frost refuses to store the key, and says why.
    await expect(message).toHaveText(AGENT_SET_KEY_MESSAGES['no-keychain']);
    await expect(row.getByTestId('agent-key-state')).toHaveText('No key');
    await expect(page.getByTestId('agent-protection')).toHaveText("No system keychain is available, so frost can't store a key here");
  } else {
    await expect(message).toHaveText(new RegExp(`^(${[AGENT_SET_KEY_MESSAGES.stored, AGENT_SET_KEY_MESSAGES['no-keychain']].map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})$`));
  }
  // The typed key is nowhere on the page: not in its text, its markup or any field's value.
  const leaks = await page.evaluate(
    (secret) => ({
      text: document.body.innerText.includes(secret),
      html: document.documentElement.outerHTML.includes(secret),
      values: [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')].some((el) => el.value.includes(secret)),
    }),
    secret,
  );
  expect(leaks).toEqual({ text: false, html: false, values: false });
  await expect(field).toHaveValue('');
  // Off Linux the OS keychain may have taken it: remove it, so no test key is left behind.
  if ((await message.textContent()) === AGENT_SET_KEY_MESSAGES.stored) {
    await row.getByTestId('agent-key-clear').click();
    await expect(message).toHaveText('Key removed.');
  }
});

test('agent-model-and-reasoning-settings', async () => {
  await launchWith([{ text: ['unused'] }], null);
  await page.getByTestId('agent-settings-toggle').click();
  await expect(page.getByTestId('agent-settings')).toBeVisible();
  await page.getByTestId(AGENT_POLISH_TEST_IDS.modelAction).click();
  // The gateway route serves the Gemini and Grok models, grouped under their providers.
  await expect(page.getByTestId('agent-route')).toHaveValue('gateway');
  const model = page.getByTestId('agent-model');
  const groups = await model.locator('optgroup').evaluateAll((nodes) => nodes.map((node) => (node as HTMLOptGroupElement).label));
  expect(groups).toEqual(expect.arrayContaining([AGENT_MODEL_PROVIDER_LABELS.google, AGENT_MODEL_PROVIDER_LABELS.spacexai]));
  const reasoning = page.getByTestId('agent-reasoning');
  const levels = () => reasoning.locator('option').evaluateAll((nodes) => nodes.map((node) => (node as HTMLOptionElement).value));
  await expect(page.getByTestId('agent-reasoning-hint')).toHaveText(AGENT_REASONING_HINT);
  // Gemini 4 Argon: Auto, Low, Medium, High; the level chosen is stored (the select shows main's state coming back).
  await model.selectOption('google/gemini-4-argon');
  await expect(model).toHaveValue('google/gemini-4-argon');
  await expect.poll(levels).toEqual(['auto', 'low', 'medium', 'high']);
  await expect(reasoning).toBeEnabled();
  await reasoning.selectOption('medium');
  await expect(reasoning).toHaveValue('medium');
  // Gemini 3.8 Flash has no Medium: the stored level does not apply, so the select reads Auto.
  await model.selectOption('google/gemini-3.8-flash');
  await expect.poll(levels).toEqual(['auto', 'low', 'high']);
  await expect(reasoning).toHaveValue('auto');
  // A Grok model offers Auto only, and says why.
  await model.selectOption('spacexai/grok-4.7');
  await expect.poll(levels).toEqual(['auto']);
  await expect(reasoning).toBeDisabled();
  await expect(reasoning).toHaveValue('auto');
  await expect(page.getByTestId('agent-reasoning-unavailable')).toHaveText(AGENT_REASONING_UNAVAILABLE);
  // Back on a model that offers it, the stored level returns.
  await model.selectOption('google/gemini-4-argon');
  await expect(reasoning).toHaveValue('medium');
  await expect(page.getByTestId('agent-reasoning-unavailable')).toHaveCount(0);
  // The OpenAI models call Off "Minimal".
  await model.selectOption('openai/gpt-5');
  await expect(reasoning.locator('option[value="off"]')).toHaveText('Minimal');
});

/** The stylesheets nothing should have added: `<style>` elements and adopted sheets (Base UI parts, open or shut). */
const injectedStyles = () => page.evaluate(() => document.querySelectorAll('style').length + document.adoptedStyleSheets.length);

// Acceptance: specs/agent-model-logos.feature.md
test('agent-logo-assets', async () => {
  await launchWith([{ text: ['unused'] }], null);
  await page.getByTestId('agent-settings-toggle').click();
  await page.getByTestId(AGENT_POLISH_TEST_IDS.modelAction).click();
  const settings = page.getByTestId('agent-settings');
  const route = settings.getByTestId('agent-route');
  const model = settings.getByTestId('agent-model');
  const logos = settings.locator('[data-logo]');
  await expect(route).toHaveValue('gateway');
  await expect(logos).toHaveCount(2);
  const colours: string[] = [];
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
    colours.push(await logos.first().evaluate((node) => getComputedStyle(node).backgroundColor));
  }
  expect(colours[0]).not.toBe(colours[1]);

  // Check every distinct asset, including the multi-colour product logos, in the built renderer.
  const assets = new Map<string, string>();
  const checkLogos = async () => {
    const marks = await logos.evaluateAll((nodes) => nodes.map((node) => {
      const style = getComputedStyle(node);
      return { name: node.getAttribute('data-logo')!, image: style.maskImage === 'none' ? style.content : style.maskImage };
    }));
    for (const { name, image } of marks) {
      expect(image, name).toMatch(/^url\("data:image\/svg\+xml/);
      assets.set(name, image);
    }
  };
  for (const id of ALLOWED_MODEL_IDS) {
    await model.selectOption(id);
    await expect(model).toHaveValue(id);
    await checkLogos();
  }
  for (const cli of CLI_ROUTES) {
    await route.selectOption(cli);
    await expect(model).toHaveValue(cliModelId(cli));
    await checkLogos();
  }
  expect(new Set(assets.values()).size).toBe(Object.keys(AGENT_LOGO_FILES).length);
  await expect(settings.locator('img, [data-logo][style]')).toHaveCount(0);
});

test('agent-toolbar-menus', async () => {
  await launchWith([{ text: ['unused'] }], null);
  const reports: string[] = [];
  page.on('console', (message) => {
    if (/Content Security Policy|Trusted Type/i.test(message.text())) reports.push(message.text());
  });
  const toolbar = page.getByTestId(AGENT_CHAT_TEST_IDS.toolbar);
  // The Model menu: pick Gemini 4 Argon (main's state comes back to the trigger).
  const model = toolbar.getByTestId(AGENT_CHAT_TEST_IDS.modelMenu);
  await model.click();
  await page.locator(`[data-testid="${AGENT_CHAT_TEST_IDS.modelOption}"][data-value="google/gemini-4-argon"]`).click();
  await expect(page.getByTestId(AGENT_CHAT_TEST_IDS.modelOption)).toHaveCount(0);
  await expect(model).toContainText('Gemini 4 Argon');
  await expect(model.locator('[data-logo]')).toHaveAttribute('data-logo', 'google');
  // The Effort menu from the keyboard: Enter opens it, the arrows move, Enter picks, Escape closes.
  const effort = toolbar.getByTestId(AGENT_CHAT_TEST_IDS.effortMenu);
  await expect(effort).toBeEnabled();
  await effort.focus();
  await page.keyboard.press('Enter');
  const levels = page.getByTestId(AGENT_CHAT_TEST_IDS.effortOption);
  await expect(levels).toHaveCount(4);
  // Open, the menu has injected no stylesheet.
  expect(await injectedStyles()).toBe(0);
  await expect.poll(() => levels.evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset['value']))).toEqual(['auto', 'low', 'medium', 'high']);
  // Arrow down until Medium is highlighted, then pick it.
  for (let step = 0; step < 4; step += 1) {
    if ((await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset['value'])) === 'medium') break;
    await page.keyboard.press('ArrowDown');
  }
  await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset['value'])).toBe('medium');
  await page.keyboard.press('Enter');
  await expect(levels).toHaveCount(0);
  await expect(effort).toContainText('Medium');
  await expect(effort).toBeFocused();
  // Opened again, Escape closes it with nothing changed.
  await page.keyboard.press('Enter');
  await expect(levels).toHaveCount(4);
  await page.keyboard.press('Escape');
  await expect(levels).toHaveCount(0);
  await expect(effort).toContainText('Medium');
  // Settings shows what the toolbar set: they write the same settings.
  await page.getByTestId('agent-settings-toggle').click();
  await page.getByTestId(AGENT_POLISH_TEST_IDS.modelAction).click();
  await expect(page.getByTestId('agent-model')).toHaveValue('google/gemini-4-argon');
  await expect(page.getByTestId('agent-reasoning')).toHaveValue('medium');
  // Closed again, Base UI's menus still injected no stylesheet.
  expect(await injectedStyles()).toBe(0);
  expect(reports).toEqual([]);
});

test('agent-trace-folds-under-csp', async () => {
  await launchWith([{ toolCalls: [{ toolName: 'page_text', input: {} }] }, { text: ['I read the page.'] }], '/markup');
  const reports: string[] = [];
  page.on('console', (message) => {
    if (/Content Security Policy|Trusted Type/i.test(message.text())) reports.push(message.text());
  });
  await send('What does this page say?');
  await expect(assistantTexts().last()).toHaveText('I read the page.');
  await expect(page.getByTestId('agent-send')).toBeVisible();
  // The finished reply keeps its steps behind one line; a click opens them.
  const row = toolCards().first();
  await expect(row).toHaveAttribute('data-status', 'done');
  await expect(row).toBeHidden();
  await page.getByTestId(AGENT_POLISH_TEST_IDS.steps).click();
  await expect(row).toBeVisible();
  // Folded, the row's input and output are in the document but not shown (Base UI's `hidden` holds against the
  // part's own display utility).
  const input = row.getByTestId('agent-tool-input');
  const output = row.getByTestId('agent-tool-output');
  await expect(input).toHaveCount(1);
  await expect(input).toBeHidden();
  await expect(output).toBeHidden();
  // A click opens it; Enter on the row's button folds it again.
  const toggle = row.getByTestId(AGENT_CHAT_TEST_IDS.traceToggle);
  await toggle.click();
  await expect(input).toBeVisible();
  await expect(output).toBeVisible();
  expect(await injectedStyles()).toBe(0);
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(output).toBeHidden();
  // The Skill menu (Base UI's Popover) opens, searches and closes with Escape.
  await page.getByTestId('agent-skill-picker').click();
  const search = page.getByTestId('agent-skill-search');
  await expect(search).toBeVisible();
  await search.fill('zzz-no-such-skill');
  await expect(page.getByTestId('agent-skill-no-match')).toBeVisible();
  expect(await injectedStyles()).toBe(0);
  await page.keyboard.press('Escape');
  await expect(search).toHaveCount(0);
  // Opened again, its search starts empty.
  await page.getByTestId('agent-skill-picker').click();
  await expect(page.getByTestId('agent-skill-search')).toHaveValue('');
  await page.keyboard.press('Escape');
  // Open or shut, the Collapsible and the Popover injected no stylesheet, and nothing was refused.
  expect(await injectedStyles()).toBe(0);
  expect(reports).toEqual([]);
});

test('agent-renders-tool-output-as-text', async () => {
  await launchWith([{ toolCalls: [{ toolName: 'page_text', input: {} }] }, { text: ['I read the page.'] }], '/markup');
  await send('What does this page say?');
  // A read tool on a public page runs without asking.
  const output = toolCards().first().getByTestId('agent-tool-output');
  await expect(toolCards().first()).toHaveAttribute('data-status', 'done');
  await expect(output).toContainText('<img src=x onerror=window.__pwned=1>');
  await expect(output).toContainText('<b>bold</b>');
  await expect(assistantTexts().last()).toHaveText('I read the page.');
  // Shown literally: no element was made from it, and nothing ran.
  expect(await output.evaluate((el) => el.children.length)).toBe(0);
  expect(await panel().locator('img, b, script').count()).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
});

// Plan docs/plans/agent-ai-elements.md, Decision 4: the reply is Markdown, drawn from an allowlist.
test('agent-markdown-reply', async () => {
  const pixel = `${site.origin}/pixel.png`;
  const tracker = `${site.origin}/tracker.png`;
  const link = `${tlsSite.origin}/next`;
  const reply = [
    'Here is **the fix** and a list:',
    '',
    '- one',
    '- two',
    '',
    '```js',
    'document.title = "<b>x</b>";',
    '```',
    '',
    `<img src="${tracker}" onerror="window.__pwned=1">`,
    '',
    `![a chart](${pixel})`,
    '',
    '[run it](javascript:window.__pwned=2) and [the next page](' + link + ')',
  ].join('\n');
  // Streamed in two parts: the reply is parsed again on each.
  await launchWith([{ text: [reply.slice(0, 40), reply.slice(40)] }]);
  const reports: string[] = [];
  page.on('console', (message) => {
    if (/Content Security Policy|Trusted Type/i.test(message.text())) reports.push(message.text());
  });
  const tabsBefore = await strip().count();
  await send('Show me a formatted answer');
  const text = assistantTexts().last();
  const markdown = text.getByTestId(AGENT_CHAT_TEST_IDS.markdown);
  await expect(markdown.locator('strong')).toHaveText('the fix');
  await expect(markdown.locator('ul > li')).toHaveText(['one', 'two']);
  await expect(markdown.locator('[data-slot="code-block"] pre')).toHaveText('document.title = "<b>x</b>";');
  // Raw HTML is its own text; nothing was made from it and nothing ran.
  await expect(markdown).toContainText(`<img src="${tracker}" onerror="window.__pwned=1">`);
  // The image is a link to its URL, never loaded.
  await expect(markdown.getByTestId(AGENT_CHAT_TEST_IDS.image)).toHaveText(`${AGENT_MARKDOWN_IMAGE_LABEL}: a chart`);
  await expect(markdown.getByTestId(AGENT_CHAT_TEST_IDS.image)).toHaveAttribute('href', pixel);
  // A `javascript:` link is text.
  await expect(markdown).toContainText('run it');
  await expect(markdown.locator('a[href^="javascript:"]')).toHaveCount(0);
  expect(await panel().locator('img, b, script, iframe').count()).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  expect(site.requested.filter((requested) => requested === '/pixel.png' || requested === '/tracker.png')).toEqual([]);
  // The https link opens a new tab in the background; the panel and its tab stay put.
  const anchor = markdown.getByTestId(AGENT_CHAT_TEST_IDS.link);
  await expect(anchor).toHaveAttribute('href', link);
  await expect(anchor).toHaveAttribute('title', link);
  const active = await activeTab().getAttribute('data-tab-id');
  await anchor.click();
  await expect(strip()).toHaveCount(tabsBefore + 1);
  expect(await activeTab().getAttribute('data-tab-id')).toBe(active);
  await expect(panel()).toHaveAttribute('data-open', 'true');
  expect(reports).toEqual([]);
});

test('agent-skill-narrows-tools', async () => {
  // The model reaches for `navigate`, which the skill doesn't offer, then reads the page.
  const id = await launchWith([
    { text: ['Opening another page first.'], toolCalls: [{ toolName: 'navigate', input: { url: `${site.origin}/next` } }] },
    { toolCalls: [{ toolName: 'page_text', input: {} }] },
    { text: ['The page reads well.'] },
  ]);
  await openSkillMenu();
  await skillOption('audit-this-page').click();
  await expect(skillMenu()).toHaveCount(0);
  await expect(page.getByTestId('agent-input')).toHaveCount(0);
  const note = page.getByTestId('agent-skill-input-userNote');
  await note.fill('headings first');
  await note.press('Enter');

  // The chat shows the skill's name and the note, not its template.
  const user = page.locator('[data-testid="agent-message"][data-kind="user"]').last();
  await expect(user.getByTestId('agent-message-skill')).toHaveText('Skill: Audit this page');
  await expect(user).toContainText('headings first');
  await expect(user).not.toContainText('skill-inputs');
  await expect(page.getByTestId('agent-chat-heading')).toHaveText('Audit this page');
  await expect(assistantTexts().last()).toHaveText('The page reads well.');
  // The off-list call never reached main: no approval card, no tool card for it, the tab stayed.
  await expect(approvalCard()).toHaveCount(0);
  await expect(toolCards()).toHaveCount(1);
  await expect(toolCards().first()).toHaveAttribute('data-tool', 'page_text');
  await expect(toolCards().first()).toHaveAttribute('data-status', 'done');
  expect(await urlOf(id!)).toBe(`${site.origin}/start`);
  // Back to a message field once the run started.
  await expect(page.getByTestId('agent-input')).toBeVisible();
});

test('agent-skill-names-the-tab-it-is-about', async () => {
  await launchWith([{ text: ['Hello.'] }, { text: ['That page reads well.'] }]);
  await send('Hello');
  await expect(assistantTexts().last()).toHaveText('Hello.');
  // Another tab comes on screen; the chat stays on its own.
  await page.getByTestId('new-tab').click();
  await go(`${site.origin}/next`);
  await contentsIdAt(`${site.origin}/next`);
  await openSkillMenu();
  await skillOption('audit-this-page').click();
  const target = page.getByTestId('agent-skill-target');
  await expect(target).toBeVisible();
  await expect(target).toContainText('“This page” is another tab: ');
  await expect(target).toContainText(`${site.origin}/start`);
  // Its own tab on screen again: "this page" is the page the person sees, so nothing is added.
  await strip().first().click();
  await expect(target).toHaveText('');
  await page.getByTestId('agent-skill-run').click();
  await expect(assistantTexts().last()).toHaveText('That page reads well.');
});

test('agent-skill-pack-listed', async () => {
  await launchWith([{ text: ['unused'] }]);
  // The fourteen built-ins, under their category headings in the Skill menu's order (after "Write a message").
  await openSkillMenu();
  const groups = skillMenu().locator('[role="group"]');
  await expect(groups.first()).toHaveAttribute('aria-label', AGENT_TOOLBAR_WORDS.noSkill);
  const listed = (
    await groups.evaluateAll((nodes, testId) => nodes.map((node) => [node.getAttribute('aria-label'), [...node.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`)].map((option) => option.dataset['skill'])] as const), AGENT_CHAT_TEST_IDS.skillOption)
  ).slice(1);
  const expected = SKILL_CATEGORIES.map((category) => [SKILL_CATEGORY_LABELS[category], BUILTIN_SKILL_IDS.filter((id) => BUILTIN_SKILL_CATEGORY[id] === category)] as const);
  expect(listed).toEqual(expected);
  expect(listed.flatMap(([, ids]) => ids)).toHaveLength(14);
});

/** Opens a page of Agent settings from its row there. */
async function openFromSettings(button: 'agent-open-grants' | 'agent-open-skills' | 'agent-open-mcp'): Promise<void> {
  await page.getByTestId('agent-settings-toggle').click();
  await expect(page.getByTestId('agent-settings')).toBeVisible();
  await page.getByTestId(button).click();
}

// specs/agent-mcp.feature.md (agent-mcp-fields-in-view)
test('agent-mcp-fields-in-view', async () => {
  await launchWith([{ text: ['unused'] }], null);
  await page.setViewportSize({ width: 1024, height: 690 });
  await openFromSettings('agent-open-mcp');
  const args = page.getByTestId('agent-mcp-field-args');
  const folders = page.getByTestId('agent-mcp-field-read');
  await page.getByTestId('agent-mcp-field-command').press('Tab');
  await expect(args).toBeFocused();
  await expect(args).toBeInViewport({ ratio: 1 });
  await args.fill('--local');
  await args.press('Tab');
  await expect(folders).toBeFocused();
  await expect(folders).toBeInViewport({ ratio: 1, timeout: 2_000 });
  await folders.press('Shift+Tab');
  await expect(args).toBeFocused();
  await expect(args).toBeInViewport({ ratio: 1 });
  await expect(args).toHaveValue('--local');
});

/** Opens a skill's row in the library: its text and its actions are inside. */
const openSkillRow = (id: string) => page.locator(`[data-testid="agent-skill-item"][data-skill-id="${id}"]`).getByTestId(AGENT_POLISH_TEST_IDS.skillOpen).click();

/** Back to the chat from a view reached from the settings. */
async function backToChat(): Promise<void> {
  await page.getByTestId('agent-settings-toggle').click();
  await expect(page.getByTestId('agent-settings')).toBeVisible();
  await page.getByTestId('agent-settings-toggle').click();
  await expect(page.getByTestId('agent-input')).toBeVisible();
}

test('agent-grants-revoke', async () => {
  const next = `${tlsSite.origin}/next`;
  const start = `${tlsSite.origin}/start`;
  const id = await launchWith([
    { toolCalls: [{ toolName: 'navigate', input: { url: next } }] },
    { text: ['Opened the next page.'] },
    { toolCalls: [{ toolName: 'navigate', input: { url: start } }] },
    { text: ['Back at the start.'] },
    { toolCalls: [{ toolName: 'navigate', input: { url: next } }] },
    { text: ['Not this time.'] },
  ]);
  await send('Open the secure next page');
  // A public https origin: "Always allow on this site" is offered.
  await expect(approvalCard()).toBeVisible();
  const always = page.getByTestId('agent-allow-always');
  await expect(always).toBeEnabled();
  await always.click();
  await expect(approvalCard()).toHaveCount(0);
  await expect.poll(() => urlOf(id!)).toBe(next);
  await expect(assistantTexts().last()).toHaveText('Opened the next page.');

  // The grant covers the next navigate on that site: it runs without asking.
  await send('Go back to the start');
  await expect(assistantTexts().last()).toHaveText('Back at the start.');
  await expect.poll(() => urlOf(id!)).toBe(start);
  await expect(toolCards().last()).toHaveAttribute('data-status', 'done');

  // The grants page lists it, says what it means, and revokes it.
  await openFromSettings('agent-open-grants');
  await expect(page.getByTestId('agent-grants-explainer')).toHaveText(AGENT_GRANTS_EXPLAINER);
  const siteRow = page.getByTestId(AGENT_POLISH_TEST_IDS.grantSite);
  const grant = siteRow.getByTestId('agent-grant');
  await expect(grant).toHaveCount(1);
  await expect(grant).toHaveAttribute('data-tool', 'navigate');
  await expect(siteRow.getByTestId('agent-grant-origin')).toHaveText(tlsSite.origin);
  await siteRow.getByTestId('agent-grant-revoke').click();
  await expect(page.getByTestId('agent-grant')).toHaveCount(0);
  await expect(page.getByTestId('agent-grants-empty')).toBeVisible();

  // Revoked: the next navigate on that site asks again.
  await backToChat();
  await send('Open the secure next page again');
  await expect(approvalCard()).toBeVisible();
  await expect(page.getByTestId('agent-approval-title')).toHaveText(AGENT_APPROVAL_WORDS.openAddress);
  await expect(page.getByTestId('agent-approval-destination')).toHaveText(next);
  await expect(page.getByTestId(AGENT_POLISH_TEST_IDS.site)).toContainText(AGENT_APPROVAL_WORDS.sameSite);
  await page.getByTestId('agent-deny').click();
  await expect(assistantTexts().last()).toHaveText('Not this time.');
  expect(await urlOf(id!)).toBe(start);
});

test('agent-skill-editor-saves', async () => {
  await launchWith([{ text: ['unused'] }]);
  await openFromSettings('agent-open-skills');
  const builtin = page.locator('[data-testid="agent-skill-item"][data-skill-id="audit-this-page"]');
  await expect(builtin).toHaveAttribute('data-builtin', 'true');
  await openSkillRow('audit-this-page');
  await expect(builtin.getByTestId('agent-skill-duplicate')).toBeVisible();
  await expect(builtin.getByTestId('agent-skill-edit')).toHaveCount(0);
  // Duplicate a built-in, rename it, save it.
  await builtin.getByTestId('agent-skill-duplicate').click();
  const editor = page.getByTestId('agent-skill-editor');
  await expect(editor).toHaveAttribute('data-mode', 'update');
  await expect(page.getByTestId('agent-skill-field-id')).toHaveValue('audit-this-page-copy');
  await expect(page.getByTestId('agent-skill-tool-page_audit')).toBeChecked();
  await page.getByTestId('agent-skill-field-name').fill('My page audit');
  // A placeholder outside the allowlist is refused inline by main, and nothing is saved.
  const instructions = page.getByTestId('agent-skill-field-instructions');
  const original = await instructions.inputValue();
  await instructions.fill(`${original}\nAlso see {{url}}.`);
  await page.getByTestId('agent-skill-save').click();
  await expect(page.getByTestId('agent-skill-error-instructions')).toBeVisible();
  await instructions.fill(original);
  await page.getByTestId('agent-skill-save').click();
  await expect(editor).toHaveCount(0);
  const mine = page.locator('[data-testid="agent-skill-item"][data-skill-id="audit-this-page-copy"]');
  await expect(mine.getByTestId('agent-skill-name')).toHaveText('My page audit');
  await openSkillRow('audit-this-page-copy');
  await expect(mine.getByTestId('agent-skill-badge')).toHaveText(SKILL_USER_LABEL);

  // It appears in the composer's Skill menu, marked as the user's own.
  await backToChat();
  await openSkillMenu();
  await expect(skillOption('audit-this-page-copy')).toHaveText(`My page audit (${SKILL_USER_MARK})`);
  await closeSkillMenu();
});

test('agent-skill-library-search-and-disable', async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'frost-e2e-agent-skills-'));
  const option = () => skillOption('check-hreflang');
  const row = () => page.locator('[data-testid="agent-skill-item"][data-skill-id="check-hreflang"]');
  try {
    await launchWith([{ text: ['unused'] }], '/start', { userDataDir: profile });
    await openSkillMenu();
    await expect(option()).toHaveCount(1);
    await closeSkillMenu();
    // The library lists every built-in; a search narrows it by name, description or id.
    await openFromSettings('agent-open-skills');
    await expect(page.getByTestId('agent-skill-item')).toHaveCount(BUILTIN_SKILL_IDS.length);
    const search = page.getByTestId('agent-skills-search');
    await search.fill('HREFLANG');
    await expect(page.getByTestId('agent-skill-item')).toHaveCount(1);
    await expect(row()).toBeVisible();
    // Switched off, it stays in the library with its switch off ...
    const toggle = row().getByTestId('agent-skill-switch');
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect(row().locator('label')).toHaveText(SKILL_LIBRARY_WORDS.off);
    await search.fill('no such skill anywhere');
    await expect(page.getByTestId('agent-skills-no-match')).toHaveText(SKILL_LIBRARY_WORDS.noMatch);
    await search.fill('');
    await expect(row()).toBeVisible();
    // ... and is gone from the composer's Skill menu ("Write a message" and the other built-ins).
    await backToChat();
    await openSkillMenu();
    await expect(skillMenu().getByTestId(AGENT_CHAT_TEST_IDS.skillOption)).toHaveCount(BUILTIN_SKILL_IDS.length);
    await expect(option()).toHaveCount(0);
    await closeSkillMenu();

    // Restarted on the same profile: still off.
    await closeApp(app);
    app = undefined;
    await launchWith([{ text: ['unused'] }], '/start', { userDataDir: profile });
    await openSkillMenu();
    await expect(option()).toHaveCount(0);
    await closeSkillMenu();
    await openFromSettings('agent-open-skills');
    await expect(row().getByTestId('agent-skill-switch')).not.toBeChecked();
    // Switched on again, it comes back.
    await row().getByTestId('agent-skill-switch').click();
    await expect(row().getByTestId('agent-skill-switch')).toBeChecked();
    await expect(row().locator('label')).toHaveText(SKILL_LIBRARY_WORDS.on);
    await backToChat();
    await openSkillMenu();
    await expect(option()).toHaveCount(1);
    await closeSkillMenu();
  } finally {
    await closeApp(app);
    app = undefined;
    await rm(profile, { recursive: true, force: true });
  }
});

// Phase 8 Task 6 (specs/agent-data.feature.md, Import and export): main's save and open dialogs are
// answered here by replacing `dialog.showSaveDialog` / `dialog.showOpenDialog` in main, test-only, so
// main's own code path runs; the renderer never names the file.
test('agent-skill-export-import', async () => {
  const first = await mkdtemp(path.join(tmpdir(), 'frost-e2e-agent-export-'));
  const second = await mkdtemp(path.join(tmpdir(), 'frost-e2e-agent-import-'));
  const file = path.join(scripts, `skills-${Date.now()}.json`);
  const answerSave = (target: string) =>
    app!.evaluate(({ dialog }, chosen) => {
      const holder = dialog as unknown as { showSaveDialog: (...args: unknown[]) => Promise<{ canceled: boolean; filePath?: string }> };
      holder.showSaveDialog = async () => (chosen === '' ? { canceled: true } : { canceled: false, filePath: chosen });
    }, target);
  const answerOpen = (target: string) =>
    app!.evaluate(({ dialog }, chosen) => {
      const holder = dialog as unknown as { showOpenDialog: (...args: unknown[]) => Promise<{ canceled: boolean; filePaths: string[] }> };
      holder.showOpenDialog = async () => (chosen === '' ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [chosen] });
    }, target);
  const row = (id: string) => page.locator(`[data-testid="agent-skill-item"][data-skill-id="${id}"]`);
  const message = () => page.getByTestId('agent-skills-message');
  const fromMenu = async (item: 'agent-skills-import' | 'agent-skills-export-all') => {
    await page.getByTestId(AGENT_POLISH_TEST_IDS.skillsMore).click();
    await page.getByTestId(item).click();
  };
  try {
    // A skill of the user's own: a renamed copy of a built-in.
    await launchWith([{ text: ['unused'] }], '/start', { userDataDir: first });
    await openFromSettings('agent-open-skills');
    await openSkillRow('audit-this-page');
    await row('audit-this-page').getByTestId('agent-skill-duplicate').click();
    await page.getByTestId('agent-skill-field-name').fill('My page audit');
    // A long unbroken line and many short ones: the review must wrap and scroll them, not overflow.
    const field = page.getByTestId('agent-skill-field-instructions');
    const longLine = 'Check-every-heading-and-every-link-on-the-page-'.repeat(30);
    const manyLines = Array.from({ length: 40 }, (_, n) => `Step ${n + 1}: read it again.`).join('\n');
    await field.fill(`${await field.inputValue()}\n${longLine}\n${manyLines}`);
    await page.getByTestId('agent-skill-save').click();
    await expect(page.getByTestId('agent-skill-editor')).toHaveCount(0);
    await expect(row('audit-this-page-copy').getByTestId('agent-skill-name')).toHaveText('My page audit');

    // Export all: a cancelled dialog writes nothing; then the chosen file gets the user's skills.
    await answerSave('');
    await fromMenu('agent-skills-export-all');
    await expect(message()).toHaveText(SKILL_EXPORT_MESSAGES.cancelled);
    await answerSave(file);
    await fromMenu('agent-skills-export-all');
    await expect(message()).toHaveText(SKILL_EXPORT_MESSAGES.saved);
    const written = JSON.parse(await readFile(file, 'utf8')) as { format: string; version: number; skills: { id: string; name: string; instructions: string }[] };
    expect(written.format).toBe(SKILL_FILE_FORMAT);
    expect(written.version).toBe(SKILL_FILE_VERSION);
    expect(written.skills.map((skill) => [skill.id, skill.name])).toEqual([['audit-this-page-copy', 'My page audit']]);
    await closeApp(app);
    app = undefined;

    // A fresh profile: a cancelled open dialog changes nothing.
    await launchWith([{ text: ['unused'] }], '/start', { userDataDir: second });
    await openFromSettings('agent-open-skills');
    await expect(page.getByTestId('agent-skill-item')).toHaveCount(BUILTIN_SKILL_IDS.length);
    await answerOpen('');
    await fromMenu('agent-skills-import');
    await expect(message()).toHaveText(SKILL_IMPORT_MESSAGES.cancelled);
    await expect(page.getByTestId('agent-skill-item')).toHaveCount(BUILTIN_SKILL_IDS.length);

    // The review: Import waits until the instructions have been on screen.
    await answerOpen(file);
    await fromMenu('agent-skills-import');
    await expect(page.getByTestId('agent-skill-import')).toBeVisible();
    await expect(page.getByTestId('agent-skill-import-item')).toHaveCount(1);
    const confirm = page.getByTestId('agent-skill-import-confirm');
    await expect(confirm).toBeDisabled();
    await expect(page.getByTestId('agent-skill-import-hint')).toHaveText(SKILL_FILE_WORDS.openEveryFirst);
    await page.getByTestId('agent-skill-import-show').click();
    const shown = page.getByTestId('agent-skill-import-instructions');
    expect(await shown.textContent()).toBe(written.skills[0]!.instructions);
    expect(written.skills[0]!.instructions).toContain(longLine);
    // Readable inside the sheet: the long line wraps (nothing wider than the box), the box scrolls
    // its own overflow, and it paints nothing over what follows it (the Import button).
    const layout = await shown.evaluate((el) => {
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      const sheet = el.closest('[data-testid="agent-skill-import"]')!.getBoundingClientRect();
      const button = document.querySelector('[data-testid="agent-skill-import-confirm"]')!.getBoundingClientRect();
      return {
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        overflowY: style.overflowY,
        whiteSpace: style.whiteSpace,
        right: box.right,
        bottom: box.bottom,
        sheetRight: sheet.right,
        buttonTop: button.top,
      };
    });
    expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth);
    expect(layout.whiteSpace).toBe('pre-wrap');
    expect(layout.overflowY).toBe('auto');
    expect(layout.scrollHeight).toBeGreaterThan(layout.clientHeight);
    expect(layout.right).toBeLessThanOrEqual(layout.sheetRight + 0.5);
    expect(layout.bottom).toBeLessThanOrEqual(layout.buttonTop);
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect(message()).toHaveText(SKILL_IMPORT_MESSAGES.imported);
    await expect(row('audit-this-page-copy').getByTestId('agent-skill-name')).toHaveText('My page audit');
    await openSkillRow('audit-this-page-copy');
    await expect(row('audit-this-page-copy').getByTestId('agent-skill-badge')).toHaveText(SKILL_USER_LABEL);

    // Imported again: the id clashes, so it comes in as a copy and the first is kept.
    await fromMenu('agent-skills-import');
    await expect(page.getByTestId('agent-skill-import-conflict')).toHaveText(SKILL_IMPORT_CONFLICT_MESSAGES.exists!);
    await page.getByTestId('agent-skill-import-show').click();
    await confirm.click();
    await expect(message()).toHaveText(SKILL_IMPORT_MESSAGES.imported);
    await expect(row('audit-this-page-copy-copy').getByTestId('agent-skill-name')).toHaveText('My page audit (copy)');
    await expect(row('audit-this-page-copy').getByTestId('agent-skill-name')).toHaveText('My page audit');
    await expect(page.getByTestId('agent-skill-item')).toHaveCount(BUILTIN_SKILL_IDS.length + 2);
  } finally {
    await closeApp(app);
    app = undefined;
    await rm(first, { recursive: true, force: true });
    await rm(second, { recursive: true, force: true });
  }
});

test('agent-chat-export-and-restore', async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'frost-e2e-agent-profile-'));
  try {
    await launchWith([{ toolCalls: [{ toolName: 'page_text', input: {} }] }, { text: ['The page says where the agent begins.'] }], '/start', { userDataDir: profile });
    await send('What does this page say?');
    await expect(assistantTexts().last()).toHaveText('The page says where the agent begins.');

    // Export: main's save dialog (stubbed here, in main, to answer a file) decides where it goes.
    const file = path.join(scripts, `export-${Date.now()}.md`);
    await app!.evaluate(({ dialog }, target) => {
      const holder = dialog as unknown as { showSaveDialog: (...args: unknown[]) => Promise<{ canceled: boolean; filePath?: string }> };
      holder.showSaveDialog = async () => (target === '' ? { canceled: true } : { canceled: false, filePath: target });
    }, '');
    await page.getByTestId('agent-chats-toggle').click();
    await page.getByTestId('agent-chat-export-toggle').first().click();
    await page.getByTestId('agent-export-markdown').click();
    await expect(page.getByTestId('agent-export-message')).toHaveText(CHAT_EXPORT_MESSAGES.cancelled);
    await app!.evaluate(({ dialog }, target) => {
      const holder = dialog as unknown as { showSaveDialog: (...args: unknown[]) => Promise<{ canceled: boolean; filePath?: string }> };
      holder.showSaveDialog = async () => ({ canceled: false, filePath: target });
    }, file);
    await page.getByTestId('agent-export-markdown').click();
    await expect(page.getByTestId('agent-export-message')).toHaveText(CHAT_EXPORT_MESSAGES.saved);
    const text = await readFile(file, 'utf8');
    expect(text.startsWith('# What does this page say?\n')).toBe(true);
    expect(text).toContain(CHAT_EXPORT_UNTRUSTED_NOTE);
    expect(text).toContain('tool page_text (Done)');
    expect(text).toContain('Agent start');
    await closeApp(app);
    app = undefined;

    // Restarted on the same profile: the chat is listed again (the default retention keeps it).
    await launchWith([{ text: ['unused'] }], null, { userDataDir: profile });
    await page.getByTestId('agent-chats-toggle').click();
    const item = page.getByTestId('agent-chat-item');
    await expect(item).toHaveCount(1);
    await expect(item).toContainText('What does this page say?');
    await item.locator('.agent-chat-select').click();
    await expect(assistantTexts().last()).toHaveText('The page says where the agent begins.');
  } finally {
    await closeApp(app);
    app = undefined;
    await rm(profile, { recursive: true, force: true });
  }
});

// specs/desktop-performance.feature.md — chat-list-ellipsis
test('chat-list-ellipsis keeps the title and search match available without nested scrolling', async () => {
  const answer = `A tea tasting with ${'long floral notes '.repeat(5)}`.trim();
  const title = 'Tea menu ' + 'W'.repeat(84);
  await launchWith([{ text: [answer] }]);
  await send('Green tea');
  await expect(assistantTexts().last()).toHaveText(answer);
  await page.getByTestId('agent-chats-toggle').press('Enter');
  await page.getByTestId('agent-chat-rename').press('Enter');
  const editor = page.getByTestId('agent-chat-rename-input');
  await editor.fill(title);
  await editor.press('Enter');
  await expect(page.getByTestId('agent-chat-title')).toHaveText(title);
  await page.getByTestId('agent-chats-search').fill('tea tasting');
  const snippet = page.getByTestId('agent-chat-snippet');
  await expect(snippet.locator('mark')).toHaveText('tea tasting');
  await expect(snippet).toHaveText(answer);
  const button = page.locator('.agent-chat-select');
  await expect(button).toHaveAccessibleName(new RegExp(`${title}.*${answer}`));
  await button.focus();
  for (const label of [page.getByTestId('agent-chat-title'), snippet]) {
    await expect(label).toHaveCSS('text-overflow', 'ellipsis');
    expect(await label.evaluate((el) => {
      el.scrollLeft = 25;
      return [el.scrollWidth > el.clientWidth, el.scrollLeft];
    })).toEqual([true, 0]);
  }
  await expect(button).toBeFocused();
  await button.press('Enter');
  await expect(assistantTexts().last()).toHaveText(answer);
});

// Phase 11 Task 8 (specs/agent-data.feature.md, Chat history): two chats with the scripted model; one
// renamed inline and archived (it leaves Active, shows under Archived); main's search finds it by the
// assistant's text, with the match marked in a snippet, and a phrase only a tool read finds nothing.
test('chat-rename-archive-search', async () => {
  await launchWith([{ text: ['The oolong is fresh and floral.'] }, { toolCalls: [{ toolName: 'page_text', input: {} }] }, { text: ['Done reading.'] }]);
  await send('Green tea notes');
  await expect(assistantTexts().last()).toHaveText('The oolong is fresh and floral.');
  await page.getByTestId('agent-new-chat').click();
  await send('What does this page say?');
  await expect(assistantTexts().last()).toHaveText('Done reading.');
  await expect(toolCards().last()).toContainText(AGENT_TOOL_STATUS_LABELS.done);

  await page.getByTestId('agent-chats-toggle').click();
  const items = page.getByTestId('agent-chat-item');
  const titles = page.getByTestId('agent-chat-title');
  await expect(titles).toHaveText(['What does this page say?', 'Green tea notes']);
  // The open chat has its actions in words; any other chat keeps them in its menu.
  const fromMenu = async (item: typeof items, action: 'agent-chat-rename' | 'agent-chat-archive') => {
    await item.getByTestId(AGENT_POLISH_TEST_IDS.chatMore).click();
    await page.locator('[role="menu"]').getByTestId(action).click();
  };
  // Rename inline: Escape keeps the title, Enter saves the new one.
  const tea = items.filter({ hasText: 'Green tea notes' });
  await fromMenu(tea, 'agent-chat-rename');
  const field = page.getByTestId('agent-chat-rename-input');
  await expect(field).toBeFocused();
  await field.fill('Discarded');
  await field.press('Escape');
  await expect(titles).toHaveText(['What does this page say?', 'Green tea notes']);
  await fromMenu(tea, 'agent-chat-rename');
  await field.fill('  Tea tasting  ');
  await field.press('Enter');
  await expect(titles).toHaveText(['What does this page say?', 'Tea tasting']);
  // Archive: gone from Active, listed under Archived.
  await fromMenu(items.filter({ hasText: 'Tea tasting' }), 'agent-chat-archive');
  await expect(titles).toHaveText(['What does this page say?']);
  await page.getByTestId('agent-chats-filter-archived').click();
  await expect(titles).toHaveText(['Tea tasting']);
  await expect(items.getByTestId(AGENT_POLISH_TEST_IDS.chatMore)).toHaveAccessibleName(/Tea tasting/);
  // Search (main's): the assistant's words, with a snippet and the match marked.
  const search = page.getByTestId('agent-chats-search');
  await search.fill('FRESH and');
  await expect(titles).toHaveText(['Tea tasting']);
  await expect(page.getByTestId('agent-chat-snippet')).toHaveText('The oolong is fresh and floral.');
  await expect(page.getByTestId('agent-chat-snippet').locator('mark')).toHaveText('fresh and');
  // The archived chat isn't in the Active list's search; the other chat's words are.
  await page.getByTestId('agent-chats-filter-active').click();
  await expect(page.getByTestId('agent-chats-no-match')).toHaveText(CHAT_HISTORY_WORDS.noMatch);
  await search.fill('page say');
  await expect(titles).toHaveText(['What does this page say?']);
  // "Where the agent begins." is only in what page_text read: tool output is never searched.
  await search.fill('agent begins');
  await expect(page.getByTestId('agent-chats-no-match')).toHaveText(CHAT_HISTORY_WORDS.noMatch);
  await expect(titles).toHaveCount(0);
  // Cleared: the Active list again; unarchive brings the chat back.
  await search.fill('');
  await page.getByTestId('agent-chats-filter-archived').click();
  await items.getByTestId(AGENT_POLISH_TEST_IDS.chatMore).click();
  await expect(page.locator('[role="menu"]').getByTestId('agent-chat-archive')).toHaveText(AGENT_CHAT_LIST_WORDS.unarchive);
  await page.locator('[role="menu"]').getByTestId('agent-chat-archive').click();
  await expect(page.getByTestId('agent-chats-view-empty')).toHaveText(CHAT_HISTORY_WORDS.noArchived);
  await page.getByTestId('agent-chats-filter-active').click();
  await expect(titles).toHaveText(['What does this page say?', 'Tea tasting']);
});

// Phase 11 Task 9 (specs/agent-attach.feature.md): the user attaches a second tab from the `@` menu; the
// scripted model reads it through `read_attached_tab` (the real runtime's utility process: the new
// tool's schema validates there too), and its chip follows the tab when it moves on.
test('attach-second-tab-and-read-it', async () => {
  const next = `${site.origin}/next`;
  await launchWith([{ toolCalls: [{ toolName: 'read_attached_tab', input: { ref: 'tab-1', part: 'text' } }] }, { text: ['The other tab is about the next page.'] }]);
  // A second tab on /next, then back to the first (the chat's tab).
  await page.getByTestId('new-tab').click();
  await expect(strip()).toHaveCount(2);
  await go(next);
  const otherId = await contentsIdAt(next);
  await strip().nth(0).click();
  await expect(activeTab()).toHaveAttribute('title', 'Agent start');

  // `@` opens the menu: the other web tab, by title and origin (not the chat's own tab).
  const input = page.getByTestId('agent-input');
  await input.click();
  await input.pressSequentially('@');
  const options = page.getByTestId('agent-attach-option');
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText('Agent next');
  await expect(options.first()).toContainText(site.origin);
  await options.first().click();
  await expect(page.getByTestId('agent-attach-menu')).toHaveCount(0);
  // The `@` gave way to a chip.
  await expect(input).toHaveValue('');
  const chip = page.getByTestId('agent-attachment');
  await expect(chip).toHaveCount(1);
  await expect(chip).toHaveAttribute('data-ref', 'tab-1');
  await expect(chip).toHaveAttribute('data-state', 'ready');
  await expect(chip.getByTestId('agent-attachment-title')).toHaveText('Agent next');

  await send('What does the other tab say?');
  // A public page: read without asking, from the attached tab (not the chat's tab).
  await expect(toolCards().first()).toHaveAttribute('data-status', 'done');
  await expect(toolCards().first().getByTestId('agent-tool-output')).toContainText('The next page');
  await expect(toolCards().first().getByTestId('agent-tool-output')).not.toContainText('Where the agent begins');
  await expect(assistantTexts().last()).toHaveText('The other tab is about the next page.');
  expect(await urlOf(otherId)).toBe(next);
  await expect(activeTab()).toHaveAttribute('title', 'Agent start');
  // The chip moved to the chat the message started.
  await expect(chip).toHaveCount(1);

  // The attached tab moves on in the background: its chip says so.
  await app!.evaluate(({ webContents }, { id, url }) => void webContents.fromId(id)!.loadURL(url), { id: otherId, url: `${site.origin}/markup` });
  await expect(chip).toHaveAttribute('data-state', 'changed');
  await expect(chip.getByTestId('agent-attachment-state')).toHaveText(AGENT_ATTACHMENT_STATE_LABELS.changed);
  // Detached: gone.
  await chip.getByTestId('agent-attachment-detach').click();
  await expect(chip).toHaveCount(0);
});

// Task 10 (specs/agent-mcp.feature.md, End to end): a command MCP server configured in the
// settings, started after main's native dialog (answered here by replacing `dialog.showMessageBox`
// in main, test-only, so main's own code path runs), its tool called by the scripted model.
test('agent-mcp-tool-asks', async () => {
  const fixture = path.join(APP_DIR, 'src/main/agent/__tests__/fixtures/fake-mcp-server.mjs');
  const node = realpathSync(process.execPath);
  // Under a sandbox the server reads only what is listed: Node's install and the fixture's folder.
  // Windows has no sandbox (`MCP_SANDBOX_MODES`: `none`) and a folder to read is a POSIX path
  // (`isMcpReadPath`), so none is listed there: the form would refuse `C:\…`.
  const readPaths = process.platform === 'win32' ? [] : [path.dirname(path.dirname(node)), path.dirname(fixture)];
  await launchWith([{ toolCalls: [{ toolName: 'mcp__faketools__echo', input: { text: 'from e2e' } }] }, { text: ['Echo done.'] }]);
  await app!.evaluate(({ dialog }) => {
    const holder = dialog as unknown as { showMessageBox: (...args: unknown[]) => Promise<{ response: number; checkboxChecked: boolean }> };
    const seen: unknown[] = [];
    (globalThis as { __frostMcpDialogs?: unknown[] }).__frostMcpDialogs = seen;
    holder.showMessageBox = async (...args: unknown[]) => {
      const options = args.find((arg) => typeof arg === 'object' && arg !== null && 'buttons' in arg) as { buttons: string[] } | undefined;
      seen.push(options);
      return { response: options?.buttons.indexOf('Start server') ?? 0, checkboxChecked: false };
    };
  });
  await openFromSettings('agent-open-mcp');
  await expect(page.getByTestId('agent-mcp')).toBeVisible();
  await page.getByTestId('agent-mcp-field-name').fill('Fake Tools');
  await page.getByTestId('agent-mcp-field-command').fill(node);
  await page.getByTestId('agent-mcp-field-args').fill(fixture);
  await page.getByTestId('agent-mcp-field-read').fill(readPaths.join('\n'));
  await page.getByTestId('agent-mcp-save').click();
  const row = page.locator('[data-testid="agent-mcp-server"][data-server="faketools"]');
  await expect(row).toBeVisible();
  await expect(row.getByTestId('agent-mcp-untrusted')).toHaveText('Untrusted');
  await expect(row.getByTestId('agent-mcp-status')).toHaveText('Stopped');
  // Off until the user turns it on.
  await expect(row.getByTestId('agent-mcp-start')).toBeDisabled();
  // The switch shows main's setting: it turns on once main has stored it.
  await row.getByTestId('agent-mcp-enabled').click();
  await expect(row.getByTestId('agent-mcp-enabled')).toBeChecked();
  await row.getByTestId('agent-mcp-start').click();
  await expect(row.getByTestId('agent-mcp-status')).toHaveText('Running');
  await expect(row.getByTestId('agent-mcp-tools')).toHaveText('5 tools');
  // The settings say plainly how it runs; never a sandbox that isn't there.
  const sandbox = await row.getByTestId('agent-mcp-sandbox').textContent();
  expect(sandbox === MCP_NO_SANDBOX_SENTENCE || sandbox!.includes('sandbox: it can')).toBe(true);
  test.info().annotations.push({ type: 'mcp-sandbox', description: (await row.getByTestId('agent-mcp-sandbox').getAttribute('data-unsandboxed')) === 'true' ? 'none' : sandbox! });
  // Main's dialog showed the exact command line, labelled untrusted.
  const dialogs = (await app!.evaluate(() => structuredClone((globalThis as { __frostMcpDialogs?: unknown[] }).__frostMcpDialogs ?? []))) as { title: string; message: string; detail: string }[];
  expect(dialogs).toHaveLength(1);
  expect(dialogs[0]!.title).toBe('Start an untrusted MCP server?');
  // As the spec writes a command line (a Windows path is shown as typed, with its single backslashes).
  expect(dialogs[0]!.detail).toContain(mcpCommandLine(node, [fixture]));
  expect(dialogs[0]!.detail).toContain(sandbox!);
  // Sandboxed, it lists every folder it may read (real paths) and the network setting; always every variable's name.
  if (sandbox !== MCP_NO_SANDBOX_SENTENCE) {
    expect(dialogs[0]!.detail).toContain(`Folders it may read: ${readPaths.map((folder) => realpathSync(folder)).join(', ')}`);
    expect(dialogs[0]!.detail).toContain('Network: not allowed');
  }
  expect(dialogs[0]!.detail).toContain('Environment variables it gets besides PATH and HOME: none');

  await backToChat();
  await send('Echo something');
  await expect(approvalCard()).toBeVisible();
  await expect(approvalCard()).toHaveAttribute('data-untrusted', 'true');
  await expect(page.getByTestId('agent-approval-title')).toHaveText('Untrusted tool from Fake Tools: allow "echo"?');
  await expect(page.getByTestId('agent-approval-input')).toHaveText(JSON.stringify({ text: 'from e2e' }));
  // Never for the whole site.
  await expect(page.getByTestId('agent-allow-always')).toHaveCount(0);
  await expect(page.getByTestId('agent-allow-once')).toBeEnabled();
  await page.getByTestId('agent-allow-once').click();
  await expect(approvalCard()).toHaveCount(0);
  await expect(toolCards().last()).toHaveAttribute('data-status', 'done');
  await expect(toolCards().last().getByTestId('agent-tool-untrusted')).toHaveText('Untrusted');
  await expect(toolCards().last().getByTestId('agent-tool-output')).toContainText('echo: from e2e');
  await expect(assistantTexts().last()).toHaveText('Echo done.');
});

test('agent-mcp-preset-fills-form', async () => {
  await launchWith([{ text: ['unused'] }], null);
  // Every request on main's MCP session is recorded (and refused): a preset must contact nothing.
  await app!.evaluate(({ session }, partition) => {
    const seen: string[] = [];
    (globalThis as { __frostMcpRequests?: string[] }).__frostMcpRequests = seen;
    session.fromPartition(partition).webRequest.onBeforeRequest((details, callback) => {
      seen.push(details.url);
      callback({ cancel: true });
    });
  }, AGENT_MCP_PARTITION);
  const preset = MCP_PRESETS.find((item) => item.id === 'linear')!;
  await openFromSettings('agent-open-mcp');
  await expect(page.getByTestId('agent-mcp')).toBeVisible();
  await page.getByTestId('agent-mcp-catalogue-open').click();
  await page.getByTestId('agent-mcp-catalogue-search').fill('linear');
  await expect(page.getByTestId('agent-mcp-preset')).toHaveCount(1);
  await page.locator(`[data-testid="agent-mcp-preset"][data-preset="${preset.id}"]`).getByTestId('agent-mcp-preset-use').click();
  // The form is filled; nothing is saved yet.
  await expect(page.getByTestId('agent-mcp-field-name')).toHaveValue(preset.name);
  await expect(page.getByTestId('agent-mcp-field-transport')).toHaveValue('http');
  await expect(page.getByTestId('agent-mcp-field-url')).toHaveValue(preset.transport === 'http' ? preset.url : '');
  await expect(page.getByTestId('agent-mcp-preset-note')).toContainText(MCP_PRESET_WORDS.untrusted);
  await expect(page.getByTestId('agent-mcp-server')).toHaveCount(0);
  await page.getByTestId('agent-mcp-save').click();
  // Saved like a typed server: stopped, off, untrusted, no token.
  const row = page.locator('[data-testid="agent-mcp-server"][data-server="linear"]');
  await expect(row).toBeVisible();
  await expect(row.getByTestId('agent-mcp-untrusted')).toHaveText('Untrusted');
  await expect(row.getByTestId('agent-mcp-status')).toHaveText('Stopped');
  await expect(row.getByTestId('agent-mcp-enabled')).not.toBeChecked();
  await expect(row.getByTestId('agent-mcp-start')).toBeDisabled();
  await expect(row.getByTestId('agent-mcp-target')).toHaveText(preset.transport === 'http' ? preset.url : '');
  await expect(row.getByTestId('agent-mcp-token-input')).toHaveValue('');
  // Nothing was contacted.
  expect(await app!.evaluate(() => (globalThis as { __frostMcpRequests?: string[] }).__frostMcpRequests ?? null)).toEqual([]);
});

test('agent-serp-tools-read-the-serp-service', async () => {
  // Phase 3's synthetic engine (serp-fixtures.ts) and its signed test pack; no intent fake, so the
  // on-device classifier has no model and must say so without downloading one.
  const pack = signedTestPack();
  const engineRequests: { path: string; userAgent: string }[] = [];
  const engine = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://x');
    // Only what the app sent counts (it asks for the engine by name; a stray local request elsewhere
    // in this worker reaching a reused port would name 127.0.0.1).
    if ((request.headers.host ?? '').split(':')[0] === SEARCH_HOST) engineRequests.push({ path: url.pathname, userAgent: request.headers['user-agent'] ?? '' });
    const answer = engineAnswer(url, pack);
    if (answer) response.writeHead(answer.status, { 'Content-Type': answer.type }).end(answer.body);
    else response.writeHead(404, { 'Content-Type': 'text/plain' }).end('not here');
  });
  await new Promise<void>((resolve) => engine.listen(0, '127.0.0.1', resolve));
  const origin = `http://${SEARCH_HOST}:${(engine.address() as AddressInfo).port}`;
  try {
    const file = path.join(scripts, `script-serp-${Date.now()}.json`);
    await writeFile(file, JSON.stringify({ steps: [{ toolCalls: [{ toolName: 'serp_results', input: { query: 'green tea' } }, { toolName: 'search_intent', input: { query: 'green tea' } }] }, { text: ['Read the results.'] }] }));
    ({ app, page } = await launchApp([
      `--host-resolver-rules=MAP ${SEARCH_HOST} 127.0.0.1`,
      `--${E2E_PUBLIC_HOSTS_SWITCH}=${SEARCH_HOST}`,
      `--${SERP_E2E_PACK_URL_SWITCH}=${origin}${PACK_PATH}`,
      `--${SERP_E2E_PACK_KEY_SWITCH}=${pack.spki}`,
      `--${AGENT_E2E_SCRIPT_SWITCH}=${file}`,
      '--password-store=basic',
    ]));
    await page.waitForLoadState('domcontentloaded');
    const searchUrl = `${origin}/search?q=green+tea`;
    await go(searchUrl);
    await contentsIdAt(searchUrl);
    // The user installs the test pack (the only thing that requests one); the tab is then read.
    if ((await page.getByTestId('seo-sidebar').getAttribute('data-open')) !== 'true' || (await page.getByTestId('seo-panel').getAttribute('data-panel')) !== 'serp') {
      await page.locator('[data-testid="seo-rail-item"][data-panel="serp"]').click();
    }
    await page.getByTestId('serp-pack-update').click();
    await expect(page.getByTestId('serp-pack-status')).toHaveAttribute('data-version', String(PACK_VERSION), { timeout: 20_000 });
    await expect(page.getByTestId('serp-panel')).toHaveAttribute('data-state', 'ready', { timeout: 20_000 });
    await page.getByTestId('seo-toggle').click();

    await page.getByTestId('agent-toggle').click();
    await expect(panel()).toHaveAttribute('data-open', 'true');
    await send('Who ranks for green tea?');
    await expect(assistantTexts().last()).toHaveText('Read the results.');
    // serp_results answered from the SERP service's reading of the tab: the fixture's organic results.
    const serpCard = page.locator('[data-testid="agent-tool-card"][data-tool="serp_results"]');
    await expect(serpCard).toHaveAttribute('data-status', 'done');
    const serpOutput = serpCard.getByTestId('agent-tool-output');
    await expect(serpOutput).toContainText('A guide to green tea');
    await expect(serpOutput).toContainText('https://brewguide.example/guide');
    await expect(serpOutput).toContainText('"query":"green tea"');
    // search_intent: the classifier's own state, unchanged; no model was downloaded.
    const intentCard = page.locator('[data-testid="agent-tool-card"][data-tool="search_intent"]');
    await expect(intentCard).toHaveAttribute('data-status', 'done');
    await expect(intentCard.getByTestId('agent-tool-output')).toContainText('"state":"model-missing"');
    // Nothing downloaded the model: its directory under the profile is still absent or empty.
    const userData = await app!.evaluate(({ app: electronApp }) => electronApp.getPath('userData'));
    expect(await readdir(path.join(userData, INTENT_MODEL_DIR)).catch(() => [])).toEqual([]);
    // Reading the SERP requested nothing: the engine saw only the user's own loads (the page, its
    // robots.txt for the audit, the pack the user asked for), and nothing as a crawler.
    const expected = [PACK_PATH, packSignatureUrl(PACK_PATH), '/search', '/robots.txt', '/favicon.ico'];
    expect(engineRequests.filter((entry) => !expected.includes(entry.path))).toEqual([]);
    expect(engineRequests.filter((entry) => /bot\b|crawler/i.test(entry.userAgent))).toEqual([]);
  } finally {
    await new Promise<void>((resolve) => {
      engine.closeAllConnections();
      engine.close(() => resolve());
    });
  }
});


// specs/agent-panel.feature.md (agent-normal-minimum-spacing)
test('agent-normal-minimum-spacing', async () => {
  await launchWith([{ text: ['Ready.'] }]);
  const grip = page.getByTestId('agent-resize');
  const spacing = async () => ({
    tool: await page.locator('.agent-head-tool').first().evaluate((el) => getComputedStyle(el).width),
    inset: await page.locator('.agent-foot').evaluate((el) => getComputedStyle(el).paddingInlineStart),
  });
  await expect(grip).toHaveAttribute('aria-valuenow', String(AGENT_PANEL_WIDTH));
  const regular = await spacing();
  await grip.press('Home');
  await expect(grip).toHaveAttribute('aria-valuenow', String(AGENT_PANEL_WIDTH_RANGE.min));
  expect(await spacing()).toEqual(regular);
});

// specs/agent-panel.feature.md (agent-compact-header)
test('agent-compact-header', async () => {
  await launchWith([{ text: ['Ready.'] }]);
  await page.setViewportSize({ width: 664, height: 540 });
  await page.getByTestId('agent-settings-toggle').click();
  const title = page.getByTestId(AGENT_POLISH_TEST_IDS.headTitle);
  await expect(title).toHaveText('Agent settings');
  expect(await title.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  const tools = page.locator('.agent-head-tool');
  await expect(tools).toHaveCount(5);
  for (const tool of await tools.all()) {
    await expect(tool).toBeInViewport({ ratio: 1 });
    expect((await tool.boundingBox())!.width).toBeGreaterThanOrEqual(28);
  }
});

// specs/desktop-performance.feature.md — agent-conversation-layout
test('agent-conversation-layout', async () => {
  const links = Array.from({ length: 36 }, (_, i) => `Read [guide ${i}](https://example.test/guides/${i}) for this section.\n\n`);
  await launchWith([{ text: links }]);
  const chat = page.getByTestId('agent-chat');
  const input = page.getByTestId('agent-input');
  const guides = chat.getByTestId('agent-markdown-link');
  const room = () => chat.evaluate((el) => el.clientHeight);
  const bottom = () => chat.evaluate((el) => Math.round(el.scrollHeight - el.clientHeight - el.scrollTop));
  await send('List all guides.');
  await expect(guides).toHaveCount(links.length);
  await expect(input).toBeEnabled();
  await expect.poll(bottom).toBe(0);
  const initial = await room();
  await input.fill('First line\nSecond line\nThird line\nFourth line\nFifth line');
  await expect.poll(room).toBeLessThan(initial);
  await expect.poll(bottom).toBe(0);
  await input.fill('');
  await expect.poll(room).toBe(initial);
  await expect.poll(bottom).toBe(0);
  await guides.first().focus();
  await expect(guides.first()).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Tab');
  await expect(guides.nth(1)).toBeFocused();
  await guides.last().focus();
  await expect(guides.last()).toBeInViewport({ ratio: 1 });
  await expect(input).toBeInViewport({ ratio: 1 });
  await expect(chat).toHaveCSS('contain', 'strict');
});

// specs/desktop-performance.feature.md — agent-panel-height
test('agent-panel-height follows the Workspace as the conversation grows', async () => {
  await launchWith([{ text: Array.from({ length: 24 }, (_, i) => `Finding ${i}\n\n`) }]);
  const sheet = page.locator('.agent-main');
  const chat = page.getByTestId('agent-chat');
  const input = page.getByTestId('agent-input');
  await send('Review the headings.');
  await expect(chat).toContainText('Finding 23');
  await expect(input).toBeEnabled();
  await input.focus();
  for (const size of [{ width: 1_280, height: 800 }, { width: 664, height: 560 }, { width: 998, height: 690 }]) {
    await page.setViewportSize(size);
    await expect(input).toBeFocused();
    await expect(input).toBeInViewport({ ratio: 1 });
    await expect.poll(() => chat.evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight))).toBe(0);
    const aligned = await sheet.evaluate((el) => {
      const panel = el.getBoundingClientRect();
      const row = el.closest('.workspace')!.getBoundingClientRect();
      return panel.top === row.top && panel.bottom === row.bottom;
    });
    expect(aligned).toBe(true);
  }
  // A stretched auto height has the same pixels but requires an extra layout pass per reply.
  expect(await sheet.evaluate((el) => el.computedStyleMap().get('height')?.toString())).toBe('100%');
});

// specs/agent-panel.feature.md (agent-jump-to-latest)
test('agent-jump-to-latest', async () => {
  const paragraphs = Array.from({ length: 20 }, (_, i) => `### Note ${i + 1}\n\nGive the headings on this page useful names.\n\n`);
  await launchWith([{ text: paragraphs }, { text: ['The summary is ready.'] }, { text: ['The next finding.'] }]);
  const chat = page.getByTestId('agent-chat');
  const jump = page.getByTestId('agent-latest');
  const bottom = () => chat.evaluate((el) => Math.round(el.scrollHeight - el.clientHeight - el.scrollTop));
  await send('Review this page.');
  await expect(chat.getByRole('heading', { name: 'Note 20', exact: true })).toBeVisible();
  await expect.poll(bottom).toBe(0);
  await expect(jump).toBeHidden();
  await chat.evaluate((el) => { el.scrollTop = 0; });
  await expect(jump).toBeInViewport({ ratio: 1 });
  await send('Summarize it.');
  await expect(chat).toContainText('The summary is ready.');
  await expect(chat.getByRole('heading', { name: 'Note 1', exact: true })).toBeInViewport();
  await expect(chat.getByText('The summary is ready.')).not.toBeInViewport();
  await jump.press('Enter');
  await expect(jump).toBeHidden();
  await expect(chat).toBeFocused();
  await expect.poll(bottom).toBe(0);
  await send('Keep reading.');
  await expect(chat.getByText('The next finding.')).toBeInViewport();
  await expect.poll(bottom).toBe(0);
  await expect(jump).toBeHidden();
});

// specs/agent-panel.feature.md (agent-approval-while-reading)
test('agent-approval-while-reading', async () => {
  const next = `${site.origin}/next`;
  await launchWith([
    { text: Array.from({ length: 20 }, (_, i) => `### Finding ${i + 1}\n\nThis page is missing a heading.\n\n`) },
    { toolCalls: [{ toolName: 'navigate', input: { url: next } }] },
    { text: ['Stayed here.'] },
  ]);
  const chat = page.getByTestId('agent-chat');
  const jump = page.getByTestId('agent-latest');
  await send('Explain the findings.');
  await expect(chat.getByRole('heading', { name: 'Finding 20' })).toBeInViewport();
  await page.getByTestId('agent-input').fill('Open the next page.');
  await chat.evaluate((el) => { el.scrollTop = 0; });
  await expect(jump).toBeVisible();
  // Move to Jump immediately after Send, before the scripted model can answer.
  expect(await jump.evaluate((button) => {
    document.querySelector<HTMLButtonElement>('[data-testid="agent-send"]')!.click();
    button.focus();
    return document.activeElement === button;
  })).toBe(true);
  await expect(approvalCard()).toBeFocused();
  await expect(jump).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(approvalCard()).toHaveCount(0);
  await expect(chat).toContainText('Stayed here.');
  await expect(chat.getByRole('heading', { name: 'Finding 1', exact: true })).toBeInViewport();
  await jump.press('Enter');
  await expect(chat.getByText('Stayed here.')).toBeInViewport();
});

// specs/agent-data.feature.md (agent-skill-editor-compact-recovery)
test('agent-skill-editor-compact-recovery', async () => {
  await launchWith([{ text: ['unused'] }]);
  await page.setViewportSize({ width: 664, height: 540 });
  await openFromSettings('agent-open-skills');
  await openSkillRow('audit-this-page');
  await page.getByTestId('agent-skill-duplicate').click();
  const editor = page.getByTestId('agent-skill-editor');
  await expect(editor).toHaveAttribute('data-mode', 'update');
  await expect(page.getByTestId('agent-resize')).toHaveAttribute('aria-valuenow', String(AGENT_PANEL_WIDTH_RANGE.min));
  const choices = page.getByTestId('agent-skill-inputs').locator('label:has(input[type=checkbox])');
  await expect(choices).toHaveCount(2);
  for (const choice of await choices.all()) expect.soft((await choice.boundingBox())!.height).toBeGreaterThanOrEqual(24);
  const hint = page.getByTestId('agent-skill-input-placeholder-userNote');
  await hint.focus();
  expect.soft(await editor.evaluate((form) => form.scrollWidth - form.clientWidth)).toBeLessThanOrEqual(1);
  expect.soft(await page.locator('.agent-scroll').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  const instructions = page.getByTestId('agent-skill-field-instructions');
  const original = await instructions.inputValue();
  await instructions.fill(original + ' {{url}}');
  const save = page.getByTestId('agent-skill-save');
  await save.click();
  const error = page.getByTestId('agent-skill-error-instructions');
  await expect(error).toBeVisible();
  await expect(instructions).toBeFocused();
  await expect(instructions).toHaveAccessibleDescription(await error.innerText());
  await expect(instructions).toBeInViewport({ ratio: 1 });
  await expect(error).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('agent-skill-error-inputs')).toHaveCount(1);
  await instructions.fill(original);
  await expect(error).toHaveCount(0);
  await expect(page.getByTestId('agent-skill-error-inputs')).toHaveCount(0);
  await save.click();
  await expect(editor).toHaveCount(0);
});

// specs/agent-panel.feature.md (agent-and-tall-drawer)
// specs/devtools.feature.md (drawer-leaves-room-for-the-agent)
// specs/agent-model-logos.feature.md (agent-and-tall-drawer)
test('agent-and-tall-drawer', async () => {
  await launchWith([{ text: ['One small change.'] }]);
  await page.setViewportSize({ width: 664, height: 540 });
  await page.getByTestId('agent-collapse').click();
  await expect(panel()).toHaveCount(0);
  await menu(DEVTOOLS_MENU_ID);
  const grip = page.getByTestId('devtools-resize');
  await grip.press('End');
  const preferred = Number(await grip.getAttribute('aria-valuenow'));
  await page.getByTestId('agent-toggle').click();
  const input = page.getByTestId('agent-input');
  await expect(input).toBeFocused();
  await send('Help me improve the title.');
  await expect(assistantTexts().last()).toHaveText('One small change.');
  await expect(assistantTexts().last()).toBeInViewport({ ratio: 1 });
  await expect(input).toBeInViewport({ ratio: 1 });
  const room = () => page.getByTestId('agent-chat').evaluate((el) => el.getBoundingClientRect().height);
  expect(await room()).toBeGreaterThanOrEqual(80);
  await input.fill('Draft');
  const model = page.getByTestId(AGENT_CHAT_TEST_IDS.modelMenu);
  const effort = page.getByTestId(AGENT_CHAT_TEST_IDS.effortMenu);
  expect((await model.boundingBox())!.y).toBe((await effort.boundingBox())!.y);
  for (const control of [input, model, effort, page.getByTestId('agent-send')]) await expect(control).toBeInViewport({ ratio: 1 });
  await input.fill('');
  await page.getByTestId('agent-chats-toggle').click();
  const search = page.getByTestId('agent-chats-search');
  await search.focus();
  await expect(search).toBeInViewport({ ratio: 1 });
  const fits = await search.evaluate((el: HTMLInputElement) => {
    const style = getComputedStyle(el);
    const pen = document.createElement('canvas').getContext('2d')!;
    pen.font = style.font;
    // Leave room for the search input's built-in clear icon.
    return pen.measureText(el.placeholder).width + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + 16 <= el.clientWidth;
  });
  expect(fits).toBe(true);
  const choice = page.locator('.agent-chat-select').first();
  await choice.focus();
  await expect(choice).toBeInViewport({ ratio: 1 });
  await choice.press('Enter');
  await expect(assistantTexts().last()).toBeInViewport({ ratio: 1 });
  expect(Number(await grip.getAttribute('aria-valuemax'))).toBeLessThan(preferred);
  await page.getByTestId('agent-collapse').click();
  await expect(grip).toHaveAttribute('aria-valuenow', String(preferred));
});
