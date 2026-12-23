// Spec: specs/seo-limits.spec.ts (AUDIT_DEBOUNCE_MS, EXTRACT_TIMEOUT_MS), specs/seo-sidebar.spec.ts
// (SEO_AUDIT_STATUSES, SEO_UNAVAILABLE_REASONS), specs/browser.spec.ts (TabState.auditVersion)
// Acceptance: specs/seo-sidebar.feature.md (Auditor), specs/seo-schema.feature.md (Analysis off the main thread)
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { ChangeIntelRepository } from '@app/db';
import { AUDIT_LOAD_DELAY_MS, AUDIT_DEBOUNCE_MS, AUDIT_MAX_WAIT_MS, EXTRACT_TIMEOUT_MS, SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { commit, FakeHostWindow, FakeTabContents, FakeTabView } from '../../../test/controller-fakes';
import { fakeEvent } from '../../../test/electron-fake';
import { rawSnapshot } from '../../../test/seo-fakes';
import { createBrowserController, type BrowserController, type HostWindow, type TabView } from '../../browser/controller';
import { canCapture } from '../../../renderer/changes-view';
import { changesTabs, createChangesService } from '../../changes/service';
import { analyseSnapshot } from '../analyse';
import type { AnalysisResult } from '../analysis';

const A = 'https://example.com/a';
const B = 'https://example.com/b';

/** One extraction the controller started: the contents it ran on, and how to settle it. */
interface Run {
  readonly contents: FakeTabContents;
  resolve(value: unknown): void;
  reject(error: unknown): void;
}

let views: FakeTabView[];
let win: FakeHostWindow;
let controller: BrowserController;
let runs: Run[];
/** How the analysis answers (in-process here; main runs it in the worker). */
let analyse: (raw: unknown) => Promise<AnalysisResult>;

beforeEach(() => {
  analyse = async (raw) => analyseSnapshot(raw);
  vi.useFakeTimers();
  views = [];
  runs = [];
  win = new FakeHostWindow();
  controller = createBrowserController({
    createView: () => {
      const view = new FakeTabView();
      views.push(view);
      return view as unknown as TabView;
    },
    platform: 'linux',
    seo: {
      extract: (contents) =>
        new Promise((resolve, reject) => {
          runs.push({ contents: contents as unknown as FakeTabContents, resolve, reject });
        }),
      analyse: (raw) => analyse(raw),
    },
  });
  controller.attach(win as unknown as HostWindow);
});

afterEach(() => {
  vi.useRealTimers();
});

const activeId = () => controller.getState().activeTabId!;
const tabState = (id = activeId()) => controller.getState().tabs.find((t) => t.id === id)!;
const audit = (id = activeId()) => controller.seo.getAudit(id);

/** Loads `url` in the active tab: commits it and finishes the load, as Electron reports it. */
function load(url: string, contents?: FakeTabContents): FakeTabContents {
  if (!contents) {
    controller.navigate(url);
    contents = views.at(-1)!.contents;
  }
  commit(contents, url, `Title of ${url}`);
  contents.emit('did-finish-load');
  return contents;
}

/** An SPA route change: the URL changes in place (`pushState`). */
function pushState(contents: FakeTabContents, url: string, isMainFrame = true) {
  if (isMainFrame) contents.url = url;
  contents.emit('did-navigate-in-page', fakeEvent(), url, isMainFrame, 1, 1);
}

/** Main's capture service over the controller, its extraction answering nothing. */
function captures(contents: FakeTabContents) {
  const target = { getURL: () => contents.url, executeJavaScriptInIsolatedWorld: async () => null };
  const store = { project: async () => null } as unknown as ChangeIntelRepository;
  return { service: createChangesService({ store, tabs: changesTabs(controller, () => target), extract: async () => null, log: () => undefined }) };
}

/** Lets settled promises run their continuations. */
const flush = () => vi.advanceTimersByTimeAsync(0);

describe('auditor', () => {
  // specs/desktop-performance.feature.md — first-load-audit
  test('audit-runs-after-load', async () => {
    const before = tabState().auditVersion;
    const versionBefore = controller.getState().version;
    const contents = load(A);
    expect(audit()).toEqual({ status: 'pending', url: A });
    await vi.advanceTimersByTimeAsync(AUDIT_LOAD_DELAY_MS - 1);
    expect(runs).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(runs).toHaveLength(1);
    expect(runs[0]!.contents).toBe(contents);
    // Still pending (the answer has not changed, so neither has the version).
    expect(audit()).toEqual({ status: 'pending', url: A });
    const pendingVersion = tabState().auditVersion;

    const woken = controller.watch(controller.getState().version);
    runs[0]!.resolve(rawSnapshot(A));
    await flush();
    const answer = audit();
    expect(answer.status).toBe('ready');
    if (answer.status !== 'ready') throw new Error('not ready');
    expect(answer.url).toBe(A);
    expect(answer.audit.url).toBe(A);
    expect(answer.audit.score).toBe(100);
    expect(answer.audit.page.title?.text).toBe('A well titled page about something useful');
    expect(tabState().auditVersion).toBeGreaterThan(pendingVersion);
    expect(tabState().auditVersion).toBeGreaterThan(before);
    await expect(woken).resolves.toMatchObject({ version: expect.any(Number) });
    expect(controller.getState().version).toBeGreaterThan(versionBefore);
  });

  test('audit-debounced', async () => {
    const contents = load(A);
    await vi.advanceTimersByTimeAsync(AUDIT_LOAD_DELAY_MS - 1);
    pushState(contents, `${A}/one`);
    await vi.advanceTimersByTimeAsync(200);
    pushState(contents, `${A}/two`);
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS - 1);
    expect(runs).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(runs).toHaveLength(1);
    runs[0]!.resolve(rawSnapshot(`${A}/two`));
    await flush();
    expect(audit().status).toBe('ready');
    // A subframe's in-page navigation audits nothing.
    pushState(contents, 'https://ads.example.net/frame#x', false);
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS * 2);
    expect(runs).toHaveLength(1);
  });

  test('audit-active-tab-only', async () => {
    const first = load(A);
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS);
    runs[0]!.resolve(rawSnapshot(A));
    await flush();
    const firstId = activeId();

    // A background tab (a popup) loads: nothing is extracted for it.
    const backgroundId = controller.openTabFromPage(first, B)!;
    const background = views.at(-1)!.contents;
    load(B, background);
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS * 3);
    expect(runs).toHaveLength(1);
    expect(audit(backgroundId)).toEqual({ status: 'pending', url: B });

    // Shown: audited (it has none).
    controller.activateTab(backgroundId);
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS);
    expect(runs).toHaveLength(2);
    expect(runs[1]!.contents).toBe(background);
    runs[1]!.resolve(rawSnapshot(B));
    await flush();
    expect(audit(backgroundId).status).toBe('ready');

    // Back to the first tab: its audit is still current, so it is not run again.
    controller.activateTab(firstId);
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS * 3);
    expect(runs).toHaveLength(2);
    expect(audit(firstId).status).toBe('ready');

    // The background tab reloads while hidden: stale, so it is audited again when shown.
    background.emit('did-finish-load');
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS * 3);
    expect(runs).toHaveLength(2);
    controller.activateTab(backgroundId);
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS - 1);
    expect(runs).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(runs).toHaveLength(3);
    runs[2]!.resolve(rawSnapshot(B));
    await flush();

    // It reloads while shown, and another tab is activated before its debounce ends: its timer
    // finds it in the background and extracts nothing; it is audited when shown again.
    background.emit('did-finish-load');
    await vi.advanceTimersByTimeAsync(AUDIT_LOAD_DELAY_MS / 2);
    controller.activateTab(firstId);
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS * 3);
    expect(runs).toHaveLength(3);
    controller.activateTab(backgroundId);
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS);
    expect(runs).toHaveLength(4);
    expect(runs[3]!.contents).toBe(background);
  });

  test('audit-matches-current-url', async () => {
    const contents = load(A);
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS);
    expect(runs).toHaveLength(1);
    // The SPA moves on before the extraction of /a settles.
    pushState(contents, B);
    runs[0]!.resolve(rawSnapshot(A));
    await flush();
    expect(audit()).toEqual({ status: 'pending', url: B });
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS);
    expect(runs).toHaveLength(2);
    runs[1]!.resolve(rawSnapshot(B));
    await flush();
    const answer = audit();
    expect(answer.status).toBe('ready');
    expect(answer.status === 'ready' && answer.audit.url).toBe(B);

    // A superseded run's late result never replaces a newer one (the second rerun waits for the
    // first extraction, then runs once).
    expect(controller.seo.rerun(activeId())).toBe(true);
    expect(controller.seo.rerun(activeId())).toBe(true);
    expect(runs).toHaveLength(3);
    runs[2]!.resolve(rawSnapshot(B, { titles: [{ text: 'Older run title for this page', length: 29 }] }));
    await flush();
    expect(audit().status).toBe('pending');
    expect(runs).toHaveLength(4);
    runs[3]!.resolve(rawSnapshot(B, { titles: [{ text: 'Newer run title for this page', length: 29 }] }));
    await flush();
    const latest = audit();
    expect(latest.status === 'ready' && latest.audit.page.title?.text).toBe('Newer run title for this page');

    // A snapshot of another URL than the run was for is dropped.
    controller.seo.rerun(activeId());
    runs[4]!.resolve(rawSnapshot('https://example.com/elsewhere'));
    await flush();
    expect(audit()).toEqual({ status: 'pending', url: B });

    // A new page commits (did-navigate) before its did-finish-load: pending for it at once, and the
    // old page's result (still in flight) is dropped.
    controller.seo.rerun(activeId());
    expect(runs).toHaveLength(6);
    commit(contents, A, 'A again');
    expect(audit()).toEqual({ status: 'pending', url: A });
    runs[5]!.resolve(rawSnapshot(B));
    await flush();
    expect(audit()).toEqual({ status: 'pending', url: A });
    contents.emit('did-finish-load');
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS);
    expect(runs).toHaveLength(7);
    runs[6]!.resolve(rawSnapshot(A));
    await flush();
    expect(audit().status).toBe('ready');
  });

  test('audit-matches-current-url: a URL longer than the snapshot holds', async () => {
    // Past `maxUrlChars` before its fragment: the snapshot holds the URL's first `maxUrlChars` characters.
    const long = `https://example.com/${'p'.repeat(SNAPSHOT_LIMITS.maxUrlChars)}`;
    const held = (url: string) => url.slice(0, SNAPSHOT_LIMITS.maxUrlChars);
    load(`${long}#section`);
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS);
    expect(runs).toHaveLength(1);
    runs[0]!.resolve(rawSnapshot(held(`${long}#section`)));
    await flush();
    const answer = audit();
    expect(answer.status).toBe('ready');
    expect(answer.status === 'ready' && answer.audit.url).toBe(held(long));

    // A snapshot whose held URL differs from the page's first `maxUrlChars` characters is still another page's.
    expect(controller.seo.rerun(activeId())).toBe(true);
    runs[1]!.resolve(rawSnapshot(held(`https://example.com/${'q'.repeat(SNAPSHOT_LIMITS.maxUrlChars)}`)));
    await flush();
    expect(audit().status).toBe('pending');
  });

  test('audit-names-its-document', async () => {
    const seq = () => {
      const answer = audit();
      return answer.status === 'ready' ? answer.documentSeq : answer.status;
    };
    const contents = load(A);
    await vi.advanceTimersByTimeAsync(AUDIT_LOAD_DELAY_MS);
    runs[0]!.resolve(rawSnapshot(A));
    await flush();
    const first = tabState().documentSeq;
    expect(seq()).toBe(first);
    // Reloaded: there is no answer, the last document's neither, until the new one is audited.
    load(A, contents);
    expect(tabState().documentSeq).toBe(first + 1);
    expect(seq()).toBe('pending');
    await vi.advanceTimersByTimeAsync(AUDIT_LOAD_DELAY_MS);
    runs[1]!.resolve(rawSnapshot(A));
    await flush();
    expect(seq()).toBe(first + 1);
  });

  test('audit-runs-coalesce', async () => {
    const contents = load(A);
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS);
    expect(runs).toHaveLength(1);
    // A reload's event and a rerun while the extraction is in flight start no second one…
    contents.emit('did-finish-load');
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS * 2);
    expect(controller.seo.rerun(activeId())).toBe(true);
    expect(runs).toHaveLength(1);
    // …not even past its timeout (the page is still busy with it).
    await vi.advanceTimersByTimeAsync(EXTRACT_TIMEOUT_MS);
    expect(audit()).toMatchObject({ status: 'unavailable', reason: 'timeout' });
    expect(controller.seo.rerun(activeId())).toBe(true);
    expect(audit().status).toBe('pending');
    expect(runs).toHaveLength(1);
    // Once it settles, one trailing run.
    runs[0]!.resolve(rawSnapshot(A));
    await flush();
    expect(runs).toHaveLength(2);
    runs[1]!.resolve(rawSnapshot(A));
    await flush();
    expect(audit().status).toBe('ready');
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS * 4);
    expect(runs).toHaveLength(2);

    // A new document releases the wait.
    controller.seo.rerun(activeId());
    expect(runs).toHaveLength(3);
    load(B, contents);
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS);
    expect(runs).toHaveLength(4);
  });

  test('audit-max-wait', async () => {
    const contents = load(A);
    // Route changes every 300 ms, never pausing for the debounce.
    for (let i = 0; i * 300 < AUDIT_MAX_WAIT_MS - 300; i++) {
      pushState(contents, `${A}/r${i}`);
      await vi.advanceTimersByTimeAsync(300);
    }
    expect(runs).toHaveLength(0);
    pushState(contents, `${A}/last`);
    await vi.advanceTimersByTimeAsync(300);
    expect(runs).toHaveLength(1);
  });

  test('audit-ignores-fragment-changes', async () => {
    const contents = load(A);
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS);
    runs[0]!.resolve(rawSnapshot(A));
    await flush();
    pushState(contents, `${A}#section-2`);
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS * 4);
    expect(runs).toHaveLength(1);
    const answer = audit();
    expect(answer).toMatchObject({ status: 'ready', url: `${A}#section-2` });
    // A reload of the same URL audits again.
    contents.emit('did-finish-load');
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS);
    expect(runs).toHaveLength(2);
  });

  test('capture-is-offered-as-main-takes-it', async () => {
    const now = (url: string) => ({ ...rawSnapshot(url), extractedAt: Date.now() });
    const contents = load(A);
    const { service } = captures(contents);
    // Offered by the panel, and taken by main (which then fails on the extraction, as told to).
    const both = async (): Promise<[boolean, boolean]> => {
      const answer = await service.capture(activeId());
      return [canCapture(tabState(), audit()), !(answer.status === 'refused' && answer.reason === 'no-audit')];
    };
    expect(await both()).toEqual([false, false]);
    await vi.advanceTimersByTimeAsync(AUDIT_LOAD_DELAY_MS);
    runs[0]!.resolve(now(A));
    await flush();
    expect(await both()).toEqual([true, true]);
    // An audit taken before the load ended is not of the whole page: it stays on screen, and is not captured.
    await vi.advanceTimersByTimeAsync(1_000);
    contents.emit('did-finish-load');
    expect(audit().status).toBe('ready');
    expect(await both()).toEqual([false, false]);
  });

  test('a-new-document-has-no-audit-yet', async () => {
    const contents = load(A);
    await vi.advanceTimersByTimeAsync(AUDIT_LOAD_DELAY_MS);
    runs[0]!.resolve(rawSnapshot(A));
    await flush();
    expect(audit().status).toBe('ready');
    // The same address loaded again, its audit held back: the last document's is not given as this one's.
    const { auditVersion, auditSummary } = tabState();
    commit(contents, A, 'Again');
    expect(audit()).toEqual({ status: 'pending', url: A });
    expect(tabState().auditVersion).toBeGreaterThan(auditVersion);
    expect(tabState().auditSummary).toEqual(auditSummary);
    contents.emit('did-finish-load');
    await vi.advanceTimersByTimeAsync(AUDIT_LOAD_DELAY_MS);
    expect(runs).toHaveLength(2);
    expect(audit().status).toBe('pending');
    // Nor is one that was under way in the document that went.
    commit(contents, A, 'And again');
    runs[1]!.resolve(rawSnapshot(A));
    await flush();
    expect(audit().status).toBe('pending');
    contents.emit('did-finish-load');
    await vi.advanceTimersByTimeAsync(AUDIT_LOAD_DELAY_MS);
    runs[2]!.resolve(rawSnapshot(A));
    await flush();
    expect(audit().status).toBe('ready');
  });

  test('a-load-that-was-stopped-is-audited', async () => {
    const contents = load(A);
    await vi.advanceTimersByTimeAsync(AUDIT_LOAD_DELAY_MS);
    runs[0]!.resolve(rawSnapshot(A));
    await flush();
    // Reloaded, and stopped before its end: no `did-finish-load`. What there is of the page is audited.
    commit(contents, A, 'Again');
    contents.emit('did-fail-load', fakeEvent(), -3, 'ERR_ABORTED', A, true);
    contents.emit('did-stop-loading');
    await vi.advanceTimersByTimeAsync(AUDIT_LOAD_DELAY_MS);
    expect(runs).toHaveLength(2);
    runs[1]!.resolve(rawSnapshot(A));
    await flush();
    expect(audit().status).toBe('ready');
    // A load that ended has its audit already: that it stops loading, now or after more of it came, asks for none.
    contents.emit('did-stop-loading');
    await vi.advanceTimersByTimeAsync(AUDIT_LOAD_DELAY_MS + AUDIT_MAX_WAIT_MS);
    expect(runs).toHaveLength(2);
    commit(contents, A, 'Once more');
    contents.emit('did-finish-load');
    contents.emit('did-stop-loading');
    contents.emit('did-stop-loading');
    await vi.advanceTimersByTimeAsync(AUDIT_LOAD_DELAY_MS + AUDIT_MAX_WAIT_MS);
    expect(runs).toHaveLength(3);
    contents.emit('did-stop-loading');
    await vi.advanceTimersByTimeAsync(AUDIT_LOAD_DELAY_MS + AUDIT_MAX_WAIT_MS);
    expect(runs).toHaveLength(3);
  });

  test('audit-timeout-is-unavailable', async () => {
    load(A);
    await vi.advanceTimersByTimeAsync(AUDIT_LOAD_DELAY_MS);
    expect(runs).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(EXTRACT_TIMEOUT_MS - 1);
    expect(audit().status).toBe('pending');
    const version = tabState().auditVersion;
    await vi.advanceTimersByTimeAsync(1);
    expect(audit()).toEqual({ status: 'unavailable', url: A, reason: 'timeout' });
    expect(tabState().auditVersion).toBeGreaterThan(version);
    // The late result is ignored.
    runs[0]!.resolve(rawSnapshot(A));
    await flush();
    expect(audit()).toEqual({ status: 'unavailable', url: A, reason: 'timeout' });
  });

  test('audit-analysis-timeout-is-unavailable', async () => {
    let settle: (result: AnalysisResult) => void = () => {};
    analyse = () => new Promise((resolve) => (settle = resolve));
    load(A);
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS);
    runs[0]!.resolve(rawSnapshot(A));
    await flush();
    // Extracted, now analysing: still pending (the extraction deadline no longer applies).
    await vi.advanceTimersByTimeAsync(EXTRACT_TIMEOUT_MS);
    expect(audit().status).toBe('pending');
    const version = tabState().auditVersion;
    settle({ ok: false, reason: 'analysis-timeout' });
    await flush();
    expect(audit()).toEqual({ status: 'unavailable', url: A, reason: 'analysis-timeout' });
    expect(tabState().auditVersion).toBeGreaterThan(version);
    // The next audit works.
    analyse = async (raw) => analyseSnapshot(raw);
    expect(controller.seo.rerun(activeId())).toBe(true);
    runs.at(-1)!.resolve(rawSnapshot(A));
    await flush();
    expect(audit()).toMatchObject({ status: 'ready', url: A });
    // A failed worker is its own reason; an analysis for a page the tab left is dropped.
    analyse = async () => ({ ok: false, reason: 'analysis-failed' });
    controller.seo.rerun(activeId());
    runs.at(-1)!.resolve(rawSnapshot(A));
    await flush();
    expect(audit()).toEqual({ status: 'unavailable', url: A, reason: 'analysis-failed' });
    analyse = () => new Promise((resolve) => (settle = resolve));
    controller.seo.rerun(activeId());
    runs.at(-1)!.resolve(rawSnapshot(A));
    await flush();
    const contents = views.at(-1)!.contents;
    load(B, contents);
    settle(analyseSnapshot(rawSnapshot(A)));
    await flush();
    expect(audit().status).toBe('pending');
  });

  test('audit-invalid-snapshot-is-unavailable', async () => {
    load(A);
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS);
    const tooManyLinks = Array.from({ length: SNAPSHOT_LIMITS.maxLinks + 1 }, (_, i) => ({ href: `${A}/${i}`, scheme: 'https:', rel: '', text: 'x', kind: 'internal' }));
    const answers: [unknown, string][] = [
      [undefined, 'invalid-snapshot'],
      ['<html>', 'invalid-snapshot'],
      [{ ...rawSnapshot(A), injected: '<script>' }, 'invalid-snapshot'],
      [rawSnapshot(A, { links: tooManyLinks as never, linkTotal: 100_000 }), 'invalid-snapshot'],
    ];
    for (const [answer, reason] of answers) {
      runs.at(-1)!.resolve(answer);
      await flush();
      expect(audit()).toEqual({ status: 'unavailable', url: A, reason });
      controller.seo.rerun(activeId());
    }
    runs.at(-1)!.reject(new Error('Script failed to execute'));
    await flush();
    expect(audit()).toEqual({ status: 'unavailable', url: A, reason: 'extraction-failed' });
  });

  test('audit-skips-non-pages', async () => {
    // An empty tab.
    expect(audit()).toEqual({ status: 'unavailable', url: '', reason: 'no-page' });
    expect(controller.seo.getAudit(999)).toEqual({ status: 'unavailable', url: '', reason: 'no-tab' });

    // A load error.
    controller.navigate(A);
    const contents = views.at(-1)!.contents;
    contents.emit('did-fail-load', fakeEvent(), -105, 'ERR_NAME_NOT_RESOLVED', A, true);
    contents.emit('did-finish-load');
    expect(audit()).toMatchObject({ status: 'unavailable', reason: 'load-error' });

    // A crash.
    load(A, contents);
    contents.emit('render-process-gone', fakeEvent(), { reason: 'crashed', exitCode: 1 });
    contents.emit('did-finish-load');
    expect(audit()).toMatchObject({ status: 'unavailable', reason: 'crashed' });

    // A non-web page.
    contents.emit('did-start-loading');
    contents.url = 'about:blank';
    contents.emit('did-navigate', fakeEvent(), 'about:blank', 200, 'OK');
    contents.emit('did-finish-load');
    expect(audit()).toMatchObject({ status: 'unavailable', reason: 'no-page' });

    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS * 4);
    expect(runs).toHaveLength(0);
    expect(controller.seo.rerun(activeId())).toBe(false);
    expect(controller.seo.rerun(999)).toBe(false);
    expect(runs).toHaveLength(0);
  });

  test('audit-rerun', async () => {
    load(A);
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS);
    runs[0]!.resolve(rawSnapshot(A));
    await flush();
    expect(audit().status).toBe('ready');
    const version = tabState().auditVersion;
    // At once, no debounce.
    expect(controller.seo.rerun(activeId())).toBe(true);
    expect(runs).toHaveLength(2);
    expect(audit()).toEqual({ status: 'pending', url: A });
    expect(tabState().auditVersion).toBeGreaterThan(version);
    runs[1]!.resolve(rawSnapshot(A));
    await flush();
    expect(audit().status).toBe('ready');

    // Only the active tab: a background tab is never audited, not even on request.
    const firstId = activeId();
    controller.newTab();
    expect(controller.seo.rerun(firstId)).toBe(false);
    expect(runs).toHaveLength(2);
  });

  test('closed-tab-audit-is-forgotten', async () => {
    // A pending timer is cleared with the tab.
    load(A);
    const firstId = activeId();
    controller.closeTab(firstId);
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS * 2);
    expect(runs).toHaveLength(0);
    expect(controller.seo.getAudit(firstId)).toEqual({ status: 'unavailable', url: '', reason: 'no-tab' });

    // An in-flight run's late result changes nothing.
    load(B);
    const secondId = activeId();
    await vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS);
    expect(runs).toHaveLength(1);
    controller.closeTab(secondId);
    const version = controller.getState().version;
    runs[0]!.resolve(rawSnapshot(B));
    await flush();
    expect(controller.getState().version).toBe(version);
    expect(controller.seo.getAudit(secondId)).toMatchObject({ status: 'unavailable', reason: 'no-tab' });
  });
});
