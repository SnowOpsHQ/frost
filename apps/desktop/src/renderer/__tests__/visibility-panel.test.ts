// @vitest-environment jsdom
// Acceptance: specs/serp-panels.feature.md (Visibility panel), specs/surface-parts.feature.md (An answer is of one page)
import { act, createElement } from 'react';
import { beforeEach, expect, vi } from 'vitest';
import type { TabState } from '@app/specs/browser.spec';
import { PROBE_AGENT_IDS, type ProbeAgentId } from '@app/specs/visibility-probes.spec';
import type { ProbeRow, ProbesState } from '@app/specs/visibility-probes.schema';
import { later, panelCases, panelHost } from './panel-cases';
import { tabAt } from './search-panels-fixtures';

type Watch = { readonly tabId: number; readonly sinceVersion: number };
const main = vi.hoisted(() => ({ watch: vi.fn(), run: vi.fn(), stop: vi.fn() }));
vi.mock('../ipc', () => {
  const never = () => new Promise<never>(() => undefined);
  const procedure: unknown = new Proxy(() => undefined, { get: (_target, key) => (key === 'then' ? undefined : key === 'query' || key === 'mutate' ? never : procedure) });
  const known: Record<string, unknown> = { watchProbes: { query: main.watch }, runProbes: { mutate: main.run }, stopProbes: { mutate: main.stop } };
  const serp = new Proxy({}, { get: (_target, key) => known[String(key)] ?? procedure });
  return { ipc: new Proxy({}, { get: (_target, key) => (key === 'serp' ? serp : procedure) }), actions: new Proxy({}, { get: () => never }) };
});
Element.prototype.scrollIntoView = () => undefined;
const { Visibility } = await import('../components/seo/Visibility');

const PAGE = 'https://tea.example/guide';
const { draw, settle, all, one, text, press, goElsewhere, focused, elsewhere } = panelHost();
let asked: { input: Watch; answer: (state: ProbesState) => void; fail: (reason: unknown) => void }[] = [];
const say = async (state: ProbesState) => {
  await act(async () => asked.at(-1)!.answer(state));
  await settle();
};
const show = (tab: TabState) => draw(createElement(Visibility, { tab, audit: null }));

const row = (agent: ProbeAgentId, changes: Partial<ProbeRow> = {}): ProbeRow => ({
  agent, outcome: 'ok', status: 200, hops: [], finalUrl: PAGE, robots: null, metaRobots: null, xRobotsTag: null, noindex: false, nofollow: false, canonical: null, canonicals: null,
  contentType: 'text/html', bytes: 100, truncated: false, textTruncated: false, partial: false, wordCount: 10, textHash: 'a'.repeat(64), textSignature: null, title: null, durationMs: 1, ...changes,
});
const run = (version: number, status: ProbesState['status'], changes: Partial<Record<ProbeAgentId, Partial<ProbeRow>>> = {}, url = PAGE): ProbesState => ({
  version, tabId: 1, url, status, startedAt: 1, finishedAt: status === 'running' ? null : 2, robotsTxt: [], llmsTxt: null,
  rows: status === 'idle' ? [] : PROBE_AGENT_IDS.map((agent) => row(agent, status === 'running' ? { outcome: 'pending', status: null } : changes[agent])),
  diffs: status === 'done' ? PROBE_AGENT_IDS.filter((agent) => agent !== 'browser').map((agent) => ({ agent, facts: [], textSimilarity: 1, contentTruncated: changes[agent]?.partial ?? false })) : [],
});

beforeEach(() => {
  asked = [];
  main.watch.mockReset().mockImplementation((input: Watch) => {
    const { promise, answer, fail } = later<ProbesState>();
    asked.push({ input, answer, fail });
    return promise;
  });
  main.run.mockReset().mockResolvedValue('started');
  main.stop.mockReset().mockResolvedValue('started');
});

