import { urlMayBeCut, type SchemaEntity, type SeoAuditResponse } from '@app/seo-core';
// Type-only from browser.spec (its Zod schemas must stay out of this bundle: strict Trusted Types).
import type { TabState } from '@app/specs/browser.spec';
import { HIGHLIGHT_PANELS, LINK_FILTER_QUERY_MAX_CHARS, type HighlightMode, type SeoPanelId } from '@app/specs/seo-sidebar.spec';
import { isWebUrl } from '@app/specs/web-url.spec';
import { RAW_VIEW_MARKED } from '@app/specs/schema-types.spec';

// Pure helpers behind the SEO sidebar (spec `seo-sidebar.spec.ts`; acceptance
// `seo-sidebar.feature.md`, Renderer helpers).

export type LengthIndicator = 'missing' | 'short' | 'ok' | 'long';

/** How a measured length compares with its recommended range (`null` or `0`: missing). */
export function lengthIndicator(length: number | null | undefined, min: number, max: number): LengthIndicator {
  if (length === null || length === undefined || length === 0) return 'missing';
  if (length < min) return 'short';
  if (length > max) return 'long';
  return 'ok';
}

/** What `seo.getAudit`'s answer depends on, of the tab it is asked for. */
export type AuditedTab = Pick<TabState, 'id' | 'url' | 'auditVersion' | 'documentSeq' | 'error' | 'crashed'>;

/** Which answer `tab` has now: another key means main's answer changed and is to be read again. */
export function auditKey(tab: Omit<AuditedTab, 'documentSeq'>): string {
  return [tab.id, tab.url, tab.auditVersion, tab.error?.code ?? '', tab.crashed].join('\u0000');
}

/** A fetched `seo.getAudit` answer, the tab it was asked for and the `auditKey` it had then. */
export interface FetchedAudit {
  readonly tabId: number;
  readonly key: string;
  readonly response: SeoAuditResponse;
}

/**
 * What the sidebar shows for `tab`: the fetched answer only if it is this tab's, for the URL the tab shows
 * now and, with an audit, of the document it shows (`readsShownDocument`); anything else (another tab's, one
 * from before a reload, an SPA that moved on, nothing yet) is `pending`. While a newer answer of the same
 * document is being read the last one stays, so a panel keeps its place; once that read has failed or taken
 * `AUDIT_READ_GRACE_MS` (`late`), the last one is `pending` too.
 */
export function shownResponse(tab: AuditedTab, fetched: FetchedAudit | null, late: boolean): SeoAuditResponse {
  if (fetched && fetched.tabId === tab.id && fetched.response.url === tab.url && (fetched.response.status !== 'ready' || readsShownDocument(fetched.response, tab)) && (!late || fetched.key === auditKey(tab))) return fetched.response;
  return { status: 'pending', url: tab.url };
}

/** Whether `response` is a ready audit of the document `tab` shows (main says which one it read); a reload of the same URL is another. */
export function readsShownDocument(response: SeoAuditResponse, tab: Pick<TabState, 'documentSeq'>): boolean {
  return response.status === 'ready' && response.documentSeq === tab.documentSeq;
}

/** The answer as the palette may use it (what its copies preview is what they copy): what is shown, and only main's latest one. */
export function currentResponse(tab: AuditedTab, fetched: FetchedAudit | null): SeoAuditResponse {
  return shownResponse(tab, fetched, true);
}

/**
 * Whether the tab's highlight overlay must be turned off (`HIGHLIGHT_PANELS`): it is on, and the
 * sidebar is collapsed or shows another panel than the one whose toggle owns it.
 */
export function highlightToClear(mode: HighlightMode, panel: SeoPanelId, open: boolean): boolean {
  return mode !== 'off' && (!open || HIGHLIGHT_PANELS[mode] !== panel);
}

/** `n` with thousands separators. */
export function formatCount(n: number): string {
  return n.toLocaleString('en-US');
}

/**
 * A page value as tooltip text, wrapped in FIRST STRONG ISOLATE … POP DIRECTIONAL ISOLATE
 * (U+2068 … U+2069), so a bidi override in it cannot reorder the rest of the tooltip.
 */
export function isolatedTooltip(value: string): string {
  return `⁨${value}⁩`;
}

/**
 * Whether a page-derived URL may be offered as "Open in new tab": `http(s)` only (main checks it
 * again). Every other URL is shown as text, never as a link.
 */
export function openableUrl(url: string): boolean {
  return isWebUrl(url);
}

export const CUT_URL = 'Only the start of this address was kept, so it cannot be opened or copied.';

/** Why `url`, as an audit keeps it, does not open; `null` when it does. `cut`: it lost its end, so it is another address. */
export function openProblem(url: string, cut = urlMayBeCut(url)): string | null {
  return cut ? CUT_URL : openableUrl(url) ? null : 'Only http and https addresses open in a tab';
}

/**
 * What each row is known by, wherever a new list puts it. `rows`: what each says of itself, one text per
 * level, the most lasting first; a row goes by the first level no other row shares. Only rows alike at
 * every level are told apart by how many of the same came before.
 */
