// Spec: specs/browser-polish.spec.ts (SEARCH_ENGINES, FIND_*, CLOSED_TABS_MAX, CLOSED_TAB_HISTORY_MAX, CLEAR_HISTORY,
// contextMenuSearchLabel; Phase 11 Task 10: HISTORY_RETENTION_INTERVAL_MS, CLEAR_HISTORY_RANGE, historyClearSince), specs/browser-polish.schema.ts (FindStateSchema, BrowserState fields),
// specs/tabs.spec.ts (RESERVED_TAB_SHORTCUTS['find-in-page' | 'reopen-closed-tab'])
// Acceptance: specs/browser-polish.feature.md (Find in page, Reopen closed tab, History view, Search engines)
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { BrowserStateSchema, MAX_TABS, SEARCH_URL_TEMPLATE } from '@app/specs/browser.spec';
import {
  CLOSED_TAB_HISTORY_MAX,
  CLOSED_TABS_MAX,
  contextMenuSearchLabel,
  DEFAULT_SEARCH_ENGINE,
  findCountLabel,
  FIND_LIST_MAX,
  FIND_LOOK_AGAIN_MS,
  FIND_NO_MATCHES,
  FIND_READ_MAX,
  FIND_READ_LEAD_MS,
  FIND_READ_TIMEOUT_MS,
  FIND_RECT_TOLERANCE_PX,
  FIND_SETTLE_MS,
  FIND_WORLD_ID,
  SEARCH_ENGINE_IDS,
  SEARCH_ENGINES,
  searchEngineUrl,
  CLEAR_HISTORY_RANGE,
  clearHistoryRangeMessage,
  CONFIRM_HISTORY_RETENTION,
  confirmHistoryRetentionText,
  historyRetentionDeletes,
  HISTORY_RETENTION_INTERVAL_MS,
  historyClearSince,
  type HistoryClearRange,
  type HistoryRetention,
} from '@app/specs/browser-polish.spec';
import { FloatingStateSchema } from '@app/specs/floating-view.schema';
import { CONTEXT_MENU_SEARCH_LABEL } from '@app/specs/page-commands.spec';
import { DEFAULT_RENDER_PROFILE, type RenderProfile } from '@app/specs/render-profile.spec';
import { commit, FakeHostWindow, FakeTabContents, FakeTabView } from '../../../test/controller-fakes';
import { fakeEvent } from '../../../test/electron-fake';
import { parseSearchPrefix, resolveAddressInput } from '../address';
import { contextMenuTemplate, type ContextMenuParamsInput } from '../context-menu';
import { createBrowserController, type BrowserController, type HostWindow, type TabView } from '../controller';
import { createClosedTabStack, keptHistory, type ClosedTab } from '../history-closed-tabs';
import { createHistoryService, createSearchEngineSetting } from '../history-service';
import type { FloatingHostView } from '../floating-view';
import type { ProfileDebugger } from '../render-profile-debugger';
import { createRenderProfilePins } from '../render-profile-pins';
import { createTab } from '../tab-model';

const PHONE: RenderProfile = { ...DEFAULT_RENDER_PROFILE, device: 'phone', userAgent: 'mobile' };

/** A tab's WebContents with the find and navigation-history APIs Electron has. */
class PolishContents extends FakeTabContents {
  private requests = 0;
  entries: { url: string; title: string }[] = [];
  activeIndex = 0;
  findInPage = vi.fn((_text: string, _options?: { forward?: boolean; findNext?: boolean; matchCase?: boolean }) => ++this.requests);
  stopFindInPage = vi.fn();
  restore = vi.fn(async (_options: { entries: { url: string; title: string }[]; index?: number }) => {});
  constructor() {
    super();
    Object.assign(this.navigationHistory, { getAllEntries: () => this.entries, getActiveIndex: () => this.activeIndex, restore: this.restore });
  }
  /** Reports a `found-in-page` answer for the latest request (or `requestId`). */
  found(matches: number, active: number, requestId = this.requests) {
    this.emit('found-in-page', fakeEvent(), { requestId, matches, activeMatchOrdinal: active, finalUpdate: true });
  }
}
class PolishView extends FakeTabView {
  override readonly contents = new PolishContents();
}

class FakeDebugger implements ProfileDebugger {
  constructor(readonly detached: (reason: string) => void) {}
  send = vi.fn(async () => {});
  sendTopLevel = vi.fn(async () => {});
  detach = vi.fn();
  isAttached = () => true;
  dispose = vi.fn();
}

let views: PolishView[];
let win: FakeHostWindow;
let floatView: FakeTabView | null;
let controller: BrowserController;
let engine: (typeof SEARCH_ENGINE_IDS)[number];

beforeEach(() => {
  views = [];
  win = new FakeHostWindow();
  engine = DEFAULT_SEARCH_ENGINE;
  controller = createBrowserController({
    createView: () => {
      const created = new PolishView();
      views.push(created);
      return created as unknown as TabView;
    },
    floatingView: { create: () => (floatView = new FakeTabView()) as unknown as FloatingHostView, load: async () => {}, register: () => () => {} },
    platform: 'linux',
    searchEngine: () => engine,
    renderProfiles: { pins: createRenderProfilePins({ save: () => {}, remove: () => {} }), chromeVersion: '140.0.0.0', debuggerFor: (_c, detached) => new FakeDebugger(detached) },
  });
  controller.attach(win as unknown as HostWindow);
  controller.setPageBounds({ x: 0, y: 90, width: 1000, height: 700 });
});

const key = (name: string, mods: { control?: boolean; shift?: boolean; meta?: boolean; alt?: boolean } = {}, type = 'keyDown') => ({
  type,
  key: name,
  code: `Key${name.toUpperCase()}`,
  control: false,
  meta: false,
  shift: false,
  alt: false,
  ...mods,
});
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const state = () => controller.getState();
const findOf = () => controller.floating.getState().find;
const activeId = () => state().activeTabId!;

/** The active tab showing `url`, committed. */
function open(url: string, title = 'Page'): PolishContents {
  controller.navigate(url);
  const contents = views.at(-1)!.contents;
  contents.emit('did-start-navigation', fakeEvent({ url, isMainFrame: true, isSameDocument: false }));
  commit(contents, url, title);
  return contents;
}
/** Presses a key in `target`'s `before-input-event`; answers whether it was consumed. */
function press(target: PolishContents | 'chrome', input: ReturnType<typeof key>): boolean {
  const event = fakeEvent();
  const emitter = target === 'chrome' ? win.webContents : target;
  emitter.emit('before-input-event', event, input);
  return event.defaultPrevented;
}

