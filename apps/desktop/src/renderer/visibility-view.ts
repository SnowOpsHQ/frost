import { formatBytes } from '@app/seo-core';
import { INTENT_LIMITS } from '@app/specs/intent-classifier.spec';
import { ROBOTS_OUTCOME_LABELS } from '@app/specs/seo-indexability.spec';
import { SERP_PARAM_LIMITS } from '@app/specs/serp.spec';
import {
  PROBE_AGENTS,
  PROBE_BASELINE,
  PROBE_CANONICAL_CONFLICT_MESSAGES,
  PROBE_MODELLED_DIRECTIVES_NOTE,
  PROBE_OUTCOME_MESSAGES,
  PROBE_ROBOTS_SERVED_NOTE,
  PROBE_ROBOTS_VERDICT_LABELS,
  PROBE_STATUS_LABELS,
  PROBE_TRUNCATED_NOTE,
  type ProbeAgentId,
  type ProbeAgentKind,
  type ProbeDiffFact,
  type ProbeOutcome,
  type ProbeRobotsVerdict,
} from '@app/specs/visibility-probes.spec';
// Types only (the schema's Zod stays out of this bundle: strict Trusted Types).
import type { ProbeDiff, ProbeDirectives, ProbeRow, ProbesState } from '@app/specs/visibility-probes.schema';
import { formatCount } from './seo-view';
import { percent } from './serp-view';

// The Visibility panel's view model (acceptance `serp-panels.feature.md`, Visibility panel view
// model): main's `ProbesState` as a table with one column per agent and one row per fact, each cell
// marked where main's diff says it differs from the browser baseline. Pure; page- and
// server-derived strings (URLs, directives) pass through as text.

/** The facts the table shows, in order. */
export const PROBE_TABLE_FACTS = ['status', 'redirects', 'robots', 'noindex', 'nofollow', 'canonical', 'wordCount', 'bytes', 'text'] as const;
export type ProbeTableFact = (typeof PROBE_TABLE_FACTS)[number];

export const PROBE_TABLE_FACT_LABELS: Readonly<Record<ProbeTableFact, string>> = {
  status: 'HTTP status',
  redirects: 'Redirects',
  robots: 'robots.txt',
  noindex: 'noindex',
  nofollow: 'nofollow',
  canonical: 'Canonical',
  wordCount: 'Word count',
  bytes: 'Size',
  text: 'Visible text',
};

/** The diff facts that mark each table row. */
const MARKED_BY: Readonly<Record<ProbeTableFact, readonly ProbeDiffFact[]>> = {
  status: ['status'],
  redirects: ['redirects', 'finalUrl'],
  robots: ['robots'],
  noindex: ['noindex'],
  nofollow: ['nofollow'],
  canonical: ['canonical'],
  wordCount: ['wordCount'],
  bytes: ['bytes'],
  text: ['text'],
};

/** A short word for an answer with no HTTP status (the full sentence is the cell's title). */
const OUTCOME_SHORT: Readonly<Record<ProbeOutcome, string>> = {
  pending: 'Waiting…',
  ok: 'OK',
  'http-status': 'Error',
  'not-html': 'Not HTML',
  'parse-failed': 'Unread',
  'private-address': 'Not requested',
  'private-redirect': 'Private redirect',
  'too-many-redirects': 'Too many redirects',
  'bad-redirect': 'Bad redirect',
  'no-location': 'No location',
  unreachable: 'Unreachable',
  timeout: 'Timed out',
  busy: 'Busy',
  stopped: 'Stopped',
};

const VERDICT_SHORT: Readonly<Record<ProbeRobotsVerdict, string>> = { allowed: 'Allowed', disallowed: 'Disallowed', unknown: 'Unknown' };

const DASH = '—';

export interface ProbeCell {
  readonly text: string;
  /** The longer wording, for the cell's tooltip. */
  readonly title?: string;
  /** Main's diff marks this fact for this agent. */
  readonly diff: boolean;
  /** A URL: shown in the monospaced face. */
  readonly mono?: boolean;
}

export interface ProbeColumn {
  readonly agent: ProbeAgentId;
  readonly label: string;
  readonly kind: ProbeAgentKind;
  readonly baseline: boolean;
  /** Its meta robots / `X-Robots-Tag` handling is frost's model (`PROBE_MODELLED_DIRECTIVES_NOTE`). */
  readonly modelled: boolean;
  /** Main's diff lists at least one fact for it. */
  readonly differs: boolean;
}

