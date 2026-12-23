import { inlineDiffs, type InlineDiffs } from '@app/change-intel';
import type { SeoAuditResponse } from '@app/seo-core';
// Type-only from browser.spec (its Zod schemas must stay out of this bundle: strict Trusted Types).
import type { TabState } from '@app/specs/browser.spec';
import { SERP_DEVICE_LABELS } from '@app/specs/serp.spec';
import { DIFF_REGIONS, DIFF_REGION_LABELS, type Change, type ChangeCounts, type ChangeKind, type DiffField, type DiffRegion, type InlineSegment, type SnapshotDiff } from '@app/specs/capture.spec';
// Type-only: the schema file holds Zod, which must stay out of the chrome's bundle (strict Trusted Types).
import type { SearchParams } from '@app/specs/serp-search-params.schema';
import { MAX_HISTORY_PAGE, type ScreenshotKind } from '@app/specs/capture-db.spec';
import { auditedSinceLoad, CAPTURE_REFUSAL_MESSAGES, type CaptureAnswer, type CaptureInput, type DiffSummary, type HistoryVersion } from '@app/specs/changes.spec';
import { isWebUrl } from '@app/specs/web-url.spec';
import { QUICK_RENDER_PROFILES, isDefaultRenderProfile, renderProfileSummary, sameRenderProfile, type RenderProfile } from '@app/specs/render-profile.spec';
import { SCREENSHOT_KIND_LABELS, SCREENSHOT_REFUSAL_MESSAGES, type ScreenshotEntry, type TakeScreenshotAnswer, type TakeScreenshotInput } from '@app/specs/screenshot.spec';

// The Changes panel's pure helpers (acceptance `changes-panel.feature.md`): lanes and their labels,
// version summaries, the diff grouped by region, and the capture outcome's wording; and the
// screenshots' (`screenshot.feature.md`): sizes, bytes, kinds and outcomes. No React, no IPC.

/** Versions read per `changes.history` page (and per "Load more"). */
export const HISTORY_PAGE_SIZE = 20;

/** How a change's kind is written (shown beside its colour, never colour alone). */
export const CHANGE_KIND_LABELS: Readonly<Record<ChangeKind, string>> = { added: 'Added', removed: 'Removed', changed: 'Changed' };

const count = (n: number) => n.toLocaleString('en-US');

/** "1 capture", "3 captures". */
export function captureCountText(n: number): string {
  return `${count(n)} ${n === 1 ? 'capture' : 'captures'}`;
}

/**
 * Whether Capture now is offered: the tab shows a web page that has finished loading, and its audit
 * is ready, taken since that load and settled (robots.txt no longer `pending`: that audit is provisional). Main's refusal
 * stays the authority (`changes-capture.feature.md`); this only keeps the button from promising a
 * capture main would refuse.
 */
export function canCapture(tab: Pick<TabState, 'url' | 'loading' | 'error' | 'crashed' | 'loadedAt'> | undefined, response: SeoAuditResponse | null): boolean {
  if (!tab || !isWebUrl(tab.url) || tab.error !== null || tab.crashed || tab.loading) return false;
  return response?.status === 'ready' && auditedSinceLoad(response.audit.takenAt, tab.loadedAt) && response.audit.indexability.robots?.outcome !== 'pending';
}

/** The page a URL is the history of: the URL without its `#fragment` (main stores pages without one). */
export function pageUrlOf(url: string): string {
  const at = url.indexOf('#');
  return at < 0 ? url : url.slice(0, at);
}

/** Whether a list read a page at a time lacks some of what there is: more pages, or an entry that could not be read back. */
export const listedInPart = (list: { readonly next: unknown; readonly skipped: boolean }): boolean => list.next !== null || list.skipped;

/** A count badge: `n`, or `n+` where there may be more (`listedInPart`). */
export function countBadge(n: number, more: boolean): string {
  return `${count(n)}${more ? '+' : ''}`;
}

/** The capture procedure's input: the tab, and the project when one is chosen (Task 6's picker; Unfiled otherwise). */
export function captureInput(tabId: number, projectId?: string): CaptureInput {
  return projectId === undefined ? { tabId } : { tabId, projectId };
}

/** "2 changes"; of a comparison cut short, "2 changes in what was read" (there may be more). */
export function changesText(n: number, partial: boolean): string {
  return `${n === 0 ? 'No' : count(n)} ${n === 1 ? 'change' : 'changes'}${partial ? ' in what was read' : ''}`;
}

