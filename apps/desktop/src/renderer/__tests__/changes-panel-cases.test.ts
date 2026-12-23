// @vitest-environment jsdom
// Acceptance: specs/changes-panel.feature.md (The timeline, Diff), specs/surface-parts.feature.md (An answer is of one page)
import { act, createElement } from 'react';
import { beforeEach, expect, test, vi } from 'vitest';
import type { SeoAuditResponse } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { DIFF_REGIONS, DIFF_REGION_LABELS, type Change, type DiffRegion, type SnapshotDiff } from '@app/specs/capture.spec';
import type { CaptureAnswer, DiffAnswer, HistoryAnswer, HistoryVersion } from '@app/specs/changes.spec';
import type { ProjectsAnswer } from '@app/specs/projects.spec';
import type { ScreenshotsAnswer, TakeScreenshotAnswer } from '@app/specs/screenshot.spec';
import { VERSIONS_SHOWN } from '../changes-view';
import { later, panelCases, panelHost } from './panel-cases';
import { tabAt } from './search-panels-fixtures';

type Asked<I, A> = { readonly input: I; readonly answer: (value: A) => void; readonly fail: (reason: unknown) => void };
const main = vi.hoisted(() => ({ history: [] as unknown[], diff: [] as unknown[], capture: [] as unknown[], projects: [] as unknown[], pages: [] as unknown[], shots: [] as unknown[], take: [] as unknown[] }));
vi.mock('../ipc', () => {
  const never = () => new Promise<never>(() => undefined);
  const kept = (list: unknown[]) => (input: unknown) => {
    const asked = later<unknown>();
    list.push({ input, answer: asked.answer, fail: asked.fail });
    return asked.promise;
  };
  return {
    actions: {},
    ipc: {
      changes: { history: { query: kept(main.history) }, diff: { query: kept(main.diff) }, capture: { mutate: kept(main.capture) } },
      projects: { list: { query: kept(main.projects) }, forPage: { query: kept(main.pages) } },
      screenshots: { list: { query: kept(main.shots) }, image: { query: never }, take: { mutate: kept(main.take) }, cancelArea: { mutate: never } },
    },
  };
});

const PAGE = 'https://www.example.com/a';
const OTHER = 'https://www.example.com/b';
const { draw, settle, all, find, one, text, press, goElsewhere, focused, elsewhere } = panelHost();
const histories = main.history as Asked<{ url: string; limit: number; cursor?: unknown }, HistoryAnswer>[];
const diffs = main.diff as Asked<{ fromVersionId: string; toVersionId: string }, DiffAnswer>[];
const projectReads = main.projects as Asked<undefined, ProjectsAnswer>[];
const pageReads = main.pages as Asked<{ url: string }, ProjectsAnswer>[];
const shotReads = main.shots as Asked<{ url: string }, ScreenshotsAnswer>[];
const takes = main.take as Asked<{ tabId: number }, TakeScreenshotAnswer>[];
const captures = main.capture as Asked<{ tabId: number }, CaptureAnswer>[];

/** `n` versions of a lane, newest first: `v<n>` … `v1`. */
const versions = (n: number, laneKey = 'lane'): HistoryVersion[] =>
  Array.from({ length: n }, (_, i) => ({ versionId: `${laneKey === 'lane' ? 'v' : laneKey}${n - i}`, createdAt: 1_700_000_000_000 + (n - i) * 60_000, captureCount: 1, lastCapturedAt: null, laneKey, renderProfile: null, searchParams: null, parentVersionId: i === n - 1 ? null : `v${n - i - 1}`, summary: null, changeCount: null }));
const diffOf = (changes: Change[] = [], partial = false): SnapshotDiff => {
  const summary = Object.fromEntries(DIFF_REGIONS.map((region) => [region, { added: 0, removed: 0, changed: 0 }])) as SnapshotDiff['summary'];
  for (const change of changes) summary[change.region as DiffRegion][change.kind] += 1;
  return { engine: 1, changes, summary, changeCount: changes.length, truncated: false, partial };
};
const title: Change = { region: 'head', field: 'title', kind: 'changed', before: 'Cold brew', after: 'Hot brew', context: null };
const auditOf = (url: string): SeoAuditResponse => ({ status: 'ready', url, audit: { takenAt: 1, indexability: { robots: null } } }) as unknown as SeoAuditResponse;

