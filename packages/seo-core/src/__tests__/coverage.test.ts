// Acceptance: specs/seo-rules.feature.md (What was read)
import { describe, expect, test } from 'vitest';
import { SEO_CATEGORIES, SEO_RULE_SPECS, type SeoRuleId } from '@app/specs/seo-rules.spec';
import { accessibilityReading, aiReadinessOf, auditCoverage, RULES, runAudit, type SeoAudit } from '../index';
import { RULE_READS } from '../coverage';
import { collectedSnapshot, BUSY_PAGE, COVERAGE_CASES, NOT_A_GAP } from './coverage-cases';
import { jsonLd, okResponse } from './fixtures';

const notWhole = (audit: SeoAudit) => SEO_CATEGORIES.filter((category) => auditCoverage(audit).areas[category].read !== 'full');

/** Every field path of `value` (`list[]` for a list's entries). */
function fieldsOf(value: unknown, path = '', out = new Set<string>()): Set<string> {
  if (path !== '') out.add(path);
  if (Array.isArray(value)) for (const entry of value) fieldsOf(entry, `${path}[]`, out);
  else if (typeof value === 'object' && value !== null) for (const [key, entry] of Object.entries(value)) fieldsOf(entry, path === '' ? key : `${path}.${key}`, out);
  return out;
}

