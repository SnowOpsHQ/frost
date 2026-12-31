// @vitest-environment jsdom
// Acceptance: specs/gsc-panel.feature.md (Panel, Reading), specs/surface-parts.feature.md (An answer is of one page)
import { act, createElement } from 'react';
import { beforeEach, expect, test, vi } from 'vitest';
import { GSC_READ_DEBOUNCE_MS } from '@app/specs/gsc-panel.spec';
import { gscDateRange, type GscDateRange, type GscStatus } from '@app/specs/gsc.spec';
import type { GscCountriesAnswer, GscPerformanceAnswer, GscPerformanceQuery, GscQueriesAnswer } from '@app/specs/gsc.schema';
import { datesLabel, formatDay } from '../gsc-view';
import { later, panelCases, panelHost } from './panel-cases';
import { tabAt } from './search-panels-fixtures';

type Read<T> = { readonly input: GscPerformanceQuery; readonly answer: (value: T) => void; readonly fail: (reason: unknown) => void };
const main = vi.hoisted(() => ({ watched: false, performance: [] as unknown[], queries: [] as unknown[], countries: [] as unknown[] }));
vi.mock('../ipc', () => {
  const never = () => new Promise<never>(() => undefined);
  const status: GscStatus = { configured: true, entitled: true, connected: true, connecting: false, keychain: 'persistent', error: null, version: 1 };
  const kept = (list: unknown[]) => (input: unknown) => {
    const read = later<unknown>();
    list.push({ input, answer: read.answer, fail: read.fail });
    return read.promise;
  };
  return {
    actions: {},
    ipc: {
      account: { watch: { query: never }, settingsWatch: { query: never } },
      gsc: {
        watch: { query: () => (main.watched ? never() : ((main.watched = true), Promise.resolve(status))) },
        performance: { query: kept(main.performance) },
        topQueries: { query: kept(main.queries) },
        countries: { query: kept(main.countries) },
      },
    },
  };
});

const PAGE = 'https://www.example.com/a';
const { draw, wait, all, one, text, press, goElsewhere, focused, elsewhere } = panelHost();
const reads = main.performance as Read<GscPerformanceAnswer>[];
const queryReads = main.queries as Read<GscQueriesAnswer>[];
const countryReads = main.countries as Read<GscCountriesAnswer>[];
const range = (days: 7 | 28): GscDateRange => gscDateRange(days, Date.now());
const property = { siteUrl: 'sc-domain:example.com', kind: 'domain', permissionLevel: 'siteOwner' } as const;
const performance = (clicks: number, over: GscDateRange): GscPerformanceAnswer => {
  const totals = { clicks, impressions: clicks * 10, ctr: clicks === 0 ? 0 : 0.1, position: clicks === 0 ? null : 3 };
  return { status: 'ok', property, scope: 'page', range: over, totals, rows: clicks === 0 ? [] : [{ date: over.start, ...totals }] } as GscPerformanceAnswer;
};
/** Answers read `at` (the last one, by default) and its queries. */
const say = (answer: GscPerformanceAnswer, at = reads.length - 1) =>
  act(async () => {
    reads[at]!.answer(answer);
    queryReads[at]!.answer(answer.status === 'ok' ? ({ status: 'ok', property, scope: 'page', range: answer.range, rows: [] } as GscQueriesAnswer) : answer);
  });

let show: (url: string, documentSeq?: number) => Promise<void>;
/** Lets a changed choice be read. */
const read = () => wait(GSC_READ_DEBOUNCE_MS + 30);
const choose = (days: string) => press(all('[data-testid="gsc-range"]').find((button) => button.dataset.days === days));
const state = () => one('gsc-panel')!.dataset.state;
const dates = () => one('gsc-range-select')!.textContent;

beforeEach(async () => {
  main.watched = false;
  reads.length = 0;
  queryReads.length = 0;
  countryReads.length = 0;
  vi.resetModules();
  const { GscPanel } = await import('../components/seo/GscPanel');
  show = async (url, documentSeq = 1) => {
    await draw(createElement(GscPanel, { tab: tabAt(url, documentSeq) }));
    await read();
  };
});