export function rowIds(rows: readonly (readonly string[])[]): readonly string[] {
  const ids: string[] = [];
  let open = rows.map((_, index) => index);
  for (let level = 0; open.length > 0; level += 1) {
    const name = (index: number) => JSON.stringify(rows[index]!.slice(0, level + 1));
    const last = (index: number) => level + 1 >= rows[index]!.length;
    const count = new Map<string, number>();
    for (const index of open) count.set(name(index), (count.get(name(index)) ?? 0) + 1);
    const seen = new Map<string, number>();
    open = open.filter((index) => {
      const own = name(index);
      if (count.get(own)! > 1 && !last(index)) return true;
      const before = seen.get(own) ?? 0;
      seen.set(own, before + 1);
      ids[index] = `${before}:${own}`;
      return false;
    });
  }
  return ids;
}

/** `w × h` (CSS px), or `null` for no size. */
export function formatSize(size: { readonly width: number; readonly height: number } | null): string | null {
  return size ? `${formatCount(size.width)} × ${formatCount(size.height)}` : null;
}

/** The declared `width` / `height` attributes as `w × h` (`?` for a missing one), or `null` when neither is set. */
export function declaredSize(width: string | null, height: string | null): string | null {
  const w = width?.trim() || null;
  const h = height?.trim() || null;
  return w === null && h === null ? null : `${w ?? '?'} × ${h ?? '?'}`;
}

/** How many times larger than shown an image's file is (the larger of the two ratios, one decimal), or `null`. */
export function oversizeRatio(rendered: { width: number; height: number } | null, natural: { width: number; height: number } | null): string | null {
  if (!rendered || !natural || rendered.width === 0 || rendered.height === 0) return null;
  const ratio = Math.max(natural.width / rendered.width, natural.height / rendered.height);
  return `${(Math.round(ratio * 10) / 10).toLocaleString('en-US')}×`;
}

/** The search box's value as sent to main: cut to `LINK_FILTER_QUERY_MAX_CHARS` UTF-16 code units, never splitting a surrogate pair. */
export function linkQuery(value: string): string {
  if (value.length <= LINK_FILTER_QUERY_MAX_CHARS) return value;
  const end = LINK_FILTER_QUERY_MAX_CHARS;
  const code = value.charCodeAt(end - 1);
  return value.slice(0, code >= 0xd800 && code <= 0xdbff ? end - 1 : end);
}

// ---- Schema panel (Task 3; acceptance `seo-schema.feature.md`, Renderer helpers) ---------------

/** What a top-level entity without a type is called in the summary. */
export const UNTYPED_LABEL = 'Untyped';

/**
 * Top-level entities counted by type (an entity with two types counts for both), most first, ties in
 * first-seen order. A node that only extends another (`extends`) is part of that one, not counted.
 */
export function schemaTypeSummary(entities: readonly Pick<SchemaEntity, 'types' | 'extends'>[]): { type: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const entity of entities) {
    if (entity.extends !== null) continue;
    for (const type of entity.types.length > 0 ? entity.types : [UNTYPED_LABEL]) counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  return [...counts].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count);
}

/** `schemaTypeSummary` in one line: "Product ×2 · Offer". */
export const typesLine = (types: ReturnType<typeof schemaTypeSummary>): string => types.map(({ type, count }) => `${type}${count > 1 ? ` ×${formatCount(count)}` : ''}`).join(' · ');

/**
 * `text` split around the error at `offset` (clamped to the text): what comes before, the character
 * at it (a whole code point; `''` at the end), and what comes after.
 */
export function errorExcerpt(text: string, offset: number): { before: string; at: string; after: string } {
  const at = Math.max(0, Math.min(Number.isFinite(offset) ? Math.floor(offset) : 0, text.length));
  const code = text.codePointAt(at);
  const width = code === undefined ? 0 : code > 0xffff ? 2 : 1;
  return { before: text.slice(0, at), at: text.slice(at, at + width), after: text.slice(at + width) };
}

/** Every entity of the tree (nested ones too) by key, so a reference can be opened where it is. */
export function entityIndex(entities: readonly SchemaEntity[]): Map<number, SchemaEntity> {
  const index = new Map<number, SchemaEntity>();
  const stack = [...entities];
  while (stack.length > 0) {
    const entity = stack.pop()!;
    if (index.has(entity.key)) continue;
    index.set(entity.key, entity);
    for (const property of entity.properties) for (const value of property.values) if (value.kind === 'entity') stack.push(value.entity);
  }
  return index;
}

/** How many of `total` rows a list shows at first (`step` of them at most). */
export function firstShown(total: number, step: number): number {
  return Math.min(total, step);
}

/** How many rows a list shows after "Show more": `step` more, at most `total`. */
export function moreShown(shown: number, total: number, step: number): number {
  return Math.min(total, shown + step);
}

/** A run of raw-view text, or one marked character (`U+202E`) shown as a marker instead of itself. */
export type RawSegment = { readonly kind: 'text'; readonly text: string } | { readonly kind: 'mark'; readonly code: string };

const MARKED = new RegExp(RAW_VIEW_MARKED.source, 'g');

/** `text` split into runs of plain text and `RAW_VIEW_MARKED` characters (bidi controls, C0 controls but tab and line feed, DEL). Linear. */
export function rawSegments(text: string): RawSegment[] {
  const out: RawSegment[] = [];
  let from = 0;
  for (const match of text.matchAll(MARKED)) {
    if (match.index > from) out.push({ kind: 'text', text: text.slice(from, match.index) });
    out.push({ kind: 'mark', code: `U+${match[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}` });
    from = match.index + 1;
  }
  if (from < text.length) out.push({ kind: 'text', text: text.slice(from) });
  return out;
}
