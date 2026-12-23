// Spec: specs/seo-checks.spec.ts (LINK_CHECK_LIMITS, CHECK_RUN_STATUSES, SITEMAP_LIMITS, HREFLANG_CHECK_LIMITS,
// CHECKS_PUSH_INTERVAL_MS), specs/seo-checks.schema.ts (ChecksContextSchema)
// Acceptance: specs/seo-checks.feature.md (Runs); review focus link-checks-are-bounded
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { HreflangReport, PageLink, SeoAudit, SeoAuditResponse } from '@app/seo-core';
import { LINK_CHECK_LIMITS, SITEMAP_NAMESPACE } from '@app/specs/seo-checks.spec';
import { ChecksContextSchema } from '@app/specs/seo-checks.schema';
import type { RobotsFetch } from '@app/specs/seo-snapshot.spec';
import { createChecks, type ChecksOptions, type ChecksTab } from '../checks';
import { checksTabOf } from '../checks-tab';
import { analyseCheck } from '../checks-analyse';
import type { CheckFetch, CheckFetchOptions, CheckFetchResult } from '../checks-fetch';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const PAGE = 'https://example.com/page';
const link = (href: string, kind: PageLink['kind'] = 'internal'): PageLink => ({ href, scheme: 'https:', rel: '', text: 'x', kind, target: null });
const encode = (text: string) => new TextEncoder().encode(text);

function audit(links: PageLink[], hreflang: HreflangReport = { entries: [], total: 0, hasXDefault: false, hasSelf: false, selfUnsure: false, codesCut: false }, url = PAGE): SeoAuditResponse {
  return { status: 'ready', url, documentSeq: 1, audit: { url, takenAt: 1, page: { linkList: links }, indexability: { hreflang, canonical: { effective: null } } } as unknown as SeoAudit };
}

const response = (status: number, changes: Partial<CheckFetchResult> = {}): CheckFetchResult => ({ outcome: 'response', status, finalUrl: '', redirects: 0, body: new Uint8Array(0), truncated: false, headers: { contentType: null, link: null }, ...changes });

/** A fetch answering `routes[url]` (default 200) after `delayMs`, recording each request; aborts answer `aborted`. */
function fakeFetch(routes: Record<string, (options: CheckFetchOptions) => CheckFetchResult> = {}, delayMs = 10) {
  const asked: { url: string; options: CheckFetchOptions }[] = [];
  let inflight = 0;
  let aborted = 0;
  const fetch: CheckFetch = (url, options) =>
    new Promise((resolve) => {
      asked.push({ url, options });
      inflight += 1;
      const done = (result: CheckFetchResult) => {
        clearTimeout(timer);
        inflight -= 1;
        resolve(result);
      };
      const timer = setTimeout(() => done({ ...(routes[url]?.(options) ?? response(200)), finalUrl: routes[url]?.(options).finalUrl || url }), delayMs);
      options.signal.addEventListener(
        'abort',
        () => {
          aborted += 1;
          done(response(0, { outcome: 'aborted', status: null }));
        },
        { once: true },
      );
    });
  return { fetch, asked, inflight: () => inflight, aborted: () => aborted };
}

function setup(answer: SeoAuditResponse, overrides: Partial<ChecksOptions> = {}, robotsFile: RobotsFetch | null = null) {
  const tab: { current: ChecksTab | null } = { current: { contentsId: 11, url: PAGE, active: true, documentSeq: 1, userAgent: null, audit: answer } };
  const rescore = vi.fn();
  const robots = vi.fn(async () => robotsFile);
  const net = fakeFetch();
  const checks = createChecks({ fetch: net.fetch, analyse: async (job) => analyseCheck(job), robots, tab: () => tab.current, rescore, ...overrides });
  return { checks, tab, rescore, robots, net };
}

const robotsTxt = (text: string): RobotsFetch => ({ url: 'https://example.com/robots.txt', outcome: 'ok', status: 200, finalUrl: 'https://example.com/robots.txt', redirects: 0, body: encode(text), truncated: false });

