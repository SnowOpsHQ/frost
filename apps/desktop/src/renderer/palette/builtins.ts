import { copyValueOf, formatJson, type SeoAudit } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import {
  COPY_VALUE_KEYS,
  COPY_VALUE_LABELS,
  FEATURE_PANEL_JUMPS,
  OPEN_IN_CONFIRM_LABEL,
  OPEN_IN_CONSENT_MESSAGE,
  OPEN_IN_QUERY_NOTE,
  OPEN_IN_REMEMBER_NOTE,
  OPEN_IN_TEMPLATES,
  OPEN_TOOL_REFUSAL_MESSAGES,
  openInLabel,
  PALETTE_DETAIL_MAX_CHARS,
  SITE_FILES,
  type CopyValueKey,
  type OpenInAgreement, type OpenInTemplateId,
  type OpenToolResult,
} from '@app/specs/command-palette.spec';
import { DEFAULT_ZOOM, stepZoom, ZOOM_FACTORS, ZOOM_TOLERANCE, zoomMoves, type PageCommand, type ZoomDirection } from '@app/specs/page-commands.spec';
import { HIGHLIGHT_PANELS, SEO_PANELS, SEO_RERUNNABLE_REASONS, type HighlightMode, type SeoPanelId, type SeoUnavailableReason } from '@app/specs/seo-sidebar.spec';
import { isWebUrl } from '@app/specs/web-url.spec';
import { pageRefOf, type PageRef } from '@app/specs/page-ref.spec';
import { zoomLabel } from '../zoom-label';
import { createConsentStore, type ConsentStore } from './consent';
import { openInSite, openInUrl, sendsQuery, siteFileUrl, templateHost } from './open-in';
import { textPreview } from './preview';
import { readyAudit, type PaletteAction, type PaletteContext, type PalettePreview, type PaletteShortcut, type PaletteSource } from './registry';

// The palette's built-in actions (spec `command-palette.spec.ts`; acceptance
// `command-palette.feature.md`, Built-in actions). Registered like any feature's
// (`builtinPaletteSources(actions)` in `CommandPalette.tsx`). Every handler calls an existing
// procedure through `api` (the chrome's `actions` in `ipc.ts`, injected so this stays pure) or a
// chrome-side command (`ctx.chrome`). Labels are frost's own; page text appears only in a copy
// action's value preview, rendered as inert text.

/** The procedures the built-ins call (a subset of `actions` in `ipc.ts`). */
export interface PaletteApi {
  newTab(): Promise<unknown>;
  closeTab(tabId: number): Promise<unknown>;
  activateTab(tabId: number): Promise<unknown>;
  back(): Promise<unknown>;
  forward(): Promise<unknown>;
  reload(): Promise<unknown>;
  stop(): Promise<unknown>;
  pageCommand(command: PageCommand): Promise<unknown>;
  rerunAudit(tabId: number): Promise<unknown>;
  runAccessibility(tabId: number): Promise<boolean>;
  setHighlight(tabId: number, mode: HighlightMode): Promise<boolean>;
  copyValue(tabId: number, audit: { url: string; takenAt: number }, key: CopyValueKey): Promise<boolean>;
  copySchemaJson(tabId: number, audit: { url: string; takenAt: number }, block: number): Promise<boolean>;
  openBackgroundTab(url: string): Promise<number | null>;
  /** Main builds the tool's URL from the table and the active tab, and may refuse, also when the tab does not show `page` any more (`null`: IPC failure). */
  openTool(tool: OpenInTemplateId, page: PageRef, agreed: OpenInAgreement): Promise<OpenToolResult | null>;
  clearBrowsingData(): Promise<unknown>;
}

/** Reasons a fresh audit run may fix (`SEO_RERUNNABLE_REASONS`, shared with the sidebar's Retry). */
const RERUNNABLE: ReadonlySet<SeoUnavailableReason> = new Set(SEO_RERUNNABLE_REASONS);

/** `value` cut to `PALETTE_DETAIL_MAX_CHARS` code points (the last an ellipsis). */
export function cutDetail(value: string): string {
  const chars = Array.from(value);
  return chars.length <= PALETTE_DETAIL_MAX_CHARS ? value : `${chars.slice(0, PALETTE_DETAIL_MAX_CHARS - 1).join('')}…`;
}

