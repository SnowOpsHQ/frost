// Spec: specs/audit-summary.spec.ts (PageAuditSummary), specs/browser.spec.ts (TabState.auditSummary)
// Acceptance: specs/audit-summary.feature.md (Tabs)
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { pageAuditSummary } from '@app/specs/audit-summary.spec';
import { BrowserStateSchema } from '@app/specs/browser.spec';
import { AUDIT_DEBOUNCE_MS, EXTRACT_TIMEOUT_MS } from '@app/specs/seo-limits.spec';
import { commit, FakeHostWindow, FakeTabContents, FakeTabView } from '../../../test/controller-fakes';
import { fakeEvent } from '../../../test/electron-fake';
import { rawSnapshot } from '../../../test/seo-fakes';
import { createBrowserController, type BrowserController, type HostWindow, type SessionSink, type TabView } from '../../browser/controller';
import { analyseSnapshot } from '../analyse';

const A = 'https://example.com/a';
const B = 'https://example.com/b';
const BERLIN = { profileId: '01920000-0000-7000-8000-0000000000c1', label: 'Berlin' };

const analysed = async (raw: unknown) => analyseSnapshot(raw);

let views: FakeTabView[];
let controller: BrowserController;
let extract: ReturnType<typeof vi.fn<(contents: FakeTabContents) => Promise<unknown>>>;
/** Replaces the analysis when set. */
let analyse: ((raw: unknown) => ReturnType<typeof analysed>) | undefined;
let updateVisitAudit: ReturnType<typeof vi.fn<SessionSink['updateVisitAudit']>>;

beforeEach(() => {
  vi.useFakeTimers();
  views = [];
  // Each page misses its description and its main heading, so there is something to fix.
  extract = vi.fn(async (contents: FakeTabContents) => rawSnapshot(contents.url.split('#')[0]!, { metaDescriptions: [], metaDescriptionTotal: 0, headings: [], headingTotal: 0 }));
  updateVisitAudit = vi.fn();
  analyse = undefined;
  controller = createBrowserController({
    createView: () => {
      const view = new FakeTabView();
      views.push(view);
      return view as unknown as TabView;
    },
    platform: 'linux',
    session: { saveSession: vi.fn(), recordVisit: vi.fn(), updateVisitTitle: vi.fn(), updateVisitAudit },
    seo: { extract: (contents) => extract(contents as unknown as FakeTabContents), analyse: (raw) => (analyse ?? analysed)(raw) },
  });
  controller.attach(new FakeHostWindow() as unknown as HostWindow);
});

afterEach(() => {
  vi.useRealTimers();
});

const activeId = () => controller.getState().activeTabId!;
const summaryOf = (id: number) => controller.getState().tabs.find((tab) => tab.id === id)!.auditSummary;
const settle = () => vi.advanceTimersByTimeAsync(AUDIT_DEBOUNCE_MS * 2);

function finish(contents: FakeTabContents, url: string): void {
  commit(contents, url, 'Title');
  contents.emit('did-finish-load');
}
/** Loads `url` in the active tab and lets its audit settle. */
async function audit(url: string): Promise<FakeTabContents> {
  controller.navigate(url);
  const { contents } = views.at(-1)!;
  finish(contents, url);
  await settle();
  return contents;
}
function pushState(contents: FakeTabContents, url: string): void {
  contents.url = url;
  contents.emit('did-navigate-in-page', fakeEvent(), url, true, 1, 1);
}