export interface ProbeTableRow {
  readonly fact: ProbeTableFact;
  readonly label: string;
  readonly cells: readonly ProbeCell[];
}

export interface ProbeTable {
  readonly columns: readonly ProbeColumn[];
  readonly rows: readonly ProbeTableRow[];
}

/** `n` bytes as the shared formatter writes them (`900 B`, `12.8 kB`, `5.2 MB`). */
export { formatBytes };

/** Whether the agent got an HTTP answer (a final status). */
const answered = (row: ProbeRow): boolean => row.status !== null;
const waiting = (row: ProbeRow): boolean => row.outcome === 'pending' || row.outcome === 'stopped';

/** Beside a count or a likeness of a page that was cut. */
const IN_PART = 'in the part read';

/**
 * Where what a row was not seen to say (of `fact`) was looked for (`null`: everywhere it could be). A cut page,
 * header or tag may say it later; an error page's body is not read, only its headers.
 */
function lookedIn(row: ProbeRow, fact?: NonNullable<ProbeRow['unread']>[number]): string | null {
  if (fact !== undefined && row.unread?.includes(fact)) return IN_PART;
  if (row.outcome === 'http-status') return 'in the headers';
  return row.truncated || row.partial ? IN_PART : null;
}

function directivesText(label: string, directives: ProbeDirectives | null): string | null {
  if (directives === null) return null;
  const parts = [directives.general.length > 0 ? `all: ${directives.general.join(', ')}` : null, directives.agent.length > 0 ? `own: ${directives.agent.join(', ')}` : null].filter((part) => part !== null);
  return parts.length === 0 ? null : `${label} ${parts.join('; ')}`;
}

function cellOf(fact: ProbeTableFact, row: ProbeRow, diff: ProbeDiff | undefined, baseline: boolean): Omit<ProbeCell, 'diff'> {
  switch (fact) {
    case 'status':
      return { text: row.status !== null ? String(row.status) : OUTCOME_SHORT[row.outcome], title: PROBE_OUTCOME_MESSAGES[row.outcome] };
    case 'redirects': {
      if (!answered(row) && row.hops.length === 0) return { text: DASH };
      const title = [...row.hops.map((hop) => `${hop.status} ${hop.url}`), ...(row.finalUrl === null ? [] : [`→ ${row.finalUrl}`])].join('\n');
      return { text: row.hops.length === 0 ? 'None' : `${row.hops.length} (${row.hops.map((hop) => hop.status).join(' → ')})`, title: title === '' ? undefined : title };
    }
    case 'robots': {
      if (row.robots === null) return { text: DASH };
      const rule = row.robots.rule === null ? null : `${row.robots.rule.raw} (line ${row.robots.rule.line})`;
      return { text: VERDICT_SHORT[row.robots.verdict], title: [PROBE_ROBOTS_VERDICT_LABELS[row.robots.verdict], rule, row.robots.url].filter((part) => part !== null).join('\n') };
    }
    case 'noindex':
    case 'nofollow': {
      const value = row[fact];
      if (value === null) return { text: DASH };
      const title = [directivesText('meta robots', row.metaRobots), directivesText('X-Robots-Tag', row.xRobotsTag)].filter((part) => part !== null).join('\n');
      const where = lookedIn(row, fact);
      return { text: value ? 'Yes' : where === null ? 'No' : `Not ${where}`, title: title === '' ? undefined : title };
    }
    case 'canonical': {
      if (!answered(row) || (row.canonical === null && row.canonicals === null)) return { text: DASH };
      const conflicts = row.canonicals?.conflicts.map((conflict) => PROBE_CANONICAL_CONFLICT_MESSAGES[conflict]) ?? [];
      const where = lookedIn(row, fact);
      if (row.canonical === null) return { text: where === null ? 'None' : `None ${where}`, title: conflicts.length > 0 ? conflicts.join('\n') : undefined };
      return { text: row.canonical, title: [row.canonical, ...conflicts].join('\n'), mono: true };
    }
    case 'wordCount':
      return { text: row.wordCount === null ? DASH : `${formatCount(row.wordCount)}${row.textTruncated || lookedIn(row) !== null ? ` ${IN_PART}` : ''}` };
    case 'bytes':
      return answered(row) ? { text: `${formatBytes(row.bytes)}${row.truncated ? ' (cut)' : ''}` } : { text: DASH };
    case 'text':
      if (baseline) return { text: waiting(row) || row.wordCount === null ? DASH : 'Baseline' };
      return diff?.textSimilarity === null || diff?.textSimilarity === undefined ? { text: DASH } : { text: `${percent(diff.textSimilarity)} alike${diff.contentTruncated ? ` ${IN_PART}` : ''}` };
  }
}