panelCases('visibility', {
  'partial-answer': async () => {
    await show(tabAt(PAGE));
    await say(run(1, 'done', { googlebot: { outcome: 'not-html' }, bingbot: { outcome: 'parse-failed' }, gptbot: { partial: true } }));
    // In the open, not behind the disclosure of every fact.
    expect(one('visibility-summary')!.textContent).toBe('Done: no difference found; 2 could not be compared, 1 compared in part');
    expect(one('visibility-same')!.textContent).not.toMatch(/Googlebot|Bingbot|GPTBot/);
    expect(one('visibility-unread')!.textContent).toMatch(/^Page could not be compared.*\(Not HTML\).*\(Unread\)$/);
    expect(one('visibility-same-in-part')!.textContent).toMatch(/^No difference in the part readGPTBot/);
    expect(one('visibility-unread')!.closest('details')).toBeNull();
  },
  'failed-answer': async () => {
    await show(tabAt(PAGE));
    await act(async () => asked[0]!.fail(new Error('gone')));
    // Not "Not run": that is not known. A run can still be asked for; one that does not start says so.
    expect(one('visibility-summary')!.textContent).toBe('Looking for a run of this page…');
    main.run.mockResolvedValue('not-started');
    await press(one('visibility-run'));
    expect(one('visibility-summary')!.textContent).toBe('The probes could not start on this tab.');
    // It was that page's: another page's says nothing of it.
    await show(tabAt('https://tea.example/other', 2));
    expect(text()).not.toContain('could not start');
  },
  'answer-for-the-page-before': async () => {
    await show(tabAt(PAGE));
    await say(run(1, 'done'));
    expect(one('visibility-result')).not.toBeNull();
    // Another address in the same document: the last page's result goes at once.
    await show(tabAt('https://tea.example/other'));
    expect(one('visibility-result')).toBeNull();
    // A place in the page keeps it.
    await show(tabAt(`${PAGE}#leaves`));
    expect(one('visibility-result')).not.toBeNull();
    // A reload: the answer names no document, so main is asked anew, and what it said before is not shown.
    const before = asked.length;
    const old = asked.at(-1)!;
    await show(tabAt(PAGE, 2));
    expect(one('visibility-result')).toBeNull();
    expect(asked.slice(before).map((call) => call.input.sinceVersion)).toEqual([-1]);
    await act(async () => old.answer(run(2, 'done')));
    expect(one('visibility-result')).toBeNull();
    await say(run(3, 'idle'));
    expect(one('visibility-summary')!.dataset.status).toBe('idle');
    // Main names a very long address by its first part only: two pages that share it are two pages.
    const long = (end: string) => `https://tea.example/?q=${'x'.repeat(3_000)}${end}`;
    const cut = long('').slice(0, 2_048);
    await show(tabAt(long('a'), 2));
    await say(run(4, 'done', {}, cut));
    expect(one('visibility-result')).not.toBeNull();
    const asks = asked.length;
    await show(tabAt(long('b'), 2));
    expect(one('visibility-result')).toBeNull();
    expect(asked.slice(asks).map((call) => call.input.sinceVersion)).toEqual([-1]);
    await say(run(5, 'done', {}, cut));
    expect(one('visibility-result')).not.toBeNull();
    // An answer that names no page is of the one it was asked for.
    await say(run(6, 'done', {}, ''));
    await show(tabAt('https://tea.example/short', 2));
    expect(one('visibility-result')).toBeNull();
  },
  'answer-after-another-choice': async () => {
    // Stopped, then an answer of the run that was still going: main's word is the last one, whichever it is.
    const started = later<string>();
    main.run.mockReturnValue(started.promise);
    await show(tabAt(PAGE));
    await say(run(1, 'idle'));
    await press(one('visibility-run'));
    // The tab goes to another page, whose own run is asked for and starts, before the first is refused.
    await show(tabAt('https://tea.example/other', 2));
    main.run.mockResolvedValue('started');
    await press(one('visibility-run'));
    await act(async () => started.answer('not-started'));
    expect(text()).not.toContain('could not start');
    await say(run(2, 'running', {}, 'https://tea.example/other'));
    expect(focused()).toBe(one('visibility-stop'));
    // On one page: a press refused after a later one started says nothing of it.
    const first = later<string>();
    await say(run(3, 'done', {}, 'https://tea.example/other'));
    main.run.mockReturnValue(first.promise);
    await press(one('visibility-run'));
    main.run.mockResolvedValue('started');
    await press(one('visibility-run'));
    await act(async () => first.answer('not-started'));
    expect(text()).not.toContain('could not start');
  },
  'navigation-while-waiting': async () => {
    await show(tabAt(PAGE));
    await say(run(1, 'running'));
    await act(async () => one('visibility-stop')!.focus());
    // Stop and the summary go with the page: focus goes to the words above Run, never to Run itself.
    await show(tabAt('https://tea.example/other', 2));
    expect(one('visibility-stop')).toBeNull();
    expect(focused()).toBe(one('visibility-disclosure'));
    await say(run(2, 'idle', {}, 'https://tea.example/other'));
    expect(focused()).toBe(one('visibility-disclosure'));
  },
  'focused-control-goes-away': async () => {
    await show(tabAt(PAGE));
    await say(run(1, 'running'));
    await act(async () => one('visibility-stop')!.focus());
    await say(run(2, 'done'));
    expect(focused()).toBe(one('visibility-summary'));
    // The user went elsewhere before the run ended.
    await say(run(3, 'running'));
    await act(async () => one('visibility-stop')!.focus());
    await goElsewhere();
    await say(run(4, 'done'));
    expect(focused()).toBe(elsewhere());
    // Run on a page that is no web page: disabled.
    await act(async () => one('visibility-run')!.focus());
    await show(tabAt('about:blank', 2));
    expect((one('visibility-run') as HTMLButtonElement).disabled).toBe(true);
    expect(focused()).toBe(one('visibility-disclosure'));
    expect(all('[data-testid="visibility-result"]')).toHaveLength(0);
  },
});