/** What a capture's outcome says (`null`: the call itself failed). */
export function captureOutcomeText(answer: CaptureAnswer | null): string {
  if (answer === null) return CAPTURE_REFUSAL_MESSAGES['store-failed'];
  if (answer.status === 'refused') return CAPTURE_REFUSAL_MESSAGES[answer.reason];
  const partial = answer.partial === true;
  if (!answer.newVersion) return partial ? 'No change found since the last capture, but the page was read only in part.' : 'No change since the last capture.';
  if (answer.changeCount === null) return partial ? 'Captured the first version of this page, read only in part.' : 'Captured the first version of this page.';
  return `Captured a new version: ${changesText(answer.changeCount, partial)}.`;
}

/** The outcome's kind, for styling and tests: `first`, `new`, `same`, `refused` or `failed`. */
export function captureOutcomeKind(answer: CaptureAnswer | null): 'first' | 'new' | 'same' | 'refused' | 'failed' {
  if (answer === null) return 'failed';
  if (answer.status === 'refused') return 'refused';
  if (!answer.newVersion) return 'same';
  return answer.changeCount === null ? 'first' : 'new';
}

// ---- Lanes ---------------------------------------------------------------------------------------

/** A render profile in a few words: "Default", a quick profile's label, or its summary. */
export function profileLabel(profile: RenderProfile | null): string {
  if (profile === null || isDefaultRenderProfile(profile)) return 'Default';
  return QUICK_RENDER_PROFILES.find((quick) => sameRenderProfile(quick.profile, profile))?.label ?? renderProfileSummary(profile);
}

/** Search parameters in a few words (`null`: none). */
export function searchParamsLabel(params: SearchParams | null): string | null {
  if (params === null) return null;
  const parts = [`“${params.query}”`, params.engineLabel];
  for (const value of [params.gl, params.hl, SERP_DEVICE_LABELS[params.device]?.toLowerCase() ?? null, params.page > 1 ? `page ${params.page}` : null]) if (value !== null && value !== undefined) parts.push(value);
  return parts.join(' · ');
}

/** A lane's label: its profile, then its search parameters. */
export function laneLabel(version: Pick<HistoryVersion, 'renderProfile' | 'searchParams'>): string {
  const params = searchParamsLabel(version.searchParams);
  const profile = profileLabel(version.renderProfile);
  return params === null ? profile : `${profile} · ${params}`;
}

export interface Lane {
  readonly key: string;
  readonly label: string;
  /** Newest first. */
  readonly versions: readonly HistoryVersion[];
}

/** Versions (newest first) grouped by lane, lanes in the order of their newest version. */
export function groupByLane(versions: readonly HistoryVersion[]): Lane[] {
  const lanes = new Map<string, HistoryVersion[]>();
  for (const version of versions) {
    const lane = lanes.get(version.laneKey);
    if (lane) lane.push(version);
    else lanes.set(version.laneKey, [version]);
  }
  return [...lanes].map(([key, list]) => ({ key, label: laneLabel(list[0]!), versions: list }));
}

/** The lane to show: the chosen one while it is listed, else the newest version's (`null`: no versions). */
export function shownLane(lanes: readonly Lane[], chosen: string | null): Lane | null {
  return lanes.find((lane) => lane.key === chosen) ?? lanes[0] ?? null;
}

/** The lane's versions older than `versionId` (newest first; none if it is not in the lane). */
export function olderInLane(lane: Lane, versionId: string): HistoryVersion[] {
  const at = lane.versions.findIndex((version) => version.versionId === versionId);
  return at < 0 ? [] : lane.versions.slice(at + 1);
}

/** The version `versionId` is compared with: `chosen` while it is older in the lane, else the previous one (`null`: none listed). */
export function compareFrom(lane: Lane, versionId: string, chosen: string | null): HistoryVersion | null {
  const older = olderInLane(lane, versionId);
  return older.find((version) => version.versionId === chosen) ?? older[0] ?? null;
}

/** The versions the timeline draws at once, however many are listed. */
export const VERSIONS_SHOWN = 50;

/** Where a window of `VERSIONS_SHOWN` rows starts in a list of `length` so that it shows row `at`, moved from `start` no further than that takes. */
export function windowStart(length: number, at: number, start: number): number {
  const near = at < start ? at : at >= start + VERSIONS_SHOWN ? at - VERSIONS_SHOWN + 1 : start;
  return Math.max(0, Math.min(near, length - VERSIONS_SHOWN));
}

/** How many of the lane's versions lie between two of them (none when either is not in it). */
export function versionsBetween(lane: Lane, fromId: string, toId: string): number {
  const at = (id: string) => lane.versions.findIndex((version) => version.versionId === id);
  const [from, to] = [at(fromId), at(toId)];
  return from < 0 || to < 0 ? 0 : Math.max(0, Math.abs(from - to) - 1);
}

/** What is said of the `between` versions left out of a comparison (`null`: none known); `skipped`: one that could not be read back may be another. */
export function betweenText(between: number, skipped: boolean): string | null {
  if (between === 0) return null;
  return `${skipped ? 'At least ' : ''}${count(between)} ${between === 1 ? 'version' : 'versions'} between these two ${between === 1 ? 'is' : 'are'} not compared.`;
}

