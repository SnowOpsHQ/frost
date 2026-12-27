// @vitest-environment jsdom
// Spec: specs/browser-polish.spec.ts (HISTORY_VIEW_TEXT, HISTORY_PROJECT_CHIPS_MAX, historyVersionsLabel),
// specs/audit-summary.spec.ts (PageAuditSummary)
// Acceptance: specs/browser-polish.feature.md (History view: List and details), specs/audit-summary.feature.md (One wording)
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { HistoryVisitAnswer } from '@app/ipc-contract';
import { pageAuditSummary } from '@app/specs/audit-summary.spec';
import { HISTORY_ALL_PAGES_LABEL, HISTORY_NO_MATCHES, HISTORY_PROJECT_CHIPS_MAX, HISTORY_VIEW_TEXT, historyVersionsLabel } from '@app/specs/browser-polish.spec';
import { PROJECTS_UNREAD_TEXT } from '@app/specs/projects.spec';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fakes = vi.hoisted(() => ({
  historyList: vi.fn(),
  listProjects: vi.fn(),
  projectsForPage: vi.fn(),
  navigate: vi.fn(async () => true),
  openBackgroundTab: vi.fn(async () => 2),
  removeVisit: vi.fn(async () => true),
  clearHistory: vi.fn(async () => true),
  clearHistoryRange: vi.fn(async () => false),
  focusPage: vi.fn(async () => true),
}));
vi.mock('../ipc', () => ({ actions: fakes, ipc: {} }));
const openProjects = vi.hoisted(() => vi.fn());
vi.mock('../components/changes/projects-sheet', () => ({ openProjects }));

const { auditTime, auditWords } = await import('../audit-summary-view');
const { HistoryView } = await import('../components/HistoryView');

const NOW = new Date(2026, 4, 6, 12).getTime();
const visit = (name: string, more: Partial<HistoryVisitAnswer> = {}): HistoryVisitAnswer => ({ url: `https://site.example/${name}`, title: `${name} page`, visitCount: 1, lastVisitAt: NOW, changeCount: 0, versionCount: 0, ...more });
const AUDITED = visit('a', { changeCount: 2, versionCount: 3, auditSummary: pageAuditSummary({ error: 1, warning: 2, info: 4 }, NOW)! });
const CLEAN = visit('b', { auditSummary: pageAuditSummary({ error: 0, warning: 0, info: 1 }, NOW)! });
const PLAIN = visit('c', { lastVisitAt: NOW - 86_400_000 });

let host: HTMLDivElement;
let root: Root;
const onClose = vi.fn();
const $ = <T extends Element = HTMLElement>(testId: string) => host.querySelector<T>(`[data-testid="${testId}"]`);
const rows = () => [...host.querySelectorAll<HTMLElement>('[data-testid="history-row"]')];
const chosen = () => rows().filter((row) => row.getAttribute('aria-selected') === 'true').map((row) => row.dataset['url']);
const click = (testId: string) => act(async () => $<HTMLButtonElement>(testId)!.click());
const key = (target: Element, name: string, more: KeyboardEventInit = {}) => act(async () => void target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...more })));
const project = (id: string) => ({ id, name: `Project ${id}` });

async function render() {
  await act(async () => root.render(createElement(HistoryView, { onClose })));
  await act(async () => {});
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  vi.clearAllMocks();
  fakes.historyList.mockResolvedValue({ visits: [AUDITED, CLEAN, PLAIN], next: null });
  fakes.listProjects.mockResolvedValue({ projects: [project('1')] });
  fakes.projectsForPage.mockResolvedValue({ projects: [project('1'), project('2')] });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
});

