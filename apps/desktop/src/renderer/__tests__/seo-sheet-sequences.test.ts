// @vitest-environment jsdom
// Acceptance: specs/surface-parts.feature.md (What the reader opened; Focus outlives its control),
// specs/seo-sidebar.feature.md (Sidebar: focus)
//
// What the reader opened, chose, scrolled to and stands on, through the sequences that take a panel
// away: {audit succeeds, audit fails, reload, panel change and return, return during an audit}. The
// audits are `runAudit`'s, of a page with something in every panel.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { runAudit, type SeoAuditResponse } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { PAGE_CHANGED_MESSAGE } from '@app/specs/page-ref.spec';
import type { SeoPanelId } from '@app/specs/seo-sidebar.spec';
import { jsonLd, okRobots } from '../../../../../packages/seo-core/src/__tests__/fixtures';
import { BUSY_PAGE, collectedSnapshot } from '../../../../../packages/seo-core/src/__tests__/coverage-cases';

const rerunAudit = vi.hoisted(() => vi.fn(() => Promise.resolve(true)));
const checkLinks = vi.hoisted(() => vi.fn(() => Promise.resolve('page-changed')));
/** What main answers of the AI checks; nothing comes unless a test has it. */
const ai = vi.hoisted(() => ({ answer: (_since: number) => new Promise<unknown>(() => undefined) }));
/** The page's stored notes; none come unless a test has some. */
const notes = vi.hoisted(() => ({ answer: () => new Promise<unknown>(() => undefined) }));
vi.mock('../ipc', () => {
  const never = () => new Promise<never>(() => undefined);
  const procedure: unknown = new Proxy(() => undefined, { get: (_target, key) => (key === 'then' ? undefined : key === 'query' || key === 'mutate' ? never : procedure) });
  const content = new Proxy({}, { get: (_target, key) => (key === 'getNotes' ? { query: () => notes.answer() } : (procedure as Record<PropertyKey, unknown>)[key]) });
  const checks = new Proxy({}, { get: (_target, key) => (key === 'checkLinks' || key === 'checkHreflang' ? { mutate: checkLinks } : (procedure as Record<PropertyKey, unknown>)[key]) });
  const aiChecks = new Proxy({}, { get: (_target, key) => (key === 'watch' ? { query: ({ sinceVersion }: { sinceVersion: number }) => ai.answer(sinceVersion) } : key === 'checkNow' ? { mutate: checkLinks } : (procedure as Record<PropertyKey, unknown>)[key]) });
  const ipc = new Proxy({}, { get: (_target, key) => (key === 'then' ? undefined : key === 'content' ? content : key === 'checks' ? checks : key === 'aiChecks' ? aiChecks : (procedure as Record<PropertyKey, unknown>)[key]) });
  return { ipc, actions: new Proxy({ rerunAudit }, { get: (target, key) => (key === 'then' ? undefined : key === 'rerunAudit' ? target.rerunAudit : never) }) };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = () => undefined;
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
const { SeoSidebar } = await import('../components/SeoSidebar');

const link = (path: string, kind: 'internal' | 'external', rel: string) => ({ href: `https://${kind === 'internal' ? 'example.com' : 'other.example'}${path}`, text: `To ${path}`, rel, target: null, kind });
const image = (name: string, alt: string | null) => ({ src: `https://example.com/${name}.png`, alt: alt === null ? null : { text: alt, length: alt.length }, loading: null, rendered: { width: 40, height: 40 }, natural: { width: 40, height: 40 }, width: '40', height: '40', inFirstViewport: false });
const PAGE = collectedSnapshot({
  ...BUSY_PAGE,
  title: null,
  titles: [],
  titleTotal: 0,
  links: [link('/a', 'internal', 'nofollow'), link('/b', 'external', ''), link('/c', 'external', 'nofollow')],
  linkTotal: 3,
  images: [image('jar', 'A jar'), image('cup', null), image('pot', null)],
  imageTotal: 3,
} as never);
const ANALYSED = runAudit(PAGE);
const audited = (takenAt = 1): SeoAuditResponse => ({ status: 'ready', url: PAGE.url, audit: { ...ANALYSED, takenAt } }) as SeoAuditResponse;
const PENDING: SeoAuditResponse = { status: 'pending', url: PAGE.url };
const FAILED: SeoAuditResponse = { status: 'unavailable', url: PAGE.url, reason: 'timeout' };

let host: HTMLDivElement;
let root: Root;
let jump: { panel: SeoPanelId; focus: boolean; seq: number } | null;
let documentSeq: number;
let seq = 0;
/** The sheet with `response`; `panel` jumps there, as the palette does. */
const show = (response: SeoAuditResponse, panel?: SeoPanelId) => {
  if (panel) jump = { panel, focus: false, seq: ++seq };
  const tab = { id: 1, url: PAGE.url, documentSeq, title: 'Tea', loading: false, error: null, crashed: false, highlight: 'off' } as unknown as TabState;
  return act(async () => {
    root.render(createElement(SeoSidebar, { tab, open: true, response, onOpenChange: () => undefined, jump: jump as never }));
    await settle();
  });
};
/** A disclosure's `toggle` event comes in a later task. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 2));
const click = (el: HTMLElement) =>
  act(async () => {
    el.focus();
    el.click();
    await settle();
  });
const find = <T extends HTMLElement = HTMLElement>(selector: string) => host.querySelector<T>(selector)!;
const one = <T extends HTMLElement = HTMLElement>(id: string) => find<T>(`[data-testid="${id}"]`);
const all = (selector: string) => [...host.querySelectorAll<HTMLElement>(`.seo-body ${selector}`)];
const body = () => find('.seo-body');
const scrollTo = (top: number) =>
  act(async () => {
    body().scrollTop = top;
    body().dispatchEvent(new Event('scroll'));
  });
/** The browser's clamp: the skeleton is shorter than what it stands for. */
const clamp = () => scrollTo(0);

const words = (el: Element) => el.textContent!.trim();
/** Every disclosure and choice of the panel, as it stands. */
const state = () => ({
  open: all('details').map((el) => `${words(el.querySelector('summary')!)}: ${(el as HTMLDetailsElement).open}`),
  expanded: all('button[aria-expanded]').map((el) => `${words(el)}: ${el.getAttribute('aria-expanded')}`),
  pressed: all('button[aria-pressed]').map((el) => `${words(el)}: ${el.getAttribute('aria-pressed')}`),
  typed: all(TYPED).map((el) => (el as HTMLInputElement).value),
});
/** What the reader types to choose what shows (not a form, nor a note, which is stored). */
const TYPED = '[data-testid="seo-links-search"], [data-testid="seo-serp-site-name-input"]';
/** Turns every disclosure around, takes the last choice of each group and types in the filters. */
const changeAll = async () => {
  for (const input of all(TYPED))
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'other');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  for (const summary of all('details > summary')) await click(summary);
  for (const group of all('[role="group"]')) {
    const other = [...group.querySelectorAll<HTMLButtonElement>('button[aria-pressed="false"]')].filter((button) => !button.disabled).at(-1);
    if (other) await click(other);
  }
  for (const button of all('button[aria-expanded="false"]')) if (button.isConnected && !button.hasAttribute('aria-haspopup')) await click(button);
};

beforeEach(async () => {
  rerunAudit.mockClear();
  jump = null;
  documentSeq = 1;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const PANELS = ['overview', 'on-page', 'content', 'links', 'images', 'social', 'schema', 'indexability', 'speed', 'compliance', 'javascript', 'visibility'] as const satisfies readonly SeoPanelId[];
const elsewhere = (panel: SeoPanelId): SeoPanelId => (panel === 'links' ? 'images' : 'links');

const SEQUENCES: Readonly<Record<string, (panel: SeoPanelId) => Promise<void>>> = {
  'an audit succeeds': async () => {
    await show(PENDING);
    await show(audited(2));
  },
  'a rescoring, with no skeleton': () => show(audited(2)),
  'an audit fails, then another succeeds': async () => {
    await show(PENDING);
    await show(FAILED);
    await show(PENDING);
    await show(audited(2));
  },
  'another panel and back': async (panel) => {
    await show(audited(), elsewhere(panel));
    await show(audited(), panel);
  },
  'back during an audit': async (panel) => {
    await show(audited(), elsewhere(panel));
    await show(PENDING);
    await show(PENDING, panel);
    await show(audited(2));
  },
};

describe('what-the-reader-opened-stays', () => {
  for (const panel of PANELS) {
    test(panel, async () => {
      await show(audited(), panel);
      const start = state();
      await changeAll();
      const left = state();
      // The page has something to open or choose in every panel, or this says nothing.
      expect(left).not.toEqual(start);
      for (const [name, run] of Object.entries(SEQUENCES)) {
        await run(panel);
        expect(state(), name).toEqual(left);
      }
      // The same address loaded again is another document, also when the panel never goes away.
      documentSeq = 2;
      await show(audited(3));
      expect(state(), 'reload').toEqual(start);
      await changeAll();
      documentSeq = 3;
      await show(PENDING);
      await show(audited(4));
      expect(state(), 'reload with a skeleton').toEqual(start);
    }, 20_000); // Some 80 clicks, each a render of the whole sheet.
  }
});

test('every-disclosure-is-kept', () => {
  const components = join(import.meta.dirname, '../components');
  // Projects' and the rankings' parts of `changes` are no panels of the sheet.
  const files = [...readdirSync(join(components, 'seo')).map((file) => `seo/${file}`), 'changes/Changes.tsx', 'changes/Screenshots.tsx', 'changes/Inspector.tsx'];
  const plain = files.flatMap((file) => [...readFileSync(join(components, file), 'utf8').matchAll(/<details[\s>]/g)].map(() => file));
  // The kept one itself, and Search Console's dates, a menu that closes when one is picked.
  expect(plain).toEqual(['seo/GscPanel.tsx', 'seo/SheetSection.tsx']);
});

test('scroll-outlives-an-audit', async () => {
  await show(audited(), 'on-page');
  await scrollTo(240);
  await show(PENDING);
  await clamp();
  await show(audited(2));
  expect(body().scrollTop).toBe(240);
  // An audit that failed on the way.
  await show(PENDING);
  await clamp();
  await show(FAILED);
  await show(PENDING);
  await show(audited(3));
  expect(body().scrollTop).toBe(240);
  // Another panel starts at its top, also when an audit is on.
  await show(PENDING);
  await clamp();
  await show(PENDING, 'links');
  await show(audited(4));
  expect(body().scrollTop).toBe(0);
  // Another document too.
  await scrollTo(120);
  documentSeq = 2;
  await show(PENDING);
  await clamp();
  await show(audited(5));
  expect(body().scrollTop).toBe(0);
});

describe('back-to-where-the-button-was', () => {
  /** On-Page, scrolled, then Links by the row's button. */
  const leave = async () => {
    await show(audited(), 'on-page');
    await click(one('seo-links-section').querySelector('summary')!);
    await scrollTo(180);
    await click(one('seo-jump-links'));
    expect(one('seo-panel').dataset.panel).toBe('links');
    expect(document.activeElement).toBe(one('seo-links-search'));
  };
  const returned = () => {
    expect(one('seo-panel').dataset.panel).toBe('on-page');
    expect(document.activeElement).toBe(one('seo-jump-links'));
    expect(body().scrollTop).toBe(180);
    expect(find('.finding-back')).toBeNull();
  };

  test('at once', async () => {
    await leave();
    await click(find('.finding-back'));
    returned();
  });

  test('after an audit', async () => {
    await leave();
    await show(PENDING);
    await show(audited(2));
    await click(find('.finding-back'));
    returned();
  });

  test('during an audit', async () => {
    await leave();
    await show(PENDING);
    await click(find('.finding-back'));
    // The skeleton: the Audit button holds the focus until the row's button is there.
    expect(document.activeElement).toBe(one('seo-rerun'));
    await clamp();
    await show(audited(2));
    returned();
  });

  test('during an audit that fails', async () => {
    await leave();
    await show(PENDING);
    await click(find('.finding-back'));
    await show(FAILED);
    expect(document.activeElement).toBe(one('seo-retry'));
    await click(one('seo-retry'));
    await show(PENDING);
    await show(audited(2));
    returned();
  });

  test('the focus stays where the reader went meanwhile', async () => {
    await leave();
    await show(PENDING);
    await click(find('.finding-back'));
    one('seo-collapse').focus();
    await show(audited(2));
    expect(document.activeElement).toBe(one('seo-collapse'));
    expect(body().scrollTop).toBe(180);
  });

  test('nor does it come back to one who went somewhere and left it', async () => {
    const wentTo = async (go: () => unknown) => {
      await leave();
      await show(PENDING);
      await click(find('.finding-back'));
      await act(async () => void go());
      await show(audited(2));
      expect(document.activeElement).toBe(document.body);
      expect(one('seo-panel').dataset.panel).toBe('on-page');
      expect(body().scrollTop).toBe(180);
    };
    await wentTo(() => {
      one('seo-collapse').focus();
      one('seo-collapse').blur();
    });
    // A press on something that takes no focus leaves none.
    await wentTo(() => {
      body().dispatchEvent(new Event('pointerdown', { bubbles: true }));
      (document.activeElement as HTMLElement).blur();
    });
    // The next way back is a new one.
    await leave();
    await show(PENDING);
    await click(find('.finding-back'));
    await show(audited(3));
    returned();
  });

  test('a rail pick or a reload drops it', async () => {
    await leave();
    await show(PENDING);
    await click(find('.finding-back'));
    await show(PENDING, 'images');
    await show(audited(2), 'on-page');
    expect(document.activeElement).not.toBe(one('seo-jump-links'));
    expect(body().scrollTop).toBe(0);
    await leave();
    await show(PENDING);
    await click(find('.finding-back'));
    documentSeq = 2;
    await show(PENDING);
    await show(audited(3));
    expect(document.activeElement).not.toBe(one('seo-jump-links'));
    expect(body().scrollTop).toBe(0);
  });
});

describe('a-failed-audit-hands-the-focus-on', () => {
  test('to Retry, and back to Audit', async () => {
    await show(audited(), 'on-page');
    await click(one('seo-rerun'));
    await show(PENDING);
    expect(document.activeElement).toBe(one('seo-rerun'));
    await show(FAILED);
    expect(document.activeElement).toBe(one('seo-retry'));
    await click(one('seo-retry'));
    await show(PENDING);
    expect(document.activeElement).toBe(one('seo-rerun'));
    await show(audited(2));
    expect(document.activeElement).toBe(one('seo-rerun'));
  });

  test('to the collapse button when no audit can run', async () => {
    await show(audited(), 'on-page');
    await click(one('seo-rerun'));
    await show(PENDING);
    await show({ ...FAILED, reason: 'crashed' } as SeoAuditResponse);
    expect(one('seo-retry')).toBeNull();
    expect(document.activeElement).toBe(one('seo-collapse'));
  });

  test('to Retry once it can run, when the request was still on its way', async () => {
    let answer = (_ok: boolean) => undefined as void;
    rerunAudit.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await show(audited(), 'on-page');
    await click(one('seo-rerun'));
    await show(PENDING);
    await show(FAILED);
    expect(document.activeElement).toBe(one('seo-collapse'));
    await act(async () => answer(true));
    expect(document.activeElement).toBe(one('seo-retry'));
  });

  test('only from Audit', async () => {
    await show(audited(), 'on-page');
    await click(one('seo-rerun'));
    await show(PENDING);
    one('seo-address').focus();
    await show(FAILED);
    expect(document.activeElement).toBe(one('seo-address'));
    // Nor when nothing has it.
    await show(PENDING);
    one('seo-address').blur();
    await show(FAILED);
    expect(document.activeElement).toBe(document.body);
  });
});

test('a-title-finding-opens-the-preview', async () => {
  const pressed = () => find('[data-testid="seo-content-view"][aria-pressed="true"]').textContent;
  await show(audited(), 'content');
  await click(find('[data-testid="seo-content-view"][data-view="readability"]'));
  await show(audited(), 'overview');
  // The rail keeps the chosen view.
  await click(find('[data-testid="seo-rail-item"][data-panel="content"]'));
  expect(pressed()).toBe('Readability');
  await show(audited(), 'overview');
  const issue = find('[data-testid="seo-issue"][data-rule-id="title-missing"]');
  if (issue.dataset.open !== 'true') await click(issue.querySelector<HTMLElement>('[data-testid="seo-issue-toggle"]')!);
  await click([...issue.querySelectorAll('button')].find((button) => button.textContent === 'Open in Content')!);
  expect(one('seo-panel').dataset.panel).toBe('content');
  expect(pressed()).toBe('Preview');
  expect(one('seo-content-snippet').hidden).toBe(false);
  // For this visit, also over an audit; the reader's own choice is back the next time.
  await show(PENDING);
  await show(audited(2));
  expect(pressed()).toBe('Preview');
  await show(audited(2), 'overview');
  await click(find('[data-testid="seo-rail-item"][data-panel="content"]'));
  expect(pressed()).toBe('Readability');
});

describe('a-refused-check-keeps-its-button', () => {
  const ready = (takenAt: number): SeoAuditResponse => ({ ...audited(takenAt), documentSeq } as SeoAuditResponse);
  const button = () => one('seo-link-checks-start');
  /** Pressed as the page is loaded again: refused, then the panel goes until the new document's audit. */
  const refused = async () => {
    await show(ready(1), 'links');
    await click(button());
    expect(one('seo-sheet-flash').textContent).toBe(PAGE_CHANGED_MESSAGE);
    expect(document.activeElement).toBe(button());
    documentSeq = 2;
    await show(PENDING);
    // Said on the sheet, over the skeleton too; Audit holds the focus meanwhile.
    expect(one('seo-sheet-flash').textContent).toBe(PAGE_CHANGED_MESSAGE);
    expect(button()).toBeNull();
    expect(document.activeElement).toBe(one('seo-rerun'));
  };

  test('once its panel is back', async () => {
    await refused();
    await show(ready(2));
    expect(document.activeElement).toBe(button());
    expect(button().getAttribute('aria-disabled')).toBeNull();
  });

  test('or what opens the disclosure it is in, closed again in a new document', async () => {
    await show(ready(1), 'indexability');
    const check = () => all('.seo-hreflang-checks button')[0]!;
    await click(check().closest('details')!.querySelector('summary')!);
    expect(check().closest('details')!.open).toBe(true);
    await click(check());
    documentSeq = 2;
    await show(PENDING);
    await show(ready(2));
    const row = check().closest('details')!;
    expect(row.open).toBe(false);
    expect(document.activeElement).toBe(row.querySelector('summary'));
  });

  test('that comes later than its panel, unless the reader has moved', async () => {
    for (const goes of [false, true]) {
      documentSeq = 1;
      const check = () => one('ai-checks-check');
      let answer = (): void => undefined;
      const idle = { version: 1, tabId: 1, mode: 'on-request', model: { route: 'byok-anthropic', modelId: 'anthropic/claude-sonnet-5-5' }, url: PAGE.url, check: { status: 'idle' } };
      ai.answer = (since) => new Promise((resolve) => since < 1 && (answer = () => resolve(idle)));
      const answered = () => act(async () => { answer(); await settle(); });
      await show(ready(1), 'overview');
      await answered();
      await click(check());
      documentSeq = 2;
      await show(PENDING);
      await show(ready(2));
      expect(check()).toBeNull();
      expect(document.activeElement).toBe(one('seo-rerun'));
      if (goes) one('seo-address').focus();
      await answered();
      expect(check()).not.toBeNull();
      expect(document.activeElement).toBe(goes ? one('seo-address') : check());
      await show(ready(2), 'images');
    }
  });

  test('not when the reader went elsewhere, ran an audit or opened another panel meanwhile', async () => {
    await refused();
    one('seo-address').focus();
    await show(ready(2));
    expect(document.activeElement).toBe(one('seo-address'));
    documentSeq = 1;
    await refused();
    await show(FAILED);
    await click(one('seo-retry'));
    await show(PENDING);
    await show(ready(3));
    expect(document.activeElement).toBe(one('seo-rerun'));
    documentSeq = 1;
    await refused();
    await show(PENDING, 'images');
    await show(ready(4));
    await show(ready(4), 'links');
    expect(document.activeElement).not.toBe(button());
  });
});

describe('a-preview-jump-shows-the-page-itself', () => {
  // A title and a description too wide for any device, on a page with a video.
  const text = 'Mountain water makes the mildest teas, '.repeat(8).trim();
  const wide = runAudit(collectedSnapshot({ title: text, titles: [{ text, length: text.length }], titleTotal: 1, metaDescriptions: [{ text, length: text.length }], metaDescriptionTotal: 1, jsonLd: [jsonLd({ '@context': 'https://schema.org', '@type': 'VideoObject', name: 'Tea' })], jsonLdTotal: 1 } as never));
  const at = (takenAt = 1): SeoAuditResponse => ({ status: 'ready', url: wide.url, audit: { ...wide, takenAt } });
  const preview = () => ({
    source: find('[data-testid="seo-snippet-source"][aria-pressed="true"]').textContent!.trim(),
    format: find('[data-testid="seo-serp-variant"][aria-pressed="true"]').dataset.variant,
  });
  const device = () => find('[data-testid="seo-serp-device"][aria-pressed="true"]').dataset.device;
  const rail = () => click(find('[data-testid="seo-rail-item"][data-panel="content"]'));
  /** A draft, the video's card and `saved` chosen by the reader. */
  const choose = async (saved: string) => {
    notes.answer = () => Promise.resolve({ query: '', variants: [{ slot: 1, title: 'My draft', description: 'Mine' }], generation: 0 });
    await show(at(), 'content');
    await click(find(`[data-testid="seo-serp-device"][data-device="${saved}"]`));
    await click(find('[data-testid="seo-snippet-source"][data-source="draft"]'));
    await click(find('[data-testid="seo-serp-variant"][data-variant="video"]'));
    expect(preview()).toEqual({ source: 'Draft 1', format: 'video' });
  };
  /** The rail has the reader's own choices again. */
  const kept = async (saved: string) => {
    await show(at(), 'overview');
    await rail();
    expect(preview()).toEqual({ source: 'Draft 1', format: 'video' });
    await click(find('[data-testid="seo-serp-variant"][data-variant="standard"]'));
    expect(device()).toBe(saved);
  };
  afterEach(() => {
    notes.answer = () => new Promise(() => undefined);
  });

  test('from On-Page, on mobile', async () => {
    await choose('desktop');
    await show(at(), 'on-page');
    await click(one('seo-mobile-cut'));
    expect(preview()).toEqual({ source: 'This page', format: 'standard' });
    expect(device()).toBe('mobile');
    await kept('desktop');
  });

  test.each(['title-too-wide', 'meta-description-too-wide'])('from the finding %s, on desktop', async (rule) => {
    await choose('mobile');
    await show(at(), 'overview');
    if (!find(`[data-testid="seo-issue"][data-rule-id="${rule}"]`)) await click(one('seo-count-info'));
    const issue = find(`[data-testid="seo-issue"][data-rule-id="${rule}"]`);
    if (issue.dataset.open !== 'true') await click(issue.querySelector<HTMLElement>('[data-testid="seo-issue-toggle"]')!);
    await click([...issue.querySelectorAll('button')].find((button) => button.textContent === 'Open in Content')!);
    expect(preview()).toEqual({ source: 'This page', format: 'standard' });
    expect(device()).toBe('desktop');
    await kept('mobile');
  });
});

test('a-late-first-finding-starts-open', async () => {
  const issues = () => all('[data-testid="seo-issue"]').map((row) => [row.dataset.ruleId, row.dataset.open]);
  // Clean so far, then robots.txt answers for the same extraction.
  const found = runAudit(collectedSnapshot({ robots: okRobots('User-agent: *\nDisallow: /') }));
  const blocked = found.findings.filter((finding) => finding.ruleId === 'robots-txt-blocks-googlebot');
  expect(blocked).toHaveLength(1);
  const at = (findings: typeof blocked): SeoAuditResponse => ({ status: 'ready', url: found.url, audit: { ...found, takenAt: 1, findings } });
  await show(at([]), 'overview');
  expect(issues()).toEqual([]);
  await show(at(blocked));
  expect(issues()).toEqual([['robots-txt-blocks-googlebot', 'true']]);
  // A worse one after it does not take its place under the reader.
  const worse = { ...blocked[0]!, ruleId: 'x-robots-noindex' } as (typeof blocked)[number];
  await show(at([worse, ...blocked]));
  expect(issues()).toEqual([['x-robots-noindex', 'false'], ['robots-txt-blocks-googlebot', 'true']]);
  await show(at(blocked));
  // One the reader closed stays closed, over another panel and a rescoring too.
  await click(find('[data-testid="seo-issue-toggle"]'));
  expect(issues()).toEqual([['robots-txt-blocks-googlebot', 'false']]);
  await show(at(blocked), 'links');
  await show(at(blocked), 'overview');
  await show(at(blocked));
  expect(issues()).toEqual([['robots-txt-blocks-googlebot', 'false']]);
});

test('a-finding-filters-images-for-that-visit', async () => {
  const pressed = () => find('[data-testid="seo-images-filter"][aria-pressed="true"]').dataset.filter;
  await show(audited(), 'overview');
  const issue = find('[data-testid="seo-issue"][data-rule-id="images-missing-alt"]');
  if (issue.dataset.open !== 'true') await click(issue.querySelector<HTMLElement>('[data-testid="seo-issue-toggle"]')!);
  await click([...issue.querySelectorAll('button')].find((button) => button.textContent === 'Inspect images')!);
  expect(pressed()).toBe('missing-alt');
  await show(PENDING);
  await show(audited(2));
  expect(pressed()).toBe('missing-alt');
  await show(audited(2), 'overview');
  await show(audited(2), 'images');
  expect(pressed()).toBe('all');
});
