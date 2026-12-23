// @vitest-environment jsdom
// Spec: specs/command-palette.spec.ts (PALETTE_CONFIRM_STALE_MESSAGE, OPEN_IN_QUERY_NOTE, OPEN_IN_REMEMBER_NOTE)
// Acceptance: specs/command-palette.feature.md (Palette component)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { SeoAudit, SeoAuditResponse } from '@app/seo-core';
import type { BrowserState, TabState } from '@app/specs/browser.spec';
import { OPEN_IN_QUERY_NOTE, OPEN_IN_REMEMBER_NOTE, PALETTE_CONFIRM_STALE_MESSAGE, PALETTE_FAILED_MESSAGE, PALETTE_PREVIEW_CUT_NOTE, PALETTE_PREVIEW_PARTIAL_NOTE, PALETTE_SHEET_MIN_HEIGHT } from '@app/specs/command-palette.spec';
import type { PaletteConfirm, PaletteContext } from '../palette/registry';

const focusPage = vi.fn(async () => true);
const openFind = vi.fn(async () => null);
const openTool = vi.fn(async (_tool: string, _page: unknown, _agreed: unknown) => ({ status: 'opened', tabId: 9 }));
vi.mock('../ipc', () => {
  const callable: unknown = new Proxy(() => new Promise<never>(() => undefined), { get: (_target, key) => (key === 'then' ? undefined : callable) });
  return { actions: { focusPage: () => focusPage(), openFind: () => openFind(), openTool: (tool: string, page: unknown, agreed: unknown) => openTool(tool, page, agreed) }, ipc: callable };
});
const { CommandPalette } = await import('../components/CommandPalette');
const { registerPaletteActions } = await import('../palette/registry');
const { browserPolishPaletteSources } = await import('../browser-polish-palette');
const { coveringSheet } = await import('../covering-sheet');


