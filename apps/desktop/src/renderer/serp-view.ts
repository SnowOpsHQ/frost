import { INTENT_DEFINITIONS, INTENT_LABEL_NAMES, INTENT_STATE_MESSAGES, type IntentAnswer, type IntentState } from '@app/specs/intent-classifier.spec';
import { PACK_UPDATE_MESSAGES, SERP_RESULT_TYPE_LABELS, SERP_RESULT_TYPES, type SerpResultType } from '@app/specs/serp-selector-pack.spec';
// Types only from the schema files (their Zod must stay out of this bundle: strict Trusted Types).
import type { PackStatus, SerpState, SerpTabState } from '@app/specs/serp-service.schema';
import type { SearchParams } from '@app/specs/serp-search-params.schema';
import type { SerpComposition, SerpOwnership, SerpReady } from '@app/specs/serp-snapshot.schema';
import { SERP_NOT_SERP_MESSAGE, SERP_OUTLINE_STYLES } from '@app/specs/serp-service.spec';
import { answersFor, samePage, type ShownPage } from './page-identity';
import { formatCount } from './seo-view';
import { SERP_DEVICE_LABELS, SERP_TRUNCATED_NOTE, SERP_UNREADABLE_MESSAGES, type SerpUnreadableReason } from '@app/specs/serp.spec';

// The SERP panel's view model (acceptance `serp-panels.feature.md`, SERP panel view model): pure
// functions from main's `SerpTabState` to what the panel shows. Page-derived strings pass through
// untouched (the panel renders them as inert text); every label is frost's own or a spec constant.

/** What a result without a title shows. */
export const NO_TITLE = 'No title';
/** The heading of an unreadable result page. */
export const UNREADABLE_TITLE = 'Couldn’t read this layout';

/** What the map's head says of the search: how, where from and in which words it was asked. */
export interface SearchContext {
  readonly engine: string;
  readonly device: string;
  readonly page: string;
  /** `null`: the URL does not set it. */
  readonly country: string | null;
  readonly language: string | null;
  readonly place: string;
}

export function searchContext(params: SearchParams): SearchContext {
  return {
    engine: params.engineLabel,
    device: SERP_DEVICE_LABELS[params.device],
    page: String(params.page),
    country: params.gl,
    language: params.hl,
    // Absent: the user's own connection (`serp-search-params.schema.ts`).
    place: `From ${params.location?.label ?? 'your own connection'}`,
  };
}

/** When the result page was read: the time, with its date on another day. */
export function readAtText(at: number, now: number, locale?: string): string {
  const [date, today] = [new Date(at), new Date(now)];
  const day = date.toDateString() === today.toDateString() ? {} : ({ month: 'short', day: 'numeric', ...(date.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }) } as const);
  return `read ${new Intl.DateTimeFormat(locale, { ...day, hour: 'numeric', minute: '2-digit' }).format(date)}`;
}

/** The search parameters a state knows (`null` for a page that is no result page, or none validated). */
export function serpParams(state: SerpState): SearchParams | null {
  switch (state.status) {
    case 'pending':
      return state.params;
    case 'ready':
      return state.snapshot.params;
    case 'unreadable':
      return state.params;
    default:
      return null;
  }
}

/**
 * Whether a state is of the page the tab shows now: a reading of the page before it is not
 * (`not-serp` knows only its address, or none for one too long to name, so it must answer a question asked for this
 * page, as `useSerp`'s does; `disabled` holds for every page).
 */
export function serpIsCurrent(state: SerpState, tab: ShownPage): boolean {
  if (state.status === 'disabled') return true;
  if (state.status === 'not-serp') return answersFor(state.url, tab.url);
  return state.documentSeq === tab.documentSeq && samePage(state.url, tab.url);
}

/** The search a reading is of: what "Open in" says it sends, so what it must be asked for by. */
export interface ReadSearch {
  readonly tabId: number;
  readonly documentSeq: number;
  readonly url: string;
  readonly engine: string;
  readonly query: string;
}

/** The search a state knows, with the page it was read from (`null`: none). */
export function readSearch(state: SerpState): ReadSearch | null {
  const params = serpParams(state);
  if (params === null || state.status === 'disabled' || state.status === 'not-serp') return null;
  return { tabId: state.tabId, documentSeq: state.documentSeq, url: state.url, engine: params.engine, query: params.query };
}

