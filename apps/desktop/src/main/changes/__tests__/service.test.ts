// Spec: specs/changes.spec.ts (CAPTURE_REFUSALS incl. tab-emulation-on, CAPTURE_BUSY, CAPTURE_STALE_RETRIES), specs/changes.schema.ts
// (RegionAnswerSchema, CHANGES_READ_API), specs/capture-db.spec.ts (UNFILED_PROJECT_ID, MAX_HISTORY_PAGE), specs/capture.spec.ts (DIFF_ENGINE_VERSION),
// specs/rankings.spec.ts (searchIdentityJson), specs/rankings-url.spec.ts (serpFiltersOf), specs/rankings.schema.ts (StoredReadingSchema),
// specs/workspace-db.spec.ts (SEARCH_KEY_VERSION, MAX_SERP_READING_JSON_BYTES)
// Acceptance: specs/rankings.feature.md (The search key and its version: one key function; Scenario:
// capture-then-rank-shares-the-key)
// Acceptance: specs/changes-capture.feature.md (The service; SERP reading; Scenarios: Service)
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { canonicalJson, diffSnapshots } from '@app/change-intel';
import { openSessionStore, uuidv7, type AppendCaptureInput, type SessionStore } from '@app/db';
import type { SeoAuditResponse } from '@app/seo-core';
import { MAX_HISTORY_PAGE, UNFILED_PROJECT_ID } from '@app/specs/capture-db.spec';
import { CAPTURE_LIMITS, DIFF_ENGINE_VERSION, type CaptureSnapshot } from '@app/specs/capture-snapshot.schema';
import { StoredReadingSchema } from '@app/specs/rankings.schema';
import type { SearchParams } from '@app/specs/serp-search-params.schema';
import { SerpSnapshotSchema, type SerpSnapshot } from '@app/specs/serp-snapshot.schema';
import { SERP_RESULT_TYPES } from '@app/specs/serp-selector-pack.spec';
import { MAX_SERP_FILTERS_JSON_BYTES, MAX_SERP_READING_JSON_BYTES, SEARCH_KEY_VERSION } from '@app/specs/workspace-db.spec';
import { CAPTURE_BUSY, CAPTURE_REFUSAL_MESSAGES, CAPTURE_REFUSALS, CHANGES_READ_API, HistoryAnswerSchema, type CaptureAnswer, type RegionAnswer } from '@app/specs/changes.schema';
import { DEFAULT_RENDER_PROFILE, DEFAULT_TAB_OVERRIDES, type AuditRenderProfile, type RenderProfile, type TabOverrides } from '@app/specs/render-profile.spec';
import type { TabState } from '@app/specs/browser.spec';
import { auditOf, readyReading, regionAnswer, regionText } from './fakes';
import { changesTabs, createChangesService, type ChangesServiceDeps } from '../service';
import { savedSearchParams } from '../projects';
import { createRankingsService } from '../rankings';
import { searchKeyOf } from '../search-key';
import { lateSearchParams } from '../serp-params';
import { buildCaptureSnapshot, identityHash, laneKeyFor, sha256Hex } from '../snapshot';

const PAGE = 'https://example.com/guides/tea';
const OTHER = 'https://example.com/other';
const PHONE: RenderProfile = { ...DEFAULT_RENDER_PROFILE, device: 'phone', userAgent: 'googlebot-smartphone' };
const PARAMS: SearchParams = { engine: 'google', engineLabel: 'Google', query: 'green tea', gl: 'de', hl: 'de', device: 'mobile', page: 1, offset: null, url: 'https://www.google.com/search?q=green+tea&gl=de&hl=de' };
const SECRET = 'SECRET PAGE TEXT';

/** One clock for every service and direct append in a test file, so rows are in the order they were made. */
let clock = 1_000_000;
const tick = () => (clock += 1_000);

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

