// @vitest-environment jsdom
// Acceptance: specs/inspector.feature.md (The panel), specs/surface-parts.feature.md (An answer is of one page)
import { act, createElement } from 'react';
import { beforeEach, expect, test, vi } from 'vitest';
import { INSPECTOR_LABELS, INSPECTOR_REFUSAL_MESSAGES, type InspectorChild, type InspectorChildrenAnswer, type InspectorNode, type InspectorNodeAnswer, type InspectorSearchAnswer, type InspectorSourceAnswer, type NodePath } from '@app/specs/inspector.spec';
import { later, panelCases, panelHost } from './panel-cases';
import { tabAt } from './search-panels-fixtures';

type Asked<I, A> = { readonly input: I; readonly answer: (value: A) => void; readonly fail: (reason: unknown) => void };
type At = { path: NodePath; tag: string | null; docToken: string | null; offset: number };
const main = vi.hoisted(() => ({ children: [] as unknown[], node: [] as unknown[], search: [] as unknown[], source: [] as unknown[], pick: [] as unknown[] }));
vi.mock('../ipc', () => {
  const kept = (list: unknown[]) => (input: unknown) => {
    const asked = later<unknown>();
    list.push({ input, answer: asked.answer, fail: asked.fail });
    return asked.promise;
  };
  const done = () => Promise.resolve(null);
  return {
    actions: {},
    ipc: {
      inspector: {
        children: { query: kept(main.children) },
        node: { query: kept(main.node) },
        search: { query: kept(main.search) },
        source: { query: kept(main.source) },
        pick: { mutate: kept(main.pick) },
        cancelPick: { mutate: done },
        highlight: { mutate: done },
        clear: { mutate: done },
        copySource: { mutate: done },
      },
    },
  };
});

const PAGE = 'https://www.example.com/a';
const { draw, all, find, one, text, press, goElsewhere, focused, elsewhere, settle } = panelHost();
const children = main.children as Asked<At, InspectorChildrenAnswer>[];
const nodes = main.node as Asked<At, InspectorNodeAnswer>[];
const searches = main.search as Asked<{ query: string }, InspectorSearchAnswer>[];
const sources = main.source as Asked<{ kind: string }, InspectorSourceAnswer>[];

const rowOf = (index: number, tag: string, over: Partial<InspectorChild> = {}): InspectorChild => ({ index, tag, id: '', classes: [], childElementCount: 0, textPreview: '', shadow: false, seo: { headingLevel: null, link: null, image: null, lang: null, links: null }, ...over });
const HTML = rowOf(0, 'html', { childElementCount: 2 });
const BODY = rowOf(1, 'body', { childElementCount: 4 });
const kids = (path: NodePath, node: InspectorChild, list: InspectorChild[], more = false, offset = 0, docToken = 'one'): InspectorChildrenAnswer => ({ status: 'ok', docToken, path, node, offset, children: list, more });
const nodeOf = (tag: string, attribute: string): InspectorNodeAnswer =>
  ({
    status: 'ok',
    docToken: 'one',
    path: [],
    node: { tag, attributes: [{ name: 'data-is', value: attribute, truncated: false }], attributesMore: false, box: { x: 0, y: 0, width: 1, height: 1 }, offset: { x: 0, y: 0 }, styles: [], region: 'main', childElementCount: 0, seo: { headingLevel: null, link: null, image: null, meta: null, linkRel: null, lang: null } } as InspectorNode,
  }) as InspectorNodeAnswer;
const refused = (reason: keyof typeof INSPECTOR_REFUSAL_MESSAGES) => ({ status: 'refused', reason }) as const;

let show: (url: string, documentSeq?: number) => Promise<void>;
const say = <A>(asked: Asked<unknown, A>, value: A) => act(async () => asked.answer(value));
const row = (key: string) => find(`[data-testid="inspector-row"][data-path="${key}"]`);
/** Presses a row as a mouse does: its item takes the focus. */
const pressRow = (key: string) =>
  act(async () => {
    row(key)!.focus();
    row(key)!.querySelector<HTMLElement>('.inspector-row')!.click();
  });
