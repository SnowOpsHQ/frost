// Spec: specs/seo-checks.spec.ts (LINK_STATUS_LABELS, LINK_REASON_LABELS, RECIPROCITY_LABELS, CHECK_RUN_STATUSES)
// Acceptance: specs/seo-checks.feature.md (Panels and palette)
import { describe, expect, test } from 'vitest';
import type { PageLink } from '@app/seo-core';
import { IDLE_HREFLANG_RUN, IDLE_LINK_RUN, IDLE_SITEMAP_RUN, type LinkCheckResult, type LinkRunState, type ReciprocityStatus, type SitemapFileReport, type SitemapRunState } from '@app/specs/seo-checks.spec';
import { checksFor, earlierFindings, forgetChecks, hreflangLine, knownChecks, linkKindCounts, linkResultIndex, linkRunSummary, linkStatusText, linkTone, noBrokenNote, noBrokenShown, reciprocityText, reciprocityTone, rememberChecks, runSummary, sitemapAnswer, sitemapFacts, sitemapRunSaid } from '../checks-view';

const result = (url: string, changes: Partial<LinkCheckResult> = {}): LinkCheckResult => ({ url, kind: 'ok', status: 200, finalUrl: null, redirects: 0, reason: null, method: 'HEAD', cached: false, ...changes });
const link = (href: string): PageLink => ({ href, scheme: '', rel: '', text: '', kind: 'internal', target: null });

