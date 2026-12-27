// @vitest-environment jsdom
// Spec: specs/site-crawl.spec.ts (CRAWL_VIEW_TEXT, CRAWL_SCORE_LABEL, CRAWL_PAGE_FLAGS, CRAWL_PAGE_SORTS, CRAWL_PAGE_FILTERS,
// CRAWL_PAGES_LIMITS, CRAWL_RULE_IDS, CRAWL_EXCLUDED_CATEGORIES, CRAWL_EXCLUDED_RULES, CRAWL_REFUSAL_TEXT, CRAWL_INTERVAL_MS,
// CRAWL_LIMITS), specs/site-crawl.schema.ts (CrawlStatusView, CrawlRunView, CrawlPageListRow, CrawlWatchView: types only),
// specs/fetcher.spec.ts (FETCH_DISCLOSURE), specs/data-sources.spec.ts (LEGAL_GATE_NOTE)
// Acceptance: specs/site-crawl.feature.md (Pages and Site structure, Task 7: The crawl sheet, Pages, Site structure,
// Entry points) · plan docs/plans/phase-12-big-bets.md Decision 6 (the score label, the rule-set note, retention per
// run, FETCH_DISCLOSURE), Task 7 (renderer `crawl-view.test.ts`), "As built" (the renderer reads `available` from main)
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { LEGAL_GATE_NOTE } from '@app/specs/data-sources.spec';
import { FETCH_DISCLOSURE } from '@app/specs/fetcher.spec';
import { SEO_CATEGORY_LABELS } from '@app/specs/seo-rules.spec';
import type { CrawlPageListRow, CrawlPagesAnswer, CrawlRunView, CrawlStatusView, CrawlStructureAnswer, CrawlWatchView } from '@app/specs/site-crawl.schema';
import {
  CRAWL_EXCLUDED_CATEGORIES,
  CRAWL_INTERVAL_MS,
  CRAWL_LIMITS,
  CRAWL_PAGE_FLAGS,
  CRAWL_PAGE_OUTCOMES,
  CRAWL_PAGES_LIMITS,
  CRAWL_REFRESH_MS,
  CRAWL_REFUSAL_TEXT,
  CRAWL_ROBOTS_UNREACHABLE_MESSAGE,
  CRAWL_SCORE_LABEL,
  CRAWL_VIEW_TEXT,
  type CrawlServiceAnswer,
} from '@app/specs/site-crawl.spec';
import { crawlPaletteSources } from '../crawl-palette';
import {
  CRAWL_PAGE_COLUMNS,
  answerText,
  crawlFormFor,
  crawlHeadline,
  crawlOptionsText,
  crawlRuleSetNote,
  crawlSiteOf,
  crawlStartInput,
  csvAnswerText,
  depthBars,
  openInTab,
  openTargetOf,
  pageFindings,
  pageFlagsText,
  pageLabel,
  pageOutcomeText,
  pagesQueryWith,
  refreshDelay,
  robotsSummary,
  robotsText,
  pagingOf,
  runCrawlWatch,
  runActionSaid,
  runRowOf,
  runSizeText,
  saidOf,
  startControl,
  startSaid,
  CRAWL_STARTED_TEXT,
  crawlSaidHolds,
  treeNodeLabel,
  DEFAULT_PAGES_QUERY,
} from '../crawl-view';
import type { PaletteContext } from '../palette/registry';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const RUN_ID = '01900000-0000-7000-8000-0000000000a1';
const SETTINGS = { startUrl: 'https://example.com/', scope: 'host', include: [], exclude: [], maxPages: 500, intervalMs: 1_000, sitemaps: true } as const;

const run = (changes: Partial<CrawlRunView> = {}): CrawlRunView => ({
  id: RUN_ID,
  projectId: null,
  startUrl: 'https://example.com/',
  settings: { ...SETTINGS, include: [], exclude: [] },
  state: 'paused',
  reason: 'user',
  counts: { pages: 12, queued: 30, refused: 2, failed: 1, bytes: 1_572_864 },
  createdAt: 1,
  updatedAt: 2,
  finishedAt: null,
  ...changes,
});

const view = (changes: Partial<CrawlStatusView> = {}): CrawlStatusView => ({ available: false, activeRunId: null, runs: [run()], ...changes });

const pageRow = (changes: Partial<CrawlPageListRow> = {}): CrawlPageListRow => ({
  url: 'https://example.com/a',
  depth: 1,
  outcome: 'crawled',
  status: 200,
  finalUrl: null,
  contentType: 'text/html',
  title: 'A',
  canonical: null,
  indexable: true,
  robotsCrawl: 'allowed',
  robotsGooglebot: 'allowed',
  wordCount: 400,
  linkTotal: 10,
  linksCut: false,
  score: 88,
  findings: [{ id: 'title-too-short', severity: 'warning' }],
  outlinks: 10,
  bytes: 1_000,
  fetchedAt: 1,
  inlinks: 3,
  ...changes,
});

