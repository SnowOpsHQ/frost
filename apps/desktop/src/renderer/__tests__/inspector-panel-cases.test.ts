// @vitest-environment jsdom
// Acceptance: specs/inspector.feature.md (The panel), specs/surface-parts.feature.md (An answer is of one page)
import { act, createElement } from 'react';
import { beforeEach, expect, test, vi } from 'vitest';
import { INSPECTOR_LABELS, INSPECTOR_REFUSAL_MESSAGES, INSPECTOR_SOURCE_VIEW, type InspectorChild, type InspectorChildrenAnswer, type InspectorNode, type InspectorNodeAnswer, type InspectorSearchAnswer, type InspectorSourceAnswer, type NodePath } from '@app/specs/inspector.spec';
import { later, panelCases, panelHost } from './panel-cases';
import { tabAt } from './search-panels-fixtures';

type Asked<I, A> = { readonly input: I; readonly answer: (value: A) => void; readonly fail: (reason: unknown) => void };
type At = { path: NodePath; tag: string | null; docToken: string | null; offset: number };
const main = vi.hoisted(() => ({ children: [] as unknown[], node: [] as unknown[], search: [] as unknown[], source: [] as unknown[], pick: [] as unknown[], copy: [] as unknown[] }));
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
        copySource: { mutate: kept(main.copy) },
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
const kids = (path: NodePath, node: InspectorChild, list: InspectorChild[], more = false, offset = 0, docToken = 'one'): InspectorChildrenAnswer => {
  listed.set(path.join('.'), node);
  for (const child of list) listed.set([...path, child.index].join('.'), child);
  return { status: 'ok', docToken, path, node, offset, children: list, more };
};
/** The rows last listed, by path: what a node is read with, unless the page changed it since. */
const listed = new Map<string, InspectorChild>();
/** The rows last listed around `path`. */
const around = (path: NodePath) => path.flatMap((_, i) => (listed.has(path.slice(0, i).join('.')) ? [{ path: path.slice(0, i), node: listed.get(path.slice(0, i).join('.'))! }] : []));
/** The node asked for, with `attribute`, and its row as it is `now`. */
const nodeOf = (asked: Asked<At, InspectorNodeAnswer>, attribute: string, now: InspectorChild = listed.get(asked.input.path.join('.'))!, seo: Partial<InspectorNode['seo']> = {}): InspectorNodeAnswer => ({
  status: 'ok',
  docToken: 'one',
  path: asked.input.path,
  node: { tag: now.tag, attributes: [{ name: 'data-is', value: attribute, truncated: false }], attributesMore: false, box: { x: 0, y: 0, width: 1, height: 1 }, offset: { x: 0, y: 0 }, styles: [], region: 'main', childElementCount: now.childElementCount, seo: { headingLevel: null, link: null, image: null, meta: null, linkRel: null, lang: null, ...seo } },
  row: now,
  around: around(asked.input.path),
});
const refused = (reason: keyof typeof INSPECTOR_REFUSAL_MESSAGES) => ({ status: 'refused', reason }) as const;

