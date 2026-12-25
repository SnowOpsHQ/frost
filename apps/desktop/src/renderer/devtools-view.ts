import {
  DEFAULT_DEVTOOLS_TAB,
  DEVTOOLS_DEFAULT_OPEN,
  DEVTOOLS_HEIGHT,
  DEVTOOLS_REFRESH_MIN_MS,
  DEVTOOLS_TABS,
  DEVTOOLS_WATCH_BACKOFF_MS,
  ISSUE_FALLBACK_PANEL,
  NETWORK_SEARCH_MAX_CHARS,
  NETWORK_RESOURCE_TYPES,
  type ConsoleEntry,
  type ConsoleLevel,
  type CookieView,
  type DevtoolsTabId,
  type IssueSortKey,
  type NetworkEntry,
  type NetworkLogAnswer,
  type NetworkTypeFilter,
  type RobotsVerdict,
  type StorageAnswer,
} from '@app/specs/devtools.spec';
import { formatBytes as seoFormatBytes } from '@app/seo-core';
import { SEO_CATEGORY_LABELS, type SeoCategory } from '@app/specs/seo-rules.spec';
import { SEO_PANELS, type SeoPanelId } from '@app/specs/seo-sidebar.spec';
import { WORKSPACE_GAP } from '@app/specs/workspace-layout.spec';

// Pure helpers behind the SEO devtools drawer (spec `devtools.spec.ts`; acceptance
// `devtools.feature.md`, Chrome helpers): the stored state, the height clamp, the Network tab's
// filters and waterfall (SVG user units, never `style=`), the Issues tab's order and panel jumps,
// and formatting. No React, no IPC.

// ---- Stored state and size ---------------------------------------------------------------------

export function openFromStorage(value: string | null): boolean {
  if (value === '1') return true;
  if (value === '0') return false;
  return DEVTOOLS_DEFAULT_OPEN;
}

/** The stored height (whole CSS px, at least `DEVTOOLS_HEIGHT.min`), else the default. */
export function heightFromStorage(value: string | null): number {
  if (value === null || !/^\d{1,5}$/.test(value)) return DEVTOOLS_HEIGHT.default;
  return Math.max(DEVTOOLS_HEIGHT.min, Number(value));
}

export function tabFromStorage(value: string | null): DevtoolsTabId {
  return DEVTOOLS_TABS.find((t) => t.id === value)?.id ?? DEFAULT_DEVTOOLS_TAB;
}

/**
 * The column the drawer and the page share: its parent's (the workspace stack's) height less the
 * gap the drawer's sheet stands under the workspace row (specs/workspace-layout.spec.ts,
 * `WORKSPACE_GAP`, or `gap`: the tight one in a narrow workspace); 0 before layout. A
 * Page-Column Sheet or Agent Panel needs room for both controls and content.
 */
export function drawerColumn(parentHeight: number, gap: number = WORKSPACE_GAP.px, mode: 'page' | 'sheet' | 'agent' = 'page'): number {
  // CSS caps the normal drawer including its border. For the other two modes our shorter strut
  // determines the height instead, so leave room for the 1px borders on both sides.
  const extra = mode === 'page' ? 0 : DEVTOOLS_HEIGHT[`${mode}MinVisible`] - DEVTOOLS_HEIGHT.pageMinVisible + 2;
  return Math.max(0, parentHeight - gap - extra);
}

/** The tallest the drawer may be in a `column` (never below `min`); `null` before layout (a `column` of 0 or less). */
export function maxHeight(column: number): number | null {
  return column > 0 ? Math.max(DEVTOOLS_HEIGHT.min, Math.floor(column - DEVTOOLS_HEIGHT.pageMinVisible)) : null;
}

/**
 * `height` clamped to `[min, column − pageMinVisible]` (never below `min`), rounded; a `column` of
 * 0 or less (not laid out yet) clamps only from below.
 */
export function clampHeight(height: number, column: number): number {
  const max = maxHeight(column) ?? Number.POSITIVE_INFINITY;
  const wanted = Number.isNaN(height) || (height === Number.POSITIVE_INFINITY && max === Number.POSITIVE_INFINITY) ? DEVTOOLS_HEIGHT.default : Math.round(height);
  return Math.max(DEVTOOLS_HEIGHT.min, Math.min(wanted, max));
}

