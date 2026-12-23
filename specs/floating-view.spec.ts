/**
 * The floating view (acceptance `floating-view.feature.md`; `docs/plans/surface-polish.md`, Decision 2): the
 * one small view that may float over the page. It holds the Find Bar and the Permission Prompt Bar of the
 * visible tab, and nothing else. Implemented by `apps/desktop/src/main/browser/floating-view.ts` (its life,
 * its place, what it shows, the last word on Allow), `createFloatingView` in `apps/desktop/src/main/window.ts`
 * (the hardened factory), `packages/ipc-contract` (`floating.*` and the sender guard) and
 * `apps/desktop/src/renderer/floating/` (its own page). Plain values and pure functions with no Zod, so the
 * view's page can import them (strict Trusted Types); the schemas are in `floating-view.schema.ts`.
 */
import { APP_ENTRY_URL } from './app-protocol.spec';

/** The view's own document, served like the chrome's (same CSP, same `app://app` origin). */
export const FLOATING_VIEW_FILE = 'floating.html' as const;
export const FLOATING_VIEW_URL = `${APP_ENTRY_URL}${FLOATING_VIEW_FILE}` as const;

/**
 * Every procedure the floating view may call: exactly the `floating` router. The sender guard refuses it
 * everything else, and refuses these to every other sender, the chrome included (`ipc-sender.spec.ts`).
 */
export const FLOATING_PROCEDURES = [
  'floating.watch',
  'floating.measured',
  'floating.leave',
  'floating.search',
  'floating.step',
  'floating.goTo',
  'floating.closeFind',
  'floating.answerPermission',
] as const;
export type FloatingProcedure = (typeof FLOATING_PROCEDURES)[number];

export function isFloatingProcedure(path: unknown): path is FloatingProcedure {
  return typeof path === 'string' && (FLOATING_PROCEDURES as readonly string[]).includes(path);
}

/** With nothing to show for this long, the view's WebContents is closed; until then it is reused, empty. */
export const FLOATING_IDLE_MS = 60_000;

/**
 * The geometry, in CSS px = DIP of the window's content. The view is `width` wide, down to `minWidth` where the
 * page or the window has less; `inset` from the page's corner (Find) and the window's edges. The permission
 * card starts at `cardTop`, right under the chrome row (`--h-chrome`), so it lies over the tab strip: a part of
 * the window no page can draw in. `findHeight` caps the Find panel (it scrolls inside); `minRoom` is what
 * either gets in a page shorter than that, still inside the window. `radius` is the card's corner.
 */
export const FLOATING_GEOMETRY = { width: 348, minWidth: 280, inset: 8, cardTop: 56, findHeight: 420, minRoom: 240, radius: 12, startHeight: 44 } as const;

/**
 * How long the view waits to be uncovered: for the focus it is to get back when what covered it closes, and to open
 * Find once the chrome has cleared the page. After that neither happens, so focus is never taken from what came since.
 */
export const FLOATING_UNCOVER_MS = 1_000;

/** Find is kept this far from the match it makes way for. */
export const FLOATING_MATCH_GAP = 4;

/** The longest content height the view may report; main clamps to the room there is anyway. */
export const FLOATING_MAX_MEASURED_HEIGHT = 10_000;

export interface FloatingRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface FloatingLayout {
  /** The window's content size. */
  readonly window: readonly [width: number, height: number];
  /** The page area, clamped to the window (`clampPageBounds`). */
  readonly page: FloatingRect;
  /** Where the Address Bar starts, as the chrome reports it; `null`: at the page. */
  readonly addressX: number | null;
}

const between = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

/**
 * Where the view goes. Its content has one say, the height it needs; the place, the width and the most it may
 * take are main's. With Find open the view is Find's, at the page's top right corner, and a permission request
 * is asked in it, under the field; alone, the request hangs under the Address Bar. `match`: what of the active match
 * is in view, in the window. Only Find makes way for it (`clearOf`), and never with a request in it: where a match
 * is, is the page's to say, and the page has no say in where the answers are.
 */
