// Spec: specs/command-palette.spec.ts (COPY_VALUE_KEYS, FEATURE_PANEL_JUMPS, OPEN_IN_TEMPLATES, SITE_FILES, PALETTE_DETAIL_MAX_CHARS),
// specs/seo-sidebar.spec.ts (SEO_PANELS, HIGHLIGHT_PANELS), specs/page-commands.spec.ts (PAGE_COMMANDS)
// Acceptance: specs/command-palette.feature.md (Built-in actions)
import { describe, expect, test, vi } from 'vitest';
import type { SeoAudit, SeoAuditResponse } from '@app/seo-core';
import type { BrowserState, TabState } from '@app/specs/browser.spec';
import {
  COPY_VALUE_KEYS,
  FEATURE_PANEL_JUMPS,
  OPEN_IN_CONSENT_MESSAGE,
  OPEN_IN_QUERY_NOTE,
  OPEN_IN_REMEMBER_NOTE,
  type OpenInAgreement,
  OPEN_IN_TEMPLATES,
  OPEN_TOOL_REFUSAL_MESSAGES,
  OPEN_TOOL_REFUSALS,
  openInLabel,
  PALETTE_DETAIL_MAX_CHARS,
  PALETTE_PREVIEW_MAX_CHARS,
  PALETTE_PREVIEW_MAX_LINES,
  SITE_FILES,
  type OpenInTemplateId,
  type OpenToolResult,
} from '@app/specs/command-palette.spec';
import type { PageRef } from '@app/specs/page-ref.spec';
import { ZOOM_FACTORS } from '@app/specs/page-commands.spec';
import { SEO_PANELS } from '@app/specs/seo-sidebar.spec';
import { builtinPaletteSources, type PaletteApi } from '../builtins';
import { textPreview } from '../preview';
import { createPaletteRegistry, type PaletteAction, type PaletteContext } from '../registry';

const URL_A = 'https://www.example.com/a';

function tab(changes: Partial<TabState> = {}): TabState {
  return { id: 1, url: URL_A, title: 'A', loading: false, canGoBack: false, canGoForward: false, error: null, crashed: false, unresponsive: false, permissionPrompt: null, fullscreen: null, zoom: 1, auditVersion: 1, documentSeq: 1, highlight: 'off', highlightPhrase: null, renderProfile: null, tabOverrides: { cssDisabled: false, cookiesDisabled: false, geolocation: null }, loadedUnderOverrides: false, overridesRevision: 0, overridesStatus: 'active', ...changes };
}

function state(tabs: TabState[], activeTabId = tabs[0]?.id ?? null): BrowserState {
  return { version: 3, tabs, activeTabId, focusAddressBarSeq: 0, toggleSidebarSeq: 0, commandPalette: { seq: 0, returnFocus: 'chrome' }, notice: null };
}

/** The parts of an audit the built-ins read (a ready audit as `seo.getAudit` answers it). */
function audit(changes: { title?: string | null; description?: string | null; h1?: string | null; status?: number | null; blocks?: number; robots?: string | null } = {}): SeoAudit {
  const title = changes.title === undefined ? 'A well titled page' : changes.title;
  const description = changes.description === undefined ? 'What the page is about.' : changes.description;
  const h1 = changes.h1 === undefined ? 'Main heading' : changes.h1;
  const blocks = Array.from({ length: changes.blocks ?? 2 }, (_, index) => ({ index, text: '{"@type":"Thing"}', length: 17, status: 'valid', error: null, entities: [index], droppedKeys: 0, overLimit: false }));
  return {
    url: URL_A,
    takenAt: 1_760_000_000_000,
    page: {
      url: URL_A,
      title: title === null ? null : { text: title, length: title.length },
      description: description === null ? null : { text: description, length: description.length },
      canonical: URL_A,
      robots: changes.robots === undefined ? 'robots: index, follow' : changes.robots,
      headings: h1 === null ? [{ level: 2, text: 'Section' }] : [{ level: 1, text: h1 }],
      // Phase 11 Task 1: every appended copy key has a value too.
      ogUrl: URL_A,
      social: { 'og:title': 'A title', 'twitter:card': 'summary' },
      wordCount: 120,
      linkList: [
        { href: 'https://www.example.com/b', scheme: 'https:', rel: '', text: 'B', kind: 'internal', target: null },
        { href: 'https://other.example.net/', scheme: 'https:', rel: '', text: 'O', kind: 'external', target: null },
      ],
    },
    indexability: {
      canonical: { html: URL_A, header: null, effective: URL_A, elsewhere: false, self: true, conflict: false },
      http: changes.status === null ? null : { status: changes.status ?? 200, headers: [{ name: 'content-type', value: 'text/html' }] },
      hreflang: { entries: [{ value: 'en', href: URL_A, resolved: URL_A }] },
      xRobotsTag: [{ agent: null, directives: ['noarchive'], value: 'noarchive' }],
      robots: { sitemaps: [{ raw: '/sitemap.xml', url: 'https://www.example.com/sitemap.xml', line: 1 }] },
    },
    schema: { blocks, entities: blocks.map((b) => ({ key: b.index, block: b.index, types: [b.index === 0 ? 'Organization' : 'WebSite'], topLevel: true })) },
  } as unknown as SeoAudit;
}

