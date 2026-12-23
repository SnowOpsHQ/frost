// Spec: specs/command-palette.spec.ts (Registration API, FEATURE_PANEL_JUMPS)
// Acceptance: specs/command-palette.feature.md (Registry); Phase 2.5 Batch B integration: every
// feature's actions register together, and no action id is offered twice.
import { describe, expect, test, vi } from 'vitest';
import type { SeoAudit, SeoAuditResponse } from '@app/seo-core';
import type { BrowserState, TabState } from '@app/specs/browser.spec';
import { PALETTE_DESCRIPTION_MAX_CHARS } from '@app/specs/command-palette.spec';
import { browserPolishPaletteSources } from '../browser-polish-palette';
import { checksPaletteSources } from '../checks-palette';
import { contentPaletteSources } from '../content-palette';
import { agentPaletteSources } from '../agent-palette';
import { settingsPaletteSources } from '../settings-palette';
import { devtoolsPaletteSources } from '../devtools-palette';
import { gscInspectPaletteSources, gscPaletteSources } from '../gsc-palette';
import { javascriptPaletteSources } from '../javascript-palette';
import { builtinPaletteSources, type PaletteApi } from '../palette/builtins';
import { changesPaletteSources } from '../changes-palette';
import { createPaletteRegistry, type PaletteContext, type PaletteSource } from '../palette/registry';
import { renderProfilePaletteSources } from '../render-profile-palette';
import { updatePaletteSources } from '../update-palette';
import { serpPaletteSources } from '../serp-palette';
import { projectsPaletteSources, retentionPaletteSources } from '../projects-palette';
import { inspectorPaletteSources } from '../inspector-palette';
import { aiReadinessPaletteSources } from '../ai-readiness-palette';
import { aiChecksPaletteSources } from '../ai-checks-palette';
import { exportPaletteSources } from '../export-palette';
import { helpPaletteSources } from '../help-palette';
import { crawlPaletteSources } from '../crawl-palette';
import { aiAnswersPaletteSources } from '../ai-answers-palette';
import { dataSourcesPaletteSources } from '../data-sources-palette';
import { locationPaletteSources } from '../location-palette';

const URL_A = 'https://www.example.com/a';
const READY: SeoAuditResponse = { status: 'ready', url: URL_A, audit: { url: URL_A, takenAt: 1, schema: { blocks: [] } } as unknown as SeoAudit };

function tab(changes: Partial<TabState> = {}): TabState {
  return { id: 3, url: URL_A, title: 'A', loading: false, canGoBack: true, canGoForward: true, error: null, crashed: false, unresponsive: false, permissionPrompt: null, fullscreen: null, zoom: 1, auditVersion: 1, documentSeq: 1, highlight: 'off', highlightPhrase: null, renderProfile: null, tabOverrides: { cssDisabled: false, cookiesDisabled: false, geolocation: null }, loadedUnderOverrides: false, overridesRevision: 0, overridesStatus: 'active', ...changes };
}

