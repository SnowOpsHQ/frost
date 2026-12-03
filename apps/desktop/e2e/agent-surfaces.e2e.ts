// Specs: specs/agent-surfaces.spec.ts, specs/agent-surfaces.schema.ts
// Acceptance: specs/agent-surfaces.feature.md (End to end)
//
// The scripted model (`--frost-e2e-agent-script`) calls `show_surface` in a chat that runs no skill.
// Main's broker checks and resolves the surface; the panel draws it with the vendored shadcn AI
// components. A suggestion sends its label as the user's next message, and nothing else.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { AGENT_E2E_SCRIPT_SWITCH } from '@app/specs/agent-session.spec';
import { AGENT_CHAT_TEST_IDS, AGENT_PANEL_WIDTH_RANGE, AGENT_TRACE_TITLES } from '@app/specs/agent-panel.spec';
import { AGENT_SURFACE_LIMITS, SURFACE_FIXTURE_INPUT, SURFACE_TEST_IDS } from '@app/specs/agent-surfaces.spec';
import { E2E_PUBLIC_HOSTS_SWITCH } from '@app/specs/fetcher.spec';
import { closeApp, launchApp } from './harness';
import { chromeHelpers } from './helpers';

const SITE_HOST = 'agent.frost-e2e.net';
/** Markup a page could plant in what the agent reads: it must reach the panel as text. */
const MARKUP = '<img src=x onerror=window.__pwned=1> <b>bold</b>';

type Step = { text?: string[]; toolCalls?: { toolName: string; input: Record<string, unknown> }[] };

let app: ElectronApplication | undefined;
let page: Page;
let origin: string;
let closeSite: () => Promise<void>;
let scripts: string;
/** Console errors, page errors, and anything the CSP or Trusted Types reported. */
let problems: string[];
const { go } = chromeHelpers(
  () => app!,
  () => page,
);

/** The fixture surface, with markup in a bound issue's detail. */
const SURFACE = {
  components: SURFACE_FIXTURE_INPUT.components,
  data: {
    score: SURFACE_FIXTURE_INPUT.data.score,
    issues: [{ severity: 'error', title: 'Title is missing', detail: `The page has no title element. ${MARKUP}` }, ...SURFACE_FIXTURE_INPUT.data.issues.slice(1)],
  },
};
const FIRST_LABEL = 'Explain the title issue';

const surfaceCards = () => page.locator('[data-testid="agent-tool-card"][data-tool="show_surface"]');
// Plan docs/plans/agent-ai-elements.md, Decision 7: the cards are drawn in the reply, after its text.
const drawnSurfaces = () => page.getByTestId(AGENT_CHAT_TEST_IDS.surfaces);
const userMessages = () => page.locator('[data-testid="agent-message"][data-kind="user"]');
const assistantTexts = () => page.getByTestId('agent-assistant-text');

