/**
 * Screenshots of a tab's page (Phase 6 Task 5; acceptance `screenshot.feature.md`; storage is the
 * `ci_screenshots` table of `capture-db.spec.ts`). Plain values and types with no Zod, so the chrome
 * renderer can use them; the Zod schemas of the procedures' inputs and answers are
 * `screenshot.schema.ts` (main and the IPC contract), each `satisfies` a type here.
 *
 * A screenshot is taken by main from the tab's own WebContents (`capturePage`): the visible viewport,
 * the whole page (stitched from viewport captures while the page is scrolled), or an area the user
 * drags out on the page. The scripts that read the page's size, scroll it and draw the area selector
 * run only in `SCREENSHOT_WORLD_ID`. The PNG is written under the profile directory and named by its
 * own SHA-256; no procedure ever takes a path, a file name or a hash.
 *
 * Honesty notes (what the page can observe): a full page scrolls it, and the page can see the
 * scrolling (`FULL_PAGE_SCROLL_NOTE`). While an area is selected the page can see the overlay's host
 * element (not inside its closed shadow root), and the drag's pointer events in their capture phase,
 * retargeted to that host, before the overlay stops them; it cannot select, move or end a selection
 * (only trusted input does), and it cannot keep Esc from cancelling (main hears it first).
 */
import { LOCATION_TAB_REFUSAL_MESSAGE } from './location-profiles.spec';
import type { ScreenshotKind } from './capture-db.spec';
import type { SearchParams } from './serp-search-params.schema';
import type { RenderProfile } from './render-profile.spec';

/**
 * The isolated world the screenshot scripts run in (measure, scroll and settle, restore the scroll,
 * the area selector and its cancel). Phase 6 owns `1_600`–`1_602`; no other script uses this one.
 */
export const SCREENSHOT_WORLD_ID = 1_601;

/**
 * The directory in `<userData>/<CAPTURES_DIR_NAME>` (`capture-db.spec.ts`) holding screenshot files,
 * each named `<sha256>.png` (and, after a crash mid-write, `<sha256>.png.tmp-<16 hex>` leftovers).
 * Created `0700`; files `0600`.
 */
export const SCREENSHOTS_DIR_NAME = 'screenshots' as const;

/** The bounds of a screenshot, its stored file and the images the chrome is shown. */
export const SCREENSHOT_LIMITS = {
  /** Tallest stitched full page, in device pixels; a taller page is cut there (`truncated`). */
  maxStitchedHeightPx: 16_384,
  /** Most pixels (width × height, device pixels) in one stitched full page; past it the page is cut (`truncated`). */
  maxPixels: 64_000_000,
  /** Most viewport captures one full page is stitched from; past them the page is cut (`truncated`). */
  maxSegments: 40,
  /** Largest PNG kept (bytes); a larger one is refused (`too-large`), and nothing is written. */
  maxPngBytes: 50 * 1_024 * 1_024,
  /** Animation frames a full page waits for after each scroll before the segment is captured. */
  segmentSettleFrames: 2,
  /** Longest wait for one scroll to settle (ms); past it the segment is captured as it is. */
  segmentTimeoutMs: 3_000,
  /** Longest a whole full-page screenshot may take (ms); past it, it fails (`capture-failed`) and the scroll is restored. */
  fullPageDeadlineMs: 30_000,
  /** Longest an area selection waits for the user's drag (ms); past it, it is cancelled. */
  areaTimeoutMs: 60_000,
  /** Smallest selected area's width and height (CSS px); a smaller drag (a click) selects nothing and the selection goes on. */
  minAreaCssPx: 4,
  /** Width of a gallery thumbnail (px); never upscaled. */
  thumbWidth: 320,
  /** Tallest gallery thumbnail (px): a taller shot's thumbnail shows its top only. */
  thumbMaxHeight: 480,
  /** Widest preview (px); a larger shot is scaled down to fit, never up. */
  previewMaxWidth: 1_600,
  /** Tallest preview (px); a larger shot is scaled down to fit, never up. */
  previewMaxHeight: 4_000,
  /** The preview's JPEG quality (0–100). */
  previewJpegQuality: 82,
  /**
   * Longest `data:` URL `screenshots.image` answers (characters): a preview that would be longer is
   * encoded again at a lower quality, then smaller, until it fits.
   */
  maxImageDataUrlChars: 8_000_000,
  /** Thumbnails kept in main's memory, most recently used first (made when a screenshot is taken). */
  thumbnailCacheEntries: 64,
} as const;
/** `SCREENSHOT_LIMITS`' shape, any values (tests use tighter ones). */
export type ScreenshotLimits = { readonly [K in keyof typeof SCREENSHOT_LIMITS]: number };