let show: (url: string, over?: Partial<TabState>, audit?: SeoAuditResponse) => Promise<void>;
let paletteCapture: (url: string, take: () => Promise<CaptureAnswer | null>) => Promise<unknown>;
const listed = (list: HistoryVersion[], next: HistoryAnswer['next'] = null) => act(async () => histories.at(-1)!.answer({ versions: list, next }));
const compared = (diff: SnapshotDiff | null) => act(async () => diffs.at(-1)!.answer(diff));
const pair = () => [diffs.at(-1)!.input.fromVersionId, diffs.at(-1)!.input.toVersionId];
const point = (side: 'before' | 'after') => one(side === 'before' ? 'changes-compare' : 'changes-after');
const version = (id: string) => find(`[data-version-id="${id}"]`);
const state = () => one('changes-diff')?.dataset.state;
const saved: CaptureAnswer = { status: 'captured', captureId: 'c', versionId: 'v4', newVersion: true, changeCount: 1 };

beforeEach(async () => {
  for (const list of Object.values(main)) list.length = 0;
  vi.resetModules();
  const { Changes } = await import('../components/changes/Changes');
  ({ capturePageAt: paletteCapture } = await import('../changes-palette'));
  show = (url, over = {}, audit = auditOf(url)) => draw(createElement(Changes, { tab: { ...tabAt(url), ...over }, response: audit }));
});

