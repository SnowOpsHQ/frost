import type { WebContentsView } from 'electron';
import type { FloatingService } from '@app/ipc-contract';
import type { FloatingAnswerInput, FloatingFind, FloatingPrompt, FloatingState } from '@app/specs/floating-view.schema';
import { FLOATING_GEOMETRY, FLOATING_IDLE_MS, FLOATING_UNCOVER_MS, floatingBounds, type FloatingEntry, type FloatingLayout, type FloatingRect } from '@app/specs/floating-view.spec';
import { PROMPT_ARMING_DELAY_MS } from '@app/specs/permissions.spec';
import type { KeyInput } from './shortcuts';
import { createStateWatch } from './state-watch';
import { noop, type HostWindow } from './tab-model';

// The floating view (spec `floating-view.spec.ts`; acceptance `floating-view.feature.md`): the one small view
// over the page, for the visible tab's Find Bar and permission request. This file owns its life (made on
// demand, closed when idle), its place (never its content's or a page's to say), when it is in the window, what
// it is told, and the last word on Allow. The controller says what the visible tab has and whether the page is
// uncovered, and calls `sync` after every change. Only Electron *types* are imported.

/** What the host needs of the view `createFloatingView` makes. */
export type FloatingHostView = Pick<WebContentsView, 'webContents' | 'setBounds' | 'setBorderRadius'>;

export interface FloatingViewFactory {
  /** `createFloatingView` in `window.ts`. */
  create(): FloatingHostView;
  /** Loads its own page (`loadFloatingView`). */
  load(view: FloatingHostView): Promise<void>;
  /** Tells the sender guard and the `app://` guard whose it is, before it loads; answers what forgets it. */
  register(win: HostWindow, view: FloatingHostView): () => void;
}

/** Where focus was before it came into the view; `address`: it came from the Address Bar, by keyboard. */
export type FocusOutside = 'page' | 'chrome' | 'address';

export interface FloatingContent {
  readonly tabId: number;
  readonly find: FloatingFind | null;
  readonly prompt: FloatingPrompt | null;
  /** What of Find's active match is in view, in the window: Find makes way for it. The view isn't told. */
  readonly match: FloatingRect | null;
}

export interface FloatingViewContext {
  readonly factory: FloatingViewFactory | undefined;
  window(): HostWindow | null;
  /** What the visible tab has to show; `null`: nothing. */
  content(): FloatingContent | null;
  /** The window, the page area and the Address Bar; `null` while no page is on screen, or something covers it. */
  layout(): FloatingLayout | null;
  /** Whether only something of the chrome's over the page keeps `layout` from being one. */
  covered(): boolean;
  takeShortcut(event: { preventDefault(): void }, input: KeyInput): void;
  /** What of the view is on screen, or where, changed (`BrowserState.floating`, `floatingAt`), outside a `sync` the controller asked for. */
  shownChanged(): void;
  /** Gives keyboard focus to the page, or `false` when none is on screen. */
  focusPage(): boolean;
  /** The view had focus and is gone: focus goes back to where it was, or to what took the view's place. */
  restoreFocus(outside: FocusOutside): void;
  focusAddressBar(): void;
  /** Milliseconds, monotonic. */
  now(): number;
}

export interface FloatingViewHost extends Pick<FloatingService, 'getState' | 'watch' | 'measured' | 'leave'> {
  /** Brings the view in line with the visible tab and the layout. The controller calls it on every change. */
  sync(): void;
  /** A page's view was just put in the window: the floating view goes back on top, in the same tick. */
  raise(): void;
  /** Something about the window changed (moved, focused …): an armed Allow is armed no more. */
  disturbed(): void;
  onScreen(): 'prompt' | 'find' | null;
  /** Where it is on screen, in the window. */
  at(): FloatingRect | null;
  /** Whether an Allow counts: the shown request, on screen, where it has stood for long enough. */
  allowCounts(input: FloatingAnswerInput): boolean;
  /** Whether `promptId` is the request the view was told about. */
  isShownPrompt(promptId: string): boolean;
  /** Where the focus had come from, if the view has it or is about to have it back; `null`: it is elsewhere. */
  cameFrom(): FocusOutside | null;
  /** Focuses the view for Find; `from`: where focus goes back to when it closes. */
  focusFind(from: FocusOutside): void;
  /**
   * What took the focus from the view has closed: the view has it back, now or as soon as it is uncovered. `false`: the
   * focus wasn't in it, has been in the page since, or what it was in has gone.
   */
  giveBack(): boolean;
  /** Keyboard focus comes in from the chrome. */
  enter(at: FloatingEntry): boolean;
  /** Focus went to the page or the chrome (the view's own focus is not reported). */
  focusedOutside(where: 'page' | 'chrome'): void;
  /** The user went on to the chrome: nothing gives the focus back to the view. */
  left(): void;
  isFocused(): boolean;
  /** The window is going: the view's WebContents is closed. */
  close(): void;
}

