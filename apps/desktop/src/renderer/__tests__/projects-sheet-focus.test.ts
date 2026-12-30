// @vitest-environment jsdom
// Spec: specs/projects.spec.ts (PROJECT_OVERVIEW_TEXT, PROJECTS_UNREAD_TEXT), specs/retention.spec.ts
// Acceptance: specs/projects.feature.md (The sheet: Focus stays in the sheet, What was not read is said,
// Late answers, Esc closes one thing at a time, The project shown is the one chosen): projects-focus-stays-in-the-sheet,
// projects-unread-is-not-none, projects-late-answers, projects-esc-closes-one-thing, projects-esc-layers, projects-shows-the-chosen-project,
// projects-saved-is-saved, projects-writes-outlive-the-view, projects-answers-change-the-latest, projects-a-press-keeps-its-target; specs/retention.feature.md (The project view)
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { DATA_CHECK_TEXT } from '@app/specs/data-sources.spec';
import { UNFILED_PROJECT_ID, UNFILED_PROJECT_NAME } from '@app/specs/capture-db.spec';
import { FAVORITE_TEXT, PROJECTS_UNREAD_TEXT, PROJECT_SETTINGS_TEXT, type ProjectSummary } from '@app/specs/projects.spec';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const P1 = '01920000-0000-7000-8000-0000000000a1';
const P2 = '01920000-0000-7000-8000-0000000000a2';

const fakes = vi.hoisted(() => ({
  list: vi.fn(), get: vi.fn(), runState: vi.fn(), create: vi.fn(), rename: vi.fn(), addPage: vi.fn(), removePage: vi.fn(), remove: vi.fn(), startRun: vi.fn(), addCurrentPage: vi.fn(), addSearch: vi.fn(),
  retentionPreview: vi.fn(), usage: vi.fn(), purgeLog: vi.fn(), setRetention: vi.fn(), purgeNow: vi.fn(), compact: vi.fn(),
  setSite: vi.fn(), addCompetitor: vi.fn(), removeCompetitor: vi.fn(), setTags: vi.fn(), addSearches: vi.fn(), setFavorite: vi.fn(),
  table: vi.fn(), copyCsv: vi.fn(), checkPlan: vi.fn(), checkProjectSearches: vi.fn(), setRenderProfile: vi.fn(), setCadence: vi.fn(),
}));
// The cadence row is behind the legal gate L1: shown only where a test asks for it.
const gate = vi.hoisted(() => ({ cadence: false }));
vi.mock('../projects-view', async (importOriginal) => ({ ...(await importOriginal<typeof import('../projects-view')>()), rankCheckShown: () => gate.cadence }));
vi.mock('../ipc', () => {
  const { setSite, addCompetitor, removeCompetitor, setTags, addSearches, setFavorite, setCadence, table, copyCsv, checkPlan, checkProjectSearches, list, get, runState, retentionPreview, usage, purgeLog, ...mutations } = fakes;
  const query = (fake: unknown) => ({ query: fake });
  return {
    rankingsActions: { table, copyCsv },
    projectsActions: { setSite, addCompetitor, removeCompetitor, setTags, addSearches, setFavorite, setCadence },
    actions: { focusPage: vi.fn(async () => true), navigate: vi.fn(async () => true) },
    ipc: {
      dataSources: { checkPlan: query(checkPlan), checkProjectSearches: { mutate: checkProjectSearches }, serpProvider: query(vi.fn(async () => null)) },
      projects: {
        list: query(list), get: query(get), runState: query(runState), retentionPreview: query(retentionPreview), usage: query(usage), purgeLog: query(purgeLog),
        cancelRun: { mutate: vi.fn(async () => true) },
        ...Object.fromEntries(Object.entries(mutations).map(([name, fake]) => [name, { mutate: fake }])),
      },
    },
  };
});

const { UNSAVED_POLICY_PREVIEW } = await import('../projects-view');
const { Projects } = await import('../components/changes/Projects');
const { lastOpenedProject, openProjects, setLastOpenedProject } = await import('../components/changes/projects-sheet');