/** A session store on a fresh profile directory, and a second, read-only connection to look at its rows. */
function store(): { opened: SessionStore; raw: DatabaseSync } {
  const dir = mkdtempSync(path.join(tmpdir(), 'frost-changes-'));
  const opened = openSessionStore({ dir });
  const raw = new DatabaseSync(opened.file, { readOnly: true });
  cleanups.push(async () => {
    raw.close();
    // Closed before the directory goes: Windows refuses to delete an open file.
    await opened.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return { opened, raw };
}

const captured = (answer: CaptureAnswer) => {
  if (answer.status !== 'captured') throw new Error(`refused: ${answer.reason}`);
  return answer;
};
const refused = (answer: CaptureAnswer) => (answer.status === 'refused' ? answer.reason : 'captured');

/** The capture's tabs (1 and 2 open, 1 active), a real store, and a region extraction that answers `answer`. */
function setup(deps: Partial<ChangesServiceDeps> = {}) {
  const { opened, raw } = store();
  const state = {
    active: 1 as number | null,
    url: PAGE,
    response: { status: 'ready', url: PAGE, audit: auditOf(PAGE), renderProfile: null } as SeoAuditResponse,
    answer: regionAnswer(PAGE) as unknown,
    params: null as SearchParams | null,
    loadedAt: null as number | null,
    /** The tab's live overrides or its document marker (`ChangesTabs.overridesOn`). */
    overridesOn: false,
    /** The tab's override revision (`ChangesTabs.overridesRevision`). */
    revision: 0,
  };
  const contents = new Map([1, 2].map((id) => [id, { executeJavaScriptInIsolatedWorld: vi.fn(async () => null), getURL: () => state.url }]));
  const extract = vi.fn(async (_contents: unknown): Promise<unknown> => state.answer);
  const log = vi.fn((_message: string) => undefined);
  const service = createChangesService({
    store: opened.changeIntel,
    tabs: {
      activeTabId: () => state.active,
      contentsOf: (tabId) => contents.get(tabId) ?? null,
      getAudit: (tabId) => (contents.has(tabId) ? state.response : { status: 'unavailable', url: '', reason: 'no-tab' }),
      loadedAt: () => state.loadedAt,
      overridesOn: () => state.overridesOn,
      overridesRevision: () => state.revision,
    },
    extract,
    now: tick,
    log,
    searchParamsOf: () => state.params,
    ...deps,
  });
  /** A fresh ready audit of the page (a new `takenAt`), with `title` and the main text `text`. */
  const changePage = (title: string, text: string, renderProfile: AuditRenderProfile | null = null) => {
    state.response = { status: 'ready', url: PAGE, audit: auditOf(PAGE, { titles: [{ text: title, length: title.length }], extractedAt: (clock += 1) }), renderProfile };
    state.answer = regionAnswer(PAGE, { main: regionText(['Main heading', text]) });
  };
  const rows = (table: string, where = '1', ...args: (string | number)[]) => raw.prepare(`SELECT * FROM ${table} WHERE ${where} ORDER BY created_at, id`).all(...args) as Record<string, unknown>[];
  return { service, state, extract, log, opened, raw, rows, changePage, repo: opened.changeIntel, tick };
}

/** A real snapshot of the page with `text` in main, as canonical JSON with its identity hash. */
function storedSnapshot(text: string) {
  const snapshot = buildCaptureSnapshot(auditOf(PAGE), regionAnswer(PAGE, { main: regionText(['Main heading', text]) }), sha256Hex);
  return { snapshot, json: canonicalJson(snapshot), hash: identityHash(snapshot) };
}

/** An append straight into the repository (another writer, or tampered JSON). */
function appendInput(at: number, changes: Partial<AppendCaptureInput>): AppendCaptureInput {
  return {
    captureId: uuidv7(at),
    versionId: uuidv7(at),
    projectId: UNFILED_PROJECT_ID,
    laneKey: laneKeyFor(PAGE, null, null)!,
    pageUrl: PAGE,
    renderProfileJson: null,
    renderProfilePartial: false,
    searchParamsJson: null,
    source: 'manual',
    auditTakenAt: at,
    snapshotJson: '{"version":1}',
    snapshotHash: sha256Hex(`${at}`),
    schemaVersion: 1,
    createdAt: at,
    ...changes,
  };
}

describe('changes service', () => {
  test('capture-needs-a-ready-audit', async () => {
    const { service, state, extract, rows, repo } = setup();
    state.response = { status: 'pending', url: PAGE };
    expect(refused(await service.capture(1))).toBe('no-audit');
    state.response = { status: 'unavailable', url: PAGE, reason: 'timeout' };
    expect(refused(await service.capture(1))).toBe('no-audit');
    // A ready audit of another URL (the tab moved on) is not this page's.
    state.response = { status: 'ready', url: OTHER, audit: auditOf(OTHER) };
    expect(refused(await service.capture(1))).toBe('no-audit');
    state.response = { status: 'ready', url: PAGE, audit: auditOf(PAGE) };
    expect(refused(await service.capture(2))).toBe('not-active');
    expect(refused(await service.capture(3))).toBe('no-tab');
    expect(refused(await service.capture(1, { projectId: uuidv7() }))).toBe('no-project');
    const gone = (await repo.createProject('Gone', 1))!;
    await repo.tombstoneProject(gone.id, 2);
    expect(refused(await service.capture(1, { projectId: gone.id }))).toBe('no-project');
    expect(extract).not.toHaveBeenCalled();

    // The page moved on while it was read: another URL answered, a new audit, or another tab in front.
    state.answer = regionAnswer(OTHER);
    expect(refused(await service.capture(1))).toBe('no-audit');
    extract.mockImplementationOnce(async () => {
      state.response = { status: 'ready', url: PAGE, audit: auditOf(PAGE, { extractedAt: 5 }) };
      return regionAnswer(PAGE);
    });
    expect(refused(await service.capture(1))).toBe('no-audit');
    extract.mockImplementationOnce(async () => {
      state.active = 2;
      return regionAnswer(PAGE);
    });
    expect(refused(await service.capture(1))).toBe('not-active');
    expect(rows('ci_captures')).toEqual([]);

    // The fragment aside, the tab's page is the audit's: captured into Unfiled.
    state.active = 1;
    state.url = `${PAGE}#brewing`;
    state.answer = regionAnswer(`${PAGE}#brewing`);
    const first = captured(await service.capture(1));
    expect(first).toMatchObject({ newVersion: true, changeCount: null });
    expect(rows('ci_captures')).toMatchObject([{ id: first.captureId, version_id: first.versionId, project_id: UNFILED_PROJECT_ID, page_url: PAGE, source: 'manual' }]);
  });

  test('capture-takes-the-audit-completed-meanwhile', async () => {
    const { service, state, extract, rows } = setup();
    // The first audit of a load is followed by the complete one of the same reading: another object, the same `takenAt`.
    state.response = { status: 'ready', url: PAGE, audit: auditOf(PAGE, { extractedAt: 5 }), renderProfile: null };
    const first = buildCaptureSnapshot(state.response.audit, regionAnswer(PAGE), sha256Hex);
    const last = auditOf(PAGE, { extractedAt: 5, titles: [{ text: 'Known at last', length: 13 }] });
    extract.mockImplementationOnce(async () => {
      state.response = { status: 'ready', url: PAGE, audit: last, renderProfile: null };
      return regionAnswer(PAGE);
    });
    captured(await service.capture(1));
    const [version] = rows('ci_versions');
    expect(version!['snapshot_hash']).toBe(identityHash(buildCaptureSnapshot(last, regionAnswer(PAGE), sha256Hex)));
    expect(version!['snapshot_hash']).not.toBe(identityHash(first));
  });

  test('capture-waits-for-a-settled-audit-of-this-load', async () => {
    const { service, state, extract, rows } = setup();
    const takenAt = (state.response as Extract<SeoAuditResponse, { status: 'ready' }>).audit.takenAt;
    // The tab loaded (or reloaded, same URL) after the audit was taken: that audit is the last load's.
    state.loadedAt = takenAt + 1;
    expect(refused(await service.capture(1))).toBe('no-audit');
    state.loadedAt = takenAt;
    expect(refused(await service.capture(1))).toBe('no-audit');
    // A provisional audit (robots.txt still on its way) is not settled.
    state.loadedAt = takenAt - 1;
    const robots = { url: 'https://example.com/robots.txt', status: null, finalUrl: null, redirects: 0, body: new Uint8Array(), truncated: false };
    state.response = { status: 'ready', url: PAGE, audit: auditOf(PAGE, {}, { response: null, robots: { ...robots, outcome: 'pending' } }) };
    expect(refused(await service.capture(1))).toBe('no-audit');
    expect(extract).not.toHaveBeenCalled();
    expect(rows('ci_captures')).toEqual([]);
    // Settled, and taken after the load: captured.
    state.response = { status: 'ready', url: PAGE, audit: auditOf(PAGE, {}, { response: null, robots: { ...robots, outcome: 'unavailable' } }) };
    expect((await service.capture(1)).status).toBe('captured');
  });

  test('long-urls-are-invalid-pages', async () => {
    const { service, state, extract, log } = setup();
    const long = `${PAGE}?q=${'x'.repeat(CAPTURE_LIMITS.maxUrlChars)}`;
    state.url = long;
    state.response = { status: 'ready', url: long, audit: { ...auditOf(PAGE), url: long } };
    expect(refused(await service.capture(1))).toBe('invalid-page');
    expect(extract).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(1);
  });

  test('partial-capture-without-changes-reuses-version', async () => {
    const { service, state, rows } = setup();
    const full = regionAnswer(PAGE);
    full.links = { total: 2, internal: 2, external: 0, nofollow: 0, list: [...full.links.list, { href: 'https://example.com/last', text: 'Last', rel: '', region: 'nav' }] };
    state.answer = full;
    const one = captured(await service.capture(1));
    // The same page, read in part: the last link was not reached. Nothing changed, so no new version.
    state.answer = { ...full, partial: true, links: { ...full.links, list: full.links.list.slice(0, 1) } };
    const two = captured(await service.capture(1));
    expect(two).toMatchObject({ versionId: one.versionId, newVersion: false, changeCount: 0, partial: true });
    expect(one).not.toHaveProperty('partial');
    expect(rows('ci_versions')).toHaveLength(1);
    // A partial capture that did change still makes a version.
    state.answer = { ...full, partial: true, regions: { ...full.regions, main: regionText(['Main heading', 'A new first paragraph.']) } };
    expect(captured(await service.capture(1))).toMatchObject({ newVersion: true, partial: true });
    // Read whole again, it is still compared with a version read in part.
    state.answer = { ...full, regions: { ...full.regions, main: regionText(['Main heading', 'A second first paragraph.']) } };
    expect(captured(await service.capture(1))).toMatchObject({ newVersion: true, partial: true });
  });

  test('project-tombstoned-mid-capture', async () => {
    const { service, extract, repo, rows } = setup();
    const project = (await repo.createProject('Short-lived', 1))!;
    extract.mockImplementationOnce(async () => {
      await repo.tombstoneProject(project.id, 2);
      return regionAnswer(PAGE);
    });
    expect(refused(await service.capture(1, { projectId: project.id }))).toBe('no-project');
    expect(rows('ci_captures')).toEqual([]);
  });

  test('capture-records-profile-and-params', async () => {
    const { service, state, rows, repo } = setup();
    state.response = { status: 'ready', url: PAGE, audit: auditOf(PAGE), renderProfile: { profile: PHONE, partial: true } };
    state.params = PARAMS;
    const one = captured(await service.capture(1));
    const lane = laneKeyFor(PAGE, PHONE, PARAMS);
    expect(rows('ci_captures')).toMatchObject([
      { id: one.captureId, render_profile: canonicalJson(PHONE), render_profile_partial: 1, search_params: canonicalJson(PARAMS), source: 'manual', lane_key: lane, audit_taken_at: (state.response as { audit: { takenAt: number } }).audit.takenAt },
    ]);
    expect(rows('ci_versions')).toMatchObject([{ id: one.versionId, lane_key: lane, render_profile: canonicalJson(PHONE), search_params: canonicalJson(PARAMS), page_url: PAGE }]);
    const history = await service.history({ url: PAGE });
    expect(history.versions).toMatchObject([{ versionId: one.versionId, laneKey: lane, renderProfile: PHONE, searchParams: PARAMS, captureCount: 1, parentVersionId: null, summary: null, changeCount: null }]);

    // A project's capture run passes its source and the query's search parameters.
    const project = (await repo.createProject('Teas', 5))!;
    const query: SearchParams = { ...PARAMS, query: 'oolong', device: 'desktop' };
    const run = captured(await service.capture(1, { projectId: project.id, source: 'project', searchParams: query }));
    expect(rows('ci_captures', 'id = ?', run.captureId)).toMatchObject([{ project_id: project.id, source: 'project', search_params: canonicalJson(query), lane_key: laneKeyFor(PAGE, PHONE, query) }]);
    expect(run.newVersion).toBe(true);
    // A run's capture is of the page its navigation landed on, or none (the user navigated the tab).
    expect(refused(await service.capture(1, { projectId: project.id, source: 'project', searchParams: query, pageUrl: OTHER }))).toBe('no-audit');
    expect(captured(await service.capture(1, { projectId: project.id, source: 'project', searchParams: query, pageUrl: PAGE })).newVersion).toBe(false);
    // Search parameters that do not fit their schema are refused.
    expect(refused(await service.capture(1, { searchParams: { ...PARAMS, extra: 1 } as SearchParams }))).toBe('invalid-page');
    state.params = { ...PARAMS, gl: 'DE' };
    expect(refused(await service.capture(1))).toBe('invalid-page');

    // No profile: `null`, not partial.
    state.params = null;
    state.response = { status: 'ready', url: PAGE, audit: auditOf(PAGE) };
    const plain = captured(await service.capture(1));
    expect(rows('ci_captures', 'id = ?', plain.captureId)).toMatchObject([{ render_profile: null, render_profile_partial: 0, search_params: null, lane_key: laneKeyFor(PAGE, null, null) }]);
  });

  test('capture-records-the-serp-tabs-params', async () => {
    // Phase 3's read API: a ready reading of tab 1's page; tab 1 shows PAGE.
    const serp = { status: 'ready' as string, url: PAGE };
    const snapshot = vi.fn((tabId: number) => ({ status: serp.status, tabId, documentSeq: 1, url: serp.url, readAt: 1, snapshot: { status: 'ready', params: PARAMS } }) as never);
    const late = lateSearchParams();
    const searchParamsOf = vi.fn(late.of);
    const { service, rows } = setup({ searchParamsOf });
    late.bind({ snapshot });
    const serpCapture = captured(await service.capture(1));
    expect(searchParamsOf).toHaveBeenLastCalledWith(1, PAGE);
    expect(rows('ci_captures', 'id = ?', serpCapture.captureId)).toMatchObject([{ search_params: canonicalJson(PARAMS), lane_key: laneKeyFor(PAGE, null, PARAMS) }]);
    // The tab is no result page (or the reading is of another page): none.
    serp.status = 'not-serp';
    const plain = captured(await service.capture(1));
    expect(rows('ci_captures', 'id = ?', plain.captureId)).toMatchObject([{ search_params: null, lane_key: laneKeyFor(PAGE, null, null) }]);
    serp.status = 'ready';
    serp.url = OTHER;
    expect(rows('ci_captures', 'id = ?', captured(await service.capture(1)).captureId)).toMatchObject([{ search_params: null }]);
  });

  test('one-search-shares-a-lane', async () => {
    const { service, state, rows, repo } = setup();
    const project = (await repo.createProject('Teas', 5))!;
    // A run's capture of the search (its parameters given), then a manual one the SERP service reads the same.
    const run = captured(await service.capture(1, { projectId: project.id, source: 'project', searchParams: PARAMS, pageUrl: PAGE }));
    state.params = { ...PARAMS };
    const manual = captured(await service.capture(1));
    expect(run.newVersion).toBe(true);
    expect(manual.newVersion).toBe(false);
    expect(manual.versionId).toBe(run.versionId);
    const lanes = rows('ci_captures').map((row) => row.lane_key);
    expect(lanes).toEqual([laneKeyFor(PAGE, null, PARAMS), laneKeyFor(PAGE, null, PARAMS)]);
    expect(rows('ci_versions')).toHaveLength(1);
  });

  /** The tab shows result page `url`: its audit and regions are of it. */
  const onSerp = (state: ReturnType<typeof setup>['state'], url: string) => {
    state.url = url;
    state.response = { status: 'ready', url, audit: auditOf(url), renderProfile: null };
    state.answer = regionAnswer(url);
  };
  /** A setup whose SERP reading of the tab is `reading.current`. */
  const serpSetup = (deps: Partial<ChangesServiceDeps> = {}) => {
    const reading = { current: null as unknown };
    const readingOf = vi.fn((_tabId: number, _pageUrl: string) => reading.current as SerpSnapshot | null);
    return { ...setup({ readingOf, ...deps }), reading, readingOf };
  };
  const SERP = 'https://www.google.com/search?q=green+tea&gl=de&hl=de&tbs=QDR:w&ei=abc';
  /** The search key main stores: the one function the capture and the rankings share (`search-key.ts`). */
  const keyOf = (params: SearchParams, filters: Record<string, string>) => searchKeyOf(params, filters)!;

  test('capture-records-serp-reading', async () => {
    const t = serpSetup();
    onSerp(t.state, SERP);
    t.state.params = PARAMS;
    t.reading.current = readyReading(PARAMS);
    // Asked only after the second look at the tab: a page that changed during the extraction asks for none.
    t.extract.mockImplementationOnce(async () => {
      t.state.response = { status: 'ready', url: SERP, audit: auditOf(SERP, { extractedAt: (clock += 1) }), renderProfile: null };
      return regionAnswer(SERP);
    });
    expect(refused(await t.service.capture(1))).toBe('no-audit');
    expect(t.readingOf).not.toHaveBeenCalled();
    const one = captured(await t.service.capture(1));
    // Asked of the tab and its page (stored form), once, after the extraction.
    expect(t.readingOf).toHaveBeenCalledExactlyOnceWith(1, SERP);
    expect(t.readingOf.mock.invocationCallOrder[0]).toBeGreaterThan(t.extract.mock.invocationCallOrder.at(-1)!);
    const [capture] = t.rows('ci_captures');
    expect(t.rows('ci_serp_readings')).toMatchObject([
      {
        project_id: UNFILED_PROJECT_ID,
        capture_id: one.captureId,
        source: 'capture',
        search_key: keyOf(PARAMS, { tbs: 'qdr:w' }),
        search_key_version: SEARCH_KEY_VERSION,
        search_params: canonicalJson(PARAMS),
        filters: '{"tbs":"qdr:w"}',
        page_url: SERP,
        status: 'ready',
        pack_version: 3,
        reading: canonicalJson(readyReading(PARAMS)),
        observed_at: capture!.created_at,
      },
    ]);
    // The capture's parameters are the reading's; it reads back as a valid stored reading.
    expect(capture!.search_params).toBe(canonicalJson(PARAMS));
    const [stored] = await t.repo.readings({ projectId: UNFILED_PROJECT_ID, limit: 10 });
    const row = StoredReadingSchema.parse({
      id: stored!.id,
      projectId: stored!.projectId,
      captureId: stored!.captureId,
      source: stored!.source,
      searchKey: stored!.searchKey,
      searchKeyVersion: stored!.searchKeyVersion,
      params: JSON.parse(stored!.searchParamsJson),
      filters: JSON.parse(stored!.filtersJson),
      pageUrl: stored!.pageUrl,
      status: stored!.status,
      packVersion: stored!.packVersion,
      snapshot: JSON.parse(stored!.readingJson),
      observedAt: stored!.observedAt,
    });
    expect(row.snapshot).toEqual(readyReading(PARAMS));

    // An unreadable page with its parameters is a reading too (one more capture of the same version).
    t.reading.current = { status: 'unreadable', reason: 'no-results', params: PARAMS, packVersion: 3 };
    t.state.response = { status: 'ready', url: SERP, audit: auditOf(SERP, { extractedAt: (clock += 1) }), renderProfile: null };
    const two = captured(await t.service.capture(1));
    expect(two.newVersion).toBe(false);
    expect(t.rows('ci_serp_readings', 'capture_id = ?', two.captureId)).toMatchObject([{ status: 'unreadable', pack_version: 3, search_key: keyOf(PARAMS, { tbs: 'qdr:w' }) }]);

    // A run's capture of the search (its parameters given) stores its reading in the project.
    const project = (await t.repo.createProject('Teas', 5))!;
    t.reading.current = readyReading(PARAMS);
    const run = captured(await t.service.capture(1, { projectId: project.id, source: 'project', searchParams: PARAMS, pageUrl: SERP }));
    expect(t.rows('ci_serp_readings', 'capture_id = ?', run.captureId)).toMatchObject([{ project_id: project.id, status: 'ready' }]);
    // Exactly one reading per capture.
    expect(t.rows('ci_serp_readings')).toHaveLength(t.rows('ci_captures').length);
    expect(t.log).not.toHaveBeenCalled();
  });

  // spec: specs/rankings.feature.md — The search key and its version (one key function; capture-then-rank-shares-the-key)
  test('capture-then-rank-shares-the-key', async () => {
    // A project's saved search, through the one saved-search path.
    const saved = savedSearchParams({ engine: 'google', query: 'green tea', country: 'de', language: 'de', device: 'desktop' })!;
    const t = serpSetup();
    const project = (await t.repo.createProject('Teas', tick()))!;
    const query = (await t.repo.addQuery(project.id, saved.query, canonicalJson(saved), tick()))!;
    // The tab shows that search's result page, read ready: a capture into the project stores its reading.
    onSerp(t.state, saved.url);
    t.state.params = saved;
    t.reading.current = readyReading(saved);
    const answer = captured(await t.service.capture(1, { projectId: project.id }));
    const [reading] = t.rows('ci_serp_readings', 'capture_id = ?', answer.captureId);
    expect(reading).toMatchObject({ project_id: project.id, search_key: searchKeyOf(saved, {}) });
    // The rankings read files it under the saved search's own row: that row's latest point is this reading.
    const rankings = createRankingsService({ store: t.repo, now: tick });
    const table = await rankings.table(project.id, 'all', null);
    if (table.status !== 'ok') throw new Error(`refused: ${table.reason}`);
    expect(table.rows).toHaveLength(1);
    const [row] = table.rows;
    expect(row!.saved).toMatchObject({ id: query.id });
    expect(row!.searchKey).toBe(reading!.search_key);
    expect(row!.latest?.readingId).toBe(reading!.id);
    expect(row!.points.map((point) => point.readingId)).toEqual([reading!.id]);
  });

  test('capture-without-reading-still-captures', async () => {
    const t = serpSetup();
    onSerp(t.state, SERP);
    t.state.params = PARAMS;
    /** A capture of the page with the tab's reading `reading`: captured, no reading, one log line without page text. */
    const withoutReading = async (reading: unknown, why: RegExp) => {
      t.reading.current = reading;
      t.log.mockClear();
      const answer = captured(await t.service.capture(1));
      expect(t.rows('ci_captures', 'id = ?', answer.captureId)).toHaveLength(1);
      expect(t.rows('ci_serp_readings', 'capture_id = ?', answer.captureId)).toEqual([]);
      expect(t.log).toHaveBeenCalledTimes(1);
      const [line] = t.log.mock.calls[0]!;
      expect(line).toMatch(why);
      for (const text of ['green', 'tea', 'google', 'example', '€', 'Green tea guide']) expect(line).not.toContain(text);
    };
    // Not read yet (pending), or read for another search (a lagging reload).
    await withoutReading(null, /^changes: SERP reading not recorded: /);
    await withoutReading(readyReading({ ...PARAMS, gl: 'us', url: 'https://www.google.com/search?q=green+tea&gl=us&hl=de' }), /another search/);
    // A reading that does not fit SerpSnapshotSchema.
    await withoutReading({ ...readyReading(PARAMS), results: [] }, /SerpSnapshotSchema/);
    // A valid reading past MAX_SERP_READING_JSON_BYTES.
    const long = '€'.repeat(2_000);
    const many = Array.from({ length: 100 }, (_, i) => ({ rank: i + 1, type: 'organic' as const, position: i + 1, featureSlot: null, title: '€'.repeat(300), url: `https://example.com/${long}`, redirected: false, domain: 'example.com' }));
    const counts = Object.fromEntries(SERP_RESULT_TYPES.map((type) => [type, type === 'organic' ? 100 : 0])) as Extract<SerpSnapshot, { status: 'ready' }>['composition']['counts'];
    const huge = SerpSnapshotSchema.parse(
      readyReading(PARAMS, {
        results: many,
        composition: { counts, features: [] },
        ownership: { page: 1, organic: 100, complete: true, domains: [{ domain: 'example.com', count: 100, share: 1, positions: many.map((result) => result.position), best: 1 }] },
      }),
    );
    expect(Buffer.byteLength(canonicalJson(huge), 'utf8')).toBeGreaterThan(MAX_SERP_READING_JSON_BYTES);
    await withoutReading(huge, /reading is too large/);
    // Filters past MAX_SERP_FILTERS_JSON_BYTES: never cut to fit (that would merge series), so no reading.
    onSerp(t.state, `${SERP}&num=${'1'.repeat(MAX_SERP_FILTERS_JSON_BYTES)}`);
    await withoutReading(readyReading(PARAMS), /filters are too large/);
    onSerp(t.state, SERP);
    // Said only once the capture is stored: a capture the store refuses logs its own failure only.
    t.reading.current = null;
    t.log.mockClear();
    vi.spyOn(t.repo, 'appendCapture').mockResolvedValueOnce(null);
    expect(refused(await t.service.capture(1))).toBe('store-failed');
    expect(t.log).toHaveBeenCalledTimes(1);
    expect(t.log.mock.calls[0]![0]).not.toMatch(/SERP reading/);
    // With a reading again, it is stored.
    t.reading.current = readyReading(PARAMS);
    const last = captured(await t.service.capture(1));
    expect(t.rows('ci_serp_readings', 'capture_id = ?', last.captureId)).toHaveLength(1);
  });

  test('filtered-serp-is-its-own-series', async () => {
    const t = serpSetup();
    t.state.params = PARAMS;
    t.reading.current = readyReading(PARAMS);
    const keys: unknown[] = [];
    const captureOf = async (url: string) => {
      onSerp(t.state, url);
      const answer = captured(await t.service.capture(1));
      keys.push(t.rows('ci_serp_readings', 'capture_id = ?', answer.captureId)[0]?.search_key);
      return answer;
    };
    // "Past week", then the same search without the filter: one lane (Phase 3's canonical URL), two series.
    const week = await captureOf(SERP);
    const plain = await captureOf('https://www.google.com/search?q=green+tea&gl=de&hl=de&ei=abc');
    // The engine's tracking parameters change nothing.
    const tracked = await captureOf('https://www.google.com/search?q=green+tea&gl=de&hl=de&ei=xyz&sclient=gws');
    const lanes = [week, plain, tracked].map((answer) => t.rows('ci_captures', 'id = ?', answer.captureId)[0]!.lane_key);
    expect(new Set(lanes)).toEqual(new Set([laneKeyFor(SERP, null, PARAMS)]));
    // Another engine host is another series.
    const de: SearchParams = { ...PARAMS, url: 'https://www.google.de/search?q=green+tea&gl=de&hl=de' };
    t.state.params = de;
    t.reading.current = readyReading(de);
    await captureOf('https://www.google.de/search?q=green+tea&gl=de&hl=de');
    expect(keys).toEqual([keyOf(PARAMS, { tbs: 'qdr:w' }), keyOf(PARAMS, {}), keyOf(PARAMS, {}), keyOf(de, {})]);
    expect(new Set(keys).size).toBe(3);
  });

  test('non-serp-capture-has-no-reading', async () => {
    const t = serpSetup();
    t.reading.current = readyReading(PARAMS);
    // A page without search parameters asks for no reading, stores none and logs nothing.
    const plain = captured(await t.service.capture(1));
    expect(t.rows('ci_captures', 'id = ?', plain.captureId)).toMatchObject([{ search_params: null }]);
    expect(t.readingOf).not.toHaveBeenCalled();
    expect(t.rows('ci_serp_readings')).toEqual([]);
    expect(t.log).not.toHaveBeenCalled();
    // A service without a read API bound records captures as before.
    const unbound = setup();
    onSerp(unbound.state, SERP);
    unbound.state.params = PARAMS;
    captured(await unbound.service.capture(1));
    expect(unbound.rows('ci_serp_readings')).toEqual([]);
  });

  test('unchanged-page-reuses-version', async () => {
    const { service, state, rows } = setup();
    const one = captured(await service.capture(1));
    // A fresh audit of the same page (another `takenAt`): the same version.
    state.response = { status: 'ready', url: PAGE, audit: auditOf(PAGE, { extractedAt: 1_770_000_000_000 }) };
    const two = captured(await service.capture(1));
    expect(two).toEqual({ status: 'captured', captureId: two.captureId, versionId: one.versionId, newVersion: false, changeCount: 0 });
    expect(rows('ci_versions')).toHaveLength(1);
    expect(rows('ci_captures')).toHaveLength(2);
    expect(rows('ci_diffs')).toEqual([]);
    expect((await service.history({ url: PAGE })).versions).toMatchObject([{ versionId: one.versionId, captureCount: 2 }]);
  });

  test('capture-reports-its-project', async () => {
    // Retention hears of each capture saved into a project (Unfiled by default); a refused one says nothing.
    const { service, state, repo } = setup();
    const reported: string[] = [];
    service.onCaptured((projectId) => reported.push(projectId));
    captured(await service.capture(1));
    const project = await repo.createProject('Tea', 1_000);
    state.response = { status: 'ready', url: PAGE, audit: auditOf(PAGE, { extractedAt: 1_770_000_000_000 }) };
    captured(await service.capture(1, { projectId: project!.id }));
    state.active = 2;
    expect(await service.capture(1)).toMatchObject({ status: 'refused' });
    expect(reported).toEqual([UNFILED_PROJECT_ID, project!.id]);
  });

  test('changed-page-stores-diff', async () => {
    const { service, rows, changePage } = setup();
    const one = captured(await service.capture(1));
    changePage('Green tea, brewed better', 'A first paragraph about green tea.');
    const two = captured(await service.capture(1));
    expect(two.newVersion).toBe(true);
    const [before, after] = [(await service.version({ versionId: one.versionId }))!, (await service.version({ versionId: two.versionId }))!];
    const expected = diffSnapshots(before, after);
    expect(expected.changeCount).toBeGreaterThan(0);
    expect(two.changeCount).toBe(expected.changeCount);
    expect(rows('ci_diffs')).toMatchObject([
      { from_version_id: one.versionId, to_version_id: two.versionId, engine_version: DIFF_ENGINE_VERSION, diff: canonicalJson(expected), summary: canonicalJson(expected.summary), change_count: expected.changeCount },
    ]);
    expect(expected.changes.some((change) => change.region === 'head' && change.field === 'title')).toBe(true);
    expect(expected.changes.some((change) => change.region === 'main' && change.field === 'text' && change.kind === 'changed')).toBe(true);
    const history = await service.history({ url: PAGE });
    expect(history.versions.map((v) => v.versionId)).toEqual([two.versionId, one.versionId]);
    expect(history.versions[0]).toMatchObject({ parentVersionId: one.versionId, summary: expected.summary, changeCount: expected.changeCount });
    expect(history.versions[1]).toMatchObject({ parentVersionId: null, summary: null, changeCount: null });
    expect(await service.diff({ fromVersionId: one.versionId, toVersionId: two.versionId })).toEqual(expected);
  });

  test('stale-head-retries-once', async () => {
    const { opened, rows, service } = setup();
    const real = opened.changeIntel;
    const one = captured(await service.capture(1));
    // Another writer makes a new version between this capture's head read and its append.
    const other = storedSnapshot('Written by someone else.');
    let raced = false;
    const appendCapture = vi.fn(async (input: AppendCaptureInput) => {
      if (!raced) {
        raced = true;
        const at = tick();
        const diff = { id: uuidv7(at), fromVersionId: one.versionId, engineVersion: DIFF_ENGINE_VERSION, diffJson: '{"x":1}', summaryJson: '{"x":1}', changeCount: 1 };
        await real.appendCapture(appendInput(at, { snapshotJson: other.json, snapshotHash: other.hash, diff }));
      }
      return real.appendCapture(input);
    });
    const racing = setup({ store: { ...real, appendCapture } });
    racing.changePage('Retitled', 'A first paragraph about green tea.');
    const two = captured(await racing.service.capture(1));
    expect(appendCapture).toHaveBeenCalledTimes(2);
    const versions = rows('ci_versions');
    expect(versions).toHaveLength(3);
    expect(versions[2]).toMatchObject({ id: two.versionId, parent_version_id: versions[1]!.id });
    expect(rows('ci_diffs', 'to_version_id = ?', two.versionId)).toMatchObject([{ from_version_id: versions[1]!.id }]);

    // A lane that keeps moving: two stale appends, then `store-failed`.
    const stale = vi.fn(async () => ({ status: 'stale' }) as const);
    const stuck = setup({ store: { ...real, appendCapture: stale } });
    stuck.changePage('Again', 'Another text.');
    expect(refused(await stuck.service.capture(1))).toBe('store-failed');
    expect(stale).toHaveBeenCalledTimes(2);
    expect(stuck.log).toHaveBeenCalledTimes(1);
  });

  test('unreadable-head-diffs-from-empty', async () => {
    const { service, repo, rows } = setup();
    // The lane's head does not read back as a snapshot (another snapshot version, or tampered).
    const head = appendInput(tick(), { snapshotJson: '{"version":1,"bogus":true}' });
    expect(await repo.appendCapture(head)).toMatchObject({ status: 'appended', newVersion: true });
    const next = captured(await service.capture(1));
    expect(next.newVersion).toBe(true);
    const snapshot = (await service.version({ versionId: next.versionId }))!;
    const expected = diffSnapshots(null, snapshot);
    expect(next.changeCount).toBe(expected.changeCount);
    expect(expected.changes.every((change) => change.kind === 'added')).toBe(true);
    expect(rows('ci_diffs')).toMatchObject([{ from_version_id: head.versionId, to_version_id: next.versionId, diff: canonicalJson(expected) }]);
    expect(await service.version({ versionId: head.versionId })).toBeNull();
  });

  test('capture-busy-per-tab', async () => {
    const { service, state, extract } = setup();
    let release: (value: unknown) => void = () => undefined;
    extract.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    const first = service.capture(1);
    await vi.waitFor(() => expect(extract).toHaveBeenCalledOnce());
    expect(await service.capture(1)).toEqual({ status: 'refused', reason: CAPTURE_BUSY });
    // Another tab is not busy (it is refused for its own reason).
    expect(refused(await service.capture(2))).toBe('not-active');
    release(state.answer);
    expect((await first).status).toBe('captured');
    expect((await service.capture(1)).status).toBe('captured');
    // A refused capture frees the tab too.
    extract.mockRejectedValueOnce(new Error('gone'));
    expect(refused(await service.capture(1))).toBe('extract-failed');
    expect((await service.capture(1)).status).toBe('captured');
  });

  test('capture-never-rejects', async () => {
    const failing = async (deps: Partial<ChangesServiceDeps>, prepare?: (t: ReturnType<typeof setup>) => void) => {
      const t = setup(deps);
      prepare?.(t);
      const answer = await t.service.capture(1);
      expect(t.log, JSON.stringify(t.log.mock.calls)).toHaveBeenCalledTimes(1);
      expect(t.log.mock.calls[0]![0]).not.toContain(SECRET);
      return refused(answer);
    };
    expect(await failing({}, (t) => t.extract.mockRejectedValueOnce(new Error(`Uncaught ${SECRET}`)))).toBe('extract-failed');
    expect(await failing({ extractTimeoutMs: 20 }, (t) => t.extract.mockImplementationOnce(() => new Promise(() => undefined)))).toBe('extract-failed');
    expect(await failing({}, (t) => (t.state.answer = { ...regionAnswer(PAGE), headings: [{ level: 1, text: SECRET.repeat(100), region: 'main' }] }))).toBe('extract-failed');
    const throwing = (name: 'appendCapture' | 'latestVersion' | 'project') => (t: ReturnType<typeof setup>) => {
      vi.spyOn(t.repo, name).mockRejectedValue(Object.assign(new Error(`Failed query: insert … params: ${SECRET}`), { code: 'ERR_SQLITE_ERROR' }));
    };
    expect(await failing({}, throwing('appendCapture'))).toBe('store-failed');
    expect(await failing({}, throwing('latestVersion'))).toBe('store-failed');
    expect(await failing({}, throwing('project'))).toBe('store-failed');
    const audit = setup();
    const broken = setup({
      tabs: {
        activeTabId: () => 1,
        contentsOf: () => ({ executeJavaScriptInIsolatedWorld: async () => null, getURL: () => PAGE }),
        getAudit: () => {
          throw new Error('controller gone');
        },
        loadedAt: () => null,
      },
    });
    await expect(broken.service.capture(1)).resolves.toEqual({ status: 'refused', reason: 'no-audit' });
    expect(broken.log).toHaveBeenCalledTimes(1);
    // Reads never reject either.
    vi.spyOn(audit.repo, 'history').mockRejectedValue(new Error('closed'));
    vi.spyOn(audit.repo, 'version').mockRejectedValue(new Error('closed'));
    vi.spyOn(audit.repo, 'pages').mockRejectedValue(new Error('closed'));
    vi.spyOn(audit.repo, 'screenshots').mockRejectedValue(new Error('closed'));
    // An empty answer of a failed read says so: it is not "nothing was captured".
    await expect(audit.service.history({ url: PAGE })).resolves.toEqual({ versions: [], next: null, failed: true });
    await expect(audit.service.listScreenshots({ url: PAGE })).resolves.toEqual({ screenshots: [], next: null, failed: true });
    await expect(audit.service.version({ versionId: uuidv7() })).resolves.toBeNull();
    await expect(audit.service.diff({ fromVersionId: uuidv7(), toVersionId: uuidv7() })).resolves.toEqual({ failed: true });
    await expect(audit.service.pages({})).resolves.toEqual({ pages: [] });
  });

  test('region-answer-is-validated', async () => {
    const { service, state, rows } = setup();
    const good = regionAnswer(PAGE);
    const tooMany = regionText(Array.from({ length: CAPTURE_LIMITS.maxBlocksPerRegion + 1 }, (_, i) => `Block ${i}`));
    const answers: unknown[] = [
      'garbage',
      null,
      {},
      [],
      { ...good, extra: 1 },
      { ...good, regions: { ...good.regions, main: tooMany } },
      { ...good, regions: { ...good.regions, main: { ...regionText(['a']), text: 'not the blocks' } } },
      { ...good, regions: { ...good.regions, main: { ...regionText(['a']), text: 'x'.repeat(CAPTURE_LIMITS.maxHashedRegionChars + 1), truncated: true } } },
      { ...good, links: { ...good.links, internal: 5 } },
      { ...good, headings: [{ level: 7, text: 'h', region: 'main' }] },
      { ...good, headings: [{ level: 1, text: 'h', region: 'sidebar' }] },
      { ...good, links: { ...good.links, list: Array.from({ length: CAPTURE_LIMITS.maxLinks + 1 }, () => good.links.list[0]) } },
    ];
    for (const answer of answers) {
      state.answer = answer;
      expect(refused(await service.capture(1)), JSON.stringify(answer)?.slice(0, 80)).toBe('extract-failed');
    }
    expect(rows('ci_captures')).toEqual([]);
    state.answer = good satisfies RegionAnswer;
    expect((await service.capture(1)).status).toBe('captured');
  });

  test('diff-needs-same-lane', async () => {
    const { service, state, changePage } = setup();
    const v1 = captured(await service.capture(1));
    changePage('Second title', 'Second text about tea.');
    const v2 = captured(await service.capture(1));
    changePage('Third title', 'Third text about tea.');
    const v3 = captured(await service.capture(1));
    // Same page, a phone profile: another lane.
    state.response = { ...(state.response as Extract<SeoAuditResponse, { status: 'ready' }>), renderProfile: { profile: PHONE, partial: false } };
    const p1 = captured(await service.capture(1));
    expect(p1.newVersion).toBe(true);
    const snap = async (id: string) => (await service.version({ versionId: id })) as CaptureSnapshot;
    const [s1, s2, s3] = [await snap(v1.versionId), await snap(v2.versionId), await snap(v3.versionId)];
    expect(await service.diff({ fromVersionId: v1.versionId, toVersionId: v2.versionId })).toEqual(diffSnapshots(s1, s2));
    // A pair with no stored diff is computed, either way round.
    expect(await service.diff({ fromVersionId: v1.versionId, toVersionId: v3.versionId })).toEqual(diffSnapshots(s1, s3));
    expect(await service.diff({ fromVersionId: v3.versionId, toVersionId: v1.versionId })).toEqual(diffSnapshots(s3, s1));
    // Two lanes, or a missing version: nothing.
    expect(await service.diff({ fromVersionId: v3.versionId, toVersionId: p1.versionId })).toBeNull();
    expect(await service.diff({ fromVersionId: v1.versionId, toVersionId: uuidv7() })).toBeNull();
    expect((await service.history({ url: PAGE })).versions.map((v) => v.versionId)).toEqual([p1.versionId, v3.versionId, v2.versionId, v1.versionId]);
  });

  test('tampered-json-is-skipped', async () => {
    const { service, repo, rows } = setup();
    const one = captured(await service.capture(1));
    // Another lane's rows written with JSON that does not fit its schema: skipped by history.
    const odd = (renderProfileJson: string | null, searchParamsJson: string | null) => appendInput(tick(), { laneKey: sha256Hex(`${renderProfileJson}${searchParamsJson}`), renderProfileJson, searchParamsJson });
    const badProfile = odd('{"device":"warp"}', null);
    const badParams = odd(null, '{"engine":"nope"}');
    const badSnapshot = odd(null, null);
    for (const input of [badProfile, badParams, badSnapshot]) expect(await repo.appendCapture(input)).toMatchObject({ status: 'appended' });
    const answer = HistoryAnswerSchema.parse(await service.history({ url: PAGE }));
    expect(answer.versions.map((v) => v.versionId)).toEqual([badSnapshot.versionId, one.versionId]);
    expect(answer.skipped).toBe(true);
    // A snapshot that does not parse reads as nothing.
    expect(await service.version({ versionId: badSnapshot.versionId })).toBeNull();

    // A stored diff that does not parse, or is of another engine, is computed afresh.
    const next = storedSnapshot('A text written elsewhere.');
    for (const [engineVersion, diffJson] of [
      [DIFF_ENGINE_VERSION, '{"bad":1}'],
      [DIFF_ENGINE_VERSION + 1, canonicalJson(diffSnapshots(null, next.snapshot))],
    ] as const) {
      const at = tick();
      const head = rows('ci_versions', 'lane_key = ?', laneKeyFor(PAGE, null, null)!).at(-1)!;
      const input = appendInput(at, { snapshotJson: canonicalJson({ ...next.snapshot, takenAt: at }), snapshotHash: sha256Hex(`${at}-other`), diff: { id: uuidv7(at), fromVersionId: head.id as string, engineVersion, diffJson, summaryJson: '{"bad":1}', changeCount: 7 } });
      expect(await repo.appendCapture(input)).toMatchObject({ status: 'appended', newVersion: true });
      const before = (await service.version({ versionId: head.id as string }))!;
      const after = (await service.version({ versionId: input.versionId }))!;
      expect(await service.diff({ fromVersionId: head.id as string, toVersionId: input.versionId })).toEqual(diffSnapshots(before, after));
      // Its summary does not parse: history shows no counts for it.
      expect((await service.history({ url: PAGE })).versions.find((v) => v.versionId === input.versionId)).toMatchObject({ summary: null, changeCount: null, summaryUnreadable: true });
    }
  });

  test('history-says-what-was-cut', async () => {
    const { service, state, opened } = setup();
    const link = (i: number) => ({ href: `https://example.com/${i}`, text: `Link ${i}`, rel: '', region: 'main' as const });
    const total = CAPTURE_LIMITS.maxLinks + 1;
    const linked = (heading: string) => {
      const answer = regionAnswer(PAGE);
      state.answer = regionAnswer(PAGE, { main: regionText(['Main heading', heading]) }, { links: { ...answer.links, total, internal: total, external: 0, nofollow: 0, list: Array.from({ length: CAPTURE_LIMITS.maxLinks }, (_, i) => link(i)) } });
    };
    linked('One.');
    const one = captured(await service.capture(1));
    expect(one.partial).toBe(true);
    // Only the link past the cap changed: nothing found, and it says what was read.
    expect(captured(await service.capture(1))).toMatchObject({ newVersion: false, partial: true });
    linked('Two.');
    const two = captured(await service.capture(1));
    expect(two).toMatchObject({ newVersion: true, partial: true });
    const marks = async () => HistoryAnswerSchema.parse(await service.history({ url: PAGE })).versions.map((v) => [v.versionId, v.partial]);
    expect(await marks()).toEqual([[two.versionId, true], [one.versionId, undefined]]);
    const pair = { fromVersionId: one.versionId, toVersionId: two.versionId };
    expect(await service.diff(pair)).toMatchObject({ partial: true });
    // Stored by a frost that did not count a capped list as cut: the opened comparison still says so.
    const writable = new DatabaseSync(opened.file);
    writable.exec(`DROP TRIGGER ci_diffs_no_update; UPDATE ci_diffs SET diff = replace(diff, '"partial":true', '"partial":false')`);
    writable.close();
    // (The list reads only the stored mark: `changes-panel.feature.md`, History.)
    expect(await marks()).toEqual([[two.versionId, undefined], [one.versionId, undefined]]);
    expect(await service.diff(pair)).toMatchObject({ partial: true });
  });

  test('read-api-schemas-parse-answers', async () => {
    const { service, changePage } = setup();
    const one = captured(await service.capture(1));
    changePage('Another title', 'Another text.');
    const two = captured(await service.capture(1));
    for (const [name, operation] of Object.entries(CHANGES_READ_API)) {
      expect(operation.description.length, name).toBeGreaterThan(20);
      expect(typeof operation.input.parse, name).toBe('function');
      expect(typeof operation.output.parse, name).toBe('function');
    }
    const inputs = {
      listPages: [{}, { projectId: UNFILED_PROJECT_ID, limit: 1 }],
      history: [{ url: PAGE }, { url: PAGE, limit: 1 }],
      getVersion: [{ versionId: one.versionId }, { versionId: uuidv7() }],
      diff: [
        { fromVersionId: one.versionId, toVersionId: two.versionId },
        { fromVersionId: two.versionId, toVersionId: uuidv7() },
      ],
    };
    const answers: Record<string, unknown[]> = {};
    for (const [name, list] of Object.entries(inputs) as [keyof typeof CHANGES_READ_API, unknown[]][]) {
      for (const input of list) {
        const parsed = CHANGES_READ_API[name].input.parse(input) as never;
        const answer = await service[name](parsed);
        expect(CHANGES_READ_API[name].output.safeParse(answer).success, `${name} ${JSON.stringify(input)}`).toBe(true);
        (answers[name] ??= []).push(answer);
      }
    }
    expect(answers.listPages![0]).toMatchObject({ pages: [{ url: PAGE, captureCount: 2 }] });
    const page = answers.history![1] as { versions: unknown[]; next: unknown };
    expect(page.versions).toHaveLength(1);
    expect(await service.history({ url: PAGE, cursor: page.next as never })).toMatchObject({ versions: [{ versionId: one.versionId }], next: null });
    expect(answers.getVersion).toEqual([await service.version({ versionId: one.versionId }), null]);
    expect(answers.diff![1]).toBeNull();
    // Strict inputs (these two have no procedure, so their schemas are checked here): a malformed id,
    // an out-of-range limit or an extra key is refused before main reads anything.
    const badIds = ['', 'not-an-id', '01920000-0000-7000-8000-0000000000AA', '01920000-0000-4000-8000-000000000001', `${one.versionId}0`, 5, null];
    const bad = {
      listPages: [{ limit: 0 }, { limit: MAX_HISTORY_PAGE + 1 }, { limit: '5' }, { extra: 1 }, ...badIds.map((projectId) => ({ projectId }))],
      getVersion: [{}, undefined, { versionId: one.versionId, extra: 1 }, ...badIds.map((versionId) => ({ versionId }))],
    };
    for (const [name, list] of Object.entries(bad) as [keyof typeof bad, unknown[]][]) {
      for (const input of list) expect(CHANGES_READ_API[name].input.safeParse(input).success, `${name} ${String(JSON.stringify(input))}`).toBe(false);
    }
  });
});

describe('capture refuses with tab overrides (Phase 11 Task 6, Decision 8)', () => {
  const CSS_OFF: TabOverrides = { ...DEFAULT_TAB_OVERRIDES, cssDisabled: true };
  const stamped = (tabOverrides: TabOverrides | undefined): SeoAuditResponse => ({ status: 'ready', url: PAGE, audit: auditOf(PAGE), renderProfile: null, ...(tabOverrides ? { tabOverrides } : {}) });
  const count = (rows: (table: string) => Record<string, unknown>[]) => rows('ci_captures').length;

  test('capture-refused-when-the-stamp-shows-an-override', async () => {
    // The audit ran with CSS off; the overrides were turned off afterwards (live: all off).
    const { service, state, extract, rows } = setup();
    state.response = stamped(CSS_OFF);
    expect(refused(await service.capture(1))).toBe('tab-emulation-on');
    expect(extract).not.toHaveBeenCalled();
    expect(count(rows)).toBe(0);
  });

  test('capture-refused-when-overrides-turned-on-after-audit', async () => {
    // A clean audit, then CSS off (no new audit): the regions would be read from a stylesheet-less page.
    const { service, state, extract, rows } = setup();
    state.response = stamped(DEFAULT_TAB_OVERRIDES);
    state.overridesOn = true;
    expect(refused(await service.capture(1))).toBe('tab-emulation-on');
    expect(extract).not.toHaveBeenCalled();
    expect(count(rows)).toBe(0);
  });

  test('capture-refused-when-overrides-turned-on-during-extraction', async () => {
    const { service, state, extract, rows } = setup();
    state.response = stamped(DEFAULT_TAB_OVERRIDES);
    extract.mockImplementationOnce(async () => {
      state.overridesOn = true;
      return state.answer;
    });
    expect(refused(await service.capture(1))).toBe('tab-emulation-on');
    expect(extract).toHaveBeenCalledOnce();
    expect(count(rows)).toBe(0);
  });

  test('capture-allowed-when-stamp-and-live-both-off', async () => {
    const { service, state, rows } = setup();
    state.response = stamped(DEFAULT_TAB_OVERRIDES);
    captured(await service.capture(1));
    // Into the normal lane (the profile's, no overrides in it).
    expect(rows('ci_captures')[0]).toMatchObject({ lane_key: laneKeyFor(PAGE, null, null) });
  });

  test('capture-refused-while-emulation-on', async () => {
    const { service, state, extract } = setup();
    state.response = stamped(CSS_OFF);
    state.overridesOn = true;
    expect(refused(await service.capture(1))).toBe('tab-emulation-on');
    expect(extract).not.toHaveBeenCalled();
    // Other refusals keep their order: another tab in front is still `not-active`.
    state.active = 2;
    expect(refused(await service.capture(1))).toBe('not-active');
  });

  test('capture-without-overridesOn-reads-live-as-off', async () => {
    // An older `ChangesTabs` (no `overridesOn`, no `overridesRevision`) captures as before.
    const state = { response: stamped(undefined) };
    const { service, rows } = setup({
      tabs: {
        activeTabId: () => 1,
        contentsOf: (tabId) => (tabId === 1 ? { executeJavaScriptInIsolatedWorld: vi.fn(async () => null), getURL: () => PAGE } : null),
        getAudit: () => state.response,
        loadedAt: () => null,
      },
    });
    captured(await service.capture(1));
    expect(rows('ci_captures')).toHaveLength(1);
  });

  test('capture-lane-unchanged-by-emulation-stamp', async () => {
    // A stamp (all off) or none: the same lane, and one version (the page did not change).
    const { service, state, rows } = setup();
    state.response = stamped(undefined);
    captured(await service.capture(1));
    state.response = stamped(DEFAULT_TAB_OVERRIDES);
    const second = captured(await service.capture(1));
    expect(second.newVersion).toBe(false);
    expect(new Set(rows('ci_captures').map((row) => row['lane_key']))).toEqual(new Set([laneKeyFor(PAGE, null, null)]));
  });

  test('capture-refused-when-document-loaded-under-overrides', async () => {
    // cookies off → reload → cookies on → re-audit (no reload): stamp and live both off, the marker set.
    const tab: Pick<TabState, 'id' | 'tabOverrides' | 'loadedUnderOverrides' | 'overridesRevision'> = { id: 1, tabOverrides: DEFAULT_TAB_OVERRIDES, loadedUnderOverrides: true, overridesRevision: 3 };
    const response = stamped(DEFAULT_TAB_OVERRIDES);
    const contents = { executeJavaScriptInIsolatedWorld: vi.fn(async () => null), getURL: () => PAGE };
    const browser = { getState: () => ({ activeTabId: 1, tabs: [tab] }), seo: { getAudit: () => response } };
    const tabs = changesTabs(browser, (id) => (id === 1 ? contents : null));
    expect(tabs.overridesOn!(1)).toBe(true);
    expect(tabs.overridesRevision!(1)).toBe(3);
    expect(tabs.overridesOn!(9)).toBe(false);
    const { service, extract, rows } = setup({ tabs });
    expect(refused(await service.capture(1))).toBe('tab-emulation-on');
    expect(extract).not.toHaveBeenCalled();
    // Reloaded with every override off: the marker is cleared, and the capture goes through.
    tab.loadedUnderOverrides = false;
    captured(await service.capture(1));
    expect(rows('ci_captures')).toHaveLength(1);
  });

  test('capture-refused-when-overrides-revision-changes-before-persist', async () => {
    // The revision moves after the capture started (an override toggled on and off again while the
    // regions were read): live is off by the second check, yet nothing is stored.
    const { service, state, extract, rows } = setup();
    state.response = stamped(DEFAULT_TAB_OVERRIDES);
    extract.mockImplementationOnce(async () => {
      state.revision += 2;
      return state.answer;
    });
    expect(refused(await service.capture(1))).toBe('tab-emulation-on');
    expect(count(rows)).toBe(0);
    // The marker set meanwhile (raises the revision too): refused, nothing stored.
    extract.mockImplementationOnce(async () => {
      state.revision += 1;
      state.overridesOn = true;
      return state.answer;
    });
    expect(refused(await service.capture(1))).toBe('tab-emulation-on');
    expect(count(rows)).toBe(0);
    // A revision that holds still: captured.
    state.overridesOn = false;
    captured(await service.capture(1));
    expect(count(rows)).toBe(1);
  });
});

// Phase 12 Task 10b (specs/changes.spec.ts CAPTURE_REFUSALS `location-tab`; specs/location-profiles.feature.md,
// location-tab-captures-only-result-pages; plan Decision 11): a location tab's capture records its location only
// through its search parameters, so any other page there is refused.
describe('capture on a location tab (Phase 12 Task 10b)', () => {
  const BERLIN = { profileId: '01920000-0000-7000-8000-0000000000c1', label: 'Berlin' };
  const LOCATED: SearchParams = { ...PARAMS, location: { via: 'proxy', label: 'Berlin' } };
  /** `changesTabs` over a browser state whose tab 1 is a location tab (or not), as main builds it. */
  const tabsWith = (location: typeof BERLIN | null) => {
    const contents = { executeJavaScriptInIsolatedWorld: vi.fn(async () => null), getURL: () => PAGE };
    const response: SeoAuditResponse = { status: 'ready', url: PAGE, audit: auditOf(PAGE), renderProfile: null };
    const tab = { id: 1, tabOverrides: DEFAULT_TAB_OVERRIDES, loadedUnderOverrides: false, overridesRevision: 0, ...(location ? { location } : {}) };
    return changesTabs({ getState: () => ({ activeTabId: 1, tabs: [tab] }), seo: { getAudit: () => response } }, (id) => (id === 1 ? contents : null));
  };

  test('location-tab-captures-only-result-pages', async () => {
    expect(CAPTURE_REFUSALS).toContain('location-tab');
    expect(CAPTURE_REFUSAL_MESSAGES['location-tab']).toBe('This tab goes through a location proxy. Only its search result pages can be captured for now.');
    const tabs = tabsWith(BERLIN);
    expect(tabs.locationOf!(1)).toEqual(BERLIN);
    expect(tabs.locationOf!(9)).toBeNull();
    // An ordinary article in the location tab: refused, nothing read, nothing stored.
    const { service, state, extract, rows } = setup({ tabs });
    state.params = null;
    expect(refused(await service.capture(1))).toBe('location-tab');
    expect(extract).not.toHaveBeenCalled();
    // A result page read without the tab's location (it would read as the user's own connection): refused too.
    state.params = PARAMS;
    expect(refused(await service.capture(1))).toBe('location-tab');
    // Given parameters (a run target) without a location: refused.
    expect(refused(await service.capture(1, { searchParams: PARAMS }))).toBe('location-tab');
    expect(rows('ci_captures')).toHaveLength(0);
    expect(rows('ci_versions')).toHaveLength(0);
    // Its result page, whose parameters carry the location: captured, into a lane of its own.
    state.params = LOCATED;
    captured(await service.capture(1));
    const [row] = rows('ci_captures');
    expect(JSON.parse(String(row!['search_params']))).toMatchObject({ location: { via: 'proxy', label: 'Berlin' } });
    expect(row).toMatchObject({ lane_key: laneKeyFor(PAGE, null, LOCATED) });
  });

  test('location-tab-refusal-leaves-home-tabs-alone', async () => {
    const { service, state, rows } = setup({ tabs: tabsWith(null) });
    state.params = null;
    captured(await service.capture(1));
    state.params = PARAMS;
    captured(await service.capture(1));
    expect(rows('ci_captures')).toHaveLength(2);
  });
});