/** The height after a key on the resize edge (Arrow Up grows it), or `null` for any other key. */
export function heightAfterKey(height: number, key: string, column: number): number | null {
  const step = DEVTOOLS_HEIGHT.keyboardStep;
  switch (key) {
    case 'ArrowUp':
      return clampHeight(height + step, column);
    case 'ArrowDown':
      return clampHeight(height - step, column);
    case 'PageUp':
      return clampHeight(height + 4 * step, column);
    case 'PageDown':
      return clampHeight(height - 4 * step, column);
    case 'Home':
      return clampHeight(DEVTOOLS_HEIGHT.min, column);
    case 'End':
      return clampHeight(Number.POSITIVE_INFINITY, column);
    default:
      return null;
  }
}

// ---- Watching and merging ---------------------------------------------------------------------

/**
 * What the chrome's watch loop does with one `devtools.watch` answer (`next`; `null`: the call
 * failed) after `since`: back off `DEVTOOLS_WATCH_BACKOFF_MS` when it brings no news (evicted, the
 * same version, a failure), else refresh with the new version, waiting until
 * `DEVTOOLS_REFRESH_MIN_MS` have passed since the last refresh (`last`, at `now`).
 */
export function watchStep(next: number | null, since: number, last: number, now: number): { readonly kind: 'backoff'; readonly ms: number } | { readonly kind: 'refresh'; readonly version: number; readonly waitMs: number } {
  if (next === null || next < 0 || next === since) return { kind: 'backoff', ms: DEVTOOLS_WATCH_BACKOFF_MS };
  return { kind: 'refresh', version: next, waitMs: Math.max(0, last + DEVTOOLS_REFRESH_MIN_MS - now) };
}

/**
 * `rows` with an incremental `devtools.network` answer merged in: a `full` answer replaces them, a
 * changed row replaces its key, `removed` keys go; in key order. Unchanged: the same array.
 */
export function mergeRows(rows: readonly NetworkEntry[], answer: Extract<NetworkLogAnswer, { status: 'ready' }>): readonly NetworkEntry[] {
  if (!answer.full && answer.entries.length === 0 && answer.removed.length === 0) return rows;
  const byKey = new Map<number, NetworkEntry>(answer.full ? [] : rows.map((e) => [e.key, e]));
  for (const key of answer.removed) byKey.delete(key);
  for (const entry of answer.entries) byKey.set(entry.key, entry);
  return [...byKey.values()].sort((a, b) => a.key - b.key);
}

/** A full row group is a layout boundary in long Network and Console logs.
 * Keep every row available to keyboard navigation and the accessibility tree. */
export function logGroups<T>(rows: readonly T[]): T[][] {
  const groups: T[][] = [];
  for (let i = 0; i < rows.length; i += 32) groups.push(rows.slice(i, i + 32));
  return groups;
}

// ---- Network -----------------------------------------------------------------------------------

export interface NetworkFilter {
  readonly type: NetworkTypeFilter;
  readonly thirdParty: boolean;
  readonly failed: boolean;
  readonly search: string;
}
export const NO_NETWORK_FILTER: NetworkFilter = { type: 'all', thirdParty: false, failed: false, search: '' };

/** A request that failed: a network error, or an answer from 400 up. */
export function isFailed(entry: Pick<NetworkEntry, 'state' | 'status'>): boolean {
  return entry.state === 'failed' || (entry.status !== null && entry.status >= 400);
}

/** The entries `filter` keeps: its type, third-party only, failed only, and the text (in the URL or method, any case), combined. */
export function filterNetwork<T extends Pick<NetworkEntry, 'type' | 'thirdParty' | 'state' | 'status' | 'url' | 'method'>>(entries: readonly T[], filter: NetworkFilter): readonly T[] {
  const needle = filter.search.slice(0, NETWORK_SEARCH_MAX_CHARS).trim().toLowerCase();
  if (filter.type === 'all' && !filter.thirdParty && !filter.failed && !needle) return entries;
  const shown = entries.filter(
    (e) =>
      (filter.type === 'all' || e.type === filter.type) &&
      (!filter.thirdParty || e.thirdParty) &&
      (!filter.failed || isFailed(e)) &&
      (needle === '' || e.url.toLowerCase().includes(needle) || e.method.toLowerCase().includes(needle)),
  );
  return shown.length === entries.length ? entries : shown;
}

