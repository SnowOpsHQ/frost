// Spec: specs/screenshot.spec.ts (SCREENSHOT_REFUSALS incl. tab-emulation-on, SCREENSHOT_LIMITS), specs/screenshot.schema.ts
// (ScreenshotsAnswerSchema), specs/changes.schema.ts (CHANGES_READ_API.listScreenshots),
// specs/capture-db.spec.ts (UNFILED_PROJECT_ID, CAPTURES_DIR_NAME)
// Acceptance: specs/screenshot.feature.md (Taking one, Images, Listing; Scenarios take-records-profile-and-params,
// take-refuses-what-it-cannot-take, one-screenshot-per-tab, image-checks-hash, read-api-lists-screenshots,
// area-selection-cancels)
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { canonicalJson } from '@app/change-intel';
import { uuidv7, type AppendScreenshotInput, type ChangeIntelRepository } from '@app/db';
import { CAPTURES_DIR_NAME, UNFILED_PROJECT_ID } from '@app/specs/capture-db.spec';
import type { SearchParams } from '@app/specs/serp-search-params.schema';
import { CHANGES_READ_API } from '@app/specs/changes.schema';
import { DEFAULT_RENDER_PROFILE, DEFAULT_TAB_OVERRIDES, type RenderProfile } from '@app/specs/render-profile.spec';
import { SCREENSHOT_LIMITS, SCREENSHOT_REFUSAL_MESSAGES, SCREENSHOTS_DIR_NAME, ScreenshotsAnswerSchema, type TakeScreenshotAnswer } from '@app/specs/screenshot.schema';
import { fakeEvent } from '../../../test/electron-fake';
import { lateSearchParams } from '../../changes/serp-params';
import { createChangesService } from '../../changes/service';
import { previewSize, thumbnailPlan } from '../imaging';
import { screenshotTabs } from '../service';
import { serviceSetup, until, type ServiceSetup } from './fakes';

const PHONE: RenderProfile = { ...DEFAULT_RENDER_PROFILE, device: 'phone', userAgent: 'googlebot-smartphone' };
const PARAMS: SearchParams = { engine: 'google', engineLabel: 'Google', query: 'green tea', gl: 'de', hl: 'de', device: 'mobile', page: 1, offset: null, url: 'https://www.google.com/search?q=green+tea&gl=de&hl=de' };
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

let setup: ServiceSetup | null = null;
const others: ServiceSetup[] = [];
afterEach(async () => {
  // Taken first, so a cleanup that throws does not leave a setup for the next test to clean up again.
  const done = [setup, ...others.splice(0)];
  setup = null;
  for (const one of done) await one?.cleanup();
});
const start = (deps: Parameters<typeof serviceSetup>[0] = {}) => (setup = serviceSetup(deps));
/** One more service (its own profile), cleaned up with the test's. */
const also = (deps: Parameters<typeof serviceSetup>[0] = {}) => {
  const one = serviceSetup(deps);
  others.push(one);
  return one;
};

const saved = (answer: TakeScreenshotAnswer) => {
  if (answer.status !== 'saved') throw new Error(`refused: ${answer.reason}`);
  return answer;
};
type Row = Record<string, unknown>;
const rows = (raw: DatabaseSync): Row[] => raw.prepare('SELECT * FROM ci_screenshots ORDER BY created_at').all() as Row[];

