// @vitest-environment jsdom
// Acceptance: specs/help.feature.md, Explore frost (start-view-first-audit, explore-sample-audit),
// specs/browser-polish.feature.md, New-tab page (start-view-tools, jump-groups-by-site, jump-tile-audit-result).
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { HistoryVisitAnswer } from '@app/ipc-contract';
import { pageAuditSummary } from '@app/specs/audit-summary.spec';
import { EXPLORE_FROST as copy } from '@app/specs/help.spec';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const never = () => new Promise<never>(() => undefined);
const navigate = vi.fn();
const listProjects = vi.fn(async () => []);
const agent = vi.fn(never);
let configured = false;
let visited = false;
let visits: Partial<HistoryVisitAnswer>[] = [];
const showHistory = vi.fn(async () => undefined);
vi.mock('../ipc', () => ({
  ipc: {
    agent: { watch: { query: agent } },
    help: { watch: { query: never } },
    account: { watch: { query: never }, settingsWatch: { query: never } },
    gsc: { watch: { query: never } },
  },
  actions: {
    jumpBackIn: async () => ({ mostVisited: [], recent: visited ? [{ url: 'https://example.org/', title: 'Visited' }] : visits }),
    showHistory,
    navigate,
    listProjects,
    focusPage: async () => false,
  },
}));
vi.mock('../settings-hooks', () => ({ useGscStatus: () => ({ configured }) }));
vi.mock('../components/changes/projects-sheet', () => ({ openProjects: vi.fn(), closeProjects: vi.fn(), onProjectsOpened: () => () => undefined }));

const { StartView } = await import('../components/StartView');
const { onHelpSheetRequest } = await import('../help-palette');
let host: HTMLElement;
let root: Root;
beforeEach(() => {
  window.localStorage.clear();
  vi.clearAllMocks();
  visited = configured = false;
  visits = [];
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});
const find = (name: string) => host.querySelector<HTMLElement>(`[data-testid="${name}"]`);
const show = (id = 1) => act(async () => root.render(createElement(StartView, { tabId: id })));

test('start-view-first-audit', async () => {
  const request = vi.fn();
  const stop = onHelpSheetRequest(request);
  await show();
  expect(find('start-invite')?.textContent).toContain(copy.hint);
  expect(find('setup-checklist')).toBeNull();
  expect(agent).not.toHaveBeenCalled();
  expect(listProjects).not.toHaveBeenCalled();
  act(() => find('start-sample')!.click());
  expect(request).toHaveBeenCalledWith('explore');
  expect(navigate).not.toHaveBeenCalled();
  expect(window.localStorage.length).toBe(0);
  stop();
  visited = true;
  await show(2);
  expect(find('jump-back-in')).not.toBeNull();
  expect(find('start-invite')).toBeNull();
});

test('start-view-tools', async () => {
  const { openProjects } = await import('../components/changes/projects-sheet');
  const crawl = await import('../components/crawl/crawl-sheet');
  const answers = await import('../components/ai-answers/ai-answers-sheet');
  const [crawled, asked] = [vi.fn(), vi.fn()];
  const stops = [crawl.onCrawlOpened(crawled), answers.onAiAnswersOpened(asked)];
  await show();
  const tools = [...find('start-tools')!.querySelectorAll('button')];
  expect(tools.map((button) => button.textContent)).toEqual(['Projects', 'Site Crawl', 'AI Answers', 'History']);
  for (const button of tools) act(() => button.click());
  for (const opened of [openProjects, crawled, asked, showHistory]) expect(opened).toHaveBeenCalledOnce();
  for (const stop of stops) stop();
  crawl.closeCrawl();
  answers.closeAiAnswers();
});

test('jump-groups-by-site', async () => {
  visits = [
    { url: 'https://one.example/', title: 'One' },
    { url: 'https://kitchen.example/guide?page=2', title: 'Guide' },
    { url: 'https://two.example/x', title: '' },
    { url: 'https://kitchen.example/', title: 'Kitchen' },
  ];
  await show();
  const groups = () => [...host.querySelectorAll('.jump-tiles')].map((list) => [
    document.getElementById(list.getAttribute('aria-labelledby')!)?.textContent,
    ...[...list.querySelectorAll('.jump-tile')].map((tile) => `${tile.querySelector('.jump-label')!.textContent} | ${tile.querySelector('.jump-place')!.textContent}`),
  ]);
  expect(groups()).toEqual([
    ['kitchen.example', 'Guide | /guide?page=2', 'Kitchen | /'],
    ['Other sites', 'One | one.example', 'two.example | /x'],
  ]);
  // The first site's name is beside the title.
  expect(host.querySelector('#jump-title')!.nextElementSibling?.textContent).toBe('kitchen.example');
  // One page a site: one group, under the title alone.
  visits = visits.slice(0, 1);
  await show(2);
  expect(groups()).toEqual([['Jump back in', 'One | one.example']]);
});