/** Presses the control that opens or closes the row, as a mouse does. */
const twist = (key: string) => act(async () => row(key)!.querySelector<HTMLElement>('.inspector-twisty')!.click());
const details = () => one('inspector-details');
/** The panel on a page whose `<body>` is open, with `list` in it. */
const opened = async (list: InspectorChild[], more = false) => {
  await show(PAGE);
  await say(children.at(-1)!, kids([], HTML, [rowOf(0, 'head'), BODY]));
  await twist('1');
  await say(children.at(-1)!, kids([1], BODY, list, more));
};
const type = (value: string) =>
  act(async () => {
    const field = one<HTMLInputElement>('inspector-search-query')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
/** Searches for `query`, answered with the element at `path`. */
const searchFor = async (query: string, path: NodePath, node: InspectorChild, more = false) => {
  await type(query);
  await press(one('inspector-search-run'));
  await say(searches.at(-1)!, { status: 'ok', docToken: 'one', matches: path.length === 0 ? [] : [{ path, node }], more } as InspectorSearchAnswer);
};

beforeEach(async () => {
  for (const list of Object.values(main)) list.length = 0;
  vi.resetModules();
  const { Inspector } = await import('../components/changes/Inspector');
  show = (url, documentSeq = 1) => draw(createElement(Inspector, { tab: tabAt(url, documentSeq) }));
});

panelCases('inspector', {
  'partial-answer': async () => {
    await opened([rowOf(0, 'p')], true);
    // More children than were read, a search that stopped early, a source that was cut: each says so.
    expect(one('inspector-show-more')).not.toBeNull();
    await searchFor('needle', [], BODY, true);
    expect(one('inspector-search-status')!.textContent).toBe(INSPECTOR_LABELS.searchNoneInPart);
    await searchFor('needles', [], BODY);
    expect(one('inspector-search-status')!.textContent).toBe(INSPECTOR_LABELS.searchNone);
    await press(all('[data-testid="inspector-view"]').find((button) => button.dataset.view === 'rendered'));
    await say(sources.at(-1)!, { status: 'ok', docToken: 'one', kind: 'rendered', ref: 1, text: '<p>', truncated: true } as InspectorSourceAnswer);
    await act(async () => {
      const field = one<HTMLInputElement>('inspector-find')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'needle');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(one('inspector-find-count')!.textContent).toBe(INSPECTOR_LABELS.findNoneInPart);
    expect(one('inspector-source-truncated')).not.toBeNull();
  },
  'failed-answer': async () => {
    await opened([rowOf(0, 'p')], true);
    await press(one('inspector-show-more'));
    await act(async () => children.at(-1)!.fail(new Error('gone')));
    expect(one('inspector-status')!.textContent).toBe(INSPECTOR_REFUSAL_MESSAGES.failed);
    expect(one('inspector-show-more')).not.toBeNull();
    await pressRow('1.0');
    await say(nodes.at(-1)!, refused('not-found'));
    expect(one('inspector-details-refused')!.textContent).toBe(INSPECTOR_REFUSAL_MESSAGES['not-found']);
    expect(details()).toBeNull();
  },
  'answer-for-the-page-before': async () => {
    await opened([rowOf(0, 'p')]);
    await pressRow('1');
    await say(nodes.at(-1)!, nodeOf('body', 'before'));
    await searchFor('p', [1, 0], rowOf(0, 'p'));
    // The address changes in the same document: the matches go at once, and the details are read again.
    await show(`${PAGE}/next`);
    expect(all('[data-testid="inspector-search-match"]')).toHaveLength(0);
    const asked = nodes.length;
    await say(children.at(-1)!, kids([], HTML, [rowOf(0, 'head'), { ...BODY, id: 'new' }]));
    expect(row('1')!.textContent).toContain('body#new');
    expect(nodes).toHaveLength(asked + 1);
    expect(text()).not.toContain('before');
    await say(nodes.at(-1)!, nodeOf('body', 'after'));
    expect(details()!.textContent).toContain('after');
    // A row whose element is gone takes its details with it.
    await show(`${PAGE}/last`);
    await say(children.at(-1)!, kids([], { ...HTML, childElementCount: 1 }, [rowOf(0, 'head')]));
    expect(details()).toBeNull();
    expect(text()).toContain(INSPECTOR_LABELS.empty);
  },
  'answer-after-another-choice': async () => {
    await opened([rowOf(0, 'p'), rowOf(1, 'main', { childElementCount: 1 })]);
    await searchFor('h1', [1, 1, 0], rowOf(0, 'h1'));
    // A match being opened, then another row chosen: that one stays.
    await press(one('inspector-search-match'));
    const reveal = children.at(-1)!;
    expect(reveal.input.path).toEqual([1, 1]);
    await pressRow('1.0');
    await say(nodes.at(-1)!, nodeOf('p', 'chosen'));
    await say(reveal, kids([1, 1], rowOf(1, 'main', { childElementCount: 1 }), [rowOf(0, 'h1')]));
    await settle();
    expect(row('1.0')!.getAttribute('aria-selected')).toBe('true');
    expect(details()!.textContent).toContain('chosen');
    expect(focused()).toBe(row('1.0'));
    // Two rows chosen one after the other: the last one's answer counts, whichever comes last.
    await pressRow('1.0');
    const first = nodes.at(-1)!;
    await pressRow('1.1');
    await say(nodes.at(-1)!, nodeOf('main', 'second'));
    await say(first, nodeOf('p', 'first'));
    expect(details()!.textContent).toContain('second');
  },
  'navigation-while-waiting': async () => {
    await opened([rowOf(0, 'p')], true);
    await pressRow('1.0');
    const [waiting, more] = [nodes.at(-1)!, children.length];
    await press(one('inspector-show-more'));
    const page = children[more]!;
    // Another document: what was asked of the last one is dropped, and its details are not left loading.
    await show('https://www.example.com/b', 2);
    await say(children.at(-1)!, refused('stale'));
    await say(children.at(-1)!, kids([], HTML, [rowOf(0, 'head'), BODY], false, 0, 'two'));
    await say(waiting, nodeOf('p', 'before'));
    await say(page, kids([1], BODY, [rowOf(1, 'p')], false, 1));
    expect(details()).toBeNull();
    expect(row('1.1')).toBeNull();
    expect(text()).toContain(INSPECTOR_LABELS.empty);
    // The same document at another address, while details are awaited: they are asked for again.
    await pressRow('1');
    await show('https://www.example.com/b/2', 2);
    await say(children.at(-1)!, kids([], HTML, [rowOf(0, 'head'), BODY], false, 0, 'two'));
    await say(nodes.at(-1)!, nodeOf('body', 'now'));
    expect(details()!.textContent).toContain('now');
  },
  'focused-control-goes-away': async () => {
    await opened([rowOf(0, 'p')], true);
    // Show more goes with the last page: focus is on the first new row.
    await press(one('inspector-show-more'));
    await say(children.at(-1)!, kids([1], BODY, [rowOf(1, 'h1'), rowOf(2, 'p')], true, 1));
    expect(focused()).toBe(row('1.1'));
    // Unless the user went to the search meanwhile.
    await press(one('inspector-show-more'));
    await act(async () => one('inspector-search-query')!.focus());
    await say(children.at(-1)!, kids([1], BODY, [rowOf(3, 'p')], false, 3));
    expect(row('1.3')).not.toBeNull();
    expect(focused()).toBe(one('inspector-search-query'));
    // A match opened while the user went elsewhere is selected, and the focus left alone.
    await searchFor('h1', [1, 1], rowOf(1, 'h1'));
    await twist('1');
    await press(one('inspector-search-match'));
    await say(nodes.at(-1)!, nodeOf('h1', 'x'));
    expect(focused()).toBe(row('1.1'));
    // The match goes with its search: the focus stays with the search.
    one('inspector-search-match')!.focus();
    await show(`${PAGE}/next`);
    expect(focused()).toBe(one('inspector-search-query'));
    // The details' own control goes with them: to the row the tree stops at.
    await say(children.at(-1)!, kids([], HTML, [rowOf(0, 'head'), BODY]));
    await say(nodes.at(-1)!, nodeOf('h1', 'x'));
    one('inspector-attributes-toggle')!.focus();
    await show(`${PAGE}/last`);
    await say(children.at(-1)!, kids([], { ...HTML, childElementCount: 1 }, [rowOf(0, 'head')]));
    expect(focused()).toBe(row(''));
    // A page that cannot be read leaves Pick element; no page at all, the hint.
    await show(PAGE);
    await act(async () => children.at(-1)!.fail(new Error('gone')));
    expect(focused()).toBe(one('inspector-pick'));
    await show('about:blank');
    expect(focused()).toBe(one('inspector-empty'));
  },
});

test('inspector-reveal-leaves-a-moved-focus', async () => {
  await opened([rowOf(0, 'main', { childElementCount: 1 })]);
  await searchFor('h1', [1, 0, 0], rowOf(0, 'h1'));
  await press(one('inspector-search-match'));
  await goElsewhere();
  await say(children.at(-1)!, kids([1, 0], rowOf(0, 'main', { childElementCount: 1 }), [rowOf(0, 'h1')]));
  await say(nodes.at(-1)!, nodeOf('h1', 'x'));
  expect(row('1.0.0')!.getAttribute('aria-selected')).toBe('true');
  expect(focused()).toBe(elsewhere());
});

test('inspector-source-of-the-address-shown', async () => {
  await opened([rowOf(0, 'p')]);
  await press(all('[data-testid="inspector-view"]').find((button) => button.dataset.view === 'rendered'));
  const first = sources.at(-1)!;
  const source = (text: string) => ({ status: 'ok', docToken: 'one', kind: 'rendered', ref: 1, text, truncated: false }) as InspectorSourceAnswer;
  await show(`${PAGE}/next`);
  await say(sources.at(-1)!, source('after'));
  await say(first, source('before'));
  expect(one('inspector-source-lines')!.textContent).toContain('after');
  // Read again keeps the focus while it reads.
  await press(one('inspector-read-source'));
  expect(one('inspector-read-source')!.getAttribute('aria-disabled')).toBe('true');
  expect(focused()).toBe(one('inspector-read-source'));
});
