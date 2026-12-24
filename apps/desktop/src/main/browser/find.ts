import { FIND_LIST_MAX, FIND_LOOK_AGAIN_MS, FIND_READ_LEAD_MS, FIND_RECT_TOLERANCE_PX, FIND_SETTLE_MS, FIND_TEXT_MAX_CHARS } from '@app/specs/browser-polish.spec';
import type { FloatingFind } from '@app/specs/floating-view.schema';
import type { FloatingRect } from '@app/specs/floating-view.spec';
import { runFindReader, type FindReading } from './find-reader';
import type { Tab, TabView } from './tab-model';

// Find in page: a part of the browser controller (spec `browser-polish.spec.ts`; acceptance
// `browser-polish.feature.md`, Find in page). Each tab keeps its own find bar: whether it is open, the
// text and case switch last run, and the latest `found-in-page` answer for the latest request. Main
// runs `webContents.findInPage` itself; the text comes from the floating view over `floating.search`
// and is never written into the page. Only Electron *types* are imported.
//
// The sentences (Matches in their sentences): before each find or step the reader (`find-reader.ts`) runs in the page,
// and the find goes once it has answered (or after `FIND_READ_LEAD_MS`). Sent together, the find often scrolled the
// page before the reader ran. So they see one document, and
// `settle` compares them: the list is shown only when the counts agree and the active match is in the
// same place. (Where Chromium has scrolled to it before it says where, the page is read once more.) Everything read lives in the tab's `Entry` and goes with it.

type TabContents = TabView['webContents'];

export interface TabFindContext {
  /** The browser state changed (bump and wake `watch`). */
  changed(): void;
  /** The tab's live WebContents while it shows a page (not empty, not behind an error or crash panel), else `null`. */
  pageContents(tab: Tab): TabContents | null;
}

export interface TabFinds {
  /** The floating view's `find` for `tab`: its open bar, else `null`. */
  state(tab: Tab | undefined): FloatingFind | null;
  isOpen(tab: Tab | undefined): boolean;
  /** Whether the tab shows a page to search. */
  canOpen(tab: Tab): boolean;
  /** Where the active match is in the page's view (px), as far as is known; the bar makes way for it. */
  matchAt(tab: Tab): FloatingRect | null;
  /**
   * Opens the tab's bar (or asks the chrome to focus it again: `focusSeq`); text kept from an earlier
   * bar is found again. `false` (nothing opened) for a tab that shows no page.
   */
  open(tab: Tab): boolean;
  /** A new find session for `text` (`''` stops the find); `false` if the tab's bar is not open. */
  query(tab: Tab, text: string, matchCase: boolean): boolean;
  /** The next or previous match; `false` without an open bar with text. */
  step(tab: Tab, forward: boolean): boolean;
  /** Steps to match `ordinal` of the list read as `reading`; `false` once that list is no longer the shown one. */
  goTo(tab: Tab, reading: number, ordinal: number): boolean;
  /** Closes the bar, clearing the page's find highlight (`stopFindInPage('clearSelection')`); `false` if it was not open. */
  close(tab: Tab): boolean;
  /** A new main-frame document committed in the tab: its bar closes. */
  navigated(tab: Tab): void;
  /** The page changed its address in place: a new route takes the list and the note away. */
  navigatedInPage(tab: Tab): void;
  /** The tab's view is gone (closed, destroyed): its bar closes. */
  released(tab: Tab): void;
  /** Listens to the tab's new view for `found-in-page`; answers what removes the listener. */
  wire(tab: Tab, view: TabView): () => void;
}

interface Entry {
  open: boolean;
  text: string;
  matchCase: boolean;
  matches: number;
  active: number;
  /** Chromium has counted this page's matches (`matches`, `active`). */
  counted: boolean;
  /** Where the active match was last known to be, in the page's view (px). */
  at: FloatingRect | null;
  focusSeq: number;
  /** The id `findInPage` answered for the latest request (`-1`: none); only its answers count. */
  request: number;
  /** The latest request's number of its own, for its reading (Chromium's ids are not known before the reading starts). */
  reading: number;
  /** What the reader answered for it; `undefined` while it is out. */
  read: FindReading | null | undefined;
  /** Whether the page was read again for `answer`. */
  again: boolean;
  /** Chromium's latest answer to it. */
  answer: FoundInPage | null;
  /** The page's address when it was made (`routeOf`). */
  route: string;
  quotes: FloatingFind['quotes'];
  list: FloatingFind['list'];
  /** The reading `list` came from. */
  listed: number;
  places: FloatingFind['places'];
  /** The search and count `list` and `places` were read for (`searchOf`). */
  readFor: string;
  settling: ReturnType<typeof setTimeout> | undefined;
  /** A look for the active match's place is out (`locate`); `again`: another one is wanted after it. */
  locating: { again: boolean } | null;
  /** The find that waits for its reading: `go` sends it now. */
  waiting: { go(): void; readonly timer: ReturnType<typeof setTimeout> } | null;
}

