// Spec: specs/inspector.spec.ts (INSPECTOR_LIMITS, INSPECTOR_REFUSALS), specs/inspector.schema.ts (the answers)
// Acceptance: specs/inspector.feature.md (The service; Scenarios inspector-service-refusals, inspector-service-deadlines,
// inspector-service-validates-answers, inspector-one-pick-per-tab, inspector-pick-cancel-paths; Phase 11 Task 5:
// search-stale-doc-refused, served-source-unavailable-reason, copy-source-from-main)
import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { INSPECTOR_LIMITS, INSPECTOR_SEARCH_LIMITS, INSPECTOR_SOURCE_MAX_CHARS } from '@app/specs/inspector.spec';
import { INSPECTOR_SCRIPT_LIMITS, type InspectorRequest, type InspectorScriptLimits } from '../page-script';
import { createInspectorService, inspectorTabs, type InspectorContents, type InspectorServed, type InspectorServiceDeps } from '../service';

const TOKEN = 'a'.repeat(32);
const OTHER = 'b'.repeat(32);
const ROW = { index: 0, tag: 'html', id: '', classes: [], childElementCount: 2, textPreview: '', shadow: false, seo: { headingLevel: null, link: null, image: null, lang: null, links: null } };
const CHILDREN = { status: 'ok', docToken: TOKEN, path: [], node: ROW, offset: 0, children: [{ ...ROW, tag: 'head' }], more: false };
const NODE = {
  status: 'ok',
  docToken: TOKEN,
  path: [1, 0],
  node: {
    tag: 'h1',
    attributes: [{ name: 'id', value: 'title', truncated: false }],
    attributesMore: false,
    box: { x: 1, y: 2, width: 3, height: 4 },
    offset: { x: 1, y: 2 },
    styles: [{ name: 'display', value: 'block' }],
    region: 'main',
    seo: { headingLevel: 1, link: null, image: null, meta: null, linkRel: null, lang: 'en' },
    childElementCount: 0,
  },
  row: { ...ROW, tag: 'h1', childElementCount: 0 },
  around: [],
};

type Answer = (request: InspectorRequest) => unknown;

class FakeContents extends EventEmitter {
  destroyed = false;
  url = 'https://example.com/page';
  focused = 0;
  readonly requests: InspectorRequest[] = [];
  constructor(public answer: Answer) {
    super();
  }
  executeJavaScriptInIsolatedWorld = async (): Promise<unknown> => undefined;
  getURL = () => this.url;
  isDestroyed = () => this.destroyed;
  focus = () => void (this.focused += 1);
}

function setup(answer: Answer = () => CHILDREN, limits: Partial<InspectorScriptLimits> = {}, extra: Partial<InspectorServiceDeps> = {}) {
  const contents = new FakeContents(answer);
  let active: number | null = 1;
  const logs: string[] = [];
  const service = createInspectorService({
    tabs: { activeTabId: () => active, contentsOf: (tabId) => (tabId === 1 || tabId === 2 ? (contents as unknown as InspectorContents) : null) },
    log: (line) => logs.push(line),
    limits: { ...INSPECTOR_SCRIPT_LIMITS, scriptTimeoutMs: 30, pickTimeoutMs: 60, ...limits },
    activePollMs: 5,
    run: async (_target, request) => {
      contents.requests.push(request);
      return contents.answer(request);
    },
    ...extra,
  });
  return { contents, service, logs, setActive: (id: number | null) => void (active = id) };
}

const never = (): Promise<never> => new Promise(() => undefined);
/** A pick that waits until the test answers it. */
function pending() {
  let answer: (value: unknown) => void = () => undefined;
  const promise = new Promise<unknown>((resolve) => (answer = resolve));
  return { promise, answer: (value: unknown) => answer(value) };
}
const ops = (contents: FakeContents) => contents.requests.map((r) => r.op);

afterEach(() => {
  vi.useRealTimers();
});