/** `value` (0–1) as a whole percent. */
export function percent(value: number): string {
  return `${Math.round(Math.min(Math.max(value, 0), 1) * 100)}%`;
}

export interface CompositionSegment {
  readonly type: SerpResultType;
  readonly label: string;
  readonly count: number;
  /** The type's outline colour (`SERP_OUTLINE_STYLES`), so the map and the page's outlines agree. */
  readonly color: string;
}

/** One entry per type with results, in `SERP_RESULT_TYPES` order. */
export function compositionSegments(composition: SerpComposition): CompositionSegment[] {
  return SERP_RESULT_TYPES.filter((type) => composition.counts[type] > 0).map((type) => ({
    type,
    label: SERP_RESULT_TYPE_LABELS[type],
    count: composition.counts[type],
    color: SERP_OUTLINE_STYLES[type].color,
  }));
}

/** How many results were read; `cut`: a cap left some out, in the middle of the page as well as at its end, so they are never "the first". */
const resultsRead = (count: number, cut: boolean): string => `${formatCount(count)} ${count === 1 ? 'result' : 'results'}${cut ? ' read · partial' : ''}`;

/** Under a cut page's results: a cap was reached, maybe on containers with nothing in them, so never that there are more. */
export const truncatedNote = (snapshot: SerpReady): string => `${resultsRead(snapshot.results.length, true)}. This page was read only in part.`;

/** The counts' list by name: the total, then each type's count (`cut`: the page was read only in part). */
export function compositionSummary(composition: SerpComposition, cut = false): string {
  const segments = compositionSegments(composition);
  const total = segments.reduce((sum, segment) => sum + segment.count, 0);
  if (total === 0) return 'No results read';
  return `${resultsRead(total, cut)}: ${segments.map((segment) => `${segment.label} ${segment.count}`).join(', ')}`;
}

export interface OwnershipRow {
  readonly domain: string;
  readonly count: number;
  readonly share: string;
  readonly positions: string;
}

/** The organic owners, in main's order (most results first). */
export function ownershipRows(ownership: SerpOwnership): OwnershipRow[] {
  return ownership.domains.map((domain) => ({ domain: domain.domain, count: domain.count, share: percent(domain.share), positions: domain.positions.join(', ') }));
}

/** How many organic results main could not name the owner of (a redirect it could not read): in no domain's share. */
export function unknownOwners(snapshot: SerpReady): number {
  return Math.max(0, snapshot.composition.counts.organic - snapshot.ownership.organic);
}

/**
 * What a domain's share is of, and its count in words: of what was read, when a reader cap cut organic
 * results, and of the results whose owner is known, when some (`unknown`) have none.
 */
export function ownershipWords(ownership: SerpOwnership, count: number, unknown = 0): { readonly of: string; readonly results: string } {
  const results = `${formatCount(count)} ${count === 1 ? 'result' : 'results'}`;
  const known = unknown > 0 ? ' with a known owner' : '';
  return ownership.complete ? { of: known === '' ? 'organic' : `of organic${known}`, results } : { of: `of organic read${known}`, results: `${results} read` };
}

/**
 * A domain as its labels, each but the last with its dot (`shop.`, `example.`, `uk`): the domain switch
 * puts a break opportunity (`<wbr>`) between them, so a long domain wraps at its dots (and its hyphens),
 * never inside a label. Joined, they are the domain.
 */
export function domainLabels(domain: string): string[] {
  return domain.split(/(?<=\.)/);
}

export function ownershipTitle(ownership: SerpOwnership): string {
  return `Who owns page ${ownership.page}`;
}

/** The domain switch by name: whose results it counts. */
export function ownershipLabel(ownership: SerpOwnership, unknown = 0): string {
  const read = ownership.complete ? '' : ' read';
  return `${ownershipTitle(ownership)}, ${unknown > 0 ? `the organic results${read} with a known owner only` : ownership.complete ? 'organic results only' : 'the organic results read only'}`;
}