describe('search engines', () => {
  test('engine-table-is-https-only', () => {
    expect(SEARCH_ENGINES.map((e) => e.id)).toEqual(['google', 'bing', 'duckduckgo']);
    expect(DEFAULT_SEARCH_ENGINE).toBe('google');
    expect(new Set(SEARCH_ENGINES.map((e) => e.prefix)).size).toBe(SEARCH_ENGINES.length);
    for (const e of SEARCH_ENGINES) {
      expect(e.prefix).toMatch(/^[a-z]$/);
      expect(e.template.split('{q}')).toHaveLength(2);
      const url = new URL(e.template.replace('{q}', 'x'));
      expect(url.protocol).toBe('https:');
      expect(url.port).toBe('');
      expect(url.username + url.password + url.hash).toBe('');
      // `{q}` is only ever in the query string.
      expect(e.template.indexOf('{q}')).toBeGreaterThan(e.template.indexOf('?'));
    }
    // The old single template is the default engine's.
    expect(SEARCH_URL_TEMPLATE).toBe(SEARCH_ENGINES[0].template);
  });

  test('engine-url-encodes-query', () => {
    for (const id of SEARCH_ENGINE_IDS) {
      const url = new URL(searchEngineUrl(id, 'a&b=c #d/évil?.com'));
      expect(url.host).toBe(new URL(SEARCH_ENGINES.find((e) => e.id === id)!.template.replace('{q}', '')).host);
      expect(url.searchParams.get('q')).toBe('a&b=c #d/évil?.com');
      expect(url.hash).toBe('');
    }
  });

  test('prefix-picks-engine', () => {
    expect(parseSearchPrefix('d test')).toEqual({ engine: 'duckduckgo', query: 'test' });
    expect(parseSearchPrefix('  b   two words ')).toEqual({ engine: 'bing', query: 'two words' });
    expect(parseSearchPrefix('g example.com')).toEqual({ engine: 'google', query: 'example.com' });
    for (const none of ['d', 'd ', 'dtest', 'D test', 'x test', 'dd test', '']) expect(parseSearchPrefix(none), none).toBeNull();
    expect(resolveAddressInput('d test')).toEqual({ kind: 'search', url: 'https://duckduckgo.com/?q=test' });
    expect(resolveAddressInput('b example.com')).toEqual({ kind: 'search', url: 'https://www.bing.com/search?q=example.com' });
    // The chosen engine for everything else; URLs are still URLs.
    expect(resolveAddressInput('green tea', 'bing')).toEqual({ kind: 'search', url: 'https://www.bing.com/search?q=green%20tea' });
    expect(resolveAddressInput('example.com', 'duckduckgo')).toEqual({ kind: 'url', url: 'https://example.com/' });
    expect(resolveAddressInput('x test', 'duckduckgo')).toEqual({ kind: 'search', url: 'https://duckduckgo.com/?q=x%20test' });
  });

  test('prefix-never-navigates', () => {
    for (const input of ['javascript:alert(1)', 'd javascript:alert(1)', 'g file:///etc/passwd', 'b data:text/html,<b>x</b>', 'app://app/', 'd app://app/', 'chrome://settings', 'd about:blank']) {
      for (const id of SEARCH_ENGINE_IDS) {
        const resolved = resolveAddressInput(input, id)!;
        expect(resolved.kind, input).toBe('search');
        const url = new URL(resolved.url);
        expect(url.protocol).toBe('https:');
        expect(SEARCH_ENGINES.map((e) => new URL(e.template.replace('{q}', '')).host)).toContain(url.host);
      }
    }
    // The controller searches with the engine in use.
    engine = 'duckduckgo';
    controller.navigate('javascript:alert(1)');
    expect(views[0]!.contents.loadURL).toHaveBeenLastCalledWith(`https://duckduckgo.com/?q=${encodeURIComponent('javascript:alert(1)')}`);
    expect(state().searchEngine).toBe('duckduckgo');
  });

  // A lone surrogate (a page selection, typed or pasted text) would make `encodeURIComponent` throw:
  // it becomes U+FFFD first (`browser-polish.feature.md`, Search engines).
  test('search-url-tolerates-lone-surrogates', () => {
    for (const id of SEARCH_ENGINE_IDS) {
      expect(new URL(searchEngineUrl(id, 'a\uD800b')).searchParams.get('q')).toBe('a\uFFFDb');
      expect(new URL(searchEngineUrl(id, '\uDC00')).searchParams.get('q')).toBe('\uFFFD');
    }
    expect(resolveAddressInput('d a\uD800b')).toEqual({ kind: 'search', url: 'https://duckduckgo.com/?q=a%EF%BF%BDb' });
    expect(resolveAddressInput('a\uD800 b', 'bing')).toEqual({ kind: 'search', url: 'https://www.bing.com/search?q=a%EF%BF%BD%20b' });
    // A well-formed pair is kept as it is.
    expect(new URL(searchEngineUrl('google', 'tea \u{1F375}')).searchParams.get('q')).toBe('tea \u{1F375}');
    // The context menu's search item, from a selection with a lone surrogate.
    const openInNewTab = vi.fn();
    const commands = { back: vi.fn(), forward: vi.fn(), reload: vi.fn(), openInNewTab, copyText: vi.fn(), edit: vi.fn() };
    const params: ContextMenuParamsInput = {
      linkURL: '',
      srcURL: '',
      mediaType: 'none',
      isEditable: false,
      selectionText: 'a\uD800b',
      editFlags: { canCut: false, canCopy: true, canPaste: false, canSelectAll: true, canUndo: false, canRedo: false, canDelete: false, canEditRichly: false },
    };
    for (const id of SEARCH_ENGINE_IDS) {
      const item = contextMenuTemplate(params, { canGoBack: false, canGoForward: false }, commands, id).find((i) => i.id === 'context-search')!;
      expect(item.label).toContain('a\uFFFDb');
      item.click!(undefined as never, undefined as never, undefined as never);
      expect(openInNewTab).toHaveBeenLastCalledWith(searchEngineUrl(id, 'a\uFFFDb'));
    }
  });

  test('context-menu-uses-engine', () => {
    expect(contextMenuSearchLabel('google')).toBe(CONTEXT_MENU_SEARCH_LABEL);
    const params: ContextMenuParamsInput = {
      linkURL: '',
      srcURL: '',
      mediaType: 'none',
      isEditable: false,
      selectionText: 'tea',
      editFlags: { canCut: false, canCopy: true, canPaste: false, canSelectAll: true, canUndo: false, canRedo: false, canDelete: false, canEditRichly: false },
    };
    const openInNewTab = vi.fn();
    const commands = { back: vi.fn(), forward: vi.fn(), reload: vi.fn(), openInNewTab, copyText: vi.fn(), edit: vi.fn() };
    const item = contextMenuTemplate(params, { canGoBack: false, canGoForward: false }, commands, 'duckduckgo').find((i) => i.id === 'context-search')!;
    expect(item.label).toBe('Search DuckDuckGo for “tea”');
    item.click!(undefined as never, undefined as never, undefined as never);
    expect(openInNewTab).toHaveBeenCalledWith('https://duckduckgo.com/?q=tea');
  });

  test('settings-service-uses-choice', async () => {
    let stored: string = 'bing';
    const changed = vi.fn();
    const store = { searchEngine: vi.fn(async () => stored as never), setSearchEngine: vi.fn(async (id: string) => ((stored = id), true)) };
    const setting = createSearchEngineSetting({ store, changed });
    expect(setting.searchEngine()).toBe(DEFAULT_SEARCH_ENGINE);
    await setting.load();
    expect(setting.searchEngine()).toBe('bing');
    expect(await setting.setSearchEngine('duckduckgo')).toBe(true);
    expect(setting.searchEngine()).toBe('duckduckgo');
    expect(changed).toHaveBeenCalledOnce();
    expect(await setting.setSearchEngine('evil' as never)).toBe(false);
    store.setSearchEngine.mockRejectedValueOnce(new Error('disk full'));
    expect(await setting.setSearchEngine('google')).toBe(false);
    expect(setting.searchEngine()).toBe('duckduckgo');
  });
});

