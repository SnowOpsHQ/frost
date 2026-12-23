// Spec: specs/floating-view.spec.ts, specs/floating-view.schema.ts
// Acceptance: specs/floating-view.feature.md (place, life, Allow, focus), specs/permissions.feature.md (When Allow counts)
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { BrowserStateSchema } from '@app/specs/browser.spec';
import { FloatingStateSchema } from '@app/specs/floating-view.schema';
import { FLOATING_GEOMETRY, FLOATING_IDLE_MS, FLOATING_MAX_MEASURED_HEIGHT, FLOATING_UNCOVER_MS, floatingBounds, type FloatingRect } from '@app/specs/floating-view.spec';
import { PROMPT_ARMING_DELAY_MS, type PermissionDecision } from '@app/specs/permissions.spec';
import { commit, FakeHostWindow, FakeTabContents, FakeTabView } from '../../../test/controller-fakes';
import { fakeEvent } from '../../../test/electron-fake';
import { createBrowserController, type BrowserController, type HostWindow, type TabView } from '../controller';
import type { FloatingHostView } from '../floating-view';
import { createPermissionBroker, type PermissionBroker } from '../permissions';

const { width: WIDTH, minWidth, inset, cardTop, findHeight, minRoom } = FLOATING_GEOMETRY;
const PAGE = { x: 300, y: 100, width: 700, height: 650 };

/** Contents that take and lose focus as Electron's do: one of the window's at a time, each telling of it. */
class FocusContents extends FakeTabContents {
  static all: FocusContents[] = [];
  constructor() {
    super();
    FocusContents.all.push(this);
    this.focus = vi.fn(() => this.takeFocus());
  }
  findInPage = vi.fn(() => 1);
  stopFindInPage = vi.fn();
  takeFocus() {
    for (const other of FocusContents.all) other.focused = false;
    this.focused = true;
    this.emit('focus');
  }
}
class FocusView extends FakeTabView {
  override readonly contents = new FocusContents();
}

let time: number;
let win: FakeHostWindow;
let chrome: FocusContents;
let pages: FocusView[];
let floats: FocusView[];
let registered: FocusView[];
let load: (view: FloatingHostView) => Promise<void>;
let broker: PermissionBroker;
let controller: BrowserController;

beforeEach(() => {
  vi.useFakeTimers();
  FocusContents.all = [];
  time = 1_000;
  win = new FakeHostWindow();
  chrome = new FocusContents();
  (win as { webContents: unknown }).webContents = chrome;
  pages = [];
  floats = [];
  registered = [];
  load = () => Promise.resolve();
  broker = createPermissionBroker();
  controller = createBrowserController({
    createView: () => {
      const view = new FocusView();
      pages.push(view);
      return view as unknown as TabView;
    },
    floatingView: {
      create: () => {
        const view = new FocusView();
        floats.push(view);
        return view as unknown as FloatingHostView;
      },
      load: (view) => {
        // Known to the sender guard before it can send anything.
        expect(registered).toContain(view);
        return load(view);
      },
      register: (owner, view) => {
        expect(owner).toBe(win);
        registered.push(view as unknown as FocusView);
        return () => void (registered = registered.filter((other) => other !== (view as unknown as FocusView)));
      },
    },
    permissions: broker,
    platform: 'linux',
    now: () => time,
  });
  controller.attach(win as unknown as HostWindow);
  controller.setPageBounds({ ...PAGE, addressX: 420 });
});
afterEach(() => {
  vi.useRealTimers();
});

const state = () => controller.floating.getState();
const inWindow = () => win.contentView.children.includes(floats.at(-1));
const boundsNow = (): FloatingRect => floats.at(-1)!.setBounds.mock.lastCall![0] as FloatingRect;
const activeId = () => controller.getState().activeTabId!;

/** A tab showing `url`, active and focused. */
function open(url: string): FocusView {
  if (controller.getState().tabs.some((tab) => tab.url !== '')) controller.newTab();
  controller.navigate(url);
  const view = pages.at(-1)!;
  commit(view.contents, url, 'Page');
  return view;
}
function ask(origin: string, permission: 'notifications' | 'geolocation' = 'notifications', tabId = activeId()) {
  const answer = vi.fn();
  broker.request(tabId, { origin, topLevelOrigin: origin, permission }, answer);
  return answer;
}
/** The view's page laid out what it was told, `height` high. */
const draw = (height = 220) => controller.floating.measured(state().key, height);
const answer = (decision: PermissionDecision, over: { promptId?: string; placement?: number } = {}) =>
  controller.floating.answerPermission({ promptId: state().prompt!.id, decision, placement: state().placement, ...over });
const wait = (ms = PROMPT_ARMING_DELAY_MS) => void (time += ms);