describe('what was read', () => {
  test('coverage-full-when-everything-was-read', () => {
    const audit = runAudit(collectedSnapshot());
    expect(audit.findings).toEqual([]);
    expect(notWhole(audit)).toEqual([]);
    expect(Object.values(auditCoverage(audit).inputs).every((reading) => reading.read === 'full' && reading.why === null)).toBe(true);
    expect(audit.passed).toBe(SEO_RULE_SPECS.length);
  });

  test.each(COVERAGE_CASES.map((entry) => [`${entry.fields[0]} (${entry.what})`, entry] as const))('coverage-each-field-on-its-own: %s', (_name, { change, areas }) => {
    const audit = runAudit(collectedSnapshot(change));
    expect(notWhole(audit)).toEqual(SEO_CATEGORIES.filter((category) => areas.includes(category)));
    const coverage = auditCoverage(audit);
    for (const category of areas) expect(coverage.areas[category].why, category).toMatch(/\S/);

    // No rule that read a part counts as passed, and each that is not counted has a reason.
    const failed = new Set(audit.findings.map((finding) => finding.ruleId));
    const unread = RULES.filter((rule) => RULE_READS[rule.id].some((input) => coverage.inputs[input].read !== 'full')).map((rule) => rule.id);
    // (Part of the served page is read by the comparison's verdict alone.)
    if (coverage.inputs.compared.read === 'full' || areas.length > 1) expect(unread.length).toBeGreaterThan(0);
    expect(audit.passed).toBe(RULES.filter((rule) => !failed.has(rule.id) && !unread.includes(rule.id)).length);
    // Nothing is said to be missing that was not looked for everywhere. (An empty JSON-LD array and a rejected fetch are findings of their own.)
    const absent = audit.findings.filter((finding) => /-(missing|no-x-default|missing-self|no-sitemap|none|thin)$/.test(finding.ruleId));
    expect(absent.map((finding) => finding.ruleId)).toEqual([]);

    // AI readiness: a check of an area not read in full does not pass, and its score counts what its marks show.
    const { checks, score } = aiReadinessOf(audit, null);
    const status = (id: string) => checks.find((check) => check.id === id)!.status;
    if (areas.some((area) => area === 'indexability' || area === 'indexing') || coverage.inputs.canonical.read !== 'full') expect(status('search-indexable')).toBe('not-checked');
    else expect(status('search-indexable')).toBe('pass');
    // (400 served JSON-LD blocks and one rendered is a difference, read in full or not.)
    const report = audit.javascript;
    const differs = 'verdict' in report && report.verdict === 'partly';
    expect(status('served-content')).toBe(!areas.includes('javascript') ? 'pass' : differs ? 'warn' : 'not-checked');
    if (coverage.inputs.robotsTxt.read !== 'full') expect(status('ai-search-crawlers')).toBe('not-checked');
    expect(score.checked).toBe(checks.filter((check) => check.weight > 0 && check.status !== 'not-checked').length);
    expect(score.score === null).toBe(score.checked < 3);
  });

  test('coverage-knows-every-field-that-says-so', () => {
    const suspicious = /(partial|truncated|cut|total|analysed|available|unavailable|unknown|known|pending|hidden|full|itemised|notItemised|low|limit|incomplete|complete|passed|unread|unsure|undecided|truncatedFields)$/i;
    const fields = new Set<string>();
    for (const change of [{}, BUSY_PAGE, ...COVERAGE_CASES.map((entry) => entry.change)]) for (const field of fieldsOf(runAudit(collectedSnapshot(change)))) fields.add(field);
    const listed = new Set([...COVERAGE_CASES.flatMap((entry) => entry.fields), ...Object.keys(NOT_A_GAP)]);
    // A new field of this kind has to be given its areas, or a reason why it leaves none unread.
    expect([...fields].filter((field) => suspicious.test(field) && !listed.has(field)).sort()).toEqual([]);
    // And the table names only fields there are.
    expect([...listed].filter((field) => !fields.has(field))).toEqual([]);
  });

  test('coverage-why-in-the-most-telling-words', () => {
    const why = (change: Parameters<typeof collectedSnapshot>[0]) => {
      const { areas } = auditCoverage(runAudit(collectedSnapshot(change)));
      return Object.fromEntries(SEO_CATEGORIES.filter((id) => areas[id].read !== 'full').map((id) => [id, areas[id].why]));
    };
    expect(why({ response: null, robots: null, performance: null, served: null, accessibility: null })).toEqual({
      hreflang: 'Headers not read', indexability: 'robots.txt not read', performance: 'Not measured', security: 'Headers not read', accessibility: 'Not run', javascript: 'Not available',
    });
    expect(why({ served: { status: 'pending' } as never })).toEqual({ javascript: 'Checking…' });
    expect(why({ partial: true, titles: [], titleTotal: 1, canonicals: [], canonicalTotal: 1, links: [], linkTotal: 1, images: [], imageTotal: 1, headingsTruncated: true, blockingScripts: { total: 0, urls: [], truncated: true } })).toMatchObject({ title: 'Not read', canonical: 'Not read', links: 'Not read', images: 'Not read', indexability: 'Partial', headings: 'Partial', performance: 'Partial' });
    expect((['idle', 'running', 'scoring', 'timed-out', 'failed', 'invalid'] as const).map((kind) => accessibilityReading({ kind }).why)).toEqual(['Not run', 'Checking…', 'Checking…', 'Incomplete', 'Incomplete', 'Incomplete']);
  });

  // A total of zero counts the whole page: nothing there is an answer, however little time was left.
  test('coverage-none-on-the-page-is-an-answer', () => {
    const audit = runAudit(collectedSnapshot({ partial: true, images: [], imageTotal: 0, links: [], linkTotal: 0, headings: [], headingTotal: 0, metaRobots: [], metaRobotsTotal: 0, canonicals: [], canonicalTotal: 0 }));
    const { inputs } = auditCoverage(audit);
    expect((['images', 'links', 'headings', 'robotsMeta', 'canonical'] as const).map((input) => inputs[input].read)).toEqual(['full', 'full', 'full', 'full', 'full']);
    expect(audit.findings.map((finding) => finding.ruleId)).toEqual(expect.arrayContaining(['h1-missing', 'canonical-missing']));
  });

  test('coverage-keeps-what-was-found', () => {
    const found = (change: Parameters<typeof collectedSnapshot>[0]): SeoRuleId[] => runAudit(collectedSnapshot(change)).findings.map((finding) => finding.ruleId);
    expect(found({ partial: true, headings: [{ level: 1, text: '' }], headingTotal: 9 })).toEqual(['h1-empty']);
    // Two hreflang links out of many, neither this page nor x-default: only the whole list could say so.
    const other = { hreflang: 'de', href: 'https://example.com/de', resolved: 'https://example.com/de' };
    expect(found({ hreflang: [other], hreflangTotal: 1 })).toEqual(expect.arrayContaining(['hreflang-missing-self', 'hreflang-no-x-default']));
    expect(found({ hreflang: [other], hreflangTotal: 301 })).toEqual([]);
    expect(found({ hreflang: [other], hreflangTotal: 1, response: okResponse({ headers: [...okResponse().headers, { name: 'link', value: '</a>; rel=alternate', truncated: true }] }) })).toEqual([]);
    // Text of which nothing was read before the limit is not empty text.
    const heading = { level: 1, text: '', truncated: true } as const;
    const link = { href: 'https://example.com/', scheme: 'https:', rel: '', text: '', kind: 'internal', target: null, textTruncated: true } as const;
    const empty = found({ headings: [heading], headingTotal: 1, links: [link], linkTotal: 1 });
    for (const id of ['h1-missing', 'h1-empty', 'links-empty-anchor']) expect(empty).not.toContain(id);
    expect(found({ headings: [{ level: 1, text: '' }], headingTotal: 1, links: [{ ...link, textTruncated: undefined }], linkTotal: 1 })).toEqual(expect.arrayContaining(['h1-empty', 'links-empty-anchor']));
    const { inputs } = auditCoverage(runAudit(collectedSnapshot({ headings: [heading], headingTotal: 1, links: [link], linkTotal: 1 })));
    expect([inputs.headingText.read, inputs.linkText.read]).toEqual(['part', 'part']);
    // A robots meta cut in the middle of a word: what stands before that is known.
    expect(found({ metaRobots: [{ name: 'robots', content: 'nofollow, noinde', truncated: true }], metaRobotsTotal: 1 }).filter((id) => id.startsWith('robots-'))).toEqual(['robots-nofollow']);
    // Nor is it listed as an empty one among the others.
    const samples = (id: SeoRuleId) => runAudit(collectedSnapshot({ headings: [{ level: 1, text: '' }, heading, { level: 4, text: '', truncated: true }, { level: 1, text: 'Tea' }, { level: 3, text: '' }], headingTotal: 5 })).findings.find((finding) => finding.ruleId === id)!.details.samples;
    expect(samples('h1-multiple')).toEqual(['(empty)', '(text not read)', 'Tea']);
    expect(samples('heading-level-skipped')).toEqual(['H1 → H4: (text not read)', 'H1 → H3: (empty)']);
    // Every meta description read, and every one empty.
    expect(found({ metaDescriptions: [{ text: '', length: 0 }], metaDescriptionTotal: 1, partial: true })).toEqual(['meta-description-missing']);
    // An item read in part may have what it seems to lack; one read to its end does not, however many others there are.
    const product = { types: ['https://schema.org/Product'], id: null, vocab: null, properties: [] };
    expect(found({ microdata: [product], microdataTotal: 1 })).toContain('schema-required-missing');
    expect(found({ microdata: [product], microdataTotal: 700 })).toContain('schema-required-missing');
    expect(found({ microdata: [{ ...product, truncated: true }], microdataTotal: 700 })).not.toContain('schema-required-missing');
    expect(found({ partial: true, jsonLd: [jsonLd({ '@context': 'https://schema.org', '@type': 'Product' })] })).toContain('schema-required-missing');
  });
});