/** The tab shows a page (not empty, not an error or crash panel). */
const showsPage = (tab: TabState | undefined): tab is TabState => tab !== undefined && tab.url !== '' && tab.error === null && !tab.crashed;
/** The tab shows an `http(s)` page. */
const showsWebPage = (tab: TabState | undefined): tab is TabState => showsPage(tab) && isWebUrl(tab.url);
/** The tab shows a web page and its audit is ready. */
const auditReady = (ctx: PaletteContext): boolean => showsWebPage(ctx.tab) && readyAudit(ctx) !== null;
const ref = (audit: SeoAudit) => ({ url: audit.url, takenAt: audit.takenAt });

/** Panels whose feature registers its own jump (`FEATURE_PANEL_JUMPS`). */
const OWN_JUMPS: ReadonlySet<string> = new Set(FEATURE_PANEL_JUMPS);

/** What each built-in jump's panel is about. */
const PANEL_ABOUT: Readonly<Record<Exclude<SeoPanelId, (typeof FEATURE_PANEL_JUMPS)[number]>, string>> = {
  overview: 'the page’s score and its findings by category',
  'on-page': 'the title, description, headings and address',
  links: 'the page’s links and their anchor text',
  images: 'the page’s images, with their alt text',
  social: 'the tags used when the page is shared, and how a card looks',
  schema: 'the page’s structured data',
  indexability: 'whether search engines may index the page',
  speed: 'the page’s loading measurements',
  compliance: 'the security and accessibility checks',
};

function panelActions(): PaletteAction[] {
  const panels = SEO_PANELS.filter((panel) => !OWN_JUMPS.has(panel.id)).map(
    (panel): PaletteAction => ({
      id: `panel.${panel.id}`,
      label: `${panel.label} panel`,
      group: 'panels',
      description: `Opens the SEO sidebar on ${panel.label}: ${PANEL_ABOUT[panel.id as keyof typeof PANEL_ABOUT]}.`,
      keywords: ['seo', 'sidebar', 'go to', 'show'],
      icon: `panel-${panel.id}`,
      focus: 'handler',
      run: (ctx) => ctx.chrome.openPanel(panel.id, { focus: true }),
    }),
  );
  return [
    ...panels,
    {
      id: 'sidebar.show',
      label: 'Show the SEO sidebar',
      group: 'panels',
      description: 'Opens the sidebar on the panel you last used. The page gets narrower to make room.',
      undo: () => 'Mod+Shift+S',
      keywords: ['open', 'expand', 'panel'],
      icon: 'sidebar',
      shortcut: 'Mod+Shift+S',
      available: (ctx) => !ctx.sidebarOpen,
      run: (ctx) => ctx.chrome.setSidebarOpen(true),
    },
    {
      id: 'sidebar.hide',
      label: 'Hide the SEO sidebar',
      group: 'panels',
      description: 'Closes the open panel and gives its room to the page. The icons stay.',
      undo: () => 'Mod+Shift+S',
      keywords: ['close', 'collapse', 'panel'],
      icon: 'sidebar',
      shortcut: 'Mod+Shift+S',
      available: (ctx) => ctx.sidebarOpen,
      run: (ctx) => ctx.chrome.setSidebarOpen(false),
    },
  ];
}

function highlight(api: PaletteApi, mode: Exclude<HighlightMode, 'off'>, label: string, description: string, keywords: readonly string[]): PaletteAction {
  return {
    id: `highlight.${mode}`,
    label,
    group: 'audit',
    description,
    keywords: ['highlight', 'outline', 'overlay', 'show on page', ...keywords],
    icon: 'highlight',
    available: (ctx) => auditReady(ctx) && ctx.tab?.highlight !== mode,
    run: async (ctx) => {
      // The overlay belongs to its panel's toggle: open that panel first, or the chrome turns it off again.
      ctx.chrome.openPanel(HIGHLIGHT_PANELS[mode], { focus: false });
      return (await api.setHighlight(ctx.tab!.id, mode)) ? null : 'Couldn’t highlight this page';
    },
  };
}