panelCases('gsc', {
  'partial-answer': async () => {
    await show(PAGE);
    await say(performance(60, range(28)));
    // One day of 28 answered: said, with the day it ends at.
    expect(one('gsc-reported')!.textContent).toBe('1 of 28 days reported.');
    expect(one('gsc-freshness')!.textContent).toContain(`data through ${formatDay(range(28).start)}`);
    expect(one('gsc-tiles')!.getAttribute('aria-label')).toContain('through');
  },
  'failed-answer': async () => {
    await show(PAGE);
    await act(async () => {
      reads[0]!.fail(new Error('gone'));
      queryReads[0]!.fail(new Error('gone'));
    });
    expect(state()).toBe('invalid');
    expect(text()).not.toMatch(/No search impressions|No queries/);
  },
  'answer-for-the-page-before': async () => {
    await show(PAGE);
    await show('https://www.example.com/b', 2);
    await say(performance(60, range(28)), 0);
    expect(state()).toBe('loading');
    // Answered, then left: its data goes at once.
    await say(performance(5, range(28)));
    expect(state()).toBe('data');
    await show('https://www.example.com/c', 3);
    expect(state()).toBe('loading');
  },
  'answer-after-another-choice': async () => {
    await show(PAGE);
    await say(performance(0, range(28)));
    expect(one('gsc-notice-message')!.textContent).toBe('No search impressions in the last 28 days.');
    // Seven days, not answered yet: nothing is said of them, and the dates are theirs.
    await choose('7');
    expect(state()).toBe('loading');
    expect(one('gsc-notice')).toBeNull();
    expect(dates()).toContain(datesLabel(range(7), Date.now()));
    await read();
    await say(performance(9, range(7)));
    expect(state()).toBe('data');
    // Data stays while another period is read: the control has the new dates, the data its own and whose it is.
    await choose('28');
    expect(dates()).toContain(datesLabel(range(28), Date.now()));
    expect(one('gsc-freshness')!.textContent).toContain(formatDay(range(7).start));
    expect(one('gsc-freshness')!.textContent).not.toContain(formatDay(range(28).start));
    expect(one('gsc-earlier')!.textContent).toBe('Still the last answer: this page, all countries, all devices.');
    await read();
    // Back to 7 before the 28 days answer: that answer is late, and is not shown.
    const late = reads.length - 1;
    await choose('7');
    // 777 is a figure no date beside the kept 9 clicks can spell ("Dec 29" then "9 on Dec 23" reads as 99).
    await say(performance(777, range(28)), late);
    expect(text()).not.toContain('777');
  },
  'navigation-while-waiting': async () => {
    await show(PAGE);
    await say(performance(9, range(28)));
    await choose('7');
    await act(async () => all('[data-testid="gsc-tile"]')[1]!.focus());
    await show('https://www.example.com/b', 2);
    expect(state()).toBe('loading');
    expect(focused()).toBe(one('gsc-range-select'));
    // No web page: the controls go too.
    await show('about:blank', 3);
    expect(state()).toBe('not-a-web-page');
    expect(focused()).toBe(one('gsc-notice-title'));
  },
  'focused-control-goes-away': async () => {
    await show(PAGE);
    await say({ status: 'unavailable', reason: 'network' });
    await press(one('gsc-action'));
    expect(state()).toBe('loading');
    expect(one('gsc-action')).toBeNull();
    expect(focused()).toBe(one('gsc-range-select'));
    // Went elsewhere while it was read.
    await say({ status: 'unavailable', reason: 'network' });
    await press(one('gsc-action'));
    await goElsewhere();
    await say(performance(9, range(28)));
    expect(state()).toBe('data');
    expect(focused()).toBe(elsewhere());
  },
});

test('gsc-countries-say-when-they-are-read', async () => {
  const options = () => [...one<HTMLSelectElement>('gsc-country')!.options].map((option) => option.textContent);
  const listed = (...countries: string[]) => act(async () => countryReads.at(-1)!.answer({ status: 'ok', countries: countries.map((country) => ({ country, clicks: 1, impressions: 1, ctr: 1, position: 1 })) } as unknown as GscCountriesAnswer));
  await show(PAGE);
  await say(performance(60, range(28)));
  await listed('usa', 'fra');
  expect(options()).toEqual(['All countries', 'France', 'United States']);
  expect(one('gsc-country')!.getAttribute('aria-busy')).toBe('false');
  // Another device: the list is the last device's until its own arrives, and says so.
  await act(async () => {
    const device = one<HTMLSelectElement>('gsc-device')!;
    device.value = 'MOBILE';
    device.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(options()).toEqual(['All countries', 'Updating this list…', 'France', 'United States']);
  expect(one('gsc-country')!.getAttribute('aria-busy')).toBe('true');
  await read();
  await listed('usa');
  expect(options()).toEqual(['All countries', 'United States']);
  // One that could not be read says so: not "no other country".
  await choose('7');
  await read();
  await act(async () => countryReads.at(-1)!.fail(new Error('gone')));
  expect(options()).toEqual(['All countries', 'The list could not be read']);
});