const ready = (a: SeoAudit = audit()): SeoAuditResponse => ({ status: 'ready', url: a.url, audit: a });

function fakeApi() {
  return {
    newTab: vi.fn(async () => undefined),
    closeTab: vi.fn(async (_tabId: number) => undefined),
    activateTab: vi.fn(async (_tabId: number) => undefined),
    back: vi.fn(async () => undefined),
    forward: vi.fn(async () => undefined),
    reload: vi.fn(async () => undefined),
    stop: vi.fn(async () => undefined),
    pageCommand: vi.fn(async (_command: string) => undefined),
    rerunAudit: vi.fn(async (_tabId: number) => undefined),
    runAccessibility: vi.fn(async (_tabId: number) => true),
    setHighlight: vi.fn(async (_tabId: number, _mode: string) => true),
    copyValue: vi.fn(async (_tabId: number, _audit: { url: string; takenAt: number }, _key: string) => true),
    copySchemaJson: vi.fn(async (_tabId: number, _audit: { url: string; takenAt: number }, _block: number) => true),
    openBackgroundTab: vi.fn(async (_url: string): Promise<number | null> => 9),
    openTool: vi.fn(async (_tool: OpenInTemplateId, _page: PageRef, _agreed: OpenInAgreement): Promise<OpenToolResult | null> => ({ status: 'opened', tabId: 9 })),
    clearBrowsingData: vi.fn(async () => undefined),
  } satisfies PaletteApi;
}

/** An in-memory consent store (the palette's is `consent.ts`, on localStorage). */
function fakeConsent(granted: readonly string[] = []) {
  const given = new Set(granted);
  return { has: vi.fn((tool: string, site: string) => given.has(`${tool} ${site}`)), grant: vi.fn((tool: string, site: string) => void given.add(`${tool} ${site}`)) };
}

function setup(context: Partial<PaletteContext> & { tabs?: TabState[]; granted?: readonly string[] } = {}) {
  const api = fakeApi();
  const consent = fakeConsent(context.granted ?? OPEN_IN_TEMPLATES.map((t) => `${t.id} www.example.com`));
  const registry = createPaletteRegistry();
  registry.register(...builtinPaletteSources(api, consent));
  const tabs = context.tabs ?? (context.tab ? [context.tab] : [tab()]);
  const active = context.tab ?? tabs[0];
  const chrome = { openPanel: vi.fn(), setSidebarOpen: vi.fn() };
  const ctx: PaletteContext = { state: state(tabs, active?.id ?? null), tab: active, audit: ready(), sidebarOpen: true, chrome, ...context };
  const ids = () => registry.resolve(ctx).map((a) => a.id);
  const get = (id: string): PaletteAction => {
    const found = registry.resolve(ctx).find((a) => a.id === id);
    if (!found) throw new Error(`${id} not available`);
    return found;
  };
  return { api, registry, ctx, ids, get, chrome, consent };
}