/** A page without an organic owner: a page cut before its organic results may have one. */
export function noOwnersText(ownership: SerpOwnership, unknown = 0): string {
  if (unknown > 0) return `No owner is known: the ${unknown === 1 ? 'link' : 'links'} of the ${formatCount(unknown)} organic ${unknown === 1 ? 'result read does not say whose it is' : 'results read do not say whose they are'}.`;
  return ownership.complete ? 'No organic results with a link on this page.' : 'No organic results with a link among the results read.';
}

/** How many domains own organic results, as far as it is known: a result's owner may not be (`unknown`), and only what was read is counted. */
export function ownerCountText(ownership: SerpOwnership, unknown = 0): string {
  const count = ownership.domains.length;
  if (count === 0) return noOwnersText(ownership, unknown);
  return `${formatCount(count)}${unknown > 0 ? ' known' : ''} organic ${count === 1 ? 'domain' : 'domains'}${ownership.complete ? '' : ' among the results read'}`;
}

/** What the shares leave out: results without a known owner, and (`SERP_TRUNCATED_NOTE`) those a reader cap cut. */
export function ownershipNote(ownership: SerpOwnership, unknown = 0): string | null {
  const left = unknown === 0 ? null : unknown === 1 ? '1 organic result is not counted: its link does not say whose it is.' : `${formatCount(unknown)} organic results are not counted: their links do not say whose they are.`;
  const notes = [left, ownership.complete ? null : SERP_TRUNCATED_NOTE].filter((note) => note !== null);
  return notes.length === 0 ? null : notes.join(' ');
}

/** How many domains the switch shows before "N more domains". */
export const DOMAIN_SWITCH_SHORT = 4;

export interface DomainSwitchRow extends OwnershipRow {
  /** A picked domain without an organic result in this reading: what is said in its share's place. */
  readonly absent: string | null;
}

/**
 * The domain switch: the first `DOMAIN_SWITCH_SHORT` owners (all when `expanded`) and how many more. The
 * picked domain always has its button, so it can be unpicked, in a reading that does not have it too.
 * `complete`: every organic result was read (else a missing one was only not found in what was);
 * `unknown`: how many organic results have no known owner (one of them may be the picked domain's).
 */
export function domainSwitch(rows: readonly OwnershipRow[], results: SerpReady['results'], picked: string | null, expanded: boolean, complete = true, unknown = 0): { readonly shown: readonly DomainSwitchRow[]; readonly more: number } {
  const shown: DomainSwitchRow[] = rows.filter((row, i) => expanded || i < DOMAIN_SWITCH_SHORT || row.domain === picked).map((row) => ({ ...row, absent: null }));
  const more = rows.length - shown.length;
  if (picked !== null && !shown.some((row) => row.domain === picked)) {
    const none = unknown > 0 ? 'No organic result among those with a known owner' : complete ? 'No organic result' : 'No organic result among those read';
    const nowhere = `Not found in the ${formatCount(results.length)} ${results.length === 1 ? 'result' : 'results'} read${unknown > 0 ? `, ${formatCount(unknown)} of them with no known owner` : ''}`;
    const absent = results.some((result) => result.domain === picked) ? none : nowhere;
    shown.push({ domain: picked, count: 0, share: '', positions: '', absent });
  }
  return { shown, more };
}

export interface ResultRow {
  readonly rank: number;
  readonly type: SerpResultType;
  readonly typeLabel: string;
  /** The type's outline colour. */
  readonly color: string;
  /** Its place in its own count (an organic result, an ad); `null` for a feature. */
  readonly position: number | null;
  readonly title: string;
  readonly domain: string | null;
  /** What is said in the domain's place: the result has no link, or its link does not say whose it is. */
  readonly noOwner: string | null;
}

export function resultRows(snapshot: SerpReady): ResultRow[] {
  return snapshot.results.map((result) => ({
    rank: result.rank,
    type: result.type,
    typeLabel: SERP_OUTLINE_STYLES[result.type].label,
    color: SERP_OUTLINE_STYLES[result.type].color,
    position: result.position,
    title: result.title.trim() === '' ? NO_TITLE : result.title,
    domain: result.domain,
    noOwner: result.domain !== null ? null : result.url === null ? 'No link' : 'Owner not known',
  }));
}

export type IntentChip =
  | { readonly kind: 'ready'; readonly label: string; readonly definition: string; readonly confidence: string }
  | { readonly kind: 'state'; readonly state: Exclude<IntentState, 'ready'>; readonly message: string; readonly enable: boolean }
  | { readonly kind: 'none' };