async function launchWith(steps: Step[]): Promise<void> {
  const file = path.join(scripts, `script-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
  await writeFile(file, JSON.stringify({ steps }));
  ({ app, page } = await launchApp([`--host-resolver-rules=MAP ${SITE_HOST} 127.0.0.1`, `--${E2E_PUBLIC_HOSTS_SWITCH}=${SITE_HOST}`, `--${AGENT_E2E_SCRIPT_SWITCH}=${file}`, '--password-store=basic']));
  problems = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || /Content Security Policy|TrustedHTML|Trusted Type/i.test(message.text())) problems.push(`${message.type()}: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  await page.waitForLoadState('domcontentloaded');
  // The SEO sidebar's panel collapsed, so the agent panel has its full width whatever the window size.
  if ((await page.getByTestId('seo-sidebar').getAttribute('data-open')) === 'true') await page.getByTestId('seo-toggle').click();
  await go(`${origin}/start`);
  await page.getByTestId('agent-toggle').click();
  await expect(page.getByTestId('agent-panel')).toHaveAttribute('data-open', 'true');
}

/** Sends `text` from the composer (Enter). */
async function send(text: string): Promise<void> {
  const input = page.getByTestId('agent-input');
  await expect(input).toBeEnabled();
  await input.fill(text);
  await input.press('Enter');
  await expect(userMessages().last()).toHaveText(text);
}

test.beforeAll(async () => {
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Agent start</title></head><body><h1>Agent start</h1></body></html>');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://${SITE_HOST}:${(server.address() as AddressInfo).port}`;
  closeSite = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  scripts = await mkdtemp(path.join(tmpdir(), 'frost-e2e-surfaces-'));
});

test.afterEach(async () => {
  await closeApp(app);
  app = undefined;
});

test.afterAll(async () => {
  await closeSite?.();
  await rm(scripts, { recursive: true, force: true });
});

test('surface-draws-in-the-panel', async () => {
  await launchWith([{ text: ['Here is what I found on this page.'], toolCalls: [{ toolName: 'show_surface', input: SURFACE }] }, { text: ['The missing title is the first thing to fix.'] }]);
  await send('Audit this page');
  const card = surfaceCards();
  await expect(card).toHaveCount(1);
  await expect(card).toHaveAttribute('data-status', 'done');
  const surface = drawnSurfaces().getByTestId(SURFACE_TEST_IDS.surface);
  await expect(surface).toBeVisible();
  // In the reply after the text it came with, never inside the call's row.
  await expect(card.getByTestId(SURFACE_TEST_IDS.surface)).toHaveCount(0);
  await expect(card.getByTestId(AGENT_CHAT_TEST_IDS.traceToggle)).toContainText(AGENT_TRACE_TITLES.show_surface.done);
  expect(
    await page
      .locator('[data-testid="agent-message"][data-kind="assistant"]')
      .filter({ has: drawnSurfaces() })
      .evaluate((message) => [...message.children].map((child) => child.getAttribute('data-testid'))),
  ).toEqual([AGENT_CHAT_TEST_IDS.trace, 'agent-assistant-text', AGENT_CHAT_TEST_IDS.surfaces, AGENT_CHAT_TEST_IDS.footer]);
  // The metric's value is bound to the data model (a number there, text here).
  const metric = surface.getByTestId(SURFACE_TEST_IDS.metric);
  await expect(metric).toContainText('Health score');
  await expect(metric).toContainText('72');
  await expect(metric).toContainText('out of 100');
  // The issues, in the model's order, each with its severity in words.
  const issues = surface.getByTestId(SURFACE_TEST_IDS.issue);
  await expect(issues).toHaveCount(3);
  await expect(issues.nth(0)).toContainText('Error');
  await expect(issues.nth(0)).toContainText('Title is missing');
  await expect(issues.nth(1)).toContainText('Warning');
  await expect(issues.nth(2)).toContainText('Notice');
  await expect(surface.getByTestId(SURFACE_TEST_IDS.issues)).toContainText('Fix first');
  // The suggestions, drawn whole.
  const suggestions = surface.getByTestId(SURFACE_TEST_IDS.suggestion);
  await expect(suggestions).toHaveText([FIRST_LABEL, 'Show every warning on this page']);
  // A shown surface stands in for the call's output: the row's output block is not drawn.
  await expect(card.getByTestId('agent-tool-output')).toHaveCount(0);
  await expect(assistantTexts().last()).toHaveText('The missing title is the first thing to fix.');
  // Nothing was refused by the CSP or Trusted Types, and no stylesheet or script was injected.
  expect(await page.evaluate(() => document.querySelectorAll('style').length)).toBe(0);
  expect(await page.evaluate(() => document.adoptedStyleSheets.length)).toBe(0);
  expect(problems).toEqual([]);
});

test('surface-data-is-text', async () => {
  await launchWith([{ toolCalls: [{ toolName: 'show_surface', input: SURFACE }] }, { text: ['Done.'] }]);
  await send('Audit this page');
  const surface = drawnSurfaces().getByTestId(SURFACE_TEST_IDS.surface);
  await expect(surface).toBeVisible();
  // The markup is there as the characters the model wrote.
  await expect(surface.getByTestId(SURFACE_TEST_IDS.issue).first()).toContainText(MARKUP);
  // And made no element, ran nothing.
  expect(await page.getByTestId('agent-panel').locator('img, b, script, a, iframe').count()).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  expect(problems).toEqual([]);
});

test('suggestion-sends-its-label', async () => {
  await launchWith([{ toolCalls: [{ toolName: 'show_surface', input: SURFACE }] }, { text: ['The missing title is the first thing to fix.'] }, { text: ['A page without a title gets one made up by the search engine.'] }]);
  await send('Audit this page');
  const suggestions = drawnSurfaces().getByTestId(SURFACE_TEST_IDS.suggestion);
  await expect(assistantTexts().last()).toHaveText('The missing title is the first thing to fix.');
  await expect(page.getByTestId('agent-send')).toBeVisible();
  await expect(suggestions.first()).toBeEnabled();
  await expect(userMessages()).toHaveCount(1);
  await suggestions.first().click();
  // The press is the user's next message: the label, character for character, and one message only.
  await expect(userMessages()).toHaveCount(2);
  await expect(userMessages().last()).toHaveText(FIRST_LABEL);
  await expect(assistantTexts().last()).toHaveText('A page without a title gets one made up by the search engine.');
  // An answered card is a record: its suggestions rest.
  await expect(suggestions.first()).toBeDisabled();
  await expect(suggestions.nth(1)).toBeDisabled();
  expect(problems).toEqual([]);
});

test('a-press-grants-nothing', async () => {
  const next = `${origin}/next`;
  await launchWith([
    { toolCalls: [{ toolName: 'show_surface', input: SURFACE }] },
    { text: ['The missing title is the first thing to fix.'] },
    // The turn the press starts tries to open a page: it must ask, as it would for a typed message.
    { toolCalls: [{ toolName: 'navigate', input: { url: next } }] },
    { text: ['I did not open the page.'] },
  ]);
  await send('Audit this page');
  const suggestions = drawnSurfaces().getByTestId(SURFACE_TEST_IDS.suggestion);
  await expect(page.getByTestId('agent-send')).toBeVisible();
  await suggestions.first().click();
  await expect(userMessages().last()).toHaveText(FIRST_LABEL);
  await expect(page.getByTestId('agent-approval')).toBeVisible();
  await expect(page.getByTestId('agent-approval-destination')).toHaveText(next);
  // The surface itself never asked: the only approval is the navigation's.
  await expect(page.getByTestId('agent-approval')).toHaveCount(1);
  await page.getByTestId('agent-deny').click();
  await expect(assistantTexts().last()).toHaveText('I did not open the page.');
  expect(problems).toEqual([]);
});

test('refused-surface-draws-nothing', async () => {
  // The input is well-formed (the schema admits it), but its root names a child that is not there.
  const dangling = {
    components: [
      { id: 'root', component: 'Column', children: ['gone'] },
      { id: 'score', component: 'MetricTile', label: 'Health score', value: '72' },
    ],
  };
  await launchWith([{ toolCalls: [{ toolName: 'show_surface', input: dangling }] }, { text: ['That card could not be shown.'] }]);
  await send('Show me something');
  const card = surfaceCards();
  await expect(card).toHaveCount(1);
  await expect(card).toHaveAttribute('data-status', 'done');
  await expect(assistantTexts().last()).toHaveText('That card could not be shown.');
  // The model was told why; nothing was drawn.
  await expect(card.getByTestId('agent-tool-output')).toContainText('"shown":false');
  await expect(card.getByTestId('agent-tool-output')).toContainText('"refused"');
  await expect(page.getByTestId(SURFACE_TEST_IDS.surface)).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('long-words-stay-in-the-card', async () => {
  // Text with no place to break (an identifier, a hash), at each field's bound, in the panel at its smallest width.
  const word = (length: number) => ''.padEnd(length, 'an_identifier_with_no_place_to_break_');
  const text = word(AGENT_SURFACE_LIMITS.maxTextChars);
  const label = word(AGENT_SURFACE_LIMITS.maxLabelChars);
  const unbroken = {
    components: [
      { id: 'root', component: 'Column', children: ['score', 'issues', 'ask'] },
      { id: 'score', component: 'MetricTile', label: text, value: text, caption: text },
      { id: 'issues', component: 'IssueList', heading: text, issues: [{ severity: 'error', title: text, detail: text }] },
      { id: 'ask', component: 'Suggestion', label },
    ],
  };
  await launchWith([{ toolCalls: [{ toolName: 'show_surface', input: unbroken }] }, { text: ['Done.'] }]);
  const separator = page.getByTestId('agent-resize');
  await separator.focus();
  await page.keyboard.press('Home');
  await expect(separator).toHaveAttribute('aria-valuenow', String(AGENT_PANEL_WIDTH_RANGE.min));
  await send('Audit this page');
  const surface = drawnSurfaces().getByTestId(SURFACE_TEST_IDS.surface);
  await expect(surface).toBeVisible();
  await expect(surface.getByTestId(SURFACE_TEST_IDS.suggestion)).toHaveText(label);
  // Nothing in the surface reaches past the panel, and no element's text spills out of it.
  const panel = (await page.getByTestId('agent-panel').boundingBox())!;
  const spills = await surface.evaluate((root, edge) => {
    const name = (element: Element) => element.getAttribute('data-testid') ?? element.tagName;
    return [root, ...root.querySelectorAll('*')].filter((element) => element.getBoundingClientRect().right > edge || element.scrollWidth > element.clientWidth + 1).map(name);
  }, panel.x + panel.width + 0.5);
  expect(spills).toEqual([]);
  expect(problems).toEqual([]);
});