describe('screenshots service', () => {
  test('take-records-profile-and-params', async () => {
    const { service, raw, files, state, imaging, tabs } = start({ searchParamsOf: (tabId) => (tabId === 1 ? PARAMS : null) });
    state.profiles.set(1, PHONE);
    const project = await setup!.opened.changeIntel.createProject('Tea shop', Date.now());

    // A viewport, into a project, with the tab's render profile and search parameters.
    const viewport = saved(await service.take(1, { kind: 'viewport', projectId: project!.id }));
    expect(viewport).toMatchObject({ kind: 'viewport', width: 230, height: 160, truncated: false });
    const png = imaging.encoded.length === 1 ? Buffer.from(`PNG 230x160 ${sha(imaging.encoded[0]!.bitmap)}`) : null;
    expect(viewport.bytes).toBe(png!.length);
    let [row] = rows(raw);
    expect(row).toMatchObject({
      id: viewport.id,
      project_id: project!.id,
      page_url: 'https://example.com/page',
      capture_id: null,
      kind: 'viewport',
      rect: null,
      width: 230,
      height: 160,
      bytes: png!.length,
      sha256: sha(png!),
      segments: 1,
      render_profile: canonicalJson(PHONE),
      search_params: canonicalJson(PARAMS),
    });
    // The file is the PNG, named by its own hash, under the profile directory.
    const file = path.join(setup!.userData, CAPTURES_DIR_NAME, SCREENSHOTS_DIR_NAME, `${sha(png!)}.png`);
    expect(readFileSync(file)).toEqual(png);
    expect(files.fileFor(sha(png!))).toBe(file);

    // A full page into Unfiled (the default): its segments; a tab without a profile records none.
    tabs.get(1)!.page.url = 'https://example.com/page#section';
    state.profiles.set(1, null);
    const full = saved(await service.take(1, { kind: 'full' }));
    expect(full).toMatchObject({ kind: 'full', width: 200, height: 500, truncated: false });
    row = rows(raw)[1]!;
    expect(row).toMatchObject({ project_id: UNFILED_PROJECT_ID, page_url: 'https://example.com/page', kind: 'full', segments: 4, rect: null, render_profile: null, search_params: canonicalJson(PARAMS) });

    // An area: its rect as canonical JSON.
    const area = service.take(1, { kind: 'area' });
    await until(() => tabs.get(1)!.selection !== null);
    tabs.get(1)!.selection!.resolve({ x: 3, y: 4, width: 10, height: 12 });
    expect(saved(await area)).toMatchObject({ kind: 'area', width: 20, height: 24 });
    expect(rows(raw)[2]).toMatchObject({ kind: 'area', rect: canonicalJson({ x: 3, y: 4, width: 10, height: 12 }), segments: 1 });

    // A main-internal caller (Task 6's capture run): its capture and the query's search parameters.
    const capture = await setup!.opened.changeIntel.appendCapture({
      captureId: uuidv7(),
      versionId: uuidv7(),
      projectId: UNFILED_PROJECT_ID,
      laneKey: 'a'.repeat(64),
      pageUrl: 'https://example.com/page',
      renderProfileJson: null,
      renderProfilePartial: false,
      searchParamsJson: null,
      source: 'project',
      auditTakenAt: 1,
      snapshotJson: '{}',
      snapshotHash: 'b'.repeat(64),
      schemaVersion: 1,
      createdAt: 2,
    });
    const other: SearchParams = { ...PARAMS, query: 'black tea' };
    saved(await service.take(1, { kind: 'viewport', captureId: capture!.status === 'appended' ? capture!.captureId : '', searchParams: other }));
    expect(rows(raw)[3]).toMatchObject({ capture_id: capture!.status === 'appended' ? capture!.captureId : null, search_params: canonicalJson(other) });
    // Two equal images share one file.
    expect(readdirSync(files.dir).sort()).toEqual([...new Set(rows(raw).map((r) => `${r['sha256'] as string}.png`))].sort());
  });

  test('take-records-the-serp-tabs-params', async () => {
    // Phase 3's read API: tab 1 is a result page (a ready reading of its page), tab 2 is not.
    const late = lateSearchParams();
    const searchParamsOf = vi.fn(late.of);
    const { service, raw, state } = start({ searchParamsOf });
    late.bind({
      snapshot: (tabId: number) =>
        (tabId === 1
          ? { status: 'ready', tabId, documentSeq: 1, url: 'https://example.com/page', readAt: 1, snapshot: { status: 'ready', params: PARAMS } }
          : { status: 'not-serp', tabId, url: 'https://example.com/other' }) as never,
    });
    const serp = saved(await service.take(1, { kind: 'viewport' }));
    expect(searchParamsOf).toHaveBeenLastCalledWith(1, 'https://example.com/page');
    state.active = 2;
    const plain = saved(await service.take(2, { kind: 'viewport' }));
    expect(searchParamsOf).toHaveBeenLastCalledWith(2, 'https://example.com/other');
    const byId = new Map(rows(raw).map((row) => [row.id, row]));
    expect(byId.get(serp.id)).toMatchObject({ search_params: canonicalJson(PARAMS) });
    expect(byId.get(plain.id)).toMatchObject({ search_params: null });
  });

  test('screenshot-reports-its-project', async () => {
    // Retention hears of each screenshot saved into a project (Unfiled by default); a refused one says nothing.
    const { service } = start();
    const reported: string[] = [];
    service.onSaved((projectId) => reported.push(projectId));
    const project = await setup!.opened.changeIntel.createProject('Tea shop', Date.now());
    saved(await service.take(1, { kind: 'viewport', projectId: project!.id }));
    saved(await service.take(1, { kind: 'viewport' }));
    expect(await service.take(1, { kind: 'viewport', projectId: uuidv7() })).toMatchObject({ status: 'refused' });
    expect(reported).toEqual([project!.id, UNFILED_PROJECT_ID]);
  });

  test('screenshot-holds-its-file-lock-until-its-row', async () => {
    // A purge or the orphan sweep takes the hash's lock before it unlinks: a screenshot holds it from
    // its write (which may reuse a file no row names) until its row is written.
    const order: string[] = [];
    let gate: () => void = () => undefined;
    const ref: { setup?: ServiceSetup } = {};
    const store = new Proxy({} as ChangeIntelRepository, {
      get: (_target, key) => {
        const real = ref.setup!.opened.changeIntel;
        if (key === 'appendScreenshot') {
          return async (input: AppendScreenshotInput) => {
            order.push('append started');
            await new Promise<void>((resolve) => (gate = resolve));
            const stored = await real.appendScreenshot(input);
            order.push('append settled');
            return stored;
          };
        }
        const value = (real as unknown as Record<PropertyKey, unknown>)[key];
        return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(real) : value;
      },
    });
    ref.setup = start({ store });
    const taking = ref.setup.service.take(1, { kind: 'viewport' });
    await until(() => order.includes('append started'));
    const [name] = readdirSync(ref.setup.files.dir).filter((file) => file.endsWith('.png'));
    const locked = ref.setup.files.lock(name!.slice(0, 64)).then((release) => {
      order.push('lock taken');
      release();
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(order).toEqual(['append started']);
    gate();
    saved(await taking);
    await locked;
    expect(order).toEqual(['append started', 'append settled', 'lock taken']);
  });

  test('navigation-during-the-project-lookup-cancels', async () => {
    // The tab moves on while its project is still being read: the pixels taken next would be the new
    // page's, filed under the old URL. Refused, nothing written, no listener left.
    let lookedUp: () => void = () => undefined;
    let asked = false;
    const ref: { setup?: ServiceSetup } = {};
    const store = new Proxy({} as ChangeIntelRepository, {
      get: (_target, key) => {
        const real = ref.setup!.opened.changeIntel;
        if (key === 'project') {
          return async (id: string) => {
            asked = true;
            await new Promise<void>((resolve) => (lookedUp = resolve));
            return real.project(id);
          };
        }
        const value = (real as unknown as Record<PropertyKey, unknown>)[key];
        return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(real) : value;
      },
    });
    ref.setup = start({ store });
    const tab = ref.setup.tabs.get(1)!;
    const taking = ref.setup.service.take(1, { kind: 'viewport' });
    await until(() => asked);
    tab.emit('did-start-navigation', fakeEvent({ url: 'https://example.com/next', isMainFrame: true, isSameDocument: false }));
    lookedUp();
    await expect(taking).resolves.toEqual({ status: 'refused', reason: 'cancelled' });
    expect(tab.captures).toBe(0);
    expect(rows(ref.setup.raw)).toEqual([]);
    expect(tab.listenerCount('did-start-navigation')).toBe(0);
    expect(tab.listenerCount('destroyed')).toBe(0);
    expect(tab.listenerCount('before-input-event')).toBe(0);
  });

  test('take-refuses-what-it-cannot-take', async () => {
    const { service, tabs, logs } = start();
    const refusal = async (tabId: number, kind: 'viewport' | 'full' | 'area' = 'viewport', projectId?: string) => {
      const answer = await service.take(tabId, { kind, ...(projectId === undefined ? {} : { projectId }) });
      return answer.status === 'refused' ? answer.reason : 'saved';
    };
    expect(await refusal(9)).toBe('no-tab');
    expect(await refusal(2)).toBe('not-active');
    tabs.get(1)!.page.url = 'about:blank';
    expect(await refusal(1)).toBe('no-page');
    tabs.get(1)!.page.url = 'https://example.com/page?q=SECRET-QUERY';
    expect(await refusal(1, 'viewport', '01920000-0000-7000-8000-0000000000aa')).toBe('no-project');
    // A capture that fails; a page whose script throws.
    tabs.get(1)!.beforeCapture = () => {
      throw new Error('GPU process gone with SECRET page text');
    };
    expect(await refusal(1)).toBe('capture-failed');
    tabs.get(1)!.beforeCapture = null;
    tabs.get(1)!.override = (kind) => (kind === 'measure' ? new Error('SECRET page error') : undefined);
    expect(await refusal(1, 'full')).toBe('capture-failed');
    expect(rows(setup!.raw)).toEqual([]);

    // Too large: nothing written.
    const small = also({ limits: { ...SCREENSHOT_LIMITS, maxPngBytes: 8 } });
    expect(await small.service.take(1, { kind: 'viewport' })).toEqual({ status: 'refused', reason: 'too-large' });
    expect(rows(small.raw)).toEqual([]);
    expect(existsSync(small.files.dir)).toBe(false);

    // The file store failing: no row.
    const broken = also({ files: { ...small.files, write: async () => Promise.reject(new Error('EACCES /home/someone/secret')) } });
    expect(await broken.service.take(1, { kind: 'viewport' })).toEqual({ status: 'refused', reason: 'store-failed' });
    expect(rows(broken.raw)).toEqual([]);

    // The row failing after the file was written: the file stays for the orphan sweep (Task 7).
    const rowFails = also();
    const failingStore = { ...rowFails.opened.changeIntel, appendScreenshot: async () => false };
    const again = also({ store: failingStore, files: rowFails.files });
    expect(await again.service.take(1, { kind: 'viewport' })).toEqual({ status: 'refused', reason: 'store-failed' });
    expect(readdirSync(rowFails.files.dir)).toHaveLength(1);
    // A project deleted while the screenshot was taken is said so.
    let reads = 0;
    const repository = rowFails.opened.changeIntel;
    const gone = also({ store: { ...repository, appendScreenshot: async () => false, project: async (id: string) => (reads++ === 0 ? repository.project(id) : null) } });
    expect(await gone.service.take(1, { kind: 'viewport' })).toEqual({ status: 'refused', reason: 'no-project' });

    // Logs carry no page text, no query, no path.
    const lines = [...logs, ...small.logs, ...broken.logs, ...again.logs];
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line).not.toMatch(/SECRET|\/home\/|\/tmp\/|example\.com/);
      expect(line.startsWith('screenshots: ')).toBe(true);
    }
  });

  test('one-screenshot-per-tab', async () => {
    const { service, tabs } = start();
    let release!: () => void;
    tabs.get(1)!.beforeCapture = () => new Promise<void>((resolve) => (release = resolve));
    const first = service.take(1, { kind: 'viewport' });
    await until(() => tabs.get(1)!.captures === 1);
    // The same tab: busy, whatever the kind.
    for (const kind of ['viewport', 'full', 'area'] as const) await expect(service.take(1, { kind })).resolves.toEqual({ status: 'refused', reason: 'busy' });
    // Another tab is not held up (it is refused for not being active, not for being busy).
    await expect(service.take(2, { kind: 'viewport' })).resolves.toEqual({ status: 'refused', reason: 'not-active' });
    release();
    expect((await first).status).toBe('saved');
    // Done: the tab takes the next one.
    tabs.get(1)!.beforeCapture = null;
    expect((await service.take(1, { kind: 'viewport' })).status).toBe('saved');
  });

  test('image-checks-hash', async () => {
    const { service, files, imaging, revealed } = start();
    const shot = saved(await service.take(1, { kind: 'viewport' }));
    const thumb = await service.image(shot.id, 'thumb');
    expect(thumb).toMatch(/^data:image\/png;base64,/);
    expect(Buffer.from(thumb!.split(',')[1]!, 'base64').toString()).toMatch(/^thumb:PNG /);
    expect(await service.image(shot.id, 'preview')).toMatch(/^data:image\/jpeg;base64,/);
    await expect(service.copy(shot.id)).resolves.toBe(true);
    expect(imaging.copied).toHaveLength(1);
    await expect(service.reveal(shot.id)).resolves.toBe(true);
    const [row] = rows(setup!.raw);
    expect(revealed).toEqual([files.fileFor(row!['sha256'] as string)]);
    // Unknown ids: nothing.
    const unknown = '01920000-0000-7000-8000-0000000000ff';
    await expect(service.image(unknown, 'thumb')).resolves.toBeNull();
    await expect(service.copy(unknown)).resolves.toBe(false);
    await expect(service.reveal(unknown)).resolves.toBe(false);
    // The file changed on disk: it no longer matches its name, so it is never shown or copied.
    const file = files.fileFor(row!['sha256'] as string);
    writeFileSync(file, 'PNG tampered');
    await expect(service.image(shot.id, 'thumb')).resolves.toBeNull();
    await expect(service.image(shot.id, 'preview')).resolves.toBeNull();
    await expect(service.copy(shot.id)).resolves.toBe(false);
    expect(imaging.copied).toHaveLength(1);
    // Missing: nothing either, and nothing to reveal.
    await files.unlink(row!['sha256'] as string);
    expect(existsSync(file)).toBe(false);
    await expect(service.image(shot.id, 'thumb')).resolves.toBeNull();
    await expect(service.reveal(shot.id)).resolves.toBe(false);
    expect(revealed).toHaveLength(1);
  });

  test('read-api-lists-screenshots', async () => {
    const { service, opened, tabs } = start();
    const first = saved(await service.take(1, { kind: 'viewport' }));
    const second = saved(await service.take(1, { kind: 'full' }));
    tabs.get(1)!.page.url = 'https://example.com/elsewhere';
    saved(await service.take(1, { kind: 'viewport' }));
    // A page's screenshots, newest first, a page at a time; no path, file name or hash.
    const page = await service.list({ url: 'https://example.com/page', limit: 1 });
    expect(ScreenshotsAnswerSchema.parse(page)).toEqual(page);
    expect(page.screenshots.map((s) => s.id)).toEqual([second.id]);
    expect(page.next).not.toBeNull();
    const rest = await service.list({ url: 'https://example.com/page', cursor: page.next!, limit: 10 });
    expect(rest.screenshots.map((s) => s.id)).toEqual([first.id]);
    expect(rest.next).toBeNull();
    expect(rest).not.toHaveProperty('failed');
    expect(rest).not.toHaveProperty('skipped');
    expect(JSON.stringify(page)).not.toMatch(/[0-9a-f]{64}|\.png|frost-captures/);
    expect(page.screenshots[0]).toMatchObject({ kind: 'full', width: 200, height: 500, segments: 4, projectId: UNFILED_PROJECT_ID, captureId: null, rect: null, renderProfile: null, searchParams: null });
    // A tampered row is skipped (inserted raw: rows cannot be updated).
    const writable = new DatabaseSync(opened.file);
    writable
      .prepare('INSERT INTO ci_screenshots (id, project_id, page_url, capture_id, kind, rect, width, height, bytes, sha256, segments, render_profile, search_params, created_at) VALUES (?, ?, ?, NULL, ?, ?, 1, 1, 1, ?, 1, ?, NULL, ?)')
      .run(uuidv7(), UNFILED_PROJECT_ID, 'https://example.com/page', 'area', '{"x":-1}', 'c'.repeat(64), '{"device":"toaster"}', Date.now() + 10_000_000);
    writable.close();
    const all = await service.list({ url: 'https://example.com/page' });
    expect(all.screenshots.map((s) => s.id)).toEqual([second.id, first.id]);
    // Phase 5's read API: the same answers, through the changes service too, parsed by its schemas.
    const input = CHANGES_READ_API.listScreenshots.input.parse({ url: 'https://example.com/page' });
    expect(CHANGES_READ_API.listScreenshots.output.parse(await service.list(input))).toEqual(all);
    const changes = createChangesService({ store: opened.changeIntel, tabs: { activeTabId: () => null, contentsOf: () => null, getAudit: () => ({ status: 'pending', url: '' }), loadedAt: () => null }, extract: async () => null });
    expect(await changes.listScreenshots(input)).toEqual(all);
  });

  test('thumbnails-are-made-once', async () => {
    const { service, imaging, tabs, raw } = start({ limits: { ...SCREENSHOT_LIMITS, thumbnailCacheEntries: 2 } });
    const shots: string[] = [];
    // Three different images (the page scrolled differently each time).
    for (const y of [0, 40, 80]) {
      tabs.get(1)!.scroll = { x: 0, y };
      shots.push(saved(await service.take(1, { kind: 'viewport' })).id);
    }
    expect(new Set(rows(raw).map((row) => row['sha256'])).size).toBe(3);
    // Made when taken: the two newest are served from memory, no decoding.
    await expect(service.image(shots[2]!, 'thumb')).resolves.toMatch(/^data:image\/png;base64,/);
    await expect(service.image(shots[1]!, 'thumb')).resolves.toMatch(/^data:image\/png;base64,/);
    expect(imaging.renders).toEqual([]);
    // The oldest fell out of the bounded cache: rendered once from its file, then remembered.
    await service.image(shots[0]!, 'thumb');
    await service.image(shots[0]!, 'thumb');
    expect(imaging.renders).toEqual(['thumb']);
    // A preview is rendered each time (never cached), within the data URL cap.
    await expect(service.image(shots[0]!, 'preview')).resolves.toMatch(/^data:image\/jpeg;base64,/);
    expect(imaging.renders).toEqual(['thumb', 'preview']);
    const capped = also({ limits: { ...SCREENSHOT_LIMITS, maxImageDataUrlChars: 64 } });
    const id = saved(await capped.service.take(1, { kind: 'viewport' })).id;
    await expect(capped.service.image(id, 'preview')).resolves.toBeNull();
  });

  test('bad-profile-records-none', async () => {
    const { service, raw, state, logs } = start();
    state.profiles.set(1, { device: 'toaster' } as unknown as RenderProfile);
    saved(await service.take(1, { kind: 'viewport' }));
    expect(rows(raw)[0]).toMatchObject({ render_profile: null });
    expect(logs).toEqual(["screenshots: the tab's render profile does not fit its schema: recorded as none"]);
  });

  test('image-sizes-fit-their-limits', () => {
    // Thumbnails: thumbWidth wide (never upscaled); a tall shot shows its top thumbMaxHeight.
    expect(thumbnailPlan(1_280, 800)).toEqual({ crop: null, width: 320, height: 200 });
    expect(thumbnailPlan(200, 100)).toEqual({ crop: null, width: 200, height: 100 });
    expect(thumbnailPlan(1_280, 20_000)).toEqual({ crop: { x: 0, y: 0, width: 1_280, height: 1_920 }, width: 320, height: 480 });
    expect(thumbnailPlan(100, 5_000)).toEqual({ crop: { x: 0, y: 0, width: 100, height: 480 }, width: 100, height: 480 });
    // Previews: fit within previewMaxWidth × previewMaxHeight, never upscaled.
    expect(previewSize(800, 600)).toEqual({ width: 800, height: 600 });
    expect(previewSize(3_200, 1_000)).toEqual({ width: 1_600, height: 500 });
    expect(previewSize(1_000, 16_000)).toEqual({ width: 250, height: 4_000 });
    expect(SCREENSHOT_LIMITS.thumbWidth).toBe(320);
  });

  test('screenshot-tabs-read-the-profile-in-effect', async () => {
    // The rule captures follow (`profile-in-effect.ts`): the profile set on the tab, partial unless it is active and the page loaded under it.
    const profiled = (needsReload: boolean, status: string) => ({ profile: PHONE, source: 'tab', pinned: false, needsReload, status });
    const state = { activeTabId: 1, tabs: [{ id: 1, renderProfile: profiled(false, 'active') }, { id: 2, renderProfile: profiled(false, 'failed') }, { id: 3, renderProfile: null }, { id: 5, renderProfile: profiled(true, 'active') }, { id: 6, renderProfile: profiled(false, 'applying') }] };
    const tabs = screenshotTabs({ getState: () => state as never }, () => null);
    expect(tabs.activeTabId()).toBe(1);
    expect(tabs.renderProfileOf(1)).toEqual({ profile: PHONE, partial: false });
    // A failed profile is recorded as captures record it: the profile, partial.
    expect(tabs.renderProfileOf(2)).toEqual({ profile: PHONE, partial: true });
    expect(tabs.renderProfileOf(3)).toBeNull();
    expect(tabs.renderProfileOf(4)).toBeNull();
    // Set after the load ("Reload to apply"): an audit's `partial`.
    expect(tabs.renderProfileOf(5)).toEqual({ profile: PHONE, partial: true });
    expect(tabs.renderProfileOf(6)).toEqual({ profile: PHONE, partial: true });

    // The row records the profile (it has no `partial` column); the log says it was partial.
    const { service, raw, state: shots, logs } = start();
    shots.profiles.set(1, { profile: PHONE, partial: true });
    saved(await service.take(1, { kind: 'viewport' }));
    expect(rows(raw)[0]).toMatchObject({ render_profile: canonicalJson(PHONE) });
    expect(logs).toEqual(["screenshots: the tab's render profile was not all in effect: recorded without partial"]);
  });

  test('area-selection-cancels', async () => {
    const { service, tabs, state, raw, files } = start();
    const tab = tabs.get(1)!;
    const cancels = () => tab.scripts.filter((s) => s.kind === 'cancel').length;
    /** Starts an area screenshot and waits for its selector to be up; answers the screenshot's (pending) answer. */
    const begin = async (on = service, page = tab) => {
      page.selection = null;
      const answer = on.take(1, { kind: 'area' });
      await until(() => page.selection !== null);
      return { answer };
    };

    // A subframe's navigation does not cancel; any main-frame one does, an in-page one too (the page
    // would be recorded under a URL it no longer shows).
    let pending = (await begin()).answer;
    tab.emit('did-start-navigation', fakeEvent({ url: 'https://ads.example/frame', isMainFrame: false, isSameDocument: false }));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(tab.selection).not.toBeNull();
    tab.emit('did-start-navigation', fakeEvent({ url: 'https://example.com/page#top', isMainFrame: true, isSameDocument: true }));
    await expect(pending).resolves.toEqual({ status: 'refused', reason: 'cancelled' });
    expect(cancels()).toBe(1);
    pending = (await begin()).answer;
    tab.emit('did-start-navigation', fakeEvent({ url: 'https://example.com/next', isMainFrame: true, isSameDocument: false }));
    await expect(pending).resolves.toEqual({ status: 'refused', reason: 'cancelled' });
    expect(cancels()).toBe(2);

    // Esc, heard by main before the page (a page cannot swallow it); other keys and key-ups are not.
    pending = (await begin()).answer;
    const other = fakeEvent({});
    tab.emit('before-input-event', other, { type: 'keyDown', key: 'a' });
    tab.emit('before-input-event', other, { type: 'keyUp', key: 'Escape' });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(tab.selection).not.toBeNull();
    expect(other.defaultPrevented).toBe(false);
    const esc = fakeEvent({});
    tab.emit('before-input-event', esc, { type: 'keyDown', key: 'Escape' });
    await expect(pending).resolves.toEqual({ status: 'refused', reason: 'cancelled' });
    expect(esc.defaultPrevented).toBe(true);

    // cancelArea (the chrome's Cancel); another tab's, or a tab without one, cancels nothing.
    pending = (await begin()).answer;
    await expect(service.cancelArea(2)).resolves.toBe(false);
    await expect(service.cancelArea(1)).resolves.toBe(true);
    await expect(pending).resolves.toEqual({ status: 'refused', reason: 'cancelled' });
    await expect(service.cancelArea(1)).resolves.toBe(false);
    expect(cancels()).toBe(4);

    // Another tab brought to the front.
    pending = (await begin()).answer;
    state.active = 2;
    await expect(pending).resolves.toEqual({ status: 'refused', reason: 'cancelled' });
    state.active = 1;

    // The timeout (a service of its own, with a short one).
    const short = also({ limits: { ...SCREENSHOT_LIMITS, areaTimeoutMs: 50 } });
    const shortTab = short.tabs.get(1)!;
    await expect((await begin(short.service, shortTab)).answer).resolves.toEqual({ status: 'refused', reason: 'cancelled' });
    expect(shortTab.scripts.filter((s) => s.kind === 'cancel')).toHaveLength(1);

    // The tab closing (its WebContents destroyed).
    pending = (await begin()).answer;
    tab.destroyed = true;
    tab.emit('destroyed');
    await expect(pending).resolves.toEqual({ status: 'refused', reason: 'cancelled' });

    // Nothing was written, and no listener was left on the tab.
    expect(raw.prepare('SELECT count(*) AS n FROM ci_screenshots').get()).toEqual({ n: 0 });
    expect(() => readdirSync(files.dir)).toThrow();
    expect(tab.listenerCount('did-start-navigation')).toBe(0);
    expect(tab.listenerCount('destroyed')).toBe(0);
    expect(tab.listenerCount('before-input-event')).toBe(0);

    // A full page is cancelled by an in-page navigation too, and its scroll is restored.
    const full = also();
    const fullTab = full.tabs.get(1)!;
    fullTab.scroll = { x: 0, y: 30 };
    fullTab.beforeCapture = () => {
      if (fullTab.captures === 2) fullTab.emit('did-start-navigation', fakeEvent({ url: 'https://example.com/page#b', isMainFrame: true, isSameDocument: true }));
    };
    await expect(full.service.take(1, { kind: 'full' })).resolves.toEqual({ status: 'refused', reason: 'cancelled' });
    expect(fullTab.scroll).toEqual({ x: 0, y: 30 });
  });
});