describe('runs', () => {
  test('checks-need-active-ready-tab', () => {
    const { checks, tab } = setup(audit([link('https://example.com/a')]));
    tab.current = { ...tab.current!, active: false };
    expect(checks.checkLinks(1)).toBe(false);
    tab.current = { ...tab.current!, active: true, audit: { status: 'pending', url: PAGE } };
    expect(checks.checkLinks(1)).toBe(false);
    // The ready audit is of another URL than the tab shows.
    tab.current = { ...tab.current!, audit: audit([], undefined, 'https://example.com/old') };
    expect(checks.checkSitemaps(1)).toBe(false);
    tab.current = { ...tab.current!, url: 'about:blank', audit: audit([], undefined, 'about:blank') };
    expect(checks.checkHreflang(1)).toBe(false);
    tab.current = null;
    expect(checks.checkLinks(1)).toBe(false);
    expect(checks.state(1)).toMatchObject({ url: '', links: { status: 'idle' } });
  });

  test('checks-need-the-audit-of-this-document', async () => {
    const { checks, tab, net } = setup(audit([link('https://example.com/account?token=1')]));
    // The same address reloaded: the audit is still the last document's.
    tab.current = { ...tab.current!, documentSeq: 2 };
    expect([checks.checkLinks(1), checks.checkSitemaps(1), checks.checkHreflang(1)]).toEqual([false, false, false]);
    // An audit that does not say which document it read counts for none.
    const { documentSeq: _, ...unsaid } = audit([]) as Extract<SeoAuditResponse, { status: 'ready' }>;
    tab.current = { ...tab.current!, audit: unsaid };
    expect(checks.checkLinks(1)).toBe(false);
    await vi.runAllTimersAsync();
    expect(net.asked).toEqual([]);
    tab.current = { ...tab.current!, audit: { ...unsaid, documentSeq: 2 } };
    expect(checks.checkLinks(1)).toBe(true);
  });

  test('checks-tab-as-main-reads-it', () => {
    const state = { activeTabId: 2, tabs: [{ id: 1, documentSeq: 0 }, { id: 2, documentSeq: 5 }, { id: 3, documentSeq: 1 }] };
    const live = { contentsId: 11, url: PAGE, userAgent: null };
    const pending: SeoAuditResponse = { status: 'pending', url: PAGE };
    // An empty tab has no live contents; a closed one is not there.
    expect(checksTabOf(1, state, null, pending)).toBeNull();
    expect(checksTabOf(9, state, live, pending)).toBeNull();
    expect(checksTabOf(2, state, live, pending)).toEqual({ ...live, active: true, documentSeq: 5, audit: pending });
    expect(checksTabOf(3, state, live, pending)).toMatchObject({ active: false, documentSeq: 1 });
    // A loading page's audit is pending and a crashed one's unavailable, their contents still live: no check starts.
    for (const answer of [pending, { status: 'unavailable', url: PAGE, reason: 'crashed' } satisfies SeoAuditResponse]) {
      const { checks, tab } = setup(answer);
      tab.current = checksTabOf(2, state, live, answer);
      expect(checks.checkLinks(2), answer.status).toBe(false);
    }
  });

  test('link-run-streams-results', async () => {
    const net = fakeFetch({ 'https://example.com/missing': () => response(404), 'https://other.example.org/moved': () => response(200, { redirects: 1, finalUrl: 'https://other.example.org/new' }) });
    const { checks, rescore } = setup(audit([link('https://example.com/a#x'), link('https://example.com/missing'), link('https://other.example.org/moved', 'external'), link('mailto:x@example.com', 'other'), link('https://example.com/a')]), { fetch: net.fetch });
    const first = checks.state(1).version;
    const woken = checks.watch(1, first);
    expect(checks.checkLinks(1)).toBe(true);
    // Running twice is not doubled.
    expect(checks.checkLinks(1)).toBe(true);
    await expect(woken).resolves.toMatchObject({ links: { status: 'running', total: 4 } });
    await vi.runAllTimersAsync();
    const state = checks.state(1);
    expect(state.links.status).toBe('done');
    expect(state.links.results.map((r) => [r.url, r.kind, r.status])).toEqual([
      ['https://example.com/a', 'ok', 200],
      ['https://example.com/missing', 'broken', 404],
      ['https://other.example.org/moved', 'redirect', 200],
      ['mailto:x@example.com', 'skipped', null],
    ]);
    // A HEAD 404 is asked again with GET (Phase 2.5 Task 2 review), and the GET is kept.
    expect(net.asked.map((a) => [a.url, a.options.method])).toEqual([
      ['https://example.com/a', 'HEAD'],
      ['https://other.example.org/moved', 'HEAD'],
      ['https://example.com/missing', 'HEAD'],
      ['https://example.com/missing', 'GET'],
    ]);
    expect(rescore).toHaveBeenCalledWith(1);
    expect(checks.brokenFor(11)).toEqual(['https://example.com/missing']);
  });

  test('link-run-robots-blocked', async () => {
    const { checks, net, robots } = setup(audit([link('https://example.com/private/x'), link('https://example.com/ok'), link('https://other.example.org/private/x', 'external')]), {}, robotsTxt('User-agent: *\nDisallow: /private/\n'));
    checks.checkLinks(1);
    await vi.runAllTimersAsync();
    expect(robots).toHaveBeenCalledWith(PAGE);
    expect(checks.state(1).links.results.map((r) => [r.url, r.kind])).toEqual([
      ['https://example.com/private/x', 'blocked'],
      ['https://example.com/ok', 'ok'],
      ['https://other.example.org/private/x', 'ok'],
    ]);
    expect(net.asked.map((a) => a.url)).not.toContain('https://example.com/private/x');
  });

  test('link-run-cached', async () => {
    const { checks, net, tab } = setup(audit([link('https://example.com/a'), link('https://example.com/b')]));
    checks.checkLinks(1);
    await vi.runAllTimersAsync();
    expect(net.asked).toHaveLength(2);
    expect(checks.cacheSize()).toBe(2);
    // A new document of the page: its first check reads the cache.
    checks.dropped(11);
    checks.checkLinks(1);
    await vi.runAllTimersAsync();
    expect(net.asked).toHaveLength(2);
    expect(checks.state(1).links.results.every((r) => r.cached)).toBe(true);
    // "Check again" on the same page asks every link afresh (Phase 2.5 Task 2 review).
    checks.checkLinks(1);
    await vi.runAllTimersAsync();
    expect(net.asked).toHaveLength(4);
    expect(checks.state(1).links.results.some((r) => r.cached)).toBe(false);
    // The cache is per user agent: a render profile's crawler UA is asked afresh.
    checks.dropped(11);
    tab.current = { ...tab.current!, userAgent: 'Googlebot/2.1' };
    checks.checkLinks(1);
    await vi.runAllTimersAsync();
    expect(net.asked).toHaveLength(6);
    expect(checks.cacheSize()).toBe(4);
    checks.clearCache();
    checks.dropped(11);
    checks.checkLinks(1);
    await vi.runAllTimersAsync();
    expect(net.asked).toHaveLength(8);
  });

  test('link-run-again-checks-the-current-links', async () => {
    // A page that changed its links without a new document or URL (an app that renders in place), audited again.
    const { checks, net, tab } = setup(audit([link('https://example.com/old')]));
    checks.checkLinks(1);
    await vi.runAllTimersAsync();
    expect(checks.state(1).links.results.map((r) => r.url)).toEqual(['https://example.com/old']);
    tab.current = { ...tab.current!, audit: audit([link('https://example.com/new')]) };
    checks.checkLinks(1);
    await vi.runAllTimersAsync();
    expect(checks.state(1).links.results.map((r) => r.url)).toEqual(['https://example.com/new']);
    expect(net.asked.map((a) => a.url)).toEqual(['https://example.com/old', 'https://example.com/new']);
  });

  test('link-run-temporary-not-cached', async () => {
    const net = fakeFetch({ 'https://example.com/busy': () => response(429), 'https://example.com/down': () => response(503), 'https://example.com/gone': () => response(500) });
    const { checks } = setup(audit([link('https://example.com/busy'), link('https://example.com/down'), link('https://example.com/gone')]), { fetch: net.fetch });
    checks.checkLinks(1);
    await vi.runAllTimersAsync();
    expect(checks.state(1).links.results.map((r) => [r.url, r.kind])).toEqual([
      ['https://example.com/busy', 'temporary'],
      ['https://example.com/down', 'temporary'],
      ['https://example.com/gone', 'broken'],
    ]);
    // Only the definite answer is cached, and only it is a broken link.
    expect(checks.cacheSize()).toBe(1);
    expect(ChecksContextSchema.parse(checks.contextFor(11, PAGE)).links?.broken.map((b) => b.url)).toEqual(['https://example.com/gone']);
  });

  test('clear-browsing-data-cancels-checks', async () => {
    const net = fakeFetch({}, 5_000);
    const { checks } = setup(audit([link('https://example.com/a'), link('https://example.com/b')]), { fetch: net.fetch });
    checks.checkLinks(1);
    await vi.advanceTimersByTimeAsync(300);
    expect(net.inflight()).toBeGreaterThan(0);
    checks.clearCache();
    checks.cancelAll();
    await vi.advanceTimersByTimeAsync(0);
    expect(net.aborted()).toBeGreaterThan(0);
    expect(checks.state(1).links.status).toBe('idle');
    await vi.runAllTimersAsync();
    expect(checks.cacheSize()).toBe(0);
  });

  test('link-run-total-cap', async () => {
    const links = Array.from({ length: 600 }, (_, i) => link(`https://site${i % 30}.example.org/${i}`, 'external'));
    const { checks, net } = setup(audit(links));
    checks.checkLinks(1);
    let peak = 0;
    for (let i = 0; i < 2_000 && checks.state(1).links.status === 'running'; i++) {
      peak = Math.max(peak, net.inflight());
      await vi.advanceTimersByTimeAsync(5);
    }
    const state = checks.state(1);
    expect(state.links.status).toBe('done');
    expect(net.asked).toHaveLength(LINK_CHECK_LIMITS.maxLinks);
    expect(state.links.results.filter((r) => r.reason === 'over-cap')).toHaveLength(100);
    expect(peak).toBeLessThanOrEqual(LINK_CHECK_LIMITS.maxConcurrency);
  });

  test('link-run-private-refused', async () => {
    const { checks, net } = setup(audit([link('http://127.0.0.1:8080/a'), link('http://[::1]/b'), link('http://10.0.0.2/'), link('https://example.com/ok')]));
    checks.checkLinks(1);
    await vi.runAllTimersAsync();
    expect(net.asked.map((a) => a.url)).toEqual(['https://example.com/ok']);
    expect(net.asked[0]!.options.page).toBe(PAGE);
    expect(checks.state(1).links.results.filter((r) => r.reason === 'private')).toHaveLength(3);
  });

  test('checks-cancel-on-navigation', async () => {
    const net = fakeFetch({}, 5_000);
    const links = Array.from({ length: 20 }, (_, i) => link(`https://example.com/${i}`));
    const { checks, tab, rescore } = setup(audit(links), { fetch: net.fetch });
    checks.checkLinks(1);
    await vi.advanceTimersByTimeAsync(300);
    expect(net.inflight()).toBeGreaterThan(0);
    const asked = net.asked.length;
    // A new document: every request aborted, nothing more asked, the tab's runs gone.
    checks.dropped(11);
    await vi.advanceTimersByTimeAsync(0);
    expect(net.inflight()).toBe(0);
    expect(net.aborted()).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(net.asked).toHaveLength(asked);
    expect(checks.state(1).links.status).toBe('idle');
    expect(rescore).not.toHaveBeenCalled();
    // An in-page move to another URL cancels too; a fragment change does not.
    checks.checkLinks(1);
    await vi.advanceTimersByTimeAsync(300);
    checks.navigatedInPage(11, `${PAGE}#section`);
    expect(checks.state(1).links.status).toBe('running');
    checks.navigatedInPage(11, 'https://example.com/other');
    tab.current = { ...tab.current!, url: 'https://example.com/other' };
    await vi.advanceTimersByTimeAsync(0);
    expect(net.inflight()).toBe(0);
    expect(checks.state(1).links.status).toBe('idle');
  });

  test('checks-stop-keeps-results', async () => {
    const net = fakeFetch({}, 1_000);
    const { checks, rescore } = setup(audit(Array.from({ length: 10 }, (_, i) => link(`https://example.com/${i}`))), { fetch: net.fetch });
    expect(checks.stop(1, 'links')).toBe(false);
    checks.checkLinks(1);
    await vi.advanceTimersByTimeAsync(1_300);
    expect(checks.stop(1, 'links')).toBe(true);
    await vi.runAllTimersAsync();
    const state = checks.state(1);
    expect(state.links.status).toBe('stopped');
    expect(state.links.results.length).toBeGreaterThan(0);
    expect(state.links.results.length).toBeLessThan(10);
    expect(rescore).toHaveBeenCalledTimes(1);
    expect(ChecksContextSchema.parse(checks.contextFor(11, PAGE)).links?.checked).toBe(state.links.results.length);
  });
});

