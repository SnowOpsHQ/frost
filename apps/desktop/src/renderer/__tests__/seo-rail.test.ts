// @vitest-environment jsdom
// Spec: specs/seo-sidebar.spec.ts (RAIL_GROUPS, RAIL_TOGGLE_LABELS, SIDEBAR_RAIL_STORAGE_KEY)
// Acceptance: specs/seo-sidebar.feature.md (The rail's names)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { RAIL_TOGGLE_LABELS, SEO_PANELS, SIDEBAR_RAIL_STORAGE_KEY } from '@app/specs/seo-sidebar.spec';
import { SETTINGS_BUTTON } from '@app/specs/account-settings.spec';

vi.mock('../ipc', () => {
  const never = () => new Promise<never>(() => undefined);
  const procedure: unknown = new Proxy(() => undefined, { get: (_target, key) => (key === 'then' ? undefined : key === 'query' || key === 'mutate' ? never : procedure) });
  return { ipc: procedure, actions: new Proxy({}, { get: (_target, key) => (key === 'then' ? undefined : never) }) };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = () => undefined;
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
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