describe('place', () => {
  test('floating-bounds-stay-in-the-window', () => {
    const sizes: [number, number][] = [[1, 1], [200, 100], [320, 200], [664, 400], [1280, 800], [3000, 2000]];
    for (const window of sizes) {
      const [w, h] = window;
      const areas = [{ x: 0, y: 0, width: w, height: h }, { x: w - 1, y: h - 1, width: 1, height: 1 }, { x: Math.floor(w / 3), y: Math.min(100, h - 1), width: Math.ceil(w / 4), height: Math.max(1, Math.floor(h / 3)) }];
      for (const page of areas)
        for (const addressX of [null, -5_000, -0.5, 0, 420.7, 1e9])
          for (const wanted of [1, 44, 220.4, FLOATING_MAX_MEASURED_HEIGHT])
            for (const shows of [{ find: true, prompt: false }, { find: false, prompt: true }, { find: true, prompt: true }]) {
              const rect = floatingBounds(shows, wanted, { window, page, addressX });
              const label = JSON.stringify({ window, page, addressX, wanted, shows, rect });
              for (const value of Object.values(rect)) expect(Number.isInteger(value), label).toBe(true);
              expect(rect.x >= 0 && rect.y >= 0 && rect.width >= 1 && rect.height >= 1 && rect.width <= WIDTH, label).toBe(true);
              expect(rect.x + rect.width <= w && rect.y + rect.height <= h, label).toBe(true);
            }
    }
  });

  test('find-sits-in-the-pages-corner', () => {
    const layout = { window: [1280, 800] as const, page: PAGE, addressX: 420 };
    const corner = { x: PAGE.x + PAGE.width - inset - WIDTH, y: PAGE.y + inset, width: WIDTH };
    expect(floatingBounds({ find: true, prompt: false }, 5_000, layout)).toEqual({ ...corner, height: findHeight });
    // With a request, the same place and as high as the answers need.
    expect(floatingBounds({ find: true, prompt: true }, 500, layout)).toEqual({ ...corner, height: 500 });
    // A narrow page: narrower, still off its edge.
    expect(floatingBounds({ find: true, prompt: false }, 44, { ...layout, page: { ...PAGE, width: 320 } })).toMatchObject({ x: PAGE.x + inset, width: 304 });
    expect(floatingBounds({ find: true, prompt: false }, 44, { ...layout, page: { ...PAGE, width: 100 } })).toMatchObject({ width: minWidth });
  });

  test('find-goes-where-the-match-is-not', () => {
    const layout = { window: [1280, 800] as const, page: PAGE, addressX: 420 };
    const find = { find: true, prompt: false };
    const normal = floatingBounds(find, 300, layout);
    const meets = (a: FloatingRect, b: FloatingRect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    // Clear of it, or none known: the normal place, wherever the match is.
    for (const match of [null, { x: 310, y: 120, width: 60, height: 18 }, { x: 900, y: 600, width: 60, height: 18 }]) expect(floatingBounds(find, 300, layout, match)).toEqual(normal);
    // Under it: the other top corner, as high as before.
    const under = { x: 900, y: 120, width: 60, height: 18 };
    expect(floatingBounds(find, 300, layout, under)).toEqual({ ...normal, x: PAGE.x + inset });
    // A line right across the top: a lower corner.
    const across = { x: 310, y: 120, width: 680, height: 18 };
    expect(floatingBounds(find, 300, layout, across)).toEqual({ ...normal, y: PAGE.y + PAGE.height - inset - 300 });
    // A narrow, short page: it gives way in height, its field still whole, and stays inside the page.
    const small = { ...layout, page: { x: 300, y: 100, width: 320, height: 200 } };
    for (const y of [104, 180, 270]) {
      const match = { x: 320, y, width: 200, height: 18 };
      const rect = floatingBounds(find, 300, small, match);
      expect(meets(rect, match), JSON.stringify(rect)).toBe(false);
      expect(rect.height).toBeGreaterThanOrEqual(FLOATING_GEOMETRY.startHeight);
      expect(rect.y).toBeGreaterThanOrEqual(100);
    }
    // Nowhere without it (a match as large as the page): the normal place. A request's answers never move for it.
    expect(floatingBounds(find, 300, layout, PAGE)).toEqual(normal);
    expect(floatingBounds({ find: true, prompt: true }, 300, layout, under)).toEqual(floatingBounds({ find: true, prompt: true }, 300, layout));
  });

  test('request-hangs-under-the-address-bar', () => {
    const layout = { window: [1280, 800] as const, page: PAGE, addressX: 420 };
    expect(floatingBounds({ find: false, prompt: true }, 220, layout)).toEqual({ x: 420, y: cardTop, width: WIDTH, height: 220 });
  });

  test('request-has-room-in-a-short-window', () => {
    const short = { window: [664, 330] as const, page: { x: 0, y: 100, width: 664, height: 60 }, addressX: 200 };
    expect(floatingBounds({ find: false, prompt: true }, 900, short).height).toBe(330 - cardTop - inset);
    expect(floatingBounds({ find: true, prompt: false }, 900, short).height).toBe(Math.min(minRoom, 330 - 100 - 2 * inset));
  });
});

describe('life', () => {
  test('made-on-demand-once', () => {
    open('https://a.test/');
    expect(floats).toHaveLength(0);
    controller.find.open();
    expect(floats).toHaveLength(1);
    // Find is on screen at once, small, before its page has said anything.
    expect(inWindow()).toBe(true);
    expect(boundsNow().height).toBe(FLOATING_GEOMETRY.startHeight);
    expect(controller.getState().floating).toBe('find');
    controller.floating.closeFind(activeId());
    expect(inWindow()).toBe(false);
    expect(controller.getState().floating).toBeNull();
    ask('https://a.test');
    draw();
    expect(floats).toHaveLength(1);
    expect(controller.getState().floating).toBe('prompt');
    expect(BrowserStateSchema.parse(controller.getState())).toEqual(controller.getState());
    expect(FloatingStateSchema.parse(state())).toEqual(state());
  });

  test('closed-after-idle', () => {
    open('https://a.test/');
    controller.find.open();
    const [view] = floats;
    controller.floating.closeFind(activeId());
    // Empty at once: nothing of the page is kept in it.
    expect(state()).toMatchObject({ key: '', find: null, prompt: null, shown: false });
    vi.advanceTimersByTime(FLOATING_IDLE_MS - 1);
    controller.find.open();
    vi.advanceTimersByTime(FLOATING_IDLE_MS);
    expect(view!.contents.close).not.toHaveBeenCalled();
    controller.floating.closeFind(activeId());
    vi.advanceTimersByTime(FLOATING_IDLE_MS);
    expect(view!.contents.close).toHaveBeenCalledOnce();
    expect(registered).toHaveLength(0);
    controller.find.open();
    expect(floats).toHaveLength(2);
  });

  test('state-is-the-visible-tabs', () => {
    open('https://a.test/');
    const a = activeId();
    controller.find.open();
    controller.floating.search(a, 'secret words', false);
    ask('https://a.test');
    draw();
    const promptA = state().prompt!.id;
    open('https://b.test/');
    const b = activeId();
    expect(JSON.stringify(state())).not.toContain('secret words');
    expect(state()).toMatchObject({ find: null, prompt: null });
    expect(inWindow()).toBe(false);
    // A background tab's request is not in it either, and nothing of the hidden tab can be changed through it.
    ask('https://b.test');
    expect(state().prompt).toMatchObject({ origin: 'https://b.test' });
    expect(controller.floating.search(a, 'x', false)).toBe(false);
    expect(controller.floating.step(a, true)).toBe(false);
    expect(controller.floating.closeFind(a)).toBe(false);
    for (const decision of ['allow', 'block', 'dismiss'] as const) expect(answer(decision, { promptId: promptA })).toBe(false);
    controller.activateTab(a);
    expect(state()).toMatchObject({ find: { tabId: a, text: 'secret words' }, prompt: { id: promptA } });
    expect(b).not.toBe(a);
  });

  test('request-waits-for-its-measure', () => {
    open('https://a.test/');
    ask('https://a.test');
    const first = state().key;
    expect(floats).toHaveLength(1);
    expect(inWindow()).toBe(false);
    // It already has its width, so it can be laid out.
    expect(boundsNow()).toMatchObject({ x: 420, y: cardTop, width: WIDTH });
    controller.floating.measured('9:old:', 300);
    controller.floating.measured('', 300);
    expect(inWindow()).toBe(false);
    controller.floating.measured(first, 210);
    expect(inWindow()).toBe(true);
    expect(boundsNow().height).toBe(210);
    // Replaced by the tab's next request: away until that one is laid out.
    ask('https://a.test', 'geolocation');
    answer('block');
    expect(state().prompt).toMatchObject({ permission: 'geolocation' });
    expect(inWindow()).toBe(false);
    controller.floating.measured(first, 210);
    expect(inWindow()).toBe(false);
    draw();
    expect(inWindow()).toBe(true);
  });

  test('chrome-is-told-where-it-is', () => {
    open('https://a.test/');
    const at = () => controller.getState().floatingAt;
    expect(at()).toBeNull();
    ask('https://a.test');
    expect(at()).toBeNull();
    draw(210);
    expect(at()).toEqual(boundsNow());
    // Each change is a new state, or the chrome would go by an old place.
    for (const change of [() => draw(260), () => controller.setPageBounds({ ...PAGE, addressX: 380 }), () => controller.setPageBounds({ ...PAGE, covered: true })]) {
      const { version } = controller.getState();
      change();
      expect(controller.getState().version).toBeGreaterThan(version);
      expect(at()).toEqual(inWindow() ? boundsNow() : null);
    }
    expect(BrowserStateSchema.parse(controller.getState())).toEqual(controller.getState());
  });

  test('measure-is-clamped', () => {
    open('https://a.test/');
    ask('https://a.test');
    draw(FLOATING_MAX_MEASURED_HEIGHT);
    expect(boundsNow()).toEqual({ x: 420, y: cardTop, width: WIDTH, height: 800 - cardTop - inset });
  });

  test('raised-above-every-attached-page', () => {
    const a = open('https://a.test/');
    controller.find.open();
    draw();
    const [float] = floats;
    expect(win.contentView.children).toEqual([a, float]);
    // Every time a page's view goes in, the last child must be the floating view before the tick ends.
    const orders: unknown[][] = [];
    const add = win.contentView.addChildView.getMockImplementation()!;
    win.contentView.addChildView.mockImplementation((child: unknown) => {
      add(child);
      orders.push([...win.contentView.children]);
    });
    // The page fails and comes back: its view is attached again.
    a.contents.emit('did-fail-load', fakeEvent(), -105, 'ERR', 'https://a.test/', true);
    commit(a.contents, 'https://a.test/again', 'Page');
    controller.find.open();
    draw();
    expect(win.contentView.children.at(-1)).toBe(float);
    expect(orders.length).toBeGreaterThan(0);
  });

  test('raised-in-the-same-tick', () => {
    open('https://a.test/');
    const a = activeId();
    controller.find.open();
    draw();
    open('https://b.test/');
    controller.find.open();
    draw();
    const added: unknown[] = [];
    const add = win.contentView.addChildView.getMockImplementation()!;
    win.contentView.addChildView.mockImplementation((child: unknown) => {
      added.push(child);
      add(child);
    });
    controller.activateTab(a);
    const page = added.indexOf(pages[0]);
    expect(page).toBeGreaterThanOrEqual(0);
    // Put back on top right after the page, though it is about to go: never under it for a frame.
    expect(added[page + 1]).toBe(floats[0]);
  });

  test('away-when-covered', () => {
    const page = open('https://a.test/');
    ask('https://a.test');
    const { id } = state().prompt!;
    const away = (label: string, cover: () => void, uncover: () => void) => {
      draw();
      expect(inWindow(), label).toBe(true);
      const before = state().placement;
      cover();
      expect(inWindow(), `${label}: away`).toBe(false);
      expect(controller.getState().floating, label).toBeNull();
      expect(controller.getState().tabs[0]!.permissionPrompt?.id, `${label}: still asked`).toBe(id);
      uncover();
      expect(inWindow(), `${label}: back`).toBe(true);
      expect(state().placement, label).toBeGreaterThan(before);
    };
    away('a sheet', () => controller.setPageBounds({ ...PAGE, covered: true }), () => controller.setPageBounds(PAGE));
    away('a folded page', () => controller.setPageBounds({ ...PAGE, height: 0 }), () => controller.setPageBounds(PAGE));
    away('fullscreen', () => page.contents.emit('enter-html-full-screen'), () => page.contents.emit('leave-html-full-screen'));
    // An empty tab, and a crash (which denies the request).
    draw();
    controller.newTab();
    expect(inWindow()).toBe(false);
    controller.activateTab(controller.getState().tabs[0]!.id);
    expect(inWindow()).toBe(false);
    draw();
    expect(inWindow()).toBe(true);
    page.contents.emit('render-process-gone', fakeEvent(), { reason: 'crashed', exitCode: 1 });
    expect(inWindow()).toBe(false);
    expect(state()).toMatchObject({ key: '', prompt: null });
  });

  test('gone-with-the-window', () => {
    open('https://a.test/');
    controller.find.open();
    const [view] = floats;
    win.emit('close');
    win.emit('closed');
    expect(view!.contents.close).toHaveBeenCalledOnce();
    expect(registered).toHaveLength(0);
  });

  test('remade-after-its-renderer-dies', () => {
    open('https://a.test/');
    ask('https://a.test');
    draw();
    wait();
    const { placement } = state();
    floats[0]!.contents.emit('render-process-gone', fakeEvent(), { reason: 'crashed', exitCode: 1 });
    expect(floats).toHaveLength(2);
    expect(floats[0]!.contents.close).toHaveBeenCalled();
    expect(inWindow()).toBe(false);
    expect(answer('allow', { placement })).toBe(false);
    draw();
    expect(inWindow()).toBe(true);
    // Not without end.
    for (let i = 0; i < 10; i += 1) floats.at(-1)!.contents.emit('render-process-gone', fakeEvent(), { reason: 'crashed', exitCode: 1 });
    expect(floats.length).toBeLessThanOrEqual(4);
    // The request is still pending, and the strip still says so.
    expect(controller.getState()).toMatchObject({ floating: null, tabs: [{ permissionPrompt: { permission: 'notifications' } }] });
    time += 61_000;
    controller.setPageBounds(PAGE);
    draw();
    expect(inWindow()).toBe(true);
  });

  test('remade-after-a-failed-load', async () => {
    load = () => Promise.reject(new Error('ERR_FAILED'));
    open('https://a.test/');
    controller.find.open();
    await vi.advanceTimersByTimeAsync(0);
    expect(floats.length).toBeGreaterThan(1);
    expect(floats.length).toBeLessThanOrEqual(4);
    expect(controller.getState().floating).toBeNull();
  });
});

describe('allow', () => {
  test('allow-needs-a-settled-placement', () => {
    open('https://a.test/');
    const granted = ask('https://a.test');
    draw();
    expect(answer('allow')).toBe(false);
    wait(PROMPT_ARMING_DELAY_MS - 1);
    expect(answer('allow')).toBe(false);
    expect(granted).not.toHaveBeenCalled();
    wait(1);
    expect(answer('allow')).toBe(true);
    expect(granted).toHaveBeenCalledExactlyOnceWith(true);
  });

  test('allow-refused-after-any-move', () => {
    const page = open('https://a.test/');
    const granted = ask('https://a.test');
    const other = () => controller.getState().tabs[0]!.id;
    const changes: [string, () => void][] = [
      ['the window moves', () => win.emit('move')],
      ['the window is resized', () => ((win.size = [1100, 700]), win.emit('resize'))],
      ['the window loses focus', () => win.emit('blur')],
      ['the window gets focus', () => win.emit('focus')],
      ['the window is shown', () => win.emit('show')],
      ['the window is hidden', () => win.emit('hide')],
      ['the window is minimised', () => win.emit('minimize')],
      ['the window is restored', () => win.emit('restore')],
      ['the window is maximised', () => win.emit('maximize')],
      ['the window is unmaximised', () => win.emit('unmaximize')],
      ['the window enters fullscreen', () => win.emit('enter-full-screen')],
      ['the window leaves fullscreen', () => win.emit('leave-full-screen')],
      ['the Address Bar moves', () => controller.setPageBounds({ ...PAGE, addressX: 380 })],
      ['the card grows', () => controller.floating.measured(state().key, 260)],
      ['Find opens', () => controller.find.open()],
      ['Find closes', () => controller.floating.closeFind(activeId())],
      ['a sheet comes and goes', () => (controller.setPageBounds({ ...PAGE, covered: true }), controller.setPageBounds(PAGE))],
      ['the page goes fullscreen and back', () => (page.contents.emit('enter-html-full-screen'), page.contents.emit('leave-html-full-screen'))],
      ['another tab and back', () => (controller.newTab(), controller.activateTab(other()))],
      ['the keyboard enters', () => controller.enterFloating!('start')],
      // (The press that reaches Allow while the page had the focus is one: it comes after this.)
      ['the view gets the focus', () => floats.at(-1)!.contents.takeFocus()],
      ['the view loses the focus', () => floats.at(-1)!.contents.emit('blur')],
    ];
    for (const [name, change] of changes) {
      draw();
      wait();
      const armed = state().placement;
      change();
      draw();
      expect(state().placement, name).toBeGreaterThan(armed);
      expect(answer('allow', { placement: armed }), `${name}: the old place`).toBe(false);
      expect(answer('allow'), `${name}: too early`).toBe(false);
      wait();
      expect(answer('allow', { placement: armed }), `${name}: the old place, later`).toBe(false);
    }
    expect(granted).not.toHaveBeenCalled();
    draw();
    wait();
    expect(answer('allow')).toBe(true);
  });

  test('allow-refused-while-away', () => {
    open('https://a.test/');
    const granted = ask('https://a.test');
    wait();
    // Never shown yet.
    expect(answer('allow')).toBe(false);
    draw();
    controller.setPageBounds({ ...PAGE, covered: true });
    wait();
    expect(answer('allow')).toBe(false);
    expect(granted).not.toHaveBeenCalled();
  });

  test('allow-needs-the-request-drawn', () => {
    open('https://a.test/');
    controller.find.open();
    draw();
    // On screen under Find's field, but the view has not said it laid the request out: the user can't have seen it.
    const granted = ask('https://a.test');
    expect(inWindow()).toBe(true);
    wait();
    expect(answer('allow')).toBe(false);
    expect(granted).not.toHaveBeenCalled();
    draw();
    wait();
    expect(answer('allow')).toBe(true);
  });

  test('answer-names-the-shown-request', () => {
    open('https://a.test/');
    const a = activeId();
    ask('https://a.test');
    ask('https://a.test', 'geolocation');
    draw();
    wait();
    const first = state().prompt!.id;
    const unknown = crypto.randomUUID();
    for (const decision of ['allow', 'block', 'dismiss'] as const) expect(answer(decision, { promptId: unknown })).toBe(false);
    expect(answer('dismiss')).toBe(true);
    // Answered: its id is worth nothing now, for any answer, though another request is on screen.
    draw();
    wait();
    for (const decision of ['allow', 'block', 'dismiss'] as const) expect(answer(decision, { promptId: first })).toBe(false);
    expect(broker.promptFor(a)).toMatchObject({ permission: 'geolocation' });
    // A new document denies what is pending; a late answer finds nothing.
    const second = state().prompt!.id;
    commit(pages[0]!.contents, 'https://a.test/next', 'Next');
    expect(state().prompt).toBeNull();
    expect(controller.floating.answerPermission({ promptId: second, decision: 'allow', placement: state().placement })).toBe(false);
  });

  test('block-and-not-now-never-wait', () => {
    open('https://a.test/');
    const blocked = ask('https://a.test');
    draw();
    expect(answer('block', { placement: 0 })).toBe(true);
    expect(blocked).toHaveBeenCalledExactlyOnceWith(false);
    const later = ask('https://a.test', 'geolocation');
    draw();
    expect(answer('dismiss', { placement: 0 })).toBe(true);
    expect(later).toHaveBeenCalledExactlyOnceWith(false);
  });

  test('request-says-what-its-answers-last', () => {
    open('http://plain.test/');
    ask('http://plain.test');
    expect(state().prompt).toMatchObject({ insecure: true, blockLasts: 'until-cleared', mayAskAgain: true });
    open('https://a.test/');
    broker.request(activeId(), { origin: 'https://a.test', topLevelOrigin: 'http://plain.test', permission: 'notifications', context: 'lisbon' }, vi.fn());
    expect(state().prompt).toMatchObject({ insecure: true, blockLasts: 'until-quit' });
    answer('dismiss');
    ask('https://a.test');
    expect(state().prompt).toMatchObject({ insecure: false });
  });
});

describe('focus', () => {
  test('find-focuses-the-view', () => {
    const page = open('https://a.test/');
    expect(page.contents.focused).toBe(true);
    controller.find.open();
    expect(floats[0]!.contents.focused).toBe(true);
    const { focusSeq } = state().find!;
    controller.find.open();
    expect(state().find!.focusSeq).toBeGreaterThan(focusSeq);
  });

  test('find-is-focused-once-it-can-be-shown', () => {
    open('https://a.test/');
    ask('https://a.test');
    // The request is not laid out yet, so the view is not on screen: Find's focus waits for it.
    controller.find.open();
    expect(floats[0]!.contents.focus).not.toHaveBeenCalled();
    draw();
    expect(floats[0]!.contents.focused).toBe(true);
  });

  test('request-before-find-is-drawn-keeps-find', () => {
    open('https://a.test/');
    controller.find.open();
    // Find is on screen at its first height; the request comes before its page has said how high it is.
    ask('https://a.test');
    expect(inWindow()).toBe(true);
    expect(floats[0]!.contents.focused).toBe(true);
    // Another tab's request is not shown in the place of this one's Find.
    open('https://b.test/');
    ask('https://b.test');
    expect(inWindow()).toBe(false);
  });

  test('request-never-takes-focus', () => {
    open('https://a.test/');
    for (const contents of FocusContents.all) contents.focus.mockClear();
    ask('https://a.test');
    draw();
    expect(inWindow()).toBe(true);
    for (const contents of FocusContents.all) expect(contents.focus).not.toHaveBeenCalled();
    expect(pages[0]!.contents.focused).toBe(true);
  });

  test('focus-goes-back-where-it-was', () => {
    const page = open('https://a.test/');
    /** Mod+F, from whatever has focus. */
    const pressFind = () => {
      const from = FocusContents.all.find((contents) => contents.focused)!;
      from.emit('before-input-event', { preventDefault: vi.fn() }, { type: 'keyDown', key: 'f', code: 'KeyF', control: true, meta: false, shift: false, alt: false });
    };
    // From the page.
    pressFind();
    controller.floating.closeFind(activeId());
    expect(page.contents.focused).toBe(true);
    // From the chrome (the Address Bar): back to the chrome, not the page.
    chrome.takeFocus();
    pressFind();
    controller.floating.closeFind(activeId());
    expect(chrome.focused).toBe(true);
    // The user moved on: it stays where they put it.
    pressFind();
    draw();
    page.contents.takeFocus();
    chrome.focus.mockClear();
    page.contents.focus.mockClear();
    controller.floating.closeFind(activeId());
    expect(chrome.focus).not.toHaveBeenCalled();
    expect(page.contents.focus).not.toHaveBeenCalled();
    // A request answered in it, with nothing left to show.
    ask('https://a.test');
    draw();
    floats[0]!.contents.takeFocus();
    answer('block');
    expect(page.contents.focused).toBe(true);
    // With Find open, focus stays in the view.
    pressFind();
    ask('https://a.test', 'geolocation');
    draw();
    answer('block');
    expect(floats[0]!.contents.focused).toBe(true);
    // Find closed over a request: back where it was too. The request doesn't get the user's typing.
    const other = open('https://b.test/');
    ask('https://b.test');
    draw();
    pressFind();
    draw();
    controller.floating.closeFind(activeId());
    expect(other.contents.focused).toBe(true);
    draw();
    expect(controller.getState().floating).toBe('prompt');
    expect(other.contents.focused).toBe(true);
    pressFind();
    // A sheet over the page took its place: the sheet's chrome has focus, not the covered page.
    draw();
    controller.setPageBounds({ ...PAGE, covered: true });
    expect(chrome.focused).toBe(true);
  });

  const COVERED = { ...PAGE, height: 0, covered: true };
  const press = (key: string) => FocusContents.all.find((contents) => contents.focused)!.emit('before-input-event', { preventDefault: vi.fn() }, { type: 'keyDown', key, code: `Key${key.toUpperCase()}`, control: true, meta: false, shift: false, alt: false });

  /** The user's own press in the chrome. */
  const pressChrome = (type = 'mouseDown') => {
    chrome.takeFocus();
    chrome.emit('input-event', {}, { type });
  };

  test('focus-comes-back-to-the-view', () => {
    const page = open('https://a.test/');
    const covers: [string, () => void][] = [
      ['the palette', () => press('k')],
      ['History', () => controller.showHistory()],
      // Settings and the Help sheets: their own requests focus the chrome.
      ['another sheet', () => chrome.takeFocus()],
    ];
    for (const [name, cover] of covers)
      for (const first of ['asked', 'uncovered']) {
        press('f');
        draw();
        cover();
        controller.setPageBounds(COVERED);
        expect(chrome.focused, name).toBe(true);
        if (name === 'the palette') expect(controller.getState().commandPalette.returnFocus).toBe('page');
        if (first === 'asked') {
          expect(controller.focusPage(), name).toBe(true);
          expect(floats[0]!.contents.focused, `${name}: not while it is away`).toBe(false);
          controller.setPageBounds(PAGE);
        } else {
          controller.setPageBounds(PAGE);
          expect(floats[0]!.contents.focused, `${name}: not unless asked`).toBe(false);
          expect(controller.focusPage(), name).toBe(true);
        }
        expect(floats[0]!.contents.focused, `${name}, ${first} first`).toBe(true);
        // Closed now, it still gives focus back to where it was before all this.
        controller.floating.closeFind(activeId());
        expect(page.contents.focused, `${name}, then closed`).toBe(true);
      }
    // A request the user had gone into.
    ask('https://a.test');
    draw();
    controller.enterFloating!('start');
    press('k');
    controller.setPageBounds(COVERED);
    controller.focusPage();
    controller.setPageBounds(PAGE);
    expect(floats[0]!.contents.focused).toBe(true);
  });

  test('focus-comes-back-to-the-page-when-it-was-there', () => {
    const page = open('https://a.test/');
    press('f');
    draw();
    const back = () => {
      controller.setPageBounds(COVERED);
      controller.focusPage();
      controller.setPageBounds(PAGE);
    };
    // The user went on to the page, and opened the palette there.
    page.contents.takeFocus();
    press('k');
    back();
    expect(page.contents.focused).toBe(true);
    // From the view, but what had the focus in it has gone: Find with its document.
    press('f');
    press('k');
    controller.setPageBounds(COVERED);
    commit(page.contents, 'https://a.test/next', 'Next');
    controller.focusPage();
    controller.setPageBounds(PAGE);
    expect(page.contents.focused).toBe(true);
    // Asked for, and then the user (or main) went elsewhere, or it stayed covered: not taken later.
    for (const meanwhile of [() => controller.focusAddressBar(), () => wait(FLOATING_UNCOVER_MS + 1)]) {
      press('f');
      draw();
      press('k');
      controller.setPageBounds(COVERED);
      controller.focusPage();
      meanwhile();
      controller.setPageBounds(PAGE);
      expect(floats[0]!.contents.focused).toBe(false);
      page.contents.takeFocus();
    }
  });

  test('find-never-opens-under-something', () => {
    const page = open('https://a.test/');
    const asked = () => controller.getState().findAskedSeq ?? 0;
    const asks: [string, () => void][] = [
      ['the shortcut', () => press('f')],
      ['the menu', () => controller.openFind()],
    ];
    for (const [name, ask] of asks)
      for (const isOpen of [false, true]) {
        page.contents.takeFocus();
        if (isOpen) {
          press('f');
          draw();
        }
        chrome.takeFocus();
        controller.setPageBounds(COVERED);
        const before = asked();
        const seq = state().find?.focusSeq;
        ask();
        // The chrome knows what lies over the page: it is told, and nothing else happens, now or later.
        expect(asked(), name).toBe(before + 1);
        expect(state().find?.focusSeq, name).toBe(seq);
        expect(chrome.focused, name).toBe(true);
        controller.setPageBounds(PAGE);
        expect(state().find?.focusSeq, name).toBe(seq);
        expect(chrome.focused, name).toBe(true);
        if (isOpen) controller.floating.closeFind(activeId());
      }
    // With the page in view the chrome isn't asked.
    const before = asked();
    press('f');
    expect(state().find).not.toBeNull();
    expect(asked()).toBe(before);
    controller.floating.closeFind(activeId());
    // A tab without a page has nothing to search.
    controller.newTab();
    controller.setPageBounds(COVERED);
    chrome.takeFocus();
    press('f');
    expect(asked()).toBe(before);
  });

  test('palette-find-waits-for-the-page', () => {
    // The palette has closed for its own Find, and the chrome has yet to lay the page out again.
    const page = open('https://a.test/');
    press('k');
    controller.setPageBounds(COVERED);
    controller.focusPage();
    controller.find.open();
    expect(state().find).toBeNull();
    controller.setPageBounds(PAGE);
    expect(state().find).not.toBeNull();
    expect(inWindow()).toBe(true);
    expect(floats[0]!.contents.focused).toBe(true);
    controller.floating.closeFind(activeId());
    expect(page.contents.focused).toBe(true);
    // It stays covered, the user went to another tab, or opened the palette again: no Find later.
    for (const meanwhile of [() => wait(FLOATING_UNCOVER_MS + 1), () => controller.openCommandPalette(), () => void open('https://b.test/')]) {
      controller.setPageBounds(COVERED);
      controller.find.open();
      meanwhile();
      controller.setPageBounds(PAGE);
      expect(state().find).toBeNull();
    }
  });

  test('menu-find-goes-back-to-where-the-focus-is', () => {
    const page = open('https://a.test/');
    // The palette was opened from the chrome, some time ago.
    chrome.takeFocus();
    controller.openCommandPalette();
    expect(controller.getState().commandPalette.returnFocus).toBe('chrome');
    page.contents.takeFocus();
    controller.openFind();
    expect(floats[0]!.contents.focused).toBe(true);
    controller.floating.closeFind(activeId());
    expect(page.contents.focused).toBe(true);
    // And the other way round.
    controller.openCommandPalette();
    expect(controller.getState().commandPalette.returnFocus).toBe('page');
    chrome.takeFocus();
    controller.openFind();
    controller.floating.closeFind(activeId());
    expect(chrome.focused).toBe(true);
  });

  test('a-focus-return-too-late-is-asked-again', () => {
    open('https://a.test/');
    press('f');
    draw();
    press('k');
    controller.setPageBounds(COVERED);
    expect(controller.focusPage()).toBe(true);
    // Not uncovered in time; then what covers it does close, and asks.
    wait(FLOATING_UNCOVER_MS + 1);
    expect(controller.focusPage()).toBe(true);
    controller.setPageBounds(PAGE);
    expect(floats[0]!.contents.focused).toBe(true);
  });

  test('palette-find-goes-back-to-the-page', () => {
    const page = open('https://a.test/');
    controller.openCommandPalette();
    expect(chrome.focused).toBe(true);
    // (The palette gives the focus back before it asks for Find: `palette-makes-way-for-find`.)
    controller.focusPage();
    controller.find.open();
    controller.floating.closeFind(activeId());
    expect(page.contents.focused).toBe(true);
  });

  test('palette-find-goes-back-to-this-openings-origin', () => {
    const page = open('https://a.test/');
    /** The palette makes way for Find, which opens at once or as soon as the page is laid out; then Find is closed. */
    const find = (first: 'uncovered' | 'covered', giveBack: () => void) => {
      controller.setPageBounds(COVERED);
      if (first === 'uncovered') controller.setPageBounds(PAGE);
      giveBack();
      controller.find.open();
      controller.setPageBounds(PAGE);
      expect(floats[0]!.contents.focused, first).toBe(true);
      controller.floating.closeFind(activeId());
    };
    for (const first of ['uncovered', 'covered'] as const) {
      // An earlier palette, from the page.
      page.contents.takeFocus();
      press('k');
      expect(controller.getState().commandPalette.returnFocus).toBe('page');
      controller.focusPage();
      // Now from Overview's Quick open: a press in the chrome, which main isn't told of. The chrome has kept its focus.
      pressChrome();
      find(first, () => undefined);
      expect(chrome.focused, first).toBe(true);
      // An earlier one from the chrome, now from the page.
      press('k');
      expect(controller.getState().commandPalette.returnFocus).toBe('chrome');
      page.contents.takeFocus();
      press('k');
      find(first, () => controller.focusPage());
      expect(page.contents.focused, first).toBe(true);
      // From Find itself, opened from the chrome: closed at last, it goes back there.
      pressChrome();
      press('f');
      draw();
      press('k');
      find(first, () => controller.focusPage());
      expect(chrome.focused, first).toBe(true);
    }
  });

  test('find-from-a-request-goes-back-to-where-its-focus-came-from', () => {
    const page = open('https://a.test/');
    ask('https://a.test');
    const palette = (first: 'uncovered' | 'covered') => () => {
      press('k');
      controller.setPageBounds(COVERED);
      if (first === 'uncovered') controller.setPageBounds(PAGE);
      controller.focusPage();
      controller.find.open();
      controller.setPageBounds(PAGE);
    };
    const ways: [string, () => void][] = [['Mod+F', () => press('f')], ['the palette', palette('uncovered')], ['the palette, still there', palette('covered')]];
    const origins: [string, () => void, () => boolean][] = [
      ['the page', () => (page.contents.takeFocus(), floats[0]!.contents.takeFocus()), () => page.contents.focused],
      ['the chrome', () => (pressChrome(), floats[0]!.contents.takeFocus()), () => chrome.focused],
      ['the Address Bar', () => (pressChrome(), controller.enterFloating!('start')), () => chrome.focused],
    ];
    for (const [way, find] of ways)
      for (const [origin, enter, back] of origins) {
        draw();
        enter();
        expect(floats[0]!.contents.focused, `${origin}, ${way}`).toBe(true);
        const asked = controller.getState().focusAddressBarSeq;
        find();
        // (The card is laid out anew under Find's field: it is out of the window until then.)
        draw();
        expect(state(), `${origin}, ${way}`).toMatchObject({ find: { tabId: activeId() }, prompt: { origin: 'https://a.test' } });
        expect(floats[0]!.contents.focused, `${origin}, ${way}: Find has it`).toBe(true);
        controller.floating.closeFind(activeId());
        expect(back(), `${origin}, ${way}: closed`).toBe(true);
        expect(controller.getState().focusAddressBarSeq > asked, `${origin}, ${way}`).toBe(origin === 'the Address Bar');
      }
  });

  test('left-on-purpose-it-is-not-given-back', () => {
    const page = open('https://a.test/');
    press('f');
    draw();
    const leaves: [string, () => void][] = [
      ['past its first control', () => controller.floating.leave('before')],
      ['past its last control', () => controller.floating.leave('after')],
      ['by Mod+L', () => press('l')],
      ['by a press in the chrome', () => pressChrome()],
      ['by a touch in the chrome', () => pressChrome('touchStart')],
      ['by a press in the page', () => page.contents.takeFocus()],
    ];
    for (const [name, leave] of leaves) {
      press('f');
      expect(floats[0]!.contents.focused, name).toBe(true);
      leave();
      expect(floats[0]!.contents.focused, name).toBe(false);
      controller.showHistory();
      controller.setPageBounds(COVERED);
      controller.focusPage();
      controller.setPageBounds(PAGE);
      expect(page.contents.focused, `${name}, then History and back`).toBe(true);
    }
    // A press in what covers it is no leaving: the sheet's own Close button.
    press('f');
    controller.showHistory();
    controller.setPageBounds(COVERED);
    pressChrome();
    controller.focusPage();
    controller.setPageBounds(PAGE);
    expect(floats[0]!.contents.focused).toBe(true);
    // What covered it went, and didn't give the focus back (the palette opened a panel): that is over, too.
    controller.openCommandPalette();
    controller.setPageBounds(COVERED);
    controller.setPageBounds(PAGE);
    wait(FLOATING_UNCOVER_MS + 1);
    controller.showHistory();
    controller.setPageBounds(COVERED);
    controller.focusPage();
    controller.setPageBounds(PAGE);
    expect(page.contents.focused).toBe(true);
    controller.floating.closeFind(activeId());
    // Find closed over a request: the focus went back to the chrome, not into the request, and that a moment ago.
    ask('https://a.test');
    draw();
    pressChrome();
    press('f');
    draw();
    controller.floating.closeFind(activeId());
    draw();
    expect(controller.getState().floating).toBe('prompt');
    expect(chrome.focused).toBe(true);
    controller.showHistory();
    controller.setPageBounds(COVERED);
    controller.focusPage();
    controller.setPageBounds(PAGE);
    expect(page.contents.focused).toBe(true);
    answer('dismiss');
    // A request answered, and the next one shown: the focus went back to the Address Bar, not into that one.
    ask('https://a.test');
    ask('https://a.test', 'geolocation');
    draw();
    chrome.takeFocus();
    controller.enterFloating!('start');
    answer('block');
    draw();
    expect(controller.getState().floating).toBe('prompt');
    expect(chrome.focused).toBe(true);
    controller.showHistory();
    controller.setPageBounds(COVERED);
    controller.focusPage();
    controller.setPageBounds(PAGE);
    expect(page.contents.focused).toBe(true);
  });

  test('leave-goes-before-or-after', () => {
    const page = open('https://a.test/');
    ask('https://a.test');
    expect(controller.enterFloating!('start')).toBe(false);
    draw();
    chrome.takeFocus();
    const { entry } = state();
    expect(controller.enterFloating!('end')).toBe(true);
    expect(state().entry).toEqual({ seq: entry.seq + 1, at: 'end' });
    expect(floats[0]!.contents.focused).toBe(true);
    controller.floating.leave('after');
    expect(page.contents.focused).toBe(true);
    // Not focused: it can't take focus from anywhere.
    const { focusAddressBarSeq } = controller.getState();
    controller.floating.leave('before');
    expect(page.contents.focused).toBe(true);
    controller.enterFloating!('start');
    controller.floating.leave('before');
    expect(chrome.focused).toBe(true);
    expect(controller.getState().focusAddressBarSeq).toBe(focusAddressBarSeq + 1);
  });

  test('entered-from-the-address-bar-goes-back-to-it', () => {
    open('https://a.test/');
    ask('https://a.test');
    draw();
    chrome.takeFocus();
    controller.enterFloating!('start');
    const { focusAddressBarSeq } = controller.getState();
    answer('block');
    expect(chrome.focused).toBe(true);
    expect(controller.getState().focusAddressBarSeq).toBe(focusAddressBarSeq + 1);
  });

  test('shortcuts-work-from-the-view', () => {
    open('https://a.test/');
    controller.find.open();
    const event = { preventDefault: vi.fn() };
    const input = { type: 'keyDown', key: 'l', code: 'KeyL', control: true, meta: false, shift: false, alt: false };
    floats[0]!.contents.emit('before-input-event', event, input);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(chrome.focused).toBe(true);
    const typed = { preventDefault: vi.fn() };
    floats[0]!.contents.emit('before-input-event', typed, { ...input, key: 'a', code: 'KeyA', control: false });
    expect(typed.preventDefault).not.toHaveBeenCalled();
  });
});