describe('find in page', () => {
  test('find-count-label', () => {
    expect(findCountLabel({ text: '', matches: 0, active: 0 })).toBe('');
    expect(findCountLabel({ text: 'tea', matches: 0, active: 0 })).toBe(FIND_NO_MATCHES);
    expect(findCountLabel({ text: 'tea', matches: 3, active: 1 })).toBe('1 of 3');
  });

  test('find-shortcut-opens-bar', () => {
    // An empty tab: consumed, but no bar.
    expect(press('chrome', key('f', { control: true }))).toBe(true);
    expect(findOf()).toBeNull();
    const page = open('https://a.example/');
    // From the page itself (a page can't block it): consumed before the page sees it.
    expect(press(page, key('f', { control: true }))).toBe(true);
    expect(press(page, key('f', { control: true }, 'keyUp'))).toBe(true);
    const find = findOf()!;
    expect(find).toMatchObject({ tabId: activeId(), text: '', matches: 0, active: 0, matchCase: false });
    // The chrome is not told the text (or that there is one): only what is on screen.
    expect(state()).not.toHaveProperty('find');
    expect(BrowserStateSchema.parse(state())).toEqual(state());
    expect(FloatingStateSchema.parse(controller.floating.getState())).toEqual(controller.floating.getState());
    // Again: the bar is asked to take focus once more.
    press(page, key('f', { control: true }));
    expect(findOf()!.focusSeq).toBeGreaterThan(find.focusSeq);
    // Mod+Shift+F, Alt+Mod+F, Meta+F on Linux: not ours.
    expect(press(page, key('f', { control: true, alt: true }))).toBe(false);
    expect(press(page, key('f', { meta: true }))).toBe(false);
  });

  test('find-search-runs-find-in-page', async () => {
    const page = open('https://a.example/');
    const id = activeId();
    expect(controller.floating.search(id, 'tea', false)).toBe(false);
    controller.find.open();
    expect(controller.floating.search(id, 'tea', false)).toBe(true);
    await settle();
    expect(page.findInPage).toHaveBeenLastCalledWith('tea', { findNext: true, forward: true, matchCase: false });
    page.found(3, 1);
    expect(findOf()).toMatchObject({ text: 'tea', matches: 3, active: 1 });
    expect(findCountLabel(findOf()!)).toBe('1 of 3');
    controller.floating.search(id, 'Tea', true);
    await settle();
    expect(page.findInPage).toHaveBeenLastCalledWith('Tea', { findNext: true, forward: true, matchCase: true });
    // Empty text stops the find (findInPage refuses empty text).
    const calls = page.findInPage.mock.calls.length;
    controller.floating.search(id, '', false);
    await settle();
    expect(page.findInPage.mock.calls.length).toBe(calls);
    expect(page.stopFindInPage).toHaveBeenLastCalledWith('clearSelection');
    expect(findOf()).toMatchObject({ text: '', matches: 0 });
    // Unknown tab ids: no-ops.
    expect(controller.floating.search(999, 'x', false)).toBe(false);
  });

  test('find-results-follow-latest-request', async () => {
    const page = open('https://a.example/');
    const id = activeId();
    controller.find.open();
    controller.floating.search(id, 'te', false);
    await settle();
    const old = page.findInPage.mock.results.at(-1)!.value as number;
    controller.floating.search(id, 'tea', false);
    // A late answer for the older request is ignored.
    page.found(9, 2, old);
    expect(findOf()).toMatchObject({ matches: 0, active: 0 });
    await settle();
    page.found(9, 2, old);
    expect(findOf()).toMatchObject({ matches: 0, active: 0 });
    page.found(3, 1);
    expect(findOf()).toMatchObject({ matches: 3, active: 1 });
    // "Unchanged" (-1) keeps what was known.
    page.emit('found-in-page', fakeEvent(), { requestId: page.findInPage.mock.results.at(-1)!.value, matches: -1, activeMatchOrdinal: 2, finalUpdate: true });
    expect(findOf()).toMatchObject({ matches: 3, active: 2 });
  });

  test('find-step-shortcut-only-while-open', async () => {
    const page = open('https://a.example/');
    // Closed bar: a page keeps Ctrl+G.
    expect(press(page, key('g', { control: true }))).toBe(false);
    controller.find.open();
    controller.floating.search(activeId(), 'tea', false);
    await settle();
    page.found(3, 1);
    expect(press(page, key('g', { control: true }))).toBe(true);
    await settle();
    expect(page.findInPage).toHaveBeenLastCalledWith('tea', { findNext: false, forward: true, matchCase: false });
    expect(press('chrome', key('g', { control: true, shift: true }))).toBe(true);
    await settle();
    expect(page.findInPage).toHaveBeenLastCalledWith('tea', { findNext: false, forward: false, matchCase: false });
    // The count stays until the answer.
    expect(findOf()).toMatchObject({ matches: 3, active: 1 });
    page.found(3, 3);
    expect(findOf()).toMatchObject({ active: 3 });
    expect(controller.stepFind(true)).toBe(true);
    expect(controller.floating.step(999, true)).toBe(false);
  });

  test('find-close-clears-selection', async () => {
    const page = open('https://a.example/');
    const id = activeId();
    expect(controller.floating.closeFind(id)).toBe(false);
    controller.find.open();
    controller.floating.search(id, 'tea', false);
    await settle();
    expect(controller.floating.closeFind(id)).toBe(true);
    expect(page.stopFindInPage).toHaveBeenLastCalledWith('clearSelection');
    expect(findOf()).toBeNull();
    // Reopened: the text is kept and found again.
    controller.find.open();
    expect(findOf()).toMatchObject({ text: 'tea' });
    await settle();
    expect(page.findInPage).toHaveBeenLastCalledWith('tea', { findNext: true, forward: true, matchCase: false });
  });

  test('find-is-per-tab', () => {
    open('https://a.example/');
    const first = activeId();
    controller.find.open();
    controller.floating.search(first, 'tea', true);
    controller.newTab();
    open('https://b.example/');
    expect(findOf()).toBeNull();
    controller.activateTab(first);
    expect(findOf()).toMatchObject({ tabId: first, text: 'tea', matchCase: true });
  });

  test('find-closes-on-navigation', () => {
    const page = open('https://a.example/');
    controller.find.open();
    controller.floating.search(activeId(), 'tea', false);
    // An in-page (SPA) navigation keeps it.
    page.url = 'https://a.example/#b';
    page.emit('did-navigate-in-page', fakeEvent(), page.url, true);
    expect(findOf()).not.toBeNull();
    // A new document closes it.
    commit(page, 'https://a.example/next', 'Next');
    expect(findOf()).toBeNull();
  });
});

describe('reopen closed tab', () => {
  test('closed-tab-stack-caps-and-clears', () => {
    const stack = createClosedTabStack();
    const entry = (i: number): ClosedTab => ({ index: 0, url: `https://t${i}.example/`, title: '', entries: [], activeIndex: 0, profileOf: createTab(i + 1) });
    for (let i = 0; i < CLOSED_TABS_MAX + 5; i++) stack.push(entry(i));
    expect(stack.size()).toBe(CLOSED_TABS_MAX);
    expect(stack.peek()!.url).toBe(`https://t${CLOSED_TABS_MAX + 4}.example/`);
    expect(stack.pop()!.url).toBe(`https://t${CLOSED_TABS_MAX + 4}.example/`);
    expect(stack.clear()).toBe(true);
    expect(stack.clear()).toBe(false);
    expect(stack.pop()).toBeUndefined();

    // In the controller: only tabs that showed a page; the count is in the state; forgetting empties it.
    controller.newTab();
    controller.closeTab(activeId());
    expect(state().closedTabCount).toBe(0);
    open('https://a.example/');
    controller.newTab();
    open('https://b.example/');
    controller.closeTab(activeId());
    expect(state().closedTabCount).toBe(1);
    controller.forgetClosedTabs();
    expect(state().closedTabCount).toBe(0);
    expect(controller.reopenClosedTab()).toBeNull();
  });

  test('keeps-a-window-of-history', () => {
    const contents = new PolishContents();
    contents.entries = Array.from({ length: CLOSED_TAB_HISTORY_MAX + 30 }, (_, i) => ({ url: i === 3 ? 'chrome://x' : `https://user:pw@h.example/${i}`, title: `T${i}` }));
    contents.activeIndex = 70;
    const kept = keptHistory(contents as unknown as TabView['webContents'])!;
    expect(kept.entries).toHaveLength(CLOSED_TAB_HISTORY_MAX);
    expect(kept.entries[kept.activeIndex]).toEqual({ url: 'https://h.example/70', title: 'T70' });
    // Userinfo and non-web entries never kept.
    expect(kept.entries.every((e) => e.url.startsWith('https://h.example/'))).toBe(true);
    contents.activeIndex = 3;
    expect(keptHistory(contents as unknown as TabView['webContents'])).toBeNull();
  });

  test('reopen-restores-url-history-and-profile', async () => {
    open('https://a.example/');
    controller.newTab();
    const page = open('https://b.example/2', 'B two');
    const closedId = activeId();
    page.entries = [
      { url: 'https://b.example/1', title: 'B one' },
      { url: 'https://b.example/2', title: 'B two' },
      { url: 'https://b.example/3', title: 'B three' },
    ];
    page.activeIndex = 1;
    expect(controller.setRenderProfile(closedId, PHONE, false)).toBe(true);
    controller.activateTab(state().tabs[0]!.id);
    controller.closeTab(closedId);
    expect(state().tabs).toHaveLength(1);
    // Mod+Shift+T from the chrome (a held key reopens one tab).
    expect(press('chrome', { ...key('t', { control: true, shift: true }), key: 'T' })).toBe(true);
    expect(press('chrome', { ...key('t', { control: true, shift: true }), key: 'T', isAutoRepeat: true } as never)).toBe(true);
    await settle();
    const tabs = state().tabs;
    expect(tabs).toHaveLength(2);
    const reopened = tabs[1]!;
    expect(state().activeTabId).toBe(reopened.id);
    // Shown as what it was while it loads.
    expect(reopened).toMatchObject({ url: 'https://b.example/2', title: 'B two' });
    const contents = views.at(-1)!.contents;
    expect(contents.restore).toHaveBeenCalledWith({ entries: page.entries, index: 1 });
    expect(contents.loadURL).not.toHaveBeenCalled();
    // Its own render profile, in effect before the first request.
    expect(reopened.renderProfile).toMatchObject({ profile: PHONE, source: 'tab' });
    expect(state().closedTabCount).toBe(0);
  });

  test('reopen-after-page-close', () => {
    const page = open('https://a.example/', 'A');
    controller.newTab();
    // The page closed itself: its WebContents (and history) are gone; its URL is kept.
    page.entries = [{ url: 'https://a.example/', title: 'A' }];
    controller.activateTab(state().tabs[0]!.id);
    page.destroy();
    expect(state().closedTabCount).toBe(1);
    expect(controller.reopenClosedTab()).not.toBeNull();
    const contents = views.at(-1)!.contents;
    expect(contents.loadURL).toHaveBeenCalledWith('https://a.example/');
    expect(contents.restore).not.toHaveBeenCalled();
  });

  test('reopen-respects-tab-limit', () => {
    open('https://a.example/');
    controller.newTab();
    open('https://b.example/');
    controller.closeTab(activeId());
    for (let i = state().tabs.length; i < MAX_TABS; i++) controller.newTab();
    expect(controller.reopenClosedTab()).toBeNull();
    expect(state().notice?.kind).toBe('tab-limit');
    expect(state().closedTabCount).toBe(1);
  });
});

