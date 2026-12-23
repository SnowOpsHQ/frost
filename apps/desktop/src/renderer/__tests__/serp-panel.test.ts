// @vitest-environment jsdom
// Acceptance: specs/serp-panels.feature.md (SERP panel), specs/surface-parts.feature.md (An answer is of one page)
import { act, createElement } from 'react';
import { beforeEach, expect, test, vi } from 'vitest';
import type { TabState } from '@app/specs/browser.spec';
import type { SerpTabState } from '@app/specs/serp-service.schema';
import { later, panelCases, panelHost } from './panel-cases';
import { readingOf, searchUrl, snapshotOf, tabAt } from './search-panels-fixtures';

type Watch = { readonly tabId: number; readonly sinceVersion: number };
const main = vi.hoisted(() => ({ watch: vi.fn(), open: vi.fn(), update: vi.fn() }));
vi.mock('../ipc', () => {
  const never = () => new Promise<never>(() => undefined);
  const procedure: unknown = new Proxy(() => undefined, { get: (_target, key) => (key === 'then' ? undefined : key === 'query' || key === 'mutate' ? never : procedure) });
  const known: Record<string, unknown> = { watch: { query: main.watch }, openDestination: { mutate: main.open }, checkPackUpdate: { mutate: main.update } };
  const serp = new Proxy({}, { get: (_target, key) => known[String(key)] ?? procedure });
  return { ipc: new Proxy({}, { get: (_target, key) => (key === 'serp' ? serp : procedure) }), actions: new Proxy({}, { get: () => never }) };
});
const { Serp } = await import('../components/seo/Serp');

const { draw, settle, all, one, find, text, press, goElsewhere, focused, elsewhere } = panelHost();
/** Main's long-poll: each call waits until `say` answers it. */
let asked: { input: Watch; answer: (state: SerpTabState) => void; fail: (reason: unknown) => void }[] = [];
const say = async (state: SerpTabState) => {
  await act(async () => asked.at(-1)!.answer(state));
  await settle();
};
const show = (tab: TabState) => draw(createElement(Serp, { tab }));
const domains = () => all('[data-testid="serp-ownership-row"]');
const domain = (name: string) => domains().find((row) => row.dataset.domain === name);
const FIVE = ['a.example', 'b.example', 'c.example', 'd.example', 'e.example'];

beforeEach(() => {
  asked = [];
  main.watch.mockImplementation((input: Watch) => {
    const { promise, answer, fail } = later<SerpTabState>();
    asked.push({ input, answer, fail });
    return promise;
  });
  main.open.mockReset().mockResolvedValue({ status: 'opened', tabId: 2 });
  main.update.mockReset().mockResolvedValue('not-newer');
});