panelCases('changes', {
  'partial-answer': async () => {
    await show(PAGE);
    await listed(versions(2));
    // Nothing found in captures cut short: said of what was read, never of the page.
    await compared(diffOf([], true));
    expect(one('changes-diff-count')!.textContent).toBe('No changes in what was read');
    expect(one('changes-diff-same')!.textContent).toBe('What was read of both versions is the same. The rest was not compared.');
    expect(one('changes-partial')).not.toBeNull();
    await press(one('changes-unchanged-toggle'));
    expect(find('.changes-unchanged')!.textContent).toContain('No change found, in what was read of');
    expect(text()).not.toMatch(/unchanged|read the same|No change in/);
    // The same of captures read whole is a plain claim.
    await show(OTHER);
    await listed(versions(2));
    await compared(diffOf());
    expect(one('changes-diff-count')!.textContent).toBe('No changes');
    expect(one('changes-diff-same')!.textContent).toBe('These versions read the same.');
    expect(one('changes-unchanged-toggle')!.textContent).toBe('Show unchanged');
  },
  'failed-answer': async () => {
    await show(PAGE);
    await act(async () => histories[0]!.fail(new Error('gone')));
    expect(one('changes-error')).not.toBeNull();
    expect(one('changes-empty')).toBeNull();
    await press(one('changes-retry'));
    await listed(versions(2));
    await act(async () => diffs[0]!.fail(new Error('gone')));
    expect(state()).toBe('error');
    expect(one('changes-diff-count')).toBeNull();
    // A version that could not be saved is said to be so, and the comparison stays.
    await press(one('changes-diff-retry'));
    await compared(diffOf([title]));
    await press(one('changes-capture'));
    await act(async () => captures[0]!.fail(new Error('gone')));
    expect(one('changes-capture-status')!.dataset.outcome).toBe('failed');
    expect(state()).toBe('ready');
  },
  'answer-for-the-page-before': async () => {
    await show(PAGE);
    await listed(versions(2));
    const [, before] = [diffs[0]!, histories[0]!];
    await show(OTHER, {}, auditOf(PAGE));
    // The last page's history, comparison and audit are none of this one's.
    before.answer({ versions: versions(9), next: null });
    await compared(diffOf([title]));
    expect(one('changes-loading')).not.toBeNull();
    expect(state()).toBeUndefined();
    expect(one('changes-capture')!.getAttribute('aria-disabled')).toBe('true');
    await listed(versions(3));
    expect(pair()).toEqual(['v2', 'v3']);
    // A capture of the last page that ends now moves nothing here.
    const reads = histories.length;
    await act(async () => paletteCapture(PAGE, async () => saved));
    expect(histories).toHaveLength(reads);
    // An audit of a page that differs at the end of a long address only is another page's.
    const long = `${PAGE}?q=${'x'.repeat(3_000)}`;
    await show(`${long}b`, {}, auditOf(`${long}a`));
    expect(one('changes-capture')!.getAttribute('aria-disabled')).toBe('true');
  },
  'answer-after-another-choice': async () => {
    await show(PAGE);
    await listed(versions(3));
    expect(pair()).toEqual(['v2', 'v3']);
    // A comparison chosen while a capture is under way stays when it is saved.
    await press(one('changes-capture'));
    await press(point('before'));
    await press(version('v1'));
    expect(pair()).toEqual(['v1', 'v3']);
    const asked = diffs.length;
    await act(async () => captures[0]!.answer(saved));
    await listed(versions(4));
    expect(diffs).toHaveLength(asked);
    expect(version('v1')!.getAttribute('aria-pressed')).toBe('true');
    expect(one('changes-capture-status')!.dataset.outcome).toBe('new');
    // One started after the choice shows what it saved.
    await press(one('changes-capture'));
    await act(async () => captures[1]!.answer({ ...saved, versionId: 'v5' }));
    await listed(versions(5));
    expect(pair()).toEqual(['v4', 'v5']);
    // The answer for the pair left is not shown for the pair chosen since.
    const left = diffs.at(-1)!;
    await press(version('v2') ?? version('v3'));
    await act(async () => left.answer(diffOf([title])));
    expect(state()).toBe('loading');
  },
  'navigation-while-waiting': async () => {
    await show(PAGE);
    await listed(versions(2));
    await press(one('changes-capture'));
    await show(OTHER);
    // Focus was on Save version, which the next page draws again: it goes to the card.
    expect(focused()!.className).toContain('changes-capture-card');
    await listed([]);
    await act(async () => captures[0]!.answer(saved));
    expect(one('changes-capture-status')!.textContent).toBe('');
    expect(one('changes-empty')).not.toBeNull();
    expect(one('changes-capture')!.dataset.busy).toBe('false');
    // And to the hint on a page that has no history at all.
    one('changes-capture')!.focus();
    await show('about:blank');
    expect(focused()).toBe(one('changes-no-page'));
  },
  'focused-control-goes-away': async () => {
    await show(PAGE);
    await act(async () => histories[0]!.fail(new Error('gone')));
    // Retry, then its answer.
    await press(one('changes-retry'));
    await listed([]);
    expect(focused()!.className).toContain('changes-capture-card');
    // Save version is one control from no versions to the first, and through every lane.
    one('changes-capture')!.focus();
    const save = one('changes-capture');
    await press(save);
    await act(async () => captures[0]!.answer({ ...saved, versionId: 'v1', changeCount: null }));
    await listed([...versions(2), ...versions(1, 'phone')], { createdAt: 1, id: 'v1' });
    expect(focused()).toBe(save);
    // The comparison's Retry leaves the focus on its card.
    await act(async () => diffs.at(-1)!.fail(new Error('gone')));
    await press(one('changes-diff-retry'));
    expect(focused()).toBe(one('changes-diff'));
    // Load more goes with the last page: focus stays in the list.
    await press(point('after'));
    await press(one('changes-load-more'));
    await listed([]);
    expect(focused()).toBe(version('v2'));
    // Unless the user has gone elsewhere meanwhile.
    await act(async () => diffs.at(-1)!.fail(new Error('gone')));
    await press(one('changes-diff-retry'));
    await goElsewhere();
    await compared(diffOf());
    expect(focused()).toBe(elsewhere());
  },
});

const NEXT = { createdAt: 1, id: 'c' };