describe('audit summary on a tab', () => {
  test('tab-summary-follows-the-audit', async () => {
    const id = activeId();
    expect(summaryOf(id)).toBeUndefined();
    controller.navigate(A);
    const { contents } = views[0]!;
    finish(contents, A);
    expect(summaryOf(id)).toBeUndefined();
    await settle();
    const answer = controller.seo.getAudit(id);
    if (answer.status !== 'ready') throw new Error('not ready');
    const expected = pageAuditSummary(answer.audit.counts, answer.audit.takenAt);
    expect(expected?.toFix).toBeGreaterThan(0);
    expect(summaryOf(id)).toEqual(expected);
    expect(BrowserStateSchema.parse(controller.getState()).tabs[0]!.auditSummary).toEqual(expected);
    // Audited again: kept while pending, and when the new audit fails.
    extract.mockRejectedValue(new Error('gone'));
    controller.seo.rerun(id);
    expect(controller.seo.getAudit(id).status).toBe('pending');
    expect(summaryOf(id)).toEqual(expected);
    await settle();
    expect(controller.seo.getAudit(id).status).toBe('unavailable');
    expect(summaryOf(id)).toEqual(expected);
    // Reloaded: the same page.
    finish(contents, A);
    expect(summaryOf(id)).toEqual(expected);
    // Crashed: no page to say it about.
    contents.emit('render-process-gone', fakeEvent(), { reason: 'crashed', exitCode: 1 });
    expect(summaryOf(id)).toBeUndefined();
  });

  test('tab-summary-kept-in-background', async () => {
    const first = activeId();
    await audit(A);
    const kept = summaryOf(first);
    expect(kept).toBeDefined();
    controller.newTab();
    await settle();
    expect(activeId()).not.toBe(first);
    expect(summaryOf(first)).toEqual(kept);
    expect(summaryOf(activeId())).toBeUndefined();
    expect(extract).toHaveBeenCalledOnce();
  });

  test('tab-summary-cleared-by-navigation', async () => {
    const id = activeId();
    for (const move of [finish, pushState]) {
      // In the foreground.
      const contents = await audit(A);
      expect(summaryOf(id)).toBeDefined();
      move(contents, B);
      expect(summaryOf(id)).toBeUndefined();
      move(contents, A);
      expect(summaryOf(id)).toBeUndefined();
      await settle();
      expect(summaryOf(id)).toBeDefined();
      // In the background, where nothing is audited.
      const other = controller.newTab()!;
      const runs = extract.mock.calls.length;
      move(contents, B);
      expect(summaryOf(id)).toBeUndefined();
      move(contents, A);
      expect(summaryOf(id)).toBeUndefined();
      await settle();
      expect(extract).toHaveBeenCalledTimes(runs);
      controller.closeTab(other);
      await settle();
    }
  });

  test('tab-summary-late-run-dropped', async () => {
    const id = activeId();
    for (const background of [false, true]) {
      const contents = await audit(A);
      // A's next audit is still being analysed when the page goes to B and back.
      let answer = () => {};
      analyse = (raw) => new Promise((resolve) => (answer = () => resolve(analyseSnapshot(raw))));
      controller.seo.rerun(id);
      await settle();
      analyse = undefined;
      const other = background ? controller.newTab()! : null;
      pushState(contents, B);
      pushState(contents, A);
      updateVisitAudit.mockClear();
      answer();
      await vi.advanceTimersByTimeAsync(0);
      expect(summaryOf(id), `background: ${background}`).toBeUndefined();
      expect(updateVisitAudit).not.toHaveBeenCalled();
      if (other !== null) controller.closeTab(other);
      await settle();
      expect(summaryOf(id)).toBeDefined();
    }
  });

  test('tab-queued-audit-holds-for-a-fragment', async () => {
    const id = activeId();
    const contents = await audit(A);
    const readA = extract.getMockImplementation()!;
    // A is being read again when the page goes to B, whose audit waits for it.
    let finishA = () => {};
    extract.mockImplementationOnce((page) => new Promise((resolve) => (finishA = () => resolve(readA(page)))));
    controller.seo.rerun(id);
    pushState(contents, B);
    await settle();
    extract.mockClear();
    // Changes of fragment neither start B's audit over nor put its timeout off.
    const steps = Math.ceil(EXTRACT_TIMEOUT_MS / (AUDIT_DEBOUNCE_MS * 2));
    for (let i = 0; i < steps; i++) {
      pushState(contents, `${B}#${i}`);
      await settle();
    }
    expect(controller.seo.getAudit(id)).toMatchObject({ status: 'unavailable', reason: 'timeout' });
    finishA();
    await settle();
    expect(extract).toHaveBeenCalledOnce();
  });

  test('tab-summary-cleared-by-a-lost-page', async () => {
    const id = activeId();
    const lost: Readonly<Record<string, (contents: FakeTabContents) => void>> = {
      'failed load': (contents) => contents.emit('did-fail-load', fakeEvent(), -105, 'ERR_NAME_NOT_RESOLVED', B, true, 1, 1),
      crash: (contents) => contents.emit('render-process-gone', fakeEvent(), { reason: 'crashed', exitCode: 1 }),
    };
    for (const [name, lose] of Object.entries(lost)) {
      const contents = await audit(A);
      expect(summaryOf(id), name).toBeDefined();
      lose(contents);
      expect(summaryOf(id), name).toBeUndefined();
      contents.emit('did-start-loading');
      finish(contents, A);
      expect(summaryOf(id), name).toBeUndefined();
      await settle();
      expect(summaryOf(id), name).toBeDefined();
    }
    // A dropped navigation (a download, a stop) leaves the page, and its summary, in place.
    views[0]!.contents.emit('did-fail-load', fakeEvent(), -3, 'ERR_ABORTED', B, true, 1, 1);
    expect(summaryOf(id)).toBeDefined();
  });

  test('tab-summary-kept-for-a-fragment', async () => {
    const id = activeId();
    const contents = await audit(A);
    const kept = summaryOf(id)!;
    updateVisitAudit.mockClear();
    pushState(contents, `${A}#part`);
    await settle();
    expect(summaryOf(id)).toEqual(kept);
    expect(extract).toHaveBeenCalledOnce();
    expect(updateVisitAudit).toHaveBeenCalledExactlyOnceWith(`${A}#part`, kept);
  });

  test('tab-summary-handed-to-the-session', async () => {
    const id = activeId();
    await audit(A);
    expect(updateVisitAudit).toHaveBeenLastCalledWith(A, summaryOf(id));
    updateVisitAudit.mockClear();
    const berlin = controller.openLocationTab(BERLIN)!;
    await audit(B);
    expect(summaryOf(berlin)).toBeDefined();
    expect(updateVisitAudit).not.toHaveBeenCalled();
  });
});
