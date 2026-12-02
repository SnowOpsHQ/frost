// @vitest-environment jsdom
// Spec: specs/command-palette.spec.ts (PALETTE_SHEET_MIN_HEIGHT, PALETTE_TOO_SHORT_MESSAGE)
// Acceptance: specs/command-palette.feature.md (palette-closes-when-the-column-gets-too-short)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { BrowserState } from '@app/specs/browser.spec';
import { PALETTE_SHEET_MIN_HEIGHT, PALETTE_TOO_SHORT_MESSAGE } from '@app/specs/command-palette.spec';

vi.mock('../ipc', () => {
  const never = () => new Promise<never>(() => undefined);
  // Any procedure a registered action reads: a query that never answers.
  const procedures: unknown = new Proxy({}, { get: () => procedures });
  const callable = new Proxy(() => never(), { get: (_target, key) => (key === 'then' ? undefined : callable) });
  return { actions: { focusPage: async () => true }, ipc: callable };
});
const { CommandPalette } = await import('../components/CommandPalette');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The page sheet's inset at the column's foot. */
const FOOT = 4;

/** A stand-in ResizeObserver: the test says when the column resized. */
class FakeObserver {
  static live = new Set<FakeObserver>();
  readonly targets = new Set<Element>();
  constructor(private readonly callback: ResizeObserverCallback) {}
  observe(target: Element) {
    this.targets.add(target);
    FakeObserver.live.add(this);
  }
  unobserve(target: Element) {
    this.targets.delete(target);
  }
  disconnect() {
    this.targets.clear();
    FakeObserver.live.delete(this);
  }
  static resize() {
    for (const observer of [...FakeObserver.live]) observer.callback([], observer as unknown as ResizeObserver);
  }
}

let column: HTMLDivElement;
let before: HTMLButtonElement;
let root: Root;
let columnHeight = 0;
const state = (seq: number) => ({ commandPalette: { seq, returnFocus: 'chrome' } }) as unknown as BrowserState;
const render = (seq: number) =>
  act(() => root.render(createElement(CommandPalette, { state: state(seq), tab: undefined, audit: null, sidebarOpen: false, onSidebarOpenChange: () => undefined, onPanelJump: () => undefined })));
const isOpen = () => column.querySelector('[data-testid="command-palette"]') !== null;
const status = () => column.querySelector('[data-testid="command-palette-status"]')!.textContent;
/** The column's content box `content` px high: its border box is that and its foot padding. */
const setContent = (content: number) => {
  columnHeight = content + FOOT;
};
const watching = () => [...FakeObserver.live].some((observer) => observer.targets.has(column));

let seq = 0;
beforeEach(() => {
  seq = 0;
  vi.stubGlobal('ResizeObserver', FakeObserver);
  // jsdom lays nothing out: the page column's height is the test's.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const height = this === column ? columnHeight : 0;
    return { height, width: 1000, top: 0, left: 0, right: 1000, bottom: height, x: 0, y: 0, toJSON: () => ({}) };
  });
  Element.prototype.scrollIntoView = () => undefined;
  before = document.createElement('button');
  document.body.append(before);
  column = document.createElement('div');
  column.className = 'page-column';
  column.style.padding = `0 ${FOOT}px ${FOOT}px`;
  document.body.append(column);
  root = createRoot(column);
  render(seq);
});
afterEach(() => {
  act(() => root.unmount());
  column.remove();
  before.remove();
  FakeObserver.live.clear();
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Main's toggle (Mod+K): opening from the button outside the palette (focus leaving an open palette closes it). */
const toggle = () => {
  if (!isOpen()) before.focus();
  render(++seq);
};

test('palette-closes-when-the-column-gets-too-short: opens by the content box', () => {
  for (const [content, opens] of [
    [PALETTE_SHEET_MIN_HEIGHT + 1, true],
    [PALETTE_SHEET_MIN_HEIGHT, true],
    [PALETTE_SHEET_MIN_HEIGHT - 1, false],
  ] as const) {
    setContent(content);
    toggle();
    expect(isOpen(), `content ${content}px`).toBe(opens);
    if (opens) {
      expect(status(), `content ${content}px`).toBe('');
      toggle(); // closes again
      expect(isOpen()).toBe(false);
    } else expect(status(), `content ${content}px`).toBe(PALETTE_TOO_SHORT_MESSAGE);
  }
});

test('palette-closes-when-the-column-gets-too-short: closes while open', () => {
  setContent(PALETTE_SHEET_MIN_HEIGHT + 200);
  toggle();
  expect(isOpen()).toBe(true);
  expect(watching()).toBe(true);
  expect(before).not.toBe(document.activeElement);
  // Down to a content box at the minimum: it still fits.
  setContent(PALETTE_SHEET_MIN_HEIGHT);
  act(() => FakeObserver.resize());
  expect(isOpen()).toBe(true);
  expect(status()).toBe('');
  // A pixel under it: closed, the reason shown, focus back where it was, the column no longer watched.
  setContent(PALETTE_SHEET_MIN_HEIGHT - 1);
  act(() => FakeObserver.resize());
  expect(isOpen()).toBe(false);
  expect(status()).toBe(PALETTE_TOO_SHORT_MESSAGE);
  expect(document.activeElement).toBe(before);
  expect(watching()).toBe(false);
});

test('palette-closes-when-the-column-gets-too-short: Esc stops watching', () => {
  setContent(PALETTE_SHEET_MIN_HEIGHT + 200);
  toggle();
  expect(watching()).toBe(true);
  const input = column.querySelector<HTMLInputElement>('[data-testid="command-palette-input"]') ?? column.querySelector<HTMLInputElement>('input')!;
  act(() => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  expect(isOpen()).toBe(false);
  expect(watching()).toBe(false);
  expect(document.activeElement).toBe(before);
});
