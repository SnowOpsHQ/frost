// Spec: specs/seo-indexability.spec.ts (RESPONSE_SOURCES, ROBOTS_OUTCOME_LABELS, INDEXABILITY_VERDICTS)
// Acceptance: specs/seo-indexability.feature.md (Renderer helpers)
import { describe, expect, test } from 'vitest';
import { IDLE_SITEMAP_RUN, type SitemapRunState } from '@app/specs/seo-checks.spec';
import { runAudit } from '@app/seo-core';
import { cleanSnapshot } from '../../../../../packages/seo-core/src/__tests__/fixtures';
import type { HreflangEntry, HttpReport, IndexabilityReport, Reading, RobotsAgentVerdict, RobotsReport, SeoAudit } from '@app/seo-core';
import { formatBytes, hreflangFlags, indexPath, languagesAnswer, passedSteps, robotsFetchText, robotsGroupText, robotsRuleText, robotsVerdictLabel, sourceNote, statusText, statusTone, verdictSummary, type PathReadings } from '../indexability-view';

const http = (changes: Partial<HttpReport> = {}): HttpReport => ({ url: 'https://a.example/', source: 'network', status: 200, headersAvailable: true, headers: [], headersCut: [], redirects: [], redirectTotal: 0, serverRedirects: 0, ...changes });
const agent = (changes: Partial<RobotsAgentVerdict> = {}): RobotsAgentVerdict => ({ agent: 'Googlebot', allowed: true, groupAgents: ['*'], groupLine: 1, fallback: true, rule: null, ...changes });
const robots = (changes: Partial<RobotsReport> = {}): RobotsReport => ({
  url: 'https://a.example/robots.txt',
  finalUrl: 'https://a.example/robots.txt',
  outcome: 'ok',
  status: 200,
  redirects: 0,
  bytes: 1_300,
  truncated: false,
  groupCount: 1,
  ruleCount: 1,
  sitemaps: [],
  sitemapTotal: 0,
  path: '/',
  agents: [agent()],
  text: '',
  textCut: false,
  ...changes,
});