export function floatingBounds(shows: { readonly find: boolean; readonly prompt: boolean }, wanted: number, layout: FloatingLayout, match: FloatingRect | null = null): FloatingRect {
  const { width: full, minWidth, inset, cardTop, findHeight, minRoom } = FLOATING_GEOMETRY;
  const [windowWidth, windowHeight] = layout.window;
  const { page } = layout;
  const widest = Math.max(1, windowWidth - 2 * inset);
  const width = Math.round(Math.min(widest, shows.find ? between(page.width - 2 * inset, minWidth, full) : full));
  const left = shows.find ? page.x + page.width - inset - width : (layout.addressX ?? page.x);
  const top = shows.find ? page.y + inset : cardTop;
  const x = Math.round(between(left, Math.min(inset, windowWidth - width), Math.max(0, windowWidth - inset - width)));
  const y = Math.round(between(top, 0, Math.max(0, windowHeight - 1)));
  const toWindow = Math.max(1, windowHeight - y - inset);
  // A request is never held to the page's height: its answers have to be in view.
  const room = shows.prompt ? toWindow : Math.min(findHeight, toWindow, Math.max(minRoom, page.height - 2 * inset));
  const normal = { x, y, width, height: Math.round(between(wanted, 1, room)) };
  return shows.find && !shows.prompt && match !== null ? clearOf(match, normal, layout) : normal;
}

/**
 * Find's place off `match`: its own when they don't meet; else the first of the page's other corners where all of it
 * is clear (the other top one first: its field stays where it is as its list grows); else, in a page too small for
 * that, the corner with the most room above or below the match, and Find scrolls inside. Where nothing is clear, its own.
 */
function clearOf(match: FloatingRect, normal: FloatingRect, { window: [windowWidth, windowHeight], page }: FloatingLayout): FloatingRect {
  const { inset, startHeight } = FLOATING_GEOMETRY;
  const { y: top, width, height } = normal;
  const [above, below] = [match.y - FLOATING_MATCH_GAP, match.y + match.height + FLOATING_MATCH_GAP];
  const across = (x: number): boolean => x < match.x + match.width + FLOATING_MATCH_GAP && match.x - FLOATING_MATCH_GAP < x + width;
  if (!across(normal.x) || top >= below || top + height <= above) return normal;
  const left = Math.round(between(page.x + inset, 0, Math.max(0, windowWidth - width)));
  const bottom = Math.floor(Math.min(page.y + page.height, windowHeight) - inset);
  const corners = [
    { x: normal.x, room: above - top, atTop: true },
    { x: left, room: across(left) ? above - top : height, atTop: true },
    { x: normal.x, room: bottom - Math.max(below, top), atTop: false },
    { x: left, room: bottom - (across(left) ? Math.max(below, top) : top), atTop: false },
  ].map((corner) => ({ ...corner, room: Math.min(height, Math.floor(corner.room)) }));
  const best = corners.reduce((most, corner) => (corner.room > most.room ? corner : most));
  if (best.room < Math.min(startHeight, height)) return normal;
  return { x: best.x, y: best.atTop ? top : bottom - best.room, width, height: best.room };
}

/** The keyboard way out of the view: back to the Address Bar, or on to the page. */
export const FLOATING_LEAVES = ['before', 'after'] as const;
export type FloatingLeave = (typeof FLOATING_LEAVES)[number];
/** The keyboard way in, from the chrome: at the view's start (Tab) or its end (Shift+Tab). */
export const FLOATING_ENTRIES = ['start', 'end'] as const;
export type FloatingEntry = (typeof FLOATING_ENTRIES)[number];

/** The chrome's stop after the Address Bar while the view shows (moving on to it enters the view). */
export const FLOATING_STOP_LABELS = { prompt: 'Go to the permission request', find: 'Go to find in page' } as const;
/** Added to the chrome's announcement of a request. */
export const FLOATING_PROMPT_HINT = 'Press Tab from the address bar to answer.' as const;