describe('sitemaps and hreflang', () => {
  const xml = (body: string, root = 'urlset') => () => response(200, { body: encode(`<${root} xmlns="${SITEMAP_NAMESPACE}">${body}</${root}>`) });
  const loc = (url: string, entry = 'url') => `<${entry}><loc>${url}</loc></${entry}>`;

  test('sitemap-run-follows-index', async () => {
    const net = fakeFetch({
      'https://example.com/index.xml': xml(loc('https://example.com/a.xml', 'sitemap') + loc('https://example.com/nested.xml', 'sitemap'), 'sitemapindex'),
      'https://example.com/a.xml': xml(loc('https://example.com/x') + loc(PAGE)),
      'https://example.com/nested.xml': xml(loc('https://example.com/deep.xml', 'sitemap'), 'sitemapindex'),
      'https://example.com/deep.xml': xml(loc('https://example.com/too-deep.xml', 'sitemap'), 'sitemapindex'),
    });
    const { checks, rescore } = setup(audit([]), { fetch: net.fetch }, robotsTxt('Sitemap: /index.xml\n'));
    checks.checkSitemaps(1);
    await vi.runAllTimersAsync();
    const run = checks.state(1).sitemaps;
    expect(run).toMatchObject({ status: 'done', source: 'robots', urlCount: 2, listed: true });
    expect(run.files.map((f) => [f.url, f.depth, f.type, f.entries])).toEqual([
      ['https://example.com/index.xml', 0, 'index', 2],
      ['https://example.com/a.xml', 1, 'urlset', 2],
      ['https://example.com/nested.xml', 1, 'index', 1],
      ['https://example.com/deep.xml', 2, 'index', 1],
    ]);
    expect(run.errors).toEqual([{ url: 'https://example.com/too-deep.xml', kind: 'too-deep' }]);
    expect(net.asked.map((a) => a.url)).not.toContain('https://example.com/too-deep.xml');
    expect(net.asked.every((a) => a.options.method === 'GET' && a.options.maxBytes === 50 * 1024 * 1024)).toBe(true);
    expect(rescore).toHaveBeenCalledWith(1);
    expect(ChecksContextSchema.parse(checks.contextFor(11, PAGE)).sitemaps).toEqual({ files: 4, urlCount: 2, listed: true, errors: [{ url: 'https://example.com/too-deep.xml', kind: 'too-deep' }] });
  });

  test('sitemap-run-fallback-and-errors', async () => {
    const net = fakeFetch({ 'https://example.com/sitemap.xml': () => response(404) });
    // robots.txt was read and names none: only then is "no Sitemap line" known.
    const NO_LINE = robotsTxt('User-agent: *\nAllow: /\n');
    const { checks } = setup(audit([]), { fetch: net.fetch }, NO_LINE);
    checks.checkSitemaps(1);
    await vi.runAllTimersAsync();
    // A guessed /sitemap.xml that is not there: no sitemap, not a broken one (Phase 2.5 Task 2 review).
    expect(checks.state(1).sitemaps).toMatchObject({ status: 'done', source: 'fallback', listed: null, complete: true, errors: [{ url: 'https://example.com/sitemap.xml', kind: 'not-found' }] });
    expect(ChecksContextSchema.parse(checks.contextFor(11, PAGE)).sitemaps?.errors).toEqual([{ url: 'https://example.com/sitemap.xml', kind: 'not-found' }]);
    const again = fakeFetch({ 'https://example.com/sitemap.xml': xml(loc('https://example.com/other')) });
    const second = setup(audit([]), { fetch: again.fetch }, NO_LINE);
    second.checks.checkSitemaps(1);
    await vi.runAllTimersAsync();
    expect(second.checks.state(1).sitemaps).toMatchObject({ listed: false, urlCount: 1, errors: [] });
  });

  test('hreflang-run-statuses', async () => {
    const entry = (value: string, resolved: string, self = false) => ({ value, href: resolved, resolved, source: 'html' as const, valid: true, self, relative: false, duplicate: false });
    const hreflang: HreflangReport = { entries: [entry('en', PAGE, true), entry('de', 'https://example.com/de'), entry('fr', 'https://example.com/fr'), entry('es', 'https://example.com/es'), entry('it', 'http://192.168.0.9/it')], total: 5, hasXDefault: false, hasSelf: true, selfUnsure: false, codesCut: false };
    const html = (body: string) => () => response(200, { body: encode(body), headers: { contentType: 'text/html; charset=utf-8', link: null } });
    const net = fakeFetch({
      'https://example.com/de': html(`<head><link rel="alternate" hreflang="en" href="${PAGE}"><link rel="alternate" hreflang="de" href="/de"></head>`),
      'https://example.com/fr': html('<head><link rel="alternate" hreflang="fr" href="/fr"></head>'),
      'https://example.com/es': () => response(500),
    });
    const { checks } = setup(audit([], hreflang), { fetch: net.fetch });
    checks.checkHreflang(1);
    await vi.runAllTimersAsync();
    const run = checks.state(1).hreflang;
    expect(run.status).toBe('done');
    expect(run.alternates.map((a) => [a.lang, a.status, a.httpStatus])).toEqual([
      ['de', 'reciprocal', 200],
      ['fr', 'missing-return', 200],
      ['es', 'unreachable', 500],
      ['it', 'skipped', null],
    ]);
    expect(net.asked.map((a) => a.url)).not.toContain('http://192.168.0.9/it');
    expect(ChecksContextSchema.parse(checks.contextFor(11, PAGE)).hreflang).toEqual({ checked: 3, noReturn: [{ lang: 'fr', url: 'https://example.com/fr', status: 'missing-return' }] });
  });

  test('checks-context-and-broken', async () => {
    const net = fakeFetch({ 'https://example.com/gone': () => response(410) });
    const { checks } = setup(audit([link('https://example.com/gone'), link('https://example.com/ok')]), { fetch: net.fetch });
    expect(checks.contextFor(11, PAGE)).toBeUndefined();
    checks.checkLinks(1);
    await vi.runAllTimersAsync();
    expect(ChecksContextSchema.safeParse(checks.contextFor(11, `${PAGE}#frag`)).success).toBe(true);
    expect(checks.contextFor(11, 'https://example.com/elsewhere')).toBeUndefined();
    expect(checks.contextFor(12, PAGE)).toBeUndefined();
    expect(checks.brokenFor(11)).toEqual(['https://example.com/gone']);
    expect(checks.brokenFor(12)).toEqual([]);
  });
});