test('changes-load-more-during-a-reload', async () => {
  await show(PAGE);
  await listed(versions(45).slice(0, 20), NEXT);
  await press(point('after'));
  await press(one('changes-load-more'));
  const more = histories.at(-1)!;
  await act(async () => void paletteCapture(PAGE, async () => ({ ...saved, versionId: 'v46' })));
  await act(async () => more.answer({ versions: versions(45).slice(20, 40), next: { createdAt: 2, id: 'd' } }));
  // The read after the capture asked for the 20 that were listed then: it is asked again for the 40.
  await listed(versions(46).slice(0, 20), NEXT);
  expect(histories.at(-1)!.input.limit).toBe(40);
  await listed(versions(46).slice(0, 40), { createdAt: 3, id: 'e' });
  expect(all('[data-testid="changes-version"]')).toHaveLength(40);
});

test('changes-chosen-versions-stay', async () => {
  const { SheetKept } = await import('../components/seo/SheetSection');
  const { Changes } = await import('../components/changes/Changes');
  const kept = { chosen: new Map<string, unknown>(), led: new Map<string, unknown>() };
  const panel = (url: string) => draw(createElement(SheetKept, { value: kept }, createElement(Changes, { tab: tabAt(url), response: auditOf(url) })));
  await panel(PAGE);
  // 25 versions, 20 of them listed: v25 … v6.
  await listed(versions(25).slice(0, 20), NEXT);
  await press(one('changes-capture'));
  await press(point('before'));
  await press(version('v6'));
  expect(pair()).toEqual(['v6', 'v25']);
  const asked = diffs.length;
  await act(async () => captures[0]!.answer({ ...saved, versionId: 'v26' }));
  // The page that was enough ends before the version chosen: the read goes on to it.
  await listed(versions(26).slice(0, 20), NEXT);
  expect(histories.at(-1)!.input.cursor).toEqual(NEXT);
  await listed(versions(26).slice(20), null);
  expect(diffs).toHaveLength(asked);
  expect(version('v6')!.getAttribute('aria-pressed')).toBe('true');
  // Another panel and back: the first read already goes as far as the choice.
  await draw(createElement('p'));
  await panel(PAGE);
  await listed(versions(26).slice(0, 20), NEXT);
  expect(state()).toBeUndefined();
  await listed(versions(26).slice(20, 22), NEXT);
  expect(pair()).toEqual(['v6', 'v25']);
  // Out of reach: said, and nothing else is compared in its place.
  await draw(createElement('p'));
  await panel(PAGE);
  const before = diffs.length;
  for (let read = 0; read < 10; read++) await listed(versions(26).slice(0, 20), NEXT);
  expect(state()).toBe('further');
  expect(one('changes-diff')!.textContent).toContain('further back');
  expect(diffs).toHaveLength(before);
  // Load more finds it.
  await press(find('.changes-diff button'));
  await listed(versions(26).slice(20), null);
  expect(pair()).toEqual(['v6', 'v25']);
  // What was chosen on this page is not looked for on another page of the same document.
  await panel(OTHER);
  await listed(versions(3));
  expect(pair()).toEqual(['v2', 'v3']);
});

test('changes-failures-are-said', async () => {
  await show(PAGE);
  // Main reads empty and says it failed: not "no captures yet".
  await act(async () => histories[0]!.answer({ versions: [], next: null, failed: true }));
  expect(one('changes-empty')).toBeNull();
  await press(one('changes-retry'));
  await act(async () => histories.at(-1)!.answer({ versions: [], next: null, skipped: true }));
  expect(one('changes-empty')).toBeNull();
  expect(one('changes-skipped')!.textContent).toContain('could not be read back');
  await show(OTHER);
  await listed(versions(22).slice(0, 20), NEXT);
  await press(point('after'));
  await press(version('v3'));
  // The version before is further back; a failed Load more is said beside this button.
  expect(state()).toBe('more');
  await press(find('.changes-diff button'));
  await act(async () => histories.at(-1)!.answer({ versions: [], next: null, failed: true }));
  expect(one('changes-diff')!.textContent).toContain('More versions could not be read.');
  await press(find('.changes-diff button'));
  await listed(versions(22).slice(20));
  await act(async () => diffs.at(-1)!.answer({ failed: true }));
  expect(state()).toBe('error');
  await press(one('changes-diff-retry'));
  await compared(null);
  expect(state()).toBe('none');
  // The screenshots and the projects.
  expect(one('screenshots')!.dataset.state).toBe('loading');
  await act(async () => shotReads.at(-1)!.answer({ screenshots: [], next: null, failed: true }));
  expect(one('screenshots')!.dataset.state).toBe('error');
  expect(one('screenshots-empty')).toBeNull();
  await act(async () => (projectReads.at(-1)!.answer({ projects: [], failed: true }), pageReads.at(-1)!.answer({ projects: [], failed: true })));
  expect(one('changes-projects-failed')!.textContent).toContain('Projects could not be read');
  await press(find('[data-testid="changes-projects-failed"] button'));
  await act(async () => (projectReads.at(-1)!.answer({ projects: [] }), pageReads.at(-1)!.answer({ projects: [] })));
  expect(one('changes-projects-failed')).toBeNull();
  expect(focused()).toBe(one('changes-project'));
});

