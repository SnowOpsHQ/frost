// Spec: specs/visibility-probes.spec.ts (PROBE_AGENTS, PROBE_OUTCOME_MESSAGES, PROBE_ROBOTS_VERDICT_LABELS,
// PROBE_DIFF_FACTS, PROBE_TRUNCATED_NOTE, PROBE_MODELLED_DIRECTIVES_NOTE, PROBE_ROBOTS_SERVED_NOTE,
// PROBE_STATUS_LABELS), specs/serp-service.schema.ts (SerpClassifyInputSchema's cap)
// Acceptance: specs/serp-panels.feature.md (Visibility panel view model)
import { describe, expect, test } from 'vitest';
import { ROBOTS_OUTCOME_LABELS } from '@app/specs/seo-indexability.spec';
import { INTENT_LIMITS } from '@app/specs/intent-classifier.spec';
import { SERP_PARAM_LIMITS } from '@app/specs/serp.spec';
import { PROBE_AGENT_IDS, PROBE_AGENTS, PROBE_MODELLED_DIRECTIVES_NOTE, PROBE_OUTCOME_MESSAGES, PROBE_ROBOTS_SERVED_NOTE, PROBE_ROBOTS_VERDICT_LABELS, PROBE_STATUS_LABELS, PROBE_TRUNCATED_NOTE, type ProbeAgentId } from '@app/specs/visibility-probes.spec';
import type { ProbeDiff, ProbeRow, ProbesState } from '@app/specs/visibility-probes.schema';
import { CLASSIFY_QUERY_MAX, PROBE_TABLE_FACTS, classifyQueryInput, forgetProbes, formatBytes, knownProbes, probeComparison, probeDifferences, probeNotes, probeSummary, probeTable, rememberProbes } from '../visibility-view';

const URL_A = 'https://tea.example/guide';

function row(agent: ProbeAgentId, changes: Partial<ProbeRow> = {}): ProbeRow {
  return {
    agent,
    outcome: 'ok',
    status: 200,
    hops: [],
    finalUrl: URL_A,
    robots: { url: 'https://tea.example/robots.txt', verdict: 'allowed', rule: null, groupAgents: ['*'], groupLine: 1, fallback: true },
    metaRobots: { general: [], agent: [] },
    xRobotsTag: { general: [], agent: [] },
    noindex: false,
    nofollow: false,
    canonical: URL_A,
    canonicals: { html: [URL_A], header: null, conflicts: [] },
    contentType: 'text/html',
    bytes: 12_800,
    truncated: false,
    textTruncated: false,
    partial: false,
    wordCount: 420,
    textHash: 'a'.repeat(64),
    textSignature: null,
    title: 'Green tea guide',
    durationMs: 40,
    ...changes,
  };
}

const diff = (agent: ProbeAgentId, facts: ProbeDiff['facts'], changes: Partial<ProbeDiff> = {}): ProbeDiff => ({ agent, facts, textSimilarity: 1, contentTruncated: false, ...changes });

function state(changes: Partial<ProbesState> = {}): ProbesState {
  return {
    version: 4,
    tabId: 3,
    url: URL_A,
    status: 'done',
    rows: PROBE_AGENT_IDS.map((agent) => row(agent)),
    diffs: PROBE_AGENT_IDS.filter((agent) => agent !== 'browser').map((agent) => diff(agent, [])),
    robotsTxt: [{ url: 'https://tea.example/robots.txt', outcome: 'ok', status: 200, readAt: 1_700_000_000_000 }],
    llmsTxt: null,
    startedAt: 1,
    finishedAt: 2,
    ...changes,
  };
}

const IDLE: ProbesState = { version: 0, tabId: 3, url: URL_A, status: 'idle', rows: [], diffs: [], robotsTxt: [], llmsTxt: null, startedAt: null, finishedAt: null };

/** The table's cell for `agent` and `fact`. */
function cell(table: NonNullable<ReturnType<typeof probeTable>>, fact: (typeof PROBE_TABLE_FACTS)[number], agent: ProbeAgentId) {
  const at = table.columns.findIndex((column) => column.agent === agent);
  return table.rows.find((r) => r.fact === fact)!.cells[at]!;
}