describe('screenshots refuse with tab overrides (Phase 11 Task 6, Decision 8)', () => {
  const files = (dir: string) => (existsSync(dir) ? readdirSync(dir) : []);
  /** The browser state `screenshotTabs` reads: tab 1 (and 2) with their overrides and marker. */
  const browserState = (tabs: { id: number; css?: boolean; marker?: boolean; revision?: number }[], active = 1) => ({
    activeTabId: active,
    tabs: tabs.map((tab) => ({ id: tab.id, renderProfile: null, tabOverrides: { ...DEFAULT_TAB_OVERRIDES, cssDisabled: tab.css === true }, loadedUnderOverrides: tab.marker === true, overridesRevision: tab.revision ?? 0 })),
  });
  /** A service whose `ScreenshotTabs` is `screenshotTabs` over `state` (the real mapping from `TabState`). */
  const overState = (state: { current: ReturnType<typeof browserState> }) => {
    const shots = start();
    const tabs = screenshotTabs({ getState: () => state.current as never }, (tabId) => shots.tabs.get(tabId) ?? null);
    const one = also({ tabs });
    return { ...one, tabs: shots.tabs, mapped: tabs };
  };

  test('screenshot-refused-while-emulation-on', async () => {
    const { service, raw, state, tabs, files: store } = start();
    state.overrides.set(1, true);
    for (const kind of ['viewport', 'full', 'area'] as const) expect(await service.take(1, { kind })).toEqual({ status: 'refused', reason: 'tab-emulation-on' });
    expect(tabs.get(1)!.captures).toBe(0);
    expect(rows(raw)).toEqual([]);
    expect(files(store.dir)).toEqual([]);
    // Another tab without overrides is not affected.
    state.active = 2;
    saved(await service.take(2, { kind: 'viewport' }));
  });

  test('screenshot-allowed-after-emulation-turned-off-with-stale-audit', async () => {
    // CSS off was turned on after the page loaded, the audit on screen ran with it, then it was
    // turned off: the document never loaded under it (no marker), and a screenshot reads the live
    // page, never the audit's stamp. So it is taken.
    const state = { current: browserState([{ id: 1, css: false, marker: false, revision: 2 }]) };
    const { service, raw, mapped } = overState(state);
    expect(mapped.overridesOn!(1)).toBe(false);
    expect(mapped.overridesRevision!(1)).toBe(2);
    saved(await service.take(1, { kind: 'viewport' }));
    expect(rows(raw)).toHaveLength(1);
  });

  test('screenshot-refused-when-document-loaded-under-overrides', async () => {
    // cookies off → reload → cookies on: live off, the marker set.
    const state = { current: browserState([{ id: 1, css: false, marker: true }]) };
    const { service, raw, mapped } = overState(state);
    expect(mapped.overridesOn!(1)).toBe(true);
    expect(await service.take(1, { kind: 'viewport' })).toEqual({ status: 'refused', reason: 'tab-emulation-on' });
    expect(rows(raw)).toEqual([]);
    // Reloaded with every override off: the marker is cleared.
    state.current = browserState([{ id: 1, css: false, marker: false }]);
    saved(await service.take(1, { kind: 'viewport' }));
    // A tab no state names: off.
    expect(mapped.overridesOn!(9)).toBe(false);
  });

  test('screenshot-refused-when-css-toggled-during-full-page', async () => {
    const { service, raw, state, tabs, files: store } = start();
    const tab = tabs.get(1)!;
    // CSS turned off (or on) while the page is scrolled and stitched: the revision moved.
    tab.beforeCapture = () => {
      if (tab.captures === 2) state.revisions.set(1, (state.revisions.get(1) ?? 0) + 1);
    };
    expect(await service.take(1, { kind: 'full' })).toEqual({ status: 'refused', reason: 'tab-emulation-on' });
    expect(rows(raw)).toEqual([]);
    expect(files(store.dir)).toEqual([]);
    // The marker set mid-shot (the page reloaded under an override): likewise.
    const before = tab.captures;
    tab.beforeCapture = () => {
      if (tab.captures === before + 2) state.overrides.set(1, true);
    };
    expect(await service.take(1, { kind: 'full' })).toEqual({ status: 'refused', reason: 'tab-emulation-on' });
    expect(rows(raw)).toEqual([]);
    expect(files(store.dir)).toEqual([]);
    // Nothing moved: taken.
    state.overrides.set(1, false);
    tab.beforeCapture = null;
    saved(await service.take(1, { kind: 'full' }));
    expect(rows(raw)).toHaveLength(1);
  });

  test('screenshot-refused-at-the-last-check-keeps-no-file', async () => {
    // The revision moves after the PNG was written and before its row: no row, and the file is removed
    // under the hash's lock (no other row names it).
    const { service, raw, state, imaging, files: store } = start();
    const thumbnail = imaging.thumbnail;
    imaging.thumbnail = (bitmap) => {
      state.revisions.set(1, (state.revisions.get(1) ?? 0) + 1);
      return thumbnail(bitmap);
    };
    expect(await service.take(1, { kind: 'viewport' })).toEqual({ status: 'refused', reason: 'tab-emulation-on' });
    expect(rows(raw)).toEqual([]);
    expect(files(store.dir)).toEqual([]);
    // A file another row already names stays.
    imaging.thumbnail = thumbnail;
    const first = saved(await service.take(1, { kind: 'viewport' }));
    imaging.thumbnail = (bitmap) => {
      state.revisions.set(1, (state.revisions.get(1) ?? 0) + 1);
      return thumbnail(bitmap);
    };
    expect(await service.take(1, { kind: 'viewport' })).toEqual({ status: 'refused', reason: 'tab-emulation-on' });
    expect(rows(raw).map((row) => row['id'])).toEqual([first.id]);
    expect(files(store.dir)).toHaveLength(1);
  });

  test('project-run-screenshot-not-refused', async () => {
    // The user's tab 1 has CSS off; a project run's own tab (2, in front) has every override off.
    const state = { current: browserState([{ id: 1, css: true, marker: true, revision: 5 }, { id: 2 }], 2) };
    const { service, raw } = overState(state);
    saved(await service.take(2, { kind: 'viewport', searchParams: null }));
    expect(rows(raw)).toHaveLength(1);
    // The user's own tab, in front, is refused.
    state.current = browserState([{ id: 1, css: true, marker: true, revision: 5 }, { id: 2 }], 1);
    expect(await service.take(1, { kind: 'viewport' })).toEqual({ status: 'refused', reason: 'tab-emulation-on' });
  });
});