function auditActions(api: PaletteApi): PaletteAction[] {
  return [
    {
      id: 'audit.rerun',
      label: 'Run the audit again',
      group: 'audit',
      description: 'Reads the page again as it is now and refreshes its findings. The page isn’t reloaded.',
      keywords: ['re-audit', 'refresh', 'rescan', 'score'],
      icon: 'audit',
      available: (ctx) =>
        showsWebPage(ctx.tab) && ctx.audit !== null && (ctx.audit.status === 'ready' || (ctx.audit.status === 'unavailable' && RERUNNABLE.has(ctx.audit.reason))),
      run: async (ctx) => {
        await api.rerunAudit(ctx.tab!.id);
        return 'Auditing the page again';
      },
    },
    {
      id: 'audit.accessibility',
      label: 'Run the accessibility check',
      group: 'audit',
      description: 'Tests this page for accessibility problems and opens the Compliance panel, where the results appear.',
      keywords: ['a11y', 'wcag', 'compliance', 'contrast', 'aria'],
      icon: 'accessibility',
      available: (ctx) => auditReady(ctx) && (ctx.audit?.status !== 'ready' || ctx.audit.accessibilityRun?.status !== 'running'),
      run: async (ctx) => {
        ctx.chrome.openPanel('compliance', { focus: false });
        return (await api.runAccessibility(ctx.tab!.id)) ? 'Accessibility check running' : 'The accessibility check couldn’t start';
      },
    },
    highlight(api, 'links', 'Highlight links on the page', 'Marks the links on the page itself and opens the Links panel. The page’s own content isn’t changed.', ['links', 'internal', 'external', 'nofollow']),
    highlight(api, 'headings', 'Highlight headings on the page', 'Marks the headings on the page itself, with their levels, and opens the On-Page panel.', ['headings', 'h1', 'outline']),
    highlight(api, 'sentences', 'Highlight difficult sentences', 'Marks the sentences the readability check found hard to read, and opens the Content panel.', ['sentences', 'readability', 'long', 'complex', 'content']),
    {
      id: 'highlight.off',
      label: 'Remove the page highlights',
      group: 'audit',
      description: 'Takes frost’s marks off the page.',
      keywords: ['highlight', 'overlay', 'clear', 'hide'],
      icon: 'highlight',
      available: (ctx) => ctx.tab !== undefined && ctx.tab.highlight !== 'off',
      run: async (ctx) => {
        await api.setHighlight(ctx.tab!.id, 'off');
      },
    },
  ];
}

/** Whether a copy of `block` lacks some of what the page has: cut when it was read, or too long to write out. */
const blockIsPartial = (block: SeoAudit['schema']['blocks'][number]): boolean => block.status === 'cut' || (block.status === 'valid' && formatJson(block.text).cut);

function copyActions(api: PaletteApi): PaletteSource[] {
  const values = COPY_VALUE_KEYS.map(
    (key): PaletteAction => ({
      id: `copy.${key}`,
      label: `Copy the ${COPY_VALUE_LABELS[key]}`,
      group: 'copy',
      description: 'Puts this text on the clipboard, as the audit shown read it.',
      preview: (ctx) => {
        const audit = readyAudit(ctx);
        return audit ? textPreview(copyValueOf(audit, key), key === 'all-schema-json' && (audit.schema.blockTotal > audit.schema.blocks.length || audit.schema.blocks.some(blockIsPartial))) : null;
      },
      keywords: ['clipboard', ...key.split('-')],
      icon: 'copy',
      available: (ctx) => {
        const audit = readyAudit(ctx);
        return auditReady(ctx) && audit !== null && copyValueOf(audit, key) !== null;
      },
      run: async (ctx) => {
        const audit = readyAudit(ctx)!;
        return (await api.copyValue(ctx.tab!.id, ref(audit), key)) ? `Copied the ${COPY_VALUE_LABELS[key]}` : 'Nothing copied: the audit changed';
      },
    }),
  );
  // One per JSON-LD block of the shown audit (the Schema panel's own Copy JSON).
  const blocks = (ctx: PaletteContext): PaletteAction[] => {
    const audit = readyAudit(ctx);
    if (!audit || !auditReady(ctx)) return [];
    return audit.schema.blocks
      .filter((block) => block.text !== '')
      .map((block) => ({
        id: `copy.json-ld.${block.index}`,
        label: `Copy JSON-LD block ${block.index + 1}`,
        group: 'copy',
        description: 'Puts this block of structured data on the clipboard, as the audit shown read it.',
        // As main writes it (`seo.copySchemaJson`): indented when it parsed, else as the page has it.
        preview: () => textPreview(block.status === 'valid' ? formatJson(block.text).text : block.text, blockIsPartial(block)),
        keywords: ['clipboard', 'schema', 'structured data', 'json'],
        icon: 'code',
        detail: () => {
          const types = audit.schema.entities.filter((entity) => entity.block === block.index && entity.topLevel).flatMap((entity) => entity.types);
          const kind = block.status === 'valid' ? 'JSON' : block.status === 'cut' ? 'cut short' : 'invalid JSON';
          return cutDetail(types.length > 0 ? `${[...new Set(types)].slice(0, 4).join(', ')} · ${kind}` : kind);
        },
        run: async (c: PaletteContext) => ((await api.copySchemaJson(c.tab!.id, ref(audit), block.index)) ? `Copied JSON-LD block ${block.index + 1}` : 'Nothing copied: the audit changed'),
      }));
  };
  return [...values, blocks];
}