/** After this many deaths of its renderer in a minute, the view waits for the next thing to show. */
const MAX_REMAKES = 3;
const REMAKE_WINDOW_MS = 60_000;

const sameRect = (a: FloatingRect | null, b: FloatingRect): boolean => a !== null && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

export function createFloatingViewHost(ctx: FloatingViewContext): FloatingViewHost {
  let view: FloatingHostView | null = null;
  let forget: () => void = noop;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let deaths: number[] = [];

  let content: FloatingContent | null = null;
  let key = '';
  /** The last content the view said it had laid out, and its height; `null`: it draws nothing. */
  let drawn: { readonly key: string; readonly content: FloatingContent; readonly height: number } | null = null;
  let shown = false;
  /** The tab it was last on screen for. */
  let shownTab = 0;
  let bounds: FloatingRect | null = null;
  let placement = 0;
  let placedAt = 0;
  let entry: FloatingState['entry'] = { seq: 0, at: 'start' };
  let outside: FocusOutside = 'chrome';
  /** It is to be focused as soon as it is shown, up to this time: Find opened before it could be, or its focus comes back. */
  let focusUntil: number | null = null;
  /**
   * What has the focus in the view, and where it had come from. Only what covers the view (the palette, a sheet) leaves
   * this standing as it takes the focus away, and gives it back here when it closes, or up to `until` after that. Any
   * other way out ends it.
   */
  let held: { readonly tabId: number; readonly find: boolean; readonly promptId: string | null; readonly from: FocusOutside; readonly until: number } | null = null;
  let told = '';

  const state = (): FloatingState => ({ version: watch.version(), key, shown, placement, entry, find: content?.find ?? null, prompt: content?.prompt ?? null });
  const watch = createStateWatch(state);

  /** Wakes the view's poll if anything it is told has changed. */
  const publish = (): void => {
    const { version: _version, ...rest } = state();
    const next = JSON.stringify(rest);
    if (next === told) return;
    told = next;
    watch.bump();
    watch.wake();
  };

  /** The view, or what is around it, changed: whatever was armed is not. */
  const disturb = (): void => {
    placement += 1;
    placedAt = ctx.now();
  };

  const contentsOf = (of: FloatingHostView | null): FloatingHostView['webContents'] | null => {
    const contents = of?.webContents as FloatingHostView['webContents'] | undefined;
    return contents && !contents.isDestroyed() ? contents : null;
  };
  const isFocused = (): boolean => contentsOf(view)?.isFocused() === true;

  const hold = (from: FocusOutside): void => {
    held = content && { tabId: content.tabId, find: content.find !== null, promptId: content.prompt?.id ?? null, from, until: Infinity };
  };
  /** Whether the view is to have its focus back, and what had it is still there. */
  const holds = (want: FloatingContent): boolean =>
    held !== null && ctx.now() <= held.until && held.tabId === want.tabId && ((held.find && want.find !== null) || (held.promptId !== null && held.promptId === want.prompt?.id));

  const takeOut = (): void => {
    const win = ctx.window();
    if (!view || !shown) return;
    const hadFocus = isFocused();
    shown = false;
    held = held && ctx.covered() ? { ...held, until: Infinity } : null;
    disturb();
    if (!win || win.isDestroyed()) return;
    try {
      win.contentView.removeChildView(view as WebContentsView);
    } catch {
      // Already taken out by Electron.
    }
    if (hadFocus) ctx.restoreFocus(outside);
  };

  const drop = (): void => {
    clearTimeout(idle);
    idle = undefined;
    takeOut();
    const old = view;
    view = null;
    drawn = null;
    bounds = null;
    forget();
    forget = noop;
    contentsOf(old)?.close();
  };

  const make = (win: HostWindow): FloatingHostView | null => {
    if (!ctx.factory) return null;
    const now = ctx.now();
    deaths = deaths.filter((at) => now - at < REMAKE_WINDOW_MS);
    if (deaths.length >= MAX_REMAKES) return null;
    const made = ctx.factory.create();
    view = made;
    forget = ctx.factory.register(win, made);
    made.setBorderRadius(FLOATING_GEOMETRY.radius);
    const contents = made.webContents as unknown as NodeJS.EventEmitter;
    contents.on('before-input-event', (event: { preventDefault(): void }, input: KeyInput) => ctx.takeShortcut(event, input));
    const died = (): void => {
      if (view !== made) return;
      deaths.push(ctx.now());
      drop();
      host.sync();
      ctx.shownChanged();
    };
    // Focus moves between the page and the view: the press that brings it here can't be the one that allows.
    const focusMoved = (): void => {
      if (view === made) host.disturbed();
    };
    contents.on('focus', () => {
      if (view === made) hold(outside);
      focusMoved();
    });
    contents.on('blur', focusMoved);
    contents.on('render-process-gone', died);
    contents.on('destroyed', died);
    ctx.factory.load(made).catch(died);
    return made;
  };

  /** Whether the view can be on screen now: it draws this, or it draws nothing yet and Find is to open. */
  const ready = (want: FloatingContent): boolean => {
    if (drawn?.key === key) return true;
    if (!want.find) return false;
    // Find is open (or opening) in the same tab: a request coming or going changes what is under its field only.
    if (drawn === null) return want.prompt === null || (shown && shownTab === want.tabId);
    return drawn.content.tabId === want.tabId && drawn.content.find !== null;
  };

  const sync = (): void => {
    const win = ctx.window();
    if (!win || win.isDestroyed()) return;
    const want = ctx.content();
    const nextKey = want ? `${want.tabId}:${want.prompt?.id ?? ''}:${want.find ? 'find' : ''}` : '';
    if (nextKey !== key) disturb();
    if (!want || !holds(want)) held = null;
    if (!want || (!want.find && !held)) focusUntil = null;
    key = nextKey;
    content = want;
    // (It stays in the view as Find or the request goes and the other is still there.)
    if (want && isFocused()) hold(held?.from ?? outside);
    if (!want) {
      takeOut();
      drawn = null;
      if (view && idle === undefined) idle = setTimeout(drop, FLOATING_IDLE_MS);
      publish();
      return;
    }
    clearTimeout(idle);
    idle = undefined;
    const layout = ctx.layout();
    const host = view ?? (layout ? make(win) : null);
    if (!host || !layout) {
      takeOut();
      publish();
      return;
    }
    const wanted = drawn && drawn.content.tabId === want.tabId ? drawn.height : FLOATING_GEOMETRY.startHeight;
    const next = floatingBounds({ find: want.find !== null, prompt: want.prompt !== null }, wanted, layout, want.match);
    // Sized while it is still out of the window too, so it can be measured at its width.
    if (!sameRect(bounds, next)) {
      host.setBounds(next);
      bounds = next;
      disturb();
    }
    if (!ready(want)) takeOut();
    else if (!shown) {
      win.contentView.addChildView(host as WebContentsView);
      shown = true;
      disturb();
      if (focusUntil !== null && ctx.now() <= focusUntil) contentsOf(host)?.focus();
      focusUntil = null;
      if (held && !isFocused()) held = { ...held, until: ctx.now() + FLOATING_UNCOVER_MS };
    }
    if (shown) shownTab = want.tabId;
    publish();
  };

  const host: FloatingViewHost = {
    getState: state,
    watch: (sinceVersion, signal) => watch.watch(sinceVersion, signal),
    sync,

    measured(forKey, height) {
      if (content === null || forKey !== key || !view) return;
      if (drawn?.key === key && drawn.height === height) return;
      const [before, at] = [host.onScreen(), host.at()];
      drawn = { key, content, height };
      sync();
      if (host.onScreen() !== before || host.at() !== at) ctx.shownChanged();
    },

    raise() {
      const win = ctx.window();
      if (!shown || !view || !win || win.isDestroyed()) return;
      win.contentView.addChildView(view as WebContentsView);
      disturb();
    },

    disturbed() {
      if (!shown) return;
      disturb();
      publish();
    },

    onScreen: () => (!shown || !content ? null : content.prompt ? 'prompt' : 'find'),

    at: () => (shown && content ? bounds : null),

    isShownPrompt: (promptId) => content?.prompt?.id === promptId,

    allowCounts: ({ promptId, placement: seen }) => shown && drawn?.key === key && host.isShownPrompt(promptId) && seen === placement && ctx.now() - placedAt >= PROMPT_ARMING_DELAY_MS,

    cameFrom: () => (isFocused() || (held && focusUntil !== null && ctx.now() <= focusUntil) ? outside : null),

    focusFind(from) {
      if (!isFocused()) {
        outside = from;
        hold(from);
      }
      if (shown) contentsOf(view)?.focus();
      focusUntil = shown ? null : Infinity;
    },

    giveBack() {
      if (!held || !content || !holds(content)) return false;
      if (focusUntil !== null && ctx.now() <= focusUntil) return true;
      if (!shown && !ctx.covered()) return false;
      // (What covered it had the focus since; closing the view still goes back to where it was before.)
      outside = held.from;
      if (shown) contentsOf(view)?.focus();
      else focusUntil = ctx.now() + FLOATING_UNCOVER_MS;
      return true;
    },

    enter(at) {
      const contents = contentsOf(view);
      if (!shown || !contents) return false;
      entry = { seq: entry.seq + 1, at };
      outside = 'address';
      disturb();
      publish();
      contents.focus();
      return true;
    },

    leave(to) {
      if (!isFocused()) return;
      if (to === 'after' && ctx.focusPage()) return;
      ctx.focusAddressBar();
    },

    focusedOutside(where) {
      outside = where;
      focusUntil = null;
      if (where === 'page') held = null;
    },

    left() {
      host.focusedOutside('chrome');
      held = null;
    },

    isFocused,

    close: () => {
      content = null;
      key = '';
      held = null;
      drop();
      deaths = [];
    },
  };
  return host;
}
