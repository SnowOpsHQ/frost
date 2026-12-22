// @vitest-environment jsdom
// Spec: specs/projects.spec.ts (PROJECT_OVERVIEW_TEXT, PROJECTS_UNREAD_TEXT), specs/retention.spec.ts
// Acceptance: specs/projects.feature.md (The sheet: Focus stays in the sheet, What was not read is said,
// Late answers, Esc closes one thing at a time, The project shown is the one chosen): projects-focus-stays-in-the-sheet,
// projects-unread-is-not-none, projects-late-answers, projects-esc-closes-one-thing, projects-shows-the-chosen-project
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { PROJECTS_UNREAD_TEXT, PROJECT_SETTINGS_TEXT, type ProjectSummary } from '@app/specs/projects.spec';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const P1 = '01920000-0000-7000-8000-0000000000a1';
const P2 = '01920000-0000-7000-8000-0000000000a2';

const fakes = vi.hoisted(() => ({
  list: vi.fn(), get: vi.fn(), runState: vi.fn(), create: vi.fn(), rename: vi.fn(), addPage: vi.fn(), removePage: vi.fn(), remove: vi.fn(), startRun: vi.fn(), addCurrentPage: vi.fn(),
  retentionPreview: vi.fn(), usage: vi.fn(), purgeLog: vi.fn(), setRetention: vi.fn(), purgeNow: vi.fn(), compact: vi.fn(),
  setSite: vi.fn(), addCompetitor: vi.fn(), removeCompetitor: vi.fn(), setTags: vi.fn(), addSearches: vi.fn(),
}));
vi.mock('../ipc', () => {
  const { setSite, addCompetitor, removeCompetitor, setTags, addSearches, list, get, runState, retentionPreview, usage, purgeLog, ...mutations } = fakes;
  const query = (fake: unknown) => ({ query: fake });
  return {
    rankingsActions: {},
    projectsActions: { setSite, addCompetitor, removeCompetitor, setTags, addSearches },
    actions: { focusPage: vi.fn(async () => true), navigate: vi.fn(async () => true) },
    ipc: {
      projects: {
        list: query(list), get: query(get), runState: query(runState), retentionPreview: query(retentionPreview), usage: query(usage), purgeLog: query(purgeLog),
        cancelRun: { mutate: vi.fn(async () => true) },
        ...Object.fromEntries(Object.entries(mutations).map(([name, fake]) => [name, { mutate: fake }])),
      },
    },
  };
});

const { Projects } = await import('../components/changes/Projects');
const { openProjects } = await import('../components/changes/projects-sheet');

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
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
/** Presses `element` as the keyboard does: it has the focus. */
const press = async (element: HTMLElement) => {
  element.focus();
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
function deferred<T>() {
  let resolve!: (value: T) => void;
  return { promise: new Promise<T>((r) => (resolve = r)), resolve: (value: T) => resolve(value) };
}

const summary = (more: Partial<ProjectSummary> = {}): ProjectSummary => ({ id: P1, name: 'Shop', unfiled: false, renderProfile: null, retention: { mode: 'versions', value: 5 }, favorite: false, site: null, createdAt: 1, lastCapturedAt: null, cadence: 'off', autoCapture: false, due: false, pageCount: 0, searchCount: 0, ...more });
const page = (id: string) => ({ id, url: `https://example.com/${id}`, tags: [], lastCapturedAt: null, changeCount: null, versionCount: 0 });
const PLAN = { status: 'ok', policy: { mode: 'versions', value: 5 }, counts: { captures: 2, versions: 2, diffs: 1, screenshots: 0, readings: 0 }, bytes: 10 };

/** What main holds: every read answers it, and a change in a test changes it. */
let stored: { projects: ProjectSummary[]; pages: ReturnType<typeof page>[]; competitors: { id: string; domain: string }[] };
async function openSheet(view: 'overview' | 'settings' = 'overview', projectId = P1) {
  openProjects({ projectId, view });
  await act(async () => root.render(createElement(Projects, { tab: undefined, onClose })));
  await flush();
}

beforeEach(() => {
  for (const fake of [...Object.values(fakes), onClose]) fake.mockReset();
  stored = { projects: [summary(), summary({ id: P2, name: 'Blog' })], pages: [], competitors: [] };
  fakes.list.mockImplementation(async () => ({ projects: [...stored.projects] }));
  fakes.get.mockImplementation(async ({ projectId }: { projectId: string }) => {
    const project = stored.projects.find((entry) => entry.id === projectId);
    return project ? { project, pages: [...stored.pages], queries: [], competitors: [...stored.competitors] } : null;
  });
  fakes.runState.mockReturnValue(new Promise(() => undefined));
  fakes.retentionPreview.mockResolvedValue(PLAN);
  fakes.usage.mockResolvedValue(null);
  fakes.purgeLog.mockResolvedValue({ entries: [] });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('projects-focus-stays-in-the-sheet', () => {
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
    fakes.addSearches.mockReturnValue(new Promise(() => undefined));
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
      fakes.retentionPreview.mockResolvedValue({ ...PLAN, counts: { captures: 0, versions: 0, diffs: 0, screenshots: 0, readings: 0 } });
      return { status: 'empty' };
    });
    await press($('retention-purge')!);
    expect(focused()).toBe('retention-purge');
    // Nothing left to purge: pressed again it asks nothing.
    await press($('retention-purge')!);
    expect(fakes.purgeNow).toHaveBeenCalledTimes(1);
    fakes.compact.mockReturnValue(new Promise(() => undefined));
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

describe('projects-esc-closes-one-thing', () => {
  const esc = async (on: HTMLElement) => {
    on.focus();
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
