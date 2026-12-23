// @vitest-environment jsdom
// Spec: specs/page-ref.spec.ts (PAGE_SEND_PROCEDURES, PageStart, PAGE_CHANGED_MESSAGE), specs/ai-checks.spec.ts (AI_CHECKS_COPY)
// Acceptance: specs/page-ref.feature.md (page-refusal-is-said-by-the-control-that-asked)
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AI_CHECKS_COPY } from '@app/specs/ai-checks.spec';
import { AI_SEARCH_DESTINATIONS, openDestinationMessage } from '@app/specs/ai-destinations.spec';
import type { TabState } from '@app/specs/browser.spec';
import { PAGE_CHANGED_MESSAGE, PAGE_SEND_PROCEDURES, pageRefOf, type PageSendProcedure } from '@app/specs/page-ref.spec';
import { IDLE_HREFLANG_RUN, IDLE_LINK_RUN, IDLE_SITEMAP_RUN } from '@app/specs/seo-checks.spec';
import { audit, PAGE } from './ai-readiness-fixtures';

/** The faked IPC: every procedure of the table records its call and answers `fake.answer`; only the watches a card waits on answer. */
const fake = vi.hoisted(() => ({ answer: null as unknown, calls: [] as string[], watched: {} as Record<string, { version: number; [key: string]: unknown }> }));
vi.mock('../ipc', () => {
  const never = () => new Promise<never>(() => undefined);
  const send = (path: string) => ({ mutate: () => (fake.calls.push(path), Promise.resolve(fake.answer)) });
  const watch = (path: string) => ({
    query: ({ sinceVersion }: { sinceVersion: number }) => {
      const state = fake.watched[path];
      return state && state.version > sinceVersion ? Promise.resolve(state) : never();
    },
  });
  return {
    actions: {},
    ipc: {
      account: { watch: watch('account'), settingsWatch: watch('settings') },
      agent: { watch: watch('agent') },
      aiChecks: { watch: watch('aiChecks'), checkNow: send('aiChecks.checkNow') },
      checks: { watch: watch('checks'), checkLinks: send('checks.checkLinks'), checkSitemaps: send('checks.checkSitemaps'), checkHreflang: send('checks.checkHreflang'), stop: send('checks.stop') },
      gsc: { watch: watch('gsc'), inspect: send('gsc.inspect') },
      javascript: { refetchServed: send('javascript.refetchServed') },
      serp: { watchProbes: watch('probes'), runProbes: send('serp.runProbes'), openDestination: send('serp.openDestination'), intentState: { query: never } },
    },
  };
});

const { SheetFlash } = await import('../components/seo/SheetFlash');
const { LinkChecks } = await import('../components/seo/LinkChecks');
const { HreflangChecks, SitemapChecks } = await import('../components/seo/SitemapChecks');
const { AiChecksCard } = await import('../components/seo/AiChecksCard');
const { GscInspectionCard } = await import('../components/seo/GscInspectionCard');
const { JavaScript } = await import('../components/seo/JavaScript');
const { Visibility } = await import('../components/seo/Visibility');
const { OpenInAi } = await import('../components/seo/SerpEditor');
const { checksPaletteSources } = await import('../checks-palette');
const { javascriptPaletteSources } = await import('../javascript-palette');
const { serpPaletteSources } = await import('../serp-palette');
const { aiChecksPaletteSources } = await import('../ai-checks-palette');
const { gscInspectPaletteSources } = await import('../gsc-palette');

const TAB = { id: 4, url: PAGE, title: 'Green tea', documentSeq: 2, loading: false, error: null, crashed: false } as TabState;
const engine = AI_SEARCH_DESTINATIONS[0]!;

interface Control {
  readonly panel: () => ReactNode;
  readonly button: string;
  readonly refused: unknown;
  readonly started: unknown;
  readonly says: string;
}
const start = (panel: () => ReactNode, button: string, says: string = PAGE_CHANGED_MESSAGE): Control => ({ panel, button, refused: 'page-changed', started: 'started', says });
/** The two sent from elsewhere: the palette's status line (`palette-open-in-asks-first…`) and the Agent panel's notice (`agent-notice…`). */
const ELSEWHERE: readonly PageSendProcedure[] = ['browser.openTool', 'agent.send'];
const CONTROLS: Partial<Record<PageSendProcedure, Control>> = {
  'checks.checkLinks': start(() => createElement(LinkChecks, { tab: TAB, audited: true, run: IDLE_LINK_RUN, findings: [], earlier: new Set<string>(), unchecked: '', brokenOnly: false, onBrokenOnly: () => undefined }), 'seo-link-checks-start'),
  'checks.checkSitemaps': start(() => createElement(SitemapChecks, { tab: TAB, audited: true, run: IDLE_SITEMAP_RUN }), 'seo-sitemap-checks-start'),
  'checks.checkHreflang': start(() => createElement(HreflangChecks, { tab: TAB, audited: true, run: IDLE_HREFLANG_RUN, whole: true }), 'seo-hreflang-checks-start'),
  'javascript.refetchServed': start(() => createElement(JavaScript, { tab: TAB, audit: audit({ javascript: { status: 'unavailable', reason: 'timeout', httpStatus: null, finalUrl: null } }) }), 'seo-js-refetch'),
  'serp.runProbes': start(() => createElement(Visibility, { tab: TAB, audit: null }), 'visibility-run'),
  'aiChecks.checkNow': start(() => createElement(AiChecksCard, { tab: TAB, audit: audit() }), 'ai-checks-check', AI_CHECKS_COPY.pageChanged),
  'gsc.inspect': {
    panel: () => createElement(GscInspectionCard, { kind: 'index', page: pageRefOf(TAB) }),
    button: 'gsc-inspection-action',
    refused: { status: 'page-changed' },
    started: { status: 'unavailable', reason: 'network' },
    says: PAGE_CHANGED_MESSAGE,
  },
  'serp.openDestination': {
    panel: () => createElement(OpenInAi, { search: { page: pageRefOf(TAB), engine: 'google', query: 'green tea' }, testId: 'serp-open-in' }),
    button: `serp-open-in-${engine.id}`,
    refused: { status: 'refused', reason: 'search-changed' },
    started: { status: 'opened', tabId: 5 },
    says: openDestinationMessage(engine, { status: 'refused', reason: 'search-changed' }),
  },
};