/** The table for a run (`null` while there are no rows: nothing run yet). */
export function probeTable(state: ProbesState): ProbeTable | null {
  if (state.rows.length === 0) return null;
  const agents = PROBE_AGENTS.filter((agent) => state.rows.some((row) => row.agent === agent.id));
  const diffs = new Map(state.diffs.map((diff) => [diff.agent, diff]));
  const columns: ProbeColumn[] = agents.map((agent) => ({
    agent: agent.id,
    label: agent.label,
    kind: agent.kind,
    baseline: agent.id === PROBE_BASELINE,
    modelled: agent.directives === 'frost-model',
    differs: agent.id !== PROBE_BASELINE && (diffs.get(agent.id)?.facts.length ?? 0) > 0,
  }));
  const rows = PROBE_TABLE_FACTS.map((fact) => ({
    fact,
    label: PROBE_TABLE_FACT_LABELS[fact],
    cells: columns.map((column): ProbeCell => {
      const row = state.rows.find((candidate) => candidate.agent === column.agent)!;
      const diff = diffs.get(column.agent);
      const marked = !column.baseline && diff !== undefined && MARKED_BY[fact].some((marker) => diff.facts.includes(marker));
      return { ...cellOf(fact, row, diff, column.baseline), diff: marked };
    }),
  }));
  return { columns, rows };
}

export interface ProbeChoice {
  readonly agent: ProbeAgentId;
  readonly label: string;
  readonly modelled: boolean;
  /** How many of the table's rows mark this crawler as differing from the browser (0: none). */
  readonly differences: number;
}

export interface ProbeComparisonRow {
  readonly fact: ProbeTableFact;
  readonly label: string;
  /** The browser's cell (never marked). */
  readonly baseline: ProbeCell;
  /** The chosen crawler's cell, marked as the table marks it. */
  readonly cell: ProbeCell;
}

export interface ProbeComparison {
  /** Every crawler in the run, in table order: what the panel's chips offer. */
  readonly choices: readonly ProbeChoice[];
  readonly baseline: ProbeColumn;
  readonly column: ProbeColumn;
  readonly rows: readonly ProbeComparisonRow[];
}

/**
 * One crawler compared with the browser (`serp-panels.feature.md`, Decisions: the probes compare one agent
 * with the browser at a time): `agent` when the run holds it as a crawler, else the first crawler that
 * differs, else the first crawler. `null` when the run has no browser row or no crawler rows.
 */
export function probeComparison(table: ProbeTable, agent: ProbeAgentId | null): ProbeComparison | null {
  const at = table.columns.findIndex((column) => column.baseline);
  if (at < 0) return null;
  const crawlers = table.columns.map((column, index) => ({ column, index })).filter(({ column }) => !column.baseline);
  if (crawlers.length === 0) return null;
  const choices = crawlers.map(({ column, index }) => ({ agent: column.agent, label: column.label, modelled: column.modelled, differences: table.rows.filter((row) => row.cells[index]!.diff).length }));
  const chosen = crawlers.find(({ column }) => column.agent === agent) ?? crawlers.find((_, i) => choices[i]!.differences > 0) ?? crawlers[0]!;
  return {
    choices,
    baseline: table.columns[at]!,
    column: chosen.column,
    rows: table.rows.map((row) => ({ fact: row.fact, label: row.label, baseline: row.cells[at]!, cell: row.cells[chosen.index]! })),
  };
}

export interface ProbeDifference {
  readonly fact: ProbeTableFact;
  readonly label: string;
  /** The browser's value; `null` where the fact is itself a comparison ("4% alike"). */
  readonly from: string | null;
  readonly to: string;
  readonly title?: string;
  readonly mono?: boolean;
}

/** How much of a crawler's page was compared with the browser's: `whole`, only the part frost read, or none of it. */
export type ProbeReach = 'whole' | 'part' | 'none';

/** A crawler whose page could not be compared, and why (`null`: the browser's own page is what is missing). */
export interface ProbeUncompared extends ProbeColumn {
  readonly why: string | null;
}