test('changes-screenshot-of-another-page', async () => {
  const shot: TakeScreenshotAnswer = { status: 'saved', id: 's', kind: 'viewport', width: 10, height: 10, bytes: 5, truncated: false };
  await show(PAGE);
  await listed(versions(2));
  await press(one('screenshot-viewport'));
  // Its file is being written as the tab goes to another page.
  await show(OTHER);
  await listed(versions(2));
  const reads = shotReads.length;
  await act(async () => takes[0]!.answer(shot));
  expect(one('changes-capture-status')!.textContent).toBe('');
  expect(shotReads).toHaveLength(reads);
  // A reload or an in-page link on the way is still this page.
  await press(one('screenshot-viewport'));
  await show(`${OTHER}#part`, { documentSeq: 9 });
  await act(async () => takes[1]!.answer(shot));
  expect(one('changes-capture-status')!.textContent).not.toBe('');
  expect(shotReads.length).toBeGreaterThan(reads);
});

test('changes-counts-of-what-is-listed', async () => {
  const { SheetStatus } = await import('../components/seo/sheet-status');
  const { Changes } = await import('../components/changes/Changes');
  let status: string | null = null;
  const panel = (url: string) => draw(createElement(SheetStatus, { value: (said: string | null) => void (status = said ?? status) }, createElement(Changes, { tab: tabAt(url), response: auditOf(url) })));
  const sizes = () => [...new Set(all('.changes-versions li').map((item) => item.getAttribute('aria-setsize')))];
  const many = VERSIONS_SHOWN + 10;
  const answer = (value: HistoryAnswer) => act(async () => histories.at(-1)!.answer(value));
  // All of it is listed: exact.
  await panel(PAGE);
  await answer({ versions: [...versions(many), ...versions(1, 'phone')], next: null });
  await press(point('after'));
  expect(sizes()).toEqual([String(many)]);
  expect(one('changes-older')!.textContent).toBe('10 older');
  expect(all('[data-testid="changes-lane"] .seo-segment-count').map((count) => count.textContent)).toEqual([String(many), '1']);
  expect(status).toBe(`${many + 1} saved versions`);
  await press(one('changes-older'));
  expect(one('changes-newer')!.textContent).toBe('10 newer');
  await press(point('before'));
  await press(version(`v${many - 3}`));
  expect(one('changes-between')!.textContent).toBe('2 versions between these two are not compared.');
  // More pages to read: how many there are is not known, but every newer one, and each one between, is listed.
  await panel(OTHER);
  await answer({ versions: versions(many), next: NEXT });
  await press(point('after'));
  expect(sizes()).toEqual(['-1']);
  expect(one('changes-older')!.textContent).toBe('10+ older');
  expect(status).toBe(`${many}+ saved versions`);
  await press(one('changes-older'));
  expect(one('changes-newer')!.textContent).toBe('10 newer');
  await press(point('before'));
  await press(version(`v${many - 2}`));
  expect(one('changes-between')!.textContent).toBe('1 version between these two is not compared.');
  // A version without a summary, its parent not listed: gone only when all there is is listed.
  const orphan = (over: object) => ({ versions: versions(many).map((entry, i) => (i === 0 ? { ...entry, parentVersionId: 'gone', summary: null } : entry)), next: null, ...over }) as HistoryAnswer;
  for (const [i, [over, said]] of ([[{ next: NEXT }, 'What changed could not be read'], [{ skipped: true }, 'What changed could not be read'], [{}, 'Earlier versions removed']] as const).entries()) {
    await panel(`${PAGE}/orphan-${i}`);
    await answer(orphan(over));
    if (one('changes-version-summary') === null) await press(point('after'));
    expect(one('changes-version-summary')!.textContent).toBe(said);
  }
  // One could not be read back: it may be any of them.
  await panel(`${PAGE}/skipped`);
  await answer({ versions: [...versions(many), ...versions(1, 'phone')], next: null, skipped: true });
  await press(point('after'));
  expect(sizes()).toEqual(['-1']);
  expect(all('[data-testid="changes-lane"] .seo-segment-count').map((count) => count.textContent)).toEqual([`${many}+`, '1+']);
  await press(one('changes-older'));
  expect(one('changes-newer')!.textContent).toBe('10+ newer');
  await press(point('before'));
  expect(sizes()).toEqual(['-1']);
  await press(version(`v${many - 2}`));
  expect(one('changes-between')!.textContent).toBe('At least 1 version between these two is not compared.');
  await press(version(`v${many - 3}`));
  expect(one('changes-between')!.textContent).toBe('At least 2 versions between these two are not compared.');
  await panel(`${PAGE}/one`);
  await answer({ versions: versions(1), next: null, skipped: true });
  expect(status).toBe('1+ saved versions');
  // The gallery, closed: none of its screenshots could be read back.
  await act(async () => shotReads.at(-1)!.answer({ screenshots: [], next: null, skipped: true }));
  expect(one('screenshots-toggle')!.textContent).toBe('Screenshots · 0+');
});