/** The intent chip for an answer: the label and its confidence, the classifier's state, or nothing. */
export function intentChip(answer: IntentAnswer | null): IntentChip {
  if (answer === null || answer.state === 'no-query') return { kind: 'none' };
  if (answer.state === 'ready') {
    const { label, confidence } = answer.result;
    return { kind: 'ready', label: INTENT_LABEL_NAMES[label], definition: INTENT_DEFINITIONS[label], confidence: percent(confidence) };
  }
  return { kind: 'state', state: answer.state, message: INTENT_STATE_MESSAGES[answer.state], enable: answer.state === 'model-missing' };
}

export interface SerpStateView {
  readonly kind: SerpState['status'];
  readonly title: string;
  readonly message: string | null;
  readonly reason?: SerpUnreadableReason;
  /** Whether the state offers "Check for selector updates" in place (an unreadable layout). */
  readonly offerUpdate: boolean;
}

/** The sheet's footer: what was read (`partial`: a cap left results out). */
export function serpFooter(state: SerpState | null): string {
  if (state === null) return 'Reading results…';
  if (state.status !== 'ready') return 'No results read';
  const { results, truncated } = state.snapshot;
  return `${resultsRead(results.length, truncated)}${truncated ? '' : ' on page'}`;
}

/** What the panel says for a state (the `ready` reading itself is drawn by the panel). */
export function serpStateView(state: SerpState): SerpStateView {
  switch (state.status) {
    case 'not-serp':
      return { kind: 'not-serp', title: SERP_NOT_SERP_MESSAGE, message: 'Open a search on a supported engine and frost reads its result page here. frost never runs a search by itself.', offerUpdate: false };
    case 'pending':
      return { kind: 'pending', title: 'Reading this result page…', message: null, offerUpdate: false };
    case 'ready':
      return { kind: 'ready', title: 'Result page', message: null, offerUpdate: false };
    case 'unreadable':
      return { kind: 'unreadable', title: UNREADABLE_TITLE, message: SERP_UNREADABLE_MESSAGES[state.reason], reason: state.reason, offerUpdate: true };
    case 'disabled':
      return { kind: 'disabled', title: 'SERP reading is off', message: SERP_UNREADABLE_MESSAGES[state.reason], reason: state.reason, offerUpdate: false };
  }
}

const SOURCE_LABELS: Readonly<Record<NonNullable<PackStatus['source']>, string>> = { bundled: 'bundled with frost', remote: 'installed update' };

/** The pack in use, as one line. */
export function packStatusText(pack: PackStatus): string {
  if (pack.state === 'disabled' || pack.version === null) return 'Selectors disabled: the bundled pack failed verification';
  const parts = [`Selectors v${pack.version}`];
  if (pack.source !== null) parts.push(SOURCE_LABELS[pack.source]);
  if (pack.published !== null) parts.push(`published ${pack.published}`);
  return parts.join(' · ');
}

/** The update check's line: under way, or how the last one ended (`null` before one). */
export function packUpdateLine(pack: PackStatus): string | null {
  if (pack.checking) return 'Checking for selector updates…';
  return pack.lastUpdate === null ? null : PACK_UPDATE_MESSAGES[pack.lastUpdate.outcome];
}

// ---- What the palette knows (`serp-palette.ts`) ----------------------------------------------------

const latest = new Map<number, SerpTabState>();
let intentKnown: IntentState | undefined;

/** Keeps the last SERP state the chrome saw for a tab (the palette's availability reads it). */
export function rememberSerp(state: SerpTabState): void {
  latest.delete(state.tabId);
  latest.set(state.tabId, state);
  while (latest.size > 32) latest.delete(latest.keys().next().value!);
}

/** Forgets a tab's state once no panel watches it (stale is worse than unknown: main decides). */
export function forgetSerp(tabId: number): void {
  latest.delete(tabId);
}

export function knownSerp(tabId: number): SerpTabState | undefined {
  return latest.get(tabId);
}

/** Keeps where on-device intent stood when the chrome last asked. */
export function rememberIntent(state: IntentState): void {
  intentKnown = state;
}

export function knownIntent(): IntentState | undefined {
  return intentKnown;
}