describe('the crawl view model', () => {
  test('crawl-view-start-form-defaults-to-the-active-tab-site', () => {
    expect(crawlSiteOf('https://www.example.com/blog/post?x=1#top')).toBe('https://www.example.com/');
    expect(crawlSiteOf('http://127.0.0.1:3000/app')).toBe('http://127.0.0.1:3000/');
    expect(crawlSiteOf('about:blank')).toBeNull();
    expect(crawlSiteOf('')).toBeNull();
    const form = crawlFormFor('https://www.example.com/blog/post');
    expect(form).toEqual({ startUrl: 'https://www.example.com/', scope: 'host', include: '', exclude: '', maxPages: String(CRAWL_LIMITS.defaultMaxPages), intervalMs: CRAWL_INTERVAL_MS.default, sitemaps: true });
    expect(crawlFormFor(undefined).startUrl).toBe('');
    // The form becomes main's input: prefixes one per line, numbers parsed; main checks it again.
    expect(crawlStartInput({ ...form, include: '/blog\n\n /docs ', exclude: '/blog/tag', maxPages: '200' }, null)).toEqual({
      ok: true,
      input: { settings: { startUrl: 'https://www.example.com/', scope: 'host', include: ['/blog', '/docs'], exclude: ['/blog/tag'], maxPages: 200, intervalMs: 1_000, sitemaps: true }, projectId: null },
    });
    expect(crawlStartInput({ ...form, startUrl: 'ftp://x' }, null)).toMatchObject({ ok: false });
    expect(crawlStartInput({ ...form, maxPages: '0' }, null)).toMatchObject({ ok: false });
    expect(crawlStartInput({ ...form, maxPages: String(CRAWL_LIMITS.maxPagesCap + 1) }, null)).toMatchObject({ ok: false });
    expect(crawlStartInput({ ...form, include: 'blog' }, null)).toMatchObject({ ok: false });
    expect(crawlStartInput({ ...form, include: Array.from({ length: CRAWL_LIMITS.maxPrefixes + 1 }, (_, i) => `/p${i}`).join('\n') }, null)).toMatchObject({ ok: false });
    expect(crawlStartInput(form, RUN_ID)).toMatchObject({ ok: true, input: { projectId: RUN_ID } });
  });

  test('crawl-view-gated-disabled', () => {
    // As shipped, main's view says `available: false`: Start and Resume are disabled, with the gate's note.
    expect(startControl(view())).toEqual({ disabled: true, note: LEGAL_GATE_NOTE });
    const paused = runRowOf(run(), view());
    expect(paused.resume).toEqual({ shown: true, disabled: true, note: LEGAL_GATE_NOTE });
    // Existing runs can still be viewed, exported and deleted (and a paused one cancelled).
    expect(paused.canDelete).toBe(true);
    expect(paused.canExport).toBe(true);
    expect(paused.canCancel).toBe(true);
    // Loading: nothing to start yet, no note.
    expect(startControl(null)).toEqual({ disabled: true, note: null });
  });

  test('crawl-view-injected-open-gate', () => {
    const open = view({ available: true });
    expect(startControl(open)).toEqual({ disabled: false, note: null });
    expect(runRowOf(run(), open).resume).toEqual({ shown: true, disabled: false, note: null });
    // One crawl at a time: a running one disables Start, and shows Pause and Cancel, never Resume.
    const running = view({ available: true, activeRunId: RUN_ID, runs: [run({ state: 'running', reason: null })] });
    expect(startControl(running)).toEqual({ disabled: true, note: CRAWL_REFUSAL_TEXT.busy });
    const row = runRowOf(running.runs[0]!, running);
    expect(row).toMatchObject({ canPause: true, canCancel: true, resume: { shown: false } });
    // Finished runs: no pause, resume or cancel; delete and export stay.
    for (const state of ['done', 'cancelled', 'failed'] as const) {
      expect(runRowOf(run({ state, reason: null }), open)).toMatchObject({ canPause: false, canCancel: false, canDelete: true, canExport: true, resume: { shown: false } });
    }
    // A run whose settings no longer parse is never offered Resume.
    expect(runRowOf(run({ settings: null }), open).resume.shown).toBe(false);
  });

  test('crawl-view-run-size-and-retention-note', () => {
    expect(runSizeText(run().counts)).toBe('1.6 MB fetched');
    expect(runSizeText({ pages: 1, queued: 0, refused: 0, failed: 0, bytes: 900 })).toBe('900 B fetched');
    const row = runRowOf(run(), view());
    expect(row.size).toBe('1.6 MB fetched');
    // The page count shows once, in the progress line (the card reads "12 pages recorded · … · 1.6 MB fetched").
    expect(row.progress).toMatch(/^12 pages recorded · /);
    expect(`${row.progress} · ${row.size}`.match(/\bpages?\b/g)).toHaveLength(1);
    expect(row.progress).toContain('30 queued');
    expect(row.progress).toContain('2 refused');
    expect(row.progress).toContain('1 failed');
    expect(CRAWL_VIEW_TEXT.retentionNote.toLowerCase()).toContain('deleted per run');
    // A slow-down pause says why.
    expect(runRowOf(run({ reason: 'slow-down' }), view()).state).toContain('slow down');
    // A robots.txt pause says why, and that Resume tries again (council review round 2, item D).
    const robots = runRowOf(run({ reason: 'robots-unreachable' }), view({ available: true }));
    expect(robots.state).toBe(`Paused: ${CRAWL_ROBOTS_UNREACHABLE_MESSAGE}`);
    expect(robots.state).toBe("Paused: frost could not read the site's robots.txt. Resume to try again.");
    expect(robots.resume).toMatchObject({ shown: true, disabled: false });
  });

  test('crawl-view-status-line-clears-when-the-run-moves-on', () => {
    // "Crawl started." holds while its run is not in the view yet, queued or running; Done (or any other state) clears it.
    const started = startSaid({ status: 'started', runId: RUN_ID })!;
    expect(started.text).toBe(CRAWL_STARTED_TEXT);
    expect(crawlSaidHolds(started, view({ runs: [] }))).toBe(true);
    expect(crawlSaidHolds(started, null)).toBe(true);
    for (const state of ['queued', 'running'] as const) expect(crawlSaidHolds(started, view({ runs: [run({ state })] })), state).toBe(true);
    for (const state of ['paused', 'done', 'cancelled', 'failed'] as const) expect(crawlSaidHolds(started, view({ runs: [run({ state })] })), state).toBe(false);
    // Another run's state says nothing about it.
    expect(crawlSaidHolds(started, view({ runs: [run({ id: '01900000-0000-7000-8000-0000000000a2', state: 'done' }), run({ state: 'running' })] }))).toBe(true);
    // A run action's refusal holds while the run stays in the state it was asked in.
    const refused = runActionSaid({ status: 'refused', reason: 'busy' }, run({ state: 'paused' }))!;
    expect(refused.text).toBe(CRAWL_REFUSAL_TEXT.busy);
    expect(crawlSaidHolds(refused, view({ runs: [run({ state: 'paused' })] }))).toBe(true);
    expect(crawlSaidHolds(refused, view({ runs: [run({ state: 'running' })] }))).toBe(false);
    // Done answers say nothing (the run's card shows the state); a start refusal is not about a run and holds.
    expect(runActionSaid({ status: 'ok' }, run())).toBeNull();
    expect(runActionSaid({ status: 'resumed', runId: RUN_ID }, run())).toBeNull();
    const gate = startSaid({ status: 'refused', reason: 'unavailable', note: LEGAL_GATE_NOTE })!;
    expect(gate).toEqual({ text: LEGAL_GATE_NOTE, run: null });
    expect(crawlSaidHolds(gate, view({ runs: [run({ state: 'done' })] }))).toBe(true);
    expect(saidOf(null, null)).toBeNull();
  });

  test('crawl-view-score-label-and-rule-set', () => {
    const score = CRAWL_PAGE_COLUMNS.find((column) => column.id === 'score');
    expect(score?.label).toBe(CRAWL_SCORE_LABEL);
    const note = crawlRuleSetNote();
    // The categories the crawl rule set uses, by their labels; what it leaves out, with reasons.
    expect(note.categories).toContain(SEO_CATEGORY_LABELS.title);
    expect(note.categories).toContain(SEO_CATEGORY_LABELS.schema);
    expect(note.categories).not.toContain(SEO_CATEGORY_LABELS.performance);
    for (const [category, reason] of Object.entries(CRAWL_EXCLUDED_CATEGORIES)) expect(note.excluded).toContainEqual({ label: SEO_CATEGORY_LABELS[category as keyof typeof SEO_CATEGORY_LABELS], reason });
    expect(note.excluded.some((item) => item.label.includes('H1') || item.label.includes('h1'))).toBe(true);
    // Never "health score", anywhere the sheet's words come from.
    const words = JSON.stringify([CRAWL_VIEW_TEXT.ruleSetIntro, CRAWL_VIEW_TEXT.ruleSetTitle, CRAWL_PAGE_COLUMNS, note]).toLowerCase();
    expect(words).not.toContain('health score');
    expect(CRAWL_VIEW_TEXT.ruleSetIntro).toContain(CRAWL_SCORE_LABEL);
  });

  test('crawl-view-page-flags-and-open-in-tab', async () => {
    expect(pageFlagsText(pageRow({ linksCut: true, linkTotal: 3_000 }))).toEqual([CRAWL_PAGE_FLAGS.linksCut]);
    expect(pageFlagsText(pageRow({ wordCount: 12 }))).toEqual([CRAWL_PAGE_FLAGS.clientRendered]);
    expect(pageFlagsText(pageRow({ wordCount: 12, status: 404 }))).toEqual([]);
    expect(CRAWL_PAGE_FLAGS.linksCut).toBe('links cut at 1 000');
    // "Open in tab" uses the address bar's path (`browser.navigate`), after the sheet closes.
    expect(openTargetOf(pageRow())).toBe('https://example.com/a');
    expect(openTargetOf(pageRow({ url: 'javascript:alert(1)' as string }))).toBeNull();
    const calls: string[] = [];
    const navigate = vi.fn(async (url: string) => {
      calls.push(`navigate ${url}`);
      return true;
    });
    expect(await openInTab('https://example.com/a', { close: () => calls.push('close'), navigate })).toBe(true);
    expect(calls).toEqual(['close', 'navigate https://example.com/a']);
    expect(await openInTab('file:///etc/passwd', { close: () => calls.push('close'), navigate })).toBe(false);
    expect(navigate).toHaveBeenCalledOnce();
  });

  test('crawl-view-pages-paging-and-filters', () => {
    expect(DEFAULT_PAGES_QUERY).toEqual({ filter: {}, sort: 'order', direction: 'asc', offset: 0, limit: CRAWL_PAGES_LIMITS.defaultPageSize });
    expect(DEFAULT_PAGES_QUERY.limit).toBeLessThanOrEqual(CRAWL_PAGES_LIMITS.maxPageSize);
    // A filter or sort change goes back to the first page; an empty value drops the filter.
    const later = { ...DEFAULT_PAGES_QUERY, offset: 100 };
    expect(pagesQueryWith(later, { filter: { indexable: 'no' } })).toEqual({ ...DEFAULT_PAGES_QUERY, filter: { indexable: 'no' } });
    expect(pagesQueryWith({ ...later, filter: { indexable: 'no' } }, { filter: { indexable: undefined } }).filter).toEqual({});
    expect(pagesQueryWith(later, { sort: 'score', direction: 'desc' })).toMatchObject({ sort: 'score', direction: 'desc', offset: 0 });
    expect(pagesQueryWith(later, { offset: 150 })).toMatchObject({ offset: 150 });
    expect(pagingOf({ ...DEFAULT_PAGES_QUERY, offset: 50 }, 120)).toEqual({ text: '51–100 of 120', prev: 0, next: 100 });
    expect(pagingOf(DEFAULT_PAGES_QUERY, 30)).toEqual({ text: '1–30 of 30', prev: null, next: null });
    expect(pagingOf({ ...DEFAULT_PAGES_QUERY, offset: 100 }, 120)).toEqual({ text: '101–120 of 120', prev: 50, next: null });
    expect(pagingOf(DEFAULT_PAGES_QUERY, 0).text).toBe('No pages');
  });

  test('crawl-view-headline', () => {
    expect(crawlHeadline([])).toBe('No pages recorded yet');
    expect(crawlHeadline([{ status: 200, pages: 1 }, { status: 404, pages: 2 }])).toBe('2 of 3 pages answered 404');
    expect(crawlHeadline([{ status: 200, pages: 5 }, { status: 404, pages: 2 }, { status: 503, pages: 1 }])).toBe('3 of 8 pages answered with an error');
    // An error outranks a page with no answer; without one, no answer is the news.
    expect(crawlHeadline([{ status: null, pages: 4 }, { status: 404, pages: 1 }])).toBe('1 of 5 pages answered 404');
    expect(crawlHeadline([{ status: null, pages: 1 }, { status: 200, pages: 49 }])).toBe('1 of 50 pages has no answer');
    expect(crawlHeadline([{ status: 200, pages: 12 }, { status: 301, pages: 1 }])).toBe('All 13 pages answered without an error');
    expect(crawlHeadline([{ status: 200, pages: 1 }])).toBe('The one page answered without an error');
    expect(crawlHeadline([{ status: 404, pages: 1 }])).toBe('1 of 1 page answered 404');
  });

  test('crawl-view-page-text', () => {
    expect(pageLabel('https://example.com/a?b=1', 'https://example.com/')).toBe('/a?b=1');
    expect(pageLabel('https://example.com/', 'https://example.com/start')).toBe('/');
    // Another origin (a `site` crawl's subdomain, http beside https) is never cut to its path.
    expect(pageLabel('https://shop.example.com/a', 'https://example.com/')).toBe('https://shop.example.com/a');
    expect(pageLabel('http://example.com/a', 'https://example.com/')).toBe('http://example.com/a');
    expect(pageOutcomeText(pageRow())).toBeNull();
    expect(pageOutcomeText(pageRow({ status: 404, score: null }))).toBe('Client error, not checked');
    expect(pageOutcomeText(pageRow({ status: 500, score: null }))).toBe('Server error, not checked');
    // Out of time, a job refused, a parse or an audit that failed: the crawler records them all as this one.
    expect(pageOutcomeText(pageRow({ outcome: 'parse-failed', score: null }))).toBe('Its HTML could not be checked');
    const findings = pageFindings(pageRow({ findings: [{ id: 'title-too-short', severity: 'warning' }, { id: 'title-missing', severity: 'error' }] }));
    expect(findings.map(({ severity, word }) => [severity, word])).toEqual([
      ['error', 'Error'],
      ['warning', 'Warning'],
    ]);
    for (const finding of findings) expect(finding.title).not.toBe(finding.id);
  });

  test('crawl-view-outcome-says-what-was-recorded', () => {
    const text = (outcome: CrawlPageListRow['outcome'], status: number | null) => pageOutcomeText(pageRow({ outcome, status, score: null }));
    // Refused before its request (no status), or its redirect refused (the redirect's own status). robots.txt that could
    // not be parsed in time is recorded as blocked, so neither says there was a rule.
    const refusals = {
      'blocked-by-robots': ['robots.txt blocks it or could not be checked, not requested', 'Redirects to a page robots.txt blocks or could not be checked for, not followed'],
      'out-of-scope': ['Outside the crawl’s scope, not requested', 'Redirects out of the crawl’s scope, not followed'],
      'robots-unreachable': ['Its robots.txt could not be read, not requested', 'Redirects to a page whose robots.txt could not be read, not followed'],
    } as const;
    for (const [outcome, [initial, redirect]] of Object.entries(refusals)) {
      expect(text(outcome as keyof typeof refusals, null), outcome).toBe(initial);
      expect(text(outcome as keyof typeof refusals, 302), outcome).toBe(redirect);
    }
    // A public page sent to a private address, and a private start sent anywhere off its origin, a public page included.
    expect(text('private-redirect', 302)).toBe('Redirects to or from a private address, not followed');
    // Only the Content-Type says so; a body cut off, a full queue and no answer read the same.
    expect(text('not-html', 200)).toBe('Not served as HTML, not checked');
    expect(text('unreachable', null)).toBe('Could not be fetched, not checked');
    expect(text('unreachable', 200)).toBe('Could not be fetched, not checked');
    expect(text('timeout', 200)).toBe('Timed out, not checked');
    // Every outcome but a checked page says something; none but a refused redirect speaks of one without a status.
    for (const outcome of CRAWL_PAGE_OUTCOMES) if (outcome !== 'crawled') expect(text(outcome, 302), outcome).toBeTruthy();
  });

  test('crawl-view-options-summary', () => {
    const form = crawlFormFor('https://example.com/');
    expect(crawlOptionsText(form)).toBe('This host · 500 pages · every 1 s');
    expect(crawlOptionsText({ ...form, scope: 'site', maxPages: ' 50 ', intervalMs: 500, include: '/blog', sitemaps: false })).toBe('The whole domain · 50 pages · every 0.5 s · path rules · no sitemaps');
    // The form says which part a problem is about, so the sheet can open the options.
    expect(crawlStartInput({ ...form, startUrl: 'ftp://x' }, null)).toMatchObject({ ok: false, about: 'address' });
    expect(crawlStartInput({ ...form, maxPages: '0' }, null)).toMatchObject({ ok: false, about: 'options' });
    expect(crawlStartInput({ ...form, exclude: 'blog' }, null)).toMatchObject({ ok: false, about: 'options' });
  });

  test('crawl-view-robots-verdicts-and-refresh', () => {
    // Decision 6: the crawl's own verdict and Googlebot's, from the same robots.txt; said once when every page agrees.
    expect(robotsSummary([])).toEqual({ text: null, split: false });
    expect(robotsSummary([{ crawl: 'allowed', googlebot: 'allowed', pages: 3 }])).toEqual({ text: 'robots.txt allows frost-crawl and Googlebot on all 3 pages.', split: false });
    expect(robotsSummary([{ crawl: 'allowed', googlebot: 'blocked', pages: 3 }])).toEqual({ text: 'robots.txt on all 3 pages: frost-crawl: allowed · Googlebot: blocked.', split: false });
    const split = robotsSummary([{ crawl: 'allowed', googlebot: 'allowed', pages: 49 }, { crawl: 'blocked', googlebot: 'blocked', pages: 1 }]);
    expect(split.split).toBe(true);
    expect(split.text).toContain('on 49 of 50 pages');
    expect(robotsText(pageRow({ robotsCrawl: 'allowed', robotsGooglebot: 'blocked' }))).toBe('frost-crawl: allowed · Googlebot: blocked');
    expect(robotsText(pageRow({ robotsCrawl: 'blocked', robotsGooglebot: 'unknown' }))).toBe('frost-crawl: blocked · Googlebot: unknown');
    // While a run runs, its views read again at most every CRAWL_REFRESH_MS; another run or state at once.
    const mark = { runId: RUN_ID, state: 'running' as const, pages: 10, at: 1_000 };
    expect(refreshDelay(null, mark, 1_000)).toBe(0);
    expect(refreshDelay(mark, { ...mark, pages: 10 }, 9_000)).toBeNull();
    expect(refreshDelay(mark, { ...mark, pages: 11 }, 2_000)).toBe(CRAWL_REFRESH_MS - 1_000);
    expect(refreshDelay(mark, { ...mark, pages: 12 }, 1_000 + CRAWL_REFRESH_MS + 1)).toBe(0);
    expect(refreshDelay(mark, { ...mark, state: 'paused' }, 1_001)).toBe(0);
    expect(refreshDelay(mark, { ...mark, runId: 'other' }, 1_001)).toBe(0);
    // A project covering its subdomains starts with the `site` scope.
    expect(crawlFormFor('https://shop.example.com/', 'site').scope).toBe('site');
  });

  test('crawl-view-structure', () => {
    expect(depthBars([])).toEqual([]);
    expect(depthBars([{ depth: 0, pages: 1 }, { depth: 1, pages: 4 }, { depth: 3, pages: 2 }])).toEqual([
      { depth: 0, pages: 1, percent: 25 },
      { depth: 1, pages: 4, percent: 100 },
      { depth: 3, pages: 2, percent: 50 },
    ]);
    expect(treeNodeLabel({ label: '', pages: 1, prefix: null, url: 'https://example.com/' })).toBe('/ (this folder)');
    expect(treeNodeLabel({ label: 'blog', pages: 5, prefix: 'https://example.com/blog/', url: null })).toBe('blog/');
    expect(treeNodeLabel({ label: 'about', pages: 1, prefix: null, url: 'https://example.com/about' })).toBe('about');
    expect(treeNodeLabel({ label: 'https://example.com', pages: 9, prefix: 'https://example.com/', url: null })).toBe('https://example.com');
  });

  test('crawl-view-progress-long-poll', async () => {
    const seen: number[] = [];
    let live = true;
    const answers: (CrawlWatchView | Error)[] = [
      { version: 1, status: view() },
      new Error('ipc down'),
      // An unchanged version (a timeout, or an evicted poll): rest, never spin.
      { version: 1, status: view() },
      { version: 4, status: view({ activeRunId: RUN_ID }) },
    ];
    const watch = vi.fn(async (since: number) => {
      const next = answers.shift();
      if (next === undefined) {
        live = false;
        return { version: since, status: view() };
      }
      if (next instanceof Error) throw next;
      return next;
    });
    const sleep = vi.fn(async () => undefined);
    await runCrawlWatch({ watch, onView: (v) => seen.push(v.version), isLive: () => live, sleep, retryMs: 1_000 });
    // Each poll passes the last version seen; a failed poll and an unchanged answer each rest, then ask again.
    expect(watch.mock.calls.map(([since]) => since)).toEqual([0, 1, 1, 1, 4]);
    expect(seen).toEqual([1, 4]);
    expect(sleep.mock.calls).toEqual([[1_000], [1_000]]);
    // The sheet closing abandons the poll in flight: its answer is dropped.
    let open = true;
    const late = vi.fn();
    await runCrawlWatch({
      watch: async () => {
        open = false;
        return { version: 9, status: view() };
      },
      onView: late,
      isLive: () => open,
      sleep,
      retryMs: 1_000,
    });
    expect(late).not.toHaveBeenCalled();
  });

  test('crawl-view-answer-texts', () => {
    const refused = (reason: Extract<CrawlServiceAnswer, { status: 'refused' }>['reason'], note?: string): CrawlServiceAnswer => ({ status: 'refused', reason, ...(note ? { note } : {}) });
    expect(answerText(refused('unavailable', LEGAL_GATE_NOTE))).toBe(LEGAL_GATE_NOTE);
    expect(answerText(refused('busy'))).toBe(CRAWL_REFUSAL_TEXT.busy);
    expect(answerText({ status: 'ok' })).toBeNull();
    expect(answerText(null)).toBe(CRAWL_REFUSAL_TEXT['store-failed']);
    expect(csvAnswerText({ status: 'saved', rows: 3 })).toBe('Saved 3 pages as CSV.');
    expect(csvAnswerText({ status: 'cancelled' })).toBeNull();
    expect(csvAnswerText({ status: 'refused', reason: 'write-failed' })).toBe(CRAWL_REFUSAL_TEXT['write-failed']);
  });

  test('crawl-palette-commands', () => {
    const open = vi.fn();
    const sources = crawlPaletteSources({ open });
    const actions = sources.flatMap((source) => (typeof source === 'function' ? [] : [source]));
    expect(actions.map((action) => action.label)).toEqual(['Crawl this site…', 'Show site crawl']);
    const ctx = (url: string) => ({ tab: { url } }) as unknown as PaletteContext;
    const crawlThis = actions[0]!;
    expect(crawlThis.available?.(ctx('https://www.example.com/blog/x'))).toBe(true);
    expect(crawlThis.available?.(ctx(''))).toBe(false);
    void crawlThis.run(ctx('https://www.example.com/blog/x'));
    expect(open).toHaveBeenLastCalledWith({ startUrl: 'https://www.example.com/' });
    void actions[1]!.run(ctx(''));
    expect(open).toHaveBeenLastCalledWith({});
  });
});

