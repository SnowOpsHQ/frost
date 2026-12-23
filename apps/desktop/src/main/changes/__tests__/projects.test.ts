// Spec: specs/projects.spec.ts (PROJECT_REFUSALS, RUN_REFUSALS, SavedSearchInput, searchUrlFor, queryLabel, DELETE_PROJECT),
// specs/serp-search-params.schema.ts (SearchParamsSchema: a saved search is Phase 3's parameters of its URL),
// specs/projects.schema.ts (answers), specs/capture-db.spec.ts (UNFILED_PROJECT_ID, MAX_PROJECT_PAGES)
// Phase 10 Task 8: RANK_RUN_DISCLOSURE, RANK_RUN_DISCLOSURE_SETTING_KEY (through the settings repository), CAPTURE_CADENCES,
// specs/capture-schedule.spec.ts (isDue, AUTO_CAPTURE_AVAILABLE, RANK_CHECK_AVAILABLE)
// Acceptance: specs/projects.feature.md (The service; Deleting a project; Searches in a run; Cadence; Scenarios: service;
// Phase 12 Task 4, Checking searches via a data API: api-only-project-delete-retried-after-restart), specs/workspace-db.feature.md (API readings (Phase 12))
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { canonicalJson } from '@app/change-intel';
import { openSessionStore, uuidv7, type ChangeIntelRepository } from '@app/db';
import { MAX_DATE_TIME } from '@app/specs/date-range.spec';
import { MAX_PROJECTS, MAX_PROJECT_PAGES, PROJECT_NAME_MAX_CHARS, UNFILED_PROJECT_ID, UNFILED_PROJECT_NAME } from '@app/specs/capture-db.spec';
import { RANK_CHECK_AVAILABLE } from '@app/specs/capture-schedule.spec';
import { CAPTURE_CADENCES } from '@app/specs/workspace-db.spec';
import type { SearchParams } from '@app/specs/serp-search-params.schema';
import { CreateProjectAnswerSchema, ProjectDetailSchema, ProjectsAnswerSchema, type RunState, type SavedSearchInput, type StartRunAnswer } from '@app/specs/projects.schema';
import { DEFAULT_RENDER_PROFILE, type RenderProfile } from '@app/specs/render-profile.spec';
import type { CaptureRuns, RunPlan } from '../capture-run';
import { createProjectsService, type ProjectsServiceDeps } from '../projects';
import { searchKeyOf } from '../search-key';

const A = 'https://example.com/a';
const B = 'https://example.com/b';
const PHONE: RenderProfile = { ...DEFAULT_RENDER_PROFILE, device: 'phone', userAgent: 'googlebot-smartphone' };
const SEARCH: SavedSearchInput = { engine: 'bing', query: 'green tea', country: 'de', language: 'de', device: 'mobile' };
/** What Phase 3 reads from `SEARCH`'s URL (`https://www.bing.com/search?q=green%20tea&cc=de&setlang=de`). */
const PARAMS: SearchParams = { engine: 'bing', engineLabel: 'Bing', query: 'green tea', gl: 'de', hl: 'de', device: 'mobile', page: 1, offset: null, url: 'https://www.bing.com/search?q=green+tea&cc=de&setlang=de' };
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

let clock = 2_000_000;
const tick = () => (clock += 1_000);

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const IDLE: RunState = { version: 1, runId: null, projectId: null, state: 'idle', current: 0, total: 0, omitted: 0, screenshot: false, targets: [], blockedReason: null };

/** The settings repository's disclosure flag, in memory (one install). */
function fakeSettings() {
  const stored = { accepted: false };
  return {
    stored,
    rankRunDisclosureAccepted: vi.fn(async () => stored.accepted),
    setRankRunDisclosureAccepted: vi.fn(async (_at: number) => {
      stored.accepted = true;
      return true;
    }),
  };
}

function setup(deps: Partial<ProjectsServiceDeps> = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'frost-projects-'));
  const opened = openSessionStore({ dir });
  const raw = new DatabaseSync(opened.file, { readOnly: true });
  cleanups.push(async () => {
    raw.close();
    // Closed before the directory goes: Windows refuses to delete an open file.
    await opened.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  const unlinked: string[] = [];
  // No files on disk here: the lock is a no-op and nothing is measured.
  const files = { unlink: vi.fn(async (hash: string) => (unlinked.push(hash), true)), lock: async (_hash: string) => () => undefined, fileFor: (hash: string) => path.join(dir, 'none', `${hash}.png`) };
  const confirmDelete = vi.fn(async (_name: string) => true);
  const state = { activeUrl: A as string | null, running: null as string | null };
  const runs = {
    start: vi.fn(async (_plan: RunPlan): Promise<StartRunAnswer> => ({ status: 'started', runId: uuidv7(tick()) })),
    cancel: vi.fn(() => true),
    stop: vi.fn(() => undefined),
    running: vi.fn(() => state.running),
    state: vi.fn(() => IDLE),
    watch: vi.fn(async (_since: number) => IDLE),
  } satisfies CaptureRuns;
  const log = vi.fn((_message: string) => undefined);
  // Main's disclosure (Phase 10 Task 8) answers Continue unless a test says otherwise.
  const confirmRankRun = vi.fn(async () => true);
  const settings = fakeSettings();
  // The cadence and Due notice are tested as they will ship once L1 is cleared (`RANK_CHECK_AVAILABLE`
  // injected `true`); `set-cadence-unavailable-until-cleared` passes the shipped flag.
  // The service's store records each repository method it calls (`calls`); `repo` is the store itself.
  const calls: string[] = [];
  const store = new Proxy(opened.changeIntel, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]): unknown => (calls.push(String(key)), value.apply(target, args));
    },
  });
  const service = createProjectsService({ store, files, confirmDelete, activeUrl: () => state.activeUrl, runs, now: tick, log, confirmRankRun, settings, rankCheckAvailable: true, ...deps });
  const count = (sql: string, ...args: string[]) => (raw.prepare(sql).get(...args) as { n: number }).n;
  return { service, repo: opened.changeIntel, calls, files, unlinked, confirmDelete, state, runs, log, count, raw, confirmRankRun, settings };
}

/** Creates a project and answers its id. */
async function created(service: ReturnType<typeof setup>['service'], name: string): Promise<string> {
  const answer = await service.create(name);
  if (answer.status !== 'created') throw new Error(`refused: ${answer.reason}`);
  return answer.project.id;
}

