// @vitest-environment jsdom
// Spec: specs/help.spec.ts (KEYBOARD_SHORTCUTS, SHORTCUTS_TEXT)
// Acceptance: specs/help.feature.md (Chrome: shortcuts-groups, shortcuts-filter)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { KEYBOARD_SHORTCUTS, SHORTCUTS_TEXT } from '@app/specs/help.spec';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const never = () => new Promise<never>(() => undefined);
const focusPage = vi.hoisted(() => vi.fn(async () => true));
vi.mock('../ipc', () => ({
  ipc: { help: { watch: { query: never } }, gsc: { watch: { query: never } }, account: { watch: { query: never }, settingsWatch: { query: never } } },
  actions: { focusPage, listProjects: async () => [] },
}));

const { ShortcutsSheet, ShortcutKeys } = await import('../components/ShortcutsView');
const { requestHelpSheet } = await import('../help-palette');

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  focusPage.mockClear();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root.render(createElement(ShortcutsSheet, { tab: { id: 1, documentSeq: 1, loading: false }, historySeq: undefined, onOpen: () => undefined })));
  act(() => void requestHelpSheet('shortcuts'));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const groups = () => [...host.querySelectorAll<HTMLElement>('[data-testid="shortcuts-group"]')];
const shown = () => [...host.querySelectorAll<HTMLElement>('[data-testid="shortcut"]')].map((row) => row.dataset['shortcut']);
const field = () => host.querySelector<HTMLInputElement>('[data-testid="shortcuts-find"]')!;
const status = () => host.querySelector('[data-testid="shortcuts-status"]')!;
function type(text: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), text);
    field().dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const row = (id: string) => host.querySelector(`[data-shortcut="${id}"]`)!;
const caps = (el: Element) => [...el.querySelectorAll('kbd')].map((key) => key.textContent);

test('shortcuts-groups', () => {
  expect(groups().map((group) => group.dataset['group'])).toEqual(['frost', 'tabs', 'window', 'page', 'zoom', 'find']);
  expect(groups().map((group) => group.querySelector('h2')!.textContent)).toEqual(KEYBOARD_SHORTCUTS.map((group) => group.label));
  expect(shown()).toEqual(KEYBOARD_SHORTCUTS.flatMap((group) => group.shortcuts.map((shortcut) => shortcut.id)));
  // One cap per key; the text still reads as one shortcut.
  expect(caps(row('seo-sidebar').querySelector('dd')!)).toEqual(['Ctrl', 'Shift', 'S']);
  expect(row('seo-sidebar').querySelector('dd')!.textContent).toBe('Ctrl+Shift+S');
  expect(caps(row('select-tab').querySelector('dd')!)).toEqual(['Ctrl', '1', '8']);
  // The other keys of a shortcut stand under its label.
  expect(row('reload').querySelector('dt')!.textContent).toBe('ReloadAlso F5');
  expect(row('zoom-in').querySelector('dt')!.textContent).toBe('Zoom inAlso Ctrl+Shift+= or Ctrl+Num +');
  expect(caps(row('zoom-in').querySelector('dd')!)).toEqual(['Ctrl', '=']);
  // The note about focus is Page's alone.
  const note = KEYBOARD_SHORTCUTS.find((group) => group.id === 'page')!.note!;
  expect(groups().filter((group) => group.textContent!.includes(note)).map((group) => group.dataset['group'])).toEqual(['page']);
});

test('shortcuts-groups on macOS: its own key names, in its order', () => {
  const mac = document.createElement('div');
  const macRoot = createRoot(mac);
  act(() => macRoot.render(createElement(ShortcutKeys, { combo: 'Mod+Shift+S', mac: true })));
  expect(caps(mac)).toEqual(['⇧', '⌘', 'S']);
  expect(mac.textContent).toBe('⇧⌘S');
  act(() => macRoot.unmount());
});

test('shortcuts-filter', () => {
  // Focus is on the title, not the field: Esc works at once and nothing is typed by accident.
  expect(document.activeElement!.id).toBe('shortcuts-view-title');
  expect(field().getAttribute('aria-label')).toBe(SHORTCUTS_TEXT.find);
  type('  TAB last ');
  expect(shown()).toEqual(['reopen-closed-tab', 'select-last-tab']);
  expect(groups()).toHaveLength(1);
  expect(status().textContent).toBe('2 shortcuts');
  type('zoom');
  expect(shown()).toEqual(['zoom-in', 'zoom-out', 'zoom-reset']);
  type('f5');
  expect(shown()).toEqual(['reload']);
  expect(status().textContent).toBe('1 shortcut');
  type('ctrl+shift+t');
  expect(shown()).toEqual(['reopen-closed-tab', 'previous-tab']);
  type('no such key');
  expect(shown()).toEqual([]);
  expect(status().textContent).toBe(SHORTCUTS_TEXT.none);
  expect(status().className).not.toContain('visually-hidden');
  type('');
  expect(shown()).toHaveLength(KEYBOARD_SHORTCUTS.flatMap((group) => group.shortcuts).length);
  expect(status().textContent).toBe('');
});

test('shortcuts-filter gives focus back on Esc and opens empty again', async () => {
  field().focus();
  type('zoom');
  await act(async () => void field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
  expect(host.querySelector('[data-testid="shortcuts-view"]')).toBeNull();
  expect(focusPage).toHaveBeenCalledOnce();
  act(() => void requestHelpSheet('shortcuts'));
  expect(field().value).toBe('');
  expect(document.activeElement!.id).toBe('shortcuts-view-title');
});