/**
 * Why a screenshot was not taken (`TakeScreenshotAnswer`):
 * - `no-tab`: the id names no open tab (or the tab has no page view);
 * - `not-active`: only the tab in front is captured;
 * - `no-page`: the tab shows no web page (`http(s)`);
 * - `busy`: a screenshot of this tab is already being taken;
 * - `cancelled`: the area selection ended without an area (Esc, Cancel, its timeout), or while the
 *   screenshot was taken the page navigated, the tab closed or another tab was brought to the front;
 * - `too-large`: the PNG is over `maxPngBytes`;
 * - `capture-failed`: the page could not be captured, measured or scrolled, or the full page ran
 *   past its deadline;
 * - `store-failed`: the file or its row could not be written;
 * - `no-project`: the project does not exist or was deleted;
 * - `tab-emulation-on` (Phase 11 Task 6, Decision 8): the tab's overrides (`TabOverrides`) are on
 *   now, or its document was loaded under overrides (`TabState.loadedUnderOverrides`), or the tab's
 *   override revision changed (or the marker got set) while the screenshot was taken: refused before
 *   it is persisted, so no row and no file are kept. A screenshot reads the live page, so the audit's
 *   stamp is not consulted. The service learns this through `ScreenshotTabs.overridesOn?` (live
 *   overrides or the marker; absent: off) and `ScreenshotTabs.overridesRevision?` (absent: no
 *   revision check). Project runs' tabs have default overrides and are never refused this way.
 * - `location-tab` (Phase 12 Task 10b, Decision 11; `location-profiles.spec.ts`): the tab goes
 *   through a location profile's proxy (`TabState.location`) and the page's search parameters do not
 *   carry `location` (it is not a result page the SERP service read with the tab's location). Location
 *   reaches a stored row only through its `search_params`, so any other page would read as the user's
 *   own connection: refused before anything is stored. The service learns the tab's location through
 *   `ScreenshotTabs.locationOf?` (absent: none), filled from `TabState.location`. A home tab is never
 *   refused this way.
 */
export const SCREENSHOT_REFUSALS = ['no-tab', 'not-active', 'no-page', 'busy', 'cancelled', 'too-large', 'capture-failed', 'store-failed', 'no-project', 'tab-emulation-on', 'location-tab'] as const;
export type ScreenshotRefusal = (typeof SCREENSHOT_REFUSALS)[number];

/** How the Changes panel explains a refusal (frost's own wording). */
export const SCREENSHOT_REFUSAL_MESSAGES: Readonly<Record<ScreenshotRefusal, string>> = {
  'no-tab': 'That tab is no longer open.',
  'not-active': 'Only the tab in front can be captured.',
  'no-page': 'Open a web page to take a screenshot of it.',
  busy: 'A screenshot of this page is already being taken.',
  cancelled: 'Screenshot cancelled.',
  'too-large': 'This screenshot is too large to keep.',
  'capture-failed': 'The page could not be captured. Reload it and try again.',
  'store-failed': 'The screenshot could not be saved.',
  'no-project': 'That project no longer exists.',
  'tab-emulation-on': 'This tab has CSS, cookies or location changed. Set them back to normal, reload the page, then take the screenshot.',
  'location-tab': LOCATION_TAB_REFUSAL_MESSAGE,
};

