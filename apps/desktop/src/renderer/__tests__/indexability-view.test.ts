// Spec: specs/seo-indexability.spec.ts (RESPONSE_SOURCES, ROBOTS_OUTCOME_LABELS, INDEXABILITY_VERDICTS)
// Acceptance: specs/seo-indexability.feature.md (Renderer helpers)
import { describe, expect, test } from 'vitest';
import type { HreflangEntry, HttpReport, IndexabilityReport, RobotsAgentVerdict, RobotsReport } from '@app/seo-core';
import { formatBytes, hreflangFlags, robotsFetchText, robotsGroupText, robotsRuleText, robotsVerdictLabel, sourceNote, statusText, statusTone, verdictSignals, verdictSummary } from '../indexability-view';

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
    expect(robotsRuleText(agent({ groupAgents: [] }), robots({ outcome: 'unavailable' }))).toMatch(/No robots.txt/);
    expect(robotsRuleText(agent({ allowed: null, groupAgents: [] }), robots({ outcome: 'timeout' }))).toMatch(/could not be read/);
    expect(robotsGroupText(agent())).toBe('User-agent: * (fallback)');
    expect(robotsGroupText(agent({ groupAgents: ['a', 'b', 'c', 'd', 'e'], fallback: false }))).toBe('User-agent: a, b, c, +2');
    expect(robotsGroupText(agent({ groupAgents: [] }))).toBe('No group');
    expect(robotsFetchText(robots({ redirects: 1 }))).toBe('Fetched · 200 · 1.3 kB · 1 redirect');
    expect(robotsFetchText(robots({ bytes: 512_000, truncated: true }))).toBe('Fetched · 200 · 512.0 kB (cut at the limit)');
    expect(robotsFetchText(robots({ outcome: 'forbidden', status: 403 }))).toBe('Access denied (no restrictions) · 403');
    expect(robotsFetchText(robots({ outcome: 'private-redirect', status: 302 }))).toBe('Unavailable (redirect to a private address) · 302');
    expect(robotsFetchText(robots({ outcome: 'pending', status: null }))).toBe('Fetching robots.txt…');
    expect(robotsRuleText(agent({ allowed: null, groupAgents: [] }), robots({ outcome: 'pending' }))).toBe('Waiting for robots.txt');
    expect(robotsRuleText(agent({ groupAgents: [] }), robots({ outcome: 'too-many-redirects' }))).toMatch(/No robots.txt/);
    expect(robotsVerdictLabel({ allowed: null }, 'pending')).toEqual({ label: 'Checking…', tone: 'muted' });
    expect(robotsFetchText(robots({ outcome: 'unavailable', status: 404 }))).toBe('Not found (no restrictions) · 404');
    expect(robotsFetchText(robots({ outcome: 'timeout', status: null }))).toBe('Timed out');
  });

  test('hreflang-flag-labels', () => {
    const entry = (changes: Partial<HreflangEntry>): HreflangEntry => ({ value: 'en', href: 'https://a.example/', resolved: 'https://a.example/', source: 'html', valid: true, self: false, relative: false, duplicate: false, ...changes });
    expect(hreflangFlags(entry({}))).toEqual([]);
    expect(hreflangFlags(entry({ valid: false, duplicate: true, relative: true, self: true, source: 'header' })).map((flag) => flag.flag)).toEqual(['invalid', 'duplicate', 'relative', 'self', 'header']);
  });

  test('verdict-signals', () => {
    const report = (changes: Partial<IndexabilityReport> = {}): IndexabilityReport => ({
      verdict: 'indexable',
      reasons: [],
      http: http(),
      robotsMeta: [],
      xRobotsTag: [],
      canonical: { html: 'https://a.example/', header: null, effective: 'https://a.example/', elsewhere: false, unsure: false, conflict: false, headerDecided: true },
      robots: robots(),
      hreflang: { entries: [], total: 0, hasXDefault: false, hasSelf: false, selfUnsure: false, codesCut: false },
      ...changes,
    });
    const values = (r: IndexabilityReport) => verdictSignals(r).map((signal) => [signal.id, signal.value, signal.tone]);
    expect(values(report())).toEqual([
      ['http', '200', 'ok'],
      ['meta', 'None', 'ok'],
      ['header', 'None', 'ok'],
      ['robots', 'Allowed', 'ok'],
      ['canonical', 'Self', 'ok'],
    ]);
    const bad = report({
      http: http({ status: 404 }),
      robotsMeta: [{ name: 'googlebot', content: 'noindex, nofollow' }],
      xRobotsTag: [{ agent: null, directives: ['none'], value: 'none' }],
      robots: robots({ agents: [agent({ allowed: false })] }),
      canonical: { html: 'https://a.example/x', header: null, effective: 'https://a.example/x', elsewhere: true, unsure: false, conflict: false, headerDecided: true },
    });
    expect(values(bad)).toEqual([
      ['http', '404', 'error'],
      ['meta', 'noindex', 'error'],
      ['header', 'noindex', 'error'],
      ['robots', 'Blocked', 'error'],
      ['canonical', 'Elsewhere', 'warn'],
    ]);
    const unknown = report({ http: http({ source: 'navigation', headersAvailable: false }), robots: null, canonical: { html: null, header: null, effective: null, elsewhere: false, unsure: false, conflict: false, headerDecided: false } });
    expect(values(unknown).slice(2)).toEqual([
      ['header', 'Unknown', 'muted'],
      ['robots', 'Not checked', 'muted'],
      // The Link header may name one.
      ['canonical', 'None in HTML', 'muted'],
    ]);
    expect(values(report({ canonical: { html: null, header: null, effective: null, elsewhere: false, unsure: false, conflict: false, headerDecided: true } }))[4]).toEqual(['canonical', 'None', 'muted']);
    // An address that was cut, the same as far as it was read: neither this page nor another.
    expect(values(report({ canonical: { ...report().canonical, unsure: true } }))[4]).toEqual(['canonical', 'Partial', 'muted']);
    // More values were sent than were kept: what they lack is not known, what they say is.
    const cut = http({ headersCut: ['x-robots-tag'] });
    expect(values(report({ http: cut }))[2]).toEqual(['header', 'Partial', 'muted']);
    expect(values(report({ http: cut, xRobotsTag: [{ agent: null, directives: ['noindex'], value: 'noindex' }] }))[2]).toEqual(['header', 'noindex', 'error']);
    expect(values(report({ http: null }))[0]).toEqual(['http', 'Not seen', 'muted']);
    expect(verdictSummary('indexable')).toMatch(/permit indexing/);
    expect(verdictSummary('not-indexable')).toMatch(/can prevent indexing/);
    expect(verdictSummary('canonicalised')).toMatch(/another canonical URL/);
    expect(verdictSummary('pending')).toMatch(/robots.txt/);
    const pendingRobots = report({ verdict: 'pending', robots: robots({ outcome: 'pending', status: null, agents: [agent({ allowed: null, groupAgents: [] })] }) });
    expect(values(pendingRobots)[3]).toEqual(['robots', 'Checking…', 'muted']);
  });
});