/** Every feature's palette sources, as the chrome registers them (with inert fakes for their procedures). */
function everySource(): PaletteSource[] {
  const yes = vi.fn(async () => true);
  const started = vi.fn(async () => 'started' as const);
  return [
    ...builtinPaletteSources(new Proxy({}, { get: () => vi.fn(async () => true) }) as PaletteApi),
    ...renderProfilePaletteSources({ setRenderProfile: yes, clearRenderProfile: yes }),
    ...contentPaletteSources({ copySnippetHtml: yes, clearAllNotes: yes }),
    ...javascriptPaletteSources({ refetchServed: started }),
    ...devtoolsPaletteSources(() => undefined),
    ...browserPolishPaletteSources({ openFind: yes, coveringSheet: () => null, reopenClosedTab: vi.fn(async () => 1), showHistory: yes, setSearchEngine: yes }),
    ...checksPaletteSources({ checkLinks: started, checkSitemaps: started, checkHreflang: started, stop: yes, known: () => undefined }),
    ...updatePaletteSources({ check: vi.fn(async () => null), setChecks: vi.fn(async () => null), known: () => undefined }),
    ...serpPaletteSources({ setOutlines: yes, checkPackUpdate: vi.fn(async () => 'not-newer' as const), enableIntent: vi.fn(async () => 'ready' as const), refreshIntent: yes, runProbes: started, stopProbes: yes, openEditor: vi.fn(), openDestination: vi.fn(async () => null), knownSerp: () => undefined, knownProbes: () => undefined, knownIntent: () => undefined }),
    ...changesPaletteSources({ capture: vi.fn(async () => null), screenshot: vi.fn(async () => null) }),
    // With "Check rankings now" (`rankCheckAvailable` injected), so its id is checked against every other too.
    ...projectsPaletteSources({ open: vi.fn(), lastProject: () => 'x', startRun: vi.fn(async () => null) }, { rankCheckAvailable: true }),
    ...retentionPaletteSources({ open: vi.fn(), lastProject: () => 'x', purgeNow: vi.fn(async () => null), compact: vi.fn(async () => null) }),
    ...inspectorPaletteSources({ pick: vi.fn(async () => null) }),
    ...gscPaletteSources({ scope: () => 'page', setScope: vi.fn(), filtered: () => true, clearFilters: vi.fn() }),
    ...gscInspectPaletteSources({ status: () => null, inspect: vi.fn(async () => null) }),
    ...aiReadinessPaletteSources(),
    ...aiChecksPaletteSources({ checkNow: started, openSettings: vi.fn() }),
    ...exportPaletteSources({ copySeoCsv: vi.fn(async () => 1) }),
    ...agentPaletteSources(vi.fn(), () => ({ running: false, skills: [{ id: 'skill', name: 'Skill', description: 'x', pageNote: 'Sends this page’s address.', builtin: true, enabled: true }] })),
    ...settingsPaletteSources({ openSettings: vi.fn(), accountStatus: () => 'signed-out', gscConfigured: () => true }),
    ...helpPaletteSources({ openSheet: vi.fn(), openLink: vi.fn(async () => 'opened' as const) }),
    // Phase 12 Task 7 (site-crawl.feature.md, Entry points): "Crawl this site…" and "Show site crawl".
    ...crawlPaletteSources({ open: vi.fn() }),
    // Phase 12 Task 9 (ai-answers.feature.md): "Ask AI engines…" and "Show AI answers".
    ...aiAnswersPaletteSources({ open: vi.fn() }),
    // Phase 12 Task 4: "Check searches via <provider>", offered (a vendor named, a project opened) so its id is checked too.
    ...dataSourcesPaletteSources({ provider: () => 'serpapi', refresh: vi.fn(), lastProject: () => 'x', openCheck: vi.fn() }),
    // Phase 12 Task 10b (location-profiles.feature.md): "New tab in location: <name>" per profile, and "Manage locations".
    ...locationPaletteSources({ profiles: () => [{ id: '01920000-0000-7000-8000-0000000000c1', label: 'Berlin' }], refresh: vi.fn(), newTab: vi.fn(async () => 'opened' as const), openSettings: vi.fn() }),
  ];
}