describe('history view', () => {
  test('history-menu-and-palette', () => {
    const before = state().historyViewSeq!;
    controller.showHistory();
    expect(state().historyViewSeq).toBe(before + 1);
    expect(win.webContents.focus).toHaveBeenCalled();
    // Mod+Y is not reserved (a page's text field keeps Ctrl+Y).
    const page = open('https://a.example/');
    expect(press(page, key('y', { control: true }))).toBe(false);
  });

  test('history-clear-all-confirms', async () => {
    const writer = { flush: vi.fn(async () => {}), deleteVisit: vi.fn(async () => true), clearHistory: vi.fn(async () => {}) };
    const tabs = { reopenClosedTab: vi.fn(() => null), showHistory: vi.fn(), forgetClosedTabs: vi.fn() };
    let answer = false;
    const confirmClearAll = vi.fn(async () => answer);
    const history = { list: vi.fn(async () => ({ visits: [], next: null })), jumpBackIn: vi.fn(async () => ({ mostVisited: [], recent: [] })) };
    const service = createHistoryService({ history, writer, tabs, confirmClearAll });
    // Cancelled: nothing cleared.
    expect(await service.clearAll()).toBe(false);
    expect(writer.clearHistory).not.toHaveBeenCalled();
    expect(tabs.forgetClosedTabs).not.toHaveBeenCalled();
    // Confirmed: visits and the closed-tab stack; two requests at once ask once.
    answer = true;
    const [a, b] = await Promise.all([service.clearAll(), service.clearAll()]);
    expect([a, b]).toEqual([true, true]);
    expect(confirmClearAll).toHaveBeenCalledTimes(2);
    expect(writer.clearHistory).toHaveBeenCalledOnce();
    expect(tabs.forgetClosedTabs).toHaveBeenCalledOnce();
    // Reads flush pending visits first; failures answer empty, never reject.
    await service.list('', null);
    expect(writer.flush).toHaveBeenCalled();
    history.list.mockRejectedValueOnce(new Error('closed'));
    expect(await service.list('x', null)).toEqual({ visits: [], next: null, unread: true });
    // Without a confirmation, nothing is ever cleared.
    expect(await createHistoryService({ history, writer, tabs }).clearAll()).toBe(false);
  });

  // Phase 11 Task 10 (Decision 13): the retention settings, applied at start and daily (no real time).
  test('retention-applied-at-start-and-daily', async () => {
    const DAY = 24 * 60 * 60 * 1_000;
    let now = 400 * DAY;
    let stored = { retention: '30d' as HistoryRetention, keepProjectPages: true };
    const settings = {
      historySettings: vi.fn(async () => stored),
      setHistorySettings: vi.fn(async (next: typeof stored) => {
        stored = next;
        return true;
      }),
    };
    const order: string[] = [];
    const writer = { flush: vi.fn(async () => void order.push('flush')), deleteVisit: vi.fn(async () => true), clearHistory: vi.fn(async () => {}) };
    const tabs = { reopenClosedTab: vi.fn(() => null), showHistory: vi.fn(), forgetClosedTabs: vi.fn() };
    const history = {
      list: vi.fn(async () => ({ visits: [], next: null })),
      jumpBackIn: vi.fn(async () => ({ mostVisited: [], recent: [] })),
      prune: vi.fn(async (_before: number, _keep: boolean) => (order.push('prune'), 0)),
      clearSince: vi.fn(async () => 0),
    };
    // The scheduler is the test's: it records the run and its period.
    let daily: (() => void) | null = null;
    const stop = vi.fn();
    const every = vi.fn((run: () => void, ms: number) => {
      daily = run;
      expect(ms).toBe(HISTORY_RETENTION_INTERVAL_MS);
      return stop;
    });
    const confirmRetention = vi.fn(async () => true);
    const service = createHistoryService({ history, writer, tabs, settings, every, now: () => now, confirmRetention });
    // At start: with the stored settings, after pending visits are written.
    await service.started;
    expect(history.prune).toHaveBeenCalledExactlyOnceWith(now - 30 * DAY, true);
    expect(order).toEqual(['flush', 'prune']);
    expect(every).toHaveBeenCalledOnce();
    // A day later: again, from the new time.
    now += DAY;
    daily!();
    await vi.waitFor(() => expect(history.prune).toHaveBeenCalledTimes(2));
    expect(history.prune).toHaveBeenLastCalledWith(now - 30 * DAY, true);
    // A change is stored and applied at once.
    expect(await service.setRetention({ retention: '7d', keepProjectPages: false })).toBe('stored');
    expect(settings.setHistorySettings).toHaveBeenCalledWith({ retention: '7d', keepProjectPages: false }, now);
    await vi.waitFor(() => expect(history.prune).toHaveBeenCalledTimes(3));
    expect(history.prune).toHaveBeenLastCalledWith(now - 7 * DAY, false);
    expect(await service.retention()).toEqual({ retention: '7d', keepProjectPages: false });
    // `forever` never prunes; nor does an unknown value, which is refused before it is stored.
    expect(await service.setRetention({ retention: 'forever', keepProjectPages: true })).toBe('stored');
    await service.applyRetention();
    daily!();
    await service.applyRetention();
    expect(history.prune).toHaveBeenCalledTimes(3);
    expect(await service.setRetention({ retention: '1d' as never, keepProjectPages: true })).toBe('failed');
    // A failed read or prune never rejects (the defaults; logged).
    const log = vi.fn();
    settings.historySettings.mockRejectedValueOnce(new Error('closed'));
    stored = { retention: '90d', keepProjectPages: true };
    const failing = createHistoryService({ history, writer, tabs, settings, every, now: () => now, log });
    await failing.started;
    expect(log).toHaveBeenCalledWith(expect.stringContaining('settings read failed'));
    history.prune.mockRejectedValueOnce(new Error('disk'));
    await expect(failing.applyRetention()).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('prune failed'));
    service.stop();
    expect(stop).toHaveBeenCalledOnce();
    // Without settings: no schedule, no prune, the defaults answered, nothing stored.
    const bare = createHistoryService({ history: { list: history.list, jumpBackIn: history.jumpBackIn }, writer, tabs, every });
    await bare.started;
    expect(every).toHaveBeenCalledTimes(2);
    expect(await bare.retention()).toEqual({ retention: 'forever', keepProjectPages: true });
    expect(await bare.setRetention({ retention: '7d', keepProjectPages: true })).toBe('failed');
  });

  test('clear-range-confirms-in-main', async () => {
    const now = 1_000_000_000;
    const order: string[] = [];
    const writer = { flush: vi.fn(async () => void order.push('flush')), deleteVisit: vi.fn(async () => true), clearHistory: vi.fn(async () => {}) };
    const tabs = { reopenClosedTab: vi.fn(() => null), showHistory: vi.fn(), forgetClosedTabs: vi.fn(() => void order.push('forget')) };
    const history = {
      list: vi.fn(async () => ({ visits: [], next: null })),
      jumpBackIn: vi.fn(async () => ({ mostVisited: [], recent: [] })),
      clearSince: vi.fn(async (_since: number) => (order.push('clear'), 2)),
    };
    let answer = false;
    const confirmClearRange = vi.fn(async (_range: HistoryClearRange) => answer);
    const service = createHistoryService({ history, writer, tabs, confirmClearRange, now: () => now });
    // Cancelled: nothing cleared, nothing forgotten.
    expect(await service.clearRange('hour')).toBe(false);
    expect(confirmClearRange).toHaveBeenCalledWith('hour');
    expect(history.clearSince).not.toHaveBeenCalled();
    expect(tabs.forgetClosedTabs).not.toHaveBeenCalled();
    // Confirmed: pending visits written, the range cleared, then the closed-tab stack forgotten; two requests (same range) ask once.
    answer = true;
    const [a, b] = await Promise.all([service.clearRange('day'), service.clearRange('day')]);
    expect([a, b]).toEqual([true, true]);
    expect(confirmClearRange).toHaveBeenCalledTimes(2);
    expect(history.clearSince).toHaveBeenCalledExactlyOnceWith(historyClearSince('day', now));
    expect(order).toEqual(['flush', 'clear', 'forget']);
    expect(writer.clearHistory).not.toHaveBeenCalled();
    // A failure answers false, never rejects; without a confirmation nothing is ever cleared.
    history.clearSince.mockRejectedValueOnce(new Error('disk'));
    expect(await service.clearRange('week')).toBe(false);
    expect(await createHistoryService({ history, writer, tabs }).clearRange('hour')).toBe(false);
    expect(history.clearSince).toHaveBeenCalledTimes(2);
    // The question names the range and states that history keeps one entry per page; Cancel is the default.
    expect(clearHistoryRangeMessage('hour')).toBe('Clear history from the last hour?');
    expect(clearHistoryRangeMessage('month')).toBe('Clear history from the last month?');
    expect(CLEAR_HISTORY_RANGE.dialog.detail).toContain('one entry per page');
    expect(CLEAR_HISTORY_RANGE.dialog.defaultId).toBe(CLEAR_HISTORY_RANGE.dialog.cancelId);
    expect(CLEAR_HISTORY_RANGE.dialog.buttons[CLEAR_HISTORY_RANGE.confirmIndex]).toBe('Clear History');
  });

  test('clear-range-other-range-while-clearing-refused', async () => {
    // Council round 1: a request for the same range while one runs shares its answer; a request for
    // another range answers `false` at once (it was never asked or cleared), never the first's answer.
    const writer = { flush: vi.fn(async () => {}), deleteVisit: vi.fn(async () => true), clearHistory: vi.fn(async () => {}) };
    const tabs = { reopenClosedTab: vi.fn(() => null), showHistory: vi.fn(), forgetClosedTabs: vi.fn() };
    const history = {
      list: vi.fn(async () => ({ visits: [], next: null })),
      jumpBackIn: vi.fn(async () => ({ mostVisited: [], recent: [] })),
      clearSince: vi.fn(async (_since: number) => 1),
    };
    let release: (answer: boolean) => void = () => {};
    const confirmClearRange = vi.fn((_range: HistoryClearRange) => new Promise<boolean>((resolve) => (release = resolve)));
    const service = createHistoryService({ history, writer, tabs, confirmClearRange, now: () => 1_000_000_000 });
    const first = service.clearRange('day');
    const same = service.clearRange('day');
    const other = service.clearRange('month');
    release(true);
    expect(await other).toBe(false);
    expect(await Promise.all([first, same])).toEqual([true, true]);
    expect(confirmClearRange).toHaveBeenCalledExactlyOnceWith('day');
    expect(history.clearSince).toHaveBeenCalledExactlyOnceWith(historyClearSince('day', 1_000_000_000));
    // Once it is done, another range asks on its own.
    const later = service.clearRange('month');
    release(true);
    expect(await later).toBe(true);
    expect(confirmClearRange).toHaveBeenLastCalledWith('month');
  });

  test('clear-range-failure-keeps-closed-tabs', async () => {
    // Council round 1: the closed-tab stack is forgotten only once the visits are deleted, so a
    // failed clear (answered `false`) leaves Reopen Closed Tab as it was.
    const writer = { flush: vi.fn(async () => {}), deleteVisit: vi.fn(async () => true), clearHistory: vi.fn(async () => {}) };
    const tabs = { reopenClosedTab: vi.fn(() => null), showHistory: vi.fn(), forgetClosedTabs: vi.fn() };
    const history = {
      list: vi.fn(async () => ({ visits: [], next: null })),
      jumpBackIn: vi.fn(async () => ({ mostVisited: [], recent: [] })),
      clearSince: vi.fn(async (_since: number): Promise<number> => {
        throw new Error('disk');
      }),
    };
    const service = createHistoryService({ history, writer, tabs, confirmClearRange: async () => true, now: () => 1_000_000_000, log: () => {} });
    expect(await service.clearRange('day')).toBe(false);
    expect(history.clearSince).toHaveBeenCalledOnce();
    expect(tabs.forgetClosedTabs).not.toHaveBeenCalled();
    // A clear that succeeds afterwards forgets them.
    history.clearSince.mockResolvedValueOnce(1);
    expect(await service.clearRange('day')).toBe(true);
    expect(tabs.forgetClosedTabs).toHaveBeenCalledOnce();
  });

  /** A service on fake settings starting at `stored`, with main's confirmation answering `answer`. */
  function retentionService(stored: { retention: HistoryRetention; keepProjectPages: boolean }, answer: boolean) {
    let current = { ...stored };
    const settings = {
      historySettings: vi.fn(async () => ({ ...current })),
      setHistorySettings: vi.fn(async (next: typeof current) => ((current = { ...next }), true)),
    };
    const writer = { flush: vi.fn(async () => {}), deleteVisit: vi.fn(async () => true), clearHistory: vi.fn(async () => {}) };
    const tabs = { reopenClosedTab: vi.fn(() => null), showHistory: vi.fn(), forgetClosedTabs: vi.fn() };
    const history = {
      list: vi.fn(async () => ({ visits: [], next: null })),
      jumpBackIn: vi.fn(async () => ({ mostVisited: [], recent: [] })),
      prune: vi.fn(async () => 0),
      clearSince: vi.fn(async () => 0),
    };
    const confirmRetention = vi.fn(async (_stored: typeof current, _next: typeof current) => answer);
    const service = createHistoryService({ history, writer, tabs, settings, confirmRetention, every: () => () => {}, now: () => 400 * 24 * 60 * 60 * 1_000 });
    return { service, settings, history, confirmRetention, current: () => current };
  }

  test('set-retention-shorter-confirms-in-main', async () => {
    // Which changes delete visits.
    expect(historyRetentionDeletes({ retention: 'forever', keepProjectPages: true }, { retention: '90d', keepProjectPages: true })).toBe(true);
    expect(historyRetentionDeletes({ retention: '30d', keepProjectPages: true }, { retention: '7d', keepProjectPages: true })).toBe(true);
    expect(historyRetentionDeletes({ retention: '7d', keepProjectPages: true }, { retention: '30d', keepProjectPages: true })).toBe(false);
    expect(historyRetentionDeletes({ retention: '30d', keepProjectPages: true }, { retention: '30d', keepProjectPages: false })).toBe(true);
    expect(historyRetentionDeletes({ retention: 'forever', keepProjectPages: true }, { retention: 'forever', keepProjectPages: false })).toBe(false);
    expect(historyRetentionDeletes({ retention: '30d', keepProjectPages: false }, { retention: '30d', keepProjectPages: true })).toBe(false);
    expect(historyRetentionDeletes({ retention: '30d', keepProjectPages: false }, { retention: 'forever', keepProjectPages: false })).toBe(false);

    // Shorter: main asks (with the stored and new settings), then stores and prunes.
    const shorter = retentionService({ retention: '90d', keepProjectPages: true }, true);
    await shorter.service.started;
    expect(shorter.history.prune).toHaveBeenCalledTimes(1);
    expect(await shorter.service.setRetention({ retention: '7d', keepProjectPages: true })).toBe('stored');
    expect(shorter.confirmRetention).toHaveBeenCalledExactlyOnceWith({ retention: '90d', keepProjectPages: true }, { retention: '7d', keepProjectPages: true });
    expect(shorter.current()).toEqual({ retention: '7d', keepProjectPages: true });
    await vi.waitFor(() => expect(shorter.history.prune).toHaveBeenCalledTimes(2));
    // Keep-project-pages off with a retention set: asks too.
    expect(await shorter.service.setRetention({ retention: '7d', keepProjectPages: false })).toBe('stored');
    expect(shorter.confirmRetention).toHaveBeenCalledTimes(2);
    // Longer, or keep turned back on: stored without asking.
    expect(await shorter.service.setRetention({ retention: '30d', keepProjectPages: true })).toBe('stored');
    expect(await shorter.service.setRetention({ retention: 'forever', keepProjectPages: true })).toBe('stored');
    expect(shorter.confirmRetention).toHaveBeenCalledTimes(2);
    // Two shortening requests at once: one dialog at a time, never two open together.
    let open = 0;
    let most = 0;
    shorter.confirmRetention.mockImplementation(async () => {
      most = Math.max(most, ++open);
      await Promise.resolve();
      open -= 1;
      return true;
    });
    await Promise.all([shorter.service.setRetention({ retention: '90d', keepProjectPages: true }), shorter.service.setRetention({ retention: '7d', keepProjectPages: true })]);
    expect(most).toBe(1);
    expect(shorter.current()).toEqual({ retention: '7d', keepProjectPages: true });
    // Without a confirmation, a deleting change is never stored.
    const unasked = retentionService({ retention: 'forever', keepProjectPages: true }, true);
    const bare = createHistoryService({ history: unasked.history, writer: { flush: async () => {}, deleteVisit: async () => true, clearHistory: async () => {} }, tabs: { reopenClosedTab: () => null, showHistory: () => {}, forgetClosedTabs: () => {} }, settings: unasked.settings, every: () => () => {} });
    expect(await bare.setRetention({ retention: '7d', keepProjectPages: true })).toBe('cancelled');
    expect(unasked.current()).toEqual({ retention: 'forever', keepProjectPages: true });
    // The question names the new retention; Cancel is the default.
    expect(confirmHistoryRetentionText({ retention: 'forever' }, { retention: '30d' }).message).toBe('Keep history for 30 days only?');
    expect(confirmHistoryRetentionText({ retention: 'forever' }, { retention: '30d' }).detail).toBe(CONFIRM_HISTORY_RETENTION.dialog.detail);
    expect(confirmHistoryRetentionText({ retention: '30d' }, { retention: '30d' }).detail).toBe(CONFIRM_HISTORY_RETENTION.dialog.detailProjectPages);
    expect(CONFIRM_HISTORY_RETENTION.dialog.defaultId).toBe(CONFIRM_HISTORY_RETENTION.dialog.cancelId);
  });

  test('set-retention-cancel-keeps-setting', async () => {
    const said = retentionService({ retention: '90d', keepProjectPages: true }, false);
    await said.service.started;
    const prunes = said.history.prune.mock.calls.length;
    expect(await said.service.setRetention({ retention: '7d', keepProjectPages: true })).toBe('cancelled');
    expect(await said.service.setRetention({ retention: '90d', keepProjectPages: false })).toBe('cancelled');
    // Nothing stored, nothing pruned; the settings read back as they were.
    expect(said.settings.setHistorySettings).not.toHaveBeenCalled();
    await said.service.applyRetention();
    expect(said.history.prune).toHaveBeenCalledTimes(prunes + 1);
    expect(said.history.prune).toHaveBeenLastCalledWith(expect.any(Number), true);
    expect(await said.service.retention()).toEqual({ retention: '90d', keepProjectPages: true });
    // A failed read of the stored settings stores nothing either.
    said.settings.historySettings.mockRejectedValueOnce(new Error('closed'));
    expect(await said.service.setRetention({ retention: '30d', keepProjectPages: true })).toBe('failed');
    expect(said.settings.setHistorySettings).not.toHaveBeenCalled();
  });
});