/** Said beside Full page: the page is scrolled to be captured, and the page itself can tell. */
export const FULL_PAGE_SCROLL_NOTE = 'Full page scrolls the page to capture it; the page can see the scrolling.';

/** Shown while an area is being selected on the page. */
export const AREA_SELECT_HINT = 'Drag on the page to select an area · Esc to cancel';

/** How each kind is named (buttons, gallery entries, palette actions). */
export const SCREENSHOT_KIND_LABELS: Readonly<Record<ScreenshotKind, string>> = {
  viewport: 'Viewport',
  full: 'Full page',
  area: 'Area',
};

/** The two images of a stored screenshot the chrome can ask for: a gallery thumbnail and a larger preview. */
export const SCREENSHOT_IMAGE_SIZES = ['thumb', 'preview'] as const;
export type ScreenshotImageSize = (typeof SCREENSHOT_IMAGE_SIZES)[number];

// ---- Inputs ------------------------------------------------------------------------------------

/** `screenshots.take`: the tab (it must be the active one), the kind, and the project (default Unfiled). */
export interface TakeScreenshotInput {
  tabId: number;
  kind: ScreenshotKind;
  projectId?: string;
}

/** Where a newest-first page of screenshots continues: after this one. */
export interface ScreenshotsCursor {
  createdAt: number;
  id: string;
}

/** `screenshots.list`: screenshots of a page and/or a project (either may be left out), newest first. */
export interface ScreenshotsInput {
  url?: string;
  projectId?: string;
  cursor?: ScreenshotsCursor;
  limit?: number;
}

/** `screenshots.image`: one stored screenshot's thumbnail or preview. */
export interface ScreenshotImageInput {
  id: string;
  size: ScreenshotImageSize;
}

/** `screenshots.reveal` and `screenshots.copy`: one stored screenshot, by its row id. */
export interface ScreenshotIdInput {
  id: string;
}

/** `screenshots.cancelArea`: ends the tab's pending area selection. */
export interface CancelAreaInput {
  tabId: number;
}

// ---- Answers -----------------------------------------------------------------------------------

/** An `area` screenshot's selected rectangle, in CSS px of the page's viewport (whole pixels). */
export interface ScreenshotRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * A screenshot: saved (its row id, kind, pixel size, PNG bytes, and `truncated` when a full page was
 * cut at a cap), or refused.
 */
export type TakeScreenshotAnswer =
  | { status: 'saved'; id: string; kind: ScreenshotKind; width: number; height: number; bytes: number; truncated: boolean }
  | { status: 'refused'; reason: ScreenshotRefusal };

/** One stored screenshot as the chrome and the read API see it: no path, no file name, no hash. */
export interface ScreenshotEntry {
  id: string;
  projectId: string;
  pageUrl: string;
  /** The capture (Task 6's capture run) it was taken with; `null` for one the user took. */
  captureId: string | null;
  kind: ScreenshotKind;
  /** The selected area of an `area` screenshot; `null` for the other kinds. */
  rect: ScreenshotRect | null;
  width: number;
  height: number;
  /** The PNG file's size. */
  bytes: number;
  /** Viewport captures it is made of (1 but for a full page). */
  segments: number;
  renderProfile: RenderProfile | null;
  searchParams: SearchParams | null;
  createdAt: number;
  /**
   * Phase 11 Task 7: the screenshot this one is an edited copy of (its row id), from the local-only
   * `screenshot_edits` table (`capture-db.spec.ts`); `null` for one that was taken, and on another
   * device (the link is not synced). The source may no longer exist: an edit whose source has since
   * been purged still names it (and is still an edited copy).
   */
  editedFrom: string | null;
}

/**
 * One page of the screenshots. `skipped` (only when so): one on this page does not read back and is
 * left out. `failed` (only when so): the database could not be read, and the empty answer says nothing.
 */
export interface ScreenshotsAnswer {
  screenshots: ScreenshotEntry[];
  next: ScreenshotsCursor | null;
  skipped?: true;
  failed?: true;
}