/** All, then each type in the log with its count over the whole log, in the spec's order; `chosen` stays though none is left. */
export function networkTypes(entries: readonly Pick<NetworkEntry, 'type'>[], chosen: NetworkTypeFilter): readonly { readonly type: NetworkTypeFilter; readonly count: number }[] {
  const counts = new Map<NetworkTypeFilter, number>();
  for (const entry of entries) counts.set(entry.type, (counts.get(entry.type) ?? 0) + 1);
  return [{ type: 'all', count: entries.length }, ...NETWORK_RESOURCE_TYPES.filter((type) => counts.has(type) || type === chosen).map((type) => ({ type, count: counts.get(type) ?? 0 }))];
}

/** The waterfall's SVG user space: `0 … WATERFALL_WIDTH` across. */
export const WATERFALL_WIDTH = 1_000;
/** The narrowest bar drawn (a request that took no time is still seen). */
export const WATERFALL_MIN_WIDTH = 4;

/**
 * Each entry's bar in the waterfall (by key): `x` where it started and `width` how long it took, in
 * proportion to the log's time range (first start to last end). A request still pending runs to the
 * end of the range.
 */
export function waterfall(entries: readonly Pick<NetworkEntry, 'key' | 'startedAt' | 'durationMs'>[]): Map<number, { readonly x: number; readonly width: number }> {
  const bars = new Map<number, { x: number; width: number }>();
  if (entries.length === 0) return bars;
  let start = Number.POSITIVE_INFINITY;
  let end = Number.NEGATIVE_INFINITY;
  for (const e of entries) {
    start = Math.min(start, e.startedAt);
    end = Math.max(end, e.startedAt + (e.durationMs ?? 0));
  }
  const span = Math.max(1, end - start);
  for (const e of entries) {
    const at = (time: number) => Math.round(((time - start) / span) * WATERFALL_WIDTH * 10) / 10;
    const x = Math.min(at(e.startedAt), WATERFALL_WIDTH - WATERFALL_MIN_WIDTH);
    const until = e.durationMs === null ? WATERFALL_WIDTH : at(e.startedAt + e.durationMs);
    bars.set(e.key, { x, width: Math.min(Math.max(WATERFALL_MIN_WIDTH, until - x), WATERFALL_WIDTH - x) });
  }
  return bars;
}

/** A size in bytes as text (`—` unknown). */
export function formatBytes(bytes: number | null): string {
  return bytes === null ? '—' : seoFormatBytes(bytes);
}

/** A duration as text (`—` still pending). */
export function formatDuration(ms: number | null): string {
  if (ms === null) return '—';
  if (ms < 1_000) return `${Math.round(ms)} ms`;
  return `${(ms / 1_000).toFixed(2)} s`;
}

/** The status column's text. */
export function statusLabel(entry: Pick<NetworkEntry, 'state' | 'status' | 'error'>): string {
  if (entry.state === 'failed') return entry.status === null ? 'Failed' : String(entry.status);
  if (entry.status === null) return 'Pending';
  return String(entry.status);
}

/** A request's status mark: a redirect is a warning (it costs a hop), a request still pending is not checked, whatever its status. */
export function requestMark(entry: Pick<NetworkEntry, 'state' | 'status'>): 'pass' | 'warning' | 'error' | 'unchecked' {
  if (entry.state === 'pending') return 'unchecked';
  if (isFailed(entry)) return 'error';
  if (entry.state === 'redirected') return 'warning';
  return entry.status === null ? 'unchecked' : 'pass';
}

export const ROBOTS_VERDICT_LABELS: Readonly<Record<RobotsVerdict, string>> = {
  allowed: 'Allowed',
  blocked: 'Blocked',
  unknown: 'Unknown',
  pending: '…',
  'not-checked': '—',
};

/** A page's host, to compare a request's with; `''` when the address does not parse. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

/**
 * A request's name in the Network list: its host when that is not `pageHost`, the folder its path is
 * in, and the path's last part (its trailing slash included) with the query. What is not a web address
 * is its own name.
 */
export function requestName(url: string, pageHost: string): { readonly host: string; readonly folder: string; readonly name: string } {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { host: '', folder: '', name: url };
  }
  if (parsed.host === '') return { host: '', folder: '', name: url };
  const path = parsed.pathname;
  // The slash before the last part; the root path has none before it.
  const cut = path === '/' ? 0 : path.lastIndexOf('/', path.length - 2) + 1;
  return { host: parsed.host === pageHost ? '' : parsed.host, folder: path.slice(0, cut), name: `${path.slice(cut)}${parsed.search}` };
}

