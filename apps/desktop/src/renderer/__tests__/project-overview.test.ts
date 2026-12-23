// @vitest-environment jsdom
// Spec: specs/projects.spec.ts (PROJECT_OVERVIEW_TEXT, PROJECT_SETTINGS_TEXT, SAVED_SEARCH_TEXT, ProjectSummary's
// counts, ProjectEntryCaptures.versionCount)
// Acceptance: specs/projects.feature.md (The sheet: overview-says-what-it-holds, add-forms-open-one-at-a-time,
// settings-subdomains-switch-saves-at-once, settings-hold-retention-and-delete); specs/retention.feature.md
// (The project view)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { MAX_DATE_TIME } from '@app/specs/date-range.spec';
import { UNFILED_PROJECT_ID } from '@app/specs/capture-db.spec';
import { CAPTURE_RUN_NOTE, PROJECT_OVERVIEW_TEXT, PROJECT_SETTINGS_TEXT, SAVED_SEARCH_TEXT, type ProjectSummary } from '@app/specs/projects.spec';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const P1 = '01920000-0000-7000-8000-0000000000a1';
const AT = Date.UTC(2026, 5, 15, 12, 0);

const fakes = vi.hoisted(() => ({ list: vi.fn(), get: vi.fn(), addPage: vi.fn(), deleteProject: vi.fn(), setSite: vi.fn(), usage: vi.fn() }));
vi.mock('../ipc', () => ({
  rankingsActions: {},
  projectsActions: { setSite: fakes.setSite },
  actions: { focusPage: vi.fn(async () => true), navigate: vi.fn(async () => true) },
  ipc: {
    projects: {
      list: { query: fakes.list },
      get: { query: fakes.get },
      runState: { query: vi.fn(() => new Promise(() => undefined)) },
      addPage: { mutate: fakes.addPage },
      remove: { mutate: fakes.deleteProject },
      retentionPreview: { query: vi.fn(async () => null) },
      usage: { query: fakes.usage },
      purgeLog: { query: vi.fn(async () => ({ entries: [] })) },
      cancelRun: { mutate: vi.fn(async () => true) },
    },
  },
}));

const { Projects } = await import('../components/changes/Projects');
const { openProjects } = await import('../components/changes/projects-sheet');

