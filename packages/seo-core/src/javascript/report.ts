import {
  JS_DIFF_LIMITS,
  JS_FIELD_LABELS,
  JS_FIELDS,
  JS_KEY_FIELDS,
  JS_VERDICT_THRESHOLDS,
  WORD_COUNT_TOLERANCE,
  type JsFieldId,
  type JsFieldStatus,
  type JsVerdict,
  type ServedUnavailableReason,
} from '@app/specs/seo-javascript.spec';
import { SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
// Types only: the served snapshot's Zod schema stays in main (it is the page's server's data).
import type { ServedFetch, ServedSnapshot } from '@app/specs/seo-javascript.schema';
import type { PageSnapshot } from '../types';

// Served HTML vs the rendered DOM (spec `seo-javascript.spec.ts`; acceptance
// `seo-javascript.feature.md`, Comparison): built by `runAudit`, so in the analysis worker, from the
// validated rendered and served snapshots only. Both are read the same way, field by field, each
// within limits: a value one side has and the other, read to its end, lacks is a difference whatever
// else was not read; a match needs both sides read to their end.

export interface JsFieldDiff {
  readonly id: JsFieldId;
  readonly label: string;
  readonly status: JsFieldStatus;
  /** The value shown for each side (`null`: absent), cut to `maxValueChars`. */
  readonly served: string | null;
  readonly rendered: string | null;
  /** Whether all the side has of it was read (else a `null` side is not known to be absent). */
  readonly servedWhole: boolean;
  readonly renderedWhole: boolean;
}

/** One entry of an added / removed list. */
export interface JsListItem {
  /** What it is compared by. */
  readonly key: string;
  /** What is shown (a URL, a heading's text, a JSON-LD block's types). */
  readonly label: string;
  /** A second line (the anchor text, the heading level, a block's start). */
  readonly detail: string;
  /** How many more times the rendered (added) or served (removed) side has it than the other. */
  readonly count: number;
  /** An http(s) URL the panel may open (links only). */
  readonly url: string | null;
}

/**
 * A list's difference: what JavaScript added (only after rendering) and removed (only in served), each
 * capped (`maxListItems`) with its total. An entry is listed only when the other side was read to its
 * end, so an empty list says "none" only when both were (`servedWhole`, `renderedWhole`).
 */
export interface JsListDiff {
  readonly added: readonly JsListItem[];
  readonly addedTotal: number;
  readonly removed: readonly JsListItem[];
  readonly removedTotal: number;
  /** Entries compared on each side. */
  readonly served: number;
  readonly rendered: number;
  /** Whether those are all the side has, none of them cut. */
  readonly servedWhole: boolean;
  readonly renderedWhole: boolean;
}

export interface JsMetrics {
  readonly servedWords: number;
  readonly renderedWords: number;
  /** `max(0, rendered − served) / rendered` (`JS_VERDICT_THRESHOLDS`), as far as it is proven: 0 when the served words were not all counted. */
  readonly wordShare: number;
  /** Distinct http(s) links read on each side, how many are known to be only in the rendered page, and the least share of its links they can be. */
  readonly servedLinks: number;
  readonly renderedLinks: number;
  readonly linksAdded: number;
  readonly linkShare: number;
}

export type JavascriptReport =
  | { readonly status: 'pending' }
  | { readonly status: 'unavailable'; readonly reason: ServedUnavailableReason; readonly httpStatus: number | null; readonly finalUrl: string | null }
  | {
      readonly status: 'ready' | 'identical';
      readonly fetch: ServedFetch;
      /** `null`: no difference that makes it `partly` or `heavily`, and not all the verdict needs was read. */
      readonly verdict: JsVerdict | null;
      readonly metrics: JsMetrics;
      readonly fields: readonly JsFieldDiff[];
      /** Everything the verdict reads was read to its end on both sides. */
      readonly verdictWhole: boolean;
      /** How many fields are known to differ. */
      readonly changed: number;
      readonly links: JsListDiff;
      readonly headings: JsListDiff;
      readonly structuredData: JsListDiff;
      readonly noscript: ServedSnapshot['noscript'];
      /** A field or a list was not read to its end on a side (a limit, the deadline): there may be more differences than those listed. */
      readonly partial: boolean;
    };
export type JavascriptComparison = Extract<JavascriptReport, { status: 'ready' | 'identical' }>;

/** The parts both snapshots share. */
type Lists = Pick<ServedSnapshot, 'titles' | 'titleTotal' | 'metaDescriptions' | 'metaDescriptionTotal' | 'metaRobots' | 'metaRobotsTotal' | 'canonicals' | 'canonicalTotal' | 'ogUrl' | 'lang' | 'viewport' | 'headings' | 'headingTotal' | 'hreflang' | 'hreflangTotal' | 'wordCount' | 'links' | 'linkTotal' | 'imageTotal' | 'jsonLd' | 'jsonLdTotal'>;

/** One side, and how far it was read. */
interface Side extends Lists {
  /** The document ended early (a parse cap, the body cut): what a list lacks, and more than was counted, may follow. */
  readonly stopped: boolean;
  /** Every word was counted. */
  readonly wordsWhole: boolean;
}

const cutValue = (value: string): string => (value.length > JS_DIFF_LIMITS.maxValueChars ? `${value.slice(0, JS_DIFF_LIMITS.maxValueChars - 1)}…` : value);

/** What an entry is compared by. `starts`: it was cut, so all that is known is how it starts. */
interface Part {
  readonly key: string;
  readonly starts?: string;
}

const part = (key: string, cut: boolean): Part => (cut ? { key, starts: key } : { key });
/** Whether `value` may go on past its limit (a cut never splits a surrogate pair, so it can end one before it). */
const atLimit = (value: string, max: number): boolean => value.length >= max - 1;
const urlPart = (url: string): Part => part(url, atLimit(url, SNAPSHOT_LIMITS.maxUrlChars));

/** Whether two entries can be the same: two whole ones when they are, a cut one with any it can be the start of. */
function mayMatch(a: Part, b: Part): boolean {
  if (a.starts === undefined && b.starts === undefined) return a.key === b.key;
  if (a.starts !== undefined && (b.starts ?? b.key).startsWith(a.starts)) return true;
  return b.starts !== undefined && (a.starts ?? a.key).startsWith(b.starts);
}

const allWhole = (parts: readonly Part[]): boolean => parts.every((entry) => entry.starts === undefined);

/** A field's values on one side: a list (empty: absent), or a count (zero: absent). `whole`: every value is here, or everything was counted. */
type Values = { readonly kind: 'list'; readonly parts: readonly Part[]; readonly set: boolean; readonly whole: boolean } | { readonly kind: 'count'; readonly value: number; readonly whole: boolean };

/** Whether a list the side has `total` of holds them all. */
const listed = (side: Side, read: number, total: number): boolean => !side.stopped && read >= total;

/** The side's headings of every level: their list holds them all. */
const headingsListed = (side: Side): boolean => listed(side, side.headings.length, side.headingTotal);
const headingPart = (heading: Side['headings'][number]): Part => part(`${heading.level}\u0000${heading.text}`, heading.truncated === true);

/** Measured texts (titles, descriptions): one longer than what was kept of it was cut. */
const textParts = (texts: Side['titles']): Part[] => texts.map((value) => part(value.text, value.text.length < value.length && [...value.text].length < value.length));

function valuesOf(side: Side, id: JsFieldId): Values {
  const list = (parts: readonly Part[], whole: boolean, set = false): Values => ({ kind: 'list', parts, set, whole });
  const one = (value: string | null, max: number): Values => list(value === null || value === '' ? [] : [part(value, atLimit(value, max))], value !== null || !side.stopped);
  const count = (value: number, whole = !side.stopped): Values => ({ kind: 'count', value, whole });
  const L = SNAPSHOT_LIMITS;
  switch (id) {
    case 'title':
      return list(textParts(side.titles), listed(side, side.titles.length, side.titleTotal));
    case 'meta-description':
      return list(textParts(side.metaDescriptions), listed(side, side.metaDescriptions.length, side.metaDescriptionTotal));
    case 'robots':
      // Without a total (an earlier snapshot) a list below its limit is all of them.
      return list(
        side.metaRobots.map((m) => part(`${m.name}: ${m.content}`, m.truncated === true)),
        listed(side, side.metaRobots.length, side.metaRobotsTotal ?? (side.metaRobots.length < L.maxRepeated ? 0 : Infinity)),
        true,
      );
    case 'canonical':
      return list(
        side.canonicals.map((c) => urlPart(c.resolved ?? c.href)),
        listed(side, side.canonicals.length, side.canonicalTotal),
        true,
      );
    case 'og-url':
      return one(side.ogUrl, L.maxUrlChars);
    case 'lang':
      return one(side.lang, L.maxLangChars);
    case 'viewport':
      return one(side.viewport, L.maxAttributeChars);
    case 'h1':
      return list(
        side.headings.filter((h) => h.level === 1).map((h) => part(h.text, h.truncated === true)),
        headingsListed(side),
        true,
      );
    case 'hreflang':
      return list(
        side.hreflang.map((h) => (atLimit(h.hreflang, L.maxHreflangChars) ? part(h.hreflang, true) : part(`${h.hreflang} → ${h.resolved ?? h.href}`, atLimit(h.resolved ?? h.href, L.maxUrlChars)))),
        listed(side, side.hreflang.length, side.hreflangTotal),
        true,
      );
    case 'word-count':
      return count(side.wordCount, side.wordsWhole);
    case 'links':
      return count(side.linkTotal);
    case 'headings':
      return count(side.headingTotal);
    case 'images':
      return count(side.imageTotal);
    case 'structured-data':
      return count(side.jsonLdTotal);
  }
}

/** Whether two word counts are the same within `WORD_COUNT_TOLERANCE`. */
export function sameWordCount(served: number, rendered: number): boolean {
  return Math.abs(served - rendered) <= Math.max(WORD_COUNT_TOLERANCE.words, WORD_COUNT_TOLERANCE.share * Math.max(served, rendered));
}

/** Whether a value of `from` is none of `other`'s: known only when `other` holds them all. */
function hasAnother(from: Extract<Values, { kind: 'list' }>, other: Extract<Values, { kind: 'list' }>): boolean {
  if (!other.whole) return false;
  const keys = new Set(other.parts.map((entry) => entry.key));
  return from.parts.some((entry) => !keys.has(entry.key) && !other.parts.some((candidate) => mayMatch(entry, candidate)));
}

/** Whether what was read of the two sides proves that they differ. */
function differ(id: JsFieldId, a: Values, b: Values): boolean {
  if (a.kind === 'count' && b.kind === 'count') {
    // A count that is not whole can only grow: it proves nothing below the other side's.
    if ((!a.whole && (!b.whole || a.value <= b.value)) || (!b.whole && b.value <= a.value)) return false;
    return id === 'word-count' ? !sameWordCount(a.value, b.value) : a.value !== b.value;
  }
  if (a.kind !== 'list' || b.kind !== 'list') return false;
  if (a.set) return hasAnother(a, b) || hasAnother(b, a);
  const both = Math.min(a.parts.length, b.parts.length);
  for (let i = 0; i < both; i++) if (!mayMatch(a.parts[i]!, b.parts[i]!)) return true;
  return (a.whole && b.parts.length > both) || (b.whole && a.parts.length > both);
}

const shown = (values: Values): string | null => {
  if (values.kind === 'count') return values.value === 0 ? null : values.value.toLocaleString('en-US');
  return values.parts.length === 0 ? null : cutValue(values.parts.map((entry) => entry.key).join(' · '));
};
const present = (values: Values): boolean => (values.kind === 'count' ? values.value > 0 : values.parts.length > 0);
const known = (values: Values): boolean => values.whole && (values.kind === 'count' || allWhole(values.parts));

/** The per-field comparison (`JS_FIELDS`, in order). */
function compareFields(served: Side, rendered: Side): JsFieldDiff[] {
  return JS_FIELDS.map((id) => {
    const s = valuesOf(served, id);
    const r = valuesOf(rendered, id);
    const servedWhole = known(s);
    const renderedWhole = known(r);
    // Only a side read to its end proves that a value is missing from it, so a side without one here is absent.
    const status: JsFieldStatus = differ(id, s, r) ? (!present(s) ? 'only-rendered' : !present(r) ? 'only-served' : 'changed') : servedWhole && renderedWhole ? 'same' : 'unknown';
    return { id, label: JS_FIELD_LABELS[id], status, served: shown(s), rendered: shown(r), servedWhole, renderedWhole };
  });
}

/** The first title of each side, when they are known to differ (`js-title-changed`): `''` for a side without one. */
export function firstTitles(served: ServedSnapshot, fetch: Pick<ServedFetch, 'truncated'>, page: Pick<PageSnapshot, 'titles' | 'titleTotal'>): { readonly served: string; readonly rendered: string } | null {
  const first = (titles: Side['titles'], whole: boolean): Part | null => textParts(titles)[0] ?? (whole ? { key: '' } : null);
  const s = first(served.titles, served.titleTotal === 0 && !served.partial && !fetch.truncated);
  const r = first(page.titles, page.titleTotal === 0);
  return s === null || r === null || mayMatch(s, r) ? null : { served: s.key, rendered: r.key };
}

/** An entry to compare: its key and how it is shown. */
interface Entry extends Part {
  readonly label: string;
  readonly detail: string;
  readonly url: string | null;
}

/**
 * The multiset difference of `served` and `rendered` (by key; `set`: each key once): entries the
 * rendered side has more of (added), and the served side has more of (removed), in their order. Each
 * only when the other side's list holds all it has (`whole`), and never one a cut entry of it may be.
 */
function diffEntries(served: readonly Entry[], rendered: readonly Entry[], whole: { readonly served: boolean; readonly rendered: boolean }, set = false): JsListDiff {
  const tally = (entries: readonly Entry[]) => {
    const counts = new Map<string, { entry: Entry; n: number }>();
    for (const entry of entries) {
      const seen = counts.get(entry.key);
      if (seen) seen.n = set ? 1 : seen.n + 1;
      else counts.set(entry.key, { entry, n: 1 });
    }
    return counts;
  };
  const s = tally(served);
  const r = tally(rendered);
  const extra = (from: typeof s, other: typeof s, otherWhole: boolean): JsListItem[] => {
    const out: JsListItem[] = [];
    if (!otherWhole) return out;
    const cut = [...other.values()].filter(({ entry }) => entry.starts !== undefined);
    for (const { entry, n } of from.values()) {
      let more = n - (other.get(entry.key)?.n ?? 0);
      if (more <= 0) continue;
      for (const candidate of entry.starts === undefined ? cut : other.values()) if (candidate.entry.key !== entry.key && mayMatch(entry, candidate.entry)) more -= candidate.n;
      if (more <= 0) continue;
      const { key, label, detail, url } = entry;
      out.push({ key, label: cutValue(label), detail: cutValue(detail), url, count: more });
    }
    return out;
  };
  const added = extra(r, s, whole.served);
  const removed = extra(s, r, whole.rendered);
  return {
    added: added.slice(0, JS_DIFF_LIMITS.maxListItems),
    addedTotal: added.length,
    removed: removed.slice(0, JS_DIFF_LIMITS.maxListItems),
    removedTotal: removed.length,
    served: set ? s.size : served.length,
    rendered: set ? r.size : rendered.length,
    servedWhole: whole.served && allWhole(served),
    renderedWhole: whole.rendered && allWhole(rendered),
  };
}

const isWebLink = (link: Side['links'][number]): boolean => link.kind !== 'other' && (link.scheme === 'http:' || link.scheme === 'https:') && link.href !== '';

/** The http(s) links, by resolved URL. */
function linkEntries(side: Side): Entry[] {
  return side.links.filter(isWebLink).map((link) => ({ ...urlPart(link.href), label: link.href, detail: [link.text, link.rel].filter((part) => part !== '').join(' · '), url: link.href }));
}

function headingEntries(side: Side): Entry[] {
  return side.headings.map((h) => ({ ...headingPart(h), label: h.text === '' ? '(empty heading)' : h.text, detail: `H${h.level}`, url: null }));
}

/** The `@type` values of a parsed JSON-LD value (top level and its `@graph`), at most 8. */
function typesOf(value: unknown): string[] {
  const out: string[] = [];
  const add = (node: unknown): void => {
    if (typeof node !== 'object' || node === null || out.length >= 8) return;
    const type = (node as Record<string, unknown>)['@type'];
    for (const t of Array.isArray(type) ? type : [type]) if (typeof t === 'string' && out.length < 8) out.push(t);
  };
  const nodes = Array.isArray(value) ? value : [value];
  for (const node of nodes) {
    add(node);
    const graph = typeof node === 'object' && node !== null ? (node as Record<string, unknown>)['@graph'] : undefined;
    if (Array.isArray(graph)) for (const item of graph) add(item);
  }
  return out;
}

/** JSON-LD blocks, by their JSON when it parses (so formatting does not count), else their trimmed text. A cut one may be any. */
function structuredEntries(side: Side): Entry[] {
  return side.jsonLd.map((block) => {
    const text = block.text.trim();
    let key = `text:${text}`;
    const cut = block.length > block.text.length;
    let label = cut ? 'JSON-LD block (cut)' : 'JSON-LD block (not valid JSON)';
    if (!cut) {
      try {
        const value: unknown = JSON.parse(text);
        key = `json:${JSON.stringify(value)}`;
        const types = typesOf(value);
        label = types.length > 0 ? types.join(', ') : 'JSON-LD block';
      } catch {
        // Not JSON: compared by its text.
      }
    }
    return { key, ...(cut ? { starts: '' } : {}), label, detail: text.slice(0, 120), url: null };
  });
}

/** The fields the verdict reads, beside the links and the JSON-LD blocks (words by their share, the others by whether they differ). */
const VERDICT_FIELDS: ReadonlySet<JsFieldId> = new Set([...JS_KEY_FIELDS, 'word-count', 'structured-data']);

/** Whether the field is known to differ. */
const differs = (field: JsFieldDiff): boolean => field.status !== 'same' && field.status !== 'unknown';

/**
 * The verdict for `metrics` and the differences (`JS_VERDICT_THRESHOLDS`). What was seen is enough for
 * `heavily` and `partly`; `independent` needs all of it read on both sides (`whole`), else there is none.
 */
function jsVerdict(metrics: JsMetrics, fields: readonly JsFieldDiff[], structuredData: JsListDiff, whole: boolean): JsVerdict | null {
  const t = JS_VERDICT_THRESHOLDS;
  const enoughWords = metrics.renderedWords >= t.minWords;
  if ((enoughWords && metrics.wordShare >= t.heavyShare) || (metrics.renderedLinks >= t.minLinks && metrics.linkShare >= t.heavyShare)) return 'heavily';
  if ((enoughWords && metrics.wordShare >= t.partlyShare) || (metrics.linksAdded > 0 && metrics.linkShare >= t.partlyShare) || fields.some((field) => VERDICT_FIELDS.has(field.id) && field.id !== 'word-count' && differs(field)) || structuredData.addedTotal > 0 || structuredData.removedTotal > 0) return 'partly';
  return whole ? 'independent' : null;
}

/** The comparison of a served snapshot with the rendered page. */
function compareServed(snapshot: ServedSnapshot, fetch: ServedFetch, page: PageSnapshot): JavascriptComparison {
  const stopped = snapshot.partial || fetch.truncated;
  const served: Side = { ...snapshot, stopped, wordsWhole: !stopped && !snapshot.textTruncated };
  // The served HTML has no layout: its headings are compared with the rendered page's shown and
  // hidden ones together (`hiddenHeadings`, the extractor's first few). The rendered page's totals
  // count all of it, however little time there was to read its lists.
  const rendered: Side = { ...page, headings: [...page.headings, ...(page.hiddenHeadings ?? [])], stopped: false, wordsWhole: !page.partial && !page.textTruncated };
  const fields = compareFields(served, rendered);
  const links = diffEntries(linkEntries(served), linkEntries(rendered), { served: listed(served, served.links.length, served.linkTotal), rendered: listed(rendered, rendered.links.length, rendered.linkTotal) }, true);
  const headings = diffEntries(headingEntries(served), headingEntries(rendered), { served: headingsListed(served), rendered: headingsListed(rendered) });
  const structuredData = diffEntries(structuredEntries(served), structuredEntries(rendered), { served: listed(served, served.jsonLd.length, served.jsonLdTotal), rendered: listed(rendered, rendered.jsonLd.length, rendered.jsonLdTotal) });
  const renderedWords = rendered.wordCount;
  // Links past the list may each be another one that was there.
  const linksAtMost = links.rendered + Math.max(0, rendered.linkTotal - rendered.links.length);
  const metrics: JsMetrics = {
    servedWords: served.wordCount,
    renderedWords,
    wordShare: renderedWords > 0 && served.wordsWhole ? Math.max(0, renderedWords - served.wordCount) / renderedWords : 0,
    servedLinks: links.served,
    renderedLinks: links.rendered,
    linksAdded: links.addedTotal,
    linkShare: linksAtMost > 0 ? links.addedTotal / linksAtMost : 0,
  };
  const changed = fields.filter(differs).length;
  const lists = [links, headings, structuredData];
  const whole = (entry: { readonly servedWhole: boolean; readonly renderedWhole: boolean }): boolean => entry.servedWhole && entry.renderedWhole;
  const partial = ![...fields, ...lists].every(whole);
  const verdictWhole = [...fields.filter((field) => VERDICT_FIELDS.has(field.id)), links, structuredData].every(whole);
  const identical = !partial && changed === 0 && lists.every((list) => list.addedTotal === 0 && list.removedTotal === 0);
  return {
    status: identical ? 'identical' : 'ready',
    fetch,
    verdict: jsVerdict(metrics, fields, structuredData, verdictWhole),
    verdictWhole,
    metrics,
    fields,
    changed,
    links,
    headings,
    structuredData,
    noscript: snapshot.noscript,
    partial,
  };
}

const reports = new WeakMap<object, JavascriptReport>();

/** The JavaScript panel's report of `snapshot` (its `served` context; computed once per snapshot). */
export function javascriptReport(snapshot: PageSnapshot): JavascriptReport {
  const cached = reports.get(snapshot);
  if (cached) return cached;
  const served = snapshot.served;
  let report: JavascriptReport;
  if (served === undefined || served === null) report = { status: 'unavailable', reason: 'not-fetched', httpStatus: null, finalUrl: null };
  else if (served.status === 'pending') report = { status: 'pending' };
  else if (served.status === 'unavailable') report = { status: 'unavailable', reason: served.reason, httpStatus: served.httpStatus, finalUrl: served.finalUrl };
  else report = compareServed(served.snapshot, served.fetch, snapshot);
  reports.set(snapshot, report);
  return report;
}

/** The comparison, when there is one (`ready` or `identical`), else `null`. */
export function comparableReport(snapshot: PageSnapshot): JavascriptComparison | null {
  const report = javascriptReport(snapshot);
  return report.status === 'ready' || report.status === 'identical' ? report : null;
}