describe('sitemap review fixes', () => {
  const xml = (body: string, root = 'urlset') => () => response(200, { body: encode(`<${root} xmlns="${SITEMAP_NAMESPACE}">${body}</${root}>`) });
  const loc = (url: string, entry = 'url') => `<${entry}><loc>${url}</loc></${entry}>`;
  const robotsWith = (...sitemaps: string[]) => robotsTxt(`User-agent: *\nAllow: /\n${sitemaps.map((s) => `Sitemap: ${s}`).join('\n')}\n`);

  test('sitemap-listed-unknown-when-incomplete', async () => {
    // One declared sitemap read (the page is not in it), the other failed: frost cannot tell.
    const net = fakeFetch({ 'https://example.com/a.xml': xml(loc('https://example.com/other')), 'https://example.com/b.xml': () => response(500) });
    const { checks } = setup(audit([]), { fetch: net.fetch }, robotsWith('https://example.com/a.xml', 'https://example.com/b.xml'));
    checks.checkSitemaps(1);
    await vi.runAllTimersAsync();
    expect(checks.state(1).sitemaps).toMatchObject({ listed: null, complete: false });
    const context = ChecksContextSchema.parse(checks.contextFor(11, PAGE));
    expect(context.sitemaps?.listed).toBeNull();
    // Found anyway: listed, however incomplete.
    const found = fakeFetch({ 'https://example.com/a.xml': xml(loc(PAGE)), 'https://example.com/b.xml': () => response(500) });
    const second = setup(audit([]), { fetch: found.fetch }, robotsWith('https://example.com/a.xml', 'https://example.com/b.xml'));
    second.checks.checkSitemaps(1);
    await vi.runAllTimersAsync();
    expect(second.checks.state(1).sitemaps).toMatchObject({ listed: true, complete: false });
    // A cap hit (an index past maxFiles) is incomplete too.
    const index = fakeFetch({ 'https://example.com/index.xml': xml(Array.from({ length: 25 }, (_, i) => loc(`https://example.com/s${i}.xml`, 'sitemap')).join(''), 'sitemapindex') });
    const capped = setup(audit([]), { fetch: index.fetch }, robotsWith('https://example.com/index.xml'));
    capped.checks.checkSitemaps(1);
    await vi.runAllTimersAsync();
    expect(capped.checks.state(1).sitemaps).toMatchObject({ listed: null, complete: false });
  });

  test('sitemap-sources-left-out-leave-listing-unknown', async () => {
    // Eleven declared, ten read; the page is in the eleventh only.
    const names = Array.from({ length: 11 }, (_, i) => `https://example.com/s${i}.xml`);
    const routes = Object.fromEntries(names.map((name, i) => [name, xml(loc(i === 10 ? PAGE : 'https://example.com/other'))]));
    const net = fakeFetch(routes);
    const { checks } = setup(audit([]), { fetch: net.fetch }, robotsWith(...names));
    checks.checkSitemaps(1);
    await vi.runAllTimersAsync();
    expect(net.asked).toHaveLength(10);
    expect(checks.state(1).sitemaps).toMatchObject({ status: 'done', listed: null, complete: false, omitted: 1, robotsRead: true, errors: [] });
    expect(ChecksContextSchema.parse(checks.contextFor(11, PAGE)).sitemaps?.listed).toBeNull();
    // An index with an entry that has no address to read.
    const index = fakeFetch({ 'https://example.com/i.xml': xml(loc('https://example.com/a.xml', 'sitemap') + loc('ftp://example.com/b.xml', 'sitemap'), 'sitemapindex'), 'https://example.com/a.xml': xml(loc('https://example.com/other')) });
    const second = setup(audit([]), { fetch: index.fetch }, robotsWith('https://example.com/i.xml'));
    second.checks.checkSitemaps(1);
    await vi.runAllTimersAsync();
    expect(second.checks.state(1).sitemaps).toMatchObject({ listed: null, complete: false, omitted: 1 });
  });

  test('sitemap-left-out-and-reached-later', async () => {
    // Eleven declared; the first is an index naming the eleventh, which the plan left out.
    const names = Array.from({ length: 11 }, (_, i) => `https://example.com/s${i}.xml`);
    const routes = (child: string) => ({ ...Object.fromEntries(names.map((name) => [name, xml(loc('https://example.com/other'))])), [names[0]!]: xml(loc(child, 'sitemap'), 'sitemapindex') });
    const net = fakeFetch(routes(names[10]!));
    const { checks } = setup(audit([]), { fetch: net.fetch }, robotsWith(...names));
    checks.checkSitemaps(1);
    await vi.runAllTimersAsync();
    expect(net.asked.map((a) => a.url).sort()).toEqual([...names].sort());
    expect(checks.state(1).sitemaps).toMatchObject({ status: 'done', listed: false, complete: true, omitted: 0, unidentified: 0, errors: [] });
    // Another one of robots.txt has no address: it cannot be told whether it was one of those read.
    const second = setup(audit([]), { fetch: fakeFetch(routes(names[10]!)).fetch }, robotsWith(...names, 'ftp://example.com/s.xml'));
    second.checks.checkSitemaps(1);
    await vi.runAllTimersAsync();
    expect(second.checks.state(1).sitemaps).toMatchObject({ listed: null, complete: false, omitted: 1, unidentified: 1 });
    // The index names one that was in the plan already: the eleventh is still left out.
    const third = setup(audit([]), { fetch: fakeFetch(routes(names[3]!)).fetch }, robotsWith(...names));
    third.checks.checkSitemaps(1);
    await vi.runAllTimersAsync();
    expect(third.checks.state(1).sitemaps).toMatchObject({ listed: null, complete: false, omitted: 1, unidentified: 0 });
  });

  test('sitemap-left-out-by-a-cap-is-counted', async () => {
    // The budget ends with three queued: one is named as the error, the others are counted.
    const names = ['a', 'b', 'c', 'd'].map((name) => `https://example.com/${name}.xml`);
    const { checks } = setup(audit([]), { fetch: fakeFetch(Object.fromEntries(names.map((name) => [name, xml(loc('https://example.com/other'))]))).fetch, sitemapLimits: { maxUrls: 1 } }, robotsWith(...names));
    checks.checkSitemaps(1);
    await vi.runAllTimersAsync();
    expect(checks.state(1).sitemaps).toMatchObject({ complete: false, omitted: 2, unidentified: 0, errors: [{ url: names[1], kind: 'too-many-urls' }] });
    // And so are those whose error is past the ones kept.
    const children = Array.from({ length: 8 }, (_, i) => `https://example.com/s${i}.xml`);
    const index = fakeFetch({ 'https://example.com/i.xml': xml(children.map((child) => loc(child, 'sitemap')).join(''), 'sitemapindex'), ...Object.fromEntries(children.map((child) => [child, xml(loc('https://example.com/other'))])) });
    const second = setup(audit([]), { fetch: index.fetch, sitemapLimits: { maxFiles: 3, maxErrors: 2 } }, robotsWith('https://example.com/i.xml'));
    second.checks.checkSitemaps(1);
    await vi.runAllTimersAsync();
    const run = second.checks.state(1).sitemaps;
    expect(run.files.length + run.errors.length + run.omitted).toBe(9);
    expect(run.errors).toHaveLength(2);
  });

  test('sitemap-robots-unread-leaves-listing-unknown', async () => {
    // robots.txt timed out, was refused, could not be asked, or was cut: it may name other sitemaps than the guessed one.
    const refused = ([['forbidden', 403], ['private-redirect', 302], ['too-many-redirects', 301]] as const).map(([outcome, status]) => ({ ...robotsTxt(''), outcome, status }));
    for (const robots of refused) {
      const { checks } = setup(audit([]), { fetch: fakeFetch({ 'https://example.com/sitemap.xml': xml(loc(PAGE)) }).fetch }, robots);
      checks.checkSitemaps(1);
      await vi.runAllTimersAsync();
      expect(checks.state(1).sitemaps).toMatchObject({ status: 'done', source: 'fallback', listed: true, complete: false, robotsRead: false });
    }
    for (const robots of [...refused, { ...robotsTxt(''), outcome: 'timeout' as const, status: null }, null, { ...robotsTxt('User-agent: *\n'), truncated: true }]) {
      const net = fakeFetch({ 'https://example.com/sitemap.xml': xml(loc('https://example.com/other')) });
      const { checks } = setup(audit([]), { fetch: net.fetch }, robots);
      checks.checkSitemaps(1);
      await vi.runAllTimersAsync();
      expect(checks.state(1).sitemaps).toMatchObject({ status: 'done', source: 'fallback', listed: null, complete: false, robotsRead: false });
    }
  });

  test('sitemap-guessed-and-not-read-whole', async () => {
    const guess = 'https://example.com/sitemap.xml';
    const html = { contentType: 'text/html; charset=utf-8', link: null };
    const start = `<urlset xmlns="${SITEMAP_NAMESPACE}">${loc('https://example.com/other')}`;
    const of = async (answer: () => CheckFetchResult, sitemapLimits = {}) => {
      const { checks } = setup(audit([]), { fetch: fakeFetch({ [guess]: answer }).fetch, sitemapLimits }, robotsTxt('User-agent: *\nAllow: /\n'));
      checks.checkSitemaps(1);
      await vi.runAllTimersAsync();
      return { run: checks.state(1).sitemaps, scored: ChecksContextSchema.parse(checks.contextFor(11, PAGE)).sitemaps! };
    };
    // It breaks off, or the budget ends in it: there is a sitemap, and the page may be in the rest of it.
    const broken = await of(() => response(200, { body: encode(`${start}<url>`) }));
    expect(broken.run).toMatchObject({ source: 'fallback', listed: null, complete: false, urlCount: 1, errors: [{ url: guess, kind: 'malformed' }] });
    const spent = await of(xml(loc('https://example.com/other') + loc(PAGE)), { maxUrls: 1 });
    expect(spent.run).toMatchObject({ listed: null, complete: false, errors: [{ url: guess, kind: 'too-many-urls' }] });
    // The page seen before it broke off is listed all the same.
    expect((await of(() => response(200, { body: encode(`<urlset xmlns="${SITEMAP_NAMESPACE}">${loc(PAGE)}<url>`) }))).run).toMatchObject({ listed: true, complete: false });
    // No answer is not "no sitemap".
    for (const [answer, kind] of [
      [response(0, { outcome: 'timeout', status: null }), 'timeout'],
      [response(0, { outcome: 'unreachable', status: null }), 'unreachable'],
      [response(503), 'http-error'],
    ] as const) expect((await of(() => answer)).run).toMatchObject({ listed: null, complete: false, errors: [{ url: guess, kind }] });
    // Another page in its place is, and so is one that is gone.
    for (const answer of [response(404), response(410), response(200, { headers: html, body: encode('<!DOCTYPE html><html></html>') }), response(200, { body: encode('<html xmlns="http://www.w3.org/1999/xhtml"/>') })]) {
      expect((await of(() => answer)).run).toMatchObject({ listed: null, complete: true, errors: [{ url: guess, kind: 'not-found' }] });
    }
    // Too long to be read to its end, it is that: what the rest holds is not known, whatever type it was sent as.
    for (const headers of [html, { contentType: 'application/xml', link: null }]) {
      expect((await of(() => response(200, { headers, body: encode(start), truncated: true }))).run).toMatchObject({ listed: null, complete: false, errors: [{ url: guess, kind: 'too-large' }] });
    }
    // Only a sitemap the site names is scored as unreachable or invalid.
    expect(broken.scored).toMatchObject({ listed: null, errors: [{ url: guess, kind: 'not-found' }] });
  });

  test('sitemap-url-cap-publishes-incomplete', async () => {
    // a.xml spends the whole one-URL budget (the page is not in it); b.xml stays unread.
    const net = fakeFetch({ 'https://example.com/a.xml': xml(loc('https://example.com/other')), 'https://example.com/b.xml': xml(loc(PAGE)) });
    const { checks } = setup(audit([]), { fetch: net.fetch, sitemapLimits: { maxUrls: 1 } }, robotsWith('https://example.com/a.xml', 'https://example.com/b.xml'));
    checks.checkSitemaps(1);
    await vi.runAllTimersAsync();
    expect(net.asked.map((a) => a.url)).toEqual(['https://example.com/a.xml']);
    expect(checks.state(1).sitemaps).toMatchObject({ status: 'done', urlCount: 1, listed: null, complete: false, errors: [{ url: 'https://example.com/b.xml', kind: 'too-many-urls' }] });
    const context = ChecksContextSchema.parse(checks.contextFor(11, PAGE));
    expect(context.sitemaps).toMatchObject({ listed: null, errors: [{ url: 'https://example.com/b.xml', kind: 'too-many-urls' }] });
  });

  test('sitemap-stop-leaves-listing-unknown', async () => {
    // a.xml read (the page is not in it), b.xml still in flight when the user stops.
    const net = fakeFetch({ 'https://example.com/a.xml': xml(loc('https://example.com/other')), 'https://example.com/b.xml': xml(loc(PAGE)) }, 100);
    const { checks, rescore } = setup(audit([]), { fetch: net.fetch }, robotsWith('https://example.com/a.xml', 'https://example.com/b.xml'));
    checks.checkSitemaps(1);
    await vi.advanceTimersByTimeAsync(300);
    expect(checks.state(1).sitemaps).toMatchObject({ status: 'running', listed: false, complete: true });
    expect(net.asked.map((a) => a.url)).toEqual(['https://example.com/a.xml', 'https://example.com/b.xml']);
    expect(checks.stop(1, 'sitemaps')).toBe(true);
    expect(checks.state(1).sitemaps).toMatchObject({ status: 'stopped', listed: null, complete: false });
    expect(rescore).toHaveBeenCalledTimes(1);
    expect(ChecksContextSchema.parse(checks.contextFor(11, PAGE)).sitemaps?.listed).toBeNull();
    await vi.runAllTimersAsync();
    expect(checks.state(1).sitemaps).toMatchObject({ status: 'stopped', listed: null, complete: false });
  });

  test('sitemap-stop-before-robots-is-incomplete', async () => {
    const { checks, rescore } = setup(audit([]), { robots: () => new Promise(() => undefined) });
    checks.checkSitemaps(1);
    await vi.advanceTimersByTimeAsync(300);
    const unread = { source: null, listed: null, complete: false, robotsRead: false };
    expect(checks.state(1).sitemaps).toMatchObject({ status: 'running', ...unread });
    expect(checks.stop(1, 'sitemaps')).toBe(true);
    const run = checks.state(1).sitemaps;
    expect(run).toMatchObject({ status: 'stopped', ...unread });
    expect(rescore).toHaveBeenCalledTimes(1);
  });

  test('sitemap-matches-the-canonical', async () => {
    const answer = audit([]);
    const withCanonical: SeoAuditResponse = { ...answer, audit: { ...(answer as Extract<SeoAuditResponse, { status: 'ready' }>).audit, indexability: { hreflang: { entries: [], total: 0, hasXDefault: false, hasSelf: false, selfUnsure: false, codesCut: false }, canonical: { effective: 'https://example.com/canonical#x' } } } as unknown as SeoAudit } as SeoAuditResponse;
    const net = fakeFetch({ 'https://example.com/a.xml': xml(loc('https://example.com/canonical')) });
    const { checks } = setup(withCanonical, { fetch: net.fetch }, robotsWith('https://example.com/a.xml'));
    checks.checkSitemaps(1);
    await vi.runAllTimersAsync();
    expect(checks.state(1).sitemaps).toMatchObject({ listed: true, complete: true });
  });

  test('sitemap-run-byte-budget', async () => {
    const big = () => response(200, { body: new Uint8Array(1024), truncated: true });
    const net = fakeFetch({ 'https://example.com/a.xml': big, 'https://example.com/b.xml': big });
    const { checks } = setup(audit([]), { fetch: net.fetch, sitemapLimits: { maxRunBytes: 1024 } }, robotsWith('https://example.com/a.xml', 'https://example.com/b.xml'));
    checks.checkSitemaps(1);
    await vi.runAllTimersAsync();
    // The first file gets the whole budget (and is cut by it), the second is not requested.
    expect(net.asked.map((a) => [a.url, a.options.maxBytes])).toEqual([['https://example.com/a.xml', 1024]]);
    expect(checks.state(1).sitemaps.errors.map((e) => [e.url, e.kind])).toEqual([
      ['https://example.com/a.xml', 'over-budget'],
      ['https://example.com/b.xml', 'over-budget'],
    ]);
  });

  test('sitemap-long-page-url-cannot-run', async () => {
    const long = `https://example.com/${'a'.repeat(2_100)}`;
    const { checks, tab, net } = setup(audit([], undefined, long));
    tab.current = { ...tab.current!, url: long };
    expect(checks.checkSitemaps(1)).toBe(true);
    await vi.runAllTimersAsync();
    expect(checks.state(1).sitemaps).toMatchObject({ status: 'failed', files: [] });
    expect(net.asked).toEqual([]);
  });
});