/** A capture of `url` straight into the repository (with a diff when the lane had a version). */
async function capture(repo: ChangeIntelRepository, projectId: string, url: string, snapshot: string, options: { searchParams?: SearchParams | null; changeCount?: number; lane?: string; createdAt?: number } = {}) {
  const searchParamsJson = options.searchParams ? canonicalJson(options.searchParams) : null;
  const laneKey = options.lane ?? sha(`${url} ${searchParamsJson}`);
  const head = await repo.latestVersion(laneKey);
  const at = tick();
  const versionId = uuidv7(at);
  const result = await repo.appendCapture({
    captureId: uuidv7(at),
    versionId,
    projectId,
    laneKey,
    pageUrl: url,
    renderProfileJson: null,
    renderProfilePartial: false,
    searchParamsJson,
    source: 'project',
    auditTakenAt: at,
    snapshotJson: JSON.stringify({ snapshot }),
    snapshotHash: sha(snapshot),
    schemaVersion: 1,
    createdAt: options.createdAt ?? at,
    ...(head && head.snapshotHash !== sha(snapshot) ? { diff: { id: uuidv7(at), fromVersionId: head.id, engineVersion: 1, diffJson: '{}', summaryJson: '{}', changeCount: options.changeCount ?? 1 } } : {}),
  });
  if (result?.status !== 'appended') throw new Error('not appended');
  return result;
}

async function screenshot(repo: ChangeIntelRepository, projectId: string, url: string, png: string, captureId: string | null = null) {
  const at = tick();
  expect(await repo.appendScreenshot({ id: uuidv7(at), projectId, pageUrl: url, captureId, kind: 'viewport', rectJson: null, width: 10, height: 10, bytes: 100, sha256: sha(png), segments: 1, renderProfileJson: null, searchParamsJson: null, createdAt: at })).toBe(true);
}