test('history-view-chooses-and-acts', async () => {
  await render();
  // The newest visit is chosen; one Tab stop for the whole list.
  expect(chosen()).toEqual([AUDITED.url]);
  expect(rows().map((row) => row.tabIndex)).toEqual([0, -1, -1]);
  expect($('history-details')!.textContent).toContain(AUDITED.url);
  expect($('history-details-project')!.textContent).toBe('Project 1, Project 2');
  expect($('history-details-versions')!.textContent).toBe('3 versions, 2 changes');
  // The audit in words beside its mark, only where there is one.
  expect(rows().map((row) => row.querySelector('[data-testid="history-audit"]')?.textContent ?? null)).toEqual([auditWords(AUDITED.auditSummary!), auditWords(CLEAN.auditSummary!), null]);
  expect($('history-details-audit')!.textContent).toBe(`3 to fix${auditTime(NOW, NOW)}`);
  expect(rows()[0]!.querySelector('.status-mark')!.getAttribute('data-status')).toBe('error');
  expect(rows()[1]!.querySelector('.status-mark')!.getAttribute('data-status')).toBe('pass');

  // The arrow keys choose across days, and move focus with the choice.
  rows()[0]!.focus();
  await key(rows()[0]!, 'End');
  expect(chosen()).toEqual([PLAIN.url]);
  expect(document.activeElement).toBe(rows()[2]);
  expect($('history-details-audit')).toBeNull();
  expect($('history-details-versions')!.textContent).toBe(HISTORY_VIEW_TEXT.noVersions);
  await key(rows()[2]!, 'ArrowUp');
  expect(chosen()).toEqual([CLEAN.url]);
  // A click chooses; it opens nothing.
  await act(async () => rows()[0]!.click());
  expect(chosen()).toEqual([AUDITED.url]);
  expect(fakes.navigate).not.toHaveBeenCalled();
  expect(fakes.openBackgroundTab).not.toHaveBeenCalled();

  // Mod+Enter opens behind; the named buttons act on the chosen visit; Enter opens here.
  await key(rows()[0]!, 'Enter', { ctrlKey: true });
  expect(fakes.openBackgroundTab).toHaveBeenLastCalledWith(AUDITED.url);
  await click('history-new-tab');
  expect(fakes.openBackgroundTab).toHaveBeenCalledTimes(2);
  expect(onClose).not.toHaveBeenCalled();
  await click('history-add-to-project');
  expect(openProjects).toHaveBeenCalledWith({ addUrl: AUDITED.url });
  await key(rows()[0]!, 'Enter');
  expect(fakes.navigate).toHaveBeenLastCalledWith(AUDITED.url);
  expect(onClose).toHaveBeenCalledOnce();
});

test('history-esc-hides-the-ways-to-clear-first', async () => {
  await render();
  await click('history-clear-open');
  expect($('history-clear-range')).not.toBeNull();
  // From the search box, not from in the options: they go, and focus is back on their button.
  await key($('history-search')!, 'Escape');
  expect($('history-clear-range')).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  expect(document.activeElement).toBe($('history-clear-open'));
  await key($('history-clear-open')!, 'Escape');
  expect(onClose).toHaveBeenCalledOnce();
});

test('history-details-say-what-is-known', async () => {
  // A count main did not give is not none.
  expect([historyVersionsLabel(undefined, undefined), historyVersionsLabel(0, 0)]).toEqual([HISTORY_VIEW_TEXT.versionsNotKnown, HISTORY_VIEW_TEXT.noVersions]);
  // No project, then a read that failed: never the one for the other.
  fakes.projectsForPage.mockResolvedValueOnce({ projects: [] }).mockResolvedValueOnce(null);
  await render();
  expect($('history-details-project')!.textContent).toBe(HISTORY_VIEW_TEXT.noProject);
  await act(async () => rows()[1]!.click());
  expect($('history-details-project')!.textContent).toBe(HISTORY_VIEW_TEXT.projectFailed);
  // A slow answer for another visit never lands on the chosen one.
  let answer!: (value: unknown) => void;
  fakes.projectsForPage.mockReturnValueOnce(new Promise((resolve) => (answer = resolve))).mockResolvedValueOnce({ projects: [] });
  await act(async () => rows()[2]!.click());
  expect($('history-details-project')!.textContent).toBe('');
  await act(async () => rows()[0]!.click());
  await act(async () => answer({ projects: [project('9')] }));
  expect($('history-details-project')!.textContent).toBe(HISTORY_VIEW_TEXT.noProject);
});

test('history-delete-chooses-the-next', async () => {
  await render();
  // A delete main refused keeps the visit.
  fakes.removeVisit.mockResolvedValueOnce(false);
  await act(async () => rows()[1]!.click());
  await click('history-delete');
  expect(chosen()).toEqual([CLEAN.url]);
  expect(rows()).toHaveLength(3);
  await click('history-delete');
  expect(fakes.removeVisit).toHaveBeenCalledWith(CLEAN.url);
  expect(chosen()).toEqual([PLAIN.url]);
  expect(document.activeElement).toBe(rows()[1]);
  // The last one gone: the one before it; with none left, the search.
  await click('history-delete');
  expect(chosen()).toEqual([AUDITED.url]);
  await click('history-delete');
  expect(rows()).toEqual([]);
  expect($('history-details')).toBeNull();
  expect(document.activeElement).toBe($('history-search'));
});

