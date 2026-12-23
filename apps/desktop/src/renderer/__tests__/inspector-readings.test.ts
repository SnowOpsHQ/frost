// @vitest-environment jsdom
// Acceptance: specs/inspector.feature.md (The panel, Readings of different moments; Scenario
// inspector-shows-no-two-moments-as-one). The panel over the page script itself, on a page the test changes.
import { act, createElement } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { INSPECTOR_LABELS } from '@app/specs/inspector.spec';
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
/** Opens the row, reading what is in it, or closes it. */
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
/** What the matches say, and whether there is a search to run again. */
const matches = () => all('[data-testid="inspector-search-match"]').map((match) => match.textContent);
const again = () => one('inspector-search-again');
const status = () => one('inspector-status')!.textContent;
const chosen = () => find('[aria-selected="true"]')?.dataset.tag ?? null;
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

describe('inspector-shows-no-two-moments-as-one', () => {
  for (const tag of ['header', 'nav', 'aside', 'footer'])
    for (const lost of [true, false])
      test(`${tag}: a link ${lost ? 'lost' : 'got'} its address`, async () => {
        const [was, now, link] = lost ? ['1 link', 'No links', 'No address'] : ['No links', '1 link', 'Link'];
        await shown(`<${tag}><a${lost ? ' href="/a"' : ''}>One</a></${tag}><p>Text</p>`);
        expect(mark(tag)).toBe(was);
        await open(tag);
        expect(mark(tag)).toBeNull();
        if (lost) el('a').removeAttribute('href');
        else el('a').setAttribute('href', '/a');
        await choose('a');
        expect([mark(tag), mark('a')]).toEqual([null, link]);
        // Closed over the element chosen, whose details are still shown: no count beside them.
        await open(tag);
        expect([row('a'), mark(tag), chosen()]).toEqual([null, null, null]);
        expect(details()).not.toBeNull();
        await choose('p');
        await choose(tag);
        expect(mark(tag)).toBe(now);
      });

  test('a link that moves from one element to another', async () => {
    await shown('<nav><div id="one"><a href="/a">A</a></div><div id="two"></div></nav>');
    await open('nav', '#one');
    el('#two').append(el('a'));
    for (const selector of ['#two', 'nav', '#one', 'body']) {
      await choose(selector);
      expect(mark('nav'), selector).toBeNull();
    }
    // Each says what it holds now, and lists nothing it no longer has.
    await open('#two');
    expect([row('#one')!.getAttribute('aria-expanded'), mark('a')]).toEqual([null, 'Link']);
  });

  test('a link found by a search', async () => {
    for (const listed of [false, true]) {
      await shown('<nav><a id="one">One</a><a id="two">Two</a></nav>');
      expect(mark('nav')).toBe('No links');
      if (listed) await open('nav');
      el('#one').setAttribute('href', '/a');
      await search('#one, nav');
      expect([found(), matches(), mark('nav'), again()]).toEqual(['2 matches', ['<nav>', '<a#one>OneLink'], null, null]);
      if (!listed) await open('nav');
      else expect(mark('#one')).toBe('Link');
      expect(mark('nav')).toBeNull();
    }
    // Something was read since: the search is of when it was made.
    await choose('nav');
    expect([mark('nav'), found()]).toEqual([null, `2 matches ${INSPECTOR_LABELS.searchThen}`]);
  });

  test('a match in a listing read before it was there', async () => {
    await shown('<p>One</p>');
    page.body.append(page.createElement('h2'));
    await search('h2');
    await press(one('inspector-search-match'));
    await settle();
    expect([chosen(), mark('h2'), status()]).toEqual(['h2', 'Level 2', '']);
    expect(details()).toContain('H2');
    // An element before it, too: the listing had another one in its place.
    page.body.prepend(page.createElement('hr'));
    await search('h2');
    await press(one('inspector-search-match'));
    await settle();
    expect([chosen(), row('hr')?.dataset.tag, status()]).toEqual(['h2', 'hr', '']);
  });

  test('another element around the one chosen', async () => {
    const start = async () => {
      await shown('<nav><a href="/a">One</a></nav>');
      await open('nav');
      el('nav').outerHTML = '<aside><a href="/a">One</a></aside>';
    };
    const now = () => expect([row('aside')!.dataset.tag, chosen(), status(), details()]).toEqual(['aside', 'a', '', expect.stringContaining('RegionAside')]);
    await start();
    await choose('a');
    await settle();
    now();
    await start();
    await search('a');
    await press(one('inspector-search-match'));
    await settle();
    now();
    // Not chosen again: the one that was is not this one, and nothing is.
    await start();
    el('aside').outerHTML = '<nav><a href="/a">One</a></nav>';
    await choose('a');
    el('nav').outerHTML = '<aside><a href="/a">One</a></aside>';
    await search('aside');
    expect([row('a'), chosen(), details()?.includes('Region') ?? false]).toEqual([null, null, false]);
  });

  test('another element in the place of the one chosen', async () => {
    await shown('<main><h2>One</h2></main>');
    await open('main');
    await choose('h2');
    el('h2').outerHTML = '<p>Two</p>';
    await search('main > *');
    await settle();
    expect([row('p')!.dataset.tag, chosen(), details()?.includes('Region') ?? false]).toEqual(['p', null, false]);
  });

  test('the children of an element', async () => {
    await shown('<main><p>One</p></main>');
    await open('main');
    el('main').append(page.createElement('h2'));
    // Around the one chosen, what is listed stays.
    await choose('p');
    expect(chosen()).toBe('p');
    await choose('main');
    expect([row('p'), details()]).toEqual([null, expect.stringContaining('Child elements2')]);
    await open('main');
    expect(row('h2')).not.toBeNull();
  });

  test('the language around an element', async () => {
    for (const reads of [() => choose('p'), () => search('main')]) {
      await shown('<main lang="en"><p>One</p></main>');
      await open('main');
      await choose('p');
      expect([mark('main'), details()]).toEqual(['en', expect.stringMatching(/Languageen/)]);
      el('main').setAttribute('lang', 'fr');
      await reads();
      await settle();
      expect([mark('main'), details()]).toEqual(['fr', expect.stringMatching(/Languagefr/)]);
    }
  });

  test('a search and the moment it was made', async () => {
    const start = async () => {
      await shown('<img id="one"><img id="two" alt="Two"><main></main>');
      await search('img:not([alt])');
      expect([found(), again()]).toEqual(['1 match', null]);
    };
    const then = () => {
      expect([found(), matches()]).toEqual([`1 match ${INSPECTOR_LABELS.searchThen}`, ['<img#one>No alt']]);
      expect(again()!.textContent).toBe(INSPECTOR_LABELS.searchAgain);
    };
    // A match that is none any more, chosen: the tree has it as it is, the search as it was.
    await start();
    el('#one').setAttribute('alt', 'One');
    await press(one('inspector-search-match'));
    expect(mark('#one')).toBe('Has alt');
    then();
    await press(again());
    expect([found(), again()]).toEqual([INSPECTOR_LABELS.searchNone, null]);
    await choose('main');
    expect(found()).toBe(`${INSPECTOR_LABELS.searchNoneThen} ${INSPECTOR_LABELS.searchNone}`);
    // An element that was no match, and is one now; one that is gone; and a page that is as it was.
    await start();
    el('#two').removeAttribute('alt');
    await choose('#two');
    then();
    await start();
    el('#one').replaceWith(page.createElement('hr'));
    await press(one('inspector-search-match'));
    then();
    await start();
    await choose('main');
    then();
  });

  test('what an answer had no room to read', async () => {
    const long = (word: string) => `${' '.repeat(800)}${word}`;
    await shown(`<nav><a href="/1">One</a></nav><aside><a href="/2">Two</a></aside><img alt="${long('Two')}" src="/${'d'.repeat(900)}/jar.png">`, { maxLinkScan: 3, maxFactChars: 1_000 });
    expect([mark('nav'), mark('aside'), mark('img')]).toEqual(['1 link', null, 'Has alt · file name not read']);
    await open('nav', 'aside');
    await search('p');
    // The page is the same: nothing listed goes, and nothing says otherwise.
    for (const selector of ['aside', 'nav', 'img', 'body', 'html']) await choose(selector);
    expect([row('nav a'), row('aside a')]).not.toContain(null);
    expect(found()).toBe(`${INSPECTOR_LABELS.searchNoneThen} ${INSPECTOR_LABELS.searchNone}`);
  });

  test('a page that did not change', async () => {
    await shown('<header><nav lang="en"><ul><li><a id="one" href="/1">One</a></li><li><a id="two" href="/2">Two</a></li></ul></nav></header>');
    const rows = ['header', 'nav', 'ul', 'li', 'li + li'];
    await open(...rows);
    for (const selector of [...rows, '#one', '#two', 'nav', 'header', 'body', 'html']) {
      await choose(selector);
      expect([mark('header'), mark('nav'), mark('#one'), mark('#two'), chosen()], selector).toEqual([null, 'en', 'Link', 'Link', el(selector).localName]);
    }
    expect(all('[data-testid="inspector-row"]')).toHaveLength(10);
  });
});