function openInActions(api: PaletteApi, consent: ConsentStore): PaletteAction[] {
  const opened = (id: number | null, where: string) => (id === null ? 'Couldn’t open a tab' : `Opened ${where} in a background tab`);
  const tools = OPEN_IN_TEMPLATES.map((template): PaletteAction => {
    const host = templateHost(template);
    return {
      id: `open-in.${template.id}`,
      // The destination host is part of the label: matched, highlighted and read out.
      label: openInLabel(template),
      group: 'open-in',
      description: `Opens ${host} in a background tab, with this page’s address filled in.`,
      keywords: ['open in', 'external', 'tool', ...template.keywords],
      icon: 'external',
      detail: (ctx) => (ctx.tab && sendsQuery(ctx.tab.url) ? 'Sends this page’s address, query string included' : 'Sends this page’s address'),
      available: (ctx) => showsPage(ctx.tab) && openInUrl(template, ctx.tab.url) !== null,
      // The first use of this tool on each site asks (inline); the answer is kept as a preference. An
      // address with a query string asks every time: a remembered yes never covers what is in it.
      confirm: (ctx) => {
        const site = openInSite(ctx.tab?.url ?? '');
        const query = ctx.tab !== undefined && sendsQuery(ctx.tab.url);
        if (consent.has(template.id, site) && !query) return null;
        const note = query ? OPEN_IN_QUERY_NOTE : OPEN_IN_REMEMBER_NOTE.replace('{site}', site);
        return { message: OPEN_IN_CONSENT_MESSAGE.replace('{host}', host), note, confirmLabel: OPEN_IN_CONFIRM_LABEL, subject: site };
      },
      run: async (ctx, answered) => {
        // Main builds the URL from the table and the active tab's own URL, and checks that it still shows
        // this page, what the user agreed to (this tool, this site, its query string) and where the page came from.
        const site = answered?.subject ?? openInSite(ctx.tab!.url);
        const query = answered?.note === OPEN_IN_QUERY_NOTE;
        if (!answered && !consent.has(template.id, site)) return OPEN_TOOL_REFUSAL_MESSAGES['not-agreed'];
        const result = await api.openTool(template.id, pageRefOf(ctx.tab!), { tool: template.id, site, query });
        // Kept only once something was sent, and only when the question said so.
        if (answered && !query && result?.status === 'opened') consent.grant(template.id, site);
        if (result === null) return 'Couldn’t open a tab';
        return result.status === 'opened' ? opened(result.tabId, host) : OPEN_TOOL_REFUSAL_MESSAGES[result.reason];
      },
    };
  });
  const files = SITE_FILES.map(
    (file): PaletteAction => ({
      id: `open-in.${file.id}`,
      label: file.label,
      group: 'open-in',
      description: `Opens ${file.path} from this page’s own site in a background tab. The site may not have one.`,
      keywords: ['open', 'site', ...file.keywords],
      icon: file.id === 'robots-txt' ? 'robot' : 'sitemap',
      detail: (ctx) => (ctx.tab ? siteFileUrl(file, ctx.tab.url) : null),
      available: (ctx) => ctx.tab !== undefined && siteFileUrl(file, ctx.tab.url) !== null,
      run: async (ctx) => {
        const url = siteFileUrl(file, ctx.tab!.url);
        if (url === null) return 'Couldn’t open a tab';
        return opened(await api.openBackgroundTab(url), file.path.slice(1));
      },
    }),
  );
  return [...tools, ...files];
}