test('history-clear-is-one-button', async () => {
  await render();
  expect($('history-clear-all')).toBeNull();
  await click('history-clear-open');
  expect($('history-clear-open')!.getAttribute('aria-expanded')).toBe('true');
  // Cancelled in main: nothing is listed again. Esc hides the controls, not the sheet.
  await click('history-clear-range-run');
  expect(fakes.clearHistoryRange).toHaveBeenCalledWith('hour');
  expect(fakes.historyList).toHaveBeenCalledTimes(1);
  await key($('history-clear-range')!, 'Escape');
  expect($('history-clear-all')).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  expect(document.activeElement).toBe($('history-clear-open'));
  await click('history-clear-open');
  fakes.historyList.mockResolvedValue({ visits: [], next: null });
  await click('history-clear-all');
  expect(fakes.historyList).toHaveBeenCalledTimes(2);
  expect(rows()).toEqual([]);
});

test('history-project-filter-by-count', async () => {
  await render();
  // A few projects: chips, the pressed one filters.
  const chips = () => [...$('history-project')!.querySelectorAll('button')];
  expect(chips().map((chip) => [chip.textContent, chip.getAttribute('aria-pressed')])).toEqual([
    [HISTORY_ALL_PAGES_LABEL, 'true'],
    ['Project 1', 'false'],
  ]);
  fakes.historyList.mockResolvedValue({ visits: [], next: null });
  await act(async () => chips()[1]!.click());
  await act(async () => {});
  expect(fakes.historyList).toHaveBeenLastCalledWith('', null, '1');
  expect($('history-empty')!.textContent).toBe(HISTORY_NO_MATCHES);
  // More of them: a select.
  await act(async () => root.unmount());
  root = createRoot(host);
  fakes.listProjects.mockResolvedValue({ projects: Array.from({ length: HISTORY_PROJECT_CHIPS_MAX + 1 }, (_, index) => project(String(index))) });
  await render();
  expect($('history-project')!.tagName).toBe('SELECT');
});

test('history-unread-is-not-empty', async () => {
  // The store could not be read: never "No history yet", and never an unfiltered look for a filter that is missing.
  fakes.historyList.mockResolvedValue({ visits: [], next: null, unread: true });
  fakes.listProjects.mockResolvedValue(null);
  await render();
  expect($('history-empty')!.textContent).toBe(HISTORY_VIEW_TEXT.unread);
  expect($('history-project-unread')!.textContent).toBe(HISTORY_VIEW_TEXT.projectFailed);
  // A next page that fails keeps the visits shown and the way to ask again, without losing focus.
  await act(async () => root.unmount());
  root = createRoot(host);
  fakes.listProjects.mockResolvedValue({ projects: [project('1')] });
  const next = { lastVisitAt: 1, url: CLEAN.url };
  let answer!: (value: unknown) => void;
  fakes.historyList.mockResolvedValueOnce({ visits: [AUDITED, CLEAN], next }).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  await render();
  $('history-more')!.focus();
  await click('history-more');
  expect($('history-more')!.getAttribute('aria-disabled')).toBe('true');
  expect($<HTMLButtonElement>('history-more')!.disabled).toBe(false);
  await act(async () => answer({ visits: [], next: null, unread: true }));
  expect(rows()).toHaveLength(2);
  expect($('history-more-unread')!.textContent).toBe(HISTORY_VIEW_TEXT.moreUnread);
  expect(document.activeElement).toBe($('history-more'));
  // The last page: "Show more" goes, and focus stays in the sheet.
  fakes.historyList.mockResolvedValueOnce({ visits: [PLAIN], next: null });
  await click('history-more');
  expect(rows()).toHaveLength(3);
  expect([$('history-more'), $('history-more-unread')]).toEqual([null, null]);
  expect($('history-view')!.contains(document.activeElement)).toBe(true);
});