describe('built-in palette actions', () => {
  test('builtins-cover-the-plan', () => {
    const { ids, registry } = setup({ tabs: [tab({ canGoBack: true, canGoForward: true, loading: true, zoom: 1.5 }), tab({ id: 2 })], sidebarOpen: false });
    const expected = [
      // A panel in FEATURE_PANEL_JUMPS gets its jump from its feature (content-palette.ts).
      ...SEO_PANELS.filter((p) => !(FEATURE_PANEL_JUMPS as readonly string[]).includes(p.id)).map((p) => `panel.${p.id}`),
      'sidebar.show',
      'highlight.links',
      'highlight.headings',
      'highlight.sentences',
      'audit.rerun',
      'audit.accessibility',
      'tab.new',
      'tab.close',
      'tab.next',
      'tab.previous',
      'page.reload',
      'page.hard-reload',
      'page.stop',
      'page.back',
      'page.forward',
      'page.zoom-in',
      'page.zoom-out',
      'page.zoom-reset',
      'browser.clear-data',
      ...COPY_VALUE_KEYS.map((k) => `copy.${k}`),
      'copy.json-ld.0',
      'copy.json-ld.1',
      ...OPEN_IN_TEMPLATES.map((t) => `open-in.${t.id}`),
      ...SITE_FILES.map((f) => `open-in.${f.id}`),
    ];
    expect([...ids()].sort()).toEqual([...expected].sort());
    // Static ids are unique and well formed (the registry would have thrown otherwise).
    expect(new Set(registry.ids()).size).toBe(registry.ids().length);
    // Every action has frost's own label and a known group (checked by the registry), keywords where useful.
    for (const action of setup().registry.resolve(setup().ctx)) expect(action.label.trim(), action.id).not.toBe('');
  });

  test('availability-follows-state', () => {
    // A plain tab: no back / forward / stop / zoom reset, no next tab.
    const plain = setup().ids();
    for (const id of ['page.back', 'page.forward', 'page.stop', 'page.zoom-reset', 'tab.next', 'tab.previous', 'highlight.off', 'sidebar.show']) expect(plain, id).not.toContain(id);
    expect(plain).toContain('sidebar.hide');
    expect(setup({ tab: tab({ canGoBack: true }) }).ids()).toContain('page.back');
    expect(setup({ tab: tab({ canGoForward: true }) }).ids()).toContain('page.forward');
    expect(setup({ tab: tab({ loading: true }) }).ids()).toContain('page.stop');
    expect(setup({ tab: tab({ zoom: 0.9 }) }).ids()).toContain('page.zoom-reset');
    expect(setup({ tab: tab({ zoom: 5 }) }).ids()).not.toContain('page.zoom-in');
    expect(setup({ tab: tab({ zoom: 0.25 }) }).ids()).not.toContain('page.zoom-out');
    expect(setup({ tab: tab({ highlight: 'links' }) }).ids()).toEqual(expect.arrayContaining(['highlight.off', 'highlight.headings']));
    expect(setup({ tab: tab({ highlight: 'links' }) }).ids()).not.toContain('highlight.links');

    // An empty tab: tab commands, panels, the sidebar and Clear Browsing Data only.
    const empty = setup({ tab: tab({ url: '', title: '' }), audit: null }).ids();
    for (const id of empty) expect(id, id).toMatch(/^(panel\.|sidebar\.|tab\.|browser\.)/);
    expect(empty).toEqual(expect.arrayContaining(['tab.new', 'tab.close', 'browser.clear-data', 'panel.overview']));

    // A pending audit: page commands yes, audit-derived actions no.
    const pending = setup({ audit: { status: 'pending', url: URL_A } }).ids();
    expect(pending).toContain('page.reload');
    for (const id of pending) expect(id).not.toMatch(/^(copy\.|highlight\.|audit\.)/);
    // A retryable unavailable audit can be run again; a load error cannot.
    expect(setup({ audit: { status: 'unavailable', url: URL_A, reason: 'timeout' } }).ids()).toContain('audit.rerun');
    expect(setup({ tab: tab({ error: { code: -105, description: 'ERR_NAME_NOT_RESOLVED', url: URL_A } as unknown as TabState['error'] }), audit: { status: 'unavailable', url: URL_A, reason: 'load-error' } }).ids()).not.toContain('audit.rerun');
    // A running accessibility check is not started twice.
    const running: SeoAuditResponse = { ...ready(), accessibilityRun: { status: 'running', startedAt: 1, finishedAt: null, reason: null } } as SeoAuditResponse;
    expect(setup({ audit: running }).ids()).not.toContain('audit.accessibility');
    // Open in: only a public web page; the site files for any web page.
    const local = setup({ tab: tab({ url: 'http://127.0.0.1:8080/x' }), audit: null }).ids();
    for (const t of OPEN_IN_TEMPLATES) expect(local).not.toContain(`open-in.${t.id}`);
    for (const f of SITE_FILES) expect(local).toContain(`open-in.${f.id}`);
    const app = setup({ tab: tab({ url: 'about:blank' }), audit: null }).ids();
    for (const id of app) expect(id).not.toMatch(/^open-in\./);
  });

  test('copy-actions-need-a-value', () => {
    const none = setup({ audit: ready(audit({ title: null, description: null, h1: null, status: null, robots: null, blocks: 0 })) }).ids();
    for (const key of ['title', 'meta-description', 'h1', 'status-code', 'robots-meta']) expect(none, key).not.toContain(`copy.${key}`);
    expect(none).toEqual(expect.arrayContaining(['copy.url', 'copy.canonical']));
    expect(none.filter((id) => id.startsWith('copy.json-ld.'))).toEqual([]);
    // The pane previews the value as text.
    const { get, ctx } = setup();
    expect(get('copy.status-code').preview!(ctx)).toMatchObject({ kind: 'text', text: '200' });
    // JSON-LD rows name the block's types, cut.
    expect(get('copy.json-ld.0').detail!(ctx)).toContain('Organization');
    const long = audit();
    const [first] = long.schema.entities;
    const named = setup({ audit: ready({ ...long, schema: { ...long.schema, entities: [{ ...first!, types: ['T'.repeat(PALETTE_DETAIL_MAX_CHARS * 2)] }] } }) });
    const detail = named.get('copy.json-ld.0').detail!(named.ctx)!;
    expect([...detail].length).toBeLessThanOrEqual(PALETTE_DETAIL_MAX_CHARS);
    expect(detail.endsWith('…')).toBe(true);
    expect(get('copy.json-ld.1').label).toContain('2');
  });

  test('handlers-call-procedures', async () => {
    const { api, get, ctx } = setup({ tabs: [tab({ canGoBack: true, canGoForward: true, zoom: 2, loading: true }), tab({ id: 2 }), tab({ id: 3 })] });
    const shown = { url: URL_A, takenAt: 1_760_000_000_000 };
    expect(await get('copy.title').run(ctx)).toMatch(/title/i);
    expect(api.copyValue).toHaveBeenLastCalledWith(1, shown, 'title');
    for (const key of COPY_VALUE_KEYS) {
      await get(`copy.${key}`).run(ctx);
      expect(api.copyValue).toHaveBeenLastCalledWith(1, shown, key);
    }
    api.copyValue.mockResolvedValueOnce(false);
    expect(await get('copy.h1').run(ctx)).toMatch(/nothing/i);
    await get('copy.json-ld.1').run(ctx);
    expect(api.copySchemaJson).toHaveBeenLastCalledWith(1, shown, 1);
    for (const template of OPEN_IN_TEMPLATES) {
      expect(await get(`open-in.${template.id}`).run(ctx)).toMatch(/background tab/i);
      // Main builds the URL from the table and the tab: the chrome says only which tool, and which page it asked about.
      expect(api.openTool).toHaveBeenLastCalledWith(template.id, { tabId: 1, documentSeq: 1, url: URL_A }, { tool: template.id, site: 'www.example.com', query: false });
    }
    expect(api.openBackgroundTab).not.toHaveBeenCalled();
    await get('open-in.robots-txt').run(ctx);
    expect(api.openBackgroundTab).toHaveBeenLastCalledWith('https://www.example.com/robots.txt');
    api.openBackgroundTab.mockResolvedValueOnce(null);
    expect(await get('open-in.sitemap').run(ctx)).toMatch(/couldn/i);
    const page: [string, keyof PaletteApi, unknown[]][] = [
      ['page.reload', 'reload', []],
      ['page.stop', 'stop', []],
      ['page.back', 'back', []],
      ['page.forward', 'forward', []],
      ['page.hard-reload', 'pageCommand', ['hard-reload']],
      ['page.zoom-in', 'pageCommand', ['zoom-in']],
      ['page.zoom-out', 'pageCommand', ['zoom-out']],
      ['page.zoom-reset', 'pageCommand', ['zoom-reset']],
      ['tab.new', 'newTab', []],
      ['tab.close', 'closeTab', [1]],
      ['tab.next', 'activateTab', [2]],
      ['tab.previous', 'activateTab', [3]],
      ['audit.rerun', 'rerunAudit', [1]],
      ['browser.clear-data', 'clearBrowsingData', []],
    ];
    for (const [id, method, args] of page) {
      await get(id).run(ctx);
      expect(api[method], id).toHaveBeenLastCalledWith(...args);
    }
    expect(get('tab.new').focus).toBe('handler');
    expect(get('tab.close').focus).toBe('handler');
    expect(get('page.reload').focus ?? 'restore').toBe('restore');
    await get('audit.accessibility').run(ctx);
    expect(api.runAccessibility).toHaveBeenLastCalledWith(1);
    expect(ctx.chrome.openPanel).toHaveBeenLastCalledWith('compliance', { focus: false });
    // Panel jumps and the sidebar are the chrome's own.
    await get('panel.schema').run(ctx);
    expect(ctx.chrome.openPanel).toHaveBeenLastCalledWith('schema', { focus: true });
    expect(get('panel.schema').focus).toBe('handler');
    await get('sidebar.hide').run(ctx);
    expect(ctx.chrome.setSidebarOpen).toHaveBeenLastCalledWith(false);
  });

  test('highlight-opens-the-owning-panel', async () => {
    const { api, get, ctx, chrome } = setup();
    const calls: string[] = [];
    chrome.openPanel.mockImplementation((panel: string) => void calls.push(`panel ${panel}`));
    api.setHighlight.mockImplementation(async (_tabId: number, mode: string) => {
      calls.push(`highlight ${mode}`);
      return true;
    });
    await get('highlight.links').run(ctx);
    await get('highlight.headings').run(ctx);
    expect(calls).toEqual(['panel links', 'highlight links', 'panel on-page', 'highlight headings']);
    const on = setup({ tab: tab({ highlight: 'headings' }) });
    await on.get('highlight.off').run(on.ctx);
    expect(on.api.setHighlight).toHaveBeenLastCalledWith(1, 'off');
    on.api.setHighlight.mockResolvedValueOnce(false);
    expect(await on.get('highlight.links').run(on.ctx)).toMatch(/couldn/i);
  });

  test('highlight-sentences-action', async () => {
    const { api, get, ctx, chrome, ids } = setup();
    const action = get('highlight.sentences');
    expect(action.label).toBe('Highlight difficult sentences');
    expect(action.group).toBe('audit');
    // Opens the Content panel (its toggle owns the mode), then asks main.
    expect(await action.run(ctx)).toBeNull();
    expect(chrome.openPanel).toHaveBeenLastCalledWith('content', { focus: false });
    expect(api.setHighlight).toHaveBeenLastCalledWith(1, 'sentences');
    // Main says no (no difficult sentence): a status line.
    api.setHighlight.mockResolvedValueOnce(false);
    expect(await action.run(ctx)).toMatch(/couldn/i);
    expect(ids()).toContain('highlight.sentences');
    // Only with a ready audit, and not while it is already on.
    expect(setup({ audit: { status: 'pending', url: URL_A } }).ids()).not.toContain('highlight.sentences');
    expect(setup({ tab: tab({ highlight: 'sentences' }) }).ids()).not.toContain('highlight.sentences');
    expect(setup({ tab: tab({ highlight: 'sentences' }) }).ids()).toContain('highlight.off');
  });

  test('zoom-previews-before-and-after', () => {
    const read = (id: string, changes: Partial<TabState>) => {
      const { get, ctx } = setup({ tab: tab(changes) });
      const action = get(id);
      return { preview: action.preview!(ctx), description: (action.description as (c: PaletteContext) => string)(ctx), undo: action.undo?.(ctx) ?? null };
    };
    const zoomIn = read('page.zoom-in', { zoom: 1 });
    expect(zoomIn.preview).toEqual({ kind: 'change', before: '100%', after: '110%', scale: ZOOM_FACTORS.map((f) => `${Math.round(f * 100)}%`), now: 7, next: 8 });
    expect(zoomIn.description).toBe('Applies to every page on www.example.com, and is remembered.');
    expect(zoomIn.undo).toBe('Mod+-');
    expect(read('page.zoom-out', { zoom: 1 })).toMatchObject({ preview: { before: '100%', after: '90%' }, undo: 'Mod+=' });
    // Back at 100 % Chromium keeps nothing for the host.
    expect(read('page.zoom-reset', { zoom: 1.5 })).toMatchObject({ preview: { before: '150%', after: '100%' }, description: 'Applies to every page on www.example.com.', undo: null });
    expect(read('page.zoom-in', { zoom: 0.9 }).description).toBe('Applies to every page on www.example.com.');
    // A factor off the scale: no place for it, and one step back does not restore it.
    expect(read('page.zoom-in', { zoom: 1.2 })).toMatchObject({ preview: { before: '120%', after: '125%', now: -1, next: 9 }, undo: null });
    // A location tab's session ends with frost.
    expect(read('page.zoom-in', { zoom: 1, location: { id: 'x', label: 'Berlin' } as unknown as TabState['location'] }).description).toBe('Applies to every page on www.example.com in this location.');
  });

  test('zoom-ends-by-the-status-bar-tolerance', () => {
    // Chromium hands back a float: within ZOOM_TOLERANCE of an end is that end, so no step, no preview and no undo that would move the page.
    for (const [zoom, gone, kept, undo] of [
      [4.999999999999999, 'page.zoom-in', 'page.zoom-out', 'Mod+='],
      [5, 'page.zoom-in', 'page.zoom-out', 'Mod+='],
      [0.2500000001, 'page.zoom-out', 'page.zoom-in', 'Mod+-'],
      [0.25, 'page.zoom-out', 'page.zoom-in', 'Mod+-'],
    ] as const) {
      const { ids, get, ctx } = setup({ tab: tab({ zoom }) });
      expect(ids(), String(zoom)).not.toContain(gone);
      expect(ids(), String(zoom)).toContain(kept);
      expect(get(kept).undo!(ctx), String(zoom)).toBe(undo);
    }
    expect(setup({ tab: tab({ zoom: 1.0000001 }) }).ids()).not.toContain('page.zoom-reset');
    // The undo itself: none for a step that does not move, asked directly.
    const { registry, ctx } = setup({ tab: tab({ zoom: 4 }) });
    const zoomIn = registry.resolve(ctx).find((action) => action.id === 'page.zoom-in')!;
    expect(zoomIn.undo!({ ...ctx, tab: tab({ zoom: 4.999999999999999 }) })).toBeNull();
  });

  test('copies-preview-the-text', () => {
    const { get, ctx } = setup();
    expect(get('copy.url').preview!(ctx)).toEqual({ kind: 'text', text: URL_A, cut: false });
    expect(textPreview(null)).toBeNull();
    expect(textPreview('a,b\r\n1,2\r\n')).toEqual({ kind: 'text', text: 'a,b\n1,2', cut: false });
    const lines = textPreview(Array.from({ length: 30 }, (_, i) => `H2: ${i}`).join('\n'))!;
    expect(lines).toMatchObject({ kind: 'text', cut: true });
    expect((lines as { text: string }).text.split('\n')).toHaveLength(PALETTE_PREVIEW_MAX_LINES);
    // Cut by characters, never inside one.
    const long = textPreview('😀'.repeat(5_000)) as { text: string; cut: boolean };
    expect(long.cut).toBe(true);
    expect(Array.from(long.text)).toHaveLength(PALETTE_PREVIEW_MAX_CHARS + 1);
    expect(long.text).toBe(`${'😀'.repeat(PALETTE_PREVIEW_MAX_CHARS)}…`);
  });

  test('open-in-asks-once-per-tool-and-site', async () => {
    const rich = OPEN_IN_TEMPLATES.find((t) => t.id === 'rich-results')!;
    const host = new URL(rich.origin).host;
    const { get, ctx, consent } = setup({ granted: [] });
    const action = get('open-in.rich-results');
    // The label names the destination host.
    expect(action.label).toBe(openInLabel(rich));
    const step = action.confirm!(ctx)!;
    expect(step).not.toBeNull();
    expect(step.message).toBe(OPEN_IN_CONSENT_MESSAGE.replace('{host}', host));
    // What a yes covers from then on is said in the question.
    expect(step.note).toBe(OPEN_IN_REMEMBER_NOTE.replace('{site}', 'www.example.com'));
    // Asking keeps nothing; saying yes and sending does.
    expect(consent.grant).not.toHaveBeenCalled();
    await action.run(ctx, step);
    expect(consent.grant).toHaveBeenCalledExactlyOnceWith('rich-results', 'www.example.com');
    expect(action.confirm!(ctx)).toBeNull();
    // The same tool on another site asks, and so does another tool here: also the two that share one address.
    expect(action.confirm!({ ...ctx, tab: tab({ url: 'https://two.example.com/' }) })).not.toBeNull();
    expect(get('open-in.html-validator').confirm!(ctx)).not.toBeNull();
    const speed = get('open-in.mobile-rendering');
    await speed.run(ctx, speed.confirm!(ctx));
    expect(speed.confirm!(ctx)).toBeNull();
    expect(get('open-in.page-speed').confirm!(ctx)).not.toBeNull();
    // Site files go to the site itself: no question.
    expect(get('open-in.robots-txt').confirm).toBeUndefined();
  });

  test('open-in-a-query-asks-every-time', async () => {
    const { api, get, ctx, consent } = setup({ granted: [] });
    const action = get('open-in.archive');
    const plain = action.confirm!(ctx);
    await action.run(ctx, plain);
    expect(action.confirm!(ctx)).toBeNull();
    expect(consent.grant).toHaveBeenCalledTimes(1);
    // The host was agreed to on a page without a query: that yes never covers one.
    const query = { ...ctx, tab: tab({ url: 'https://www.example.com/a?session=abc' }) };
    for (let time = 0; time < 2; time++) {
      const step = action.confirm!(query)!;
      expect(step.note, String(time)).toBe(OPEN_IN_QUERY_NOTE);
      await action.run(query, step);
      expect(api.openTool).toHaveBeenLastCalledWith('archive', { tabId: 1, documentSeq: 1, url: 'https://www.example.com/a?session=abc' }, { tool: 'archive', site: 'www.example.com', query: true });
    }
    // That question says nothing about later pages, so its yes is not kept either.
    expect(consent.grant).toHaveBeenCalledTimes(1);
    // Main hears what the user was shown, not what the page has now: without the note, it can refuse.
    await action.run(query, plain);
    expect(api.openTool.mock.lastCall![2]).toMatchObject({ query: false });
    await action.run(query);
    expect(api.openTool.mock.lastCall![2]).toMatchObject({ query: false });
    // The row says it too.
    expect(action.detail!(query)).toMatch(/query string/i);
    expect(action.detail!(ctx)).not.toMatch(/query string/i);
  });

  test('open-in-tells-main-what-was-agreed-to', async () => {
    // Agreed on one site and run on another: main hears the first, so it can refuse. Without an answer nothing is asked of it.
    const { api, get, ctx } = setup({ granted: [] });
    const action = get('open-in.archive');
    await action.run({ ...ctx, tab: tab({ url: 'https://two.example.com/' }) }, action.confirm!(ctx));
    expect(api.openTool).toHaveBeenCalledExactlyOnceWith('archive', { tabId: 1, documentSeq: 1, url: 'https://two.example.com/' }, { tool: 'archive', site: 'www.example.com', query: false });
    api.openTool.mockClear();
    expect(await get('open-in.html-validator').run(ctx)).toBe(OPEN_TOOL_REFUSAL_MESSAGES['not-agreed']);
    expect(api.openTool).not.toHaveBeenCalled();
  });

  test('open-in-calls-main-and-reports-refusals', async () => {
    const { api, get, ctx } = setup();
    for (const reason of OPEN_TOOL_REFUSALS) {
      api.openTool.mockResolvedValueOnce({ status: 'refused', reason });
      expect(await get('open-in.rich-results').run(ctx)).toBe(OPEN_TOOL_REFUSAL_MESSAGES[reason]);
    }
    // An IPC failure.
    api.openTool.mockResolvedValueOnce(null);
    expect(await get('open-in.rich-results').run(ctx)).toMatch(/couldn/i);
    expect(api.openTool.mock.calls.every(([tool]) => tool === 'rich-results')).toBe(true);
  });

  test('open-in-keeps-an-answer-only-once-something-was-sent', async () => {
    // The page moved on between the answer and main: nothing went, so the next use asks again (about the page now shown).
    const { api, get, ctx, consent } = setup({ granted: [] });
    const action = get('open-in.archive');
    for (const answer of [{ status: 'refused', reason: 'page-changed' } as const, null]) {
      api.openTool.mockResolvedValueOnce(answer);
      await action.run(ctx, action.confirm!(ctx));
      expect(consent.grant).not.toHaveBeenCalled();
      expect(action.confirm!(ctx)).not.toBeNull();
    }
    await action.run(ctx, action.confirm!(ctx));
    expect(action.confirm!(ctx)).toBeNull();
    // An answer kept from an earlier use stays, whatever a later run answers.
    api.openTool.mockResolvedValueOnce({ status: 'refused', reason: 'page-changed' });
    expect(await action.run(ctx)).toBe(OPEN_TOOL_REFUSAL_MESSAGES['page-changed']);
    expect(action.confirm!(ctx)).toBeNull();
  });
});