panelCases('serp', {
  'partial-answer': async () => {
    await show(tabAt(searchUrl('tea')));
    await say(readingOf(snapshotOf('tea', ['a.example', 'a.example', 'b.example'], true), 1));
    // Count, share and whose results these are: of what was read.
    expect(one('serp-ownership')!.getAttribute('aria-label')).toBe('Who owns page 1, the organic results read only');
    expect(domain('a.example')!.textContent).toContain('67% of organic read · 2 results read at');
    expect(one('serp-owner-count')!.textContent).toBe('2 organic domains among the results read');
    expect(one('serp-composition')!.getAttribute('aria-label')).toMatch(/^4 results read · partial: /);
    expect(one('serp-cut')!.textContent).toMatch(/^4 results read · partial\./);
    expect(text()).not.toMatch(/first/i);
    // A domain picked where it had an organic result: here it is only in the snippet, of the results read.
    await press(domain('b.example'));
    await say(readingOf(snapshotOf('tea', ['a.example'], true, 'b.example'), 2));
    expect(domain('b.example')!.textContent).toContain('No organic result among those read');
    expect(one('serp-owner-count')!.textContent).toBe('1 organic domain among the results read');
    // An owner that is not known is not counted, and is no missing link.
    const whole = snapshotOf('tea', ['a.example', 'a.example'], false, 'b.example');
    const results = [...whole.results, { ...whole.results[0]!, rank: 4, position: 3, url: 'https://www.google.com/url?x=1', domain: null }];
    await say(readingOf({ ...whole, results, composition: { ...whole.composition, counts: { ...whole.composition.counts, organic: 3 } } }, 4));
    expect(domain('a.example')!.textContent).toContain('100% of organic with a known owner · 2 results at');
    expect(one('serp-owner-count')!.textContent).toBe('1 known organic domain');
    expect(one('serp-ownership-note')!.textContent).toBe('1 organic result is not counted: its link does not say whose it is.');
    expect(one('serp-results')!.textContent).toContain('Owner not known');
    expect(one('serp-results')!.textContent).not.toContain('No link');
    // No owner at all among the results read.
    await say(readingOf({ ...snapshotOf('tea', ['a.example'], true), ownership: { page: 1, organic: 0, complete: false, domains: [] }, composition: { ...snapshotOf('tea', []).composition } }, 5));
    await press(domain('b.example'));
    expect(one('serp-no-owners')!.textContent).toBe('No organic results with a link among the results read.');
  },
  'failed-answer': async () => {
    vi.useFakeTimers();
    try {
      await act(async () => undefined);
      const drawn = show(tabAt(searchUrl('tea')));
      await vi.runOnlyPendingTimersAsync();
      await drawn;
      await act(async () => asked[0]!.fail(new Error('gone')));
      // Nothing is claimed of the page, and it is asked again.
      expect(one('serp-state-title')!.textContent).toBe('Reading this tab…');
      expect(text()).not.toMatch(/no |not /i);
      await act(async () => vi.advanceTimersByTimeAsync(1_100));
      expect(asked).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  },
  'answer-for-the-page-before': async () => {
    await show(tabAt(searchUrl('tea')));
    await say(readingOf(snapshotOf('tea', FIVE), 1));
    expect(domains()).not.toHaveLength(0);
    // Another search in the same document, a reload, and another page: the last reading goes at once.
    for (const next of [tabAt(searchUrl('coffee')), tabAt(searchUrl('tea'), 2), tabAt('https://shop.example/', 2)]) {
      await show(next);
      expect(domains(), next.url).toHaveLength(0);
      expect(one('serp-open-in'), next.url).toBeNull();
      expect(one('serp-state-title')!.textContent).toBe('Reading this tab…');
      await show(tabAt(searchUrl('tea')));
      expect(domains()).not.toHaveLength(0);
    }
    // An answer of the page before that arrives after the tab moved on is not shown either; the page's own is.
    await show(tabAt(searchUrl('coffee'), 2));
    await say(readingOf(snapshotOf('tea', FIVE), 2));
    expect(domains()).toHaveLength(0);
    await say(readingOf(snapshotOf('coffee', FIVE), 3, 2));
    expect(domains()).not.toHaveLength(0);
    // A place in the page is no other page.
    await show(tabAt(`${searchUrl('coffee')}#more`, 2));
    expect(domains()).not.toHaveLength(0);
    // Two long searches that differ only at their end, in one document.
    const long = (end: string) => `${searchUrl('milk')}&oq=${'x'.repeat(3_000)}${end}`;
    await show(tabAt(long('a'), 3));
    await say(readingOf(snapshotOf('milk', FIVE), 4, 3, long('a')));
    expect(domains()).not.toHaveLength(0);
    await show(tabAt(long('b'), 3));
    expect(domains()).toHaveLength(0);
    // An address too long for main to name: that answer is of the page it was asked for, and of no other.
    const unnamed = { ...readingOf(snapshotOf('milk', FIVE), 5), serp: { status: 'not-serp', tabId: 1, url: '' } } as const;
    await say(unnamed);
    expect(one('serp-panel')!.dataset.state).toBe('not-serp');
    const before = asked.length;
    await show(tabAt(long('c'), 3));
    expect(one('serp-state-title')!.textContent).toBe('Reading this tab…');
    expect(asked.slice(before).map((call) => call.input.sinceVersion)).toEqual([-1]);
    await act(async () => asked[before - 1]!.answer({ ...unnamed, version: 6 }));
    expect(one('serp-state-title')!.textContent).toBe('Reading this tab…');
  },
  'answer-after-another-choice': async () => {
    const opened = later<unknown>();
    main.open.mockReturnValue(opened.promise);
    await show(tabAt(searchUrl('tea')));
    await say(readingOf(snapshotOf('tea', FIVE), 1));
    await press(one('serp-open-in-perplexity'));
    expect(main.open).toHaveBeenCalledWith({ tabId: 1, documentSeq: 1, url: searchUrl('tea'), destination: 'perplexity', engine: 'google', query: 'tea' });
    // Pressed again while it opens: one request.
    await press(one('serp-open-in-chatgpt') ?? one('serp-open-in-perplexity'));
    expect(main.open).toHaveBeenCalledTimes(1);
    // The tab searches for something else before it is answered: nothing is said beside the new search.
    await show(tabAt(searchUrl('coffee'), 2));
    await say(readingOf(snapshotOf('coffee', FIVE), 2, 2));
    await act(async () => opened.answer({ status: 'refused', reason: 'no-tab' }));
    expect(one('serp-open-in-flash')?.textContent ?? '').toBe('');
    expect(one('serp-open-in-perplexity')!.getAttribute('aria-disabled')).toBeNull();
    // A domain picked in one search is no pick in another.
    await press(domain('b.example'));
    await show(tabAt(searchUrl('milk'), 3));
    await say(readingOf(snapshotOf('milk', FIVE), 3, 3));
    expect(domain('b.example')!.getAttribute('aria-pressed')).toBe('false');
  },
  'navigation-while-waiting': async () => {
    await show(tabAt(searchUrl('tea')));
    await show(tabAt('https://shop.example/', 2));
    await say({ ...readingOf(snapshotOf('tea', FIVE), 1), serp: { status: 'not-serp', tabId: 1, url: searchUrl('tea') } });
    expect(one('serp-state-title')!.textContent).toBe('Reading this tab…');
    await say({ ...readingOf(snapshotOf('tea', FIVE), 2), serp: { status: 'not-serp', tabId: 1, url: 'https://shop.example/' } });
    expect(one('serp-panel')!.dataset.state).toBe('not-serp');
  },
  'focused-control-goes-away': async () => {
    await show(tabAt(searchUrl('tea')));
    await say(readingOf(snapshotOf('tea', FIVE), 1));
    const more = () => one('serp-ownership-more');
    // Exactly five owners, the fifth picked: "Fewer domains" folds nothing and goes.
    await press(more());
    await press(domain('e.example'));
    expect(focused()).toBe(domain('e.example'));
    await press(more());
    expect(more()).toBeNull();
    expect(focused()).toBe(domain('e.example'));
    // Unpicked while folded, the fifth goes: "1 more domain" stands for it.
    await press(domain('e.example'));
    expect(domain('e.example')).toBeUndefined();
    expect(focused()).toBe(more());
    // A pick this reading does not have, unpicked.
    await press(domain('b.example'));
    await say(readingOf(snapshotOf('tea', ['a.example']), 2));
    await press(domain('b.example'));
    expect(focused()).toBe(domain('a.example'));
    // The page goes: what the panel says now. And not when the user has gone elsewhere.
    await show(tabAt(searchUrl('coffee'), 2));
    expect(focused()).toBe(one('serp-state-title'));
    await show(tabAt(searchUrl('tea')));
    await act(async () => domain('a.example')!.focus());
    await goElsewhere();
    await show(tabAt(searchUrl('coffee'), 2));
    expect(focused()).toBe(elsewhere());
  },
});

test('serp-busy-button-keeps-the-focus', async () => {
  main.update.mockReturnValue(new Promise(() => undefined));
  await show(tabAt(searchUrl('tea')));
  await say(readingOf(snapshotOf('tea', FIVE), 1));
  await press(one('serp-pack-update'));
  const checking = readingOf(snapshotOf('tea', FIVE), 2);
  await say({ ...checking, pack: { ...checking.pack, checking: true } });
  expect(one('serp-pack-update')!.getAttribute('aria-disabled')).toBe('true');
  expect(focused()).toBe(one('serp-pack-update'));
  await press(one('serp-pack-update'));
  expect(main.update).toHaveBeenCalledTimes(1);
});

test('serp-tools-stay-open-across-a-page', async () => {
  await show(tabAt(searchUrl('tea')));
  await say(readingOf(snapshotOf('tea', FIVE), 1));
  await press(find('.serp-toolbox > summary'));
  expect((find('.serp-toolbox') as HTMLDetailsElement).open).toBe(true);
  await show(tabAt(searchUrl('coffee'), 2));
  expect(find('.serp-toolbox')).toBeNull();
  await say(readingOf(snapshotOf('coffee', FIVE), 2, 2));
  expect((find('.serp-toolbox') as HTMLDetailsElement).open).toBe(true);
});