describe('palette actions of every feature', () => {
  test('palette-features-register-together', () => {
    const sources = everySource();
    const registry = createPaletteRegistry();
    // A duplicate static id would throw here (as at the chrome's module load).
    expect(() => registry.register(...sources)).not.toThrow();
    const active = tab();
    const state = { version: 1, tabs: [active], activeTabId: active.id, focusAddressBarSeq: 0, toggleSidebarSeq: 0, devtoolsToggleSeq: 0, commandPalette: { seq: 0, returnFocus: 'chrome' }, notice: null, find: null, historyViewSeq: 0, closedTabCount: 1, searchEngine: 'google' } as BrowserState;
    const ctx: PaletteContext = { state, tab: active, audit: READY, sidebarOpen: true, chrome: { openPanel: vi.fn(), setSidebarOpen: vi.fn() } };
    // Every id any source offers, static or for this context: none twice (the registry would drop a dynamic duplicate silently).
    const offered = sources.flatMap((source) => (typeof source === 'function' ? source(ctx).map((action) => action.id) : [source.id]));
    const repeated = offered.filter((id, index) => offered.indexOf(id) !== index);
    expect(repeated).toEqual([]);
    // Each Batch B feature is there.
    const shown = registry.resolve(ctx).map((action) => action.id);
    for (const prefix of ['javascript.', 'devtools.', 'checks.', 'panel.javascript']) expect(shown.some((id) => id.startsWith(prefix)), prefix).toBe(true);
    expect(shown.some((id) => /find|history|reopen|search/.test(id))).toBe(true);
    // Phase 10 Task 6 (rankings.feature.md, The views): the Rankings and Compare views.
    const labels = registry.resolve(ctx).map((action) => action.label);
    expect(labels).toContain('Open rankings');
    expect(labels).toContain('Compare searches');
    expect(labels).toContain('Check searches via SerpApi');
    // Phase 12 Task 7: the site crawl's commands (the tab is an http(s) page).
    expect(labels).toContain('Crawl this site…');
    expect(labels).toContain('Show site crawl');
    // Phase 12 Task 9: the AI answers view's commands.
    expect(labels).toEqual(expect.arrayContaining(['Ask AI engines…', 'Show AI answers']));
  });

  test('palette-descriptions-stay-within-the-code', () => {
    const active = tab();
    const ctx: PaletteContext = { state: { version: 1, tabs: [active], activeTabId: active.id } as unknown as BrowserState, tab: active, audit: READY, sidebarOpen: true, chrome: { openPanel: vi.fn(), setSidebarOpen: vi.fn() } };
    const every = everySource().flatMap((source) => (typeof source === 'function' ? source(ctx) : [source]));
    const text = (id: string) => {
      const { description } = every.find((action) => action.id === id)!;
      return typeof description === 'function' ? description(ctx) : description;
    };
    // `clearRenderProfile` leaves the tab's overrides on; a tab's own profile wins over a pin.
    expect(text('render.reset')).toMatch(/CSS, cookies and location settings stay\.$/);
    // It reloads a page that loaded under the profile (`render-profile.ts`, `clear`); the chrome can't tell which one did.
    expect(text('render.reset')).toMatch(/A page loaded with them reloads, so text you typed may be lost\./);
    // Every command that loads the page again, leaves it or closes it says what can go with it.
    for (const id of ['render.reset', 'page.reload', 'page.hard-reload', 'page.back', 'page.forward', 'tab.close']) expect(text(id), id).toMatch(/text you typed.* may be lost/i);
    // Setting a profile reloads nothing by itself.
    expect(text('render.quick.no-javascript')).toMatch(/A page already open may need a reload\.$/);
    expect(text('render.pin')).toMatch(/tabs that have no render profile of their own/);
    // A stored answer for the same page is shown without a request (`aiChecks.checkNow`).
    expect(text('ai-checks.check-page')).toMatch(/unless it already has an answer for the page as it is/);
    // frost knows the proxy, not where it is; tabs of the same location share their storage.
    const [location] = every.filter((action) => action.id.startsWith('location.new-tab.')).map((action) => text(action.id));
    expect(location).toBe('Opens an empty tab that loads pages through this location’s proxy, apart from your ordinary tabs.');
  });

  test('palette-every-command-says-what-it-does', () => {
    const active = tab();
    const ctx: PaletteContext = { state: { version: 1, tabs: [active], activeTabId: active.id } as unknown as BrowserState, tab: active, audit: READY, sidebarOpen: true, chrome: { openPanel: vi.fn(), setSidebarOpen: vi.fn() } };
    // Every action any source offers, whether or not this state makes it available.
    const every = everySource().flatMap((source) => (typeof source === 'function' ? source(ctx) : [source]));
    expect(every.length).toBeGreaterThan(90);
    for (const action of every) {
      const text = typeof action.description === 'function' ? action.description(ctx) : action.description;
      expect(text, action.id).toMatch(/^\S.*\.$/);
      expect(text.length, action.id).toBeLessThanOrEqual(PALETTE_DESCRIPTION_MAX_CHARS);
      expect(text, action.id).not.toBe(action.label);
      // True on every platform: no key or system is named (the shortcut row does that, per platform).
      expect(text, action.id).not.toMatch(/\b(Ctrl|Cmd|Command key|macOS|Windows|Linux|Finder|Explorer)\b/);
    }
  });
});