describe('indexability view helpers', () => {
  test('status-labels-and-tones', () => {
    expect(statusText(200)).toBe('200 OK');
    expect(statusText(404)).toBe('404 Not Found');
    expect(statusText(599)).toBe('599');
    expect(statusText(null)).toBe('Unknown');
    expect([200, 204, 301, 404, 503, null].map(statusTone)).toEqual(['ok', 'ok', 'warn', 'error', 'error', 'muted']);
    // The shared formatter (decimal units, byte-sizes-read-the-same-everywhere): the 500 KiB cap reads 512.0 kB.
    expect([0, 999, 1_000, 12_800, 512_000].map(formatBytes)).toEqual(['0 B', '999 B', '1.0 kB', '12.8 kB', '512.0 kB']);
  });

  test('source-notes', () => {
    expect(sourceNote(http())).toBeNull();
    expect(sourceNote(http({ source: 'cache' }))).toMatch(/cache/);
    expect(sourceNote(http({ source: 'navigation', headersAvailable: false }))).toMatch(/^Headers unavailable/);
    expect(sourceNote(http({ source: 'in-page', status: null, headersAvailable: false }))).toMatch(/no response of its own/);
  });

  test('robots-labels', () => {
    expect(robotsVerdictLabel({ allowed: true })).toEqual({ label: 'Allowed', tone: 'ok' });
    expect(robotsVerdictLabel({ allowed: false })).toEqual({ label: 'Blocked', tone: 'error' });
    expect(robotsVerdictLabel({ allowed: null })).toEqual({ label: 'Unknown', tone: 'warn' });
    expect(robotsRuleText(agent({ allowed: false, rule: { allow: false, raw: '/private', line: 12 } }), robots())).toBe('Line 12 · Disallow: /private');
    expect(robotsRuleText(agent(), robots())).toBe('No rule matches this URL');
    expect(robotsRuleText(agent({ groupAgents: [] }), robots())).toMatch(/No group applies/);
    expect(robotsRuleText(agent({ groupAgents: [] }), robots({ outcome: 'unavailable', status: 404 }))).toMatch(/No robots.txt/);
    expect(robotsRuleText(agent({ allowed: null, groupAgents: [] }), robots({ outcome: 'timeout' }))).toMatch(/could not be read/);
    expect(robotsGroupText(agent(), robots())).toBe('User-agent: * (fallback)');
    expect(robotsGroupText(agent({ groupAgents: ['a', 'b', 'c', 'd', 'e'], fallback: false }), robots())).toBe('User-agent: a, b, c, +2');
    expect(robotsGroupText(agent({ groupAgents: [] }), robots())).toBe('No group');
    // Of a file that was cut, what is not in it is not in the part read; of one not read, nothing is known.
    expect(robotsRuleText(agent(), robots({ truncated: true }))).toBe('No rule matches this URL in the part read');
    expect(robotsRuleText(agent({ groupAgents: [] }), robots({ truncated: true }))).toBe('No group applies in the part read');
    expect(robotsGroupText(agent({ groupAgents: [] }), robots({ truncated: true }))).toBe('No group in the part read');
    expect(robotsGroupText(agent({ allowed: null, groupAgents: [] }), robots({ outcome: 'timeout' }))).toBe('Groups not read');
    expect(robotsGroupText(agent({ allowed: null, groupAgents: [] }), robots({ outcome: 'pending' }))).toBe('Groups not read');
    expect(robotsGroupText(agent({ groupAgents: [] }), robots({ outcome: 'unavailable', status: 404 }))).toBe('No group');
    expect(robotsFetchText(robots({ redirects: 1 }))).toBe('Fetched · 200 · 1.3 kB · 1 redirect');
    expect(robotsFetchText(robots({ bytes: 512_000, truncated: true }))).toBe('Fetched · 200 · 512.0 kB (cut at the limit)');
    expect(robotsFetchText(robots({ outcome: 'forbidden', status: 403 }))).toBe('Access denied (no restrictions) · 403');
    expect(robotsFetchText(robots({ outcome: 'private-redirect', status: 302 }))).toBe('Unavailable (redirect to a private address) · 302');
    expect(robotsFetchText(robots({ outcome: 'pending', status: null }))).toBe('Fetching robots.txt…');
    expect(robotsRuleText(agent({ allowed: null, groupAgents: [] }), robots({ outcome: 'pending' }))).toBe('Waiting for robots.txt');
    expect(robotsRuleText(agent({ groupAgents: [] }), robots({ outcome: 'too-many-redirects' }))).toMatch(/No robots.txt/);
    expect(robotsVerdictLabel({ allowed: null }, 'pending')).toEqual({ label: 'Checking…', tone: 'muted' });
    expect(robotsFetchText(robots({ outcome: 'unavailable', status: 404 }))).toBe('Not found (no restrictions) · 404');
    expect(robotsFetchText(robots({ outcome: 'unavailable', status: 410 }))).toBe('Not found (no restrictions) · 410');
    // Any other 4xx says nothing of whether there is one.
    expect(robotsFetchText(robots({ outcome: 'unavailable', status: 400 }))).toBe('Request refused (no restrictions) · 400');
    expect(robotsFetchText(robots({ outcome: 'timeout', status: null }))).toBe('Timed out');
  });

  test('hreflang-flag-labels', () => {
    const entry = (changes: Partial<HreflangEntry>): HreflangEntry => ({ value: 'en', href: 'https://a.example/', resolved: 'https://a.example/', source: 'html', valid: true, self: false, relative: false, duplicate: false, ...changes });
    expect(hreflangFlags(entry({}))).toEqual([]);
    expect(hreflangFlags(entry({ valid: false, duplicate: true, relative: true, self: true, source: 'header' })).map((flag) => flag.flag)).toEqual(['invalid', 'duplicate', 'relative', 'self', 'header']);
  });

  const report = (changes: Partial<IndexabilityReport> = {}): IndexabilityReport => ({
    verdict: 'indexable',
    reasons: [],
    http: http(),
    robotsMeta: [],
    xRobotsTag: [],
    canonical: { html: 'https://a.example/', header: null, effective: 'https://a.example/', elsewhere: false, self: true, unsure: false, conflict: false, headerDecided: true },
    robots: robots(),
    hreflang: { entries: [], total: 0, hasXDefault: false, hasSelf: false, selfUnsure: false, codesCut: false },
    ...changes,
  });
  const FULL = { read: 'full', why: null } as const;
  const PART = { read: 'part', why: 'Partial' } as const;
  const NONE = { read: 'none', why: 'Not read' } as const;
  const READ: PathReadings = { robotsMeta: FULL, xRobots: FULL, canonical: FULL, canonicalHeader: FULL, robotsTxt: FULL };
  const steps = (r: IndexabilityReport, run: SitemapRunState = IDLE_SITEMAP_RUN, read: PathReadings = READ) => indexPath(r, read, run).map((step) => [step.id, step.title, step.value, step.tone]);
  const step = (r: IndexabilityReport, id: string, read: PathReadings = READ) => indexPath(r, read, IDLE_SITEMAP_RUN).find((one) => one.id === id)!;

  test('index-path', () => {
    const clean = report({ robots: robots({ agents: [agent(), agent({ agent: 'Bingbot' }), agent({ agent: '*' })] }) });
    expect(steps(clean)).toEqual([
      ['robots', 'Crawling allowed', 'robots.txt', 'ok'],
      ['http', 'Page responds', 'HTTP 200', 'ok'],
      ['indexing', 'Indexing allowed', 'No directives', 'ok'],
      ['canonical', 'Canonical is this page', 'Self', 'ok'],
      ['sitemap', 'Listed in a sitemap', 'Not checked', 'muted'],
      ['google', 'In Google’s index', 'Not known', 'muted'],
    ]);
    expect(step(clean, 'robots').note).toBe('Googlebot, Bingbot and other crawlers may fetch it');
    expect(step(clean, 'indexing').note).toBe('No robots meta tag and no X-Robots-Tag header');
    // The line is solid up to the first step that does not pass.
    expect(passedSteps(indexPath(clean, READ, IDLE_SITEMAP_RUN))).toBe(4);
    expect(passedSteps(indexPath(clean, READ, { ...IDLE_SITEMAP_RUN, status: 'done', listed: true }, 'Passed'))).toBe(6);
    const bad = report({
      http: http({ status: 404 }),
      robotsMeta: [{ name: 'googlebot', content: 'noindex, nofollow' }],
      xRobotsTag: [{ agent: null, directives: ['none'], value: 'none' }],
      robots: robots({ agents: [agent({ allowed: false })] }),
      canonical: { html: 'https://a.example/x', header: null, effective: 'https://a.example/x', elsewhere: true, self: false, unsure: false, conflict: false, headerDecided: true },
    });
    expect(steps(bad).slice(0, 4)).toEqual([
      ['robots', 'Crawling blocked', 'robots.txt', 'error'],
      ['http', 'Page answers with an error', 'HTTP 404', 'error'],
      ['indexing', 'Indexing blocked', 'noindex', 'error'],
      ['canonical', 'Canonical is another page', 'Elsewhere', 'warn'],
    ]);
    expect(step(bad, 'indexing').note).toBe('Asked for by the robots meta tag and X-Robots-Tag header');
    expect(passedSteps(indexPath(bad, READ, IDLE_SITEMAP_RUN))).toBe(0);
    expect(verdictSummary('indexable')).toMatch(/permit indexing/);
    expect(verdictSummary('not-indexable')).toMatch(/can prevent indexing/);
    expect(verdictSummary('canonicalised')).toMatch(/another canonical URL/);
    expect(verdictSummary('pending')).toMatch(/robots.txt/);
  });

  test('index-path-says-what-was-not-read', () => {
    // A page from the back/forward cache: its redirects and headers were never seen, so neither is "none".
    const restored = report({ http: http({ source: 'navigation', headersAvailable: false }), robots: null, canonical: { html: null, header: null, effective: null, elsewhere: false, self: false, unsure: false, conflict: false, headerDecided: false } });
    const unseen = { ...READ, xRobots: NONE, canonicalHeader: NONE };
    expect(steps(restored, IDLE_SITEMAP_RUN, unseen).slice(0, 4)).toEqual([
      ['robots', 'Crawling not checked', 'robots.txt', 'muted'],
      ['http', 'Page responds', 'HTTP 200', 'ok'],
      ['indexing', 'Indexing not fully known', 'No noindex read', 'muted'],
      ['canonical', 'Canonical not known', 'Not known', 'muted'],
    ]);
    expect(step(restored, 'http').note).toBe('Redirects not seen');
    expect(step(restored, 'indexing', unseen).note).toBe('No robots meta tag, but the X-Robots-Tag header was not seen');
    expect(step(report({ http: null }), 'http')).toMatchObject({ title: 'Response not known', tone: 'muted' });
    const pending = report({ verdict: 'pending', robots: robots({ outcome: 'pending', status: null, agents: [agent({ allowed: null, groupAgents: [] })] }) });
    expect(step(pending, 'robots')).toMatchObject({ title: 'Checking robots.txt', tone: 'muted' });
    const timedOut = report({ robots: robots({ outcome: 'timeout', status: null, agents: [agent({ allowed: null, groupAgents: [] })] }) });
    expect(step(timedOut, 'robots')).toMatchObject({ title: 'Crawling not known', note: 'Timed out. Crawlers assume everything is blocked', tone: 'warn' });
    expect(step(timedOut, 'sitemap', { ...READ, robotsTxt: NONE }).note).toMatch(/^robots.txt could not be read, so frost does not know which sitemaps it names/);
    const cut = report({ robots: robots({ truncated: true }) });
    expect(step(cut, 'sitemap', { ...READ, robotsTxt: PART }).note).toMatch(/no Sitemap line in the part read/);
    expect(step(cut, 'robots', { ...READ, robotsTxt: PART })).toMatchObject({ title: 'Crawling allowed in the part read', tone: 'muted' });
    // Sitemap lines frost cannot follow are not "no Sitemap line", and nothing it reads.
    const named = (...raws: string[]) => step(report({ robots: robots({ sitemaps: raws.map((raw, i) => ({ raw, url: raw.startsWith('http') ? raw : null, line: i + 1 })), sitemapTotal: raws.length }) }), 'sitemap').note;
    expect(named('ftp://example.com/a.xml')).toBe('robots.txt names a sitemap, but not at an address frost can read, so the check tries /sitemap.xml and follows sitemap indexes.');
    expect(named('ftp://example.com/a.xml', 'ftp://example.com/b.xml')).toBe('robots.txt names 2 sitemaps, none at an address frost can read, so the check tries /sitemap.xml and follows sitemap indexes.');
    expect(named('ftp://example.com/a.xml', 'https://example.com/b.xml')).toBe('robots.txt names 2 sitemaps, 1 of them not at an address frost can read. The check reads the rest and follows sitemap indexes.');
    expect(named('https://example.com/a.xml')).toBe('robots.txt names a sitemap. The check reads it and follows sitemap indexes.');
    // Another crawler's noindex says nothing of the header that was not seen, nor of a tag not read.
    const bing = report({ robotsMeta: [{ name: 'bingbot', content: 'noindex' }] });
    expect(step(bing, 'indexing', unseen)).toMatchObject({ title: 'Indexing not fully known', note: 'noindex for bingbot, but the X-Robots-Tag header was not seen', tone: 'warn' });
    expect(step(bing, 'indexing', { ...READ, robotsMeta: PART }).title).toBe('Indexing not fully known');
    expect(step(report(), 'indexing', { ...READ, robotsMeta: NONE })).toMatchObject({ title: 'Indexing not fully known', note: 'The robots meta tag was not read, but no X-Robots-Tag header', tone: 'muted' });
    // More values were sent than were kept, or one was cut: what they lack is not known, what they say is.
    const headerCut = { ...READ, xRobots: PART };
    expect(step(report(), 'indexing', headerCut)).toMatchObject({ title: 'Indexing not fully known', note: 'No robots meta tag, but the X-Robots-Tag header was read in part', tone: 'muted' });
    expect(step(report({ xRobotsTag: [{ agent: null, directives: ['noindex'], value: 'noindex' }] }), 'indexing', headerCut)).toMatchObject({ title: 'Indexing blocked', tone: 'error' });
    const metaCut = (content: string) => step(report({ robotsMeta: [{ name: 'robots', content, truncated: true }] }), 'indexing', { ...READ, robotsMeta: PART });
    expect(metaCut('noindex, foll')).toMatchObject({ title: 'Indexing blocked', tone: 'error' });
    // The last word may go on: one that decides counts, any other is not known.
    expect(metaCut('index, noindex')).toMatchObject({ title: 'Indexing blocked', tone: 'error' });
    expect(metaCut('index, noind')).toMatchObject({ title: 'Indexing not fully known', tone: 'muted' });
    expect(step(report(), 'indexing', { ...unseen, robotsMeta: NONE }).note).toBe('The robots meta tag was not read and the X-Robots-Tag header was not seen');
  });

  test('index-path-canonical-states', () => {
    const none = { html: null, header: null, effective: null, elsewhere: false, self: false, unsure: false, conflict: false, headerDecided: false };
    const at = (canonical: Partial<IndexabilityReport['canonical']>, read: Partial<PathReadings> = {}) => step(report({ canonical: { ...none, ...canonical } }), 'canonical', { ...READ, ...read });
    expect(at({})).toMatchObject({ value: 'None', tone: 'muted' });
    expect(at({}, { canonicalHeader: NONE })).toMatchObject({ title: 'Canonical not known', value: 'Not known', tone: 'muted' });
    expect(at({}, { canonicalHeader: PART }).value).toBe('Not known');
    expect(at({}, { canonical: NONE })).toMatchObject({ title: 'Canonical not read', value: 'Not read', tone: 'muted' });
    // `http://[` is no address: neither this page nor another.
    expect(at({ html: 'http://[', effective: 'http://[' })).toMatchObject({ title: 'Canonical is not an address', value: 'Not valid', tone: 'warn' });
    const long = 'https://a.example/'.padEnd(2_048, 'a');
    expect(at({ html: long, effective: long, unsure: true })).toMatchObject({ title: 'Canonical not known', tone: 'muted' });
    const self = { html: 'https://a.example/', effective: 'https://a.example/', self: true };
    expect(at(self)).toMatchObject({ value: 'Self', tone: 'ok' });
    // The same as this page's as far as the two were read.
    expect(at({ ...self, self: false, unsure: true })).toMatchObject({ title: 'Canonical not known', value: 'Read in part', tone: 'muted' });
    // The Link header could name another one.
    expect(at(self, { canonicalHeader: NONE })).toMatchObject({ value: 'Self', note: 'The canonical link points to this URL. The Link header was not read whole', tone: 'muted' });
  });

  test('languages-answer-keeps-the-count', () => {
    const answer = (total: number, reading: Reading, ...titles: string[]) =>
      languagesAnswer({ indexability: report({ hreflang: { entries: [], total, hasXDefault: false, hasSelf: false, selfUnsure: false, codesCut: false } }), findings: titles.map((title) => ({ ruleId: 'x', category: 'hreflang', severity: 'warning', title })) } as unknown as SeoAudit, reading);
    expect(answer(0, FULL)).toEqual({ text: 'None', status: null });
    expect(answer(0, PART)).toEqual({ text: 'None in the page, Link header not read whole', status: null });
    expect(answer(12, FULL)).toEqual({ text: '12', status: null });
    expect(answer(900, PART)).toEqual({ text: '900, read in part', status: null });
    expect(answer(12, FULL, 'Invalid hreflang code')).toEqual({ text: '12 · Invalid hreflang code', status: 'warning' });
  });

  test('index-path-names-whose-rule-it-is', () => {
    // As the audit's verdict: another crawler's block or noindex does not stop Googlebot.
    const others = report({ robots: robots({ agents: [agent(), agent({ agent: 'Bingbot', allowed: false }), agent({ agent: '*', allowed: false })] }), robotsMeta: [{ name: 'googlebot-news', content: 'noindex' }] });
    expect(step(others, 'robots')).toMatchObject({ title: 'Crawling allowed for Googlebot', note: 'robots.txt stops Bingbot and other crawlers', tone: 'warn' });
    expect(step(others, 'indexing')).toMatchObject({ title: 'Indexing allowed for Google', note: 'noindex for googlebot-news', tone: 'warn' });
  });

  test('index-path-reads-noindex-as-the-audit-does', () => {
    // Every name a header or tag may have, against the audit's own verdict and findings.
    const audit = (headers: readonly string[], metas: readonly string[] = []) => {
      const clean = cleanSnapshot();
      return runAudit({
        ...clean,
        metaRobots: metas.map((name) => ({ name, content: 'noindex' })) as never,
        metaRobotsTotal: metas.length,
        response: { ...clean.response!, headers: [...clean.response!.headers, ...headers.map((value) => ({ name: 'x-robots-tag' as const, value }))] },
      });
    };
    const says = (...args: Parameters<typeof audit>) => {
      const { indexability, findings } = audit(...args);
      const { title, value, note, tone } = step(indexability, 'indexing');
      expect(tone === 'error', `${args.join()}: blocked`).toBe(indexability.verdict === 'not-indexable');
      expect(tone === 'warn', `${args.join()}: another crawler`).toBe(findings.some(({ ruleId }) => /noindex-other-bot$/.test(ruleId)));
      return [title, value, note];
    };
    // In a header `robots` is a crawler's name, and not every crawler.
    expect(says(['robots: noindex'])).toEqual(['Indexing allowed', 'noindex for others', 'No robots meta tag, and the X-Robots-Tag header’s noindex is for a crawler named robots']);
    expect(says(['robots: noindex', 'otherbot: none'])[2]).toBe('No robots meta tag, and the X-Robots-Tag header’s noindex is for crawlers named robots and otherbot');
    expect(says(['noindex'])[0]).toBe('Indexing blocked');
    expect(says(['googlebot: noindex'])[0]).toBe('Indexing blocked');
    expect(says([], ['robots'])[0]).toBe('Indexing blocked');
    expect(says(['robots: noindex'], ['googlebot'])[2]).toBe('Asked for by the robots meta tag');
    for (const name of ['bingbot', 'googlebot-news']) {
      expect(says([`${name}: noindex`])).toEqual(['Indexing allowed for Google', 'noindex for others', `noindex for ${name}`]);
      expect(says([], [name])).toEqual(['Indexing allowed for Google', 'noindex for others', `noindex for ${name}`]);
    }
    expect(says(['robots: noindex', 'bingbot: noindex'])[2]).toBe('noindex for bingbot and robots');
    // Beside what was not read it is still said.
    const part = step(audit(['robots: noindex']).indexability, 'indexing', { ...READ, xRobots: PART });
    expect(part).toMatchObject({ title: 'Indexing not fully known', value: 'noindex for others', tone: 'muted' });
  });

  test('index-path-robots-refused-is-not-none', () => {
    const at = (outcome: RobotsReport['outcome'], status: number | null) => step(report({ robots: robots({ outcome, status, agents: [agent({ groupAgents: [] })] }) }), 'sitemap').note;
    // Crawlers may fetch the page; which sitemaps the file names is not known.
    for (const [outcome, status] of [['forbidden', 403], ['forbidden', 401], ['private-redirect', 302], ['too-many-redirects', 301], ['unavailable', 400], ['timeout', null]] as const) {
      expect(at(outcome, status), outcome).toBe('robots.txt could not be read, so frost does not know which sitemaps it names. The check tries /sitemap.xml and follows sitemap indexes.');
    }
    expect(step(report({ robots: robots({ outcome: 'forbidden', status: 403, agents: [agent({ groupAgents: [] })] }) }), 'robots')).toMatchObject({ title: 'Crawling allowed', tone: 'ok' });
    for (const status of [404, 410]) expect(at('unavailable', status)).toBe('No sitemap is declared, so the check tries /sitemap.xml and follows sitemap indexes.');
    // The crawlers' evidence keeps the two apart too.
    const refused = robots({ outcome: 'forbidden', status: 403 });
    expect(robotsRuleText(agent({ groupAgents: [] }), refused)).toBe('No robots.txt read: crawlers treat it as none, so everything may be crawled');
    expect(robotsGroupText(agent({ groupAgents: [] }), refused)).toBe('Groups not read');
  });

  test('index-path-google-asked-again', () => {
    const google = (asking: boolean, verdict: string | null = 'Passed') => indexPath(report(), READ, IDLE_SITEMAP_RUN, verdict, asking).at(-1)!;
    expect(google(false)).toMatchObject({ value: 'Passed', tone: 'ok' });
    expect(google(true)).toMatchObject({ value: 'Passed before', note: 'Google’s earlier answer. It is being asked again.', tone: 'muted' });
    expect(google(true, null)).toMatchObject({ value: 'Not known', tone: 'muted' });
  });

  test('index-path-sitemap-plan', () => {
    const many = (n: number, at = 'https://example.com/') => Array.from({ length: n }, (_, i) => `${at}${i}.xml`);
    const says = (raws: readonly string[], changes: Partial<RobotsReport> = {}) =>
      step(report({ robots: robots({ sitemaps: raws.map((raw, i) => ({ raw, url: raw.startsWith('ftp:') ? null : raw, line: i + 1 })), sitemapTotal: raws.length, ...changes }) }), 'sitemap', changes.truncated ? { ...READ, robotsTxt: PART } : READ).note.replace(' and follows sitemap indexes.', '');
    expect(says(many(10))).toBe('robots.txt names 10 sitemaps. The check reads them');
    expect(says(many(11))).toBe('robots.txt names 11 sitemaps. The check reads the first 10');
    expect(says(many(50), { sitemapTotal: 60 })).toBe('robots.txt names 60 sitemaps. The check reads the first 10');
    // One it passes over first: the ten it reads are not the first ten.
    expect(says(['ftp://example.com/a.xml', ...many(10)])).toBe('robots.txt names 11 sitemaps, 1 of them not at an address frost can read. The check reads the rest');
    expect(says(['ftp://example.com/a.xml', ...many(11)])).toBe('robots.txt names 12 sitemaps, 1 of them not at an address frost can read. The check reads 10 of them');
    // An address past the limit is one it cannot use either.
    const long = `https://example.com/${'a'.repeat(2_048)}`;
    expect(says([long])).toBe('robots.txt names a sitemap, but not at an address frost can read, so the check tries /sitemap.xml');
    // One address named twice is read once.
    expect(says(['https://example.com/a.xml', 'https://example.com/a.xml#top'])).toBe('robots.txt names 2 sitemaps. The check reads 1 of them, each address once,');
    // Of a robots.txt that was cut, and of a list longer than is kept, only what was read is known.
    expect(says(many(2), { truncated: true })).toBe('robots.txt names 2 sitemaps in the part read. The check reads them');
    expect(says(many(50, 'ftp://example.com/'), { sitemapTotal: 60 })).toBe('robots.txt names 60 sitemaps, none of the first 50 at an address frost can read, so the check tries /sitemap.xml');
  });

  test('index-path-sitemap-check', () => {
    const of = (run: Partial<SitemapRunState>) => steps(report(), { ...IDLE_SITEMAP_RUN, ...run })[4];
    expect(step(report(), 'sitemap').note).toBe('robots.txt has no Sitemap line, so the check tries /sitemap.xml and follows sitemap indexes.');
    expect(of({ status: 'running' })).toEqual(['sitemap', 'Listed in a sitemap', 'Checking…', 'muted']);
    expect(of({ status: 'done', listed: true })).toEqual(['sitemap', 'Listed in a sitemap', 'Page is listed', 'ok']);
    expect(of({ status: 'done', listed: false })).toEqual(['sitemap', 'Not in a sitemap', 'Page is not listed', 'warn']);
    expect(of({ status: 'failed' })![2]).toBe('The check could not run');
    expect(of({ status: 'cancelled' })![2]).toBe('Not checked');
    expect(of({ status: 'done', listed: null, complete: false })).toEqual(['sitemap', 'Listed in a sitemap', 'Couldn’t check every sitemap', 'muted']);
  });
});