describe('inspector service', () => {
  test('inspector-service-refusals', async () => {
    const { service, contents, setActive } = setup();
    expect(await service.children(9, [], null, null, 0)).toEqual({ status: 'refused', reason: 'no-tab' });
    expect(await service.children(2, [], null, null, 0)).toEqual({ status: 'refused', reason: 'not-active' });
    expect(await service.pick(2, null)).toEqual({ status: 'refused', reason: 'not-active' });
    expect(await service.highlight(2, { path: [1], tag: 'body' }, TOKEN)).toEqual({ status: 'refused', reason: 'not-active' });
    contents.url = 'about:blank';
    expect(await service.node(1, [1], 'body', TOKEN)).toEqual({ status: 'refused', reason: 'no-page' });
    contents.url = 'https://example.com/page';
    contents.destroyed = true;
    expect(await service.children(1, [], null, null, 0)).toEqual({ status: 'refused', reason: 'no-tab' });
    contents.destroyed = false;
    // Clear works on any open tab (the panel clears the one it leaves); nothing ran in the page above.
    expect(contents.requests).toEqual([]);
    contents.answer = () => ({ status: 'ok' });
    setActive(1);
    expect(await service.clear(2)).toEqual({ status: 'ok' });
    expect(ops(contents)).toEqual(['clear']);
    expect(await service.children(1, [], null, null, 0)).toEqual({ status: 'refused', reason: 'failed' }); // `{ status: 'ok' }` is no children answer
  });

  test('inspector-service-deadlines', async () => {
    const { service, contents, logs } = setup(() => never());
    const started = Date.now();
    expect(await service.children(1, [], null, null, 0)).toEqual({ status: 'refused', reason: 'failed' });
    expect(await service.node(1, [], 'html', TOKEN)).toEqual({ status: 'refused', reason: 'failed' });
    expect(await service.highlight(1, null, TOKEN)).toEqual({ status: 'refused', reason: 'failed' });
    expect(await service.clear(1)).toEqual({ status: 'refused', reason: 'failed' });
    // A pick that never answers fails after its own deadline (pick + script), and is ended in the page too.
    expect(await service.pick(1, null)).toEqual({ status: 'refused', reason: 'failed' });
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(ops(contents)).toEqual(['children', 'node', 'highlight', 'clear', 'pick', 'cancelPick']);
    expect(logs.every((line) => line.startsWith('inspector: '))).toBe(true);
    expect(logs).toContain('inspector: the children script did not answer in time');
    // A script that rejects is a failure too.
    contents.answer = () => Promise.reject(new Error('page said SECRET'));
    expect(await service.node(1, [], 'html', TOKEN)).toEqual({ status: 'refused', reason: 'failed' });
    expect(logs.join('\n')).not.toContain('SECRET');
    // The spec's deadlines are the defaults.
    expect(INSPECTOR_SCRIPT_LIMITS).toMatchObject({ scriptTimeoutMs: INSPECTOR_LIMITS.scriptTimeoutMs, pickTimeoutMs: INSPECTOR_LIMITS.pickTimeoutMs });
  });

  test('inspector-service-validates-answers', async () => {
    const { service, contents, logs } = setup();
    expect(await service.children(1, [], null, null, 0)).toEqual(CHILDREN);
    expect(await service.children(1, [], 'html', TOKEN, 0)).toEqual(CHILDREN);
    contents.answer = () => NODE;
    expect(await service.node(1, [1, 0], 'h1', TOKEN)).toEqual(NODE);
    const garbage: [unknown, string][] = [
      [{ status: 'stale' }, 'stale'],
      [{ status: 'not-found' }, 'not-found'],
      [{ ...CHILDREN, docToken: OTHER }, 'stale'], // another document than asked
      [{ ...CHILDREN, path: [1] }, 'failed'], // another node than asked
      [{ ...CHILDREN, offset: 5 }, 'failed'],
      [{ ...CHILDREN, extra: 'SECRET' }, 'failed'],
      [{ ...CHILDREN, children: new Array(INSPECTOR_LIMITS.maxChildren + 1).fill(ROW) }, 'failed'],
      [{ ...CHILDREN, node: { ...ROW, textPreview: 'SECRET'.repeat(100) } }, 'failed'],
      [{ ...CHILDREN, docToken: 'not a token' }, 'failed'],
      [{ status: 'refused', reason: 'busy' }, 'failed'], // the page may not answer a refusal of its own
      [{ status: 'stale', extra: 1 }, 'failed'],
      ['SECRET', 'failed'],
      [null, 'failed'],
      [
        Object.defineProperty({ ...CHILDREN }, 'more', {
          get() {
            throw new Error('SECRET');
          },
          enumerable: true,
        }),
        'failed',
      ],
    ];
    for (const [i, [raw, reason]] of garbage.entries()) {
      contents.answer = () => raw;
      expect(await service.children(1, [], 'html', TOKEN, 0), `garbage ${i}`).toEqual({ status: 'refused', reason });
    }
    contents.answer = () => ({ ...NODE, node: { ...NODE.node, region: 'sidebar' } });
    expect(await service.node(1, [1, 0], 'h1', TOKEN)).toEqual({ status: 'refused', reason: 'failed' });
    contents.answer = () => ({ ...NODE, node: { ...NODE.node, styles: [{ name: 'cursor', value: 'x' }] } });
    expect(await service.node(1, [1, 0], 'h1', TOKEN)).toEqual({ status: 'refused', reason: 'failed' });
    contents.answer = () => ({ status: 'refused', reason: 'busy' });
    expect(await service.highlight(1, { path: [1], tag: 'body' }, TOKEN)).toEqual({ status: 'refused', reason: 'failed' });
    // No page text in the log.
    expect(logs.join('\n')).not.toContain('SECRET');
  });

  test('inspector-one-pick-per-tab', async () => {
    const page = pending();
    const { service, contents } = setup((request) => (request.op === 'pick' ? page.promise : request.op === 'cancelPick' ? (page.answer(null), true) : { status: 'ok' }));
    const first = service.pick(1, TOKEN);
    expect(await service.pick(1, TOKEN)).toEqual({ status: 'refused', reason: 'busy' });
    expect(contents.focused).toBe(1); // the page has focus, so the user's Esc reaches it
    expect(await service.cancelPick(1)).toBe(true);
    expect(await first).toEqual({ status: 'refused', reason: 'cancelled' });
    expect(ops(contents)).toEqual(['pick', 'cancelPick']);
    expect(await service.cancelPick(1)).toBe(false);
    // A picked answer, checked.
    const next = pending();
    contents.answer = () => next.promise;
    const second = service.pick(1, TOKEN);
    next.answer({ status: 'picked', docToken: TOKEN, path: [1, 0], tag: 'h1' });
    expect(await second).toEqual({ status: 'picked', docToken: TOKEN, path: [1, 0], tag: 'h1' });
    for (const [raw, reason] of [
      [null, 'cancelled'],
      [{ status: 'stale' }, 'stale'],
      [{ status: 'picked', docToken: OTHER, path: [1], tag: 'body' }, 'stale'],
      [{ status: 'picked', docToken: TOKEN, path: new Array(INSPECTOR_LIMITS.maxPathDepth + 1).fill(0), tag: 'p' }, 'failed'],
      [{ status: 'picked', docToken: TOKEN, path: [-1], tag: 'p' }, 'failed'],
    ] as const) {
      contents.answer = () => raw;
      expect(await service.pick(1, TOKEN)).toEqual({ status: 'refused', reason });
    }
    // Every listener is gone after each pick.
    for (const event of ['did-start-navigation', 'destroyed', 'before-input-event']) expect(contents.listenerCount(event)).toBe(0);
  });

  test('inspector-pick-cancel-paths', async () => {
    const cases: [string, (s: ReturnType<typeof setup>) => void][] = [
      ['navigation', (s) => s.contents.emit('did-start-navigation', { isMainFrame: true })],
      ['closing', (s) => s.contents.emit('destroyed')],
      ['tab switch', (s) => s.setActive(2)],
      ['clear', (s) => void s.service.clear(1)],
    ];
    for (const [name, end] of cases) {
      const s = setup((request) => (request.op === 'pick' ? never() : request.op === 'clear' ? { status: 'ok' } : true), { pickTimeoutMs: 5_000 });
      const picking = s.service.pick(1, null);
      await Promise.resolve();
      // A subframe's navigation does not end it.
      s.contents.emit('did-start-navigation', { isMainFrame: false });
      end(s);
      expect(await picking, name).toEqual({ status: 'refused', reason: 'cancelled' });
    }
    // Esc, heard by main before the page: the key never reaches the page.
    const s = setup((request) => (request.op === 'pick' ? never() : true), { pickTimeoutMs: 5_000 });
    const picking = s.service.pick(1, null);
    await Promise.resolve();
    const other = { preventDefault: vi.fn() };
    s.contents.emit('before-input-event', other, { type: 'keyDown', key: 'a' });
    expect(other.preventDefault).not.toHaveBeenCalled();
    const esc = { preventDefault: vi.fn() };
    s.contents.emit('before-input-event', esc, { type: 'keyDown', key: 'Escape' });
    expect(esc.preventDefault).toHaveBeenCalled();
    expect(await picking).toEqual({ status: 'refused', reason: 'cancelled' });
    expect(ops(s.contents)).toEqual(['pick', 'cancelPick']);
    // Its key-up is kept from the page too, once; then Esc reaches the page again.
    expect(s.contents.listenerCount('before-input-event')).toBe(1);
    const up = { preventDefault: vi.fn() };
    s.contents.emit('before-input-event', up, { type: 'keyUp', key: 'Escape' });
    expect(up.preventDefault).toHaveBeenCalled();
    expect(s.contents.listenerCount('before-input-event')).toBe(0);
    const later = { preventDefault: vi.fn() };
    s.contents.emit('before-input-event', later, { type: 'keyUp', key: 'Escape' });
    expect(later.preventDefault).not.toHaveBeenCalled();
  });

  test('inspector-tabs-follow-the-browser', () => {
    const contents = new FakeContents(() => null) as unknown as InspectorContents;
    const tabs = inspectorTabs({ getState: () => ({ activeTabId: 4 }) }, (id) => (id === 4 ? contents : null));
    expect(tabs.activeTabId()).toBe(4);
    expect(tabs.contentsOf(4)).toBe(contents);
    expect(tabs.contentsOf(5)).toBeNull();
  });
});