// Phase 12 Task 10b (specs/screenshot.spec.ts SCREENSHOT_REFUSALS `location-tab`; specs/location-profiles.feature.md,
// location-tab-captures-only-result-pages; plan Decision 11): on a location tab only a result page read with its
// location is screenshotted; an ordinary article there is refused, no file and no row.
describe('screenshots on a location tab (Phase 12 Task 10b)', () => {
  const BERLIN = { profileId: '01920000-0000-7000-8000-0000000000c1', label: 'Berlin' };
  const LOCATED: SearchParams = { ...PARAMS, location: { via: 'proxy', label: 'Berlin' } };
  const files = (dir: string) => (existsSync(dir) ? readdirSync(dir) : []);
  const browserState = (location: typeof BERLIN | null) => ({
    activeTabId: 1,
    tabs: [{ id: 1, renderProfile: null, tabOverrides: DEFAULT_TAB_OVERRIDES, loadedUnderOverrides: false, overridesRevision: 0, ...(location ? { location } : {}) }],
  });

  test('location-tab-captures-only-result-pages', async () => {
    expect(SCREENSHOT_REFUSAL_MESSAGES['location-tab']).toBe('This tab goes through a location proxy. Only its search result pages can be captured for now.');
    let params: SearchParams | null = null;
    const shots = start();
    const tabs = screenshotTabs({ getState: () => browserState(BERLIN) as never }, (tabId) => shots.tabs.get(tabId) ?? null);
    expect(tabs.locationOf!(1)).toEqual(BERLIN);
    expect(tabs.locationOf!(9)).toBeNull();
    const { service, raw, files: store } = also({ tabs, searchParamsOf: () => params });
    // An ordinary article: refused for every kind, nothing captured or kept.
    for (const kind of ['viewport', 'full', 'area'] as const) expect(await service.take(1, { kind })).toEqual({ status: 'refused', reason: 'location-tab' });
    // A result page without the tab's location (or given parameters without one): refused.
    params = PARAMS;
    expect(await service.take(1, { kind: 'viewport' })).toEqual({ status: 'refused', reason: 'location-tab' });
    params = null;
    expect(await service.take(1, { kind: 'viewport', searchParams: PARAMS })).toEqual({ status: 'refused', reason: 'location-tab' });
    expect(shots.tabs.get(1)!.captures).toBe(0);
    expect(rows(raw)).toEqual([]);
    expect(files(store.dir)).toEqual([]);
    // Its result page, carrying the location: taken, and the row records it.
    params = LOCATED;
    saved(await service.take(1, { kind: 'viewport' }));
    expect(JSON.parse(String(rows(raw)[0]!['search_params']))).toMatchObject({ location: { via: 'proxy', label: 'Berlin' } });
  });

  test('location-tab-refusal-leaves-home-tabs-alone', async () => {
    const shots = start();
    const tabs = screenshotTabs({ getState: () => browserState(null) as never }, (tabId) => shots.tabs.get(tabId) ?? null);
    const { service, raw } = also({ tabs, searchParamsOf: () => null });
    saved(await service.take(1, { kind: 'viewport' }));
    expect(rows(raw)).toHaveLength(1);
  });
});