describe('projects service', () => {
  test('project-crud-validates', async () => {
    const { service } = setup();
    // Unfiled is there from the start, first.
    const first = ProjectsAnswerSchema.parse(await service.list());
    expect(first.projects).toEqual([{ id: UNFILED_PROJECT_ID, name: UNFILED_PROJECT_NAME, unfiled: true, renderProfile: null, retention: { mode: 'forever', value: null }, favorite: false, site: null, createdAt: 0, lastCapturedAt: null, cadence: 'off', autoCapture: false, due: false, pageCount: 0, searchCount: 0 }]);
    const made = CreateProjectAnswerSchema.parse(await service.create('  Coffee guides  '));
    expect(made).toMatchObject({ status: 'created', project: { name: 'Coffee guides', unfiled: false, renderProfile: null } });
    const id = made.status === 'created' ? made.project.id : '';
    expect(await service.create('   ')).toEqual({ status: 'refused', reason: 'invalid-name' });
    expect(await service.create('x'.repeat(PROJECT_NAME_MAX_CHARS + 1))).toEqual({ status: 'refused', reason: 'invalid-name' });
    // Rename, inline; Unfiled keeps its name.
    expect(await service.rename(id, 'Tea guides')).toEqual({ status: 'ok' });
    expect(await service.rename(id, ' ')).toEqual({ status: 'refused', reason: 'invalid-name' });
    expect(await service.rename(UNFILED_PROJECT_ID, 'Inbox')).toEqual({ status: 'refused', reason: 'unfiled' });
    expect(await service.rename(uuidv7(tick()), 'Nope')).toEqual({ status: 'refused', reason: 'not-found' });
    // The render profile: a profile, or null (the default profile is stored as null).
    expect(await service.setRenderProfile(id, PHONE)).toEqual({ status: 'ok' });
    expect((await service.get(id))?.project.renderProfile).toEqual(PHONE);
    expect(await service.setRenderProfile(id, DEFAULT_RENDER_PROFILE)).toEqual({ status: 'ok' });
    expect((await service.get(id))?.project.renderProfile).toBeNull();
    expect(await service.setRenderProfile(id, { ...PHONE, userAgent: 'custom', customUserAgent: '' })).toEqual({ status: 'refused', reason: 'invalid-profile' });
    expect((await service.list()).projects.map((p) => p.name)).toEqual([UNFILED_PROJECT_NAME, 'Tea guides']);
  });

  test('project-pages-and-queries', async () => {
    const { service, state } = setup();
    const id = await created(service, 'Guides');
    const added = await service.addPage(id, `${A}#section`);
    // Stored without its fragment; adding it again answers the same row.
    expect(added).toMatchObject({ status: 'added', page: { url: A } });
    expect(await service.addPage(id, A)).toEqual(added);
    expect(await service.addPage(id, 'javascript:alert(1)')).toEqual({ status: 'refused', reason: 'invalid-url' });
    expect(await service.addPage(id, 'file:///etc/passwd')).toEqual({ status: 'refused', reason: 'invalid-url' });
    expect(await service.addPage(id, 'https://user:pass@example.com/b')).toMatchObject({ status: 'added', page: { url: B } });
    expect(await service.addPage(uuidv7(tick()), A)).toEqual({ status: 'refused', reason: 'not-found' });
    // The current page: the active tab's web page.
    state.activeUrl = 'https://example.com/c?x=1';
    expect(await service.addCurrentPage(id)).toMatchObject({ status: 'added', page: { url: 'https://example.com/c?x=1' } });
    state.activeUrl = 'about:blank';
    expect(await service.addCurrentPage(id)).toEqual({ status: 'refused', reason: 'no-page' });
    state.activeUrl = null;
    expect(await service.addCurrentPage(id)).toEqual({ status: 'refused', reason: 'no-page' });
    // A query: Phase 3's search parameters of its URL.
    const query = await service.addQuery(id, SEARCH);
    expect(query).toMatchObject({ status: 'added' });
    expect(await service.addQuery(id, { ...SEARCH, query: '  padded  ' })).toEqual({ status: 'refused', reason: 'invalid-query' });
    const detail = ProjectDetailSchema.parse(await service.get(id))!;
    expect(detail.pages.map((p) => p.url)).toEqual([A, B, 'https://example.com/c?x=1']);
    expect(detail.queries).toEqual([{ id: query.status === 'added' ? query.query.id : '', params: PARAMS, url: PARAMS.url, lastCapturedAt: null, changeCount: null, versionCount: 0, tags: [] }]);
    // What the project list says it holds.
    expect(detail.project).toMatchObject({ pageCount: 3, searchCount: 1 });
    expect((await service.list()).projects.map((p) => [p.pageCount, p.searchCount])).toEqual([[0, 0], [3, 1]]);
    // Remove.
    expect(await service.removePage(id, detail.pages[0]!.id)).toEqual({ status: 'ok' });
    expect(await service.removePage(id, detail.pages[0]!.id)).toEqual({ status: 'refused', reason: 'not-found' });
    expect(await service.removeQuery(id, detail.queries[0]!.id)).toEqual({ status: 'ok' });
    expect(await service.removeQuery(id, detail.queries[0]!.id)).toEqual({ status: 'refused', reason: 'not-found' });
    expect((await service.get(id))!.pages.map((p) => p.url)).toEqual([B, 'https://example.com/c?x=1']);
    // Which projects list a page.
    expect((await service.forPage(B)).projects.map((p) => p.id)).toEqual([id]);
    expect((await service.forPage(A)).projects).toEqual([]);
    expect(await service.get(uuidv7(tick()))).toBeNull();
  });

  test('saved-search-is-phase-3-params', async () => {
    const { service, raw, repo, runs } = setup();
    const id = await created(service, 'Searches');
    // Stored as what Phase 3 reads from the search's URL; Google and DuckDuckGo by their own names.
    expect((await service.addQuery(id, SEARCH)).status).toBe('added');
    expect((await service.addQuery(id, { engine: 'duckduckgo', query: 'green  tea', country: 'de', language: 'de', device: 'tablet' })).status).toBe('added');
    const stored = raw.prepare('SELECT query, search_params FROM ci_project_queries WHERE project_id = ? ORDER BY created_at').all(id) as { query: string; search_params: string }[];
    expect(stored[0]).toEqual({ query: 'green tea', search_params: canonicalJson(PARAMS) });
    expect(JSON.parse(stored[1]!.search_params)).toEqual({ engine: 'duckduckgo', engineLabel: 'DuckDuckGo', query: 'green tea', gl: 'de-de', hl: null, device: 'tablet', page: 1, offset: null, url: 'https://duckduckgo.com/?q=green+tea&kl=de-de' });
    // Not a search the form can send, or one Phase 3 does not read back: invalid.
    for (const bad of [{ ...SEARCH, location: 'Berlin' }, { ...SEARCH, device: null }, { ...SEARCH, engine: 'altavista' }, { ...SEARCH, country: 'DE' }, { ...SEARCH, language: 'a'.repeat(14) }, { ...SEARCH, query: 'tab\there' }]) {
      expect(await service.addQuery(id, bad as unknown as SavedSearchInput), JSON.stringify(bad)).toEqual({ status: 'refused', reason: 'invalid-query' });
    }
    // Rows that are not Phase 3's parameters of their own URL are skipped: Phase 6's earlier shape, a tampered URL.
    await repo.addQuery(id, 'old', canonicalJson({ engine: 'google', query: 'old', country: 'de', language: 'de', location: 'Berlin', device: 'mobile' }), tick());
    await repo.addQuery(id, 'evil', canonicalJson({ ...PARAMS, query: 'evil', url: 'https://evil.example/search?q=evil' }), tick());
    await repo.addQuery(id, 'other', canonicalJson({ ...PARAMS, query: 'other' }), tick());
    const detail = ProjectDetailSchema.parse(await service.get(id))!;
    expect(detail.queries.map((query) => query.params.query)).toEqual(['green tea', 'green tea']);
    expect(detail.queries.map((query) => query.url)).toEqual([PARAMS.url, 'https://duckduckgo.com/?q=green+tea&kl=de-de']);
    expect((await service.startRun(id, false)).status).toBe('started');
    expect(runs.start.mock.calls[0]![0].targets.map((target) => target.url)).toEqual([PARAMS.url, 'https://duckduckgo.com/?q=green+tea&kl=de-de']);
  });

  // MAX_PROJECT_PAGES sequential writes to a file-backed database: slow where each write syncs (Windows CI).
  test('project-page-cap', { timeout: 120_000 }, async () => {
    const { service } = setup();
    const id = await created(service, 'Many');
    for (let i = 0; i < MAX_PROJECT_PAGES; i++) expect((await service.addPage(id, `https://example.com/${i}`)).status).toBe('added');
    expect(await service.addPage(id, 'https://example.com/one-more')).toEqual({ status: 'refused', reason: 'limit' });
  });

  test('project-detail-shows-last-capture', async () => {
    const { service, repo } = setup();
    const id = await created(service, 'Guides');
    await service.addPage(id, A);
    await service.addPage(id, B);
    await service.addQuery(id, SEARCH);
    await service.addQuery(id, { ...SEARCH, device: 'desktop' });
    await capture(repo, id, A, 'one');
    await capture(repo, id, A, 'two', { changeCount: 4 });
    const last = await capture(repo, id, A, 'two');
    // Captured into another project only: not this project's capture.
    await capture(repo, UNFILED_PROJECT_ID, B, 'b');
    // The mobile query captured twice; the desktop one shares its URL but not its lane.
    await capture(repo, id, PARAMS.url, 'serp 1', { searchParams: PARAMS });
    await capture(repo, id, PARAMS.url, 'serp 2', { searchParams: PARAMS, changeCount: 7 });
    const detail = (await service.get(id))!;
    const lastAt = (await repo.history({ pageUrl: A, projectId: id, limit: 1 })).entries[0]!.lastCapturedAt;
    expect(last.newVersion).toBe(false);
    expect(detail.pages).toMatchObject([
      { url: A, changeCount: 4, lastCapturedAt: lastAt },
      { url: B, changeCount: null, lastCapturedAt: null },
    ]);
    expect(detail.queries.map((q) => [q.params.device, q.changeCount, q.lastCapturedAt === null])).toEqual([
      ['mobile', 7, false],
      ['desktop', null, true],
    ]);
  });

  test('saved-search-follows-its-landed-urls', async () => {
    const { service, repo } = setup();
    const id = await created(service, 'Guides');
    await service.addQuery(id, SEARCH);
    await service.addQuery(id, { ...SEARCH, device: 'desktop' });
    await service.addPage(id, PARAMS.url);
    const lane = sha('green tea on a phone');
    // Captured at its canonical URL, then again where the engine added tracking parameters.
    await capture(repo, id, PARAMS.url, 'serp 1', { searchParams: PARAMS, lane });
    await capture(repo, id, `${PARAMS.url}&form=QBLH&sp=-1`, 'serp 2', { searchParams: PARAMS, lane, changeCount: 7 });
    // The desktop one only ever landed at a tracking URL.
    await capture(repo, id, `${PARAMS.url}&cvid=1`, 'serp 3', { searchParams: { ...PARAMS, device: 'desktop' } });
    const at = clock;
    const detail = (await service.get(id))!;
    expect(detail.queries.map(({ params, versionCount, changeCount, lastCapturedAt }) => [params.device, versionCount, changeCount, lastCapturedAt])).toEqual([
      ['mobile', 2, 7, at - 1_000],
      ['desktop', 1, null, at],
    ]);
    // The same result page saved as a page has that lane's captures too.
    expect(detail.pages).toMatchObject([{ versionCount: 2, changeCount: 7, lastCapturedAt: at - 1_000 }]);
  });

  // spec: specs/projects.feature.md — The service: `get` (a saved search's captures by the rankings' identity).
  test('saved-search-is-the-rankings-search', async () => {
    const { service, repo } = setup();
    const id = await created(service, 'Site');
    await service.addQuery(id, { ...SEARCH, engine: 'google' });
    const google = (await service.get(id))!.queries[0]!.params;
    const saved = async () => (await service.get(id))!.queries.map((q) => [q.versionCount, q.lastCapturedAt !== null]);
    const land = (extra: string, changes: Partial<SearchParams> = {}) => capture(repo, id, `${google.url}${extra}`, `snap ${extra} ${JSON.stringify(changes)}`, { searchParams: { ...google, ...changes } });
    // Another search: a filtered page (its canonical parameters are the saved ones'), one with the name escaped, another page, host or device.
    await land('&tbs=qdr:w');
    await land('&t%62s=qdr:d');
    await land('&start=10', { offset: 10, page: 2, url: `${google.url}&start=10` });
    await land('', { url: google.url.replace('www.google.com', 'www.google.de') });
    await land('', { device: 'desktop' });
    expect(await saved()).toEqual([[0, false]]);
    // The same search: the first page asked for by its offset, tracking parameters, an empty filter, an engine relabelled.
    await land('&start=0', { offset: 0, url: `${google.url}&start=0` });
    expect(await saved()).toEqual([[1, true]]);
    await land('&ei=tracking');
    await land('&tbs=&num=');
    await land('&hl2=x', { engineLabel: 'Google Search' });
    expect(await saved()).toEqual([[4, true]]);
    // A bare name is the first of its name, an empty one: the filter after it does not count.
    await land('&safe&safe=active');
    expect(await saved()).toEqual([[5, true]]);
    // As the rankings file each: one key for the five, others for the rest.
    expect(searchKeyOf({ ...google, offset: 0, url: `${google.url}&start=0` }, {})).toBe(searchKeyOf(google, {}));
    expect(searchKeyOf(google, { tbs: 'qdr:w' })).not.toBe(searchKeyOf(google, {}));
  });

  test('project-detail-reads-history-once', async () => {
    // `projects.feature.md` (The service: `get`; `project-detail-shows-last-capture`): the same answer
    // whatever the number of pages and saved searches, from the same repository reads: one
    // `entryCaptures` read for all of them, never one per page or saved search (issue #25, Efficiency).
    const { service, repo, calls } = setup();
    const small = await created(service, 'Small');
    const large = await created(service, 'Large');
    await service.addPage(small, A);
    await service.addQuery(small, SEARCH);
    for (let i = 0; i < 30; i++) await service.addPage(large, `https://example.com/${i}`);
    await service.addQuery(large, SEARCH);
    await service.addQuery(large, { ...SEARCH, device: 'desktop' });
    await service.addQuery(large, { ...SEARCH, query: 'black tea' });
    await capture(repo, large, 'https://example.com/3', 'one');
    await capture(repo, large, 'https://example.com/3', 'two', { changeCount: 5 });
    await capture(repo, large, PARAMS.url, 'serp', { searchParams: PARAMS });
    const readsOf = async (projectId: string) => {
      calls.length = 0;
      const detail = (await service.get(projectId))!;
      return { detail, reads: [...calls] };
    };
    const one = await readsOf(small);
    const many = await readsOf(large);
    expect(many.detail.pages).toHaveLength(30);
    expect(many.detail.queries).toHaveLength(3);
    expect(many.reads).toEqual(one.reads);
    expect(many.reads.filter((name) => name === 'history')).toEqual([]);
    // The answer per entry is unchanged: its lane's latest change count and its last capture in the project.
    const lastAt = (await repo.history({ pageUrl: 'https://example.com/3', projectId: large, limit: 1 })).entries[0]!.lastCapturedAt;
    expect(many.detail.pages[3]).toMatchObject({ url: 'https://example.com/3', changeCount: 5, lastCapturedAt: lastAt });
    expect(many.detail.pages.filter((page) => page.lastCapturedAt !== null)).toHaveLength(1);
    expect(many.detail.queries.map((q) => [q.params.device, q.params.query, q.changeCount, q.lastCapturedAt === null])).toEqual([
      ['mobile', 'green tea', null, false],
      ['desktop', 'green tea', null, true],
      ['mobile', 'black tea', null, true],
    ]);
  });

  test('delete-project-purges-and-unlinks', async () => {
    const { service, repo, files, unlinked, confirmDelete, count } = setup();
    const id = await created(service, 'To delete');
    const other = await created(service, 'Keeps');
    await service.addPage(id, A);
    const first = await capture(repo, id, A, 'one');
    await capture(repo, id, A, 'two');
    // The other project captured the same version of B as this one: it stays with the other project.
    await capture(repo, other, B, 'shared');
    await capture(repo, id, B, 'shared');
    await screenshot(repo, id, A, 'png only here', first.captureId);
    await screenshot(repo, id, A, 'png shared');
    await screenshot(repo, other, B, 'png shared');
    expect(count('SELECT count(*) AS n FROM ci_captures WHERE project_id = ?', id)).toBe(3);

    const answer = await service.remove(id);
    expect(confirmDelete).toHaveBeenCalledExactlyOnceWith('To delete');
    expect(answer).toEqual({ status: 'deleted', purged: { captures: 3, versions: 2, diffs: 1, screenshots: 2 } });
    // Tombstoned, with its pages; every capture and screenshot of it gone, recorded as one purge.
    expect((await service.list()).projects.map((p) => p.name)).toEqual([UNFILED_PROJECT_NAME, 'Keeps']);
    expect(count('SELECT count(*) AS n FROM ci_projects WHERE id = ? AND deleted_at IS NOT NULL', id)).toBe(1);
    expect(count('SELECT count(*) AS n FROM ci_project_pages WHERE project_id = ? AND deleted_at IS NULL', id)).toBe(0);
    expect(count('SELECT count(*) AS n FROM ci_captures WHERE project_id = ?', id)).toBe(0);
    expect(count('SELECT count(*) AS n FROM ci_screenshots WHERE project_id = ?', id)).toBe(0);
    expect(count("SELECT count(*) AS n FROM ci_purges WHERE project_id = ? AND reason = 'project-deleted'", id)).toBe(1);
    // The shared version and screenshot stay; only the file no row names any more is unlinked.
    expect(count('SELECT count(*) AS n FROM ci_captures WHERE project_id = ?', other)).toBe(1);
    expect(count('SELECT count(*) AS n FROM ci_versions WHERE page_url = ?', B)).toBe(1);
    expect(unlinked).toEqual([sha('png only here')]);
    expect(files.unlink).toHaveBeenCalledOnce();
    // Gone: a second delete finds nothing.
    expect(await service.remove(id)).toEqual({ status: 'refused', reason: 'not-found' });
  });

  test('delete-project-unlinks-only-unreferenced', async () => {
    // A row naming the file again between the purge and the unlink keeps it: each hash is checked again first.
    const first = setup();
    const id = await created(first.service, 'To delete');
    await screenshot(first.repo, id, A, 'png raced');
    const isHashReferenced = vi.fn(async (_hash: string) => true);
    const second = setup({ store: Object.assign(Object.create(first.repo) as ChangeIntelRepository, { isHashReferenced }) });
    expect(await second.service.remove(id)).toMatchObject({ status: 'deleted', purged: { screenshots: 1 } });
    expect(isHashReferenced).toHaveBeenCalledWith(sha('png raced'));
    expect(second.files.unlink).not.toHaveBeenCalled();
  });

  test('deleted-project-purge-is-retried', async () => {
    // The purge fails as the project is deleted: deleted (and said so), its rows kept for now.
    const first = setup();
    const id = await created(first.service, 'To delete');
    await capture(first.repo, id, A, 'one');
    await screenshot(first.repo, id, A, 'png left');
    const failing = Object.assign(Object.create(first.repo) as ChangeIntelRepository, {
      executePurge: vi.fn(async () => {
        throw Object.assign(new Error('disk full'), { code: 'SQLITE_FULL' });
      }),
    });
    const broken = setup({ store: failing });
    expect(await broken.service.remove(id)).toEqual({ status: 'deleted', purged: null });
    expect(first.count('SELECT count(*) AS n FROM ci_captures WHERE project_id = ?', id)).toBe(1);
    expect(await first.repo.deletedProjectsWithRows()).toEqual([id]);
    // The retry (at startup, and before each run) purges it, and its file goes.
    const retry = setup({ store: first.repo });
    expect(await retry.service.purgeDeleted()).toBe(1);
    expect(first.count('SELECT count(*) AS n FROM ci_captures WHERE project_id = ?', id)).toBe(0);
    expect(first.count('SELECT count(*) AS n FROM ci_screenshots WHERE project_id = ?', id)).toBe(0);
    expect(first.count("SELECT count(*) AS n FROM ci_purges WHERE project_id = ? AND reason = 'project-deleted'", id)).toBe(1);
    expect(retry.unlinked).toEqual([sha('png left')]);
    expect(await retry.service.purgeDeleted()).toBe(0);
    // Starting a run retries it first.
    const deletedProjectsWithRows = vi.fn(async () => [] as string[]);
    const before = setup({ store: Object.assign(Object.create(first.repo) as ChangeIntelRepository, { deletedProjectsWithRows }) });
    await before.service.startRun(id, false);
    expect(deletedProjectsWithRows).toHaveBeenCalledOnce();
  });

  test('api-only-project-delete-retried-after-restart', async () => {
    // Phase 12 Task 4: a project whose only data is SERP API readings; its deletion's purge fails.
    const dir = mkdtempSync(path.join(tmpdir(), 'frost-projects-restart-'));
    let current = openSessionStore({ dir });
    cleanups.push(async () => {
      await current.close();
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    });
    const id = (await current.changeIntel.createProject('API only', tick()))!.id;
    for (let n = 0; n < 2; n++) {
      const at = tick();
      const json = JSON.stringify({ status: 'ready', at });
      expect(await current.changeIntel.appendApiReading({ id: uuidv7(at), projectId: id, searchKey: sha('green tea'), searchKeyVersion: 1, searchParamsJson: canonicalJson(PARAMS), filtersJson: '{}', status: 'ready', packVersion: 3, readingJson: json, pageUrl: 'https://serpapi.com/search.json', observedAt: at, createdAt: at })).toBe(true);
    }
    const failing = Object.assign(Object.create(current.changeIntel) as ChangeIntelRepository, {
      executePurge: vi.fn(async () => {
        throw Object.assign(new Error('disk full'), { code: 'SQLITE_FULL' });
      }),
    });
    expect(await setup({ store: failing }).service.remove(id)).toEqual({ status: 'deleted', purged: null });
    // frost restarts: the deleted project still has its readings, so the startup retry finds it.
    await current.close();
    current = openSessionStore({ dir });
    expect(await current.changeIntel.deletedProjectsWithRows()).toEqual([id]);
    const retry = setup({ store: current.changeIntel });
    expect(await retry.service.purgeDeleted()).toBe(1);
    const raw = new DatabaseSync(current.file, { readOnly: true });
    try {
      expect(Number(raw.prepare('SELECT count(*) AS n FROM ci_serp_readings WHERE project_id = ?').get(id)!['n'])).toBe(0);
      // An API-only purge writes no (synced) `ci_purges` row; its records are the log.
      expect(Number(raw.prepare('SELECT count(*) AS n FROM ci_purges WHERE project_id = ?').get(id)!['n'])).toBe(0);
      expect(Number(raw.prepare("SELECT count(*) AS n FROM ci_serp_api_purges WHERE project_id = ? AND reason = 'project-deleted'").get(id)!['n'])).toBe(2);
    } finally {
      raw.close();
    }
    expect(await current.changeIntel.deletedProjectsWithRows()).toEqual([]);
    expect(await retry.service.purgeDeleted()).toBe(0);
  });

  test('delete-project-asks-first', async () => {
    const { service, confirmDelete, state, count } = setup();
    const id = await created(service, 'Kept');
    confirmDelete.mockResolvedValueOnce(false);
    expect(await service.remove(id)).toEqual({ status: 'refused', reason: 'declined' });
    expect(count('SELECT count(*) AS n FROM ci_projects WHERE id = ? AND deleted_at IS NULL', id)).toBe(1);
    // A project whose run is under way is not deleted (and not asked about).
    state.running = id;
    expect(await service.remove(id)).toEqual({ status: 'refused', reason: 'running' });
    expect(confirmDelete).toHaveBeenCalledOnce();
  });

  test('unfiled-cannot-be-deleted', async () => {
    const { service, confirmDelete, count } = setup();
    expect(await service.remove(UNFILED_PROJECT_ID)).toEqual({ status: 'refused', reason: 'unfiled' });
    expect(confirmDelete).not.toHaveBeenCalled();
    expect(count('SELECT count(*) AS n FROM ci_projects WHERE id = ? AND deleted_at IS NULL', UNFILED_PROJECT_ID)).toBe(1);
  });

  test('start-run-plans-pages-then-queries', async () => {
    const { service, runs } = setup();
    const id = await created(service, 'Guides');
    expect(await service.startRun(id, false)).toEqual({ status: 'refused', reason: 'no-targets' });
    await service.addQuery(id, SEARCH);
    await service.addPage(id, A);
    await service.setRenderProfile(id, PHONE);
    expect(await service.startRun(id, true)).toMatchObject({ status: 'started' });
    expect(runs.start).toHaveBeenCalledExactlyOnceWith({
      projectId: id,
      profile: PHONE,
      screenshot: true,
      scope: 'all',
      targets: [
        { kind: 'page', label: A, url: A, searchParams: null },
        { kind: 'query', label: '“green tea” on Bing (DE, de, mobile)', url: PARAMS.url, searchParams: PARAMS },
      ],
    });
    expect(await service.startRun(uuidv7(tick()), false)).toEqual({ status: 'refused', reason: 'not-found' });
    expect(service.cancelRun()).toBe(true);
    await expect(service.runState(0)).resolves.toBe(IDLE);
    expect(runs.watch).toHaveBeenCalledWith(0);
  });

  // spec: specs/projects.feature.md — Run scope: `searches` plans only the saved searches; none is `no-targets`.
  test('start-run-passes-its-scope', async () => {
    const { service, runs } = setup();
    const id = await created(service, 'Guides');
    await service.addPage(id, A);
    expect(await service.startRun(id, false, 'searches')).toEqual({ status: 'refused', reason: 'no-targets' });
    expect(runs.start).not.toHaveBeenCalled();
    await service.addQuery(id, SEARCH);
    expect(await service.startRun(id, false, 'searches')).toMatchObject({ status: 'started' });
    expect(runs.start).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ projectId: id, scope: 'searches' }));
    expect(runs.start.mock.calls[0]![0].targets.map((target) => target.kind)).toEqual(['page', 'query']);
  });

  // spec: specs/projects.feature.md — Searches in a run (Disclosure first); projects.spec.ts RANK_RUN_DISCLOSURE
  test('rank-run-asks-once-before-first-search-run', async () => {
    const { service, runs, confirmRankRun, settings } = setup();
    const id = await created(service, 'Guides');
    await service.addPage(id, A);
    // A pages-only run never asks.
    expect(await service.startRun(id, false)).toMatchObject({ status: 'started' });
    expect(confirmRankRun).not.toHaveBeenCalled();
    await service.addQuery(id, SEARCH);
    // Cancel starts nothing, and nothing is remembered.
    confirmRankRun.mockResolvedValueOnce(false);
    expect(await service.startRun(id, false)).toEqual({ status: 'refused', reason: 'declined' });
    expect(confirmRankRun).toHaveBeenCalledOnce();
    expect(runs.start).toHaveBeenCalledOnce();
    expect(settings.setRankRunDisclosureAccepted).not.toHaveBeenCalled();
    // Check rankings asks too (a run with search targets); Continue starts it and is remembered.
    expect(await service.startRun(id, false, 'searches')).toMatchObject({ status: 'started' });
    expect(confirmRankRun).toHaveBeenCalledTimes(2);
    expect(runs.start).toHaveBeenCalledTimes(2);
    expect(settings.setRankRunDisclosureAccepted).toHaveBeenCalledOnce();
    expect(settings.stored.accepted).toBe(true);
    // Asked once per install: neither this service nor one made after a restart asks again.
    expect(await service.startRun(id, true)).toMatchObject({ status: 'started' });
    const restarted = setup({ settings });
    const other = await created(restarted.service, 'Other');
    await restarted.service.addQuery(other, SEARCH);
    expect(await restarted.service.startRun(other, false)).toMatchObject({ status: 'started' });
    expect(restarted.confirmRankRun).not.toHaveBeenCalled();
    expect(confirmRankRun).toHaveBeenCalledTimes(2);

    // A setting that cannot be read is not an answer: main asks (fail closed).
    const unread = setup({ settings: { rankRunDisclosureAccepted: vi.fn(async () => Promise.reject(new Error('SQLITE_BUSY'))), setRankRunDisclosureAccepted: vi.fn(async () => true) } });
    const third = await created(unread.service, 'Third');
    await unread.service.addQuery(third, SEARCH);
    unread.confirmRankRun.mockResolvedValueOnce(false);
    expect(await unread.service.startRun(third, false)).toEqual({ status: 'refused', reason: 'declined' });
    expect(unread.runs.start).not.toHaveBeenCalled();

    // One question at a time: a second start while it is open waits for the same answer.
    const pair = setup();
    const fourth = await created(pair.service, 'Fourth');
    await pair.service.addQuery(fourth, SEARCH);
    let answer: (value: boolean) => void = () => undefined;
    pair.confirmRankRun.mockImplementationOnce(() => new Promise<boolean>((resolve) => (answer = resolve)));
    const first = pair.service.startRun(fourth, false);
    const second = pair.service.startRun(fourth, false);
    await vi.waitFor(() => expect(pair.confirmRankRun).toHaveBeenCalledOnce());
    answer(false);
    expect(await first).toEqual({ status: 'refused', reason: 'declined' });
    expect(await second).toEqual({ status: 'refused', reason: 'declined' });
    expect(pair.confirmRankRun).toHaveBeenCalledOnce();
    expect(pair.runs.start).not.toHaveBeenCalled();
  });

  // spec: specs/projects.feature.md — Searches in a run (Task 8 security review rulings: a page that is a result
  // page needs the disclosure; the targets are read again after Continue; an automatic start never asks)
  test('rank-run-disclosure-review-rulings', async () => {
    // A pages-only project whose page is an engine's result page: its run loads a search, so main asks.
    const { service, runs, confirmRankRun, settings, repo } = setup();
    const id = await created(service, 'Pages');
    await service.addPage(id, 'https://www.google.com/search?q=green+tea&gl=de&hl=de');
    confirmRankRun.mockResolvedValueOnce(false);
    expect(await service.startRun(id, false)).toEqual({ status: 'refused', reason: 'declined' });
    expect(confirmRankRun).toHaveBeenCalledOnce();
    expect(runs.start).not.toHaveBeenCalled();

    // What the project holds after Continue is what the run visits (read again once the dialog closed).
    let answer: (value: boolean) => void = () => undefined;
    confirmRankRun.mockImplementationOnce(() => new Promise<boolean>((resolve) => (answer = resolve)));
    const starting = service.startRun(id, false);
    await vi.waitFor(() => expect(confirmRankRun).toHaveBeenCalledTimes(2));
    await service.addPage(id, B);
    answer(true);
    expect(await starting).toMatchObject({ status: 'started' });
    expect(runs.start.mock.calls[0]![0].targets.map((target) => target.url)).toEqual(['https://www.google.com/search?q=green+tea&gl=de&hl=de', B]);
    // A project deleted while the dialog was open: nothing starts.
    settings.stored.accepted = false;
    const gone = await created(service, 'Gone');
    await service.addQuery(gone, SEARCH);
    confirmRankRun.mockImplementationOnce(async () => {
      await repo.tombstoneProject(gone, tick());
      return true;
    });
    expect(await service.startRun(gone, false)).toEqual({ status: 'refused', reason: 'not-found' });
    expect(runs.start).toHaveBeenCalledOnce();

    // An automatic start never opens the disclosure: without a Continue given, `declined`.
    const auto = setup();
    const project = await created(auto.service, 'Auto');
    await auto.service.addQuery(project, SEARCH);
    expect(await auto.service.startAutomaticRun(project)).toEqual({ status: 'refused', reason: 'declined' });
    expect(auto.confirmRankRun).not.toHaveBeenCalled();
    expect(auto.runs.start).not.toHaveBeenCalled();
    auto.settings.stored.accepted = true;
    expect(await auto.service.startAutomaticRun(project)).toMatchObject({ status: 'started' });
    expect(auto.runs.start).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ projectId: project, screenshot: false, scope: 'all' }));
    expect(auto.confirmRankRun).not.toHaveBeenCalled();
  });

  // spec: specs/projects.feature.md — Searches in a run (whole-branch review ruling: a page on an engine's host is a search)
  test('rank-run-asks-for-an-engine-host-page', async () => {
    const { service, runs, confirmRankRun } = setup();
    // Pages on an engine's host that the pack refuses as a result page (another vertical): still disclosed.
    for (const url of ['https://www.google.com/search?q=green+tea&udm=50', 'https://www.google.com/search?q=green+tea&tbm=isch', 'https://duckduckgo.com/?q=green+tea&ia=images', 'https://www.bing.com/search?form=x']) {
      const id = await created(service, url.slice(8, 30));
      await service.addPage(id, url);
      confirmRankRun.mockResolvedValueOnce(false);
      expect(await service.startRun(id, false), url).toEqual({ status: 'refused', reason: 'declined' });
    }
    expect(confirmRankRun).toHaveBeenCalledTimes(4);
    expect(runs.start).not.toHaveBeenCalled();
    // A page on another host never asks, nor one on an engine's host off its result paths (council review).
    for (const url of ['https://example.com/search?q=green+tea&udm=50', 'https://www.google.com/maps/place/x', 'https://duckduckgo.com/about', 'https://www.bing.com/images/search?q=tea']) {
      runs.start.mockClear();
      const own = await created(service, `Own ${url.slice(8, 24)}`);
      await service.addPage(own, url);
      expect(await service.startRun(own, false), url).toMatchObject({ status: 'started' });
      expect(confirmRankRun, url).toHaveBeenCalledTimes(4);
    }
  });

  // spec: specs/projects.feature.md — Cadence (the disclosure before a cadence is first set; Unfiled refuses one)
  test('cadence-asks-the-disclosure-first', async () => {
    const { service, confirmRankRun, settings } = setup();
    const id = await created(service, 'Guides');
    const summary = async () => (await service.list()).projects.find((project) => project.id === id)!;
    expect(await summary()).toMatchObject({ cadence: 'off', autoCapture: false, due: false });
    // Unfiled has no cadence; an unknown project is not found; neither asks.
    expect(await service.setCadence(UNFILED_PROJECT_ID, 'daily')).toEqual({ status: 'refused', reason: 'unfiled' });
    expect(await service.setCadence(uuidv7(tick()), 'daily')).toEqual({ status: 'refused', reason: 'not-found' });
    // Off never asks.
    expect(await service.setCadence(id, 'off')).toEqual({ status: 'ok' });
    expect(confirmRankRun).not.toHaveBeenCalled();
    // Cancel: nothing stored.
    confirmRankRun.mockResolvedValueOnce(false);
    expect(await service.setCadence(id, 'daily')).toEqual({ status: 'refused', reason: 'declined' });
    expect(await summary()).toMatchObject({ cadence: 'off', due: false });
    expect(settings.stored.accepted).toBe(false);
    // Continue: stored and remembered; a project that never ran is due at once (a notice only).
    expect(await service.setCadence(id, 'daily')).toEqual({ status: 'ok' });
    expect(confirmRankRun).toHaveBeenCalledTimes(2);
    expect(settings.stored.accepted).toBe(true);
    expect(await summary()).toMatchObject({ cadence: 'daily', autoCapture: false, due: true });
    expect(ProjectsAnswerSchema.parse(await service.list()).projects.find((project) => project.id === id)).toMatchObject({ cadence: 'daily', due: true });
    // Asked once: another cadence, and the first run with searches, do not ask again.
    expect(await service.setCadence(id, 'weekly')).toEqual({ status: 'ok' });
    await service.addQuery(id, SEARCH);
    expect(await service.startRun(id, false)).toMatchObject({ status: 'started' });
    expect(confirmRankRun).toHaveBeenCalledTimes(2);
    // Starting runs automatically is not offered (AUTO_CAPTURE_AVAILABLE is false): nothing stored.
    expect(await service.setAutoCapture(id, true)).toEqual({ status: 'refused', reason: 'unavailable' });
    expect(await summary()).toMatchObject({ cadence: 'weekly', autoCapture: false });
    expect(confirmRankRun).toHaveBeenCalledTimes(2);
  });

  // spec: specs/projects.feature.md — Cadence (Legal gate L1); capture-schedule.spec.ts RANK_CHECK_AVAILABLE
  test('set-cadence-unavailable-until-cleared', async () => {
    // The shipped flag: no cadence until the owner's L1 note is under docs/research/.
    expect(RANK_CHECK_AVAILABLE).toBe(false);
    const { service, repo, confirmRankRun, settings, runs } = setup({ rankCheckAvailable: RANK_CHECK_AVAILABLE });
    const id = await created(service, 'Guides');
    const summary = async () => (await service.list()).projects.find((project) => project.id === id)!;
    // Every cadence is refused in main, whatever the renderer sends: nothing stored, no disclosure asked.
    for (const cadence of CAPTURE_CADENCES) expect(await service.setCadence(id, cadence), cadence).toEqual({ status: 'refused', reason: 'unavailable' });
    expect(await service.setCadence(UNFILED_PROJECT_ID, 'daily')).toEqual({ status: 'refused', reason: 'unavailable' });
    expect(confirmRankRun).not.toHaveBeenCalled();
    expect(settings.setRankRunDisclosureAccepted).not.toHaveBeenCalled();
    expect((await repo.projectWorkspaces([id])).find((workspace) => workspace.projectId === id)?.cadence ?? 'off').toBe('off');
    expect(await service.setAutoCapture(id, true)).toEqual({ status: 'refused', reason: 'unavailable' });
    // A cadence stored earlier (another build, sync) is never due: the Due notice is not offered.
    expect(await repo.setProjectCadence(id, 'daily')).toBe(true);
    expect(await summary()).toMatchObject({ cadence: 'daily', due: false });
    expect(ProjectsAnswerSchema.parse(await service.list()).projects.every((project) => !project.due)).toBe(true);
    expect((await service.get(id))!.project.due).toBe(false);
    // Capture now on a project with saved searches still asks the disclosure first and starts.
    await service.addQuery(id, SEARCH);
    // "Check rankings" (a `searches` run) is refused in main, whatever the renderer sends: nothing asked or started.
    expect(await service.startRun(id, false, 'searches')).toEqual({ status: 'refused', reason: 'unavailable' });
    expect(confirmRankRun).not.toHaveBeenCalled();
    expect(runs.start).not.toHaveBeenCalled();
    expect(await service.startRun(id, false)).toMatchObject({ status: 'started' });
    expect(confirmRankRun).toHaveBeenCalledOnce();
    expect(runs.start).toHaveBeenCalledOnce();
  });

  // spec: specs/projects.feature.md — A list may be cut; a last capture whose time cannot be used
  test('list-is-cut-not-deleted', async () => {
    const { service, repo, raw } = setup();
    expect(ProjectsAnswerSchema.parse(await service.list()).truncated).toBeUndefined();
    const db = new DatabaseSync(raw.location()!);
    try {
      const insert = db.prepare("INSERT INTO ci_projects (id, name, retention_mode, created_at, updated_at, favorite) VALUES (?, ?, 'forever', ?, ?, 0)");
      for (let i = 0; i < MAX_PROJECTS + 1; i++) insert.run(uuidv7(10_000 + i), `P${i}`, 10_000 + i, 10_000 + i);
      const old = uuidv7(1_000);
      insert.run(old, 'Old', 1_000, 1_000);
      expect(await service.addPage(old, A)).toMatchObject({ status: 'added' });
      const answer = ProjectsAnswerSchema.parse(await service.list());
      expect(answer.truncated).toBe(true);
      expect(answer.projects).toHaveLength(MAX_PROJECTS);
      expect(answer.projects.find((project) => project.id === old)).toMatchObject({ pageCount: 1, lastCapturedAt: null });
      expect(answer.projects.find((project) => project.id === old)?.lastCaptureUnknown).toBeUndefined();
      // The projects holding a page are cut, and said to be, the same way.
      expect(ProjectsAnswerSchema.parse(await service.forPage(A))).toEqual({ projects: [expect.objectContaining({ id: old })] });
      const page = db.prepare('INSERT INTO ci_project_pages (id, project_id, url, created_at, updated_at) VALUES (?, ?, ?, 1000, 1000)');
      const ids = (db.prepare('SELECT id FROM ci_projects WHERE id NOT IN (?, ?)').all(old, UNFILED_PROJECT_ID) as { id: string }[]).map((row) => row.id);
      ids.forEach((id, index) => page.run(uuidv7(50_000 + index), id, A));
      const holding = ProjectsAnswerSchema.parse(await service.forPage(A));
      expect([holding.projects.length, holding.truncated]).toEqual([MAX_PROJECTS, true]);
      // Captured, at no time there is: never "Never", and what else is known stays.
      await capture(repo, old, A, 'one', { createdAt: MAX_DATE_TIME + 1 });
      const detail = ProjectDetailSchema.parse(await service.get(old));
      expect(detail?.project).toMatchObject({ pageCount: 1, lastCapturedAt: null, lastCaptureUnknown: true });
      expect(detail?.pages).toMatchObject([{ url: A, versionCount: 1, lastCapturedAt: null }]);
    } finally {
      db.close();
    }
  });

  test('projects-never-reject', async () => {
    const broken = new Proxy({} as ChangeIntelRepository, {
      get: () => async () => {
        throw Object.assign(new Error('SECRET https://example.com/private'), { code: 'SQLITE_IOERR' });
      },
    });
    const { service, log } = setup({ store: broken });
    const id = uuidv7(tick());
    // Not read is said, never answered as "none".
    expect(await service.list()).toEqual({ projects: [], unread: true });
    expect(await service.get(id)).toBeNull();
    expect(await service.create('Name')).toEqual({ status: 'refused', reason: 'store-failed' });
    expect(await service.rename(id, 'Name')).toEqual({ status: 'refused', reason: 'store-failed' });
    expect(await service.remove(id)).toEqual({ status: 'refused', reason: 'store-failed' });
    expect(await service.addPage(id, A)).toEqual({ status: 'refused', reason: 'store-failed' });
    expect(await service.addQuery(id, SEARCH)).toEqual({ status: 'refused', reason: 'store-failed' });
    expect(await service.forPage(A)).toEqual({ projects: [], unread: true });
    expect(await service.startRun(id, false)).toEqual({ status: 'refused', reason: 'store-failed' });
    expect(await service.setCadence(id, 'daily')).toEqual({ status: 'refused', reason: 'store-failed' });
    // The log says what failed, never the error's message.
    expect(log).toHaveBeenCalled();
    for (const [line] of log.mock.calls) expect(line).not.toContain('SECRET');
  });
});