function pageActions(api: PaletteApi): PaletteAction[] {
  const pageCommand = (command: PageCommand) => async () => {
    await api.pageCommand(command);
  };
  const place = (factor: number) => ZOOM_FACTORS.findIndex((step) => Math.abs(step - factor) <= ZOOM_TOLERANCE);
  const zoomPreview = (direction: ZoomDirection) => (ctx: PaletteContext): PalettePreview | null => {
    if (!ctx.tab) return null;
    const next = stepZoom(ctx.tab.zoom, direction);
    return { kind: 'change', before: zoomLabel(ctx.tab.zoom), after: zoomLabel(next), scale: ZOOM_FACTORS.map(zoomLabel), now: place(ctx.tab.zoom), next: place(next) };
  };
  // Zoom is Chromium's, per host: every tab on the host follows, and the level is kept with the browsing
  // profile while it is not 100 %. A location tab has a session of its own, gone when frost quits.
  const zoomScope = (direction: ZoomDirection) => (ctx: PaletteContext): string => {
    const host = ctx.tab && URL.canParse(ctx.tab.url) ? new URL(ctx.tab.url).hostname : '';
    if (!ctx.tab || host === '') return 'Changes the size of everything on this page.';
    if (ctx.tab.location) return `Applies to every page on ${host} in this location.`;
    return stepZoom(ctx.tab.zoom, direction) === DEFAULT_ZOOM ? `Applies to every page on ${host}.` : `Applies to every page on ${host}, and is remembered.`;
  };
  // The opposite step undoes one only from a factor on the scale, and only a step that moves.
  const zoomUndo = (direction: ZoomDirection, shortcut: PaletteShortcut) => (ctx: PaletteContext) =>
    ctx.tab && place(ctx.tab.zoom) >= 0 && zoomMoves(ctx.tab.zoom, direction) ? shortcut : null;
  return [
    {
      id: 'page.reload',
      label: 'Reload the page',
      group: 'page',
      description: 'Loads this address again. Text you typed into the page may be lost.',
      keywords: ['refresh'],
      icon: 'reload',
      shortcut: 'Mod+R',
      available: (ctx) => ctx.tab !== undefined && ctx.tab.url !== '',
      run: async () => {
        await api.reload();
      },
    },
    {
      id: 'page.hard-reload',
      label: 'Reload, ignoring the cache',
      group: 'page',
      description: 'Loads this address again and asks the site for every file, instead of using the copies kept from before. Text you typed into the page may be lost.',
      keywords: ['hard', 'refresh', 'cache', 'force'],
      icon: 'reload',
      shortcut: 'Mod+Shift+R',
      available: (ctx) => showsPage(ctx.tab),
      run: pageCommand('hard-reload'),
    },
    {
      id: 'page.stop',
      label: 'Stop loading',
      group: 'page',
      description: 'Stops the page where it is. What has arrived so far stays.',
      keywords: ['cancel', 'abort'],
      icon: 'stop',
      shortcut: 'Escape',
      available: (ctx) => ctx.tab?.loading === true,
      run: async () => {
        await api.stop();
      },
    },
    {
      id: 'page.back',
      label: 'Go back',
      group: 'page',
      description: 'Returns to the page this tab showed before. Text you typed into this one may be lost.',
      keywords: ['back', 'previous page', 'history'],
      icon: 'back',
      shortcut: { mac: 'Mod+[', other: 'Alt+Left' },
      available: (ctx) => ctx.tab?.canGoBack === true,
      run: async () => {
        await api.back();
      },
    },
    {
      id: 'page.forward',
      label: 'Go forward',
      group: 'page',
      description: 'Returns to the page you went back from. Text you typed into this one may be lost.',
      keywords: ['forward', 'next page', 'history'],
      icon: 'forward',
      shortcut: { mac: 'Mod+]', other: 'Alt+Right' },
      available: (ctx) => ctx.tab?.canGoForward === true,
      run: async () => {
        await api.forward();
      },
    },
    {
      id: 'page.zoom-in',
      label: 'Zoom in',
      group: 'page',
      description: zoomScope('in'),
      preview: zoomPreview('in'),
      undo: zoomUndo('in', 'Mod+-'),
      keywords: ['bigger', 'larger', 'magnify'],
      icon: 'zoom-in',
      shortcut: 'Mod+=',
      available: (ctx) => showsPage(ctx.tab) && zoomMoves(ctx.tab.zoom, 'in'),
      run: pageCommand('zoom-in'),
    },
    {
      id: 'page.zoom-out',
      label: 'Zoom out',
      group: 'page',
      description: zoomScope('out'),
      preview: zoomPreview('out'),
      undo: zoomUndo('out', 'Mod+='),
      keywords: ['smaller'],
      icon: 'zoom-out',
      shortcut: 'Mod+-',
      available: (ctx) => showsPage(ctx.tab) && zoomMoves(ctx.tab.zoom, 'out'),
      run: pageCommand('zoom-out'),
    },
    {
      id: 'page.zoom-reset',
      label: 'Reset the zoom',
      group: 'page',
      description: zoomScope('reset'),
      preview: zoomPreview('reset'),
      keywords: ['actual size', '100', 'zoom'],
      icon: 'zoom-reset',
      shortcut: 'Mod+0',
      available: (ctx) => showsPage(ctx.tab) && zoomMoves(ctx.tab.zoom, 'reset'),
      run: pageCommand('zoom-reset'),
    },
  ];
}