let show: (url: string, documentSeq?: number) => Promise<void>;
const say = <A>(asked: Asked<unknown, A>, value: A) => act(async () => asked.answer(value));
const sayNode = (asked: Asked<At, InspectorNodeAnswer>, attribute: string, now?: InspectorChild, seo?: Partial<InspectorNode['seo']>) => say(asked, nodeOf(asked, attribute, now, seo));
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
const opened = async (list: InspectorChild[], more = false, documentSeq = 1) => {
  await show(PAGE, documentSeq);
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
const searchFor = async (query: string, path: NodePath, node: InspectorChild, more = false, tooDeep = false) => {
  await type(query);
  await press(one('inspector-search-run'));
  await say(searches.at(-1)!, { status: 'ok', docToken: 'one', matches: path.length === 0 ? [] : [{ path, node }], more, ...(tooDeep ? { tooDeep } : {}) } as InspectorSearchAnswer);
};

beforeEach(async () => {
  for (const list of Object.values(main)) list.length = 0;
  listed.clear();
  vi.resetModules();
  const { Inspector } = await import('../components/changes/Inspector');
  show = (url, documentSeq = 1) => draw(createElement(Inspector, { tab: tabAt(url, documentSeq) }));
});

// specs/desktop-performance.feature.md (inspector-keeps-unrelated-rows)
test('inspector-keeps-unrelated-rows', async () => {
  let labels = 0;
  let visits = 0;
  const sibling: InspectorChild = {
    ...rowOf(2, 'p'),
    get childElementCount() {
      visits++;
      return 0;
    },
    get classes() {
      labels++;
      return ['caption'];
    },
  };
  await opened([rowOf(0, 'h1'), rowOf(1, 'img'), sibling, rowOf(3, 'hr')]);
  expect(row('1.2')!.textContent).toContain('p.caption');
  expect(labels).toBeGreaterThan(0);
  labels = 0;
  visits = 0;
  await type('ca');
  await type('cap');
  expect(visits).toBe(0);
  await act(async () => row('1.0')!.focus());
  await act(async () => {
    row('1.0')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  });
  expect(focused()).toBe(row('1.1'));
  expect(all('[role="treeitem"][tabindex="0"]')).toEqual([row('1.1')]);
  expect(labels).toBe(0);

  // A reused row still answers its own click, including a changed label.
  await pressRow('1.2');
  expect(nodes.at(-1)!.input.path).toEqual([1, 2]);
  await sayNode(nodes.at(-1)!, 'today', rowOf(2, 'p', { classes: ['heading'] }));
  expect(row('1.2')!.textContent).toContain('p.heading');
  expect(row('1.2')!.getAttribute('aria-selected')).toBe('true');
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
    // An element that matches, too deep for the tree to name: neither "none", nor "the first".
    const deep = async (query: string, path: NodePath, more: boolean) => {
      await searchFor(query, path, BODY, more, true);
      return one('inspector-search-status')!.textContent;
    };
    expect(await deep('deep', [], false)).toBe(INSPECTOR_LABELS.searchTooDeep);
    expect(await deep('deeper', [], true)).toBe(`${INSPECTOR_LABELS.searchTooDeep} · ${INSPECTOR_LABELS.searchStopped}`);
    expect(await deep('deepest', [1], false)).toBe(`1 match · ${INSPECTOR_LABELS.searchTooDeep}`);
    // A list that is full, and a page not searched whole: narrowing the search helps only the first.
    await searchFor('some', [1], BODY, true);
    expect(one('inspector-search-status')!.textContent).toBe(`1 match · ${INSPECTOR_LABELS.searchMore}`);
    await type('part');
    await press(one('inspector-search-run'));
    await say(searches.at(-1)!, { status: 'ok', docToken: 'one', matches: [{ path: [1], node: BODY }], more: false, inPart: true });
    expect(one('inspector-search-status')!.textContent).toBe(`1 match · ${INSPECTOR_LABELS.searchInPart}`);
    await pressRow('1');
    await sayNode(nodes.at(-1)!, 'x');
    expect(one('inspector-search-status')!.textContent).toBe(`1 match ${INSPECTOR_LABELS.searchThen} · ${INSPECTOR_LABELS.searchInPart}`);
    await press(all('[data-testid="inspector-view"]').find((button) => button.dataset.view === 'rendered'));
    await say(sources.at(-1)!, { status: 'ok', docToken: 'one', kind: 'rendered', ref: 1, text: '<p>', truncated: true } as InspectorSourceAnswer);
    const findText = (value: string) =>
      act(async () => {
        const field = one<HTMLInputElement>('inspector-find')!;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
    await findText('needle');
    expect(one('inspector-find-count')!.textContent).toBe(INSPECTOR_LABELS.findNoneInPart);
    expect(one('inspector-source-truncated')).not.toBeNull();
    // Found in the part shown: there may be more in the rest.
    await findText('<p');
    await press(one('inspector-find-next'));
    expect(one('inspector-find-count')!.textContent).toBe('1 / 1+');
    // More matching lines than are listed: the count says there are more. Exactly as many: it does not.
    const max = INSPECTOR_SOURCE_VIEW.maxFindMatches;
    for (const [lines, count] of [[max + 1, '1 / 10,000+'], [max, '1 / 10000']] as const) {
      await press(one('inspector-read-source'));
      await say(sources.at(-1)!, { status: 'ok', docToken: 'one', kind: 'rendered', ref: lines, text: 'q\n'.repeat(lines), truncated: false } as InspectorSourceAnswer);
      await findText('q');
      await press(one('inspector-find-next'));
      expect(one('inspector-find-count')!.textContent).toBe(count);
      await findText('');
    }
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
    await sayNode(nodes.at(-1)!, 'before');
    await searchFor('p', [1, 0], rowOf(0, 'p'));
    // The address changes in the same document: the matches go at once, and the details are read again.
    await show(`${PAGE}/next`);
    expect(all('[data-testid="inspector-search-match"]')).toHaveLength(0);
    const asked = nodes.length;
    await say(children.at(-1)!, kids([], HTML, [rowOf(0, 'head'), { ...BODY, id: 'new' }]));
    expect(row('1')!.textContent).toContain('body#new');
    expect(nodes).toHaveLength(asked + 1);
    expect(text()).not.toContain('before');
    await sayNode(nodes.at(-1)!, 'after');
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
    await sayNode(nodes.at(-1)!, 'chosen');
    await say(reveal, kids([1, 1], rowOf(1, 'main', { childElementCount: 1 }), [rowOf(0, 'h1')]));
    await settle();
    expect(row('1.0')!.getAttribute('aria-selected')).toBe('true');
    expect(details()!.textContent).toContain('chosen');
    expect(focused()).toBe(row('1.0'));
    // Two rows chosen one after the other: the last one's answer counts, whichever comes last.
    await pressRow('1.0');
    const first = nodes.at(-1)!;
    await pressRow('1.1');
    await sayNode(nodes.at(-1)!, 'second');
    await sayNode(first, 'first');
    expect(details()!.textContent).toContain('second');
  },
  'navigation-while-waiting': async () => {
    await opened([rowOf(0, 'p')], true);
    await pressRow('1.0');
    const [waiting, more] = [nodes.at(-1)!, children.length];
    await press(one('inspector-show-more'));
    const page = children[more]!;
    // Another document: its rows and details go at once, and what was asked of the last one is dropped.
    await show('https://www.example.com/b', 2);
    expect(all('[data-testid="inspector-row"]')).toHaveLength(0);
    expect(children.at(-1)!.input).toMatchObject({ path: [], docToken: null });
    await say(children.at(-1)!, kids([], HTML, [rowOf(0, 'head'), BODY], false, 0, 'two'));
    await sayNode(waiting, 'before');
    await say(page, kids([1], BODY, [rowOf(1, 'p')], false, 1));
    expect(details()).toBeNull();
    expect(row('1.1')).toBeNull();
    expect(text()).toContain(INSPECTOR_LABELS.empty);
    expect(one('inspector-note')!.textContent).toBe(INSPECTOR_REFUSAL_MESSAGES.stale);
    // The same document at another address, while details are awaited: they are asked for again.
    await pressRow('1');
    await show('https://www.example.com/b/2', 2);
    await say(children.at(-1)!, kids([], HTML, [rowOf(0, 'head'), BODY], false, 0, 'two'));
    await sayNode(nodes.at(-1)!, 'now');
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
    await sayNode(nodes.at(-1)!, 'x');
    expect(focused()).toBe(row('1.1'));
    // The match goes with its search: the focus stays with the search.
    one('inspector-search-match')!.focus();
    await show(`${PAGE}/next`);
    expect(focused()).toBe(one('inspector-search-query'));
    // The details' own control goes with them: to the row the tree stops at.
    await say(children.at(-1)!, kids([], HTML, [rowOf(0, 'head'), BODY]));
    await say(children.at(-1)!, kids([1], BODY, [rowOf(0, 'p'), rowOf(1, 'h1'), rowOf(2, 'p'), rowOf(3, 'p')]));
    await sayNode(nodes.at(-1)!, 'x');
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

test('inspector-another-page-is-read-anew', async () => {
  const [old, now] = [rowOf(0, 'p', { textPreview: 'old words' }), rowOf(0, 'p', { textPreview: 'new words' })];
  await opened([old, rowOf(1, 'main', { childElementCount: 1 })]);
  await twist('1.1');
  await say(children.at(-1)!, kids([1, 1], rowOf(1, 'main', { childElementCount: 1 }), [rowOf(0, 'h1', { textPreview: 'old title' })]));
  await pressRow('1.0');
  await sayNode(nodes.at(-1)!, 'old');
  expect(text()).toContain('old words');
  // The same document at another address: nothing of the last page is shown while it is read.
  const [asks, reads] = [children.length, nodes.length];
  await show(`${PAGE}/next`);
  expect(all('[data-testid="inspector-row"]')).toHaveLength(0);
  expect(details()).toBeNull();
  expect(text()).not.toContain('old');
  expect(one('inspector-tree')!.getAttribute('aria-busy')).toBe('true');
  expect(focused()).toBe(one('inspector-tree'));
  // What was open is read anew, row by row, and the details only once their row is.
  await say(children.at(-1)!, kids([], HTML, [rowOf(0, 'head'), BODY]));
  expect(children.at(-1)!.input).toMatchObject({ path: [1], docToken: 'one', offset: 0 });
  await say(children.at(-1)!, kids([1], BODY, [now, rowOf(1, 'main', { childElementCount: 3 })]));
  expect(children.at(-1)!.input).toMatchObject({ path: [1, 1] });
  expect(nodes).toHaveLength(reads);
  await say(children.at(-1)!, kids([1, 1], rowOf(1, 'main', { childElementCount: 3 }), [rowOf(0, 'h1', { textPreview: 'new title' })]));
  expect(children).toHaveLength(asks + 3);
  expect(nodes).toHaveLength(reads + 1);
  await sayNode(nodes.at(-1)!, 'new');
  expect(row('1.1.0')!.textContent).toContain('new title');
  expect(details()!.textContent).toContain('new words');
  expect(text()).not.toContain('old');
  expect(row('1.0')!.getAttribute('aria-selected')).toBe('true');
  expect(focused()).toBe(row('1.0'));
  expect(one('inspector-tree')!.getAttribute('aria-busy')).toBeNull();
  // Moved on once more before it is all read: the rest is still opened. What the user closes or chooses meanwhile stays.
  await show(`${PAGE}/again`);
  await say(children.at(-1)!, kids([], HTML, [rowOf(0, 'head'), BODY]));
  await show(`${PAGE}/last`);
  await say(children.at(-1)!, kids([], HTML, [rowOf(0, 'head'), BODY]));
  const waiting = children.at(-1)!;
  expect(waiting.input).toMatchObject({ path: [1] });
  await pressRow('0');
  await say(waiting, kids([1], BODY, [now]));
  expect(row('0')!.getAttribute('aria-selected')).toBe('true');
  expect(row('1.0')).toBeNull();
  // Another document: at once too, whatever it answers.
  await show('https://www.example.com/b', 2);
  expect(all('[data-testid="inspector-row"]')).toHaveLength(0);
  await act(async () => children.at(-1)!.fail(new Error('gone')));
  expect(all('[data-testid="inspector-row"]')).toHaveLength(0);
});

test('inspector-another-element-in-its-place', async () => {
  const MAIN = rowOf(0, 'main', { childElementCount: 1 });
  await opened([MAIN, rowOf(1, 'footer', { childElementCount: 1 })]);
  await twist('1.0');
  await say(children.at(-1)!, kids([1, 0], MAIN, [rowOf(0, 'h1')]));
  await pressRow('1.0.0');
  await sayNode(nodes.at(-1)!, 'old');
  const reads = nodes.length;
  // `<main>` is gone: `<footer>` has its place, and is not a parent of what had the focus.
  await show(`${PAGE}/next`);
  await say(children.at(-1)!, kids([], HTML, [rowOf(0, 'head'), BODY]));
  await say(children.at(-1)!, kids([1], BODY, [rowOf(0, 'footer', { childElementCount: 1 })]));
  expect(focused()).toBe(row('1'));
  expect(row('1')!.tabIndex).toBe(0);
  // The chosen row's own place taken: its details are not another element's.
  await pressRow('1.0');
  await sayNode(nodes.at(-1)!, 'foot');
  await show(`${PAGE}/last`);
  await say(children.at(-1)!, kids([], HTML, [rowOf(0, 'head'), BODY]));
  await say(children.at(-1)!, kids([1], BODY, [rowOf(0, 'aside')]));
  expect(focused()).toBe(row('1'));
  expect(nodes).toHaveLength(reads + 1);
  expect(all('[aria-selected="true"]')).toHaveLength(0);
});

test('inspector-changed-row-shows-one-reading', async () => {
  // A row whose element changed on the same page: never the new row's text beside the last node's attributes.
  await opened([rowOf(0, 'main', { childElementCount: 9, textPreview: 'before' })]);
  await pressRow('1.0');
  await sayNode(nodes.at(-1)!, 'old');
  await twist('1.0');
  await say(children.at(-1)!, kids([1, 0], rowOf(0, 'main', { childElementCount: 9, textPreview: 'after' }), [rowOf(0, 'p')]));
  expect(details()).toBeNull();
  await sayNode(nodes.at(-1)!, 'new');
  expect(details()!.textContent).toContain('after');
  expect(details()!.textContent).toContain('new');
});

test('inspector-node-answers-with-its-row', async () => {
  const link = (textPreview: string, rel: NonNullable<InspectorChild['seo']['link']>['rel']) => rowOf(0, 'a', { textPreview, seo: { headingLevel: null, link: { address: true, rel }, image: null, lang: null, links: null } });
  const MAIN = rowOf(1, 'main', { childElementCount: 1 });
  await opened([link('Read A', ['nofollow']), MAIN]);
  expect(row('1.0')!.textContent).toContain('nofollow');
  // The page changed the link in place since `<body>` was read: the row and the details are of what it is now.
  await pressRow('1.0');
  await sayNode(nodes.at(-1)!, 'now', link('Read B', ['sponsored']), { link: { href: 'https://www.example.com/b', rel: 'sponsored', target: '' } });
  expect(details()!.textContent).toContain('Read B');
  expect(details()!.textContent).toContain('https://www.example.com/b');
  expect(row('1.0')!.textContent).toContain('Read B');
  expect(row('1.0')!.textContent).toContain('sponsored');
  expect(text()).not.toContain('Read A');
  expect(text()).not.toContain('nofollow');
  expect(nodes).toHaveLength(1);
  // What is open under a row stays while its element is the same, and goes with another one.
  await twist('1.1');
  await say(children.at(-1)!, kids([1, 1], MAIN, [rowOf(0, 'h1')]));
  await pressRow('1.1');
  await sayNode(nodes.at(-1)!, 'same', { ...MAIN, classes: ['ready'], textPreview: 'words' });
  expect(row('1.1.0')).not.toBeNull();
  await pressRow('1.1');
  await sayNode(nodes.at(-1)!, 'other', { ...MAIN, id: 'other' });
  expect(row('1.1')!.textContent).toContain('main#other');
  expect(row('1.1')!.getAttribute('aria-expanded')).toBe('false');
  expect(row('1.1.0')).toBeNull();
  expect(details()!.textContent).toContain('other');
  expect(nodes).toHaveLength(3);
});

test('inspector-search-is-of-its-moment', async () => {
  const link = (textPreview: string, rel: NonNullable<InspectorChild['seo']['link']>['rel']) => rowOf(0, 'a', { textPreview, seo: { headingLevel: null, link: { address: true, rel }, image: null, lang: null, links: null } });
  const match = () => one('inspector-search-match')!.textContent;
  await opened([link('Read A', ['nofollow'])]);
  // Changed since `<body>` was read: the search read it later.
  await searchFor('a', [1, 0], link('Read B', ['sponsored']));
  expect(row('1.0')!.textContent).toContain('Read B');
  expect(row('1.0')!.textContent).toContain('sponsored');
  expect(text()).not.toContain('Read A');
  // And changed again before it is chosen: the row is the details', the match what was found then.
  await press(one('inspector-search-match'));
  await sayNode(nodes.at(-1)!, 'now', link('Read C', []));
  expect(row('1.0')!.textContent).toContain('Read C');
  expect(details()!.textContent).toContain('Read C');
  expect(match()).toContain('Read B');
  expect(one('inspector-search-status')!.textContent).toBe(`1 match ${INSPECTOR_LABELS.searchThen}`);
  // Another element where one was listed: its row is the new one's.
  await searchFor('button', [1, 0], rowOf(0, 'button', { textPreview: 'Send' }));
  expect(row('1.0')!.dataset.tag).toBe('button');
  // A match in a row not open yet, its place another element's by the time it is: the tree is read again from its top first.
  const MAIN = rowOf(1, 'main', { childElementCount: 1 });
  const other = [rowOf(0, 'p', { textPreview: 'Instead' })];
  await opened([rowOf(0, 'p'), MAIN], false, 2);
  await searchFor('a', [1, 1, 0], link('Read D', []));
  const reads = nodes.length;
  await press(one('inspector-search-match'));
  await say(children.at(-1)!, kids([1, 1], MAIN, other));
  expect(one('inspector-status')!.textContent).toBe('');
  expect(children.at(-1)!.input).toMatchObject({ path: [], offset: 0 });
  await say(children.at(-1)!, kids([], HTML, [rowOf(0, 'head'), BODY]));
  await say(children.at(-1)!, kids([1], BODY, [rowOf(0, 'p'), MAIN]));
  await say(children.at(-1)!, kids([1, 1], MAIN, other));
  expect(match()).toContain('Read D');
  expect(one('inspector-status')!.textContent).toBe(INSPECTOR_REFUSAL_MESSAGES['not-found']);
  expect(nodes).toHaveLength(reads);
  expect(all('[aria-selected="true"]')).toHaveLength(0);
});

const picked = (path: NodePath, tag: string) => ({ status: 'picked', docToken: 'one', path, tag }) as never;
const pick = () => (main.pick as Asked<unknown, never>[]).at(-1)!;
const showView = (view: string) => press(all('[data-testid="inspector-view"]').find((button) => button.dataset.view === view));

test('inspector-another-element-is-not-the-one-chosen', async () => {
  const start = async (documentSeq: number) => {
    await opened([rowOf(0, 'h1'), rowOf(1, 'p')], false, documentSeq);
    await press(one('inspector-pick'));
    await say(pick(), picked([1, 0], 'h1'));
    expect(one('inspector-status')!.textContent).toBe('Element picked.');
  };
  // Its details shown, or still awaited: another element is read in its place, and has neither them nor "Element picked".
  for (const awaited of [false, true]) {
    await start(awaited ? 2 : 1);
    if (!awaited) await sayNode(nodes.at(-1)!, 'old');
    const asked = nodes.length;
    await searchFor('p', [1, 0], rowOf(0, 'p'));
    if (awaited) await sayNode(nodes.at(-1)!, 'late', rowOf(0, 'h1'));
    expect(row('1.0')!.dataset.tag).toBe('p');
    expect(all('[aria-selected="true"]')).toHaveLength(0);
    expect(details()).toBeNull();
    expect(one('inspector-status')!.textContent).toBe('');
    expect(nodes).toHaveLength(asked);
  }
  // Picked, and another element's place by the time the tree is there: it is not the one picked.
  await opened([rowOf(0, 'p')], false, 3);
  const reads = nodes.length;
  await press(one('inspector-pick'));
  await say(pick(), picked([1, 0], 'h1'));
  await say(children.at(-1)!, kids([], HTML, [rowOf(0, 'head'), BODY]));
  await say(children.at(-1)!, kids([1], BODY, [rowOf(0, 'p')]));
  expect(one('inspector-status')!.textContent).toBe(INSPECTOR_REFUSAL_MESSAGES['not-found']);
  expect(nodes).toHaveLength(reads);
});

/** A page with a link in `<nav>`, both listed. */
const NAV = rowOf(0, 'nav', { childElementCount: 1 });
const ASIDE = rowOf(0, 'aside', { childElementCount: 1 });
const withLink = async (documentSeq = 1) => {
  await opened([NAV, rowOf(1, 'main', { childElementCount: 1 })], false, documentSeq);
  await twist('1.0');
  await say(children.at(-1)!, kids([1, 0], NAV, [rowOf(0, 'a')]));
};
/** The link's details, read when `<aside>` had the place of `<nav>`. */
const sayMoved = (asked: Asked<At, InspectorNodeAnswer>) => {
  const answer = nodeOf(asked, 'moved') as Extract<InspectorNodeAnswer, { status: 'ok' }>;
  return say(asked, { ...answer, around: answer.around.map(({ path, node }) => ({ path, node: node.tag === 'nav' ? ASIDE : node })) });
};
/** The tree read again from its top, down to the link. */
const sayAnew = async () => {
  await say(children.at(-1)!, kids([], HTML, [rowOf(0, 'head'), BODY]));
  await say(children.at(-1)!, kids([1], BODY, [ASIDE, rowOf(1, 'main', { childElementCount: 1 })]));
  await say(children.at(-1)!, kids([1, 0], ASIDE, [rowOf(0, 'a')]));
};
const chosen = () => all('[aria-selected="true"]').map((item) => item.dataset.path);

test('inspector-retry-of-an-earlier-choice-does-nothing', async () => {
  const MAIN = rowOf(1, 'main', { childElementCount: 1 });
  // Nor does what the link's answer finds end the choice that came after it, a match's or a pick's.
  for (const later of ['match', 'pick']) {
    await withLink(later === 'match' ? 1 : 2);
    if (later === 'match') await searchFor('h1', [1, 1, 0], rowOf(0, 'h1'));
    await pressRow('1.0.0');
    const link = nodes.at(-1)!;
    if (later === 'match') await press(one('inspector-search-match'));
    else {
      await press(one('inspector-pick'));
      await say(pick(), picked([1, 1, 0], 'h1'));
    }
    const [listing, asked] = [children.at(-1)!, children.length];
    expect(listing.input.path).toEqual([1, 1]);
    await sayMoved(link);
    expect(children).toHaveLength(asked);
    await say(listing, kids([1, 1], MAIN, [rowOf(0, 'h1')]));
    await sayNode(nodes.at(-1)!, 'heading');
    expect(chosen()).toEqual(['1.1.0']);
    expect(details()!.textContent).toContain('heading');
    expect(one('inspector-status')!.textContent).toBe(later === 'match' ? '' : 'Element picked.');
  }
});

test('inspector-retry-keeps-to-who-had-the-focus', async () => {
  let documentSeq = 0;
  for (const by of ['match', 'pick'])
    for (const types of [false, true]) {
      const label = `${by}, ${types ? 'typed' : 'moved'}`;
      await withLink(++documentSeq);
      if (by === 'match') {
        await searchFor('a', [1, 0, 0], rowOf(0, 'a'));
        await press(one('inspector-search-match'));
      } else {
        await press(one('inspector-pick'));
        await say(pick(), picked([1, 0, 0], 'a'));
      }
      expect(focused(), label).toBe(row('1.0.0'));
      const asked = children.length;
      await act(async () => one('inspector-search-query')!.focus());
      if (types) await type(`${by} b`);
      await sayMoved(nodes.at(-1)!);
      // Typing is a choice of its own: nothing is read for the one before.
      expect(children.length, label).toBe(types ? asked : asked + 1);
      if (!types) {
        await sayAnew();
        await sayNode(nodes.at(-1)!, 'anew');
      }
      expect(chosen(), label).toEqual(types ? [] : ['1.0.0']);
      expect(focused(), label).toBe(one('inspector-search-query'));
    }
});

test('inspector-match-that-is-gone-leaves-nothing-chosen', async () => {
  const gone = () => {
    expect(one('inspector-status')!.textContent).toBe(INSPECTOR_REFUSAL_MESSAGES['not-found']);
    expect(chosen()).toEqual([]);
    expect(details()).toBeNull();
    expect(one('inspector-details-refused')).toBeNull();
  };
  const start = async (documentSeq: number, path: NodePath) => {
    await withLink(documentSeq);
    await pressRow('0');
    await sayNode(nodes.at(-1)!, 'earlier');
    await searchFor('a', path, rowOf(0, 'a'));
    await press(one('inspector-search-match'));
  };
  // Listed: its own reading says so.
  await start(1, [1, 0, 0]);
  await say(nodes.at(-1)!, refused('not-found'));
  gone();
  // Not listed: a listing read for it does.
  await start(2, [1, 0, 1]);
  await sayAnew();
  gone();
});

test('inspector-says-only-what-is-of-the-choice-now', async () => {
  const status = () => one('inspector-status')!.textContent;
  const lost = async (documentSeq: number) => {
    await withLink(documentSeq);
    await searchFor('a', [1, 0, 0], rowOf(0, 'a'));
    await press(one('inspector-search-match'));
    await say(nodes.at(-1)!, refused('not-found'));
    expect(status()).toBe(INSPECTOR_REFUSAL_MESSAGES['not-found']);
  };
  // Gone: said until another row is chosen, another search is made, or another page is there.
  await lost(1);
  await pressRow('0');
  expect(status()).toBe('');
  await lost(2);
  await searchFor('h1', [1, 1, 0], rowOf(0, 'h1'));
  expect(status()).toBe('');
  await lost(3);
  await show(PAGE, 4);
  expect(status()).toBe('');
  // A listing read for an earlier choice fails: nothing of it is said beside the row chosen since.
  await withLink(5);
  await pressRow('1.0.0');
  await sayMoved(nodes.at(-1)!);
  const retry = children.at(-1)!;
  expect(retry.input.path).toEqual([]);
  await pressRow('0');
  await say(retry, refused('failed'));
  await sayNode(nodes.at(-1)!, 'head');
  expect(details()!.textContent).toContain('head');
  expect(status()).toBe('');
});

test('inspector-retry-has-the-pages-that-are-left', async () => {
  const LONG = { ...BODY, childElementCount: 500 };
  await show(PAGE);
  await say(children.at(-1)!, kids([], HTML, [rowOf(0, 'head'), LONG]));
  const asked = children.length;
  await searchFor('a', [1, 400, 0], rowOf(0, 'a'));
  await press(one('inspector-search-match'));
  /** Answers each page of `<body>` asked for with one element, `tag` the one the link is in. */
  const answer = async (tag: string) => {
    for (let waiting = children.at(-1)!, count = -1; count !== children.length; waiting = children.at(-1)!) {
      count = children.length;
      const { path, offset } = waiting.input;
      const outer = rowOf(400, tag, { childElementCount: 1 });
      // The element the link is in comes with page 60.
      if (path.length === 0) await say(waiting, kids([], HTML, [rowOf(0, 'head'), LONG]));
      else if (path.length === 1) await say(waiting, kids([1], LONG, offset === 59 ? [outer] : [rowOf(offset, 'p')], true, offset));
      else await say(waiting, kids(path, outer, [rowOf(0, 'a')]));
    }
  };
  await answer('nav');
  expect(children.length - asked).toBe(61);
  await sayMoved(nodes.at(-1)!);
  await answer('aside');
  // 100 in all for the one choice: the tree is not read again with 100 more.
  expect(children.length - asked).toBe(100);
});

test('inspector-show-more-follows-its-own-listing', async () => {
  const GROWN = { ...BODY, childElementCount: 5 };
  await opened([rowOf(0, 'p'), rowOf(1, 'p')], true);
  await press(one('inspector-show-more'));
  // An element more by now: the next page is not of this listing, which is read from its start to where it was, and on.
  await say(children.at(-1)!, kids([1], GROWN, [rowOf(2, 'h2')], true, 2));
  expect(children.at(-1)!.input).toMatchObject({ path: [1], offset: 0 });
  await say(children.at(-1)!, kids([1], GROWN, [rowOf(0, 'hr'), rowOf(1, 'p')], true));
  expect(children.at(-1)!.input).toMatchObject({ path: [1], offset: 2 });
  await say(children.at(-1)!, kids([1], GROWN, [rowOf(2, 'p'), rowOf(3, 'h2')], true, 2));
  expect(all('[data-testid="inspector-row"]').map((item) => item.dataset.tag)).toEqual(['html', 'head', 'body', 'hr', 'p', 'p', 'h2']);
});

test('inspector-focus-asked-for-is-taken-back', async () => {
  await opened([rowOf(0, 'h1'), rowOf(1, 'p')]);
  // Picked where no tree is shown: its row cannot take the focus yet, and by then it is not to.
  const inRendered = async () => {
    await showView('rendered');
    await press(one('inspector-pick'));
    await say(pick(), picked([1, 0], 'h1'));
    await sayNode(nodes.at(-1)!, 'x');
    await showView('tree');
  };
  await inRendered();
  expect(row('1.0')!.getAttribute('aria-selected')).toBe('true');
  expect(focused()).not.toBe(row('1.0'));
  await inRendered();
  await act(async () => one('inspector-search-query')!.focus());
  await type('p');
  await act(async () => void one<HTMLFormElement>('inspector-search')!.requestSubmit());
  await say(searches.at(-1)!, { status: 'ok', docToken: 'one', matches: [{ path: [1, 1], node: rowOf(1, 'p', { textPreview: 'new' }) }], more: false });
  expect(focused()).toBe(one('inspector-search-query'));
});

test('inspector-pick-leaves-a-focus-moved-while-picking', async () => {
  await opened([rowOf(0, 'h1')]);
  await press(one('inspector-pick'));
  await goElsewhere();
  await say(pick(), picked([1, 0], 'h1'));
  expect(row('1.0')!.getAttribute('aria-selected')).toBe('true');
  expect(focused()).toBe(elsewhere());
  // Left where it was, it goes with the pick.
  await press(one('inspector-pick'));
  await say(pick(), picked([1, 0], 'h1'));
  expect(focused()).toBe(row('1.0'));
});

test('inspector-reveal-leaves-a-moved-focus', async () => {
  await opened([rowOf(0, 'main', { childElementCount: 1 })]);
  await searchFor('h1', [1, 0, 0], rowOf(0, 'h1'));
  await press(one('inspector-search-match'));
  await goElsewhere();
  await say(children.at(-1)!, kids([1, 0], rowOf(0, 'main', { childElementCount: 1 }), [rowOf(0, 'h1')]));
  await sayNode(nodes.at(-1)!, 'x');
  expect(row('1.0.0')!.getAttribute('aria-selected')).toBe('true');
  expect(focused()).toBe(elsewhere());
});

test('inspector-copy-answers-for-its-reading', async () => {
  const source = (ref: number): InspectorSourceAnswer => ({ status: 'ok', docToken: 'one', kind: 'rendered', ref, text: `<p>${ref}</p>`, truncated: false }) as InspectorSourceAnswer;
  await opened([rowOf(0, 'p')]);
  await press(all('[data-testid="inspector-view"]').find((button) => button.dataset.view === 'rendered'));
  await say(sources.at(-1)!, source(1));
  await press(one('inspector-copy-source'));
  // The source is read again before the copy ends: it was the last reading that was copied.
  await press(one('inspector-read-source'));
  await say(sources.at(-1)!, source(2));
  await act(async () => (main.copy.at(-1) as Asked<unknown, unknown>).answer({ status: 'copied' }));
  expect(one('inspector-source-status')!.textContent).toBe('');
  await press(one('inspector-copy-source'));
  await act(async () => (main.copy.at(-1) as Asked<unknown, unknown>).answer({ status: 'copied' }));
  expect(one('inspector-source-status')!.textContent).toBe(INSPECTOR_LABELS.sourceCopied);
  // A copy refused because the page changed says so, also over the reading that follows.
  await press(one('inspector-copy-source'));
  await act(async () => (main.copy.at(-1) as Asked<unknown, unknown>).answer({ status: 'refused', reason: 'stale' }));
  await say(sources.at(-1)!, source(3));
  expect(one('inspector-source-status')!.textContent).toBe(INSPECTOR_LABELS.sourceChanged);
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