export interface ProbeDifferences {
  /** Each crawler that differs, with the facts that do, and what is unknown beside them (`limit`; `null`: nothing). */
  readonly differ: readonly (ProbeColumn & { readonly facts: readonly ProbeDifference[]; readonly limit: string | null })[];
  /** Compared whole, with nothing that differs. */
  readonly same: readonly ProbeColumn[];
  /** Nothing differs in the part read; the rest is not known. */
  readonly sameInPart: readonly ProbeColumn[];
  /** Answered, with nothing that differs in the answer, but its page could not be compared. */
  readonly unread: readonly ProbeUncompared[];
  readonly waiting: readonly ProbeColumn[];
  /** Stopped before it could be compared. */
  readonly stopped: readonly ProbeColumn[];
  /** Why the browser's own request got no page (`null`: it did, or is still asked). */
  readonly browser: string | null;
}

/** How far `diff` could look: a page is compared only when both answers were read (main's `diffRow`), and whole only when neither has anything `unread`. */
function reachOf(state: ProbesState, diff: ProbeDiff): ProbeReach {
  const pair = [PROBE_BASELINE, diff.agent].map((agent) => state.rows.find((row) => row.agent === agent));
  if (pair.some((row) => row?.outcome !== 'ok')) return 'none';
  return diff.contentTruncated || pair.some((row) => row?.unread) ? 'part' : 'whole';
}

/** Why an agent's answer has no page to compare, in a few words (`null`: it has one). */
function unreadWhy(row: ProbeRow): string | null {
  if (row.outcome === 'ok') return null;
  return row.outcome === 'http-status' && row.status !== null ? `HTTP ${row.status}` : OUTCOME_SHORT[row.outcome];
}

const LIMITS: Readonly<Record<ProbeReach, string | null>> = {
  whole: null,
  part: 'Compared on part of the page only.',
  none: 'Its page could not be compared.',
};

/** The run told by its differences (`serp-panels.feature.md`, Decisions: The differences spelled out). */
export function probeDifferences(state: ProbesState): ProbeDifferences | null {
  const table = probeTable(state);
  const at = table?.columns.findIndex((column) => column.baseline) ?? -1;
  if (table === null || at < 0) return null;
  const rowOf = (agent: ProbeAgentId) => state.rows.find((row) => row.agent === agent)!;
  const browser = rowOf(PROBE_BASELINE);
  const reach = new Map(state.diffs.map((diff) => [diff.agent, reachOf(state, diff)]));
  const crawlers = table.columns.map((column, index) => ({ column, index })).filter(({ column }) => !column.baseline);
  const only = (keep: (column: ProbeColumn) => boolean) => crawlers.filter(({ column }) => keep(column)).map(({ column }) => column);
  const factsOf = (column: ProbeColumn, index: number): ProbeDifference[] =>
    table.rows
      .filter((row) => row.cells[index]!.diff)
      .map((row) => {
        const [base, cell] = [row.cells[at]!, row.cells[index]!];
        const fact = { fact: row.fact, label: row.label, title: cell.title, mono: cell.mono };
        if (row.fact === 'text') return { ...fact, from: null, to: cell.text };
        if (base.text !== cell.text) return { ...fact, from: base.text, to: cell.text };
        // Redirects that read alike ("None", "1 (301)"): where they ended tells them apart, or how they got there.
        const [here, there] = [browser.finalUrl, rowOf(column.agent).finalUrl];
        if (here !== null && there !== null && here !== there) return { ...fact, from: here, to: there, mono: true };
        return { ...fact, from: base.text, to: `${cell.text}, through other addresses` };
      });
  return {
    differ: crawlers.filter(({ column }) => column.differs).map(({ column, index }) => ({ ...column, facts: factsOf(column, index), limit: LIMITS[reach.get(column.agent) ?? 'none'] })),
    same: only((column) => reach.get(column.agent) === 'whole' && !column.differs),
    sameInPart: only((column) => reach.get(column.agent) === 'part' && !column.differs),
    unread: only((column) => reach.get(column.agent) === 'none' && !column.differs).map((column) => ({ ...column, why: unreadWhy(rowOf(column.agent)) })),
    waiting: only((column) => !reach.has(column.agent) && rowOf(column.agent).outcome !== 'stopped' && state.status === 'running'),
    stopped: only((column) => !reach.has(column.agent) && (rowOf(column.agent).outcome === 'stopped' || state.status !== 'running')),
    browser: browser.outcome === 'ok' || browser.outcome === 'pending' ? null : PROBE_OUTCOME_MESSAGES[browser.outcome],
  };
}