/** The tab `step` places from the active one in the strip, wrapping. */
function neighbour(ctx: PaletteContext, step: 1 | -1): number | null {
  const tabs = ctx.state?.tabs ?? [];
  const at = tabs.findIndex((t) => t.id === ctx.tab?.id);
  if (at < 0 || tabs.length < 2) return null;
  return tabs[(at + step + tabs.length) % tabs.length]!.id;
}

function tabActions(api: PaletteApi): PaletteAction[] {
  const switchTo = (step: 1 | -1) => async (ctx: PaletteContext) => {
    const id = neighbour(ctx, step);
    if (id !== null) await api.activateTab(id);
  };
  return [
    {
      id: 'tab.new',
      label: 'New tab',
      group: 'tabs',
      description: 'Opens an empty tab and switches to it.',
      keywords: ['open', 'blank'],
      icon: 'tab-new',
      shortcut: 'Mod+T',
      focus: 'handler',
      run: async () => {
        await api.newTab();
      },
    },
    {
      id: 'tab.close',
      label: 'Close this tab',
      group: 'tabs',
      description: 'Closes the tab you are on. Text you typed into its page may be lost.',
      keywords: ['close', 'remove'],
      icon: 'tab-close',
      shortcut: 'Mod+W',
      focus: 'handler',
      available: (ctx) => ctx.tab !== undefined,
      run: async (ctx) => {
        await api.closeTab(ctx.tab!.id);
      },
    },
    {
      id: 'tab.next',
      label: 'Next tab',
      group: 'tabs',
      description: 'Switches to the tab after this one. After the last comes the first.',
      keywords: ['switch', 'right'],
      icon: 'tab-switch',
      shortcut: 'Ctrl+Tab',
      focus: 'handler',
      available: (ctx) => neighbour(ctx, 1) !== null,
      run: switchTo(1),
    },
    {
      id: 'tab.previous',
      label: 'Previous tab',
      group: 'tabs',
      description: 'Switches to the tab before this one. Before the first comes the last.',
      keywords: ['switch', 'left'],
      icon: 'tab-switch',
      shortcut: 'Ctrl+Shift+Tab',
      focus: 'handler',
      available: (ctx) => neighbour(ctx, -1) !== null,
      run: switchTo(-1),
    },
  ];
}

function browserActions(api: PaletteApi): PaletteAction[] {
  return [
    {
      id: 'browser.clear-data',
      label: 'Clear browsing data…',
      group: 'browser',
      description: 'Lists what would be cleared, such as history, cookies and cache, and asks you first.',
      keywords: ['history', 'cookies', 'cache', 'storage', 'privacy', 'reset'],
      icon: 'clear',
      run: async () => {
        await api.clearBrowsingData();
      },
    },
  ];
}

/**
 * The built-in sources, calling `procedures`. Copy and audit actions read only the audit the
 * chrome shows; "Open in" builds only from the fixed tables. Registering them twice in one registry
 * throws (duplicate ids).
 */
export function builtinPaletteSources(procedures: PaletteApi, consent: ConsentStore = createConsentStore(null)): PaletteSource[] {
  return [...panelActions(), ...auditActions(procedures), ...copyActions(procedures), ...openInActions(procedures, consent), ...pageActions(procedures), ...tabActions(procedures), ...browserActions(procedures)];
}