// spec: specs/browser-polish.feature.md — History view: empty is said only once the last page was read
test('history-is-empty-only-at-its-end', async () => {
  const next = { lastVisitAt: 1, url: CLEAN.url };
  let answer!: (value: unknown) => void;
  const held = () => fakes.historyList.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  // Every visit listed is deleted while more remain: the next page is read by itself.
  fakes.historyList.mockResolvedValueOnce({ visits: [AUDITED, CLEAN], next });
  await render();
  held();
  await click('history-delete');
  expect(fakes.historyList).toHaveBeenCalledTimes(1);
  await click('history-delete');
  expect(fakes.historyList).toHaveBeenLastCalledWith('', next, undefined);
  expect($('history-empty')).toBeNull();
  await act(async () => answer({ visits: [PLAIN], next: null }));
  expect(rows().map((entry) => entry.dataset['url'])).toEqual([PLAIN.url]);
  // The last one: now it is empty, and says so.
  await click('history-delete');
  expect($('history-empty')).not.toBeNull();
  expect(fakes.historyList).toHaveBeenCalledTimes(2);

  // A search whose first page holds only rows that were skipped.
  vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  const typed = $<HTMLInputElement>('history-search')!;
  fakes.historyList.mockResolvedValueOnce({ visits: [], next });
  held();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(typed, 'page');
    typed.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => void (await vi.runOnlyPendingTimersAsync()));
  expect(fakes.historyList).toHaveBeenLastCalledWith('page', next, undefined);
  expect($('history-empty')).toBeNull();
  // It can't be read: that is said, and it is not asked for again and again.
  await act(async () => answer({ visits: [], next: null, unread: true }));
  expect(fakes.historyList).toHaveBeenCalledTimes(4);
  expect(host.textContent).not.toContain(HISTORY_NO_MATCHES);
  expect($('history-more-unread')!.textContent).toBe(HISTORY_VIEW_TEXT.moreUnread);
  fakes.historyList.mockResolvedValueOnce({ visits: [], next: null });
  await click('history-more');
  expect($('history-empty')!.textContent).toBe(HISTORY_NO_MATCHES);
});

test('history-late-delete-keeps-the-choice', async () => {
  await render();
  let answer!: (value: boolean) => void;
  fakes.removeVisit.mockReturnValueOnce(new Promise<boolean>((resolve) => (answer = resolve)));
  await click('history-delete');
  expect(fakes.removeVisit).toHaveBeenCalledWith(AUDITED.url);
  // Another visit is chosen, and the search has focus, before main answers.
  await act(async () => rows()[2]!.click());
  $('history-search')!.focus();
  await act(async () => answer(true));
  expect(rows()).toHaveLength(2);
  expect(chosen()).toEqual([PLAIN.url]);
  expect(document.activeElement).toBe($('history-search'));
});

test('history-late-answers-leave-focus', async () => {
  await render();
  const late = () => {
    let answer!: (value: boolean) => void;
    return { promise: new Promise<boolean>((resolve) => (answer = resolve)), answer: (value: boolean) => act(async () => answer(value)) };
  };
  // Deleted while the search is typed in: the next visit is chosen, and the search keeps the focus.
  const deleted = late();
  fakes.removeVisit.mockReturnValueOnce(deleted.promise);
  $('history-delete')!.focus();
  await click('history-delete');
  $('history-search')!.focus();
  await deleted.answer(true);
  expect(chosen()).toEqual([CLEAN.url]);
  expect(document.activeElement).toBe($('history-search'));

  // Cleared after the ways to clear were hidden and shown again: those stay, and focus where it is.
  const cleared = late();
  fakes.clearHistory.mockReturnValueOnce(cleared.promise);
  await click('history-clear-open');
  await click('history-clear-all');
  await click('history-clear-open');
  await click('history-clear-open');
  $('history-search')!.focus();
  await cleared.answer(true);
  expect($('history-clear-all')).not.toBeNull();
  expect(document.activeElement).toBe($('history-search'));
  // Still open, focus elsewhere: hidden, and focus stays; focus still on it: back to what opened them.
  for (const [at, to] of [['history-search', 'history-search'], ['history-clear-all', 'history-clear-open']] as const) {
    if ($('history-clear-all') === null) await click('history-clear-open');
    const again = late();
    fakes.clearHistory.mockReturnValueOnce(again.promise);
    $('history-clear-all')!.focus();
    await click('history-clear-all');
    $(at)!.focus();
    await again.answer(true);
    expect($('history-clear-all')).toBeNull();
    expect(document.activeElement).toBe($(to));
  }
});

