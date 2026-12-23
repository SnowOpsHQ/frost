// @vitest-environment jsdom
// Acceptance: specs/inspector.feature.md (The panel, What is shown of others is of one reading; Scenario
// inspector-says-of-others-what-it-read-with-them). The panel over the page script itself, on a page the test changes.
import { act, createElement } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { INSPECTOR_LABELS, INSPECTOR_REFUSAL_MESSAGES } from '@app/specs/inspector.spec';
import { INSPECTOR_SCRIPT_LIMITS, INSPECTOR_STATE_KEY, inspectPage, type InspectorDocument, type InspectorRequest, type InspectorScriptLimits } from '../../main/inspector/page-script';
import { panelHost } from './panel-cases';
import { tabAt } from './search-panels-fixtures';

const main = vi.hoisted(() => ({ ask: (_request: object): unknown => null }));
vi.mock('../ipc', () => {
  const query = (op: string) => ({ query: async ({ docToken, ...input }: { docToken: string | null }) => main.ask({ op, token: docToken, ...input }) });
  const done = { mutate: () => Promise.resolve(null) };
  return { actions: {}, ipc: { inspector: { children: query('children'), node: query('node'), search: query('search'), source: query('source'), pick: done, cancelPick: done, highlight: done, clear: done, copySource: done } } };
});