test('jump-tile-audit-result', async () => {
  const audited = (error: number, warning: number) => pageAuditSummary({ error, warning, info: 5 }, Date.now())!;
  visits = [
    { url: 'https://a.example/', title: 'A', auditSummary: audited(1, 2) },
    { url: 'https://b.example/', title: 'B', auditSummary: audited(0, 0) },
    { url: 'https://c.example/', title: 'C' },
  ];
  await show();
  const results = [...host.querySelectorAll('.jump-tile')].map((tile) => [tile.querySelector('.jump-audit-text')?.textContent, tile.querySelector('.status-mark')?.getAttribute('data-status'), tile.querySelector('time')?.dateTime]);
  expect(results).toEqual([
    ['3 to fix', 'error', new Date(visits[0]!.auditSummary!.auditedAt).toISOString()],
    ['Nothing to fix', 'pass', new Date(visits[1]!.auditSummary!.auditedAt).toISOString()],
    [undefined, undefined, undefined],
  ]);
});

test('start-view-first-audit respects old dismissal, ignores malformed marks and supports a quiet exit', async () => {
  window.localStorage.setItem(copy.legacyKey, '{"dismissed":true}');
  await show();
  expect(find('start-invite')).toBeNull();
  window.localStorage.setItem(copy.legacyKey, '{');
  await show(2);
  act(() => find('start-dismiss')!.click());
  expect(document.activeElement).toBe(find('start-search-input'));
  expect(window.localStorage.getItem(copy.hiddenKey)).toBe('1');
  await show(3);
  expect(find('start-invite')).toBeNull();
});

test('start-view-first-audit tolerates blocked storage', async () => {
  const deny = () => { throw new Error('denied'); };
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(deny);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(deny);
  await show();
  act(() => find('start-dismiss')!.click());
  await show(2);
  expect(find('start-invite')).toBeNull();
  expect(find('start-search-input')).not.toBeNull();
});

test('explore-sample-audit', async () => {
  const { useExplore } = await import('../components/Explore');
  const { requestHelpSheet } = await import('../help-palette');
  const { onSettingsCloseAsked } = await import('../settings-open');
  function Demo() {
    const { sheet, outline } = useExplore({ tab: { id: 1, documentSeq: 0, loading: false }, historySeq: undefined, onOpen: () => undefined });
    return createElement('div', null, sheet, outline);
  }
  await act(async () => root.render(createElement(Demo)));
  const open = () => act(() => void requestHelpSheet('explore'));
  const blocked = onSettingsCloseAsked(() => false);
  open();
  expect(find('explore-view')).toBeNull();
  blocked();
  open();
  expect(find('explore-view')!.querySelector('img, iframe, a[href]')).toBeNull();
  expect(find('sample-article')!.querySelector('h3')).not.toBeNull();
  expect(find('explore-gsc')).toBeNull();
  // The skipped level shows from the start, in the page and as a gap in the outline beside it.
  const outline = () => [...find('sample-result')!.querySelectorAll('li')].map((item) => item.textContent);
  expect(find('sample-highlight')!.getAttribute('aria-pressed')).toBe('true');
  expect(find('sample-article')!.textContent).toContain('H1');
  expect(find('sample-article')!.querySelector('[data-skipped="true"]')!.textContent).toContain('H3, expected H2');
  expect(outline()).toEqual(['H1Cold brew at home', 'H2Missing level', 'H3Choose the grind', 'H2Steep overnight']);
  act(() => find('sample-fix')!.click());
  expect(outline()).toEqual(['H1Cold brew at home', 'H2Choose the grind', 'H2Steep overnight']);
  expect(find('sample-article')!.querySelector('[data-skipped="true"]')).toBeNull();
  expect(find('sample-article')!.querySelectorAll('h2')).toHaveLength(2);
  act(() => find('sample-fix')!.click());
  expect(find('sample-article')!.querySelector('h3')).not.toBeNull();
  act(() => find('explore-view-close')!.click());
  expect(find('sample-outline')).toBeNull();
  configured = true;
  open();
  expect(find('explore-gsc')).not.toBeNull();
  // Hidden by choice, the page's labels and mark stay hidden through a fix and its undo.
  act(() => find('sample-highlight')!.click());
  expect(find('sample-highlight')!.getAttribute('aria-pressed')).toBe('false');
  act(() => find('sample-fix')!.click());
  act(() => find('sample-fix')!.click());
  expect(find('sample-article')!.textContent).not.toMatch(/H[1-3]/);
  expect(navigate).not.toHaveBeenCalled();
  expect(window.localStorage.length).toBe(0);
});