/**
 * What a history read must cover: at least `want` versions (as many as were listed before a capture,
 * so "Load more" is not undone) and every version of `include` (the one just captured, so its lane stays
 * shown even when its head is past the first page, and both sides of the choice), or the end of the history.
 */
export interface HistoryGoal {
  readonly want: number;
  readonly include: readonly string[];
}

/** The first read of a page's history. */
export const FIRST_HISTORY_GOAL: HistoryGoal = { want: HISTORY_PAGE_SIZE, include: [] };

/** Pages one history read follows at most, whatever its goal. */
export const MAX_HISTORY_READS = 10;

/** The `limit` of the next page of a read that has `have` versions so far (enough of them: it looks for one of `include`). */
export function historyReadLimit(have: number, goal: HistoryGoal): number {
  if (have > 0 && have >= goal.want) return MAX_HISTORY_PAGE;
  return Math.min(MAX_HISTORY_PAGE, Math.max(HISTORY_PAGE_SIZE, goal.want - have));
}

/** Whether a read that has `versions` (and `more` to follow) has met its goal. */
export function historyGoalMet(versions: readonly HistoryVersion[], more: boolean, goal: HistoryGoal): boolean {
  if (!more) return true;
  return versions.length >= goal.want && goal.include.every((id) => versions.some((version) => version.versionId === id));
}

/** `existing` followed by the versions of `more` it does not list yet. */
export function mergeHistory(existing: readonly HistoryVersion[], more: readonly HistoryVersion[]): HistoryVersion[] {
  const seen = new Set(existing.map((version) => version.versionId));
  return [...existing, ...more.filter((version) => !seen.has(version.versionId))];
}

// ---- Summaries and the diff --------------------------------------------------------------------

/** All of one region's changes. */
export function regionCount(counts: ChangeCounts): number {
  return counts.added + counts.removed + counts.changed;
}

/** Each region with changes, in `DIFF_REGIONS` order (`Head 1 · Main content 2`); "No visible changes" when none. */
export function summaryText(summary: DiffSummary): string {
  const parts = DIFF_REGIONS.filter((region) => regionCount(summary[region]) > 0).map((region) => `${DIFF_REGION_LABELS[region]} ${count(regionCount(summary[region]))}`);
  return parts.length === 0 ? 'No visible changes' : parts.join(' · ');
}

/** A version's summary against its parent (`parentKept`: that version is in the list, or may only not be listed, so it is not said to be removed). */
export function versionSummaryText(version: Pick<HistoryVersion, 'parentVersionId' | 'summary' | 'partial' | 'summaryUnreadable'>, parentKept = false): string {
  if (version.summary !== null) {
    if (!version.partial) return summaryText(version.summary);
    return DIFF_REGIONS.some((region) => regionCount(version.summary![region]) > 0) ? `${summaryText(version.summary)} in what was read` : 'No change found in what was read';
  }
  if (version.parentVersionId === null) return 'First capture';
  return version.summaryUnreadable || parentKept ? 'What changed could not be read' : 'Earlier versions removed';
}

export interface RegionGroup {
  readonly region: DiffRegion;
  readonly label: string;
  readonly changes: readonly Change[];
}

/** The changes grouped by region, in `DIFF_REGIONS` order (each region's in the diff's order); empty regions left out. */
export function groupChangesByRegion(changes: readonly Change[]): RegionGroup[] {
  return DIFF_REGIONS.map((region) => ({ region, label: DIFF_REGION_LABELS[region], changes: changes.filter((change) => change.region === region) })).filter((group) => group.changes.length > 0);
}

/** The regions the diff found no change in, in `DIFF_REGIONS` order. */
export function unchangedRegions(diff: Pick<SnapshotDiff, 'summary'>): DiffRegion[] {
  return DIFF_REGIONS.filter((region) => regionCount(diff.summary[region]) === 0);
}

/** The fields that are prose: an edit reads as one sentence with the old and the new words in it. */
export const INLINE_FIELDS: readonly DiffField[] = ['title', 'meta-description', 'og-title', 'og-description', 'heading', 'link', 'text'];

/** Over this many changes, the diff links its regions. */
export const REGION_LINKS_MIN = 8;

/**
 * What a change's row shows, once: a `sentence` (its segments without the `ins` rebuild the old side,
 * without the `del` the new), or its `values`, old then new (`null`: that side has none).
 */
export type ChangeParts = { readonly as: 'sentence'; readonly segments: readonly InlineSegment[] } | { readonly as: 'values'; readonly before: string | null; readonly after: string | null };