const { draw, all, find, one, press, settle } = panelHost();
let page: Document;
/** The page's own element, by its selector. */
const el = (selector: string) => page.querySelector(selector)!;
const row = (selector: string) => find(`[data-testid="inspector-row"][data-path="${pathOf(el(selector))}"]`);
const pathOf = (target: Element): string => {
  const path: number[] = [];
  for (let at = target; at.parentElement; at = at.parentElement) path.unshift([...at.parentElement.children].indexOf(at));
  return path.join('.');
};
/** What the row says at its end (`null`: nothing). */
const mark = (selector: string) => row(selector)!.querySelector(':scope > .inspector-row [data-testid="inspector-mark"]')?.textContent ?? null;
const choose = async (selector: string) => press(row(selector)!.querySelector<HTMLElement>('.inspector-row'));
/** Opens the row, reading what is in it. */
const open = async (...selectors: string[]) => {
  for (const selector of selectors) {
    await act(async () => row(selector)!.querySelector<HTMLElement>('.inspector-twisty')!.click());
    await settle();
  }
};
const search = async (query: string) => {
  await act(async () => {
    const mode = one<HTMLSelectElement>('inspector-search-mode')!;
    mode.value = 'selector';
    mode.dispatchEvent(new Event('change', { bubbles: true }));
    const field = one<HTMLInputElement>('inspector-search-query')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, query);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await press(one('inspector-search-run'));
};
const found = () => one('inspector-search-status')!.textContent;
const details = () => one('inspector-details')?.textContent ?? null;

/** The panel on a page with `body` in it, `<body>` open. */
let documents = 0;
const shown = async (body: string, limits: Partial<InspectorScriptLimits> = {}) => {
  const frame = document.body.appendChild(document.createElement('iframe'));
  page = frame.contentDocument!;
  page.body.innerHTML = body;
  const store = {};
  main.ask = (request) => {
    const answer = inspectPage(page as unknown as InspectorDocument, store, INSPECTOR_STATE_KEY, request as InspectorRequest, { ...INSPECTOR_SCRIPT_LIMITS, ...limits }) as { status: string };
    return answer.status === 'ok' ? structuredClone(answer) : { status: 'refused', reason: answer.status };
  };
  const { Inspector } = await import('../components/changes/Inspector');
  await draw(createElement(Inspector, { tab: tabAt('https://www.example.com/a', ++documents) }));
  await settle();
  await open('body');
};
beforeEach(() => {
  vi.resetModules();
  document.querySelectorAll('iframe').forEach((frame) => frame.remove());
});

describe('inspector-says-of-others-what-it-read-with-them', () => {
  for (const tag of ['header', 'nav', 'aside', 'footer'])
    for (const lost of [true, false]) {
      const [was, now, link] = lost ? ['1 link', 'No links', 'No address'] : ['No links', '1 link', 'Link'];
      const change = () => (lost ? el('a').removeAttribute('href') : el('a').setAttribute('href', '/a'));
      const start = async () => {
        await shown(`<${tag}><a${lost ? ' href="/a"' : ''}>One</a></${tag}>`);
        await open(tag);
        expect(mark(tag)).toBe(was);
        change();
      };
      test(`${tag}: a link ${lost ? 'lost' : 'got'} its address, the landmark first`, async () => {
        await start();
        await choose(tag);
        expect(mark(tag)).toBe(now);
        expect(row('a')).toBeNull();
        await open(tag);
        expect([mark(tag), mark('a')]).toEqual([now, link]);
      });
      test(`${tag}: a link ${lost ? 'lost' : 'got'} its address, the link first`, async () => {
        await start();
        await choose('a');
        expect([mark(tag), mark('a')]).toEqual([null, link]);
        // Read for itself, it has its count again, and what was listed in it before goes.
        await choose(tag);
        expect([mark(tag), row('a')]).toEqual([now, null]);
      });
    }

  test('links listed only now, levels down', async () => {
    await shown('<header><nav><ul><li><a>One</a></li></ul></nav></header>');
    await open('header', 'nav', 'ul');
    expect([mark('header'), mark('nav')]).toEqual(['No links', 'No links']);
    el('a').setAttribute('href', '/a');
    await open('li');
    expect([mark('header'), mark('nav'), mark('a')]).toEqual([null, null, 'Link']);
  });

  test('one link for another, the same number', async () => {
    const start = async () => {
      await shown('<nav><a id="one" href="/a">One</a><p><a id="two">Two</a></p></nav>');
      await open('nav');
      el('#one').removeAttribute('href');
      el('#two').setAttribute('href', '/a');
    };
    // The link that got the address is listed only now: the one listed before still says it has one.
    await start();
    await open('p');
    expect([mark('nav'), mark('#two')]).toEqual([null, 'Link']);
    await start();
    await choose('nav');
    expect([mark('nav'), row('#one')]).toEqual(['1 link', null]);
  });

  test('a link found by a search', async () => {
    for (const listed of [false, true]) {
      await shown('<nav><a id="one">One</a><a id="two">Two</a></nav>');
      if (listed) await open('nav');
      el('#one').setAttribute('href', '/a');
      await search('#one');
      expect(find('[data-testid="inspector-search-match"]')!.textContent).toContain('Link');
      // The landmark's row is read with it: with nothing listed in it before, the count is the one of now.
      expect(mark('nav')).toBe(listed ? null : '1 link');
      el('#one').removeAttribute('href');
      await choose('nav');
      expect([mark('nav'), row('#one'), found()]).toEqual(['No links', null, INSPECTOR_LABELS.searchOld]);
    }
  });

  test('the children of an element', async () => {
    const start = async () => {
      await shown('<main><p>One</p></main>');
      await open('main');
      el('main').append(page.createElement('h2'));
    };
    await start();
    await choose('main');
    expect(details()).toContain('Child elements2');
    expect(row('p')).toBeNull();
    await start();
    await choose('p');
    expect(row('p')).not.toBeNull();
    await choose('main');
    expect(details()).toContain('Child elements2');
    expect(row('p')).toBeNull();
    await open('main');
    expect(row('h2')).not.toBeNull();
  });

  test('the language around an element', async () => {
    const start = async () => {
      await shown('<main lang="en"><p>One</p></main>');
      await open('main');
      await choose('p');
      expect([mark('main'), details()]).toEqual(['en', expect.stringMatching(/Languageen/)]);
      el('main').setAttribute('lang', 'fr');
    };
    await start();
    await search('main');
    expect([mark('main'), details()]).toEqual(['fr', expect.stringMatching(/Languagefr/)]);
    await start();
    await choose('p');
    expect([mark('main'), details()]).toEqual(['fr', expect.stringMatching(/Languagefr/)]);
  });

  test('another element around it', async () => {
    const start = async () => {
      await shown('<nav><a href="/a">One</a></nav>');
      await open('nav');
      await choose('a');
      expect(details()).toContain('RegionNavigation');
      el('nav').outerHTML = '<aside><a href="/a">One</a></aside>';
    };
    await start();
    await search('aside');
    expect([row('aside')!.dataset.tag, row('a'), details()?.includes('Region') ?? false]).toEqual(['aside', null, false]);
    await start();
    await choose('a');
    expect([row('aside')!.dataset.tag, row('a'), details()?.includes('Region') ?? false]).toEqual(['aside', null, false]);
    expect(one('inspector-status')!.textContent).toBe(INSPECTOR_REFUSAL_MESSAGES['not-found']);
  });

  test('a search and the page it was of', async () => {
    const PAGE = '<img id="one"><img id="two" alt="Two"><main></main>';
    const old = () => {
      expect(found()).toBe(INSPECTOR_LABELS.searchOld);
      expect(one('inspector-search-again')!.textContent).toBe(INSPECTOR_LABELS.searchAgain);
    };
    const start = async () => {
      await shown(PAGE);
      await search('img:not([alt])');
      expect(found()).toBe('1 match');
      expect(one('inspector-search-again')).toBeNull();
    };
    // A match that is none any more, chosen: it says "Has alt", so it is no longer counted.
    await start();
    el('#one').setAttribute('alt', 'One');
    await press(one('inspector-search-match'));
    expect(mark('#one')).toBe('Has alt');
    old();
    await press(one('inspector-search-again'));
    expect(found()).toBe(INSPECTOR_LABELS.searchNone);
    expect(one('inspector-search-again')).toBeNull();
    // An element that was no match, and is one now.
    await start();
    el('#two').removeAttribute('alt');
    await choose('#two');
    old();
    // A match that is gone.
    await start();
    const gone = el('#one');
    gone.replaceWith(page.createElement('hr'));
    await press(one('inspector-search-match'));
    old();
    // Read again first, the search's rows are the tree's.
    await start();
    el('#two').removeAttribute('alt');
    await press(one('inspector-search-run'));
    expect([found(), mark('#two')]).toEqual(['2 matches', 'No alt']);
  });

  test('what one answer had no room to read, and another had', async () => {
    const long = (word: string) => `${' '.repeat(800)}${word}`;
    await shown(`<nav><a href="/1">One</a></nav><aside><a href="/2">Two</a></aside><a id="one" rel="${long('ugc')}">1</a><img alt="${long('Two')}">`, { maxLinkScan: 3, maxFactChars: 1_000 });
    expect([mark('nav'), mark('aside'), mark('img')]).toEqual(['1 link', null, 'alt not read']);
    await search('p');
    // The page is the same: what is read now was not said before to be otherwise.
    await choose('aside');
    await choose('img');
    expect([mark('aside'), mark('img'), found()]).toEqual(['1 link', 'Has alt', INSPECTOR_LABELS.searchNone]);
    el('img').setAttribute('alt', 'Three');
    await choose('img');
    expect(found()).toBe(INSPECTOR_LABELS.searchOld);
  });

  test('a page that did not change', async () => {
    await shown('<header><nav lang="en"><ul><li><a id="one" href="/1">One</a></li><li><a id="two" href="/2">Two</a></li></ul></nav></header>');
    await search('a');
    const rows = ['header', 'nav', 'ul', 'li', 'li + li'];
    await open(...rows);
    for (const selector of [...rows, '#one', '#two', 'nav', 'header', 'body', 'html']) {
      await choose(selector);
      expect([mark('header'), mark('nav'), mark('#one'), mark('#two'), found()], selector).toEqual(['2 links', '2 links · en', 'Link', 'Link', '2 matches']);
    }
    expect(all('[data-testid="inspector-row"]')).toHaveLength(10);
  });
});