let host: HTMLDivElement;
let root: Root;
const onClose = vi.fn();
const flush = () => act(async () => {});
const $ = <T extends Element = HTMLElement>(testId: string) => host.querySelector<T>(`[data-testid="${testId}"]`);
const all = (testId: string) => [...host.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`)];
const click = async (testId: string) => {
  await act(async () => $<HTMLButtonElement>(testId)!.click());
  await flush();
};
const type = (testId: string, value: string) =>
  act(async () => {
    const element = $<HTMLInputElement>(testId)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
const escape = (testId: string) => act(async () => $(testId)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));

const summary = (more: Partial<ProjectSummary> = {}): ProjectSummary => ({ id: P1, name: 'Shop', unfiled: false, renderProfile: null, retention: { mode: 'forever', value: null }, favorite: false, site: null, createdAt: 1, lastCapturedAt: null, cadence: 'off', autoCapture: false, due: false, pageCount: 0, searchCount: 0, ...more });

async function openSheet(project: ProjectSummary, detail: Record<string, unknown> = {}) {
  fakes.list.mockResolvedValue({ projects: [project] });
  fakes.get.mockResolvedValue({ project, pages: [], queries: [], competitors: [], ...detail });
  openProjects({ projectId: project.id, view: 'overview' });
  await act(async () => root.render(createElement(Projects, { tab: undefined, onClose })));
  await flush();
}

beforeEach(() => {
  for (const fake of [...Object.values(fakes), onClose]) fake.mockReset();
  fakes.usage.mockReturnValue(new Promise(() => undefined));
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

test('overview-says-what-it-holds', async () => {
  const query = { engine: 'google', engineLabel: 'Google', query: 'green tea', gl: 'us', hl: null, device: 'desktop', page: 1, offset: null, url: 'https://www.google.com/search?q=green+tea' };
  await openSheet(summary({ pageCount: 2, searchCount: 1, lastCapturedAt: AT }), {
    pages: [
      { id: 'a', url: 'https://example.com/', tags: ['home'], lastCapturedAt: AT, changeCount: 2, versionCount: 3 },
      { id: 'b', url: 'https://example.com/pricing?a=1', tags: [], lastCapturedAt: null, changeCount: null, versionCount: 0 },
    ],
    queries: [{ id: 'q', url: query.url, params: query, tags: [], lastCapturedAt: AT, changeCount: null, versionCount: 1 }],
  });
  expect($('projects-item-count')!.textContent).toBe('2 pages, 1 search');
  const figure = (id: string) => [$(`projects-figure-${id}`)!.querySelector('dt')!.textContent, $(`projects-figure-${id}`)!.querySelector('dd')!.textContent];
  expect(figure('pages')).toEqual(['Pages on example.com', '2']);
  expect(figure('searches')).toEqual([SAVED_SEARCH_TEXT.heading, '1']);
  expect(figure('captured')).toEqual([PROJECT_OVERVIEW_TEXT.lastCapture, new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(AT)]);
  // One table: the pages by their path, then the searches; the whole address is the row's tooltip.
  const rows = [...host.querySelectorAll('[data-testid="projects-entries"] tbody tr')];
  expect(rows.map((row) => (row as HTMLElement).dataset.testid)).toEqual(['projects-page', 'projects-page', 'projects-query']);
  expect(all('projects-page-open').map((button) => button.textContent)).toEqual(['/', '/pricing?a=1']);
  expect(all('projects-page-open')[1]!.title).toContain('https://example.com/pricing?a=1');
  expect($('projects-query-open')!.textContent).toContain('green tea');
  // A page never captured says so; it is not a zero change count.
  expect(all('projects-page-last')[1]!.textContent).toBe(PROJECT_OVERVIEW_TEXT.notYet);
  expect(all('projects-page-changes').map((text) => text.textContent)).toEqual(['2 changes']);
  expect($('projects-query-changes')!.textContent).toBe('No earlier version');
  expect([...all('projects-page-versions'), $('projects-query-versions')!].map((cell) => cell.textContent)).toEqual(['3 versions', '0 versions', '1 version']);
  expect(all('projects-tag').map((tag) => tag.textContent)).toEqual(['home']);
  // The run bar says what the next run visits, and what it means for the tab.
  expect($('projects-plan')!.textContent).toBe(`${PROJECT_OVERVIEW_TEXT.nextCapture} 2 pages, 1 saved search`);
  expect($('projects-run-note')!.textContent).toBe(CAPTURE_RUN_NOTE);
});

// spec: specs/projects.feature.md — Overview: a project that holds more than its limits (synced from two devices)
test('overview-says-what-it-leaves-out', async () => {
  const project = summary({ pageCount: 250, searchCount: 1 });
  fakes.list.mockResolvedValue({ projects: [project] });
  fakes.get.mockResolvedValue({ project, pages: [{ id: 'p', url: 'https://example.com/a', tags: [], lastCapturedAt: null, changeCount: null, versionCount: 0 }], queries: [], competitors: [] });
  openProjects({ projectId: P1, view: 'overview' });
  await act(async () => root.render(createElement(Projects, { tab: undefined, onClose })));
  await flush();
  expect($('projects-figure-pages')!.textContent).toBe(`${PROJECT_OVERVIEW_TEXT.pages}250`);
  expect($('projects-figure-searches')!.textContent).toBe(`${SAVED_SEARCH_TEXT.heading}1`);
  expect($('projects-entries-truncated')!.textContent).toBe(PROJECT_OVERVIEW_TEXT.listed.replace('{pages}', '1 of 250 pages').replace('{searches}', '0 of 1 saved search'));
});

// spec: specs/projects.feature.md — A last capture whose time cannot be used
test('overview-last-capture-not-known', async () => {
  const captured = () => $('projects-figure-captured')!.querySelector('dd')!.textContent;
  await openSheet(summary({ pageCount: 1, lastCaptureUnknown: true }), { pages: [{ id: 'p', url: 'https://example.com/a', tags: [], lastCapturedAt: null, changeCount: 2, versionCount: 3 }] });
  expect(captured()).toBe(PROJECT_OVERVIEW_TEXT.notKnown);
  expect([$('projects-page-last')!.textContent, $('projects-page-versions')!.textContent]).toEqual([PROJECT_OVERVIEW_TEXT.notKnown, '3 versions']);
  // Past the last time a date can hold, were one to arrive: said, not thrown.
  act(() => root.unmount());
  root = createRoot(host);
  await openSheet(summary({ lastCapturedAt: MAX_DATE_TIME + 1 }));
  expect(captured()).toBe(PROJECT_OVERVIEW_TEXT.notKnown);
});

test('overview-of-an-empty-project', async () => {
  await openSheet(summary());
  expect($('projects-entries')).toBeNull();
  expect($('projects-overview')!.textContent).toContain(PROJECT_OVERVIEW_TEXT.empty);
  expect($('projects-figure-captured')!.querySelector('dd')!.textContent).toBe(PROJECT_OVERVIEW_TEXT.never);
  expect($('projects-plan')!.textContent).toBe(`${PROJECT_OVERVIEW_TEXT.nextCapture} ${PROJECT_OVERVIEW_TEXT.nothingToCapture}`);
  expect($('projects-capture')!.getAttribute('aria-disabled')).toBe('true');
});

test('add-forms-open-one-at-a-time', async () => {
  await openSheet(summary());
  expect($('projects-page-url')).toBeNull();
  await click('projects-page-open-form');
  expect(document.activeElement).toBe($('projects-page-url'));
  expect($('projects-page-open-form')!.getAttribute('aria-expanded')).toBe('true');
  // Adding keeps the form open for the next one.
  fakes.addPage.mockResolvedValue({ status: 'added', page: { id: 'a', url: 'https://example.com/' } });
  await type('projects-page-url', 'example.com');
  await click('projects-page-add');
  expect(fakes.addPage).toHaveBeenCalledWith({ projectId: P1, url: 'https://example.com/' });
  expect($<HTMLInputElement>('projects-page-url')!.value).toBe('');
  // Another one closes it.
  await click('projects-query-open-form');
  expect($('projects-page-url')).toBeNull();
  expect(document.activeElement).toBe($('projects-query-text'));
  // Esc closes the form, not the sheet, and gives focus back.
  await escape('projects-query-text');
  expect($('projects-query-text')).toBeNull();
  expect(document.activeElement).toBe($('projects-query-open-form'));
  expect(onClose).not.toHaveBeenCalled();
  // Its button closes it too.
  await click('projects-page-open-form');
  await click('projects-page-open-form');
  expect($('projects-page-url')).toBeNull();
});

test('settings-subdomains-switch-saves-at-once', async () => {
  const site = { domain: 'example.com', subdomains: true };
  await openSheet(summary({ site }));
  await click('projects-view-settings');
  // A domain being typed is not sent with the switch, and stays.
  await type('projects-site-input', 'other.com');
  fakes.setSite.mockResolvedValue({ status: 'ok', site: { ...site, subdomains: false } });
  fakes.get.mockResolvedValue({ project: summary({ site: { ...site, subdomains: false } }), pages: [], queries: [], competitors: [] });
  await click('projects-site-subdomains');
  expect(fakes.setSite).toHaveBeenCalledTimes(1);
  expect(fakes.setSite).toHaveBeenCalledWith(P1, 'example.com', false);
  expect($('projects-site-subdomains')!.getAttribute('aria-checked')).toBe('false');
  expect($<HTMLInputElement>('projects-site-input')!.value).toBe('other.com');
  expect($('projects-site-save')!.getAttribute('aria-disabled')).toBeNull();
});

test('settings-hold-retention-and-delete', async () => {
  fakes.usage.mockResolvedValue({ status: 'ok', usage: { projectId: P1, captures: 1, versions: 1, sharedVersions: 0, snapshotBytes: 1_000, diffBytes: 0, readingBytes: 0, screenshots: 0, files: { count: 0, bytes: 0, missing: 0, shared: 0 }, database: null } });
  fakes.deleteProject.mockResolvedValue({ status: 'cancelled' });
  await openSheet(summary());
  // Overview has neither.
  expect($('projects-retention')).toBeNull();
  expect($('projects-delete')).toBeNull();
  await click('projects-view-settings');
  expect($('retention-usage-summary')!.textContent).toBe('1 capture, 1.0 kB. The database is in memory this session.');
  // Save waits for a change; purge and compact open under the usage.
  expect($('retention-save')!.getAttribute('aria-disabled')).toBe('true');
  expect($('retention-purge')).toBeNull();
  await click('retention-open');
  expect($('retention-open')!.getAttribute('aria-expanded')).toBe('true');
  expect($('retention-purge')).not.toBeNull();
  expect($('retention-compact')).not.toBeNull();
  // Everything the purge of a deleted project takes (`planPurge`, mode `all`).
  for (const gone of ['capture', 'screenshot', 'API reading']) expect(PROJECT_SETTINGS_TEXT.deleteNote).toContain(gone);
  expect($('projects-settings')!.textContent).toContain(PROJECT_SETTINGS_TEXT.deleteNote.replace('{name}', 'Shop'));
  await click('projects-delete');
  expect(fakes.deleteProject).toHaveBeenCalledWith({ projectId: P1 });

  // Unfiled keeps its captures by a policy too, and is never deleted.
  act(() => root.unmount());
  root = createRoot(host);
  await openSheet(summary({ id: UNFILED_PROJECT_ID, name: 'Unfiled', unfiled: true }));
  expect($('projects-item-count')!.textContent).toBe(PROJECT_OVERVIEW_TEXT.unfiled);
  await click('projects-view-settings');
  expect($('projects-retention')).not.toBeNull();
  expect($('projects-delete')).toBeNull();
});
