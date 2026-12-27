// @vitest-environment jsdom
// Spec: specs/seo-sidebar.spec.ts (RAIL_GROUPS, RAIL_TOGGLE_LABELS, SIDEBAR_RAIL_STORAGE_KEY)
// Acceptance: specs/seo-sidebar.feature.md (The rail's names)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { RAIL_TOGGLE_LABELS, SEO_PANELS, SIDEBAR_PINS_STORAGE_KEY, SIDEBAR_RAIL_STORAGE_KEY } from '@app/specs/seo-sidebar.spec';
import { SETTINGS_BUTTON } from '@app/specs/account-settings.spec';

vi.mock('../ipc', () => {
  const never = () => new Promise<never>(() => undefined);
  const procedure: unknown = new Proxy(() => undefined, { get: (_target, key) => (key === 'then' ? undefined : key === 'query' || key === 'mutate' ? never : procedure) });
  return { ipc: procedure, actions: new Proxy({}, { get: (_target, key) => (key === 'then' ? undefined : never) }) };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = () => undefined;
const observers = new Set<() => void>();
vi.stubGlobal('ResizeObserver', class {
  constructor(private readonly callback: () => void) {}
  observe() { observers.add(this.callback); }
  disconnect() { observers.delete(this.callback); }
});
const { SeoSidebar } = await import('../components/SeoSidebar');

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(createElement(SeoSidebar, { tab: undefined, open: false, response: null, onOpenChange: () => undefined })));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const items = () => [...host.querySelectorAll<HTMLButtonElement>('[data-testid="seo-rail-item"]')];
const toggle = () => host.querySelector<HTMLButtonElement>('[data-testid="seo-rail-names"]')!;

test('rail-shows-names-and-groups', () => {
  const sidebar = host.querySelector('.seo')!;
  expect(sidebar.getAttribute('data-rail')).toBe('names');
  expect(items().map((item) => item.querySelector('.seo-rail-label')?.textContent)).toEqual(SEO_PANELS.map((panel) => panel.label));
  // The name is on the item: no tooltip repeats it.
  expect(items().every((item) => !item.title)).toBe(true);
  expect(items().filter((item) => item.dataset.group === 'start').map((item) => item.dataset.panel)).toEqual(['on-page', 'indexability', 'serp', 'changes']);
  const foot = host.querySelector('.seo-rail')!.lastElementChild!;
  expect([...foot.children].map((child) => child.getAttribute('data-testid'))).toEqual([SETTINGS_BUTTON.testId, 'seo-rail-names']);
  expect(toggle().getAttribute('aria-label')).toBe(RAIL_TOGGLE_LABELS.names);

  act(() => toggle().click());
  expect(sidebar.getAttribute('data-rail')).toBe('icons');
  expect(window.localStorage.getItem(SIDEBAR_RAIL_STORAGE_KEY)).toBe('icons');
  expect(toggle().getAttribute('aria-label')).toBe(RAIL_TOGGLE_LABELS.icons);
  expect(items().map((item) => item.getAttribute('aria-label'))).toEqual(SEO_PANELS.map((panel) => panel.label));
  expect(items().every((item) => item.title !== '' && item.dataset.group === undefined)).toBe(true);
  act(() => toggle().click());
  expect(sidebar.getAttribute('data-rail')).toBe('names');
});

// `seo-sidebar.feature.md`, rail-scroll-hands-the-focus-on.
describe('rail-scroll-hands-the-focus-on', () => {
  const rail = (height: number) => {
    const list = host.querySelector<HTMLElement>('.seo-rail-list')!;
    list.style.rowGap = '4px';
    Object.defineProperties(list, { scrollHeight: { configurable: true, value: 600 }, clientHeight: { configurable: true, value: height } });
    act(() => observers.forEach((resized) => resized()));
  };
  const down = () => host.querySelector<HTMLButtonElement>('[data-testid="seo-rail-down"]');
  const mount = (open: boolean, panel?: string) => act(async () => root.render(createElement(SeoSidebar, { tab: undefined, open, response: null, onOpenChange: () => undefined, jump: panel ? ({ panel, focus: false, seq: 1 } as never) : undefined })));

  test('to the open panel', async () => {
    await mount(true, 'links');
    rail(200);
    down()!.focus();
    rail(700);
    expect(down()).toBeNull();
    expect((document.activeElement as HTMLElement).dataset.panel).toBe('links');
  });

  test('to the last panel, the nearest, when the chosen one has no item', async () => {
    window.localStorage.setItem(SIDEBAR_PINS_STORAGE_KEY, JSON.stringify(['links']));
    act(() => root.unmount());
    root = createRoot(host);
    await mount(true, 'links');
    await mount(false, 'links');
    expect(items().some((item) => item.dataset.panel === 'links')).toBe(false);
    rail(200);
    act(() => down()!.focus());
    rail(700);
    expect(document.activeElement).toBe(items().at(-1));
    window.localStorage.removeItem(SIDEBAR_PINS_STORAGE_KEY);
  });

  test('only from the button', async () => {
    await mount(true, 'links');
    rail(200);
    toggle().focus();
    rail(700);
    expect(down()).toBeNull();
    expect(document.activeElement).toBe(toggle());
  });
});