// ---- The sheet, rendered with an injected main view -------------------------------------------

const ipcMock = vi.hoisted(() => ({
  status: { current: null as unknown },
  /** Answers the pending long-poll with a newer view (set while one waits). */
  push: null as ((status: unknown) => void) | null,
  pages: vi.fn(),
  structure: vi.fn(),
  start: vi.fn(),
  resume: vi.fn(),
  remove: vi.fn(async (_input: unknown) => ({ status: 'ok' })),
  navigate: vi.fn(async (_url: string) => true),
}));
const never = () => new Promise<never>(() => undefined);
vi.mock('../ipc', () => ({
  ipc: {
    crawl: {
      watch: {
        query: async ({ sinceVersion }: { sinceVersion: number }) =>
          sinceVersion === 0
            ? { version: 1, status: ipcMock.status.current }
            : new Promise((resolve) => {
                ipcMock.push = (status) => resolve({ version: sinceVersion + 1, status });
              }),
      },
      pages: { query: (input: unknown) => ipcMock.pages(input) },
      structure: { query: (input: unknown) => ipcMock.structure(input) },
      start: { mutate: (input: unknown) => ipcMock.start(input) },
      resume: { mutate: (input: unknown) => ipcMock.resume(input) },
      pause: { mutate: async () => ({ status: 'ok' }) },
      cancel: { mutate: async () => ({ status: 'ok' }) },
      delete: { mutate: (input: unknown) => ipcMock.remove(input) },
      exportCsv: { mutate: async () => ({ status: 'cancelled' }) },
    },
    help: { watch: { query: never } },
    gsc: { watch: { query: never } },
    account: { watch: { query: never }, settingsWatch: { query: never } },
  },
  actions: { focusPage: async () => false, navigate: (url: string) => ipcMock.navigate(url), listProjects: async () => [] },
}));