/** A `data:image/png;base64,…` or `data:image/jpeg;base64,…` URL, or `null` (no such screenshot, or its file is missing or does not match its hash). */
export type ScreenshotImageAnswer = string | null;

// ---- Editing a screenshot (Phase 11 Task 7, Decision 9; acceptance `screenshot.feature.md`, Editing) ----
//
// The editor works on a screenshot's preview. The chrome draws only the annotation layer: on Save it
// renders the ops alone onto a transparent PNG exactly the size of the crop (or of the whole
// screenshot without one) in the screenshot's own pixels, with no page pixels in it, and sends that
// overlay with the crop and the ops. Main reads the source by its row id (its file checked against
// its hash), checks the overlay (a `data:image/png;base64,` URL within `maxOverlayBytes`, a PNG whose
// header names the expected size, which decodes to it), crops the source, alpha-composites the overlay
// over it (pure TypeScript over premultiplied BGRA, only within the overlay's non-transparent bounds),
// encodes a new PNG and stores it as a **new** screenshot (a new hash-named file and a new
// `ci_screenshots` row: the source's project, page, kind, area, segments, render profile and search
// parameters, `capture_id` null) plus a local-only `screenshot_edits` row linking it to its source.
// The source file and row never change; the overlay is never stored as sent.

/** The editor's tools: draw an arrow, a box (outline or filled) or a line of text; crop. */
export const SCREENSHOT_EDIT_TOOLS = ['arrow', 'box', 'text', 'crop'] as const;
export type ScreenshotEditTool = (typeof SCREENSHOT_EDIT_TOOLS)[number];

/** The six colours an annotation can have (CSS hex). */
export const SCREENSHOT_EDIT_COLORS = ['#e5484d', '#f5a524', '#ffe629', '#30a46c', '#0090ff', '#111111'] as const;
export type ScreenshotEditColor = (typeof SCREENSHOT_EDIT_COLORS)[number];

/** How each colour is named (its swatch's label). */
export const SCREENSHOT_EDIT_COLOR_LABELS: Readonly<Record<ScreenshotEditColor, string>> = {
  '#e5484d': 'Red',
  '#f5a524': 'Orange',
  '#ffe629': 'Yellow',
  '#30a46c': 'Green',
  '#0090ff': 'Blue',
  '#111111': 'Black',
};

/** How each tool is named (its button). */
export const SCREENSHOT_EDIT_TOOL_LABELS: Readonly<Record<ScreenshotEditTool, string>> = {
  arrow: 'Arrow',
  box: 'Box',
  text: 'Text',
  crop: 'Crop',
};

export const SCREENSHOT_EDIT_LIMITS = {
  /** Most steps the editor keeps (drawings and crops, undo history included), and most ops one save sends. */
  maxOps: 200,
  /** Largest overlay PNG main accepts (bytes, decoded from its base64). */
  maxOverlayBytes: 8 * 1_024 * 1_024,
  /** Longest text annotation (UTF-16 code units). */
  maxTextChars: 200,
  /** Largest coordinate an op or a crop may name (screenshot pixels). */
  maxCoordinate: 65_535,
  /** An op's size: the stroke width of an arrow or a box outline, the font size of a text (screenshot pixels). */
  minOpSize: 1,
  maxOpSize: 512,
  /**
   * The largest overlay the chrome draws (Open question 9, measured in Electron 45: a 2D canvas of up
   * to 16,384 × 16,384 pixels encodes, one pixel more of area does not; a side of 32,767 works). A
   * crop past either is refused in the editor with `SCREENSHOT_EDIT_TOO_BIG_NOTE`; no screenshot frost
   * takes reaches them (a full page stops at `SCREENSHOT_LIMITS.maxPixels`).
   */
  maxOverlaySide: 32_767,
  maxOverlayPixels: 16_384 * 16_384,
} as const;

/** The only overlay `data:` URL prefix main accepts. */
export const SCREENSHOT_OVERLAY_PREFIX = 'data:image/png;base64,' as const;