describe('Visibility panel view model', () => {
  test('probe-table-shape', () => {
    expect(probeTable(IDLE)).toBeNull();
    const table = probeTable(state())!;
    expect(table.columns.map((column) => column.agent)).toEqual(PROBE_AGENTS.map((agent) => agent.id));
    expect(table.columns[0]).toMatchObject({ agent: 'browser', label: PROBE_AGENTS[0]!.label, baseline: true, modelled: false });
    expect(table.columns.filter((column) => column.modelled).map((column) => column.agent)).toEqual(['gptbot', 'claudebot', 'perplexitybot', 'oai-searchbot', 'chatgpt-user']);
    expect(table.rows.map((r) => r.fact)).toEqual([...PROBE_TABLE_FACTS]);
    expect(PROBE_TABLE_FACTS).toEqual(['status', 'redirects', 'robots', 'noindex', 'nofollow', 'canonical', 'wordCount', 'bytes', 'text']);
    expect(table.rows.map((r) => r.label)).toEqual(['HTTP status', 'Redirects', 'robots.txt', 'noindex', 'nofollow', 'Canonical', 'Word count', 'Size', 'Visible text']);
    for (const r of table.rows) expect(r.cells).toHaveLength(PROBE_AGENTS.length);
  });

  test('eight-columns-fit', () => {
    const table = probeTable(state())!;
    expect(PROBE_AGENT_IDS).toHaveLength(8);
    expect(table.columns).toHaveLength(8);
    expect(table.columns.slice(-2)).toEqual([
      { agent: 'oai-searchbot', label: 'OAI-SearchBot', kind: 'ai', baseline: false, modelled: true, differs: false },
      { agent: 'chatgpt-user', label: 'ChatGPT-User', kind: 'ai', baseline: false, modelled: true, differs: false },
    ]);
    for (const column of table.columns) expect(column.label.length, column.agent).toBeLessThanOrEqual(20);
    for (const r of table.rows) expect(r.cells, r.fact).toHaveLength(8);
    expect(cell(table, 'status', 'chatgpt-user').text).toBe('200');
  });

  test('probe-table-cells', () => {
    const table = probeTable(
      state({
        rows: [
          row('browser'),
          row('googlebot', { noindex: true, xRobotsTag: { general: [], agent: ['noindex'] } }),
          row('bingbot', { hops: [{ url: 'https://tea.example/old', status: 301 }], truncated: true, bytes: 5 * 1024 * 1024 }),
          row('gptbot', { robots: { url: 'https://tea.example/robots.txt', verdict: 'disallowed', rule: { allow: false, raw: 'Disallow: /', line: 4 }, groupAgents: ['GPTBot'], groupLine: 3, fallback: false } }),
          row('claudebot', { outcome: 'pending', status: null, finalUrl: null, robots: null, metaRobots: null, xRobotsTag: null, noindex: null, nofollow: null, canonical: null, canonicals: null, bytes: 0, wordCount: null, textHash: null, title: null, durationMs: null }),
          row('perplexitybot', { outcome: 'unreachable', status: null, finalUrl: null, metaRobots: null, xRobotsTag: null, noindex: null, nofollow: null, canonical: null, canonicals: null, bytes: 0, wordCount: null, textHash: null, title: null }),
        ],
        diffs: [diff('googlebot', ['noindex']), diff('bingbot', ['finalUrl', 'redirects'], { textSimilarity: 0.42 }), diff('gptbot', ['robots']), diff('perplexitybot', ['status'], { textSimilarity: null })],
      }),
    )!;
    expect(cell(table, 'status', 'browser')).toMatchObject({ text: '200', title: PROBE_OUTCOME_MESSAGES.ok });
    expect(cell(table, 'status', 'claudebot')).toMatchObject({ text: 'Waiting…', title: PROBE_OUTCOME_MESSAGES.pending });
    expect(cell(table, 'status', 'perplexitybot')).toMatchObject({ text: 'Unreachable', title: PROBE_OUTCOME_MESSAGES.unreachable });
    expect(cell(table, 'redirects', 'browser').text).toBe('None');
    expect(cell(table, 'redirects', 'bingbot').text).toBe('1 (301)');
    expect(cell(table, 'redirects', 'bingbot').title).toContain('https://tea.example/old');
    expect(cell(table, 'robots', 'browser')).toMatchObject({ text: 'Allowed' });
    expect(cell(table, 'robots', 'gptbot').text).toBe('Disallowed');
    expect(cell(table, 'robots', 'gptbot').title).toContain('Disallow: /');
    expect(cell(table, 'robots', 'claudebot').text).toBe('—');
    expect(probeTable(state({ rows: [row('browser', { robots: { url: null, verdict: 'unknown', rule: null, groupAgents: [], groupLine: null, fallback: false } })] }))!.rows[2]!.cells[0]).toMatchObject({ text: 'Unknown', title: PROBE_ROBOTS_VERDICT_LABELS.unknown });
    expect(cell(table, 'noindex', 'browser').text).toBe('No');
    expect(cell(table, 'noindex', 'googlebot').text).toBe('Yes');
    expect(cell(table, 'noindex', 'googlebot').title).toContain('noindex');
    expect(cell(table, 'noindex', 'claudebot').text).toBe('—');
    expect(cell(table, 'nofollow', 'browser').text).toBe('No');
    expect(cell(table, 'canonical', 'browser')).toMatchObject({ text: URL_A, mono: true });
    expect(cell(table, 'canonical', 'perplexitybot').text).toBe('—');
    expect(probeTable(state({ rows: [row('browser', { canonical: null, canonicals: { html: [], header: null, conflicts: [] } })] }))!.rows[5]!.cells[0]!.text).toBe('None');
    expect(cell(table, 'wordCount', 'browser').text).toBe('420');
    expect(cell(table, 'wordCount', 'claudebot').text).toBe('—');
    expect(cell(table, 'bytes', 'browser').text).toBe('12.8 kB');
    expect(cell(table, 'bytes', 'bingbot').text).toBe('5.2 MB (cut)');
    expect(cell(table, 'text', 'browser').text).toBe('Baseline');
    expect(cell(table, 'text', 'bingbot').text).toBe('42% alike');
    expect(cell(table, 'text', 'perplexitybot').text).toBe('—');
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(900)).toBe('900 B');
    expect(formatBytes(1536)).toBe('1.5 kB');
  });

  test('probe-diff-marks', () => {
    const marked = state({
      diffs: [diff('googlebot', ['noindex']), diff('bingbot', ['finalUrl']), diff('gptbot', ['robots', 'wordCount', 'bytes', 'text', 'canonical', 'status']), diff('claudebot', ['nofollow']), diff('perplexitybot', ['redirects'])],
    });
    const table = probeTable(marked)!;
    const marks = (agent: ProbeAgentId) => table.rows.filter((r) => r.cells[table.columns.findIndex((c) => c.agent === agent)]!.diff).map((r) => r.fact);
    expect(marks('browser')).toEqual([]);
    expect(marks('googlebot')).toEqual(['noindex']);
    expect(marks('bingbot')).toEqual(['redirects']);
    expect(marks('gptbot')).toEqual(['status', 'robots', 'canonical', 'wordCount', 'bytes', 'text']);
    expect(marks('claudebot')).toEqual(['nofollow']);
    expect(marks('perplexitybot')).toEqual(['redirects']);
    // Columns say whether they differ at all.
    expect(table.columns.filter((column) => column.differs).map((column) => column.agent)).toEqual(['googlebot', 'bingbot', 'gptbot', 'claudebot', 'perplexitybot']);
    expect(probeSummary(marked)).toBe('Done: 5 of 5 agents differ from the browser');
    expect(probeSummary(state())).toBe('Done: no difference in the facts compared');
    expect(probeSummary(IDLE)).toBe(PROBE_STATUS_LABELS.idle);
    expect(probeSummary(state({ status: 'running', rows: [row('browser'), row('googlebot', { outcome: 'pending' }), row('bingbot', { outcome: 'pending' })] }))).toBe('Probing… 1 of 3 answered');
    expect(probeSummary(state({ status: 'stopped', diffs: [] }))).toBe('Stopped');
  });

  test('probe-differences', () => {
    expect(probeDifferences(IDLE)).toBeNull();
    const found = probeDifferences(
      state({
        status: 'running',
        rows: PROBE_AGENT_IDS.map((agent) =>
          row(
            agent,
            agent === 'googlebot' ? { noindex: true }
            : agent === 'bingbot' ? { finalUrl: 'https://tea.example/bing' }
            : agent === 'gptbot' ? { robots: { url: 'https://tea.example/robots.txt', verdict: 'disallowed', rule: { raw: 'Disallow: /', line: 2 }, groupAgents: ['gptbot'], groupLine: 1, fallback: false } as ProbeRow['robots'] }
            : agent === 'perplexitybot' ? { outcome: 'pending', status: null }
            : agent === 'oai-searchbot' ? { outcome: 'stopped', status: null }
            : {},
          ),
        ),
        diffs: [diff('googlebot', ['noindex']), diff('bingbot', ['finalUrl']), diff('gptbot', ['robots', 'text'], { textSimilarity: 0.04 }), diff('claudebot', []), diff('chatgpt-user', [])],
      }),
    )!;
    expect(found.differ.map((agent) => [agent.agent, agent.facts.map((fact) => [fact.label, fact.from, fact.to])])).toEqual([
      ['googlebot', [['noindex', 'No', 'Yes']]],
      // Neither was redirected in a way that reads differently: the addresses they ended at do.
      ['bingbot', [['Redirects', URL_A, 'https://tea.example/bing']]],
      ['gptbot', [['robots.txt', 'Allowed', 'Disallowed'], ['Visible text', null, '4% alike']]],
    ]);
    // The rule that decides it is the value's tooltip.
    expect(found.differ[2]!.facts[0]!.title).toContain('Disallow: / (line 2)');
    // Only a crawler that was compared is the same; the others say where they stand.
    const names = (agents: readonly { readonly agent: string }[]) => agents.map((agent) => agent.agent);
    expect([names(found.same), names(found.waiting), names(found.stopped)]).toEqual([['claudebot', 'chatgpt-user'], ['perplexitybot'], ['oai-searchbot']]);
    expect(found.browser).toBeNull();
    // Hops that differ with the same statuses and the same end.
    const hops = (url: string) => [{ url, status: 301 }] as ProbeRow['hops'];
    const other = probeDifferences(state({ rows: [row('browser', { hops: hops('https://tea.example/a') }), row('googlebot', { hops: hops('https://tea.example/b') })], diffs: [diff('googlebot', ['redirects'])] }))!;
    expect(other.differ[0]!.facts[0]).toMatchObject({ from: '1 (301)', to: '1 (301), through other addresses' });
    // The browser's own request got no page: what the others are compared with.
    expect(probeDifferences(state({ rows: [row('browser', { outcome: 'timeout', status: null }), row('googlebot')], diffs: [diff('googlebot', ['status'])] }))!.browser).toBe(PROBE_OUTCOME_MESSAGES.timeout);
    expect(probeDifferences(state({ rows: [row('browser', { outcome: 'pending', status: null }), row('googlebot', { outcome: 'pending', status: null })], diffs: [] }))!.browser).toBeNull();
  });

  test('probe-pages-not-compared', () => {
    // Every one answered 200, and main found no fact that differs: but these pages were never compared.
    const run = state({
      rows: PROBE_AGENT_IDS.map((agent) => row(agent, agent === 'googlebot' ? { outcome: 'not-html' } : agent === 'bingbot' ? { outcome: 'parse-failed' } : agent === 'gptbot' ? { partial: true } : agent === 'claudebot' ? { outcome: 'http-status', status: 403 } : {})),
      diffs: PROBE_AGENT_IDS.filter((agent) => agent !== 'browser').map((agent) => diff(agent, agent === 'claudebot' ? ['status'] : [], { contentTruncated: agent === 'gptbot' })),
    });
    const found = probeDifferences(run)!;
    expect(found.same.map((agent) => agent.agent)).toEqual(['perplexitybot', 'oai-searchbot', 'chatgpt-user']);
    expect(found.sameInPart.map((agent) => agent.agent)).toEqual(['gptbot']);
    expect(found.unread.map((agent) => [agent.agent, agent.why])).toEqual([['googlebot', 'Not HTML'], ['bingbot', 'Unread']]);
    // One that differs says what is not known beside it.
    expect(found.differ.map((agent) => [agent.agent, agent.limit])).toEqual([['claudebot', 'Its page could not be compared.']]);
    expect(probeSummary(run)).toBe('Done: 1 of 7 agents differs from the browser; 3 could not be compared, 1 compared in part');
    // None differs: never "no difference in the facts compared" while one was not compared, or only in part.
    const quiet = (changes: Partial<ProbeRow>, cut = false) => state({ rows: PROBE_AGENT_IDS.map((agent) => row(agent, agent === 'gptbot' ? changes : {})), diffs: PROBE_AGENT_IDS.filter((agent) => agent !== 'browser').map((agent) => diff(agent, [], { contentTruncated: cut && agent === 'gptbot' })) });
    expect(probeSummary(quiet({ outcome: 'not-html' }))).toBe('Done: no difference found; 1 could not be compared');
    expect(probeSummary(quiet({ partial: true }, true))).toBe('Done: no difference found; 1 compared in part');
    // The browser's own page is what is missing: nothing was compared, and no crawler is blamed.
    const blind = state({ rows: PROBE_AGENT_IDS.map((agent) => row(agent, agent === 'browser' ? { outcome: 'not-html' } : {})) });
    expect(probeSummary(blind)).toBe('Done: no agent’s page could be compared with the browser’s');
    expect(probeDifferences(blind)!.same).toEqual([]);
    expect(probeDifferences(blind)!.unread.map((agent) => agent.why)).toEqual(Array(7).fill(null));
    expect(probeDifferences(blind)!.browser).toBe(PROBE_OUTCOME_MESSAGES['not-html']);
    // A crawler that differs in the part read.
    const some = state({ rows: [row('browser', { truncated: true }), row('googlebot', { noindex: true })], diffs: [diff('googlebot', ['noindex'], { contentTruncated: true })] });
    expect(probeDifferences(some)!.differ[0]!.limit).toBe('Compared on part of the page only.');
  });

  test('probe-facts-of-what-was-read', () => {
    const none = { canonical: null, canonicals: { html: [], header: null, conflicts: [] } };
    const table = probeTable(
      state({
        rows: [
          row('browser', none),
          // Cut at a cap: a later tag may say more, and there are more words.
          row('googlebot', { ...none, partial: true, wordCount: 1_234 }),
          row('bingbot', { ...none, truncated: true, noindex: true }),
          // Only the text's count hit its budget: the tags were all read.
          row('gptbot', { ...none, textTruncated: true }),
          // Answered 200, and its reading failed: nothing of it is known.
          row('claudebot', { outcome: 'parse-failed', metaRobots: null, xRobotsTag: null, noindex: null, nofollow: null, canonical: null, canonicals: null, wordCount: null, textHash: null, title: null }),
          // An error page's body is not read: only its headers are.
          row('perplexitybot', { ...none, outcome: 'http-status', status: 403, metaRobots: null, wordCount: null, textHash: null, title: null }),
          // Another kind of file has only headers to say it.
          row('oai-searchbot', { ...none, outcome: 'not-html', metaRobots: null, wordCount: null, textHash: null, title: null }),
        ],
        diffs: [diff('googlebot', ['text'], { textSimilarity: 0.4, contentTruncated: true }), diff('gptbot', [], { contentTruncated: true })],
      }),
    )!;
    const texts = (agent: ProbeAgentId) => (['noindex', 'nofollow', 'canonical', 'wordCount'] as const).map((fact) => cell(table, fact, agent).text);
    expect(texts('browser')).toEqual(['No', 'No', 'None', '420']);
    expect(texts('googlebot')).toEqual(['Not in the part read', 'Not in the part read', 'None in the part read', '1,234 in the part read']);
    expect(texts('bingbot')).toEqual(['Yes', 'Not in the part read', 'None in the part read', '420 in the part read']);
    expect(texts('gptbot')).toEqual(['No', 'No', 'None', '420 in the part read']);
    expect(texts('claudebot')).toEqual(['—', '—', '—', '—']);
    expect(texts('perplexitybot')).toEqual(['Not in the headers', 'Not in the headers', 'None in the headers', '—']);
    expect(texts('oai-searchbot')).toEqual(['No', 'No', 'None', '—']);
    expect(cell(table, 'text', 'googlebot').text).toBe('40% alike in the part read');
    // A header or tag that was cut: only what it may still say is not known, and its crawler is never "the same".
    const cut = state({
      rows: [row('browser', { nofollow: true }), row('googlebot', { ...none, unread: ['nofollow', 'canonical'] }), row('bingbot', { nofollow: true })],
      diffs: [diff('googlebot', []), diff('bingbot', [])],
    });
    const said = probeTable(cut)!;
    expect((['noindex', 'nofollow', 'canonical', 'wordCount'] as const).map((fact) => cell(said, fact, 'googlebot').text)).toEqual(['No', 'Not in the part read', 'None in the part read', '420']);
    expect(probeDifferences(cut)!.sameInPart.map((agent) => agent.agent)).toEqual(['googlebot']);
    expect(probeDifferences(cut)!.same.map((agent) => agent.agent)).toEqual(['bingbot']);
    expect(probeSummary(cut)).toBe('Done: no difference found; 1 compared in part');
    expect(probeNotes(cut).truncated).toBe(PROBE_TRUNCATED_NOTE);
  });

  test('probe-comparison', () => {
    const marked = state({
      rows: PROBE_AGENT_IDS.map((agent) => (agent === 'gptbot' ? row(agent, { robots: { url: 'https://tea.example/robots.txt', verdict: 'disallowed', rule: { allow: false, raw: 'Disallow: /', line: 4 }, groupAgents: ['GPTBot'], groupLine: 3, fallback: false } }) : agent === 'claudebot' ? row(agent, { wordCount: 300, bytes: 9_000 }) : row(agent))),
      diffs: [diff('googlebot', []), diff('bingbot', []), diff('gptbot', ['robots']), diff('claudebot', ['wordCount', 'bytes', 'text'], { textSimilarity: 0.71 }), diff('perplexitybot', []), diff('oai-searchbot', []), diff('chatgpt-user', [])],
    });
    const table = probeTable(marked)!;
    // No choice yet: the first crawler that differs; each crawler with the rows that differ, in table order.
    const first = probeComparison(table, null)!;
    expect(first.column.agent).toBe('gptbot');
    expect(first.baseline).toMatchObject({ agent: 'browser', baseline: true });
    expect(first.choices.map((choice) => [choice.agent, choice.differences])).toEqual([
      ['googlebot', 0],
      ['bingbot', 0],
      ['gptbot', 1],
      ['claudebot', 3],
      ['perplexitybot', 0],
      ['oai-searchbot', 0],
      ['chatgpt-user', 0],
    ]);
    expect(first.choices.find((choice) => choice.agent === 'googlebot')).toMatchObject({ label: PROBE_AGENTS[1]!.label, modelled: false });
    expect(first.choices.find((choice) => choice.agent === 'gptbot')!.modelled).toBe(true);
    // A row per fact: the browser's cell and the crawler's, marked where the table marks it.
    expect(first.rows.map((r) => r.fact)).toEqual([...PROBE_TABLE_FACTS]);
    expect(first.rows.find((r) => r.fact === 'robots')).toMatchObject({ label: 'robots.txt', baseline: { text: 'Allowed', diff: false }, cell: { text: 'Disallowed', diff: true } });
    expect(first.rows.filter((r) => r.cell.diff).map((r) => r.fact)).toEqual(['robots']);
    // A chosen crawler.
    const claude = probeComparison(table, 'claudebot')!;
    expect(claude.column.agent).toBe('claudebot');
    expect(claude.rows.filter((r) => r.cell.diff).map((r) => r.fact)).toEqual(['wordCount', 'bytes', 'text']);
    expect(claude.rows.find((r) => r.fact === 'wordCount')).toMatchObject({ baseline: { text: '420' }, cell: { text: '300' } });
    expect(claude.rows.find((r) => r.fact === 'text')!.cell.text).toBe('71% alike');
    // The browser is never the choice, nor an agent the run doesn't hold: the default instead.
    expect(probeComparison(table, 'browser')!.column.agent).toBe('gptbot');
    const fewer = probeTable(state({ rows: [row('browser'), row('googlebot'), row('bingbot')], diffs: [diff('googlebot', []), diff('bingbot', [])] }))!;
    expect(probeComparison(fewer, 'claudebot')!.column.agent).toBe('googlebot');
    // None differs: the first crawler.
    expect(probeComparison(probeTable(state())!, null)!.column.agent).toBe('googlebot');
    // No crawler rows: no comparison.
    expect(probeComparison(probeTable(state({ rows: [row('browser')], diffs: [] }))!, null)).toBeNull();
  });

  test('probe-notes', () => {
    expect(probeNotes(IDLE)).toEqual({ truncated: null, modelled: null, robots: [], robotsNote: null });
    const notes = probeNotes(state({ diffs: [diff('bingbot', ['wordCount'], { contentTruncated: true })] }));
    expect(notes.truncated).toBe(PROBE_TRUNCATED_NOTE);
    expect(notes.modelled).toBe(PROBE_MODELLED_DIRECTIVES_NOTE);
    expect(notes.robotsNote).toBe(PROBE_ROBOTS_SERVED_NOTE);
    const at = new Date(1_700_000_000_000).toLocaleTimeString();
    expect(notes.robots).toEqual([{ url: 'https://tea.example/robots.txt', text: `read ${at}` }]);
    // How each request ended: only a file that came was read.
    const files = (['pending', 'unavailable', 'forbidden', 'server-error', 'timeout'] as const).map((outcome) => ({ url: 'https://tea.example/robots.txt', outcome, status: outcome === 'unavailable' ? 404 : null, readAt: outcome === 'pending' ? null : 1_700_000_000_000 }));
    expect(probeNotes(state({ robotsTxt: files })).robots.map((file) => file.text)).toEqual([
      'reading…',
      `${ROBOTS_OUTCOME_LABELS.unavailable}, asked ${at}`,
      `${ROBOTS_OUTCOME_LABELS.forbidden}, asked ${at}`,
      `${ROBOTS_OUTCOME_LABELS['server-error']}, asked ${at}`,
      `${ROBOTS_OUTCOME_LABELS.timeout}, asked ${at}`,
    ]);
    expect(probeNotes(state({ robotsTxt: [{ ...files[1]!, status: 400 }] })).robots.map((file) => file.text)).toEqual([`Request refused (no restrictions), asked ${at}`]);
    expect(probeNotes(state()).truncated).toBeNull();
  });

  test('classify-query-input', () => {
    expect(CLASSIFY_QUERY_MAX).toBe(Math.max(SERP_PARAM_LIMITS.maxQueryChars, INTENT_LIMITS.maxQueryChars));
    expect(classifyQueryInput('  green tea  ')).toBe('green tea');
    expect(classifyQueryInput('   ')).toBeNull();
    expect(classifyQueryInput('')).toBeNull();
    expect(classifyQueryInput('a'.repeat(CLASSIFY_QUERY_MAX + 50))).toHaveLength(CLASSIFY_QUERY_MAX);
    // A surrogate pair at the cut is dropped whole.
    const cut = classifyQueryInput(`${'a'.repeat(CLASSIFY_QUERY_MAX - 1)}😀b`)!;
    expect(cut).toBe('a'.repeat(CLASSIFY_QUERY_MAX - 1));
  });

  test('probes-known-state', () => {
    // What the palette reads: the last probes a panel saw for the tab, forgotten once no panel watches them.
    const running = state({ tabId: 8, status: 'running' });
    expect(knownProbes(8)).toBeUndefined();
    rememberProbes(running);
    expect(knownProbes(8)).toBe(running);
    expect(knownProbes(3)).toBeUndefined();
    forgetProbes(8);
    expect(knownProbes(8)).toBeUndefined();
  });
});