describe('checks view', () => {
  test('checks-view-labels', () => {
    expect(linkStatusText(result('a'))).toBe('200');
    expect(linkStatusText(result('a', { kind: 'broken', status: 404, reason: 'http-error' }))).toBe('404 Broken');
    expect(linkStatusText(result('a', { kind: 'redirect', status: 200, redirects: 1 }))).toBe('200 Redirect');
    expect(linkStatusText(result('a', { kind: 'broken', status: null, reason: 'timeout' }))).toBe('Broken: Timed out');
    expect(linkStatusText(result('a', { kind: 'skipped', status: null, reason: 'private' }))).toBe('Skipped: Private address');
    expect(linkStatusText(result('a', { kind: 'blocked', status: null }))).toBe('Blocked by robots.txt');
    expect([linkTone('ok'), linkTone('broken'), linkTone('redirect'), linkTone('blocked'), linkTone('skipped')]).toEqual(['ok', 'error', 'warn', 'warn', 'muted']);
    expect(runSummary('idle', 0, 0)).toBe('Not checked yet');
    expect(runSummary('running', 3, 1_200)).toBe('Checking… 3 of 1,200');
    expect(runSummary('done', 1, 1)).toBe('Checked 1 link');
    expect(runSummary('stopped', 2, 9)).toBe('Stopped after 2 of 9');
    expect(reciprocityText('missing-return')).toBe('Does not link back');
    expect([reciprocityTone('reciprocal'), reciprocityTone('wrong-language'), reciprocityTone('unreachable')]).toEqual(['ok', 'error', 'muted']);
  });

  test('check-summaries-count-what-was-asked', () => {
    const skipped = result('mailto:a@b', { kind: 'skipped', status: null, reason: 'not-http' });
    const blocked = result('https://example.com/private', { kind: 'blocked', status: null });
    const run = (status: LinkRunState['status'], results: LinkCheckResult[], total = results.length): LinkRunState => ({ ...IDLE_LINK_RUN, status, total, settled: results.length, results });
    const say = (one: LinkRunState) => [linkRunSummary(one), noBrokenNote(one)];
    expect(say(run('done', [skipped]))).toEqual(['No links checked', 'No links were checked']);
    expect(say(run('done', [skipped, blocked, result('a'), result('b')]))).toEqual(['Checked 2 of 4 links', 'No broken links among the 2 checked']);
    expect(say(run('done', [result('a'), result('b')]))).toEqual(['Checked 2 links', 'No broken links found']);
    expect(say(run('running', [skipped], 9))).toEqual(['Checking… 0 of 8', 'No broken links so far']);
    expect(say(run('running', [skipped, result('a')], 9))).toEqual(['Checking… 1 of 8', 'No broken links so far']);
    expect(say(run('stopped', [skipped, result('a')], 9))).toEqual(['Stopped after 1 of 8', 'No broken links among the 1 checked']);
    expect(say(run('stopped', [], 9))).toEqual(['Stopped after 0 of 9', 'No links were checked']);
    expect(say(run('failed', [], 0))).toEqual(['The check could not run', 'The check could not run']);
    // A run of none does not say why: the page has none, or none was read.
    expect(say(run('done', [], 0))).toEqual(['No links checked', 'No links were checked']);
    // "Broken only" with other filters on: what they leave out is not none.
    const broken = result('b', { kind: 'broken', status: 404 });
    expect(noBrokenShown(run('running', [result('a')], 9))).toBe('No broken links so far');
    expect(noBrokenShown(run('done', [result('a')]))).toBe('No broken links found');
    expect(noBrokenShown(run('running', [broken], 9))).toBe('No broken links match these filters so far');
    expect(noBrokenShown(run('done', [broken]))).toBe('No broken links match these filters');
  });

  test('sitemap-facts-say-what-was-read', () => {
    const file = (changes: Partial<SitemapFileReport> = {}): SitemapFileReport => ({ url: 'https://example.com/sitemap.xml', depth: 0, type: 'urlset', status: 200, gzip: false, entries: 4, error: null, ...changes });
    const of = (run: Partial<SitemapRunState>) => {
      const { files, urls, lastmod, notes } = sitemapFacts({ ...IDLE_SITEMAP_RUN, source: 'robots', ...run });
      return [files, urls, lastmod, ...notes];
    };
    const failed = file({ type: null, status: 500, entries: 0, error: 'http-error' });
    expect(of({ status: 'done', files: [file()], urlCount: 4 })).toEqual(['1', '4', 'No problems']);
    expect(of({ status: 'done', files: [file(), failed], urlCount: 4, complete: false })).toEqual(['1 of 2', '4 in what was read', 'No problems in what was read']);
    expect(of({ status: 'done', files: [failed], complete: false })).toEqual(['0 of 1', 'No file read', 'No file read']);
    expect(of({ status: 'running' })).toEqual(['None yet', 'No file read yet', 'No file read yet', 'Reading sitemaps…']);
    expect(of({ status: 'running', files: [file()], urlCount: 4 })).toEqual(['1 so far', '4 so far', 'No problems so far', 'Reading sitemaps…']);
    expect(of({ status: 'running', files: [file()], urlCount: 4, lastmod: { invalid: 1, future: 0, samples: [] } })[2]).toBe('1 not valid, 0 in the future, so far');
    expect(of({ status: 'stopped', files: [file()], urlCount: 4, complete: false })).toEqual(['1', '4 in what was read', 'No problems in what was read', 'Stopped before every sitemap was read.']);
    expect(of({ status: 'failed', source: null })).toEqual(['None', 'No file read', 'No file read', 'The check could not run.']);
    expect(of({ status: 'cancelled', source: null })).toEqual(['None', 'No file read', 'No file read', 'Cancelled: the page changed.']);
    // What it looked for, and why.
    expect(of({ status: 'done', source: 'fallback', files: [file()], urlCount: 4 })[0]).toBe('1 (no usable Sitemap line: tried /sitemap.xml)');
    expect(of({ status: 'done', source: 'fallback', files: [file()], urlCount: 4, robotsRead: false, complete: false })).toEqual(['1 (tried /sitemap.xml)', '4 in what was read', 'No problems in what was read', 'robots.txt was not read whole: it may name other sitemaps.']);
    expect(of({ status: 'done', files: [file()], urlCount: 4, complete: false, omitted: 1 }).at(-1)).toBe('1 more sitemap was named and not read.');
    expect(of({ status: 'done', files: [file()], urlCount: 4, complete: false, omitted: 1_200 }).at(-1)).toBe('1,200 more sitemaps were named and not read.');
    // Not before the end: an index may still name one of them.
    expect(of({ status: 'running', files: [file()], urlCount: 4, complete: false, omitted: 1 }).slice(3)).toEqual(['Reading sitemaps…']);
    // Those with no address to tell them by may be ones that were read: not "more".
    expect(of({ status: 'done', files: [file()], urlCount: 4, complete: false, omitted: 1, unidentified: 1 }).slice(3)).toEqual(['1 sitemap declaration was skipped: it has no address frost can read, or is past the number it takes.']);
    expect(of({ status: 'done', files: [file()], urlCount: 4, complete: false, omitted: 5, unidentified: 3 }).slice(3)).toEqual(['2 more sitemaps were named and not read.', '3 sitemap declarations were skipped: they have no address frost can read, or are past the number it takes.']);
    // Read to its end and not valid is read; one that broke off was read in part. Its own row says what is wrong.
    const wrong = file({ error: 'wrong-namespace' });
    expect(of({ status: 'done', files: [wrong], urlCount: 4, listed: true, complete: false })).toEqual(['1', '4 in what was read', 'No problems in what was read']);
    expect(of({ status: 'done', files: [file(), wrong, failed], urlCount: 8, complete: false })[0]).toBe('2 of 3');
    for (const error of ['malformed', 'too-many-urls'] as const) expect(of({ status: 'done', files: [file({ error, entries: 2 })], urlCount: 2, listed: true, complete: false })).toEqual(['0 of 1, 1 in part', '2 in what was read', 'No problems in what was read']);
    // An index that broke off after one child, which is not there: something was read, and no page URL in it.
    const index = file({ type: 'index', error: 'malformed', entries: 1 });
    const gone = file({ type: null, status: 404, entries: 0, error: 'http-error', depth: 1 });
    expect(of({ status: 'done', files: [index, gone], complete: false, lastmod: { invalid: 1, future: 0, samples: [] } })).toEqual(['0 of 2, 1 in part', '0 in what was read', '1 not valid, 0 in the future, in what was read']);
    expect(of({ status: 'done', files: [index, gone], complete: false })).toEqual(['0 of 2, 1 in part', '0 in what was read', 'No problems in what was read']);
  });

  test('sitemap-check-is-said-as-it-shows', () => {
    const of = (run: Partial<SitemapRunState>) => [sitemapAnswer({ ...IDLE_SITEMAP_RUN, source: 'robots', ...run }).value, sitemapRunSaid({ ...IDLE_SITEMAP_RUN, source: 'robots', ...run })];
    const missing: SitemapFileReport = { url: 'https://example.com/sitemap.xml', depth: 0, type: null, status: 404, gzip: false, entries: 0, error: 'not-found' };
    expect(of({})).toEqual(['Not checked', '']);
    expect(of({ status: 'running' })).toEqual(['Checking…', 'Reading sitemaps…']);
    expect(of({ status: 'done', listed: true, complete: false, omitted: 2 })).toEqual(['Page is listed', 'Page is listed. 2 more sitemaps were named and not read.']);
    expect(of({ status: 'done', listed: false })).toEqual(['Page is not listed', 'Page is not listed.']);
    expect(of({ status: 'done', listed: null, complete: false })).toEqual(['Couldn’t check every sitemap', 'Couldn’t check every sitemap.']);
    expect(of({ status: 'stopped', listed: null, complete: false })).toEqual(['Couldn’t check every sitemap', 'Couldn’t check every sitemap. Stopped before every sitemap was read.']);
    expect(of({ status: 'done', source: 'fallback', listed: null, files: [missing] })).toEqual(['No sitemap found', 'No sitemap found.']);
    expect(of({ status: 'done', listed: null })[0]).toBe('Unknown');
    expect(of({ status: 'failed' })).toEqual(['The check could not run', 'The check could not run.']);
    expect(of({ status: 'cancelled' })).toEqual(['Not checked', 'Not checked. Cancelled: the page changed.']);
  });

  test('return-links-say-each-outcome', () => {
    const of = (...statuses: ReciprocityStatus[]) => hreflangLine({ ...IDLE_HREFLANG_RUN, status: 'done', alternates: statuses.map((status, i) => ({ lang: 'de', url: `https://example.com/${i}`, status, httpStatus: null, returnLangs: [] })) }, true);
    expect(of('reciprocal')).toBe('The alternate links back.');
    expect(of('wrong-language')).toBe('The alternate links back with another language.');
    expect(of('missing-return')).toBe('The alternate does not link back.');
    expect(of('unreachable')).toBe('The alternate could not be read.');
    expect(of('skipped')).toBe('The alternate was not checked.');
    expect(of('reciprocal', 'reciprocal')).toBe('Of 2 alternates, 2 link back.');
    expect(of('reciprocal', 'wrong-language', 'missing-return', 'missing-return', 'unreachable', 'skipped')).toBe('Of 6 alternates, 1 links back, 1 links back with another language, 2 do not link back, 1 could not be read, 1 was not checked.');
  });

  test('return-links-line-says-why-none', () => {
    const of = (run: object, whole = true) => hreflangLine({ ...IDLE_HREFLANG_RUN, ...run }, whole);
    const answered = { lang: 'de', url: 'https://example.com/de', status: 'reciprocal' as const, httpStatus: 200, returnLangs: ['en'] };
    expect(of({ status: 'done' })).toBe('No alternate other than this page to check.');
    expect(of({ status: 'done' }, false)).toBe('No alternate other than this page to check in the part read.');
    expect(of({ status: 'done', alternates: [answered] })).toBe('The alternate links back.');
    expect(of({ status: 'done', alternates: [answered], over: 3 })).toBe('The alternate links back. 3 more were not checked.');
    expect(of({ status: 'running' })).toBe('Checking return links…');
    expect(of({ status: 'running', alternates: [answered] })).toBe('Checking return links… 1 checked');
    // One frost would not ask was not checked.
    expect(of({ status: 'running', alternates: [answered, { ...answered, status: 'skipped' }] })).toBe('Checking return links… 1 checked');
    expect(of({ status: 'stopped' })).toBe('Stopped before any alternate was checked.');
    expect(of({ status: 'stopped', alternates: [answered] })).toBe('Stopped. The alternate links back. Those not in this list were not checked.');
    expect(of({ status: 'failed' })).toBe('The check could not run.');
    expect(of({ status: 'cancelled' })).toBe('Cancelled: the page changed.');
    expect(of({})).toBeNull();
  });

  test('findings-know-their-check', () => {
    const scored = { links: 100, sitemaps: null, hreflang: 300 };
    const state = (links: object, hreflang: object = {}) => ({ version: 1, tabId: 1, url: 'https://example.com/', links: { ...IDLE_LINK_RUN, ...links }, sitemaps: IDLE_SITEMAP_RUN, hreflang: { ...IDLE_HREFLANG_RUN, ...hreflang } });
    expect([...earlierFindings(scored, null)]).toEqual([]);
    expect([...earlierFindings(scored, state({}))]).toEqual([]);
    expect([...earlierFindings(scored, state({ status: 'done', startedAt: 100 }, { status: 'done', startedAt: 300 }))]).toEqual([]);
    for (const status of ['running', 'failed', 'done'] as const) expect([...earlierFindings(scored, state({ status, startedAt: 200 }, { status: 'done', startedAt: 300 }))], status).toEqual(['links-broken', 'links-internal-redirect']);
    expect([...earlierFindings(scored, state({ status: 'done', startedAt: 100 }, { status: 'running', startedAt: 400 }))]).toEqual(['hreflang-no-return-link']);
  });

  test('checks-view-result-index', () => {
    const run = { ...IDLE_LINK_RUN, status: 'done' as const, results: [result('https://example.com/a'), result('mailto:x@y', { kind: 'skipped', status: null, reason: 'not-http' }), result('https://example.com/b', { kind: 'broken', status: 404 })] };
    const of = linkResultIndex(run);
    expect(of(link('https://example.com/a#frag'))?.kind).toBe('ok');
    expect(of(link('mailto:x@y'))?.kind).toBe('skipped');
    expect(of(link(''))).toBeUndefined();
    expect(of(link('https://example.com/c'))).toBeUndefined();
    expect(linkKindCounts(run)).toEqual({ ok: 1, redirect: 0, broken: 1, temporary: 0, blocked: 0, skipped: 1 });
    expect(linkResultIndex(undefined)(link('https://example.com/a'))).toBeUndefined();
    const state = { version: 2, tabId: 4, url: 'https://example.com/', links: run, sitemaps: IDLE_SITEMAP_RUN, hreflang: IDLE_HREFLANG_RUN };
    expect(checksFor(state, 4)).toBe(state);
    expect(checksFor(state, 5)).toBeNull();
    rememberChecks(state);
    expect(knownChecks(4)).toBe(state);
    expect(knownChecks(5)).toBeUndefined();
  });

  test('checks-view-forgets-unwatched-tab', () => {
    // The palette's "Stop link check" reads this: once a tab's watch ends (its panel closed, the
    // tab switched or closed), a run it last saw "running" may finish unseen, so it is forgotten.
    const running = { version: 3, tabId: 7, url: 'https://example.com/', links: { ...IDLE_LINK_RUN, status: 'running' as const, total: 4 }, sitemaps: IDLE_SITEMAP_RUN, hreflang: IDLE_HREFLANG_RUN };
    const other = { ...running, tabId: 8 };
    rememberChecks(running);
    rememberChecks(other);
    expect(knownChecks(7)?.links.status).toBe('running');
    forgetChecks(7);
    expect(knownChecks(7)).toBeUndefined();
    expect(knownChecks(8)).toBe(other);
  });
});