/** Longest overlay `data:` URL (characters): the prefix and `maxOverlayBytes` in base64, checked before anything is decoded. */
export const MAX_OVERLAY_DATA_URL_CHARS = SCREENSHOT_OVERLAY_PREFIX.length + 4 * Math.ceil(SCREENSHOT_EDIT_LIMITS.maxOverlayBytes / 3);

/**
 * A saved edit's outcome (`busy` appended by the security review):
 * - `saved`: the new screenshot's row id and size;
 * - `no-source`: no such screenshot, its file is missing or does not match its hash, it does not
 *   decode to its recorded size, or it was purged (or its project deleted) while the edit was saved;
 * - `invalid`: the crop is not inside the screenshot, or the overlay is not a PNG of the crop's size
 *   (by its header and decoded), or it does not decode;
 * - `too-large`: the overlay is over `maxOverlayBytes`, or the new PNG over `SCREENSHOT_LIMITS.maxPngBytes`;
 * - `store-failed`: the file or its rows could not be written;
 * - `busy`: another edit is being saved (main saves one at a time: each holds decoded bitmaps).
 */
export const SCREENSHOT_EDIT_RESULTS = ['saved', 'no-source', 'invalid', 'too-large', 'store-failed', 'busy'] as const;
export type ScreenshotEditResult = (typeof SCREENSHOT_EDIT_RESULTS)[number];

/** How the editor says each outcome (frost's own wording). */
export const SCREENSHOT_EDIT_RESULT_MESSAGES: Readonly<Record<ScreenshotEditResult, string>> = {
  saved: 'Saved as a new screenshot. The original is unchanged.',
  'no-source': 'The original screenshot is no longer there.',
  invalid: 'The edit could not be applied to this screenshot.',
  'too-large': 'The edited screenshot is too large to keep.',
  'store-failed': 'The edited screenshot could not be saved.',
  busy: 'Another edited screenshot is being saved. Try again in a moment.',
};

/** Said once a copy is saved, when the drawing changed while it was being saved: the copy is of what Save was pressed on. */
export const SCREENSHOT_EDIT_SAVED_BEFORE_NOTE = 'Saved as a new screenshot, without what changed since you pressed Save.';

/** Said in the editor when a crop is too large for the chrome to draw its overlay (Open question 9). */
export const SCREENSHOT_EDIT_TOO_BIG_NOTE = 'This area is too large to annotate. Crop it smaller first.';

/** Said in the editor when it holds `maxOps` steps. */
export const SCREENSHOT_EDIT_FULL_NOTE = 'This screenshot holds as many edits as it can. Undo some, or save it.';

/** A point in screenshot pixels. */
export interface ScreenshotEditPoint {
  x: number;
  y: number;
}

/**
 * One annotation, in the source screenshot's pixels (whole pixels; not relative to the crop):
 * an arrow from a point to another, a box (an outline of `size` px, or `filled`), or a line of text
 * whose top-left is `at` and whose font is `size` px.
 */
export type ScreenshotEditOp =
  | { tool: 'arrow'; color: ScreenshotEditColor; size: number; from: ScreenshotEditPoint; to: ScreenshotEditPoint }
  | { tool: 'box'; color: ScreenshotEditColor; size: number; rect: ScreenshotRect; filled: boolean }
  | { tool: 'text'; color: ScreenshotEditColor; size: number; at: ScreenshotEditPoint; text: string };

/**
 * `screenshots.saveEdit`: the screenshot edited (its row id), the crop (screenshot pixels; `null`:
 * the whole screenshot), the overlay (`SCREENSHOT_OVERLAY_PREFIX` + base64 PNG, exactly the crop's
 * size) and the ops it was drawn from.
 */
export interface SaveScreenshotEditInput {
  sourceId: string;
  crop: ScreenshotRect | null;
  overlay: string;
  ops: ScreenshotEditOp[];
}

export type SaveScreenshotEditAnswer =
  | { status: 'saved'; id: string; width: number; height: number; bytes: number }
  | { status: Exclude<ScreenshotEditResult, 'saved'> };