/** One line on where the run stands. */
export function probeSummary(state: ProbesState): string {
  if (state.status === 'idle') return PROBE_STATUS_LABELS.idle;
  if (state.status === 'running') {
    const settled = state.rows.filter((row) => row.outcome !== 'pending').length;
    return `${PROBE_STATUS_LABELS.running} ${settled} of ${state.rows.length} answered`;
  }
  if (state.status === 'stopped') return PROBE_STATUS_LABELS.stopped;
  const answers = state.diffs.filter((diff) => diff.agent !== PROBE_BASELINE).map((diff) => ({ differs: diff.facts.length > 0, reach: reachOf(state, diff) }));
  const differ = answers.filter((answer) => answer.differs).length;
  // What the count does not know: a page not compared, or in part, is never "the same" in silence.
  const none = answers.filter((answer) => answer.reach === 'none').length;
  const part = answers.filter((answer) => answer.reach === 'part').length;
  if (none === answers.length && differ === 0) return `${PROBE_STATUS_LABELS.done}: no agent’s page could be compared with the browser’s`;
  const unknown = [none > 0 ? `${none} could not be compared` : null, part > 0 ? `${part} compared in part` : null].filter((text) => text !== null).join(', ');
  const found = differ > 0 ? `${differ} of ${answers.length} agents ${differ === 1 ? 'differs' : 'differ'} from the browser` : unknown === '' ? 'no difference in the facts compared' : 'no difference found';
  return `${PROBE_STATUS_LABELS.done}: ${found}${unknown === '' ? '' : `; ${unknown}`}`;
}

export interface ProbeNotes {
  readonly truncated: string | null;
  readonly modelled: string | null;
  /** Each robots.txt asked for, and how that ended. */
  readonly robots: readonly { readonly url: string; readonly text: string }[];
  readonly robotsNote: string | null;
}

/** How a robots.txt request ended: "read" only for a file that came. */
function robotsFileText(file: ProbesState['robotsTxt'][number]): string {
  if (file.readAt === null || file.outcome === 'pending') return 'reading…';
  const at = new Date(file.readAt).toLocaleTimeString();
  return file.outcome === 'ok' ? `read ${at}` : `${ROBOTS_OUTCOME_LABELS[file.outcome]}, asked ${at}`;
}

/** The notes a run carries: cut content, the AI crawlers' modelled directives, robots.txt as served to frost. */
export function probeNotes(state: ProbesState): ProbeNotes {
  return {
    truncated: state.diffs.some((diff) => diff.contentTruncated || reachOf(state, diff) === 'part') ? PROBE_TRUNCATED_NOTE : null,
    modelled: state.rows.length > 0 ? PROBE_MODELLED_DIRECTIVES_NOTE : null,
    robots: state.robotsTxt.map((file) => ({ url: file.url, text: robotsFileText(file) })),
    robotsNote: state.robotsTxt.length > 0 ? PROBE_ROBOTS_SERVED_NOTE : null,
  };
}

/** The query box's cap: `serp.classify`'s input (`SerpClassifyInputSchema`). */
export const CLASSIFY_QUERY_MAX = Math.max(SERP_PARAM_LIMITS.maxQueryChars, INTENT_LIMITS.maxQueryChars);

/** The typed query as sent to `serp.classify`: trimmed, cut to the cap (never splitting a surrogate pair); `null` when blank. */
export function classifyQueryInput(value: string): string | null {
  let query = value.trim();
  if (query.length > CLASSIFY_QUERY_MAX) {
    const code = query.charCodeAt(CLASSIFY_QUERY_MAX - 1);
    query = query.slice(0, code >= 0xd800 && code <= 0xdbff ? CLASSIFY_QUERY_MAX - 1 : CLASSIFY_QUERY_MAX);
  }
  return query === '' ? null : query;
}

// ---- What the palette knows (`serp-palette.ts`) ----------------------------------------------------

const latest = new Map<number, ProbesState>();

/** Keeps the last probes state the chrome saw for a tab (the palette's availability reads it). */
export function rememberProbes(state: ProbesState): void {
  latest.delete(state.tabId);
  latest.set(state.tabId, state);
  while (latest.size > 32) latest.delete(latest.keys().next().value!);
}

/** Forgets a tab's probes once no panel watches them (stale is worse than unknown: main decides). */
export function forgetProbes(tabId: number): void {
  latest.delete(tabId);
}

export function knownProbes(tabId: number): ProbesState | undefined {
  return latest.get(tabId);
}
