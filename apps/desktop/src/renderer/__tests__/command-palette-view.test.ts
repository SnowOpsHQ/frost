// @vitest-environment jsdom
// Spec: specs/command-palette.spec.ts (PALETTE_CONFIRM_STALE_MESSAGE, OPEN_IN_QUERY_NOTE)
// Acceptance: specs/command-palette.feature.md (Palette component)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { SeoAudit, SeoAuditResponse } from '@app/seo-core';
import type { BrowserState, TabState } from '@app/specs/browser.spec';
import { OPEN_IN_QUERY_NOTE, PALETTE_CONFIRM_STALE_MESSAGE, PALETTE_SHEET_MIN_HEIGHT } from '@app/specs/command-palette.spec';

const openTool = vi.fn(async (_tool: string, _page: unknown) => ({ status: 'opened', tabId: 9 }));
vi.mock('../ipc', () => {
  const callable: unknown = new Proxy(() => new Promise<never>(() => undefined), { get: (_target, key) => (key === 'then' ? undefined : callable) });
  return { actions: { focusPage: async () => true, openTool: (tool: string, page: unknown) => openTool(tool, page) }, ipc: callable };
});
const { CommandPalette } = await import('../components/CommandPalette');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ARTICLE = 'https://www.example.com/article';
const tab = (changes: Partial<TabState> = {}): TabState =>
  ({ id: 1, url: ARTICLE, title: 'A', loading: false, canGoBack: false, canGoForward: false, error: null, crashed: false, fullscreen: null, zoom: 1, auditVersion: 1, documentSeq: 1, highlight: 'off', renderProfile: null, tabOverrides: { cssDisabled: false, cookiesDisabled: false, geolocation: null }, overridesStatus: 'active', ...changes }) as unknown as TabState;
const audit = (title: string, description: string) =>
  ({ url: ARTICLE, takenAt: 1, page: { url: ARTICLE, title: { text: title, length: title.length }, description: { text: description, length: description.length }, headings: [], social: {}, linkList: [] }, indexability: { canonical: { effective: null }, http: null, hreflang: { entries: [] }, xRobotsTag: [], robots: { sitemaps: [] } }, schema: { blocks: [], entities: [] } }) as unknown as SeoAudit;

let column: HTMLDivElement;
let root: Root;
let seq: number;
let shown: { tab: TabState; audit: SeoAuditResponse | null };
const byId = (id: string) => column.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const render = (next: Partial<typeof shown> = {}) => {
  shown = { ...shown, ...next };
  const state = { commandPalette: { seq, returnFocus: 'chrome' }, tabs: [shown.tab], activeTabId: shown.tab.id } as unknown as BrowserState;
  act(() => root.render(createElement(CommandPalette, { state, tab: shown.tab, audit: shown.audit, sidebarOpen: false, onSidebarOpenChange: () => undefined, onPanelJump: () => undefined })));
};
const input = () => byId('command-palette-input') as HTMLInputElement;
const type = (text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), text);
    input().dispatchEvent(new Event('input', { bubbles: true }));
  });
const press = (key: string, more: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more });
  act(() => void document.activeElement!.dispatchEvent(event));
  return event;
};
const active = () => column.querySelector('[data-testid="command-palette-option"][aria-selected="true"]')?.getAttribute('data-action');

beforeEach(() => {
  localStorage.clear();
  openTool.mockClear();
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => ({ height: PALETTE_SHEET_MIN_HEIGHT + 200, width: 1000, top: 0, left: 0, right: 1000, bottom: 0, x: 0, y: 0, toJSON: () => ({}) }));
  Element.prototype.scrollIntoView = () => undefined;
  column = document.createElement('div');
  document.body.append(column);
  root = createRoot(column);
  seq = 0;
  shown = { tab: tab(), audit: null };
  render();
  seq = 1;
  render();
});
afterEach(() => {
  act(() => root.unmount());
  column.remove();
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  vi.restoreAllMocks();
});

test('palette-confirmation-ends-with-the-page-it-was-about', async () => {
  for (const [move, next] of [
    ['its URL', tab({ url: `${ARTICLE}?private=value` })],
    ['its document', tab({ documentSeq: 2 })],
    ['the tab', tab({ id: 2 })],
  ] as const) {
    render({ tab: tab() });
    type('archived copies');
    expect(active(), move).toBe('open-in.archive');
    press('Enter');
    expect(byId('command-palette-confirm'), move).not.toBeNull();
    expect(byId('command-palette-confirm-note')).toBeNull();
    // Nothing about the page changed: the question stays.
    render({ tab: { ...tab(), title: 'A new title', loading: true } });
    expect(byId('command-palette-confirm'), move).not.toBeNull();
    render({ tab: next });
    expect(byId('command-palette-confirm'), move).toBeNull();
    expect(byId('command-palette-status')!.textContent, move).toBe(PALETTE_CONFIRM_STALE_MESSAGE);
    expect(document.activeElement, move).toBe(input());
    expect(openTool, move).not.toHaveBeenCalled();
  }
  // Asked again, the question is about the page now shown, and so is what main is told.
  render({ tab: tab({ url: `${ARTICLE}?private=value` }) });
  press('Enter');
  expect(byId('command-palette-confirm-note')!.textContent).toBe(OPEN_IN_QUERY_NOTE);
  await act(async () => byId('command-palette-confirm-accept')!.click());
  expect(openTool).toHaveBeenCalledExactlyOnceWith('archive', { tabId: 1, documentSeq: 1, url: `${ARTICLE}?private=value` });
});

test('palette-preview-scrolls-by-keyboard-and-starts-at-the-top', () => {
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(900);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(300);
  const pane = () => byId('command-palette-preview')!;
  render({ audit: { status: 'ready', url: ARTICLE, audit: audit('A long title', 'A long description') } as SeoAuditResponse });
  type('copy title');
  expect(active()).toBe('copy.title');
  expect(byId('command-palette-scroll-hint')).not.toBeNull();
  // Alt with an arrow scrolls the pane; the selection and the search box keep theirs.
  expect(press('ArrowDown', { altKey: true }).defaultPrevented).toBe(true);
  expect(pane().scrollTop).toBeGreaterThan(0);
  const once = pane().scrollTop;
  press('ArrowDown', { altKey: true });
  expect(pane().scrollTop).toBeGreaterThan(once);
  press('ArrowUp', { altKey: true });
  expect(pane().scrollTop).toBe(once);
  expect(active()).toBe('copy.title');
  expect(document.activeElement).toBe(input());
  // Another render of the same text keeps the place.
  render({ tab: { ...tab(), loading: true } });
  expect(pane().scrollTop).toBe(once);
  // The same command with other text, then another command: from the top.
  render({ audit: { status: 'ready', url: ARTICLE, audit: audit('Another title', 'A long description') } as SeoAuditResponse });
  expect(pane().scrollTop).toBe(0);
  press('ArrowDown', { altKey: true });
  type('copy meta description');
  expect(active()).toBe('copy.meta-description');
  expect(pane().scrollTop).toBe(0);
});

test('palette-preview-scrolls-by-keyboard-and-starts-at-the-top: no hint for a pane that fits', () => {
  type('new tab');
  expect(byId('command-palette-preview')).not.toBeNull();
  expect(byId('command-palette-scroll-hint')).toBeNull();
});
