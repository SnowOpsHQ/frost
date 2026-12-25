// @vitest-environment jsdom
// Spec: specs/tabs.spec.ts (CHROME_ROW, PAGE_HEADER)
// Acceptance: specs/tabs.feature.md (Renderer: chrome-row-dom-order, page-header-dom-order, address-audit-opens-overview,
// address-names-the-site, tab-shows-its-audit-result)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { BrowserState, TabState } from '@app/specs/browser.spec';
import { DEFAULT_TAB_OVERRIDES } from '@app/specs/render-profile.spec';
import { pageAuditSummary } from '@app/specs/audit-summary.spec';
import { ADDRESS_AUDIT, CHROME_ROW, PAGE_HEADER } from '@app/specs/tabs.spec';

// Every call to main waits for ever: these tests look at the DOM only.
vi.mock('../ipc', () => {
  const never = () => new Promise<never>(() => undefined);
  const procedure: unknown = new Proxy(() => undefined, { get: (_target, key) => (key === 'then' ? undefined : key === 'query' || key === 'mutate' ? never : procedure) });
  return { ipc: procedure, actions: new Proxy({}, { get: (_target, key) => (key === 'then' ? undefined : never) }) };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom lays nothing out (the active tab scrolls itself into view). The strip draws `state`'s tabs; the
// row's tools need no active tab.
Element.prototype.scrollIntoView = () => undefined;

const { ChromeRow } = await import('../components/ChromeRow');
const { PageHeader } = await import('../components/PageHeader');

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const tab = (id: number): TabState =>
  ({ id, url: '', title: '', loading: false, canGoBack: false, canGoForward: false, error: null, crashed: false, unresponsive: false, permissionPrompt: null, fullscreen: null, zoom: 1 }) as TabState;

const stateOf = (tabs: number) => ({ tabs: Array.from({ length: tabs }, (_, i) => tab(i + 1)), activeTabId: 1, focusAddressBarSeq: 0 }) as unknown as BrowserState;

const openOverview = vi.fn();
function renderRow(tabs: number, active?: TabState): HTMLElement {
  const agent = { state: null, open: false, folded: false, setOpen: () => undefined, show: () => undefined, focusAfter: { current: null }, toggleRef: { current: null } };
  act(() => root.render(createElement(ChromeRow, { state: stateOf(tabs), tab: active, sidebarOpen: false, onToggleSidebar: () => undefined, onOpenOverview: openOverview, agent })));
  return host.querySelector<HTMLElement>('[data-testid="chrome-row"]')!;
}

function renderHeader(tabs: number): HTMLElement {
  act(() => root.render(createElement(PageHeader, { state: stateOf(tabs), tab: undefined })));
  return host.querySelector<HTMLElement>('[data-testid="page-header"]')!;
}

/** Each of `ids` is found under `parent`, in that DOM order. */
function inOrder(parent: HTMLElement, ids: readonly string[]): void {
  const controls = ids.map((id) => parent.querySelector(`[data-testid="${id}"]`));
  expect(controls.map((el) => el !== null)).toEqual(ids.map(() => true));
  for (let i = 1; i < controls.length; i++) expect(controls[i - 1]!.compareDocumentPosition(controls[i]!) & Node.DOCUMENT_POSITION_FOLLOWING, ids[i]).not.toBe(0);
}

test('chrome-row-dom-order', () => {
  const row = renderRow(3);
  // Each CHROME_ROW control, in that DOM order (the address bar's input sits in its .address box).
  inOrder(row, CHROME_ROW);
  // The tabs and New tab are the page header's, not the row's.
  for (const id of PAGE_HEADER) expect(row.querySelector(`[data-testid="${id}"]`), id).toBeNull();
  expect(row.querySelector('[role="tablist"]')).toBeNull();
  // The navigation's two groups hold every tool of it (each group is `no-drag`, the room between them drags).
  const groups = [...row.querySelectorAll('.nav-buttons > [role="group"]')];
  expect(groups.map((group) => [group.getAttribute('aria-label'), [...group.querySelectorAll('button')].map((button) => button.dataset.testid)])).toEqual([
    ['Panels', ['seo-toggle', 'projects-open']],
    ['Page navigation', ['back', 'forward', 'reload']],
  ]);
  expect(row.querySelectorAll('.nav-buttons button').length).toBe(5);
  // The tools round the address bar's box, each a child of the row.
  const address = row.querySelector('.address')!;
  expect(address.parentElement).toBe(row);
  expect(address.previousElementSibling?.classList.contains('nav-buttons')).toBe(true);
  expect(address.nextElementSibling?.classList.contains('chrome-tools')).toBe(true);
  // No spacer elements: the row's children are the two groups, the address bar and the loading line.
  expect([...row.children].map((child) => child.className)).toEqual(['nav-buttons', 'address', 'chrome-tools', 'progress']);
  // The render control is the address bar's first child, a real button, then its divider, before the badge.
  const control = address.querySelector<HTMLButtonElement>('[data-testid="render-control"]')!;
  expect(address.firstElementChild).toBe(control);
  expect(control.tagName).toBe('BUTTON');
  expect(control.nextElementSibling?.className).toBe('render-control-divider');
  expect(control.compareDocumentPosition(address.querySelector('input')!) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
});

const summary = (error: number, warning: number, info = 0) => pageAuditSummary({ error, warning, info }, Date.now())!;
const page = (over: Partial<TabState>): TabState => ({ ...tab(1), url: 'http://kitchen.example/guide?a=1', documentSeq: 1, renderProfile: null, tabOverrides: DEFAULT_TAB_OVERRIDES, overridesStatus: 'active', ...over }) as TabState;

test('address-audit-opens-overview', () => {
  openOverview.mockClear();
  const audit = (row: HTMLElement) => row.querySelector<HTMLButtonElement>(`[data-testid="${ADDRESS_AUDIT}"]`);
  expect(audit(renderRow(1, page({})))).toBeNull();
  let button = audit(renderRow(1, page({ auditSummary: summary(1, 2, 4) })))!;
  expect(button.parentElement?.lastElementChild).toBe(button);
  expect(button.previousElementSibling?.contains(host.querySelector('[data-testid="address"]'))).toBe(true);
  expect(button.textContent).toBe('3 to fix');
  expect(button.querySelector('.status-mark')?.getAttribute('data-status')).toBe('error');
  expect(button.getAttribute('aria-label')).toBe('3 to fix: 1 error, 2 warnings. Open Overview');
  expect(button.title).toBe('1 error, 2 warnings. Open Overview');
  act(() => button.click());
  expect(openOverview).toHaveBeenCalledOnce();
  // A notice is not to fix.
  button = audit(renderRow(1, page({ auditSummary: summary(0, 0, 4) })))!;
  expect(button.textContent).toBe('Nothing to fix');
  expect(button.querySelector('.status-mark')?.getAttribute('data-status')).toBe('pass');
  expect(button.getAttribute('aria-label')).toBe('Nothing to fix. Open Overview');
});

test('address-names-the-site', () => {
  const url = () => host.querySelector<HTMLElement>('.address-url');
  const input = () => host.querySelector<HTMLInputElement>('[data-testid="address"]')!;
  renderRow(1, page({}));
  expect(url()!.textContent).toBe(input().value);
  expect(url()!.querySelector('b')!.textContent).toBe('kitchen.example');
  expect(url()!.getAttribute('aria-hidden')).toBe('true');
  expect(host.querySelector('.address-security')?.textContent).toBe('Not secure');
  // The host in the path or the credentials is not the site.
  renderRow(1, page({ url: 'https://a.example:8443/a.example' }));
  expect([url()!.textContent, url()!.querySelector('b')!.textContent]).toEqual(['https://a.example:8443/a.example', 'a.example:8443']);
  expect(host.querySelector('.address-security')).toBeNull();
  // A draft is the field's own text.
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    input().focus();
    setValue.call(input(), 'two words');
    input().dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(url()).toBeNull();
  renderRow(1, page({ url: '' }));
  expect(url()).toBeNull();
});

test('tab-shows-its-audit-result', () => {
  const state = { tabs: [page({ title: 'Guide', auditSummary: summary(0, 3) }), { ...page({ title: 'Clean', auditSummary: summary(0, 0, 2) }), id: 2 }, { ...page({ title: 'New' }), id: 3 }], activeTabId: 3, focusAddressBarSeq: 0 } as unknown as BrowserState;
  act(() => root.render(createElement(PageHeader, { state, tab: undefined })));
  const tabs = [...host.querySelectorAll<HTMLElement>('[data-testid="tab"]')];
  const facts = tabs.map((el) => [el.title, el.querySelector('.tab-audit')?.textContent, el.querySelector('.tab-audit .status-mark')?.getAttribute('data-status'), el.querySelector('.tab-audit')?.getAttribute('aria-hidden')]);
  expect(facts).toEqual([
    ['Guide', '3', 'warning', 'true'],
    ['Clean', '', 'pass', 'true'],
    ['New', undefined, undefined, undefined],
  ]);
  expect(tabs.map((el) => [...el.querySelectorAll('.visually-hidden')].map((part) => part.textContent))).toEqual([[', 3 to fix'], [', nothing to fix'], []]);
});

test('page-header-dom-order', () => {
  for (const tabs of [1, 3]) {
    const header = renderHeader(tabs);
    // Each PAGE_HEADER control, in that DOM order.
    inOrder(header, PAGE_HEADER);
    // New tab is the tablist's next sibling, a child of the header (never inside the tablist), and the
    // header's last control: nothing follows it.
    const list = header.querySelector('[role="tablist"]')!;
    const plus = header.querySelector<HTMLButtonElement>('[data-testid="new-tab"]')!;
    expect(list.nextElementSibling).toBe(plus);
    expect(plus.parentElement).toBe(header);
    expect(list.contains(plus)).toBe(false);
    expect(plus.nextElementSibling).toBeNull();
    expect(header.querySelector('[data-testid="render-control"]')).toBeNull();
    // The tablist holds tabs only, one per open tab.
    expect(list.querySelectorAll('[role="tab"]').length).toBe(tabs);
    expect(list.querySelectorAll('button:not([aria-hidden="true"]), input').length).toBe(0);
    // Its name and tooltip are unchanged; it is a plain button in the Tab order.
    expect([plus.type, plus.getAttribute('aria-label'), plus.title, plus.tabIndex]).toEqual(['button', 'New tab', 'New tab', 0]);
    expect(plus.classList.contains('new-tab')).toBe(true);
  }
});

// specs/workspace-feedback.feature.md — cold-start-docks and workspace-entry-points
test('cold-start-docks ignores an old open SEO Sheet and still toggles', async () => {
  const { useWorkspaceDocks } = await import('../hooks/useWorkspaceDocks');
  window.localStorage.setItem('frost.seo-sidebar.open', '1');
  function Shell() {
    const { sidebarOpen: open, toggleSidebar: toggle } = useWorkspaceDocks(0);
    return createElement('button', { onClick: toggle }, String(open));
  }
  act(() => root.render(createElement(Shell)));
  expect(host.textContent).toBe('false');
  act(() => host.querySelector('button')!.click());
  expect(host.textContent).toBe('true');
  act(() => root.render(null));
  act(() => root.render(createElement(Shell)));
  expect(host.textContent).toBe('false');
});

test('workspace-entry-points opens Projects from the Navigation Group', async () => {
  const projects = await import('../components/changes/projects-sheet');
  const opened = vi.fn();
  const stop = projects.onProjectsOpened(opened);
  const row = renderRow(1);
  expect(row.querySelector('[data-testid="settings-open"]')).toBeNull();
  act(() => row.querySelector<HTMLButtonElement>('.nav-buttons [aria-label="Projects"]')!.click());
  expect(opened).toHaveBeenCalledOnce();
  stop();
  projects.closeProjects();
});