let host: HTMLDivElement;
let root: Root;
const onClose = vi.fn();
const flush = async () => {
  for (let i = 0; i < 4; i += 1) await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
};
const $ = <T extends Element = HTMLElement>(testId: string) => host.querySelector<T>(`[data-testid="${testId}"]`);
const all = (testId: string) => [...host.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`)];
const status = () => $('projects-status')!.textContent;
const type = (testId: string, value: string) =>
  act(async () => {
    const element = $<HTMLInputElement>(testId)!;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element) as object, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
/** Presses `element` as the keyboard does: it has the focus. */
const press = async (element: HTMLElement) => {
  await act(async () => element.focus());
  await act(async () => element.click());
  await flush();
};
/** Where focus is: a control of the sheet that can keep it. */
const focused = () => {
  const element = document.activeElement as HTMLButtonElement;
  expect($('projects-view')!.contains(element), `focus is on <${element.tagName.toLowerCase()}>`).toBe(true);
  expect(element.disabled ?? false).toBe(false);
  return element.dataset['testid'];
};
/** What a test left unanswered: main always answers, and a write under way outlives its sheet. */
const unanswered: ((value: never) => void)[] = [];
function deferred<T>() {
  let resolve!: (value: T) => void;
  unanswered.push((value) => resolve(value));
  return { promise: new Promise<T>((r) => (resolve = r)), resolve: (value: T) => resolve(value) };
}

const summary = (more: Partial<ProjectSummary> = {}): ProjectSummary => ({ id: P1, name: 'Shop', unfiled: false, renderProfile: null, retention: { mode: 'versions', value: 5 }, favorite: false, site: null, createdAt: 1, lastCapturedAt: null, cadence: 'off', autoCapture: false, due: false, pageCount: 0, searchCount: 0, ...more });
const page = (id: string) => ({ id, url: `https://example.com/${id}`, tags: [], lastCapturedAt: null, changeCount: null, versionCount: 0 });
const PLAN = { status: 'ok', policy: { mode: 'versions', value: 5 }, counts: { captures: 2, versions: 2, diffs: 1, screenshots: 0, readings: 0 }, bytes: 10 };

/** What main holds: every read answers it, and a change in a test changes it. */
let stored: { projects: ProjectSummary[]; pages: ReturnType<typeof page>[]; competitors: { id: string; domain: string }[] };
async function openSheet(view: 'overview' | 'settings' | 'rankings' = 'overview', projectId = P1) {
  openProjects({ projectId, view });
  await act(async () => root.render(createElement(Projects, { tab: undefined, onClose })));
  // Rankings and Compare load on demand, which one flush can miss on a slow machine.
  await act(async () => void (await import('../components/changes/project-reports')));
  await flush();
}

beforeEach(() => {
  for (const fake of [...Object.values(fakes), onClose]) fake.mockReset();
  gate.cadence = false;
  stored = { projects: [summary(), summary({ id: P2, name: 'Blog' })], pages: [], competitors: [] };
  fakes.list.mockImplementation(async () => ({ projects: [...stored.projects] }));
  fakes.get.mockImplementation(async ({ projectId }: { projectId: string }) => {
    const project = stored.projects.find((entry) => entry.id === projectId);
    return project ? { project, pages: [...stored.pages], queries: [], competitors: [...stored.competitors] } : null;
  });
  fakes.runState.mockReturnValue(new Promise(() => undefined));
  // Main previews the policy it holds.
  fakes.retentionPreview.mockImplementation(async () => ({ ...PLAN, policy: stored.projects.find((project) => project.id === P1)?.retention ?? PLAN.policy }));
  fakes.usage.mockResolvedValue(null);
  fakes.purgeLog.mockResolvedValue({ entries: [] });
  fakes.table.mockResolvedValue({ status: 'ok', rows: [], truncated: false, retention: { mode: 'forever', value: null }, site: null, competitors: [], tags: [] });
  fakes.checkPlan.mockResolvedValue({ status: 'ready', provider: 'serpapi', requests: 2 });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  act(() => root.unmount());
  for (const answer of unanswered.splice(0)) answer(null as never);
  await flush();
  host.remove();
});

// specs/desktop-performance.feature.md — projects-first-read-fails
test('projects-first-read-fails', async () => {
  setLastOpenedProject(undefined);
  stored.projects.unshift(summary({ id: UNFILED_PROJECT_ID, name: UNFILED_PROJECT_NAME, unfiled: true }));
  fakes.list.mockRejectedValueOnce(new Error('Unreadable list'));
  fakes.get.mockRejectedValueOnce(new Error('Unreadable project'));
  openProjects();
  await act(async () => root.render(createElement(Projects, { tab: undefined, onClose })));
  await flush();
  expect($('projects-list-unread')!.textContent).toBe(PROJECTS_UNREAD_TEXT.list);
  expect(lastOpenedProject()).toBeUndefined();
  await act(async () => root.render(null));
  openProjects();
  await act(async () => root.render(createElement(Projects, { tab: undefined, onClose })));
  await flush();
  expect($('projects-list-toggle')!.getAttribute('aria-expanded')).toBe('true');
  expect($('projects-detail')!.dataset.project).toBe(UNFILED_PROJECT_ID);
  expect(lastOpenedProject()).toBe(UNFILED_PROJECT_ID);
});

// specs/desktop-performance.feature.md — projects-read-unfiled-with-list
describe('projects-read-unfiled-with-list', () => {
  test('the first detail read starts before the list answers and respects a newer request', async () => {
    const unfiled = summary({ id: UNFILED_PROJECT_ID, name: UNFILED_PROJECT_NAME, unfiled: true });
    const list = deferred<{ projects: ProjectSummary[] }>();
    const first = deferred<{ project: ProjectSummary; pages: []; queries: []; competitors: [] }>();
    fakes.list.mockReturnValueOnce(list.promise);
    fakes.get.mockReturnValueOnce(first.promise);
    setLastOpenedProject(undefined);
    openProjects();
    await act(async () => root.render(createElement(Projects, { tab: undefined, onClose })));
    expect(fakes.list).toHaveBeenCalledTimes(1);
    expect(fakes.get).toHaveBeenCalledExactlyOnceWith({ projectId: UNFILED_PROJECT_ID });
    expect($('projects-list-toggle')!.getAttribute('aria-expanded')).toBe('true');
    await act(async () => openProjects({ projectId: P2, view: 'settings' }));
    await flush();
    await act(async () => $('projects-view-settings')!.focus());
    await act(async () => {
      list.resolve({ projects: [unfiled, ...stored.projects] });
      first.resolve({ project: unfiled, pages: [], queries: [], competitors: [] });
    });
    await flush();
    expect(fakes.get).toHaveBeenCalledTimes(2);
    expect($('projects-detail')!.dataset.project).toBe(P2);
    expect($('projects-detail')!.dataset.view).toBe('settings');
    expect(focused()).toBe('projects-view-settings');
  });

  test('a remembered project opens without a speculative Unfiled read', async () => {
    setLastOpenedProject(P1);
    openProjects();
    await act(async () => root.render(createElement(Projects, { tab: undefined, onClose })));
    await flush();
    expect(fakes.get).toHaveBeenCalledExactlyOnceWith({ projectId: P1 });
    expect($('projects-list-toggle')!.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('projects-focus-stays-in-the-sheet', () => {
  // specs/projects.feature.md — projects-compact-first-visit
  test('projects-compact-first-visit from Changes offers creation with Unfiled selected', async () => {
    stored.projects.unshift(summary({ id: UNFILED_PROJECT_ID, name: UNFILED_PROJECT_NAME, unfiled: true }));
    setLastOpenedProject(undefined);
    for (const expanded of ['true', 'false']) {
      openProjects({ projectId: UNFILED_PROJECT_ID });
      await act(async () => root.render(createElement(Projects, { tab: undefined, onClose })));
      await flush();
      expect($('projects-detail')!.dataset.project).toBe(UNFILED_PROJECT_ID);
      expect($('projects-list-toggle')!.getAttribute('aria-expanded')).toBe(expanded);
      await act(async () => root.render(null));
    }
  });

  // specs/projects.feature.md — projects-list-request-focus
  test('projects-list-request-focus on an already open sheet', async () => {
    await openSheet();
    const toggle = $('projects-list-toggle')!;
    const create = $('projects-create-name')!;
    // jsdom has no layout. With both columns visible the disclosure has no box.
    await act(async () => create.focus());
    await act(async () => openProjects({ projectId: P2 }));
    await flush();
    expect(document.activeElement).toBe(create);
    expect.soft(toggle.getAttribute('aria-expanded')).toBe('true');
    Object.defineProperty(toggle, 'getClientRects', { value: () => [new DOMRect()] });
    await type('projects-create-name', 'Winter guide');
    await act(async () => openProjects({ view: 'settings' }));
    await flush();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle);
    await press(toggle);
    expect($<HTMLInputElement>('projects-create-name')!.value).toBe('Winter guide');
    const settings = $('projects-view-settings')!;
    await act(async () => settings.focus());
    await act(async () => openProjects({ view: 'settings' }));
    await flush();
    expect(document.activeElement).toBe(settings);
    await act(async () => void settings.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    expect(onClose).toHaveBeenCalledOnce();
  });

  test('a removed page gives focus to the one in its place, then to the last, then to what is left', async () => {
    stored.pages = [page('a'), page('b'), page('c')];
    fakes.removePage.mockImplementation(async ({ pageId }: { pageId: string }) => {
      stored.pages = stored.pages.filter((entry) => entry.id !== pageId);
      return { status: 'ok' };
    });
    await openSheet();
    const urlOf = () => document.activeElement!.closest<HTMLElement>('[data-testid="projects-page"]')?.dataset['url'];
    await press(all('projects-page-remove')[1]!);
    expect([focused(), urlOf()]).toEqual(['projects-page-remove', 'https://example.com/c']);
    await press(all('projects-page-remove')[1]!);
    expect([focused(), urlOf()]).toEqual(['projects-page-remove', 'https://example.com/a']);
    await press(all('projects-page-remove')[0]!);
    focused();
    // Esc still closes the sheet.
    await act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    expect(onClose).toHaveBeenCalledOnce();
  });

  test('Capture now, Save tags and Bulk add while they work', async () => {
    stored.pages = [page('a')];
    await openSheet();
    // The run starts: Capture now waits, and says so without losing focus.
    const run = deferred<unknown>();
    fakes.runState.mockReturnValue(run.promise);
    fakes.startRun.mockResolvedValue({ status: 'started', runId: 'r' });
    act(() => root.unmount());
    root = createRoot(host);
    await openSheet();
    await press($('projects-capture')!);
    fakes.runState.mockReturnValue(new Promise(() => undefined));
    await act(async () => run.resolve({ version: 1, runId: 'r', projectId: P1, state: 'running', current: 1, total: 1, omitted: 0, screenshot: false, targets: [], blockedReason: null }));
    await flush();
    expect(focused()).toBe('projects-capture');
    expect($('projects-capture')!.getAttribute('aria-disabled')).toBe('true');
    await press($('projects-capture')!);
    expect(fakes.startRun).toHaveBeenCalledTimes(1);

    const tags = deferred<unknown>();
    fakes.setTags.mockReturnValue(tags.promise);
    await press($('projects-page-tags-edit')!);
    await type('projects-tags-input', 'one');
    await press($('projects-tags-save')!);
    expect(focused()).toBe('projects-tags-save');
    await act(async () => tags.resolve({ status: 'ok', tags: ['one'] }));
    await flush();
    expect(focused()).toBe('projects-page-tags-edit');

    await press($('projects-bulk-open')!);
    fakes.addSearches.mockReturnValue(deferred().promise);
    await act(async () => {
      const text = $<HTMLTextAreaElement>('projects-bulk-text')!;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(text, 'tea');
      text.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await press($('projects-bulk-submit')!);
    expect(focused()).toBe('projects-bulk-submit');
    // A locale that goes: the next one's Remove, or the first field left.
    await press($('projects-bulk-locale-add')!);
    await press(all('projects-bulk-locale-remove')[1]!);
    focused();
  });

  test('Settings: Save, Clear, Add and Remove', async () => {
    stored.competitors = [{ id: 'c1', domain: 'rival.com' }];
    fakes.setSite.mockImplementation(async (id: string, domain: string | null) => {
      const site = domain === null ? null : { domain, subdomains: true };
      stored.projects = stored.projects.map((project) => (project.id === id ? { ...project, site } : project));
      return { status: 'ok', site };
    });
    await openSheet('settings');
    await type('projects-site-input', 'shop.com');
    await press($('projects-site-save')!);
    expect(status()).toBe(PROJECT_SETTINGS_TEXT.siteSaved);
    expect(focused()).toBe('projects-site-save');
    await press($('projects-site-clear')!);
    expect($('projects-site-clear')).toBeNull();
    focused();
    // The only competitor goes, and its list with it.
    fakes.removeCompetitor.mockImplementation(async () => {
      stored.competitors = [];
      return { status: 'ok' };
    });
    await press($('projects-competitor-remove')!);
    expect(all('projects-competitor')).toHaveLength(0);
    expect(focused()).toBe('projects-competitor-input');
    const added = deferred<unknown>();
    fakes.addCompetitor.mockReturnValue(added.promise);
    await type('projects-competitor-input', 'other.com');
    await press($('projects-competitor-add')!);
    expect(focused()).toBe('projects-competitor-add');
  });

  test('What to keep: Save, Purge now and Compact', async () => {
    fakes.setRetention.mockImplementation(async ({ policy }: { policy: ProjectSummary['retention'] }) => {
      stored.projects = stored.projects.map((project) => ({ ...project, retention: policy }));
      return { status: 'ok' };
    });
    await openSheet('settings');
    await type('retention-value', '3');
    await press($('retention-save')!);
    expect(focused()).toBe('retention-save');
    expect($('retention-save')!.getAttribute('aria-disabled')).toBe('true');
    await press($('retention-open')!);
    fakes.purgeNow.mockImplementation(async () => {
      fakes.retentionPreview.mockResolvedValue({ ...PLAN, policy: { mode: 'versions', value: 3 }, counts: { captures: 0, versions: 0, diffs: 0, screenshots: 0, readings: 0 } });
      return { status: 'empty' };
    });
    await press($('retention-purge')!);
    expect(focused()).toBe('retention-purge');
    // Nothing left to purge: pressed again it asks nothing.
    await press($('retention-purge')!);
    expect(fakes.purgeNow).toHaveBeenCalledTimes(1);
    fakes.compact.mockReturnValue(deferred().promise);
    await press($('retention-compact')!);
    expect(focused()).toBe('retention-compact');
  });

  test('Rename and Delete project', async () => {
    fakes.rename.mockImplementation(async ({ projectId, name }: { projectId: string; name: string }) => {
      stored.projects = stored.projects.map((project) => (project.id === projectId ? { ...project, name } : project));
      return { status: 'ok' };
    });
    await openSheet('settings');
    const item = (id: string) => host.querySelector<HTMLElement>(`[data-testid="projects-item"][data-project="${id}"]`)!;
    await press(item(P1).querySelector('[data-testid="projects-rename"]')!);
    await type('projects-rename-input', 'Aardvark');
    await press($('projects-rename-save')!);
    // Sorted by name it moved: focus is on its own Rename.
    expect(focused()).toBe('projects-rename');
    expect(item(P1).contains(document.activeElement)).toBe(true);
    await press(item(P1).querySelector('[data-testid="projects-rename"]')!);
    await act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    await flush();
    expect(focused()).toBe('projects-rename');
    expect(onClose).not.toHaveBeenCalled();

    fakes.remove.mockImplementation(async () => {
      stored.projects = stored.projects.filter((project) => project.id !== P1);
      return { status: 'deleted', purged: null };
    });
    await press($('projects-delete')!);
    focused();
    expect($('projects-detail')!.dataset['project']).toBe(P2);
  });
});

describe('projects-unread-is-not-none', () => {
  test('a list or a project that was not read says so', async () => {
    fakes.list.mockResolvedValue({ projects: [], unread: true });
    fakes.get.mockResolvedValue(null);
    await openSheet();
    expect($('projects-list-unread')!.textContent).toBe(PROJECTS_UNREAD_TEXT.list);
    expect($('projects-detail-unread')!.textContent).toBe(PROJECTS_UNREAD_TEXT.project);
    expect(host.textContent).not.toContain(PROJECTS_UNREAD_TEXT.gone);
    // Read again after a change: what is shown stays, and says it may be old.
    fakes.create.mockResolvedValue({ status: 'refused', reason: 'store-failed' });
  });

  test('choosing the project whose read failed reads it again', async () => {
    fakes.get.mockResolvedValueOnce(null);
    await openSheet();
    expect($('projects-detail-unread')!.textContent).toBe(PROJECTS_UNREAD_TEXT.project);
    const open = () => host.querySelector<HTMLElement>(`[data-testid="projects-item"][data-project="${P1}"] [data-testid="projects-item-open"]`)!;
    await press(open());
    expect($('projects-detail-unread')).toBeNull();
    expect($('projects-overview')).not.toBeNull();
    // Read: choosing it again reads nothing.
    fakes.get.mockClear();
    await press(open());
    expect(fakes.get).not.toHaveBeenCalled();
  });

  test('a read that fails later keeps what is shown', async () => {
    stored.pages = [page('a')];
    await openSheet();
    fakes.removePage.mockResolvedValue({ status: 'refused', reason: 'store-failed' });
    fakes.list.mockRejectedValue(new Error('ipc'));
    fakes.get.mockResolvedValue(null);
    await press($('projects-page-remove')!);
    expect(all('projects-item')).toHaveLength(2);
    expect(all('projects-page')).toHaveLength(1);
    expect($('projects-list-unread')!.textContent).toBe(PROJECTS_UNREAD_TEXT.listOld);
    expect($('projects-detail-unread')!.textContent).toBe(PROJECTS_UNREAD_TEXT.projectOld);
  });

  test('a project the list does not have is gone', async () => {
    await openSheet('overview', '01920000-0000-7000-8000-0000000000ff');
    expect($('projects-detail-unread')!.textContent).toBe(PROJECTS_UNREAD_TEXT.gone);
  });

  test('a project a cut list does not have may still exist', async () => {
    fakes.list.mockImplementation(async () => ({ projects: [...stored.projects], truncated: true }));
    await openSheet('overview', '01920000-0000-7000-8000-0000000000ff');
    expect($('projects-detail-unread')!.textContent).toBe(PROJECTS_UNREAD_TEXT.project);
    expect($('projects-list-cut')!.textContent).toBe(PROJECTS_UNREAD_TEXT.cut);
  });

  test('the purge preview is of the saved policy, or being read', async () => {
    fakes.setRetention.mockImplementation(async ({ policy }: { policy: ProjectSummary['retention'] }) => {
      stored.projects = stored.projects.map((project) => ({ ...project, retention: policy }));
      return { status: 'ok' };
    });
    await openSheet('settings');
    await press($('retention-open')!);
    expect($('retention-preview')!.textContent).toContain('2 captures');
    fakes.retentionPreview.mockReturnValue(new Promise(() => undefined));
    await type('retention-value', '3');
    await press($('retention-save')!);
    expect($('retention-preview')!.textContent).toBe('Reading…');
    // The purge log main could not read is not an empty one.
    fakes.purgeLog.mockResolvedValue({ entries: [], unread: true });
    act(() => root.unmount());
    root = createRoot(host);
    fakes.retentionPreview.mockResolvedValue(PLAN);
    await openSheet('settings');
    await press($('retention-open')!);
    expect($('retention-log-empty')!.textContent).toBe('The purge log could not be read.');
  });
});

describe('projects-late-answers', () => {
  const choose = async (id: string) => {
    await act(async () => host.querySelector<HTMLElement>(`[data-testid="projects-item"][data-project="${id}"] [data-testid="projects-item-open"]`)!.click());
    await flush();
  };

  test('an outcome names its project once another is shown', async () => {
    const saved = deferred<unknown>();
    fakes.setSite.mockReturnValue(saved.promise);
    await openSheet('settings');
    await type('projects-site-input', 'shop.com');
    await press($('projects-site-save')!);
    await choose(P2);
    await act(async () => saved.resolve({ status: 'ok', site: { domain: 'shop.com', subdomains: true } }));
    await flush();
    expect(status()).toBe(`Shop: ${PROJECT_SETTINGS_TEXT.siteSaved}`);
    // A line about one project does not stay over another.
    await choose(P1);
    expect(status()).toBe('');
  });

  test('a project deleted late does not take the one shown with it', async () => {
    const deleted = deferred<unknown>();
    fakes.remove.mockReturnValue(deleted.promise);
    await openSheet('settings', P2);
    await press($('projects-delete')!);
    expect(fakes.remove).toHaveBeenCalledWith({ projectId: P2 });
    await choose(P1);
    stored.projects = stored.projects.filter((project) => project.id !== P2);
    fakes.get.mockClear();
    await act(async () => deleted.resolve({ status: 'deleted', purged: null }));
    await flush();
    expect($('projects-detail')!.dataset['project']).toBe(P1);
    expect(fakes.get.mock.calls.every(([input]) => (input as { projectId: string }).projectId === P1)).toBe(true);
    expect(status()).toContain('Blog: ');
  });

  test('what is typed meanwhile stays, and a new project does not take the view', async () => {
    await openSheet();
    const added = deferred<unknown>();
    fakes.addPage.mockReturnValue(added.promise);
    await press($('projects-page-open-form')!);
    await type('projects-page-url', 'https://example.com/one');
    await press($('projects-page-add')!);
    await type('projects-page-url', 'https://example.com/two');
    await act(async () => added.resolve({ status: 'added', page: { id: 'x', url: 'https://example.com/one' } }));
    await flush();
    expect($<HTMLInputElement>('projects-page-url')!.value).toBe('https://example.com/two');

    const created = deferred<unknown>();
    fakes.create.mockReturnValue(created.promise);
    await type('projects-create-name', 'New');
    await press($('projects-create')!);
    await choose(P2);
    await act(async () => created.resolve({ status: 'created', project: summary({ id: '01920000-0000-7000-8000-0000000000a3', name: 'New' }) }));
    await flush();
    expect($('projects-detail')!.dataset['project']).toBe(P2);
    expect(status()).toBe('Created New.');
  });
});

describe('projects-late-answers: the list and what is typed', () => {
  const item = (id: string) => host.querySelector<HTMLElement>(`[data-testid="projects-item"][data-project="${id}"]`)!;
  const control = (id: string, testId: string) => item(id).querySelector<HTMLElement>(`[data-testid="${testId}"]`)!;
  const answered = async (answer: { resolve: (value: unknown) => void }, value: unknown) => {
    await act(async () => answer.resolve(value));
    await flush();
  };
  /** The sheet reads its list and project again, as after any change (here a star). */
  const readAgain = async () => {
    fakes.setFavorite.mockResolvedValue({ status: 'ok' });
    await press(control(P1, 'projects-star'));
  };
  /** Chooses the second project and starts typing a page for it. */
  const typeInOther = async () => {
    await press(control(P2, 'projects-item-open'));
    await press($('projects-page-open-form')!);
    await type('projects-page-url', 'https://example.com/mine');
    expect(focused()).toBe('projects-page-url');
  };
  const stillTyping = () => {
    expect(focused()).toBe('projects-page-url');
    expect($<HTMLInputElement>('projects-page-url')!.value).toBe('https://example.com/mine');
    expect($('projects-detail')!.dataset['project']).toBe(P2);
  };

  test.each([
    ['projects-star', 'setFavorite', { status: 'ok' }, FAVORITE_TEXT.added],
    ['projects-star', 'setFavorite', null, 'Something went wrong. Try again.'],
    ['projects-rename-save', 'rename', { status: 'ok' }, 'Renamed.'],
    ['projects-rename-save', 'rename', null, 'Something went wrong. Try again.'],
    ['projects-add-here', 'addPage', { status: 'added', page: { id: 'x', url: 'https://example.com/here' } }, 'Page added.'],
    ['projects-add-here', 'addPage', null, 'Something went wrong. Try again.'],
  ] as const)('%s, %s answers %j after another project was chosen: focus stays, and the line names its project', async (button, fake, answer, said) => {
    const late = deferred<unknown>();
    fakes[fake].mockReturnValue(late.promise);
    await openSheet();
    if (button === 'projects-add-here') await act(async () => openProjects({ addUrl: 'https://example.com/here' }));
    if (button === 'projects-rename-save') await press(control(P1, 'projects-rename'));
    await press(control(P1, button));
    await typeInOther();
    await answered(late, answer);
    stillTyping();
    expect(status()).toBe(`Shop: ${said}`);
  });

  test('the same without choosing another project: focus moved, so it stays', async () => {
    await openSheet();
    await act(async () => openProjects({ addUrl: 'https://example.com/here' }));
    await press(control(P2, 'projects-item-open'));
    const late = deferred<unknown>();
    fakes.addPage.mockReturnValue(late.promise);
    await press(control(P1, 'projects-add-here'));
    await press($('projects-page-open-form')!);
    await type('projects-page-url', 'https://example.com/mine');
    await answered(late, { status: 'added', page: { id: 'x', url: 'https://example.com/here' } });
    stillTyping();
    expect(status()).toBe('Shop: Page added.');

    const created = deferred<unknown>();
    fakes.create.mockReturnValue(created.promise);
    await type('projects-create-name', 'New');
    await press($('projects-create')!);
    await act(async () => $('projects-page-url')!.focus());
    await answered(created, { status: 'created', project: summary({ id: '01920000-0000-7000-8000-0000000000a3', name: 'New' }) });
    stillTyping();
  });

  test('focus still there: Add here shows its project, a star keeps it wherever the list moves', async () => {
    fakes.addPage.mockResolvedValue({ status: 'added', page: { id: 'x', url: 'https://example.com/here' } });
    fakes.setFavorite.mockImplementation(async (id: string, favorite: boolean) => {
      stored.projects = stored.projects.map((project) => (project.id === id ? { ...project, favorite } : project));
      return { status: 'ok' };
    });
    await openSheet();
    await act(async () => openProjects({ addUrl: 'https://example.com/here' }));
    await press(control(P2, 'projects-add-here'));
    expect($('projects-detail')!.dataset['project']).toBe(P2);
    expect(status()).toBe('Page added.');
    const ids = () => all('projects-item').map((entry) => entry.dataset['project']);
    const before = ids();
    await press(control(before[1]!, 'projects-star'));
    expect(ids()).toEqual([...before].reverse());
    expect(document.activeElement).toBe(control(before[1]!, 'projects-star'));
  });

  test('an edit typed on, or closed and opened again, is not closed by the answer to the one before', async () => {
    stored.pages = [page('a')];
    await openSheet();
    const tags = deferred<unknown>();
    fakes.setTags.mockReturnValue(tags.promise);
    await press($('projects-page-tags-edit')!);
    await type('projects-tags-input', 'one');
    await press($('projects-tags-save')!);
    await press($('projects-tags-cancel')!);
    await press($('projects-page-tags-edit')!);
    await type('projects-tags-input', 'two');
    await answered(tags, { status: 'ok', tags: ['one'] });
    expect($<HTMLInputElement>('projects-tags-input')!.value).toBe('two');
    const again = deferred<unknown>();
    fakes.setTags.mockReturnValue(again.promise);
    await press($('projects-tags-save')!);
    await type('projects-tags-input', 'two, three');
    await answered(again, { status: 'ok', tags: ['two'] });
    expect($<HTMLInputElement>('projects-tags-input')!.value).toBe('two, three');

    const renamed = deferred<unknown>();
    fakes.rename.mockReturnValue(renamed.promise);
    await press(control(P1, 'projects-rename'));
    await type('projects-rename-input', 'Store');
    await press($('projects-rename-save')!);
    await type('projects-rename-input', 'Stores');
    stored.projects = stored.projects.map((project) => (project.id === P1 ? { ...project, name: 'Store' } : project));
    await answered(renamed, { status: 'ok' });
    expect($<HTMLInputElement>('projects-rename-input')!.value).toBe('Stores');
  });

  test('Settings: a site and a retention typed on stay, and focus with them', async () => {
    await openSheet('settings');
    const site = deferred<unknown>();
    fakes.setSite.mockReturnValue(site.promise);
    await type('projects-site-input', 'shop.com');
    await press($('projects-site-save')!);
    await act(async () => $('projects-site-input')!.focus());
    await type('projects-site-input', 'shop.org');
    stored.projects = stored.projects.map((project) => (project.id === P1 ? { ...project, site: { domain: 'shop.com', subdomains: true } } : project));
    await answered(site, { status: 'ok', site: { domain: 'shop.com', subdomains: true } });
    expect($<HTMLInputElement>('projects-site-input')!.value).toBe('shop.org');
    expect(focused()).toBe('projects-site-input');
    // Saved as main keeps it when nothing was typed since.
    fakes.setSite.mockImplementation(async () => {
      stored.projects = stored.projects.map((project) => (project.id === P1 ? { ...project, site: { domain: 'shop.org', subdomains: true } } : project));
      return { status: 'ok', site: { domain: 'shop.org', subdomains: true } };
    });
    await type('projects-site-input', 'https://shop.org/tea');
    await press($('projects-site-save')!);
    expect($<HTMLInputElement>('projects-site-input')!.value).toBe('shop.org');

    const kept = deferred<unknown>();
    fakes.setRetention.mockReturnValue(kept.promise);
    await type('retention-value', '3');
    await press($('retention-save')!);
    await type('retention-value', '34');
    stored.projects = stored.projects.map((project) => (project.id === P1 ? { ...project, retention: { mode: 'versions' as const, value: 3 } } : project));
    await answered(kept, { status: 'ok' });
    expect($<HTMLInputElement>('retention-value')!.value).toBe('34');
    expect($('retention-save')!.getAttribute('aria-disabled')).toBeNull();
  });

  // Edits are counted, not compared: what was typed meanwhile stays also when it is the value stored before.
  test('Settings: a site cleared, and a retention put back, before the answer stay through the refresh', async () => {
    await openSheet('settings');
    const site = deferred<unknown>();
    fakes.setSite.mockReturnValue(site.promise);
    await type('projects-site-input', 'shop.com');
    await press($('projects-site-save')!);
    await type('projects-site-input', '');
    stored.projects = stored.projects.map((project) => (project.id === P1 ? { ...project, site: { domain: 'shop.com', subdomains: true } } : project));
    await answered(site, { status: 'ok', site: { domain: 'shop.com', subdomains: true } });
    expect($<HTMLInputElement>('projects-site-input')!.value).toBe('');
    // A later refresh leaves it too; typed back to what is stored, it follows again.
    await readAgain();
    expect($<HTMLInputElement>('projects-site-input')!.value).toBe('');
    await type('projects-site-input', 'shop.com');
    stored.projects = stored.projects.map((project) => (project.id === P1 ? { ...project, site: { domain: 'elsewhere.com', subdomains: true } } : project));
    await readAgain();
    expect($<HTMLInputElement>('projects-site-input')!.value).toBe('elsewhere.com');

    // Five versions are stored: three saved, five typed before the answer.
    const kept = deferred<unknown>();
    fakes.setRetention.mockReturnValue(kept.promise);
    await type('retention-value', '3');
    await press($('retention-save')!);
    await type('retention-value', '5');
    stored.projects = stored.projects.map((project) => (project.id === P1 ? { ...project, retention: { mode: 'versions' as const, value: 3 } } : project));
    await answered(kept, { status: 'ok' });
    expect($<HTMLInputElement>('retention-value')!.value).toBe('5');
    expect($('retention-save')!.getAttribute('aria-disabled')).toBeNull();
  });

  test('typed again to the very text that was sent: it stays', async () => {
    stored.pages = [page('a')];
    await openSheet();
    /** Types `text`, sends it, types something else and `text` again, then main answers. */
    const retyped = async (field: string, send: string, fake: ReturnType<typeof vi.fn>, text: string, value: unknown) => {
      const late = deferred<unknown>();
      fake.mockReturnValue(late.promise);
      await type(field, text);
      await press($(send)!);
      await type(field, `${text}x`);
      await type(field, text);
      await answered(late, value);
      expect($<HTMLInputElement>(field)?.value, field).toBe(text);
    };
    await retyped('projects-create-name', 'projects-create', fakes.create, 'New', { status: 'created', project: summary({ id: P2, name: 'New' }) });
    await press(control(P1, 'projects-item-open'));
    await press(control(P1, 'projects-rename'));
    await retyped('projects-rename-input', 'projects-rename-save', fakes.rename, 'Store', { status: 'ok' });
    await press($('projects-page-tags-edit')!);
    await retyped('projects-tags-input', 'projects-tags-save', fakes.setTags, 'one', { status: 'ok', tags: ['one'] });
    await press($('projects-page-open-form')!);
    await retyped('projects-page-url', 'projects-page-add', fakes.addPage, 'https://example.com/one', { status: 'added', page: { id: 'x', url: 'https://example.com/one' } });
    await press($('projects-query-open-form')!);
    await retyped('projects-query-text', 'projects-query-add', fakes.addSearch, 'green tea', { status: 'added', query: { id: 'q' } });
    await press($('projects-bulk-open')!);
    await retyped('projects-bulk-text', 'projects-bulk-submit', fakes.addSearches, 'green tea', { status: 'done', lines: [{ query: 'green tea', outcome: 'added', added: 1 }] });
    await press($('projects-view-settings')!);
    await retyped('projects-competitor-input', 'projects-competitor-add', fakes.addCompetitor, 'rival.com', { status: 'added', competitor: { id: 'c', domain: 'rival.com' } });
  });

  test('a list read that a later one overtook changes nothing', async () => {
    await openSheet();
    const old = deferred<unknown>();
    fakes.list.mockReturnValueOnce(old.promise);
    const before = { projects: [...stored.projects] };
    await readAgain();
    stored.projects = stored.projects.filter((project) => project.id !== P2);
    await readAgain();
    expect(all('projects-item')).toHaveLength(1);
    await answered(old, before);
    expect(all('projects-item').map((entry) => entry.dataset['project'])).toEqual([P1]);
  });

  test('a check via the API that ends after the view was left and opened again: the table is read again', async () => {
    const checked = deferred<unknown>();
    fakes.checkProjectSearches.mockReturnValue(checked.promise);
    await openSheet('rankings');
    await press($('rankings-api-check')!);
    await press($('rankings-api-check-send')!);
    await press($('projects-view-overview')!);
    await press($('projects-view-rankings')!);
    fakes.table.mockClear();
    await answered(checked, { status: 'done', provider: 'serpapi', results: [{ queryId: 'q', result: 'stored' }] });
    expect(fakes.table).toHaveBeenCalled();
    expect(focused()).toBe('projects-view-rankings');
  });
});

describe('projects-esc-closes-one-thing', () => {
  const esc = async (on: HTMLElement) => {
    await act(async () => on.focus());
    await act(async () => void on.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    await flush();
  };

  test.each([
    ['projects-page-open-form', 'projects-page-url'],
    ['projects-query-open-form', 'projects-query-text'],
    ['projects-bulk-open', 'projects-bulk'],
  ])('%s: Esc from elsewhere in the sheet closes the form, then the sheet', async (opener, form) => {
    stored.pages = [page('a')];
    await openSheet();
    await press($(opener)!);
    expect($(form)).not.toBeNull();
    // Tabbed past the form, to Capture now.
    await esc($('projects-capture')!);
    expect($(form)).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(focused()).toBe(opener);
    await esc($(opener)!);
    expect(onClose).toHaveBeenCalledOnce();
  });

  test('a tag editor and a rename, the last opened first; the one holding focus before any other', async () => {
    stored.pages = [page('a')];
    await openSheet();
    await press($('projects-page-tags-edit')!);
    await press($('projects-page-open-form')!);
    // Focus in the tag editor: that one goes, and the form stays.
    await esc($('projects-tags-save')!);
    expect($('projects-tags-editor')).toBeNull();
    expect(focused()).toBe('projects-page-tags-edit');
    expect($('projects-page-url')).not.toBeNull();
    await press($('projects-page-tags-edit')!);
    await press(host.querySelector<HTMLElement>(`[data-testid="projects-item"][data-project="${P2}"] [data-testid="projects-rename"]`)!);
    // On Save, not in its field.
    await esc($('projects-rename-save')!);
    expect($('projects-rename-input')).toBeNull();
    expect(focused()).toBe('projects-rename');
    await esc($('projects-capture')!);
    expect($('projects-tags-editor')).toBeNull();
    expect(focused()).toBe('projects-page-tags-edit');
    await esc($('projects-capture')!);
    expect($('projects-page-url')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    // A form its button closed is no longer in the way.
    await press($('projects-page-open-form')!);
    await press($('projects-page-open-form')!);
    await esc($('projects-capture')!);
    expect(onClose).toHaveBeenCalledOnce();
  });
});

/** Every user of `useEscLayer`: how it opens, a control in it that takes focus, and what gets focus back. */
const LAYERS = [
  { name: 'Add page', file: 'changes/ProjectOverview.tsx', view: 'overview', opener: 'projects-page-open-form', inside: 'projects-page-add' },
  { name: 'Add search', file: 'changes/ProjectOverview.tsx', view: 'overview', opener: 'projects-query-open-form', inside: 'projects-query-add' },
  { name: 'Bulk add', file: 'changes/BulkAdd.tsx', view: 'overview', opener: 'projects-bulk-open', inside: 'projects-bulk-submit' },
  { name: 'Tags', file: 'changes/ProjectOverview.tsx', view: 'overview', opener: 'projects-page-tags-edit', inside: 'projects-tags-save' },
  { name: 'Rename', file: 'changes/Projects.tsx', view: 'overview', opener: 'projects-rename', inside: 'projects-rename-save' },
  { name: 'Export', file: 'changes/Rankings.tsx', view: 'rankings', opener: 'rankings-export', inside: 'rankings-copy-csv' },
  { name: 'Check via API', file: 'changes/Rankings.tsx', view: 'rankings', opener: 'rankings-api-check', inside: 'rankings-api-check-send' },
] as const;

describe('projects-esc-layers: the one holding focus closes first', () => {
  const esc = async (on: HTMLElement) => {
    await act(async () => on.focus());
    expect(document.activeElement).toBe(on);
    await act(async () => void on.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    await flush();
  };

  test.each(LAYERS)('$name', async ({ view, opener, inside }) => {
    stored.pages = [page('a')];
    await openSheet(view);
    await press($(opener)!);
    // The last project's Rename, opened after it (for Rename itself: the first one's was opened before).
    const later = all('projects-item').at(-1)!;
    await press(later.querySelector<HTMLElement>('[data-testid="projects-rename"]')!);
    const input = () => later.querySelector('[data-testid="projects-rename-input"]');
    expect(input()).not.toBeNull();
    await esc($(inside)!);
    if (opener !== 'projects-rename') expect($(inside)).toBeNull();
    expect(input()).not.toBeNull();
    expect(focused()).toBe(opener);
    // Focus in neither: the one still open goes, then the sheet.
    await esc($('projects-close')!);
    expect(input()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    await esc($('projects-close')!);
    expect(onClose).toHaveBeenCalledOnce();
  });

  test('every user of the hook is listed above, and none has an Esc handler of its own', () => {
    const root = path.resolve(__dirname, '../components');
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.tsx'));
    const users = files.flatMap((file) => [...readFileSync(path.join(root, file), 'utf8').matchAll(/\buseEscLayer\(/g)].map(() => file.replaceAll('\\', '/')));
    // The two add forms are one component.
    expect(users.sort()).toEqual(LAYERS.filter(({ name }) => name !== 'Add search').map(({ file }) => file as string).sort());
    // The sheet's own, in Projects.tsx, is the only one.
    for (const file of new Set(users)) expect(readFileSync(path.join(root, file), 'utf8').split("'Escape'").length - 1, file).toBe(file === 'changes/Projects.tsx' ? 1 : 0);
  });

  test('a check under way is not in the way of Esc', async () => {
    fakes.checkProjectSearches.mockReturnValue(deferred().promise);
    await openSheet('rankings');
    await press($('rankings-export')!);
    await press($('rankings-api-check')!);
    await press($('rankings-api-check-send')!);
    await esc($('rankings-api-check-send')!);
    expect($('rankings-api-check-confirm')).not.toBeNull();
    expect($('rankings-copy-csv')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    await esc($('rankings-api-check-send')!);
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('projects-shows-the-chosen-project', () => {
  const chooseItem = async (id: string) => {
    await press(host.querySelector<HTMLElement>(`[data-testid="projects-item"][data-project="${id}"] [data-testid="projects-item-open"]`)!);
  };

  test.each(['overview', 'settings'] as const)('%s: a project being read never shows the one before it', async (view) => {
    stored.pages = [page('a')];
    await openSheet(view);
    expect($('projects-detail')!.dataset['project']).toBe(P1);
    const late = deferred<unknown>();
    const answer = fakes.get.getMockImplementation()!;
    fakes.get.mockImplementation((input: { projectId: string }) => (input.projectId === P2 ? late.promise : answer(input)));
    await chooseItem(P2);
    // Nothing of the first project: no figure, and no control that would change it.
    expect($('projects-detail')).toBeNull();
    for (const control of ['projects-capture', 'projects-page-remove', 'retention-save', 'projects-delete']) expect($(control), control).toBeNull();
    expect($('projects-detail-reading')!.textContent).toBe(PROJECTS_UNREAD_TEXT.reading);
    expect(focused()).toBe('projects-item-open');
    await act(async () => late.resolve(await answer({ projectId: P2 })));
    await flush();
    expect($('projects-detail')!.dataset['project']).toBe(P2);
    expect($('projects-detail-reading')).toBeNull();
    // Read again (a change of its own): what it shows stays meanwhile.
    fakes.get.mockReturnValue(new Promise(() => undefined));
    fakes.create.mockResolvedValue({ status: 'refused', reason: 'store-failed' });
    fakes.rename.mockResolvedValue({ status: 'ok' });
    await press(host.querySelector<HTMLElement>(`[data-testid="projects-item"][data-project="${P2}"] [data-testid="projects-rename"]`)!);
    await press($('projects-rename-save')!);
    expect($('projects-detail')!.dataset['project']).toBe(P2);
  });

  test('a project that could not be read does not speak for the next one', async () => {
    fakes.get.mockResolvedValue(null);
    await openSheet();
    expect($('projects-detail-unread')!.textContent).toBe(PROJECTS_UNREAD_TEXT.project);
    fakes.get.mockReturnValue(new Promise(() => undefined));
    await chooseItem(P2);
    expect($('projects-detail-unread')).toBeNull();
    expect($('projects-detail-reading')).not.toBeNull();
  });
});

// From main's answer on, what it kept is the stored value: here no refresh ever arrives after it.
describe('projects-saved-is-saved', () => {
  const aria = (testId: string) => $(testId)!.getAttribute('aria-disabled');
  const mine = (testId: string) => host.querySelector<HTMLElement>(`[data-testid="projects-item"][data-project="${P1}"] [data-testid="${testId}"]`)!;
  const choose = async (testId: string, value: string) => {
    await act(async () => {
      const element = $<HTMLSelectElement>(testId)!;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(element, value);
      element.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush();
  };
  /** Opens the sheet; every read of the project and the list after that never answers (`fails`: could not be read). */
  const openOnce = async (view: 'overview' | 'settings', fails = false) => {
    await openSheet(view);
    fakes.get.mockImplementation(() => (fails ? Promise.resolve(null) : new Promise(() => undefined)));
    fakes.list.mockImplementation(() => (fails ? Promise.resolve({ projects: [], unread: true }) : new Promise(() => undefined)));
  };
  const site = (domain: string, subdomains = true) => ({ domain, subdomains });

  test.each([false, true])('a site saved, then its subdomains switched: the new site is written (the refresh fails: %s)', async (fails) => {
    stored.projects = [summary({ site: site('old.com') })];
    fakes.setSite.mockImplementation(async (_id: string, domain: string | null, subdomains: boolean) => ({ status: 'ok', site: domain === null ? null : site(domain, subdomains) }));
    await openOnce('settings', fails);
    await type('projects-site-input', 'new.com');
    await press($('projects-site-save')!);
    expect(status()).toBe(PROJECT_SETTINGS_TEXT.siteSaved);
    expect(aria('projects-site-save')).toBe('true');
    await press($('projects-site-subdomains')!);
    expect(fakes.setSite).toHaveBeenLastCalledWith(P1, 'new.com', false);
    expect($('projects-site-subdomains')!.getAttribute('aria-checked')).toBe('false');
    await press($('projects-site-subdomains')!);
    expect(fakes.setSite).toHaveBeenLastCalledWith(P1, 'new.com', true);
    // The site before is another one now: it can be saved, and Clear is there only while a site is kept.
    await type('projects-site-input', 'old.com');
    expect(aria('projects-site-save')).toBeNull();
    await press($('projects-site-clear')!);
    expect($('projects-site-clear')).toBeNull();
    fakes.setSite.mockClear();
    await press($('projects-site-subdomains')!);
    expect(fakes.setSite).not.toHaveBeenCalled();
  });

  test('a retention saved, then the one before typed: it is unsaved, and Purge now waits for a preview of the saved one', async () => {
    await openOnce('settings');
    await press($('retention-open')!);
    expect(aria('retention-purge')).toBeNull();
    const saved = deferred<unknown>();
    fakes.setRetention.mockReturnValue(saved.promise);
    await type('retention-value', '1');
    await press($('retention-save')!);
    // Which policy is stored is not known now: neither Save nor Purge now, also with the one before typed.
    await type('retention-value', '5');
    expect([aria('retention-save'), aria('retention-purge')]).toEqual(['true', 'true']);
    await act(async () => saved.resolve({ status: 'ok' }));
    await flush();
    expect([aria('retention-save'), aria('retention-purge')]).toEqual([null, 'true']);
    expect($('retention-preview')!.textContent).toBe(UNSAVED_POLICY_PREVIEW);
    await type('retention-value', '1');
    expect($('retention-preview')!.textContent).toBe('Reading…');
    expect([aria('retention-save'), aria('retention-purge')]).toEqual(['true', 'true']);
  });

  test('a preview of another policy than the saved one is never shown, whenever it arrives', async () => {
    const late = deferred<unknown>();
    fakes.setRetention.mockImplementation(async ({ policy }: { policy: ProjectSummary['retention'] }) => {
      stored.projects = stored.projects.map((project) => (project.id === P1 ? { ...project, retention: policy } : project));
      return { status: 'ok' };
    });
    await openSheet('settings');
    await press($('retention-open')!);
    // Made for Keep 5, it answers after Keep 1 was saved.
    fakes.retentionPreview.mockReturnValue(late.promise);
    await type('retention-value', '1');
    await press($('retention-save')!);
    await act(async () => late.resolve(PLAN));
    await flush();
    expect($('retention-preview')!.textContent).toBe('Reading…');
    expect(aria('retention-purge')).toBe('true');
    fakes.retentionPreview.mockResolvedValue({ ...PLAN, policy: { mode: 'versions', value: 1 }, counts: { ...PLAN.counts, captures: 9 } });
    fakes.setFavorite.mockResolvedValue({ status: 'ok' });
    await press(mine('projects-star'));
    expect($('retention-preview')!.textContent).toContain('9 captures');
    expect(aria('retention-purge')).toBeNull();
  });

  test('a save whose refresh fails: the figures are read again all the same', async () => {
    await openOnce('settings', true);
    await press($('retention-open')!);
    fakes.setRetention.mockResolvedValue({ status: 'ok' });
    fakes.retentionPreview.mockResolvedValue({ ...PLAN, policy: { mode: 'versions', value: 1 }, counts: { ...PLAN.counts, captures: 9 } });
    await type('retention-value', '1');
    await press($('retention-save')!);
    expect($('retention-preview')!.textContent).toContain('9 captures');
  });

  test('a cadence set and put back, a render profile, competitors', async () => {
    gate.cadence = true;
    fakes.setCadence.mockResolvedValue({ status: 'ok' });
    fakes.addCompetitor.mockResolvedValue({ status: 'added', competitor: { id: 'c1', domain: 'rival.com' } });
    fakes.removeCompetitor.mockResolvedValue({ status: 'ok' });
    fakes.setRenderProfile.mockResolvedValue({ status: 'ok' });
    await openOnce('settings');
    await choose('projects-cadence', 'weekly');
    expect($<HTMLSelectElement>('projects-cadence')!.value).toBe('weekly');
    await choose('projects-cadence', 'off');
    expect(fakes.setCadence.mock.calls.map((call) => call[1])).toEqual(['weekly', 'off']);
    await type('projects-competitor-input', 'rival.com');
    await press($('projects-competitor-add')!);
    expect(all('projects-competitor').map((entry) => entry.dataset['domain'])).toEqual(['rival.com']);
    await press($('projects-competitor-remove')!);
    expect(all('projects-competitor')).toEqual([]);
    await press($('projects-view-overview')!);
    const other = [...$<HTMLSelectElement>('projects-profile')!.options].at(-1)!.value;
    await choose('projects-profile', other);
    expect($<HTMLSelectElement>('projects-profile')!.value).toBe(other);
    await choose('projects-profile', 'default');
    expect(fakes.setRenderProfile).toHaveBeenLastCalledWith({ projectId: P1, profile: null });
    expect($<HTMLSelectElement>('projects-profile')!.value).toBe('default');
  });

  test("an entry's tags, a name and a star, in an editor opened again too", async () => {
    stored.pages = [page('a')];
    await openOnce('overview');
    fakes.setTags.mockResolvedValue({ status: 'ok', tags: ['tea'] });
    await press($('projects-page-tags-edit')!);
    await type('projects-tags-input', 'Tea');
    await press($('projects-tags-save')!);
    await press($('projects-page-tags-edit')!);
    expect($<HTMLInputElement>('projects-tags-input')!.value).toBe('tea');
    // Opened before the answer, and not edited: it shows what was kept.
    const tags = deferred<unknown>();
    fakes.setTags.mockReturnValue(tags.promise);
    await type('projects-tags-input', 'tea, cups');
    await press($('projects-tags-save')!);
    await press($('projects-tags-cancel')!);
    await press($('projects-page-tags-edit')!);
    expect($<HTMLInputElement>('projects-tags-input')!.value).toBe('tea');
    await act(async () => tags.resolve({ status: 'ok', tags: ['cups', 'tea'] }));
    await flush();
    expect($<HTMLInputElement>('projects-tags-input')!.value).toBe('cups, tea');

    const renamed = deferred<unknown>();
    fakes.rename.mockReturnValue(renamed.promise);
    await press(mine('projects-rename'));
    await type('projects-rename-input', ' Store ');
    await press($('projects-rename-save')!);
    await act(async () => void $('projects-rename-input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    await flush();
    await press(mine('projects-rename'));
    expect($<HTMLInputElement>('projects-rename-input')!.value).toBe('Shop');
    await act(async () => renamed.resolve({ status: 'ok' }));
    await flush();
    expect($<HTMLInputElement>('projects-rename-input')!.value).toBe('Store');
    expect($('projects-name')!.textContent).toBe('Store');

    fakes.setFavorite.mockResolvedValue({ status: 'ok' });
    await press(mine('projects-star'));
    await press(mine('projects-star'));
    expect(fakes.setFavorite.mock.calls.map((call) => call[1])).toEqual([true, false]);
  });

  test('a read of the project begun before the answer does not put the value before it back', async () => {
    stored.projects = [summary({ site: site('old.com') })];
    await openSheet('settings');
    const before = deferred<unknown>();
    fakes.get.mockReturnValueOnce(before.promise);
    fakes.setFavorite.mockResolvedValue({ status: 'ok' });
    await press(mine('projects-star'));
    fakes.setSite.mockResolvedValue({ status: 'ok', site: site('new.com') });
    fakes.get.mockReturnValue(new Promise(() => undefined));
    await type('projects-site-input', 'new.com');
    await press($('projects-site-save')!);
    await act(async () => before.resolve({ project: stored.projects[0]!, pages: [], queries: [], competitors: [] }));
    await flush();
    expect($<HTMLInputElement>('projects-site-input')!.value).toBe('new.com');
    await press($('projects-site-subdomains')!);
    expect(fakes.setSite).toHaveBeenLastCalledWith(P1, 'new.com', false);
  });
});

describe('projects-writes-outlive-the-view', () => {
  const aria = (...testIds: string[]) => testIds.map((testId) => $(testId)!.getAttribute('aria-disabled'));
  const item = (id: string, testId: string) => host.querySelector<HTMLElement>(`[data-testid="projects-item"][data-project="${id}"] [data-testid="${testId}"]`)!;
  type View = 'overview' | 'settings' | 'rankings';
  /** Leaves `view` of P1 and comes back to it. */
  const LEAVE: Record<string, (view: View) => Promise<void>> = {
    'another view': async (view) => {
      await press($(`projects-view-${view === 'overview' ? 'settings' : 'overview'}`)!);
      await press($(`projects-view-${view}`)!);
    },
    'another project': async () => {
      await press(item(P2, 'projects-item-open'));
      await press(item(P1, 'projects-item-open'));
    },
    'the sheet closed': async (view) => {
      await act(async () => root.render(null));
      await openSheet(view);
    },
  };
  const answer = async (written: { resolve: (value: unknown) => void }, value: unknown) => {
    await act(async () => written.resolve(value));
    await flush();
  };
  /** No refresh after the answer brings anything. */
  const noRefresh = () => {
    fakes.get.mockResolvedValue(null);
    fakes.list.mockResolvedValue({ projects: [], unread: true });
  };
  const site = (domain: string, subdomains = true) => ({ domain, subdomains });

  test.each(Object.keys(LEAVE))('a site being saved, left by %s: nothing writes the one before back', async (how) => {
    stored.projects = [summary({ site: site('old.com') }), stored.projects[1]!];
    await openSheet('settings');
    const written = deferred<unknown>();
    fakes.setSite.mockReturnValue(written.promise);
    await type('projects-site-input', 'new.com');
    await press($('projects-site-save')!);
    await LEAVE[how]!('settings');
    expect(aria('projects-site-save', 'projects-site-clear', 'projects-site-subdomains')).toEqual(['true', 'true', 'true']);
    await press($('projects-site-subdomains')!);
    await press($('projects-site-clear')!);
    expect(fakes.setSite).toHaveBeenCalledOnce();
    noRefresh();
    await answer(written, { status: 'ok', site: site('new.com') });
    expect($<HTMLInputElement>('projects-site-input')!.value).toBe('new.com');
    const off = deferred<unknown>();
    fakes.setSite.mockReturnValue(off.promise);
    await press($('projects-site-subdomains')!);
    expect(fakes.setSite).toHaveBeenLastCalledWith(P1, 'new.com', false);
    // Another project's site is another setting.
    await press(item(P2, 'projects-item-open'));
    await answer(off, { status: 'ok', site: site('new.com', false) });
  });

  test.each(Object.keys(LEAVE))('a retention being saved, left by %s: neither Save nor Purge now', async (how) => {
    await openSheet('settings');
    const written = deferred<unknown>();
    fakes.setRetention.mockReturnValue(written.promise);
    await type('retention-value', '1');
    await press($('retention-save')!);
    await LEAVE[how]!('settings');
    await press($('retention-open')!);
    expect($('retention-preview')!.textContent).toContain('2 captures');
    await type('retention-value', '3');
    expect(aria('retention-save', 'retention-purge')).toEqual(['true', 'true']);
    await type('retention-value', '5');
    expect(aria('retention-save', 'retention-purge')).toEqual(['true', 'true']);
    noRefresh();
    await answer(written, { status: 'ok' });
    // Keep 5, typed since, is not the stored one now.
    expect(aria('retention-save', 'retention-purge')).toEqual([null, 'true']);
    expect($('retention-preview')!.textContent).toBe(UNSAVED_POLICY_PREVIEW);
  });

  // Pressed again the moment the control is free: before React ran the effects of that render.
  const SAVED: readonly (readonly [string, View, keyof typeof fakes, string, () => Promise<void>, () => Promise<void>, unknown, unknown])[] = [
    ['a site', 'settings', 'setSite', 'projects-site-save', async () => (await type('projects-site-input', 'new.com'), press($('projects-site-save')!)), async () => undefined, { status: 'ok', site: site('new.com') }, [P1, 'new.com', true]],
    ['a retention', 'settings', 'setRetention', 'retention-save', async () => (await type('retention-value', '2'), press($('retention-save')!)), async () => undefined, { status: 'ok' }, [{ projectId: P1, policy: { mode: 'versions', value: 2 } }]],
    ['tags', 'overview', 'setTags', 'projects-tags-save', async () => (await press($('projects-page-tags-edit')!), await type('projects-tags-input', 'tea'), press($('projects-tags-save')!)), () => press($('projects-page-tags-edit')!), { status: 'ok', tags: ['tea'] }, [P1, 'page', 'a', ['tea']]],
    ['a name', 'overview', 'rename', 'projects-rename-save', async () => (await press(item(P1, 'projects-rename')), await type('projects-rename-input', 'Store'), press($('projects-rename-save')!)), () => press(item(P1, 'projects-rename')), { status: 'ok' }, [{ projectId: P1, name: 'Store' }]],
  ];
  test.each(SAVED)('%s: Save pressed as the answer arrives never writes the one before', async (_what, view, fake, button, start, reopen, kept, sent) => {
    stored.projects = [summary({ site: site('old.com') }), stored.projects[1]!];
    stored.pages = [page('a')];
    await openSheet(view);
    const written = deferred<unknown>();
    fakes[fake].mockReturnValue(written.promise);
    await start();
    await LEAVE['the sheet closed']!(view);
    await reopen();
    expect(aria(button)).toEqual(['true']);
    noRefresh();
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    env.IS_REACT_ACT_ENVIRONMENT = false;
    let pressed = false;
    const free = new MutationObserver(() => {
      if ($(button)?.getAttribute('aria-disabled') !== null) return;
      free.disconnect();
      pressed = true;
      $(button)!.click();
    });
    free.observe($(button)!, { attributes: true, attributeFilter: ['aria-disabled'] });
    written.resolve(kept);
    await new Promise((resolve) => setTimeout(resolve, 50));
    free.disconnect();
    env.IS_REACT_ACT_ENVIRONMENT = true;
    await flush();
    // Nothing to save now (a site, a retention), or saved again as it is.
    expect(fakes[fake].mock.calls, `${pressed} pressed`).toEqual(pressed ? [sent, sent] : [sent]);
    expect(pressed).toBe(view === 'overview');
  });

  test('a check via the API that fails after the sheet was closed: the sheet open now says so, by name over another project', async () => {
    for (const shown of [P1, P2]) {
      await openSheet('rankings');
      const written = deferred<unknown>();
      fakes.checkProjectSearches.mockReturnValue(written.promise);
      await press($('rankings-api-check')!);
      await press($('rankings-api-check-send')!);
      await act(async () => root.render(null));
      await openSheet('rankings', shown);
      await answer(written, null);
      expect(status()).toBe(`${shown === P1 ? '' : 'Shop: '}${DATA_CHECK_TEXT.failed}`);
      await act(async () => root.render(null));
    }
  });

  test('a write main refused frees its controls', async () => {
    await openSheet('settings');
    const written = deferred<unknown>();
    fakes.setRetention.mockReturnValue(written.promise);
    await type('retention-value', '1');
    await press($('retention-save')!);
    await LEAVE['the sheet closed']!('settings');
    await answer(written, null);
    await press($('retention-open')!);
    expect(aria('retention-save', 'retention-purge')).toEqual(['true', null]);
    await type('retention-value', '1');
    expect(aria('retention-save')).toEqual([null]);
  });

  const START: readonly (readonly [string, View, keyof typeof fakes, () => Promise<void>, () => Promise<string[]>])[] = [
    ['a purge', 'settings', 'purgeNow', async () => (await press($('retention-open')!), press($('retention-purge')!)), async () => (await press($('retention-open')!), ['retention-purge', 'retention-compact'])],
    ['a compact', 'settings', 'compact', async () => (await press($('retention-open')!), press($('retention-compact')!)), async () => (await press($('retention-open')!), ['retention-purge', 'retention-compact'])],
    ['a competitor added', 'settings', 'addCompetitor', async () => (await type('projects-competitor-input', 'rival.com'), press($('projects-competitor-add')!)), async () => ['projects-competitor-add']],
    ['a competitor removed', 'settings', 'removeCompetitor', () => press($('projects-competitor-remove')!), async () => ['projects-competitor-remove']],
    ['a project deleted', 'settings', 'remove', () => press($('projects-delete')!), async () => ['projects-delete']],
    ['tags', 'overview', 'setTags', async () => (await press($('projects-page-tags-edit')!), press($('projects-tags-save')!)), async () => (await press($('projects-page-tags-edit')!), ['projects-tags-save'])],
    ['searches added in bulk', 'overview', 'addSearches', async () => (await press($('projects-bulk-open')!), await type('projects-bulk-text', 'tea'), press($('projects-bulk-submit')!)), async () => (await press($('projects-bulk-open')!), ['projects-bulk-submit'])],
    ['a name', 'overview', 'rename', async () => (await press(item(P1, 'projects-rename')), press($('projects-rename-save')!)), async () => (await press(item(P1, 'projects-rename')), ['projects-rename-save'])],
    ['a check via the API', 'rankings', 'checkProjectSearches', async () => (await press($('rankings-api-check')!), press($('rankings-api-check-send')!)), async () => ['rankings-api-check']],
  ];
  test.each(START)('%s: under way also in the sheet opened again', async (_what, view, fake, start, held) => {
    stored.pages = [page('a')];
    stored.competitors = [{ id: 'c1', domain: 'shop.com' }];
    await openSheet(view);
    const written = deferred<unknown>();
    fakes[fake].mockReturnValue(written.promise);
    await start();
    expect(fakes[fake]).toHaveBeenCalledOnce();
    await LEAVE['the sheet closed']!(view);
    const controls = await held();
    expect(aria(...controls)).toEqual(controls.map(() => 'true'));
    for (const control of controls) await press($(control)!);
    expect(fakes[fake]).toHaveBeenCalledOnce();
    fakes.get.mockClear();
    await answer(written, fake === 'remove' ? { status: 'deleted', purged: null } : null);
    // Answered: the sheet open now reads the project again, and the controls are free.
    expect(fakes.get).toHaveBeenCalled();
    expect($(controls.at(-1)!)!.getAttribute('aria-disabled')).toBeNull();
  });
});

describe('projects-answers-change-the-latest', () => {
  test.each([['added', 'removed'], ['removed', 'added']])('a competitor %s, then one %s, with both under way', async (first) => {
    stored.competitors = [{ id: 'c1', domain: 'shop.com' }];
    await openSheet('settings');
    const [added, removed] = [deferred<unknown>(), deferred<unknown>()];
    fakes.addCompetitor.mockReturnValue(added.promise);
    fakes.removeCompetitor.mockReturnValue(removed.promise);
    fakes.get.mockResolvedValue(null);
    await type('projects-competitor-input', 'rival.com');
    await press($('projects-competitor-add')!);
    await press($('projects-competitor-remove')!);
    const answers = [() => added.resolve({ status: 'added', competitor: { id: 'c2', domain: 'rival.com' } }), () => removed.resolve({ status: 'ok' })];
    for (const answer of first === 'added' ? answers : answers.reverse()) {
      await act(async () => answer());
      await flush();
    }
    expect(all('projects-competitor').map((entry) => entry.dataset['domain'])).toEqual(['rival.com']);
    expect($('projects-competitor-count')!.textContent).toMatch(/^1 of /);
  });
});

describe('projects-a-press-keeps-its-target', () => {
  test('Send: another number of requests is another button', async () => {
    const { requestApiCheck } = await import('../data-sources-palette');
    await openSheet('rankings');
    await press($('rankings-api-check')!);
    const send = $('rankings-api-check-send')!;
    fakes.checkPlan.mockResolvedValue({ status: 'ready', provider: 'serpapi', requests: 8 });
    await act(async () => requestApiCheck(P1));
    await flush();
    expect($('rankings-api-check-send')!.textContent).toContain('8');
    expect($('rankings-api-check-send')).not.toBe(send);
  });

  test('Cancel: another run is another button', async () => {
    const run = (version: number, runId: string) => ({ version, runId, projectId: P1, state: 'running', current: 1, total: 1, omitted: 0, screenshot: false, targets: [], blockedReason: null });
    const next = deferred<unknown>();
    fakes.runState.mockResolvedValueOnce(run(1, 'one')).mockReturnValueOnce(next.promise);
    await openSheet();
    const cancel = $('projects-run-cancel')!;
    await act(async () => next.resolve(run(2, 'two')));
    await flush();
    expect($('projects-run-cancel')).not.toBeNull();
    expect($('projects-run-cancel')).not.toBe(cancel);
  });

  test('Add here: another page is another button', async () => {
    await openSheet();
    await act(async () => openProjects({ projectId: P1, addUrl: 'https://example.com/a' }));
    const add = $('projects-add-here')!;
    await act(async () => openProjects({ projectId: P1, addUrl: 'https://example.com/b' }));
    expect($('projects-add-here')).not.toBe(add);
  });
});