test('changes-list-built-when-opened', async () => {
  await show(PAGE);
  const many = VERSIONS_SHOWN * 2 + 10;
  await listed(versions(many));
  expect(all('[data-testid="changes-version"]')).toHaveLength(0);
  await press(point('after'));
  // As many as fit the window, with the way to the rest.
  const drawn = () => all('[data-testid="changes-version"]').map((row) => row.dataset.versionId);
  expect(drawn()).toHaveLength(VERSIONS_SHOWN);
  expect(one('changes-older')!.textContent).toBe(`${VERSIONS_SHOWN + 10} older`);
  expect(one('changes-newer')).toBeNull();
  const key = (name: string) => act(async () => focused()!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true })));
  version(`v${many}`)!.focus();
  await key('End');
  await settle();
  expect(focused()).toBe(version('v1'));
  expect(drawn()).toHaveLength(VERSIONS_SHOWN);
  await key('Home');
  expect(focused()).toBe(version(`v${many}`));
  // The last step to the end takes its button away: focus stays in the list.
  await press(one('changes-older'));
  await press(one('changes-older'));
  expect(one('changes-older')).toBeNull();
  expect(focused()!.dataset.testid).toBe('changes-version');
  expect(focused()!.getAttribute('tabindex')).toBe('0');
  await press(point('after'));
  expect(drawn()).toEqual([]);
});

test('changes-rows-are-worked-out-once', async () => {
  await show(PAGE);
  await listed(versions(2));
  const changes = Array.from({ length: 500 }, (): Change => ({ region: 'nav', field: 'link', kind: 'changed', before: 'a b '.repeat(50), after: 'a c '.repeat(50), context: null }));
  await compared(diffOf(changes));
  expect(all('[data-testid="changes-change"]')).toHaveLength(500);
  expect(all('[data-testid="changes-segment"]').length).toBeLessThanOrEqual(5_000);
  expect(one('changes-diff-count')!.textContent).toBe('500 changes');
  // Showing the other regions leaves the rows as they are.
  const cut = vi.spyOn(Intl.Segmenter.prototype, 'segment');
  await press(one('changes-unchanged-toggle'));
  expect(one('changes-unchanged')!.textContent).toContain(DIFF_REGION_LABELS.head);
  expect(cut).not.toHaveBeenCalled();
  cut.mockRestore();
});