(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ARTICLE = 'https://www.example.com/article';
const tab = (changes: Partial<TabState> = {}): TabState =>
  ({ id: 1, url: ARTICLE, title: 'A', loading: false, canGoBack: false, canGoForward: false, error: null, crashed: false, fullscreen: null, zoom: 1, auditVersion: 1, documentSeq: 1, highlight: 'off', renderProfile: null, tabOverrides: { cssDisabled: false, cookiesDisabled: false, geolocation: null }, overridesStatus: 'active', ...changes }) as unknown as TabState;
const audit = (title: string, description: string) =>
  ({ url: ARTICLE, takenAt: 1, page: { url: ARTICLE, title: { text: title, length: title.length }, description: { text: description, length: description.length }, headings: [], social: {}, linkList: [] }, indexability: { canonical: { effective: null }, http: null, hreflang: { entries: [] }, xRobotsTag: [], robots: { sitemaps: [] } }, schema: { blocks: [], entities: [] } }) as unknown as SeoAudit;

let column: HTMLDivElement;
let root: Root;
let seq: number;
let asked: number;
let shown: { tab: TabState; audit: SeoAuditResponse | null };
let quickOpen: number;
let returnFocus: 'page' | 'chrome';
const byId = (id: string) => column.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const render = (next: Partial<typeof shown> = {}) => {
  shown = { ...shown, ...next };
  const state = { commandPalette: { seq, returnFocus }, findAskedSeq: asked, tabs: [shown.tab], activeTabId: shown.tab.id } as unknown as BrowserState;
  act(() => root.render(createElement(CommandPalette, { quickOpen, state, tab: shown.tab, audit: shown.audit, sidebarOpen: false, onSidebarOpenChange: () => undefined, onPanelJump: () => undefined })));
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
  openFind.mockClear();
  focusPage.mockReset().mockResolvedValue(true);
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => ({ height: PALETTE_SHEET_MIN_HEIGHT + 200, width: 1000, top: 0, left: 0, right: 1000, bottom: 0, x: 0, y: 0, toJSON: () => ({}) }));
  Element.prototype.scrollIntoView = () => undefined;
  column = document.createElement('div');
  column.className = 'page-column';
  document.body.append(column);
  root = createRoot(column);
  seq = 0;
  asked = 0;
  quickOpen = 0;
  returnFocus = 'chrome';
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

// Acceptance: specs/floating-view.feature.md (Focus): Find was asked for while something covers the page.
describe('Find while something covers the page', () => {
  /** A sheet in the page column with a form in it, as the chrome's have. */
  const openSheet = (title = 'Projects') => {
    const sheet = document.createElement('section');
    sheet.setAttribute('aria-labelledby', 'sheet-title');
    sheet.innerHTML = `<h1 id="sheet-title">${title}</h1><textarea></textarea>`;
    column.append(sheet);
    const field = sheet.querySelector('textarea')!;
    field.focus();
    field.value = 'sencha\nmatcha';
    return field;
  };
  const said = () => byId('command-palette-status')!.textContent;
  const closePalette = () => {
    press('Escape');
    expect(byId('command-palette')).toBeNull();
    focusPage.mockClear();
  };
  const askFind = async () => {
    asked += 1;
    await act(async () => render());
  };

  test('palette-makes-way-for-find', async () => {
    const unregister = registerPaletteActions(...browserPolishPaletteSources({ openFind, coveringSheet, reopenClosedTab: vi.fn(), showHistory: vi.fn(), setSearchEngine: vi.fn() }));
    const box = document.body.appendChild(document.createElement('textarea'));
    try {
      closePalette();
      const opens: [string, () => void][] = [
        ['Mod+K', () => void (seq += 1)],
        ['Quick open', () => void (quickOpen += 1)],
      ];
      const finds: [string, () => Promise<unknown>][] = [
        ['Mod+F', askFind],
        ['its own action', async () => {
          type('Find in page');
          await act(async () => void press('Enter'));
        }],
      ];
      for (const [how, open] of opens)
        for (const [which, find] of finds) {
          const name = `${how}, ${which}`;
          openFind.mockClear();
          focusPage.mockClear();
          // From a control of the chrome's: it has the focus again before Find is asked for, so Find closed gives it that back.
          returnFocus = how === 'Mod+K' ? 'chrome' : 'page';
          box.focus();
          open();
          render();
          expect(document.activeElement, name).toBe(input());
          let had: Element | null = null;
          openFind.mockImplementationOnce(async () => ((had = document.activeElement), null));
          await find();
          expect(byId('command-palette'), name).toBeNull();
          expect(openFind, name).toHaveBeenCalledTimes(1);
          expect(had, name).toBe(box);
          expect(document.activeElement, name).toBe(box);
          expect(focusPage, name).not.toHaveBeenCalled();
          expect(said(), name).toBe('');
        }
      // From the page: the page has it, first.
      for (const [name, find] of finds) {
        openFind.mockClear();
        focusPage.mockClear();
        returnFocus = 'page';
        seq += 1;
        render();
        await find();
        expect(focusPage, name).toHaveBeenCalledTimes(1);
        expect(openFind, name).toHaveBeenCalledTimes(1);
        expect(focusPage.mock.invocationCallOrder[0]!, name).toBeLessThan(openFind.mock.invocationCallOrder[0]!);
      }
      // It had just closed when main asked.
      await askFind();
      expect(openFind).toHaveBeenCalledTimes(2);
    } finally {
      unregister();
      box.remove();
    }
  });

  test('find-leaves-a-sheet-as-it-is', async () => {
    closePalette();
    const field = openSheet();
    await askFind();
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe('sencha\nmatcha');
    expect(openFind).not.toHaveBeenCalled();
    expect(said()).toBe('Find works on the page. Close Projects first.');
    // With the palette over it: that goes, and the focus is back in the form.
    seq += 1;
    render();
    expect(document.activeElement).toBe(input());
    await askFind();
    expect(byId('command-palette')).toBeNull();
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe('sencha\nmatcha');
    expect(openFind).not.toHaveBeenCalled();
    expect(focusPage).not.toHaveBeenCalled();
  });

  test('palette-find-is-refused-over-a-sheet', async () => {
    closePalette();
    const field = openSheet('Settings');
    const unregister = registerPaletteActions(...browserPolishPaletteSources({ openFind, coveringSheet, reopenClosedTab: vi.fn(), showHistory: vi.fn(), setSearchEngine: vi.fn() }));
    try {
      seq += 1;
      render();
      type('Find in page');
      expect(active()).toBe('page.find');
      await act(async () => void press('Enter'));
      expect(byId('command-palette')).toBeNull();
      expect(openFind).not.toHaveBeenCalled();
      expect(said()).toBe('Find works on the page. Close Settings first.');
      expect(document.activeElement).toBe(field);
    } finally {
      unregister();
    }
  });

  test('find-names-what-covers-the-page', () => {
    closePalette();
    expect(coveringSheet()).toBeNull();
    // What the column always holds isn't one.
    const area = document.createElement('main');
    area.className = 'page-area';
    column.append(area);
    expect(coveringSheet()).toBeNull();
    const editor = document.createElement('section');
    editor.setAttribute('aria-label', 'Edit screenshot');
    column.append(editor);
    expect(coveringSheet()).toBe('Edit screenshot');
    editor.remove();
    const preview = document.createElement('dialog');
    preview.className = 'image-preview';
    preview.setAttribute('aria-label', 'Image preview');
    document.body.append(preview);
    try {
      expect(coveringSheet()).toBeNull();
      preview.setAttribute('open', '');
      expect(coveringSheet()).toBe('Image preview');
    } finally {
      preview.remove();
    }
  });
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
    expect(byId('command-palette-confirm-note')!.textContent).toBe(OPEN_IN_REMEMBER_NOTE.replace('{site}', new URL(ARTICLE).host));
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
  expect(openTool).toHaveBeenCalledExactlyOnceWith('archive', { tabId: 1, documentSeq: 1, url: `${ARTICLE}?private=value` }, { tool: 'archive', site: new URL(ARTICLE).host, query: true });
});

test('palette-confirmation-ends-when-it-would-ask-something-else', async () => {
  // A command whose question names a search: the page stays, the search does not.
  let asked = 'green tea';
  let broken = false;
  const run = vi.fn((_ctx: PaletteContext, _answered?: PaletteConfirm | null) => 'Sent');
  const unregister = registerPaletteActions({
    id: 'test.send-search',
    label: 'Send zebra search',
    description: 'Sends it.',
    group: 'open-in',
    keywords: [],
    icon: 'external',
    confirm: () => {
      if (broken) throw new Error('unreadable');
      return { message: 'Send this search?', confirmLabel: 'Send', subject: asked };
    },
    run,
  });
  try {
    render();
    type('zebra');
    expect(active()).toBe('test.send-search');
    press('Enter');
    expect(byId('command-palette-confirm')).not.toBeNull();
    asked = 'private illness';
    render();
    expect(byId('command-palette-confirm')).toBeNull();
    expect(byId('command-palette-status')!.textContent).toBe(PALETTE_CONFIRM_STALE_MESSAGE);
    expect(run).not.toHaveBeenCalled();
    // A question that cannot be put together is never skipped.
    broken = true;
    press('Enter');
    expect(byId('command-palette-status')!.textContent).toBe(PALETTE_FAILED_MESSAGE);
    await act(async () => undefined);
    expect(run).not.toHaveBeenCalled();
    // The run gets the question that was agreed to.
    broken = false;
    press('Enter');
    await act(async () => byId('command-palette-confirm-accept')!.click());
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]![1]).toMatchObject({ subject: 'private illness' });
  } finally {
    unregister();
  }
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

test('palette-json-ld-preview-says-what-the-block-is', () => {
  const long = JSON.stringify({ '@type': 'Article', keywords: Array.from({ length: 80 }, (_, i) => `tea ${i}`) });
  const block = (index: number, status: string, text: string) => ({ index, text, length: text.length, status, error: null, entities: [], droppedKeys: 0, overLimit: false });
  const shows = (blocks: ReturnType<typeof block>[], types: string[], blockTotal = blocks.length) => {
    const base = audit('T', 'D');
    const entities = types.map((type, key) => ({ key, block: 0, types: [type], topLevel: true }));
    render({ audit: { status: 'ready', url: ARTICLE, audit: { ...base, schema: { blocks, blockTotal, entities } } } as unknown as SeoAuditResponse });
  };
  const detail = () => byId('command-palette-preview-detail')?.textContent;
  const pane = () => byId('command-palette-preview')!.textContent;
  type('copy json-ld block 1');
  // Valid and short: what it is, beside all of its text.
  shows([block(0, 'valid', '{"@type":"Article"}')], ['Article', 'Person']);
  expect(active()).toBe('copy.json-ld.0');
  expect(detail()).toBe('Article, Person · JSON');
  expect(byId('command-palette-preview-text')!.textContent).toContain('"@type"');
  for (const note of [PALETTE_PREVIEW_CUT_NOTE, PALETTE_PREVIEW_PARTIAL_NOTE]) expect(pane()).not.toContain(note);
  // Valid and long: the pane is short, the copy is not.
  shows([block(0, 'valid', long)], ['Article']);
  expect(detail()).toBe('Article · JSON');
  expect(pane()).toContain(PALETTE_PREVIEW_CUT_NOTE);
  expect(pane()).not.toContain(PALETTE_PREVIEW_PARTIAL_NOTE);
  shows([block(0, 'invalid', '{"@type":')], []);
  expect(detail()).toBe('invalid JSON');
  expect(pane()).not.toContain(PALETTE_PREVIEW_PARTIAL_NOTE);
  // Cut when frost read the page: whatever the pane shows, not all of the block is copied.
  for (const text of ['{"@type":', long.slice(0, -9)]) {
    shows([block(0, 'cut', text)], []);
    expect(detail()).toBe('cut short');
    expect(pane()).toContain(PALETTE_PREVIEW_PARTIAL_NOTE);
    expect(pane()).not.toContain('All of it');
    expect(pane().includes('Only the start is shown here.')).toBe(text.length > 20);
  }
  // Every block at once, one of them cut.
  shows([block(0, 'valid', long), block(1, 'cut', '{"@type":')], ['Article']);
  type('copy the json-ld blocks');
  expect(active()).toBe('copy.all-schema-json');
  expect(pane()).toContain(PALETTE_PREVIEW_PARTIAL_NOTE);
  // All of them whole, but the page has more blocks than frost keeps.
  shows([block(0, 'valid', '{"@type":"Article"}')], ['Article'], 33);
  expect(pane()).toContain(PALETTE_PREVIEW_PARTIAL_NOTE);
  shows([block(0, 'valid', '{"@type":"Article"}')], ['Article']);
  expect(pane()).not.toContain(PALETTE_PREVIEW_PARTIAL_NOTE);
  // A copy ends at `COPY_VALUE_MAX_CHARS`, so no note says that all of anything is copied.
  expect(PALETTE_PREVIEW_CUT_NOTE).toBe('Only the start is shown here. More than this is copied.');
});

test('palette-preview-scrolls-by-keyboard-and-starts-at-the-top: no hint for a pane that fits', () => {
  type('new tab');
  expect(byId('command-palette-preview')).not.toBeNull();
  expect(byId('command-palette-scroll-hint')).toBeNull();
});

/** Opens the palette from `origin` (a button in the chrome). */
const openFrom = async (origin: HTMLElement) => {
  if (byId('command-palette-input')) await act(async () => void press('Escape'));
  focusPage.mockClear();
  origin.focus();
  seq += 1;
  render();
  expect(document.activeElement).toBe(input());
};
const place = (tag: string, className: string) => {
  const el = document.body.appendChild(document.createElement(tag));
  el.className = className;
  return el;
};

test('palette-gives-focus-back-when-its-origin-is-gone', async () => {
  const address = place('input', 'address-input');
  const added: HTMLElement[] = [address];
  try {
    // Still there: back to it, and the page is not asked.
    const kept = place('button', 'kept');
    added.push(kept);
    await openFrom(kept);
    press('Escape');
    expect(document.activeElement).toBe(kept);
    expect(focusPage).not.toHaveBeenCalled();
    // The error panel's button went when the page came back: the page.
    const retry = place('button', 'retry');
    await openFrom(retry);
    retry.remove();
    await act(async () => void press('Escape'));
    expect(focusPage).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(document.body);
    // There is no page to focus: the main button of the panel in its place, else the address bar.
    focusPage.mockResolvedValue(false);
    const panel = place('section', 'page-fallback');
    const main = panel.appendChild(document.createElement('button'));
    main.className = 'panel-button panel-button-primary';
    added.push(panel);
    for (const to of [main, address]) {
      const gone = place('button', 'gone');
      await openFrom(gone);
      gone.remove();
      await act(async () => void press('Escape'));
      expect(document.activeElement).toBe(to);
      panel.remove();
    }
    // There, but it cannot take focus any more: the same.
    const off = place('button', 'off') as HTMLButtonElement;
    added.push(off);
    await openFrom(off);
    off.disabled = true;
    await act(async () => void press('Escape'));
    expect(document.activeElement).toBe(address);
  } finally {
    for (const el of added) el.remove();
  }
});

test('palette-gives-focus-back-when-a-command-opened-nothing', async () => {
  const origin = place('button', 'origin');
  let answer: () => unknown = () => null;
  const unregister = registerPaletteActions({ id: 'test.opens', label: 'Open zebra', description: 'Opens it.', group: 'tabs', keywords: [], icon: 'tab-new', focus: 'handler', run: () => answer() as never });
  try {
    for (const [what, run, message] of [
      ['refused', () => ({ refused: 'Nothing to reopen' }), 'Nothing to reopen'],
      ['failed', () => { throw new Error('gone'); }, PALETTE_FAILED_MESSAGE],
    ] as const) {
      answer = run;
      await openFrom(origin);
      type('zebra');
      await act(async () => void press('Enter'));
      expect(byId('command-palette-status')!.textContent, what).toBe(message);
      expect(document.activeElement, what).toBe(origin);
    }
    // One that did what it says took focus itself (or main did): left alone.
    answer = () => null;
    await openFrom(origin);
    type('zebra');
    await act(async () => void press('Enter'));
    expect(document.activeElement).toBe(document.body);
    expect(focusPage).not.toHaveBeenCalled();
  } finally {
    unregister();
    origin.remove();
  }
});