describe('the crawl sheet', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    const pages: CrawlPagesAnswer = { status: 'ok', summary: { statuses: [{ status: 200, pages: 1 }], robots: [{ crawl: 'allowed', googlebot: 'allowed', pages: 1 }] }, total: 1, offset: 0, rows: [pageRow({ linksCut: true, linkTotal: 2_000 })] };
    const structure: CrawlStructureAnswer = { status: 'ok', tree: { prefix: null, nodes: [{ label: 'https://example.com', pages: 1, prefix: 'https://example.com/', url: null }], more: 0 }, depths: [{ depth: 1, pages: 1 }], orphans: { urls: ['https://example.com/orphan'], total: 1 } };
    ipcMock.pages.mockReset().mockResolvedValue(pages);
    ipcMock.structure.mockReset().mockResolvedValue(structure);
    ipcMock.start.mockReset().mockResolvedValue({ status: 'refused', reason: 'unavailable', note: LEGAL_GATE_NOTE });
    ipcMock.resume.mockReset().mockResolvedValue({ status: 'resumed', runId: RUN_ID });
    ipcMock.navigate.mockClear();
    ipcMock.remove.mockClear();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  async function show(status: CrawlStatusView) {
    ipcMock.status.current = status;
    const { CrawlSheet } = await import('../components/crawl/CrawlSheet');
    const { openCrawl } = await import('../components/crawl/crawl-sheet');
    act(() => root.render(createElement(CrawlSheet, { tab: { id: 1, documentSeq: 1, loading: false, url: 'https://example.com/x' } as never, historySeq: undefined, onOpen: () => undefined })));
    await act(async () => openCrawl({ startUrl: 'https://example.com/' }));
    await act(async () => undefined);
  }
  const q = <T extends Element = HTMLElement>(testId: string) => host.querySelector<T & HTMLElement>(`[data-testid="${testId}"]`);

  test('crawl-sheet-started-line-clears-once-the-run-is-done', async () => {
    ipcMock.start.mockResolvedValue({ status: 'started', runId: RUN_ID });
    await show(view({ available: true, runs: [] }));
    await act(async () => q('crawl-start')!.click());
    expect(q('crawl-status')!.textContent).toBe(CRAWL_STARTED_TEXT);
    // The run shows up running: the line stays…
    await act(async () => ipcMock.push!(view({ available: true, activeRunId: RUN_ID, runs: [run({ state: 'running', reason: null })] })));
    expect(q('crawl-run-state')!.textContent).toBe('Running');
    expect(q('crawl-status')!.textContent).toBe(CRAWL_STARTED_TEXT);
    // …and clears once it is Done.
    await act(async () => ipcMock.push!(view({ available: true, runs: [run({ state: 'done', reason: null })] })));
    expect(q('crawl-run-state')!.textContent).toBe('Done');
    expect(q('crawl-status')!.textContent).toBe('');
  });

  test('crawl-sheet-gated-disabled', async () => {
    await show(view());
    expect(q('crawl-view')).not.toBeNull();
    // The disclosure is on the start form, the rule-set note under the results; the score is never called a health score.
    expect(q('crawl-disclosure')!.textContent).toContain(FETCH_DISCLOSURE);
    expect(q('crawl-rule-set')!.textContent).toContain(CRAWL_SCORE_LABEL);
    expect(host.textContent!.toLowerCase()).not.toContain('health score');
    expect(q<HTMLInputElement>('crawl-start-url')!.value).toBe('https://example.com/');
    // Start and Resume disabled, the gate's note beside them.
    expect(q<HTMLButtonElement>('crawl-start')!.disabled).toBe(true);
    expect(q('crawl-start-note')!.textContent).toBe(LEGAL_GATE_NOTE);
    expect(q<HTMLButtonElement>('crawl-resume')!.disabled).toBe(true);
    expect(q('crawl-run')!.textContent).toContain(LEGAL_GATE_NOTE);
    // The run's size and "deleted per run"; viewing, exporting and deleting stay.
    expect(q('crawl-run-size')!.textContent).toBe('1.6 MB fetched');
    expect(q('crawl-retention-note')!.textContent).toBe(CRAWL_VIEW_TEXT.retentionNote);
    expect(q<HTMLButtonElement>('crawl-export')!.disabled).toBe(false);
    expect(q<HTMLButtonElement>('crawl-delete')!.disabled).toBe(false);
    // The run's pages are listed: paged from main, score column labelled, flags marked.
    expect(ipcMock.pages).toHaveBeenCalledWith(expect.objectContaining({ runId: RUN_ID, offset: 0, limit: CRAWL_PAGES_LIMITS.defaultPageSize }));
    expect(q('crawl-pages')!.querySelector('thead')!.textContent).toContain(CRAWL_SCORE_LABEL);
    expect(q('crawl-page-flags')!.textContent).toContain(CRAWL_PAGE_FLAGS.linksCut);
    // The run's result is its heading; the page's findings are named, their severity in words.
    expect(q('crawl-headline')!.textContent).toBe('The one page answered without an error');
    expect(q('crawl-page-findings')!.textContent).toMatch(/^Warning: \S/);
    // Both robots.txt verdicts (Decision 6), once: every page agrees.
    expect(q('crawl-robots')!.textContent).toBe('robots.txt allows frost-crawl and Googlebot on the one page.');
    expect(q('crawl-page-robots')).toBeNull();
    // The rule set and the retention note come after the results.
    for (const note of ['crawl-rule-set-intro', 'crawl-retention-note']) expect(q('crawl-run')!.compareDocumentPosition(q(note)!) & Node.DOCUMENT_POSITION_FOLLOWING, note).toBeTruthy();
    // Open in tab: the sheet closes and the address bar's path opens the page.
    await act(async () => q('crawl-open-in-tab')!.click());
    expect(ipcMock.navigate).toHaveBeenCalledWith('https://example.com/a');
    expect(q('crawl-view')).toBeNull();
    expect(ipcMock.start).not.toHaveBeenCalled();
  });

  test('crawl-sheet-injected-open-view', async () => {
    await show(view({ available: true }));
    expect(q<HTMLButtonElement>('crawl-start')!.disabled).toBe(false);
    expect(q('crawl-start-note')!.textContent).toBe('');
    expect(q<HTMLButtonElement>('crawl-resume')!.disabled).toBe(false);
    await act(async () => q('crawl-resume')!.click());
    expect(ipcMock.resume).toHaveBeenCalledWith({ runId: RUN_ID });
    await act(async () => q('crawl-start')!.click());
    expect(ipcMock.start).toHaveBeenCalledWith({ settings: { startUrl: 'https://example.com/', scope: 'host', include: [], exclude: [], maxPages: 500, intervalMs: 1_000, sitemaps: true }, projectId: null });
    // Main still refuses (it is the authority): its note shows.
    expect(q('crawl-status')!.textContent).toBe(LEGAL_GATE_NOTE);
    // Site structure: the tree, the histogram and the orphans.
    expect(q('crawl-tab-pages')!.getAttribute('aria-pressed')).toBe('true');
    await act(async () => q('crawl-tab-structure')!.click());
    expect(q('crawl-tab-structure')!.getAttribute('aria-pressed')).toBe('true');
    expect(ipcMock.structure).toHaveBeenCalledWith({ runId: RUN_ID, prefix: null });
    expect(q('crawl-tree')!.textContent).toContain('https://example.com');
    expect(q('crawl-depths')!.textContent).toContain('1');
    expect(q('crawl-orphans')!.textContent).toContain('https://example.com/orphan');
  });

  /** Types into a controlled field as a person does (React watches the native setter). */
  const type = (field: HTMLInputElement | HTMLSelectElement, value: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
      field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
    });

  test('crawl-sheet-options', async () => {
    await show(view({ available: true }));
    const options = q('crawl-options')!;
    expect(options.getAttribute('aria-expanded')).toBe('false');
    expect(options.textContent).toBe('Options: This host · 500 pages · every 1 s');
    expect(q('crawl-max-pages')).toBeNull();
    // A problem with the address leaves them closed…
    await type(q<HTMLInputElement>('crawl-start-url')!, 'ftp://x');
    await act(async () => q('crawl-start')!.click());
    expect(q('crawl-status')!.textContent).not.toBe('');
    expect(q('crawl-max-pages')).toBeNull();
    await type(q<HTMLInputElement>('crawl-start-url')!, 'https://example.com/');
    // …opened, they fill the form, and keep what was typed when closed again.
    await act(async () => options.click());
    expect(options.getAttribute('aria-expanded')).toBe('true');
    // What Start sends stays beside Start: the options open under it.
    expect(q('crawl-disclosure')!.compareDocumentPosition(q('crawl-max-pages')!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await type(q<HTMLInputElement>('crawl-max-pages')!, '0');
    await act(async () => options.click());
    expect(q('crawl-max-pages')).toBeNull();
    expect(options.textContent).toContain('0 pages');
    // A problem with an option opens them.
    await act(async () => q('crawl-start')!.click());
    expect(q<HTMLInputElement>('crawl-max-pages')!.value).toBe('0');
    expect(ipcMock.start).not.toHaveBeenCalled();
  });

  test('crawl-sheet-filters-by-chip', async () => {
    ipcMock.pages.mockResolvedValue({ status: 'ok', summary: { statuses: [{ status: 200, pages: 1 }, { status: 404, pages: 2 }], robots: [{ crawl: 'allowed', googlebot: 'allowed', pages: 2 }, { crawl: 'blocked', googlebot: 'blocked', pages: 1 }] }, total: 1, offset: 0, rows: [pageRow({ robotsCrawl: 'blocked', robotsGooglebot: 'blocked' })] });
    await show(view());
    const chips = () => [...host.querySelectorAll<HTMLButtonElement>('[data-testid="crawl-filter-status"]')];
    expect(chips().map((chip) => chip.textContent)).toEqual(['All3', '2xx1', '4xx2']);
    expect(chips().map((chip) => chip.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
    expect(q('crawl-headline')!.textContent).toBe('2 of 3 pages answered 404');
    // The run's pages disagree on robots.txt: this one says its own verdicts.
    expect(q('crawl-page-robots')!.textContent).toBe('frost-crawl: blocked · Googlebot: blocked');
    await act(async () => chips()[2]!.click());
    expect(ipcMock.pages).toHaveBeenLastCalledWith(expect.objectContaining({ filter: { status: '4xx' }, offset: 0 }));
    expect(chips()[2]!.getAttribute('aria-pressed')).toBe('true');
    await act(async () => q('crawl-filter-links-cut')!.click());
    expect(ipcMock.pages).toHaveBeenLastCalledWith(expect.objectContaining({ filter: { status: '4xx', linksCut: true } }));
    await act(async () => chips()[0]!.click());
    expect(ipcMock.pages).toHaveBeenLastCalledWith(expect.objectContaining({ filter: { linksCut: true } }));
  });

  // specs/site-crawl.feature.md — Compact Site Crawl and clearing filters
  test('crawl-sheet-clear-filters', async () => {
    const empty: CrawlPagesAnswer = { status: 'ok', summary: { statuses: [], robots: [] }, offset: 0, total: 0, rows: [] };
    ipcMock.pages.mockResolvedValueOnce(empty);
    await show(view());
    expect(q('crawl-range')!.textContent).toBe('No pages');
    expect(q('crawl-clear-filters')).toBeNull();
    await type(q<HTMLSelectElement>('crawl-sort')!, 'depth');
    await act(async () => q('crawl-sort-direction')!.click());
    await act(async () => q('crawl-filter-links-cut')!.click());
    const summary = { statuses: [{ status: 200, pages: 1 }], robots: [{ crawl: 'allowed', googlebot: 'allowed', pages: 1 }] };
    ipcMock.pages.mockResolvedValueOnce({ ...empty, summary });
    await type(q<HTMLSelectElement>('crawl-filter-indexable')!, 'no');
    expect(q('crawl-range')!.textContent).toBe('No pages match these filters.');
    expect(q('crawl-pages')?.querySelector('table')).toBeFalsy();
    const clear = q('crawl-clear-filters')!;
    clear.focus();
    await act(async () => clear.click());
    expect(ipcMock.pages).toHaveBeenLastCalledWith(expect.objectContaining({ filter: {}, offset: 0, sort: 'depth', direction: 'desc' }));
    expect(q('crawl-clear-filters')).toBeNull();
    expect(q('crawl-filter-status')).toBe(document.activeElement);
    expect(q('crawl-range')!.textContent).toBe('1–1 of 1');
    expect(q('crawl-page')).not.toBeNull();
  });

  test('crawl-sheet-picks-a-run', async () => {
    const other = '01900000-0000-7000-8000-0000000000a2';
    await show(view({ runs: [run(), run({ id: other, startUrl: 'https://other.example/', state: 'done' })] }));
    const pick = q<HTMLSelectElement>('crawl-run-pick')!;
    expect([...pick.options].map((option) => option.value)).toEqual([RUN_ID, other]);
    expect(pick.options[1]!.textContent).toMatch(/^https:\/\/other\.example\/ · Done · /);
    expect(q('crawl-run-state')!.textContent).toBe('Paused');
    await type(pick, other);
    expect(q('crawl-run-state')!.textContent).toBe('Done');
    expect(ipcMock.pages).toHaveBeenLastCalledWith(expect.objectContaining({ runId: other }));
    // One run needs no picking.
    await act(async () => ipcMock.push!(view()));
    expect(q('crawl-run-pick')).toBeNull();
  });

  test('crawl-sheet-message-stays-with-its-run', async () => {
    const other = '01900000-0000-7000-8000-0000000000a2';
    let refuse: (answer: unknown) => void = () => undefined;
    ipcMock.resume.mockImplementation(() => new Promise((resolve) => (refuse = resolve)));
    await show(view({ available: true, runs: [run(), run({ id: other, state: 'done' })] }));
    await act(async () => q('crawl-resume')!.click());
    await type(q<HTMLSelectElement>('crawl-run-pick')!, other);
    await act(async () => refuse({ status: 'refused', reason: 'store-failed' }));
    // The other run is shown: it says nothing about this one.
    expect(q('crawl-status')!.textContent).toBe('');
    await type(q<HTMLSelectElement>('crawl-run-pick')!, RUN_ID);
    expect(q('crawl-status')!.textContent).toBe(CRAWL_REFUSAL_TEXT['store-failed']);
    // A start is not about the run shown: its line stays whichever that is.
    ipcMock.start.mockResolvedValue({ status: 'started', runId: '01900000-0000-7000-8000-0000000000a3' });
    await act(async () => q('crawl-start')!.click());
    expect(q('crawl-status')!.textContent).toBe(CRAWL_STARTED_TEXT);
    await type(q<HTMLSelectElement>('crawl-run-pick')!, other);
    expect(q('crawl-status')!.textContent).toBe(CRAWL_STARTED_TEXT);
  });

  test('crawl-sheet-rows-answer-their-query', async () => {
    const answer = (url: string): CrawlPagesAnswer => ({ status: 'ok', summary: { statuses: [{ status: 200, pages: 60 }, { status: 404, pages: 40 }], robots: [{ crawl: 'allowed', googlebot: 'allowed', pages: 100 }] }, total: 100, offset: 0, rows: [pageRow({ url })] });
    ipcMock.pages.mockResolvedValue(answer('https://example.com/first'));
    await show(view());
    const style = document.createElement('style');
    style.textContent = readFileSync(path.resolve(__dirname, '../crawl.css'), 'utf8').replace(/@(container|media)[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
    document.head.append(style);
    const shown = () => [...host.querySelectorAll('[data-testid="crawl-page"]')].filter((row) => getComputedStyle(row).visibility !== 'hidden').map((row) => row.querySelector('.crawl-url')!.textContent);
    expect(shown()).toEqual(['/first']);
    expect(q('crawl-range')!.textContent).toBe('1–50 of 100');
    let next: (value: unknown) => void = () => undefined;
    ipcMock.pages.mockImplementation(() => new Promise((resolve) => (next = resolve)));
    // Another page, then another filter: until main answers, no row of the last query and no range.
    for (const [control, path] of [['crawl-next', '/second'], ['crawl-filter-links-cut', '/cut']] as const) {
      q(control)!.focus();
      await act(async () => q(control)!.click());
      expect(shown(), control).toEqual([]);
      expect(q('crawl-range')!.textContent, control).toBe('Loading pages…');
      expect(document.activeElement, control).toBe(q(control));
      await act(async () => next(answer(`https://example.com${path}`)));
      expect(shown(), control).toEqual([path]);
    }
    expect(q('crawl-range')!.textContent).toBe('1–50 of 100');
    style.remove();
  });

  test('crawl-sheet-stale-summary-is-marked', async () => {
    await show(view({ available: true, runs: [run({ state: 'running' })], activeRunId: RUN_ID }));
    const headline = q('crawl-headline')!.textContent;
    expect(q('crawl-summary-stale')).toBeNull();
    // The run ends, and its last read fails: the counts are said to be old, in either view.
    ipcMock.pages.mockRejectedValue(new Error('gone'));
    await act(async () => ipcMock.push!(view({ available: true, runs: [run({ state: 'done' })] })));
    expect(q('crawl-headline')!.textContent).toBe(headline);
    expect(q('crawl-summary-stale')!.textContent).toBe(CRAWL_VIEW_TEXT.summaryStale);
    await act(async () => q('crawl-tab-structure')!.click());
    expect(q('crawl-summary-stale')).not.toBeNull();
    // A read that works again clears it.
    await act(async () => q('crawl-tab-pages')!.click());
    ipcMock.pages.mockResolvedValue({ status: 'ok', summary: { statuses: [{ status: 200, pages: 2 }], robots: [] }, total: 2, offset: 0, rows: [pageRow()] });
    await act(async () => q('crawl-filter-links-cut')!.click());
    expect(q('crawl-summary-stale')).toBeNull();
    expect(q('crawl-headline')!.textContent).toBe('All 2 pages answered without an error');
  });

  test('crawl-sheet-counts-wait-for-the-summary', async () => {
    let answer: (value: unknown) => void = () => undefined;
    ipcMock.pages.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await show(view());
    const chips = () => [...host.querySelectorAll('[data-testid="crawl-filter-status"]')].map((chip) => chip.textContent);
    // Not read yet, and the read failed: the chip has no number to say.
    expect(chips()).toEqual(['All']);
    await act(async () => answer(null));
    expect(q('crawl-headline')!.textContent).toBe('The pages could not be read');
    expect(chips()).toEqual(['All']);
    // Read: the run's counts, kept (and marked) when a later read fails.
    await act(async () => q('crawl-filter-links-cut')!.click());
    await act(async () => answer({ status: 'ok', summary: { statuses: [{ status: 200, pages: 3 }], robots: [] }, total: 3, offset: 0, rows: [pageRow()] }));
    expect(chips()).toEqual(['All3', '2xx3']);
    await act(async () => q('crawl-filter-links-cut')!.click());
    await act(async () => answer(null));
    expect(chips()).toEqual(['All3', '2xx3']);
    expect(q('crawl-summary-stale')).not.toBeNull();
  });

  test('crawl-sheet-focus-outlives-its-control', async () => {
    const focused = (testId: string) => q(testId)!.focus();
    // Start is disabled once the run it started is running: focus goes to that run's result.
    await show(view({ available: true, runs: [] }));
    focused('crawl-start');
    await act(async () => ipcMock.push!(view({ available: true, activeRunId: RUN_ID, runs: [run({ state: 'running', reason: null })] })));
    expect(document.activeElement).toBe(q('crawl-headline'));
    // Pause goes once it paused, Cancel once it is cancelled.
    focused('crawl-pause');
    await act(async () => ipcMock.push!(view({ available: true })));
    expect(q('crawl-pause')).toBeNull();
    expect(document.activeElement).toBe(q('crawl-headline'));
    focused('crawl-cancel');
    await act(async () => ipcMock.push!(view({ available: true, runs: [run({ state: 'cancelled', reason: 'user' })] })));
    expect(q('crawl-cancel')).toBeNull();
    expect(document.activeElement).toBe(q('crawl-headline'));
  });

  test('crawl-sheet-last-page-keeps-focus-on-next', async () => {
    ipcMock.pages.mockImplementation(async ({ offset }: { offset: number }) => ({ status: 'ok', summary: { statuses: [{ status: 200, pages: 60 }], robots: [] }, total: 60, offset, rows: [pageRow()] }));
    await show(view());
    expect(q('crawl-prev')!.getAttribute('aria-disabled')).toBe('true');
    q('crawl-next')!.focus();
    await act(async () => q('crawl-next')!.click());
    // The end is reached: Next is drawn disabled, keeps focus and asks for nothing more.
    expect(q('crawl-range')!.textContent).toBe('51–60 of 60');
    expect(q<HTMLButtonElement>('crawl-next')!.disabled).toBe(false);
    expect(q('crawl-next')!.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(q('crawl-next'));
    const asked = ipcMock.pages.mock.calls.length;
    await act(async () => q('crawl-next')!.click());
    expect(ipcMock.pages).toHaveBeenCalledTimes(asked);
  });

  test('crawl-sheet-delete-asks-first', async () => {
    await show(view());
    await act(async () => q('crawl-delete')!.click());
    expect(ipcMock.remove).not.toHaveBeenCalled();
    expect(q('crawl-delete-confirm')!.parentElement!.textContent).toContain(CRAWL_VIEW_TEXT.deleteConfirm);
    await act(async () => q('crawl-delete-keep')!.click());
    expect(q('crawl-delete-confirm')).toBeNull();
    expect(document.activeElement).toBe(q('crawl-delete'));
    await act(async () => q('crawl-delete')!.click());
    await act(async () => q('crawl-delete-confirm')!.click());
    expect(ipcMock.remove).toHaveBeenCalledExactlyOnceWith({ runId: RUN_ID });
  });

  test('crawl-sheet-delete-keeps-focus-in-the-sheet', async () => {
    const other = '01900000-0000-7000-8000-0000000000a2';
    const press = async (testId: string) => {
      q(testId)!.focus();
      await act(async () => q(testId)!.click());
    };
    await show(view({ runs: [run(), run({ id: other, state: 'done' })] }));
    // Asking lands on the way back.
    await press('crawl-delete');
    expect(document.activeElement).toBe(q('crawl-delete-keep'));
    // Confirmed: on Delete run while main answers, and there still if it refuses.
    await press('crawl-delete-confirm');
    expect(document.activeElement).toBe(q('crawl-delete'));
    // The run is gone: on the result shown in its place.
    await act(async () => ipcMock.push!(view({ runs: [run({ id: other, state: 'done' })] })));
    expect(document.activeElement).toBe(q('crawl-headline'));
    // No run is left: on the form that starts one.
    await press('crawl-delete');
    await press('crawl-delete-confirm');
    await act(async () => ipcMock.push!(view({ runs: [] })));
    expect(document.activeElement).toBe(q('crawl-start-url'));
  });

  test('crawl-sheet-deleted-run-leaves-focus-the-user-moved', async () => {
    await show(view());
    await act(async () => q('crawl-delete')!.click());
    await act(async () => q('crawl-delete-confirm')!.click());
    q('crawl-options')!.focus();
    const kept = document.activeElement;
    expect(kept).not.toBe(document.body);
    await act(async () => ipcMock.push!(view({ runs: [] })));
    expect(document.activeElement).toBe(kept);
  });
});

describe('the crawl sheet among the other sheets', () => {
  test('crawl-and-help-sheets-exclude-each-other', async () => {
    ipcMock.status.current = view();
    ipcMock.pages.mockResolvedValue({ status: 'ok', summary: { statuses: [], robots: [] }, total: 0, offset: 0, rows: [] });
    const { CrawlSheet } = await import('../components/crawl/CrawlSheet');
    const { SiteCrawlButton } = await import('../components/crawl/SiteCrawlButton');
    const { ShortcutsSheet } = await import('../components/ShortcutsView');
    const { requestHelpSheet } = await import('../help-palette');
    const { openCrawl } = await import('../components/crawl/crawl-sheet');
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const props = { tab: { id: 1, documentSeq: 1, loading: false, url: 'https://example.com/x' } as never, historySeq: undefined, onOpen: () => undefined };
    const project = { id: RUN_ID, unfiled: false, site: { domain: 'shop.example.com', subdomains: true } };
    act(() => root.render(createElement('div', null, createElement(ShortcutsSheet, props), createElement(CrawlSheet, props), createElement(SiteCrawlButton, { project }))));
    const crawl = () => host.querySelector('[data-testid="crawl-view"]');
    const help = () => host.querySelector('[data-testid="shortcuts-view"]');
    await act(async () => openCrawl({}));
    expect(crawl()).not.toBeNull();
    // A Help sheet opening closes the crawl sheet…
    await act(async () => void requestHelpSheet('shortcuts'));
    expect(help()).not.toBeNull();
    expect(crawl()).toBeNull();
    // …and the crawl sheet opening (here from a project's "Site crawl") closes the Help sheet.
    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="projects-site-crawl"]')!.click());
    await act(async () => undefined);
    expect(crawl()).not.toBeNull();
    expect(help()).toBeNull();
    // The project's site and, as it covers its subdomains, the `site` scope.
    expect(host.querySelector<HTMLInputElement>('[data-testid="crawl-start-url"]')!.value).toBe('https://shop.example.com/');
    await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="crawl-options"]')!.click());
    expect(host.querySelector<HTMLSelectElement>('[data-testid="crawl-scope"]')!.value).toBe('site');
    act(() => root.unmount());
    host.remove();
  });
});