/** The last path segment (or host) of a URL, for the Console's Source column; the whole text when it does not parse. */
export function shortName(url: string): string {
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split('/').filter((s) => s !== '');
    const last = segments.at(-1);
    return `${last ?? parsed.host}${parsed.search}`;
  } catch {
    return url;
  }
}

// ---- Console -----------------------------------------------------------------------------------

/** The Console's levels as it lists them: the worst first. */
export const CONSOLE_LEVELS_WORST_FIRST = ['error', 'warning', 'info', 'debug'] as const satisfies readonly ConsoleLevel[];

/** The messages by level, the worst first; within a level the page's order. */
export function worstFirst<T extends Pick<ConsoleEntry, 'level'>>(entries: readonly T[]): T[] {
  return CONSOLE_LEVELS_WORST_FIRST.flatMap((level) => entries.filter((entry) => entry.level === level));
}

// ---- Storage -----------------------------------------------------------------------------------

type ReadyStorage = Extract<StorageAnswer, { status: 'ready' }>;

/** The Storage tab's answer in a few words: what is known to be stored; nothing only when all three kinds were read and are empty. */
export function storageSummary({ cookieTotal, webStorage }: Pick<ReadyStorage, 'cookieTotal' | 'webStorage'>): string {
  const areas = webStorage === null ? [] : [webStorage.local, webStorage.session];
  const read = areas.flatMap((area) => (area.status === 'ready' ? [area.total] : []));
  const keys = read.reduce((sum, total) => sum + total, 0);
  if (cookieTotal === 0 && keys === 0 && read.length === 2) return 'Nothing stored';
  const cookies = cookieTotal === 0 ? 'No cookies' : cookieTotal === 1 ? '1 cookie' : `${cookieTotal} cookies`;
  return read.length === 0 ? cookies : `${cookies}, ${keys === 1 ? '1 key' : `${keys} keys`}`;
}

/** A cookie's flags in one text; an unset SameSite is not named. */
export function cookieFlags(cookie: Pick<CookieView, 'httpOnly' | 'secure' | 'sameSite'>): string {
  const sameSite = { unspecified: null, no_restriction: 'SameSite None', lax: 'SameSite Lax', strict: 'SameSite Strict' }[cookie.sameSite];
  return [cookie.httpOnly ? 'HttpOnly' : null, cookie.secure ? 'Secure' : null, sameSite].filter((flag) => flag !== null).join(', ') || '—';
}

/** A cookie's expiry as text: `Session`, or the date and time in ISO form (UTC). */
export function formatExpiry(expires: number | null): string {
  if (expires === null) return 'Session';
  const date = new Date(expires);
  return Number.isNaN(date.getTime()) ? '—' : `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

// ---- Issues ------------------------------------------------------------------------------------

const SEVERITY_RANK: Readonly<Record<string, number>> = { error: 0, warning: 1, info: 2 };

/** The findings sorted by `key` (`ascending`: errors first, A to Z), stable; ties keep the audit's order. */
export function sortIssues<T extends { readonly severity: string; readonly ruleId: string; readonly category: string }>(findings: readonly T[], key: IssueSortKey, ascending: boolean): T[] {
  const value = (f: T): number | string => (key === 'severity' ? (SEVERITY_RANK[f.severity] ?? 3) : key === 'rule' ? f.ruleId : f.category);
  const indexed = findings.map((finding, index) => ({ finding, index }));
  indexed.sort((a, b) => {
    const x = value(a.finding);
    const y = value(b.finding);
    const order = x < y ? -1 : x > y ? 1 : 0;
    return (ascending ? order : -order) || a.index - b.index;
  });
  return indexed.map((i) => i.finding);
}

/** A finding's category as the Issues tab writes it: its label (`Page speed`), else the id as it is. */
export function issueCategoryLabel(category: string): string {
  return SEO_CATEGORY_LABELS[category as SeoCategory] ?? category;
}

/**
 * The panel an issue opens: the most specific one after Overview that covers its category (the
 * fewest categories; the first in rail order on a tie), else `ISSUE_FALLBACK_PANEL`.
 */
export function panelForCategory(category: string): SeoPanelId {
  let best: (typeof SEO_PANELS)[number] | undefined;
  for (const panel of SEO_PANELS) {
    if (panel.id === 'overview' || !(panel.categories as readonly string[]).includes(category)) continue;
    if (!best || panel.categories.length < best.categories.length) best = panel;
  }
  return best?.id ?? ISSUE_FALLBACK_PANEL;
}