/** `change`'s row; its sentence comes out of `inline`, the budget of the list it is in: past it, whole values. */
export function changeParts(change: Pick<Change, 'field' | 'before' | 'after' | 'segments'>, inline: InlineDiffs = inlineDiffs()): ChangeParts {
  const { before, after } = change;
  if (change.segments?.length) return inline.fits(change.segments) ? { as: 'sentence', segments: change.segments } : { as: 'values', before, after };
  const segments = before && after && INLINE_FIELDS.includes(change.field) ? inline.diff(before, after) : null;
  return segments === null ? { as: 'values', before, after } : { as: 'sentence', segments };
}

export interface RowGroup extends RegionGroup {
  /** One for each of `changes`. */
  readonly rows: readonly ChangeParts[];
}

/** A whole diff's rows by region, their sentences out of one budget. */
export function diffRows(diff: Pick<SnapshotDiff, 'changes'>): RowGroup[] {
  const inline = inlineDiffs();
  return groupChangesByRegion(diff.changes).map((group) => ({ ...group, rows: group.changes.map((change) => changeParts(change, inline)) }));
}

/** What a change's `context` names (`changes-diff.feature.md`, How each part is compared). */
const CONTEXT_LABELS: Partial<Readonly<Record<DiffField, string>>> = {
  text: 'Follows',
  heading: 'Tag',
  link: 'URL',
  hreflang: 'Code',
  'structured-data-block': 'Types',
  'links-total': 'Counter',
  images: 'Counter',
};

/** The label of a change's context line. */
export function contextLabel(field: DiffField): string {
  return CONTEXT_LABELS[field] ?? 'Where';
}

// ---- Screenshots (Task 5, `screenshot.feature.md`, The Changes panel) ---------------------------

/** Screenshots read per `screenshots.list` page (and per "Load more"). */
export const SCREENSHOTS_PAGE_SIZE = 12;

/**
 * Whether the Screenshot buttons are offered: the tab shows a web page (loading or not; no error
 * panel, no crash). Main's refusal stays the authority (only the active tab, `screenshot.feature.md`).
 */
export function canScreenshot(tab: Pick<TabState, 'url' | 'error' | 'crashed'> | undefined): boolean {
  return !!tab && isWebUrl(tab.url) && tab.error === null && !tab.crashed;
}

/** The take procedure's input: the tab, the kind, and the project when one is chosen (Unfiled otherwise). */
export function screenshotInput(tabId: number, kind: ScreenshotKind, projectId?: string): TakeScreenshotInput {
  return projectId === undefined ? { tabId, kind } : { tabId, kind, projectId };
}

/** "1,280 × 800 px". */
export function pixelSizeText(width: number, height: number): string {
  return `${count(width)} × ${count(height)} px`;
}

/** A file's size: "512 B", "1.5 kB", "2.4 MB", "1.2 GB" (decimal units; shared with retention's wording). */
export { formatBytes } from '@app/specs/retention.spec';

/** A kind's name (`SCREENSHOT_KIND_LABELS`). */
export function screenshotKindLabel(kind: ScreenshotKind): string {
  return SCREENSHOT_KIND_LABELS[kind];
}

/** What a saved screenshot is of, in a sentence. */
const SAVED_WHAT: Readonly<Record<ScreenshotKind, string>> = {
  viewport: 'a screenshot of the viewport',
  full: 'a full-page screenshot',
  area: 'a screenshot of the selected area',
};

/** What a screenshot's outcome says (`null`: the call itself failed). */
export function screenshotOutcomeText(answer: TakeScreenshotAnswer | null): string {
  if (answer === null) return SCREENSHOT_REFUSAL_MESSAGES['store-failed'];
  if (answer.status === 'refused') return SCREENSHOT_REFUSAL_MESSAGES[answer.reason];
  const saved = `Saved ${SAVED_WHAT[answer.kind]} (${pixelSizeText(answer.width, answer.height)}).`;
  return answer.truncated ? `${saved} The page is taller than a screenshot keeps, so it was cut at the bottom.` : saved;
}

/** The outcome's kind, for styling and tests: `saved`, `cancelled`, `refused` or `failed`. */
export function screenshotOutcomeKind(answer: TakeScreenshotAnswer | null): 'saved' | 'cancelled' | 'refused' | 'failed' {
  if (answer === null) return 'failed';
  if (answer.status === 'saved') return 'saved';
  return answer.reason === 'cancelled' ? 'cancelled' : 'refused';
}

/** A screenshot image's alt text: "Full page screenshot, 800 × 2,000 px". */
export function screenshotAlt(entry: Pick<ScreenshotEntry, 'kind' | 'width' | 'height'>): string {
  return `${screenshotKindLabel(entry.kind)} screenshot, ${pixelSizeText(entry.width, entry.height)}`;
}