/** What `found-in-page` reports (Electron's `Result`). */
interface FoundInPage {
  readonly requestId?: unknown;
  readonly matches?: unknown;
  readonly activeMatchOrdinal?: unknown;
  /** Where the active match is, before or after the page scrolled to it, in the page's viewport (CSS px by the zoom). */
  readonly selectionArea?: unknown;
}

/** The address a document's content goes by: a fragment that isn't a route (`#/…`, `#!…`) is only a place in it. */
function routeOf(contents: TabContents): string {
  const [page = '', fragment = ''] = contents.getURL().split(/#(.*)/s);
  return /^[/!]/.test(fragment) ? `${page}#${fragment}` : page;
}

/** Chromium's `selectionArea`, if it is one. */
function rectOf(area: unknown): FloatingRect | null {
  if (typeof area !== 'object' || area === null) return null;
  const { x, y, width, height } = area as Record<string, unknown>;
  if (typeof x !== 'number' || typeof y !== 'number' || typeof width !== 'number' || typeof height !== 'number') return null;
  return { x, y, width, height };
}

/** Whether Chromium's active match is where the reader found it (`selectionArea` by the zoom, whole px). */
function samePlace(area: unknown, match: FindReading['matches'][number], zoom: number): boolean {
  const said = rectOf(area);
  if (!said) return false;
  const { x, y, width, height } = said;
  const [left, top, wide, high] = match.rect.map((side) => side * zoom) as [number, number, number, number];
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= FIND_RECT_TOLERANCE_PX;
  // A field has no range to measure: its match lies in its box.
  if (match.field) return x >= left - FIND_RECT_TOLERANCE_PX && y >= top - FIND_RECT_TOLERANCE_PX && x <= left + wide + FIND_RECT_TOLERANCE_PX && y <= top + high + FIND_RECT_TOLERANCE_PX;
  return near(x, left) && near(y, top) && near(width, wide) && near(height, high);
}

/** Whether `rect` lies in `box`, give or take what two measures of one place differ. */
const within = (rect: FloatingRect, box: FloatingRect): boolean =>
  rect.x >= box.x - FIND_RECT_TOLERANCE_PX && rect.y >= box.y - FIND_RECT_TOLERANCE_PX && rect.x + rect.width <= box.x + box.width + FIND_RECT_TOLERANCE_PX && rect.y + rect.height <= box.y + box.height + FIND_RECT_TOLERANCE_PX;

/**
 * Where Chromium says the active match is (`area`), if that agrees with the reading that found it at `match` and is on
 * screen (`view` is the page's size); else `null`, as it may be from before the page scrolled to it.
 */
function saidOnScreen(area: unknown, match: FloatingRect, [width, height]: readonly [number, number]): FloatingRect | null {
  const said = rectOf(area);
  return said && within(said, match) && within(said, { x: 0, y: 0, width, height }) ? said : null;
}

/**
 * Where Chromium's active match is now, one in a field that was at `before` when the page was read first and is at `now`.
 * Chromium says where the text itself is (`area`), which no script can: as it is if that is on screen; else from before
 * the page scrolled to it, and it has moved with its field. The field's own box only says that the match is in it.
 */
function placeInField(area: unknown, before: FloatingRect, now: FloatingRect, view: readonly [number, number]): FloatingRect {
  const stands = saidOnScreen(area, now, view);
  if (stands) return stands;
  const said = rectOf(area);
  if (!said) return now;
  const moved = { ...said, x: said.x + now.x - before.x, y: said.y + now.y - before.y };
  return within(moved, now) ? moved : now;
}

/** What a list belongs to: the search, and how many matches Chromium counted for it. */
const searchOf = (entry: Entry): string => JSON.stringify([entry.text, entry.matchCase, entry.matches]);

/** A count from an answer, or `previous` where it carries none (Chromium reports `-1` for "unchanged"). */
const count = (value: unknown, previous: number): number => (Number.isInteger(value) && (value as number) >= 0 ? (value as number) : previous);

export function createTabFinds(ctx: TabFindContext): TabFinds {
  const entries = new WeakMap<Tab, Entry>();
  /** One counter for every tab: a bar shown again after a tab switch never looks like a focus request. */
  let focusSeq = 0;
  /** One counter for every tab's readings, so an old list's number never names a new one. */
  let readings = 0;

  const entryOf = (tab: Tab): Entry => {
    let entry = entries.get(tab);
    if (!entry) {
      entry = { open: false, text: '', matchCase: false, matches: 0, active: 0, counted: false, at: null, focusSeq: 0, request: -1, reading: 0, read: null, again: false, answer: null, route: '', quotes: 'none', list: null, listed: 0, places: null, readFor: '', settling: undefined, locating: null, waiting: null };
      entries.set(tab, entry);
    }
    return entry;
  };

  const stop = (contents: TabContents | null): void => {
    try {
      contents?.stopFindInPage('clearSelection');
    } catch {
      // The page is going.
    }
  };

  const dropWaiting = (entry: Entry): void => {
    clearTimeout(entry.waiting?.timer);
    entry.waiting = null;
  };

  /** No match, and no answer to come: not of this page, or not any more. */
  const forgetCount = (entry: Entry): void => {
    dropWaiting(entry);
    entry.request = -1;
    entry.matches = 0;
    entry.active = 0;
    entry.counted = false;
    entry.at = null;
  };

  /** Forgets everything read from the page. */
  const forgetRead = (entry: Entry, quotes: Entry['quotes'] = 'none'): void => {
    clearTimeout(entry.settling);
    entry.settling = undefined;
    entry.reading = 0;
    entry.read = null;
    entry.answer = null;
    entry.quotes = quotes;
    entry.list = null;
    entry.listed = 0;
    entry.places = null;
  };

  /** Reads the page for the entry's text, and settles; an answer for an earlier search or step is dropped. Then `then`. */
  const readPage = (tab: Tab, entry: Entry, contents: TabContents, around: number, then?: () => void): void => {
    const { reading } = entry;
    entry.read = undefined;
    void runFindReader(contents, { text: entry.text, matchCase: entry.matchCase, around }).then((read) => {
      if (entry.reading !== reading) return;
      entry.read = read;
      then?.();
      settle(tab, entry);
    });
  };

  /**
   * Reads the page again for the place of the active match alone, now that it has scrolled to it. One at a time: how
   * often Chromium's answers change is the page's process's to say. A page with slow frames may not have scrolled yet:
   * while the match isn't on screen it is looked for again (`FIND_LOOK_AGAIN_MS`; `look`: how often it has been).
   */
  const locate = (tab: Tab, entry: Entry, look = 0): void => {
    if (entry.locating) {
      entry.locating.again = true;
      return;
    }
    const contents = ctx.pageContents(tab);
    if (!contents) return;
    const { reading, active, matches } = entry;
    const out = { again: false };
    entry.locating = out;
    void runFindReader(contents, { text: entry.text, matchCase: entry.matchCase, around: active }).then((read) => {
      entry.locating = null;
      // Another match, or another search, since: that one's place, if it is to be known at all.
      if (out.again && entry.quotes === 'shown' && (entry.active !== active || entry.matches !== matches || entry.reading !== reading)) return locate(tab, entry);
      if (entry.reading !== reading || entry.active !== active || entry.matches !== matches || ctx.pageContents(tab) !== contents) return;
      const zoom = contents.getZoomFactor();
      const placeIn = (reading: FindReading | null | undefined): FloatingRect | null => {
        const [x, y, width, height] = (reading?.total === matches ? (reading.matches[active - reading.from]?.rect ?? []) : []).map((side) => side * zoom);
        return x === undefined || y === undefined || width === undefined || height === undefined ? null : { x, y, width, height };
      };
      const [area, first] = [entry.answer?.selectionArea, entry.read];
      const [before, now] = [placeIn(first), placeIn(read)];
      const viewOf = ({ view: [width, height] }: FindReading): [number, number] => [width * zoom, height * zoom];
      // No second look (out of time, or the page has changed): what Chromium said stands, if it can be where the match is.
      if (!read || !now) entry.at = first && before ? saidOnScreen(area, before, viewOf(first)) : null;
      else entry.at = before && read.matches[active - read.from]!.field ? placeInField(area, before, now, viewOf(read)) : now;
      ctx.changed();
      const wait = FIND_LOOK_AGAIN_MS[look];
      if (!read || !now || !entry.at || wait === undefined) return;
      const [width, height] = viewOf(read);
      const seen = read.matches[active - read.from]!.field ? within(entry.at, { x: 0, y: 0, width, height }) : read.seen === active;
      if (seen) return;
      clearTimeout(entry.settling);
      entry.settling = setTimeout(() => locate(tab, entry, look + 1), wait);
    });
  };

  /** Compares the reading with Chromium's answer once both are in: the list, or why there is none. */
  const settle = (tab: Tab, entry: Entry): void => {
    const { read, answer } = entry;
    if (read === undefined || answer === null || entry.reading === 0) return;
    const contents = ctx.pageContents(tab);
    const agrees = read !== null && read.total === entry.matches;
    const match = agrees ? read.matches[entry.active - read.from] : undefined;
    clearTimeout(entry.settling);
    entry.settling = undefined;
    const finish = (quotes: Entry['quotes'], list: Entry['list'], places: Entry['places']): void => {
      entry.quotes = quotes;
      entry.list = list;
      entry.listed = list ? entry.reading : 0;
      entry.places = places;
      entry.readFor = searchOf(entry);
      // Where the match is, unless the page had yet to scroll to it: then it is looked for once more.
      const seen = quotes !== 'shown' || entry.again || read?.seen === entry.active;
      if (seen) entry.at = entry.matches === 0 ? null : rectOf(answer.selectionArea);
      ctx.changed();
      if (!seen) locate(tab, entry);
    };
    if (agrees && read.total === 0) return finish('none', null, read.places);
    if (agrees && match && contents && samePlace(answer.selectionArea, match, contents.getZoomFactor())) {
      const last = read.from + read.matches.length - 1;
      const from = Math.max(read.from, Math.min(entry.active - Math.floor(FIND_LIST_MAX / 2), last - FIND_LIST_MAX + 1));
      const rows = read.matches.slice(from - read.from, from - read.from + FIND_LIST_MAX).map((row) => row.sentence);
      return finish('shown', { from, rows }, read.places);
    }
    if (read === null) return finish('unavailable', null, null);
    // It may have said where the match is once the page had scrolled to it: the page is read as it stands now.
    if (!entry.again && contents) {
      entry.again = true;
      return readPage(tab, entry, contents, Math.max(1, entry.active));
    }
    // Chromium can answer more than once: this may be the first, partial one.
    entry.settling = setTimeout(() => finish(entry.matches === 0 ? 'none' : 'unavailable', null, null), FIND_SETTLE_MS);
  };

  /**
   * Runs the entry's text in the page (a new session, or a follow-up step); clears it for `''`. The
   * count and the list on screen stay together until Chromium answers (no flash of "No results").
   */
  const run = (tab: Tab, entry: Entry, options: { readonly findNext: boolean; readonly forward: boolean }, around: number): void => {
    const contents = ctx.pageContents(tab);
    const clear = (): void => {
      forgetCount(entry);
      forgetRead(entry);
    };
    if (entry.text === '' || !contents) {
      clear();
      stop(contents);
      return;
    }
    clearTimeout(entry.settling);
    entry.settling = undefined;
    readings += 1;
    entry.reading = readings;
    entry.answer = null;
    entry.route = routeOf(contents);
    entry.quotes = 'pending';
    // A search that a new one replaces needn't go; a step goes on from the one before it.
    if (options.findNext) dropWaiting(entry);
    else entry.waiting?.go();
    // (An answer to the last one isn't this one's.)
    entry.request = -1;
    const go = (): void => {
      dropWaiting(entry);
      try {
        entry.request = contents.findInPage(entry.text, { ...options, matchCase: entry.matchCase });
      } catch {
        clear();
        ctx.changed();
      }
    };
    const waiting = { go, timer: setTimeout(go, FIND_READ_LEAD_MS) };
    entry.waiting = waiting;
    readPage(tab, entry, contents, around, () => {
      if (entry.waiting === waiting) go();
    });
  };

  const shut = (tab: Tab): boolean => {
    const entry = entries.get(tab);
    if (!entry?.open) return false;
    entry.open = false;
    forgetCount(entry);
    forgetRead(entry);
    return true;
  };

  return {
    state(tab) {
      const entry = tab ? entries.get(tab) : undefined;
      if (!tab || !entry?.open) return null;
      return { tabId: tab.id, text: entry.text, matchCase: entry.matchCase, matches: entry.matches, active: entry.active, counted: entry.counted, focusSeq: entry.focusSeq, quotes: entry.quotes, reading: entry.listed, list: entry.list, places: entry.places };
    },

    isOpen: (tab) => tab !== undefined && entries.get(tab)?.open === true,

    canOpen: (tab) => ctx.pageContents(tab) !== null,

    matchAt: (tab) => entries.get(tab)?.at ?? null,

    open(tab) {
      if (!ctx.pageContents(tab)) return false;
      const entry = entryOf(tab);
      focusSeq += 1;
      entry.focusSeq = focusSeq;
      if (!entry.open) {
        entry.open = true;
        run(tab, entry, { findNext: true, forward: true }, 1);
      }
      ctx.changed();
      return true;
    },

    query(tab, text, matchCase) {
      const entry = entries.get(tab);
      if (!entry?.open) return false;
      entry.text = [...text].slice(0, FIND_TEXT_MAX_CHARS).join('');
      entry.matchCase = matchCase;
      run(tab, entry, { findNext: true, forward: true }, 1);
      ctx.changed();
      return true;
    },

    step(tab, forward) {
      const entry = entries.get(tab);
      if (!entry?.open || entry.text === '' || !ctx.pageContents(tab)) return false;
      run(tab, entry, { findNext: false, forward }, entry.active + (forward ? 1 : -1));
      ctx.changed();
      return true;
    },

    goTo(tab, reading, ordinal) {
      const entry = entries.get(tab);
      const contents = ctx.pageContents(tab);
      if (!entry?.open || !contents || entry.quotes !== 'shown' || !entry.list || entry.listed !== reading) return false;
      // From one row to another: the counts are the page's process's word, and say how many finds a click is.
      const { from, rows } = entry.list;
      const listed = (match: number): boolean => match >= from && match < from + rows.length;
      if (!listed(ordinal) || !listed(entry.active)) return false;
      const ahead = (ordinal - entry.active + entry.matches) % entry.matches;
      const forward = ahead <= entry.matches - ahead;
      // Already there: once round, or on and back, so the page scrolls to it again.
      const moves = ahead === 0 ? (entry.matches === 1 ? [true] : [true, false]) : Array.from({ length: forward ? ahead : entry.matches - ahead }, () => forward);
      if (moves.length > FIND_LIST_MAX) return false;
      entry.waiting?.go();
      try {
        for (const move of moves.slice(0, -1)) contents.findInPage(entry.text, { findNext: false, forward: move, matchCase: entry.matchCase });
      } catch {
        return false;
      }
      run(tab, entry, { findNext: false, forward: moves.at(-1)! }, ordinal);
      ctx.changed();
      return true;
    },

    close(tab) {
      if (!shut(tab)) return false;
      stop(ctx.pageContents(tab));
      ctx.changed();
      return true;
    },

    navigated(tab) {
      if (shut(tab)) ctx.changed();
    },

    navigatedInPage(tab) {
      const entry = entries.get(tab);
      const contents = ctx.pageContents(tab);
      if (!entry?.open || entry.text === '' || !contents || entry.quotes === 'moved' || routeOf(contents) === entry.route) return;
      // An answer still to come was counted in what was there before.
      forgetCount(entry);
      forgetRead(entry, 'moved');
      ctx.changed();
    },

    released(tab) {
      shut(tab);
    },

    wire(tab, view) {
      const emitter = view.webContents as unknown as NodeJS.EventEmitter;
      const listener = (_event: unknown, result: FoundInPage): void => {
        const entry = entries.get(tab);
        if (!entry?.open || tab.view !== view || result?.requestId !== entry.request) return;
        const matches = count(result.matches, entry.matches);
        const active = Math.min(count(result.activeMatchOrdinal, entry.active), matches);
        entry.answer = result;
        entry.again = false;
        const same = matches === entry.matches && active === entry.active;
        entry.matches = matches;
        entry.active = active;
        const first = !entry.counted;
        entry.counted = true;
        if (matches === 0) entry.at = null;
        settle(tab, entry);
        // Not settled yet, and what is on screen was read for another search or count: it doesn't stand under this one.
        const outdated = (entry.list !== null || entry.places !== null) && entry.readFor !== searchOf(entry);
        if (outdated) {
          entry.quotes = 'pending';
          entry.list = null;
          entry.listed = 0;
          entry.places = null;
        }
        if (!same || first || outdated) ctx.changed();
      };
      emitter.on('found-in-page', listener);
      return () => emitter.off('found-in-page', listener);
    },
  };
}