describe('search and sources', () => {
  const MATCH = { path: [1, 0], node: { ...ROW, index: 0, tag: 'h1' } };
  const SEARCH = { status: 'ok', docToken: TOKEN, matches: [MATCH], more: false };
  const SOURCE = { status: 'ok', docToken: TOKEN, text: '<!DOCTYPE html>\n<html></html>', truncated: false };
  /** The page's answers: its token, a search, a source. */
  const pageAnswers =
    (search: unknown = SEARCH, source: unknown = SOURCE, token: unknown = { docToken: TOKEN }): Answer =>
    (request) =>
      request.op === 'token' ? token : request.op === 'search' ? search : request.op === 'source' ? source : CHILDREN;
  type Served = ReturnType<InspectorServed['source']>;
  /** A served cache the test drives: its answer, and the tab document's generation and URL. */
  function fakeServed(initial: Served) {
    const state = { served: initial, generation: 0, url: 'https://example.com/page', asked: 0 };
    const served: InspectorServed = {
      document: () => ({ generation: state.generation, url: state.url }),
      source: () => (state.asked++, state.served),
    };
    return { state, served };
  }

  test('search-stale-doc-refused', async () => {
    const { service, contents, logs } = setup(pageAnswers());
    expect(await service.search(1, TOKEN, 'selector', 'h1')).toEqual(SEARCH);
    expect(contents.requests.at(-1)).toEqual({ op: 'search', token: TOKEN, mode: 'selector', query: 'h1' });
    const rendered = await service.source(1, TOKEN, 'rendered');
    expect(rendered).toEqual({ ...SOURCE, kind: 'rendered', ref: expect.any(Number) });
    expect(contents.requests.at(-1)).toEqual({ op: 'source', token: TOKEN });
    // Each read has its own ref.
    const again = await service.source(1, TOKEN, 'rendered');
    expect(again.status === 'ok' && rendered.status === 'ok' && again.ref !== rendered.ref).toBe(true);
    // Another document: stale, from the page or from an answer for another token.
    for (const raw of [{ status: 'stale' }, { ...SEARCH, docToken: OTHER }]) {
      contents.answer = pageAnswers(raw);
      expect(await service.search(1, TOKEN, 'text', 'x')).toEqual({ status: 'refused', reason: 'stale' });
    }
    for (const raw of [{ status: 'stale' }, { ...SOURCE, docToken: OTHER }]) {
      contents.answer = pageAnswers(SEARCH, raw);
      expect(await service.source(1, TOKEN, 'rendered')).toEqual({ status: 'refused', reason: 'stale' });
    }
    // `invalid-selector` passes through for a selector search only.
    contents.answer = pageAnswers({ status: 'invalid-selector' }, { status: 'invalid-selector' });
    expect(await service.search(1, TOKEN, 'selector', 'h1[')).toEqual({ status: 'refused', reason: 'invalid-selector' });
    expect(await service.search(1, TOKEN, 'text', 'h1[')).toEqual({ status: 'refused', reason: 'failed' });
    expect(await service.source(1, TOKEN, 'rendered')).toEqual({ status: 'refused', reason: 'failed' });
    // Answers are checked: over-long, extra keys, a refusal of the page's own.
    const badSearches = [
      { ...SEARCH, matches: new Array(INSPECTOR_SEARCH_LIMITS.maxResults + 1).fill(MATCH) },
      { ...SEARCH, extra: 'SECRET' },
      { ...SEARCH, matches: [{ ...MATCH, node: { ...MATCH.node, textPreview: 'SECRET'.repeat(100) } }] },
      { status: 'refused', reason: 'busy' },
      'SECRET',
    ];
    for (const raw of badSearches) {
      contents.answer = pageAnswers(raw);
      expect(await service.search(1, TOKEN, 'text', 'x')).toEqual({ status: 'refused', reason: 'failed' });
    }
    // The page cannot name the ref, nor answer more than the cap.
    for (const raw of [{ ...SOURCE, text: 'x'.repeat(INSPECTOR_SOURCE_MAX_CHARS + 1) }, { ...SOURCE, kind: 'served' }, { ...SOURCE, ref: 1 }, { ...SOURCE, truncated: 'no' }, { status: 'pending', kind: 'served' }]) {
      contents.answer = pageAnswers(SEARCH, raw);
      expect(await service.source(1, TOKEN, 'rendered')).toEqual({ status: 'refused', reason: 'failed' });
    }
    // The usual refusals, and the deadline.
    expect(await service.search(9, TOKEN, 'text', 'x')).toEqual({ status: 'refused', reason: 'no-tab' });
    contents.answer = () => never();
    expect(await service.search(1, TOKEN, 'text', 'x')).toEqual({ status: 'refused', reason: 'failed' });
    expect(await service.source(1, TOKEN, 'rendered')).toEqual({ status: 'refused', reason: 'failed' });
    expect(logs.join('\n')).not.toContain('SECRET');
  });

  test('served-source-unavailable-reason', async () => {
    const { state, served } = fakeServed(undefined);
    const { service, contents } = setup(pageAnswers(), {}, { served });
    // Nothing fetched for this document.
    expect(await service.source(1, TOKEN, 'served')).toEqual({ status: 'unavailable', kind: 'served', reason: 'not-fetched', httpStatus: null });
    expect(ops(contents)).toEqual(['token']);
    state.served = { status: 'pending' };
    expect(await service.source(1, TOKEN, 'served')).toEqual({ status: 'pending', kind: 'served' });
    state.served = { status: 'unavailable', reason: 'http-status', httpStatus: 503 };
    expect(await service.source(1, TOKEN, 'served')).toEqual({ status: 'unavailable', kind: 'served', reason: 'http-status', httpStatus: 503 });
    state.served = { status: 'ready', ref: 7, text: '<p>served</p>', truncated: true };
    expect(await service.source(1, TOKEN, 'served')).toEqual({ status: 'ok', kind: 'served', docToken: TOKEN, ref: 7, text: '<p>served</p>', truncated: true });
    // Another document shown: stale, and the served cache is not read.
    state.asked = 0;
    contents.answer = pageAnswers(SEARCH, SOURCE, { docToken: OTHER });
    expect(await service.source(1, TOKEN, 'served')).toEqual({ status: 'refused', reason: 'stale' });
    contents.answer = pageAnswers(SEARCH, SOURCE, { docToken: 'not a token' });
    expect(await service.source(1, TOKEN, 'served')).toEqual({ status: 'refused', reason: 'failed' });
    // A new document (its generation) or another URL (an in-page move) while the page was asked: stale.
    for (const drift of [() => void (state.generation += 1), () => void (state.url = 'https://example.com/other')]) {
      contents.answer = (request) => (request.op === 'token' ? (drift(), { docToken: TOKEN }) : CHILDREN);
      expect(await service.source(1, TOKEN, 'served')).toEqual({ status: 'refused', reason: 'stale' });
    }
    expect(state.asked).toBe(0);
    // A served source past the cap is never answered; a lookup that throws is a failure.
    contents.answer = pageAnswers();
    state.served = { status: 'ready', ref: 8, text: 'x'.repeat(INSPECTOR_SOURCE_MAX_CHARS + 1), truncated: false };
    expect(await service.source(1, TOKEN, 'served')).toEqual({ status: 'refused', reason: 'failed' });
    const throwing = setup(pageAnswers(), {}, {
      served: {
        document: served.document,
        source: () => {
          throw new Error('boom');
        },
      },
    });
    expect(await throwing.service.source(1, TOKEN, 'served')).toEqual({ status: 'refused', reason: 'failed' });
    // Without the served cache: nothing fetched. Another tab: not active.
    expect(await setup(pageAnswers()).service.source(1, TOKEN, 'served')).toEqual({ status: 'unavailable', kind: 'served', reason: 'not-fetched', httpStatus: null });
    expect(await service.source(2, TOKEN, 'served')).toEqual({ status: 'refused', reason: 'not-active' });
  });

  test('copy-source-from-main', async () => {
    const written: string[] = [];
    const { state, served } = fakeServed({ status: 'ready', ref: 7, text: '<p>as served</p>', truncated: false });
    const { service, contents } = setup(pageAnswers(), {}, { clipboard: { writeText: (text) => void written.push(text) }, served });
    // Rendered: main writes the text it answered under that ref, not a fresh reading of a page that changed since.
    const shown = await service.source(1, TOKEN, 'rendered');
    if (shown.status !== 'ok') throw new Error('not ok');
    contents.answer = pageAnswers(SEARCH, { ...SOURCE, text: '<p>changed since</p>' });
    expect(await service.copySource(1, TOKEN, 'rendered', shown.ref)).toEqual({ status: 'copied', kind: 'rendered', truncated: false });
    expect(written).toEqual([SOURCE.text]);
    expect(ops(contents).at(-1)).toBe('token');
    // Another ref (an older or a made-up one), another document or tab: stale, nothing written.
    expect(await service.copySource(1, TOKEN, 'rendered', shown.ref + 1)).toEqual({ status: 'refused', reason: 'stale' });
    expect(await service.copySource(1, OTHER, 'rendered', shown.ref)).toEqual({ status: 'refused', reason: 'stale' });
    contents.answer = pageAnswers(SEARCH, SOURCE, { docToken: OTHER });
    expect(await service.copySource(1, TOKEN, 'rendered', shown.ref)).toEqual({ status: 'refused', reason: 'stale' });
    expect(await service.copySource(2, TOKEN, 'rendered', shown.ref)).toEqual({ status: 'refused', reason: 'not-active' });
    // A newer read replaces what is kept: the older ref is stale.
    contents.answer = pageAnswers();
    const newer = await service.source(1, TOKEN, 'rendered');
    expect(await service.copySource(1, TOKEN, 'rendered', shown.ref)).toEqual({ status: 'refused', reason: 'stale' });
    expect(newer.status === 'ok' && (await service.copySource(1, TOKEN, 'rendered', newer.ref)).status).toBe('copied');
    expect(written).toHaveLength(2);

    // Served: only the entry the ref names, still the tab's for its document and URL.
    expect(await service.copySource(1, TOKEN, 'served', 7)).toEqual({ status: 'copied', kind: 'served', truncated: false });
    expect(written.at(-1)).toBe('<p>as served</p>');
    expect(await service.copySource(1, TOKEN, 'served', 6)).toEqual({ status: 'refused', reason: 'stale' });
    state.served = { status: 'ready', ref: 9, text: '<p>another page</p>', truncated: false };
    expect(await service.copySource(1, TOKEN, 'served', 7)).toEqual({ status: 'refused', reason: 'stale' });
    for (const other of [{ status: 'pending' }, { status: 'unavailable', reason: 'not-html', httpStatus: 200 }] as const) {
      state.served = other;
      expect(await service.copySource(1, TOKEN, 'served', 7)).toEqual({ status: 'refused', reason: 'stale' });
    }
    state.served = { status: 'ready', ref: 7, text: '<p>as served</p>', truncated: false };
    for (const drift of [() => void (state.generation += 1), () => void (state.url = 'https://example.com/pushed')]) {
      contents.answer = (request) => (request.op === 'token' ? (drift(), { docToken: TOKEN }) : CHILDREN);
      expect(await service.copySource(1, TOKEN, 'served', 7)).toEqual({ status: 'refused', reason: 'stale' });
    }
    expect(written).toHaveLength(3);
    // A clipboard that throws, or none: failed.
    contents.answer = pageAnswers();
    const broken = setup(pageAnswers(), {}, {
      clipboard: {
        writeText: () => {
          throw new Error('no clipboard');
        },
      },
    });
    const brokenShown = await broken.service.source(1, TOKEN, 'rendered');
    expect(brokenShown.status === 'ok' && (await broken.service.copySource(1, TOKEN, 'rendered', brokenShown.ref))).toEqual({ status: 'refused', reason: 'failed' });
    const none = setup(pageAnswers());
    const noneShown = await none.service.source(1, TOKEN, 'rendered');
    expect(noneShown.status === 'ok' && (await none.service.copySource(1, TOKEN, 'rendered', noneShown.ref))).toEqual({ status: 'refused', reason: 'failed' });
  });
  test('rendered-source-dropped-on-clear-close-and-clear-browsing-data', async () => {
    const written: string[] = [];
    const { service, contents } = setup(pageAnswers(), {}, { clipboard: { writeText: (text) => void written.push(text) } });
    const read = async () => {
      const shown = await service.source(1, TOKEN, 'rendered');
      if (shown.status !== 'ok') throw new Error('not ok');
      return shown.ref;
    };
    // clear(tabId) of the tab drops it; clear of another tab does not.
    let ref = await read();
    await service.clear(2);
    expect((await service.copySource(1, TOKEN, 'rendered', ref)).status).toBe('copied');
    await service.clear(1);
    expect(await service.copySource(1, TOKEN, 'rendered', ref)).toEqual({ status: 'refused', reason: 'stale' });
    // The tab's WebContents destroyed: dropped, and the listener goes with it.
    ref = await read();
    expect(contents.listenerCount('destroyed')).toBe(1);
    contents.emit('destroyed');
    expect(contents.listenerCount('destroyed')).toBe(0);
    // (The fake is still live, so a copy reaches the kept text if there is any: there is none.)
    expect(await service.copySource(1, TOKEN, 'rendered', ref)).toEqual({ status: 'refused', reason: 'stale' });
    // Clear Browsing Data (`forget`) drops it too.
    ref = await read();
    await read();
    expect(contents.listenerCount('destroyed')).toBe(1);
    service.forget();
    expect(contents.listenerCount('destroyed')).toBe(0);
    expect(await service.copySource(1, TOKEN, 'rendered', ref + 1)).toEqual({ status: 'refused', reason: 'stale' });
    expect(written).toHaveLength(1);
  });
});