// Acceptance: specs/browser-polish.feature.md (Matches in their sentences)
describe('matches in their sentences', () => {
  type Reading = { total: number; from: number; matches: { rect: number[]; field: boolean; sentence: { before: string; match: string; after: string } | null }[]; places: { title: boolean; description: boolean; headings: true | null }; seen: number; view: [number, number] };
  const NOWHERE = { title: false, description: false, headings: null };
  const rectOf = (ordinal: number) => [10, ordinal * 20, 30, 16];
  /** What the reader finds: `total` matches, answered around `from`. */
  const reading = (total: number, over: Partial<Reading> = {}, from = 1, length = total): Reading => ({
    total,
    from,
    matches: Array.from({ length }, (_, i) => ({ rect: rectOf(from + i), field: false, sentence: { before: `${from + i} cups of `, match: 'tea', after: '.' } })),
    places: { ...NOWHERE, title: true },
    seen: 0,
    view: [1_000, 800],
    ...over,
  });
  /** The page's answers to the reader, in order; the last one stays. */
  let answers: (unknown | Promise<unknown>)[];
  let page: PolishContents;
  let read: ReturnType<typeof vi.fn>;
  const listOf = () => findOf()!.list;

  /** Chromium's answer, with the active match where the reader has it (or at `at`). */
  const found = (matches: number, active: number, at: number[] = rectOf(active)) => {
    const [x, y, width, height] = at;
    page.emit('found-in-page', fakeEvent(), { requestId: page.findInPage.mock.results.at(-1)!.value, matches, activeMatchOrdinal: active, selectionArea: { x, y, width, height }, finalUpdate: true });
  };
  const search = (text = 'tea') => controller.floating.search(activeId(), text, false);

  beforeEach(() => {
    answers = [reading(3)];
    page = open('https://a.example/');
    read = vi.fn(async () => (answers.length > 1 ? answers.shift() : answers[0]));
    Object.assign(page, { executeJavaScriptInIsolatedWorld: read, getZoomFactor: () => 1 });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test('nothing-is-read-before-a-search', async () => {
    controller.find.open();
    expect(read).not.toHaveBeenCalled();
    search('');
    expect(read).not.toHaveBeenCalled();
    search();
    expect(read).toHaveBeenCalledTimes(1);
    await settle();
    // In a world of its own, before Chromium's find.
    expect(read.mock.calls[0]![0]).toBe(FIND_WORLD_ID);
    expect(read.mock.invocationCallOrder[0]!).toBeLessThan(page.findInPage.mock.invocationCallOrder[0]!);
  });

  test('find-waits-for-its-reading', async () => {
    // Sent together, the find can scroll the page before the reader has seen it.
    vi.useFakeTimers();
    const next = () => vi.advanceTimersByTimeAsync(0);
    const sent = () => page.findInPage.mock.calls.map(([text, options]) => `${text} ${options!.findNext ? 'new' : options!.forward ? 'next' : 'previous'}`);
    let answer!: (value: unknown) => void;
    answers = [new Promise((resolve) => (answer = resolve)), new Promise(() => {})];
    controller.find.open();
    search();
    await next();
    expect(sent()).toEqual([]);
    answer(reading(3));
    await next();
    expect(sent()).toEqual(['tea new']);
    // A page that is slow to answer is searched all the same.
    search('teas');
    await vi.advanceTimersByTimeAsync(FIND_READ_LEAD_MS - 1);
    expect(sent()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent().slice(1)).toEqual(['teas new']);
    // One search replaced by the next never goes; a step keeps what it steps on from, in order.
    search('te');
    search('tea');
    controller.floating.step(activeId(), true);
    controller.floating.step(activeId(), false);
    await vi.advanceTimersByTimeAsync(FIND_READ_LEAD_MS);
    expect(sent().slice(2)).toEqual(['tea new', 'tea next', 'tea previous']);
    // Closed, emptied or gone to another page meanwhile: nothing goes.
    for (const end of [() => controller.floating.closeFind(activeId()), () => search(''), () => ((page.url = 'https://a.example/next'), page.emit('did-navigate-in-page', fakeEvent(), page.url, true))]) {
      const before = sent().length;
      controller.find.open();
      search('late');
      end();
      await vi.advanceTimersByTimeAsync(FIND_READ_LEAD_MS * 2);
      expect(sent().slice(before).filter((one) => one.startsWith('late'))).toEqual([]);
    }
  });

  test('quotes-need-the-same-count-and-place', async () => {
    controller.find.open();
    search();
    expect(findOf()).toMatchObject({ quotes: 'pending', list: null });
    await settle();
    // The reader alone shows nothing.
    expect(listOf()).toBeNull();
    found(3, 2);
    expect(findOf()).toMatchObject({ quotes: 'shown', active: 2, places: { title: true, description: false, headings: null } });
    expect(listOf()).toEqual({ from: 1, rows: [1, 2, 3].map((n) => ({ before: `${n} cups of `, match: 'tea', after: '.' })) });

    vi.useFakeTimers();
    const refused = async (matches: number, active: number, at?: number[]) => {
      search();
      await vi.advanceTimersByTimeAsync(0);
      found(matches, active, at);
      await vi.advanceTimersByTimeAsync(FIND_SETTLE_MS);
      expect(findOf()).toMatchObject({ matches, active, quotes: 'unavailable', list: null, places: null });
    };
    // A match the reader can't see (a subframe), one it shouldn't have counted, the wrong place.
    await refused(4, 2);
    await refused(2, 2);
    await refused(3, 2, rectOf(1));
    await refused(3, 2, [10, 40, 30, 16 + FIND_RECT_TOLERANCE_PX + 1]);
    // The same place at another zoom.
    Object.assign(page, { getZoomFactor: () => 1.5 });
    search();
    await vi.advanceTimersByTimeAsync(0);
    found(3, 2, rectOf(2).map((side) => side * 1.5));
    expect(findOf()).toMatchObject({ quotes: 'shown' });
  });

  test('quotes-settle-or-say-so', async () => {
    vi.useFakeTimers();
    controller.find.open();
    search();
    await vi.advanceTimersByTimeAsync(0);
    // A first, partial answer; the whole one within the wait.
    found(1, 1);
    await vi.advanceTimersByTimeAsync(FIND_SETTLE_MS - 1);
    expect(findOf()).toMatchObject({ quotes: 'pending' });
    found(3, 1);
    expect(findOf()).toMatchObject({ quotes: 'shown', matches: 3 });
    await vi.advanceTimersByTimeAsync(FIND_SETTLE_MS * 2);
    expect(findOf()).toMatchObject({ quotes: 'shown' });
    // An answer that comes after the bar closed, or for the search before, changes nothing.
    let late!: (value: unknown) => void;
    answers = [new Promise((resolve) => (late = resolve)), reading(1)];
    search('te');
    search('tea');
    await vi.advanceTimersByTimeAsync(0);
    found(1, 1);
    expect(listOf()!.rows).toHaveLength(1);
    late(reading(3));
    await vi.advanceTimersByTimeAsync(0);
    expect(listOf()!.rows).toHaveLength(1);
    controller.floating.closeFind(activeId());
    controller.find.open();
    expect(findOf()).toMatchObject({ list: null });
  });

  test('old-sentences-go-with-their-count', async () => {
    vi.useFakeTimers();
    controller.find.open();
    answers = [reading(9)];
    search();
    await vi.advanceTimersByTimeAsync(0);
    found(9, 1);
    await vi.advanceTimersByTimeAsync(0);
    expect(findOf()).toMatchObject({ quotes: 'shown', matches: 9 });
    // Until Chromium answers a new search, the old count and its list stand together.
    let late!: (value: unknown) => void;
    answers = [new Promise((resolve) => (late = resolve))];
    search('teas');
    await vi.advanceTimersByTimeAsync(FIND_READ_LEAD_MS);
    expect(findOf()).toMatchObject({ matches: 9, list: { from: 1 } });
    // Once it has, no sentence or place of the search before stands under the new count, even an equal one.
    found(9, 1);
    expect(findOf()).toMatchObject({ quotes: 'pending', matches: 9, list: null, places: null });
    late(reading(9));
    await vi.advanceTimersByTimeAsync(0);
    expect(findOf()).toMatchObject({ quotes: 'shown', list: { from: 1 } });
    // A step in the same search keeps its list while the page is read.
    answers = [new Promise(() => {})];
    controller.floating.step(activeId(), true);
    await vi.advanceTimersByTimeAsync(FIND_READ_LEAD_MS);
    found(9, 2);
    expect(findOf()).toMatchObject({ active: 2, list: { from: 1 } });
    // But not once Chromium counts otherwise.
    found(8, 2);
    expect(findOf()).toMatchObject({ quotes: 'pending', matches: 8, list: null, places: null });
  });

  test('quotes-read-again-once-the-page-scrolled', async () => {
    vi.useFakeTimers();
    const scrolled = (ordinal: number) => [10, ordinal * 20 - 300, 30, 16];
    const after = (total: number, from = 1, length = total): Reading => ({ ...reading(total, {}, from, length), matches: reading(total, {}, from, length).matches.map((match, i) => ({ ...match, rect: scrolled(from + i) })) });
    controller.find.open();
    // Chromium says where the match is once the page has scrolled to it, and not where it was.
    answers = [reading(30), after(30)];
    search();
    await vi.advanceTimersByTimeAsync(0);
    found(30, 20, scrolled(20));
    await vi.advanceTimersByTimeAsync(0);
    expect(findOf()).toMatchObject({ quotes: 'shown', active: 20 });
    expect(read).toHaveBeenCalledTimes(2);
    // A search that goes on from far down the page: the second reading is around the match it went to.
    answers = [reading(900, {}, 1, FIND_READ_MAX), reading(900, {}, 701, FIND_READ_MAX)];
    search('teas');
    await vi.advanceTimersByTimeAsync(0);
    found(900, 800);
    await vi.advanceTimersByTimeAsync(0);
    expect(findOf()).toMatchObject({ quotes: 'shown', active: 800 });
    expect(JSON.stringify(read.mock.calls.at(-1)![1])).toContain('\\"around\\":800');
    // Once for each answer of Chromium's, no more.
    read.mockClear();
    answers = [reading(3)];
    search();
    await vi.advanceTimersByTimeAsync(0);
    found(4, 1);
    await vi.advanceTimersByTimeAsync(FIND_SETTLE_MS * 4);
    expect(read).toHaveBeenCalledTimes(2);
    expect(findOf()).toMatchObject({ quotes: 'unavailable' });
    // The bar closed while the second reading was out: nothing of it stays.
    let late!: (value: unknown) => void;
    answers = [reading(3), new Promise((resolve) => (late = resolve))];
    search('te');
    await vi.advanceTimersByTimeAsync(0);
    found(3, 2, scrolled(2));
    controller.floating.closeFind(activeId());
    late(after(3));
    await vi.advanceTimersByTimeAsync(FIND_SETTLE_MS);
    controller.find.open();
    expect(findOf()).toMatchObject({ list: null, places: null });
  });

  test('reading-is-validated', async () => {
    vi.useFakeTimers();
    controller.find.open();
    const good = reading(1);
    const GONE = 'the page is gone';
    for (const bad of [
      null,
      'tea',
      { ...good, extra: 1 },
      { ...good, total: -1 },
      { ...good, places: { title: 'yes', description: false, headings: null } },
      { ...good, places: { ...NOWHERE, headings: false } },
      { ...good, view: [1_000] },
      { ...good, matches: [{ ...good.matches[0], sentence: { before: 'x'.repeat(10_000), match: 'tea', after: '' } }] },
      { ...good, matches: Array.from({ length: FIND_READ_MAX + 1 }, () => good.matches[0]) },
      GONE,
      new Promise(() => {}),
    ]) {
      answers = [bad === GONE ? Promise.reject(new Error('gone')) : bad];
      search();
      await vi.advanceTimersByTimeAsync(FIND_READ_LEAD_MS);
      found(1, 1);
      await vi.advanceTimersByTimeAsync(FIND_READ_TIMEOUT_MS + FIND_SETTLE_MS);
      expect(findOf()).toMatchObject({ matches: 1, active: 1, quotes: 'unavailable', list: null, places: null });
    }
  });

  test('list-is-a-window-around-the-match', async () => {
    controller.find.open();
    answers = [reading(500, {}, 151, FIND_READ_MAX)];
    search();
    await settle();
    found(500, 250);
    const { from, rows } = listOf()!;
    expect(rows).toHaveLength(FIND_LIST_MAX);
    expect(from).toBeLessThanOrEqual(250);
    expect(from + rows.length).toBeGreaterThan(250);
    expect(rows[250 - from]!.before).toBe('250 cups of ');
  });

  test('go-to-steps-to-the-match', async () => {
    controller.find.open();
    answers = [reading(6)];
    search();
    await settle();
    found(6, 1);
    const go = async (ordinal: number) => {
      page.findInPage.mockClear();
      expect(controller.floating.goTo(activeId(), findOf()!.reading, ordinal)).toBe(true);
      await settle();
      const steps = page.findInPage.mock.calls.map(([text, options]) => {
        expect([text, options!.findNext]).toEqual(['tea', false]);
        return options!.forward;
      });
      found(6, ordinal);
      expect(findOf()).toMatchObject({ active: ordinal, quotes: 'shown' });
      return steps;
    };
    expect(await go(3)).toEqual([true, true]);
    // The shorter way, round the end.
    expect(await go(2)).toEqual([false]);
    expect(await go(6)).toEqual([false, false]);
    expect(await go(1)).toEqual([true]);
    // The active one: there and back, so the page scrolls to it again.
    expect(await go(1)).toEqual([true, false]);
  });

  test('go-to-is-a-few-steps-at-most', async () => {
    // The counts are another process's word: here, a second answer with an active match far from the rows on screen.
    const many = 100_000;
    controller.find.open();
    answers = [reading(many, {}, 1, FIND_READ_MAX)];
    search();
    await settle();
    found(many, 1);
    const { reading: shown, list } = findOf()!;
    answers = [new Promise(() => {})];
    for (const active of [many / 2, list!.from + list!.rows.length, 0]) {
      found(many, active, [0, 0, 0, 0]);
      const calls = page.findInPage.mock.calls.length;
      expect(controller.floating.goTo(activeId(), shown, 2), `${active}`).toBe(false);
      expect(page.findInPage.mock.calls.length).toBe(calls);
    }
    // Back among them, one click is a few steps.
    found(many, 5, [0, 0, 0, 0]);
    expect(controller.floating.goTo(activeId(), shown, 2)).toBe(true);
  });

  test('go-to-refuses-a-stale-reading', async () => {
    controller.find.open();
    search();
    await settle();
    found(3, 1);
    const id = activeId();
    const old = findOf()!.reading;
    const calls = page.findInPage.mock.calls.length;
    for (const [reading, ordinal] of [[old + 1, 2], [0, 2], [old, 0], [old, 4]] as const) expect(controller.floating.goTo(id, reading, ordinal)).toBe(false);
    expect(controller.floating.goTo(id + 1, old, 2)).toBe(false);
    expect(page.findInPage.mock.calls.length).toBe(calls);
    // Another search has begun: the rows on screen are the last one's.
    search('te');
    expect(controller.floating.goTo(id, old, 2)).toBe(false);
    await settle();
    found(3, 1);
    expect(controller.floating.goTo(id, old, 2)).toBe(false);
    expect(controller.floating.goTo(id, findOf()!.reading, 2)).toBe(true);
  });

  test('match-under-the-bar-is-uncovered', async () => {
    // The page is 1000 wide: the bar's normal place is its top right corner.
    const place = () => floatView!.setBounds.mock.lastCall![0] as { x: number; y: number };
    controller.find.open();
    controller.floating.measured(controller.floating.getState().key, 200);
    const normal = place();
    const go = async (at: number[], after: number[] = at) => {
      const one = (rect: number[]) => reading(1, { matches: [{ rect, field: false, sentence: null }] });
      answers = [one(at), one(after)];
      search();
      await settle();
      found(1, 1, at);
      await settle();
      return place();
    };
    expect(await go([20, 20, 30, 16])).toEqual(normal);
    expect((await go([900, 20, 30, 16])).x).toBeLessThan(normal.x);
    // No longer under it: back in its corner. Beside it, it doesn't move at all.
    expect(await go([20, 300, 30, 16])).toEqual(normal);
    const moves = floatView!.setBounds.mock.calls.length;
    await go([60, 340, 30, 16]);
    await go([500, 20, 30, 16]);
    expect(floatView!.setBounds.mock.calls.length).toBe(moves);
    // Far down the page: Chromium says where it was, and the page has scrolled to it since.
    expect((await go([900, 5_000, 30, 16], [900, 100, 30, 16])).x).toBeLessThan(normal.x);
    // A matchless search, or the bar closed: nothing to make way for.
    search('none');
    await settle();
    found(0, 0, [0, 0, 0, 0]);
    expect(place()).toEqual(normal);
  });

  test('match-in-a-field-is-where-chromium-says', async () => {
    // A text area as high as the page or higher: that the match is in it says little about where.
    const place = () => floatView!.setBounds.mock.lastCall![0] as { x: number; y: number };
    controller.find.open();
    controller.floating.measured(controller.floating.getState().key, 200);
    const normal = place();
    /** Chromium's answer `said`, for a match in a field that was at `before` and is at `after` once the page has scrolled. */
    const go = async (said: number[], before: number[], after: number[] = before, zoom = 1) => {
      Object.assign(page, { getZoomFactor: () => zoom });
      const one = (rect: number[]) => reading(1, { matches: [{ rect, field: true, sentence: null }] });
      answers = [one(before), one(after)];
      search();
      await settle();
      found(1, 1, said);
      await settle();
      expect(findOf()).toMatchObject({ quotes: 'shown' });
      return place();
    };
    const tall = [0, 0, 990, 3_000];
    // Under Find: it goes to the other corner. Beside it, it stays.
    expect((await go([900, 20, 30, 16], tall)).x).toBeLessThan(normal.x);
    expect(await go([20, 20, 30, 16], tall)).toEqual(normal);
    expect((await go([900, 20, 30, 16], tall.map((side) => side / 1.5), undefined, 1.5)).x).toBeLessThan(normal.x);
    // Below the view: Chromium says where it was, and it has come up with its field since, under Find or not.
    expect((await go([900, 1_200, 30, 16], tall, [0, -1_100, 990, 3_000])).x).toBeLessThan(normal.x);
    expect(await go([900, 1_200, 30, 16], tall, [0, -800, 990, 3_000])).toEqual(normal);
    // Said once the page had scrolled: there, and not further up.
    expect((await go([900, 100, 30, 16], tall, [0, -1_100, 990, 3_000])).x).toBeLessThan(normal.x);
  });

  test('no-second-look-keeps-what-chromium-said', async () => {
    const place = () => floatView!.setBounds.mock.lastCall![0] as { x: number; y: number };
    controller.find.open();
    controller.floating.measured(controller.floating.getState().key, 200);
    const normal = place();
    /** The page's first reading, Chromium's answer `said`, and a second reading that has nothing on the match. */
    const go = async (said: number[], rect: number[], second: unknown, field = true, zoom = 1) => {
      Object.assign(page, { getZoomFactor: () => zoom });
      answers = [reading(1, { matches: [{ rect, field, sentence: null }] }), second];
      search();
      await settle();
      found(1, 1, said);
      await settle();
      expect(findOf()).toMatchObject({ quotes: 'shown' });
      return place();
    };
    const box = [0, 0, 990, 3_000];
    // Out of time, or the page has changed since: the match is where Chromium said, if that is on screen.
    for (const second of [null, reading(2)]) {
      expect((await go([900, 20, 30, 16], box, second)).x).toBeLessThan(normal.x);
      expect(await go([20, 20, 30, 16], box, second)).toEqual(normal);
      expect((await go([900, 20, 30, 16], box.map((side) => side / 1.5), second, true, 1.5)).x).toBeLessThan(normal.x);
      // From before the page scrolled to it: where it is now isn't known, and Find is in its normal place.
      expect(await go([900, 1_200, 30, 16], box, second)).toEqual(normal);
      expect(await go([900, -40, 30, 16], [0, -500, 990, 3_000], second)).toEqual(normal);
      expect(await go([900, 1_200, 30, 16], [900, 1_200, 30, 16], second, false)).toEqual(normal);
    }
  });

  test('looked-for-again-until-the-page-has-scrolled', async () => {
    vi.useFakeTimers();
    const place = () => floatView!.setBounds.mock.lastCall![0] as { x: number; y: number };
    controller.find.open();
    controller.floating.measured(controller.floating.getState().key, 200);
    const normal = place();
    const one = (rect: number[], field = false, seen = 0) => reading(1, { matches: [{ rect, field, sentence: null }], seen });
    const start = async (said: number[], ...pages: Reading[]) => {
      answers = pages;
      search();
      await vi.advanceTimersByTimeAsync(0);
      found(1, 1, said);
      await vi.advanceTimersByTimeAsync(0);
    };
    const all = FIND_LOOK_AGAIN_MS.reduce((sum, ms) => sum + ms, 0);
    const [far, near] = [[900, 5_000, 30, 16], [900, 100, 30, 16]];
    // A slow page: Chromium has answered, and the page is read before it scrolls to the match.
    await start(far, one(far), one(far), one(far), one(near, false, 1));
    expect(place()).toEqual(normal);
    await vi.advanceTimersByTimeAsync(FIND_LOOK_AGAIN_MS[0] + FIND_LOOK_AGAIN_MS[1]);
    expect(place().x).toBeLessThan(normal.x);
    // Seen: no more looks, though one is left.
    const seen = read.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10 * all);
    expect(read.mock.calls.length).toBe(seen);
    // In a field, whose own box says where it is once it has moved.
    await start([900, 1_200, 30, 16], one([0, 0, 990, 3_000], true), one([0, 0, 990, 3_000], true), one([0, -1_100, 990, 3_000], true));
    expect(place()).toEqual(normal);
    await vi.advanceTimersByTimeAsync(all);
    expect(place().x).toBeLessThan(normal.x);
    // Never seen (something covers it): a few looks, and no more. Closed meanwhile: none.
    await start(far, one(far));
    const before = read.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10 * all);
    expect(read.mock.calls.length).toBe(before + FIND_LOOK_AGAIN_MS.length);
    await start(far, one(far));
    const closed = read.mock.calls.length;
    controller.floating.closeFind(activeId());
    await vi.advanceTimersByTimeAsync(10 * all);
    expect(read.mock.calls.length).toBe(closed);
  });

  test('one-look-for-the-place-at-a-time', async () => {
    controller.find.open();
    search();
    await settle();
    // Each answer has another active match, and the page never says where it is.
    let say: (reading: unknown) => void = () => undefined;
    answers = [new Promise((resolve) => (say = resolve)), new Promise(() => {})];
    const before = read.mock.calls.length;
    for (const active of [1, 2, 3, 1, 2, 3]) found(3, active);
    expect(read.mock.calls.length).toBe(before + 1);
    // It is looked for once more after that, for the match that is the active one now; and then no more.
    say(reading(3));
    await settle();
    expect(read.mock.calls.length).toBe(before + 2);
    found(3, 1);
    found(3, 3);
    expect(read.mock.calls.length).toBe(before + 2);
  });

  test('no-count-for-a-page-that-moved', async () => {
    controller.find.open();
    search();
    await settle();
    // It has gone on to another route before Chromium's answers for the last one are all in.
    page.url = 'https://a.example/other';
    page.emit('did-navigate-in-page', fakeEvent(), page.url, true);
    expect(findOf()).toMatchObject({ quotes: 'moved', counted: false, matches: 0, active: 0 });
    found(3, 2);
    expect(findOf()).toMatchObject({ quotes: 'moved', counted: false, matches: 0, active: 0 });
    // A step searches the page as it is now: counted once that is answered.
    expect(controller.floating.step(activeId(), true)).toBe(true);
    expect(findOf()).toMatchObject({ counted: false });
    await settle();
    found(3, 1);
    expect(findOf()).toMatchObject({ quotes: 'shown', counted: true, matches: 3, active: 1 });
  });

  test('quotes-go-when-the-page-moves', async () => {
    controller.find.open();
    search();
    await settle();
    found(3, 1);
    const inPage = (url: string) => {
      page.url = url;
      page.emit('did-navigate-in-page', fakeEvent(), url, true);
    };
    // Only a place in the same document.
    inPage('https://a.example/#prices');
    expect(findOf()).toMatchObject({ quotes: 'shown' });
    const old = findOf()!.reading;
    inPage('https://a.example/other');
    expect(findOf()).toMatchObject({ quotes: 'moved', list: null, places: null, text: 'tea' });
    expect(controller.floating.goTo(activeId(), old, 2)).toBe(false);
    // Searched again: the list is back.
    controller.floating.step(activeId(), true);
    await settle();
    found(3, 2);
    expect(findOf()).toMatchObject({ quotes: 'shown' });
    inPage('https://a.example/other#/orders');
    expect(findOf()).toMatchObject({ quotes: 'moved' });
    // A new document: nothing left.
    commit(page, 'https://a.example/next', 'Next');
    controller.find.open();
    expect(findOf()).toMatchObject({ list: null, places: null });
  });
});