let root: Root;
let host: HTMLDivElement;
const byTest = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const render = async (panel: ReactNode) => {
  await act(async () => root.render(createElement(SheetFlash, null, panel)));
  for (let i = 0; i < 6; i += 1) await act(async () => undefined);
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  fake.calls.length = 0;
  fake.watched = {
    gsc: { configured: true, entitled: true, connected: true, connecting: false, keychain: 'persistent', error: null, version: 1 },
    aiChecks: { version: 1, tabId: TAB.id, mode: 'on-request', model: { route: 'byok-anthropic', modelId: 'anthropic/claude-sonnet-5-5' }, url: PAGE, check: { status: 'idle' } },
  };
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('page-refusal-is-said-by-the-control-that-asked', () => {
  test('every procedure that sends something about the page has its control here', () => {
    expect([...Object.keys(CONTROLS), ...ELSEWHERE].sort()).toEqual([...PAGE_SEND_PROCEDURES].sort());
  });

  test.each(Object.entries(CONTROLS))('%s', async (path, { panel, button, refused, started, says }) => {
    const press = async (answer: unknown) => {
      fake.answer = answer;
      expect(byTest(button), button).not.toBeNull();
      await act(async () => byTest(button)!.click());
      for (let i = 0; i < 4; i += 1) await act(async () => undefined);
    };
    await render(panel());
    await press(started);
    expect(fake.calls).toEqual([path]);
    expect(byTest('seo-sheet-flash')!.textContent).toBe('');
    // A fresh control: the refusal of its first press.
    await act(async () => root.render(null));
    await render(panel());
    await press(refused);
    expect(fake.calls).toEqual([path, path]);
    expect(byTest('seo-sheet-flash')!.textContent).toBe(says);
    // The page is audited again: its panel goes, the words stay.
    await render(null);
    expect(byTest(button)).toBeNull();
    expect(byTest('seo-sheet-flash')!.textContent).toBe(says);
  });
});

test('palette-page-refusal-is-not-a-failed-start', async () => {
  const changed = async () => 'page-changed' as const;
  const failed = async () => 'not-started' as const;
  const lines = async (answer: typeof changed | typeof failed) => {
    const chrome = { openPanel: vi.fn(), setSidebarOpen: vi.fn() };
    const context = { state: null, tab: TAB, audit: null, sidebarOpen: false, chrome };
    const unused = vi.fn() as never;
    const sources = [
      ...checksPaletteSources({ checkLinks: answer, checkSitemaps: answer, checkHreflang: answer, stop: unused, known: () => undefined }),
      ...javascriptPaletteSources({ refetchServed: answer }),
      ...serpPaletteSources({ runProbes: answer, setOutlines: unused, checkPackUpdate: unused, enableIntent: unused, refreshIntent: unused, stopProbes: unused, openEditor: unused, openDestination: unused, knownSerp: () => undefined, knownProbes: () => undefined, knownIntent: () => undefined }),
      ...aiChecksPaletteSources({ checkNow: answer, openSettings: unused }),
      ...gscInspectPaletteSources({ status: () => null, inspect: async () => (answer === changed ? 'page-changed' : null) }),
    ].flatMap((source) => (typeof source === 'function' ? [] : [source]));
    const ids = ['checks.links', 'checks.sitemaps', 'checks.hreflang', 'javascript.refetch-served', 'probes.run', 'ai-checks.check-page', 'search-console.inspect-page'];
    return Promise.all(ids.map((id) => Promise.resolve(sources.find((action) => action.id === id)!.run(context, null))));
  };
  expect(await lines(changed)).toEqual([PAGE_CHANGED_MESSAGE, PAGE_CHANGED_MESSAGE, PAGE_CHANGED_MESSAGE, PAGE_CHANGED_MESSAGE, PAGE_CHANGED_MESSAGE, AI_CHECKS_COPY.pageChanged, PAGE_CHANGED_MESSAGE]);
  expect(await lines(failed)).toEqual(['The link check could not start', 'The sitemap check could not start', 'The hreflang check could not start', 'Could not fetch again', 'The probes could not start', AI_CHECKS_COPY.palette.notStarted, undefined]);
});