test('history-press-keeps-its-visit', async () => {
  const ACTIONS = ['history-new-tab', 'history-open', 'history-add-to-project', 'history-delete'];
  const acted = () => [fakes.openBackgroundTab, fakes.navigate, openProjects, fakes.removeVisit].map((fake) => fake.mock.calls.length);
  const waiting = () => ACTIONS.map((id) => $(id)!.getAttribute('aria-disabled'));
  await render();
  // Another visit: other buttons, so a press begun on one of these ends on none.
  const pressed = ACTIONS.map((id) => $(id)!);
  await act(async () => rows()[1]!.click());
  ACTIONS.forEach((id, index) => expect($(id)).not.toBe(pressed[index]));
  await act(async () => rows()[0]!.click());
  expect(waiting()).toEqual([null, null, null, null]);

  // Another project's visits are being read: these are not of the filter shown.
  let answer!: (value: unknown) => void;
  const late = () => fakes.historyList.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  late();
  const before = $('history-delete')!;
  await act(async () => $('history-project')!.querySelectorAll('button')[1]!.click());
  const nothing = async () => {
    expect(waiting()).toEqual(['true', 'true', 'true', 'true']);
    for (const id of ACTIONS) await click(id);
    await key(rows()[0]!, 'Enter');
    await key(rows()[0]!, 'Enter', { ctrlKey: true });
    await act(async () => void rows()[0]!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    await act(async () => void rows()[1]!.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true })));
    expect(acted()).toEqual([0, 0, 0, 0]);
    expect(onClose).not.toHaveBeenCalled();
  };
  await nothing();
  await act(async () => answer({ visits: [PLAIN], next: null }));
  expect(chosen()).toEqual([PLAIN.url]);
  expect(waiting()).toEqual([null, null, null, null]);
  // The press released on what took its place.
  expect($('history-delete')).not.toBe(before);
  await act(async () => before.click());
  expect(acted()).toEqual([0, 0, 0, 0]);

  // Typed: from the first letter, before the search runs, until its visits are listed.
  late();
  fakes.historyList.mockClear();
  await act(async () => $('history-project')!.querySelectorAll('button')[0]!.click());
  await act(async () => answer({ visits: [AUDITED, CLEAN], next: null }));
  late();
  await act(async () => {
    const search = $<HTMLInputElement>('history-search')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'b');
    search.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await nothing();
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 200)));
  expect(fakes.historyList).toHaveBeenLastCalledWith('b', null, undefined);
  await nothing();
  await act(async () => answer({ visits: [CLEAN], next: null }));
  await click('history-delete');
  expect(fakes.removeVisit.mock.calls).toEqual([[CLEAN.url]]);
});

test('history-says-when-projects-are-cut', async () => {
  await render();
  expect([$('history-projects-cut'), $('history-details-projects-cut')]).toEqual([null, null]);
  await act(async () => root.unmount());
  root = createRoot(host);
  fakes.listProjects.mockResolvedValue({ projects: [project('1')], truncated: true });
  fakes.projectsForPage.mockResolvedValue({ projects: [project('1')], truncated: true });
  await render();
  expect($('history-projects-cut')!.textContent).toBe(PROJECTS_UNREAD_TEXT.cut);
  expect($('history-details-projects-cut')!.textContent).toContain(PROJECTS_UNREAD_TEXT.cut);
  expect($('history-details-project')!.textContent).toContain('Project 1');
});

test('history-hides-nothing-when-narrow', () => {
  expect(readFileSync(path.resolve(__dirname, '../history.css'), 'utf8')).not.toMatch(/display:\s*none/);
});

// specs/browser-polish.feature.md (Returning to History search)
test('history-search-to-visit', async () => {
  await render();
  const search = $('history-search')!;
  for (const modifier of [{ altKey: true }, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { isComposing: true }]) {
    await key(search, 'ArrowDown', modifier);
    expect(document.activeElement).toBe(search);
  }
  await key(search, 'ArrowDown');
  expect(document.activeElement).toBe(rows()[0]);
  await key(rows()[0]!, 'ArrowUp');
  expect(document.activeElement).toBe(search);
  await act(async () => rows()[1]!.click());
  search.focus();
  await key(search, 'ArrowDown');
  expect(document.activeElement).toBe(rows()[1]);
  expect(fakes.navigate).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  // While the new query settles, the previous rows must not capture focus.
  search.focus();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'other');
    search.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await key(search, 'ArrowDown');
  expect(document.activeElement).toBe(search);
});

test('history-empty-recovery', async () => {
  fakes.historyList.mockResolvedValueOnce({ visits: [], next: null, unread: true }).mockResolvedValueOnce({ visits: [], next: null });
  await render();
  expect($('history-reset')).toBeNull();
  expect($('history-retry')?.textContent).toBe('Try again');
  await click('history-retry');
  expect(document.activeElement).toBe($('history-search'));
  expect($('history-retry')).toBeNull();
  expect($('history-reset')).toBeNull();
  expect(fakes.historyList).toHaveBeenCalledTimes(2);
  expect(fakes.clearHistory).not.toHaveBeenCalled();
});
