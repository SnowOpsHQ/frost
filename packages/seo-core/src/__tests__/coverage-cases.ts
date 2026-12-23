import type { SeoCategory } from '@app/specs/seo-rules.spec';
import type { PageSnapshot } from '../types';
import { cleanSecurity, cleanSnapshot, header, item, jsonLd, okResponse, okRobots, PAGE_URL, servedOf } from './fixtures';
import { measurement, resource, withVitals } from './performance-fixtures';

// The table behind `coverage.test.ts` and the renderer's `coverage-surfaces.test.ts` (acceptance
// `seo-rules.feature.md`, What was read): every field of the audit that says something was cut,
// capped, timed out, unavailable or pending, with a page on which only that happened and the check
// areas it leaves not read in full.

/** The clean page with everything collected, and every list with something in it: every rule passes, and every area was read in full. */
export function collectedSnapshot(changes: Partial<PageSnapshot> = {}): PageSnapshot {
  const url = changes.url ?? PAGE_URL;
  const rendered: PageSnapshot = {
    ...cleanSnapshot(),
    url,
    metaRobotsTotal: 1,
    hreflang: [
      { hreflang: 'en', href: url, resolved: url },
      { hreflang: 'x-default', href: url, resolved: url },
    ],
    hreflangTotal: 2,
  };
  return {
    ...rendered,
    performance: withVitals({ inp: 80 }),
    blockingScripts: { total: 0, urls: [] },
    accessibility: { url: rendered.url, axeVersion: '4.14.0', ranAt: 1, durationMs: 420, violations: [], violationTotal: 0, passes: 40, incomplete: 0, inapplicable: 30, partial: false },
    served: { status: 'ready', fetch: { url: rendered.url, finalUrl: rendered.url, status: 200, redirects: 0, bytes: 12_000, truncated: false, contentType: 'text/html', userAgent: null, durationMs: 40 }, snapshot: servedOf(rendered) },
    checks: { links: { checked: 3, broken: [], internalRedirects: [] }, sitemaps: { files: 1, urlCount: 10, listed: true, errors: [] }, hreflang: { checked: 0, noReturn: [] } },
    ...changes,
  };
}

/** A node nested `levels` deep. */
const deep = (levels: number): object => (levels === 0 ? { '@type': 'Thing', name: 'Tea' } : { '@type': 'Thing', name: 'Tea', subjectOf: deep(levels - 1) });
/** The clean response with `name`'s value cut by main. */
const cutHeader = (name: Parameters<typeof header>[0], value: string): Partial<PageSnapshot> => ({
  response: okResponse({ headers: [...okResponse().headers.filter((entry) => entry.name !== name), { ...header(name, value), truncated: true }] }),
});
const speed = (changes: Parameters<typeof measurement>[0], vitals: Parameters<typeof withVitals>[0] = {}): Partial<PageSnapshot> => ({ performance: withVitals({ inp: 80, ...vitals }, changes) });
const checked = (changes: object): Partial<PageSnapshot> => ({ accessibility: { ...(collectedSnapshot().accessibility as object), ...changes } as PageSnapshot['accessibility'] });
const served = (snapshot: Parameters<typeof servedOf>[1], fetch: object = {}): Partial<PageSnapshot> => {
  const base = collectedSnapshot();
  const context = base.served as Extract<NonNullable<PageSnapshot['served']>, { status: 'ready' }>;
  return { served: { ...context, fetch: { ...context.fetch, ...fetch }, snapshot: servedOf(base, snapshot) } };
};
/** A product whose offers all are one offer, whose prices all are one price: every pair is a step. */
const LABYRINTH = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'Product', name: 'Tea', description: 'Loose leaf tea', brand: 'Leaf', sku: 'T1', image: 'https://example.com/tea.png', offers: Array.from({ length: 900 }, () => ({ '@id': '#offer' })) },
    { '@type': 'Offer', '@id': '#offer', url: 'https://example.com/tea', priceSpecification: Array.from({ length: 900 }, () => ({ '@id': '#price' })) },
    { '@type': 'UnitPriceSpecification', '@id': '#price', price: 3, priceCurrency: 'EUR' },
  ],
};
const longHeadings: Partial<PageSnapshot> = (() => {
  const headings = Array.from({ length: 300 }, (_, i) => ({ level: i === 0 ? 1 : 2, text: `Heading ${i + 1}` }));
  return { headings, headingTotal: 900, ...served({ headings, headingTotal: 900 }) };
})();
/** The clean page's links, the first of them so. */
const links = (change: Partial<PageSnapshot['links'][number]>): Partial<PageSnapshot> => ({ links: cleanSnapshot().links.map((link, i) => (i === 0 ? { ...link, ...change } : link)) });
/** JSON-LD the server sent as it is. */
const servedJsonLd = (...blocks: PageSnapshot['jsonLd']): Partial<PageSnapshot> => ({ jsonLd: blocks, jsonLdTotal: blocks.length, ...served({ jsonLd: blocks, jsonLdTotal: blocks.length }) });

export interface CoverageCase {
  /** The audit's fields that say it, as `path` patterns (`coverage.test.ts`, `fieldsOf`). */
  readonly fields: readonly string[];
  readonly what: string;
  readonly change: Partial<PageSnapshot>;
  /** The areas not read in full because of it. */
  readonly areas: readonly SeoCategory[];
}

export const COVERAGE_CASES: readonly CoverageCase[] = [
  // The page's HTML.
  // (`page.partial` says only that the time ran out somewhere: `NOT_A_GAP`. What was not read then says so itself.)
  { fields: ['page.headingsTruncated'], what: 'headings not all looked at', change: { partial: true, headingsTruncated: true }, areas: ['headings'] },
  { fields: ['page.headings[].truncated'], what: 'an H1 of which nothing was read', change: { headings: [{ level: 1, text: '', truncated: true }, { level: 2, text: 'More' }], headingTotal: 2, ...served({ headings: [{ level: 1, text: 'SEO basics' }, { level: 2, text: 'More' }], headingTotal: 2 }) }, areas: ['headings', 'javascript'] },
  { fields: ['page.truncatedFields'], what: 'the page address cut', change: { truncatedFields: ['url'] }, areas: ['indexability', 'url'] },
  { fields: ['page.truncatedFields'], what: 'og:url cut', change: { truncatedFields: ['ogUrl'] }, areas: ['canonical', 'javascript'] },
  { fields: ['page.truncatedFields'], what: 'title elements not all looked at', change: { truncatedFields: ['titles'] }, areas: ['title', 'javascript'] },
  { fields: ['page.canonicalTruncated', 'indexability.canonical.unsure', 'indexability.hreflang.selfUnsure'], what: 'the canonical address cut', change: { canonicals: [{ href: PAGE_URL, resolved: PAGE_URL, truncated: true }] }, areas: ['canonical', 'indexability', 'javascript'] },
  { fields: ['page.title.truncated'], what: 'a title not read to its end', change: { titles: [{ ...cleanSnapshot().titles[0]!, truncated: true }] }, areas: ['title', 'javascript'] },
  { fields: ['page.description.truncated'], what: 'a meta description cut', change: { metaDescriptions: [{ ...cleanSnapshot().metaDescriptions[0]!, truncated: true }] }, areas: ['meta-description', 'javascript'] },
  { fields: ['page.linkList[].textTruncated'], what: 'a link whose text was not read', change: links({ text: '', textTruncated: true }), areas: ['links'] },
  { fields: ['page.linkList[].relTruncated'], what: 'a link whose rel was cut', change: links({ relTruncated: true }), areas: ['links'] },
  { fields: ['page.linkList[].hrefTruncated', 'javascript.partial'], what: 'a link whose address was cut', change: links({ hrefTruncated: true }), areas: ['javascript'] },
  { fields: ['page.imageList[].unread'], what: 'an image whose size could not be told', change: { images: cleanSnapshot().images.map((image) => ({ ...image, unread: ['cssSized' as const] })) }, areas: ['images'] },
  { fields: ['page.blockingScriptsTruncated'], what: 'scripts not all looked at', change: { blockingScripts: { total: 0, urls: [], truncated: true } }, areas: ['performance'] },
  { fields: ['page.titleTotal'], what: 'a title not read', change: { partial: true, titles: [], titleTotal: 1 }, areas: ['title', 'javascript'] },
  { fields: ['page.descriptionTotal'], what: 'a meta description not read', change: { partial: true, metaDescriptions: [], metaDescriptionTotal: 1 }, areas: ['meta-description', 'javascript'] },
  { fields: ['page.canonicalTotal'], what: 'a canonical not read', change: { partial: true, canonicals: [], canonicalTotal: 1 }, areas: ['canonical', 'indexability', 'javascript'] },
  { fields: ['page.robotsTotal'], what: 'robots metas not read', change: { partial: true, metaRobots: [], metaRobotsTotal: 2 }, areas: ['indexing', 'javascript'] },
  { fields: ['page.robotsTotal'], what: 'more robots metas than are kept', change: { metaRobotsTotal: 9 }, areas: ['indexing', 'javascript'] },
  { fields: ['indexability.robotsMeta[].truncated'], what: 'a robots meta cut', change: { metaRobots: [{ name: 'robots', content: 'index, fo', truncated: true }] }, areas: ['indexing', 'javascript'] },
  { fields: ['page.headingTotal'], what: 'more headings than are kept', change: longHeadings, areas: ['headings', 'javascript'] },
  { fields: ['page.headingTotal'], what: 'headings, none of them read', change: { partial: true, headingsTruncated: true, headings: [], headingTotal: 5 }, areas: ['headings', 'javascript'] },
  { fields: ['page.textTruncated'], what: 'text over the scan limit', change: { textTruncated: true }, areas: ['content', 'javascript'] },
  { fields: ['page.textTruncated'], what: 'text not counted at all', change: { textTruncated: true, wordCount: 0 }, areas: ['content', 'javascript'] },
  { fields: ['page.links.total', 'page.links.analysed', 'javascript.partial'], what: 'more links than are kept', change: { linkTotal: 4_000 }, areas: ['links', 'javascript'] },
  { fields: ['page.images.total', 'page.images.analysed'], what: 'more images than are kept', change: { imageTotal: 900 }, areas: ['images'] },
  { fields: ['indexability.hreflang.codesCut'], what: 'an hreflang code cut', change: { hreflang: [{ hreflang: 'en', href: PAGE_URL, resolved: PAGE_URL }, { hreflang: 'x-default', href: PAGE_URL, resolved: PAGE_URL, hreflangTruncated: true }] }, areas: ['hreflang', 'javascript'] },
  { fields: ['indexability.hreflang.total'], what: 'more hreflang links than are kept', change: { hreflangTotal: 301 }, areas: ['hreflang', 'javascript'] },
  // Structured data.
  { fields: ['schema.blockTotal'], what: 'more JSON-LD blocks than are kept', change: { jsonLdTotal: 60, ...served({ jsonLdTotal: 60 }) }, areas: ['schema', 'javascript'] },
  { fields: ['schema.blocks[].status', 'schema.blocks[].length'], what: 'a JSON-LD block cut at its limit', change: servedJsonLd({ ...cleanSnapshot().jsonLd[0]!, length: 900_000 }), areas: ['schema', 'javascript'] },
  { fields: ['schema.blocks[].overLimit'], what: 'a JSON-LD block read in part', change: servedJsonLd(cleanSnapshot().jsonLd[0]!, jsonLd({ '@context': 'https://schema.org', '@type': 'Thing', name: 'Tea', subjectOf: deep(40) })), areas: ['schema'] },
  { fields: ['schema.markup.microdata.total', 'schema.markup.microdata.read'], what: 'more microdata than is kept', change: { microdata: [item(['https://schema.org/Thing'], [{ name: 'name', value: 'Tea' }])], microdataTotal: 700 }, areas: ['schema'] },
  { fields: ['schema.markup.rdfa.total', 'schema.markup.rdfa.read'], what: 'more RDFa than is kept', change: { rdfa: [item(['Thing'], [{ name: 'name', value: 'Tea' }], { vocab: 'https://schema.org/' })], rdfaTotal: 700 }, areas: ['schema'] },
  { fields: ['schema.partial'], what: 'the structured data checks stopped at their step limit', change: servedJsonLd(jsonLd(LABYRINTH)), areas: ['schema'] },
  // The response and robots.txt.
  { fields: ['indexability.http'], what: 'no response recorded', change: { response: null }, areas: ['indexability', 'hreflang', 'security'] },
  { fields: ['indexability.http.status'], what: 'a response with no status', change: { response: okResponse({ status: null }) }, areas: ['indexability'] },
  { fields: ['indexability.http.headersAvailable', 'compliance.security.headersKnown'], what: 'a response with no headers', change: { response: okResponse({ source: 'navigation', headersAvailable: false, headers: [] }) }, areas: ['indexability', 'hreflang', 'security'] },
  ...(
    [
      ['x-robots-tag', 'indexability'],
      ['link', 'indexability', 'hreflang'],
      ['content-security-policy', 'security'],
      ['referrer-policy', 'security'],
    ] as const
  ).map(([name, ...areas]): CoverageCase => ({ fields: ['indexability.http.headersCut', ...(areas[0] === 'security' ? ['compliance.security.headersCut'] : [])], what: `a value of ${name} left out`, change: { response: okResponse({ headersDropped: [name] }) }, areas })),
  // (Browsers go by the first HSTS and nosniff value, and one X-Frame-Options that blocks, or a frame-ancestors, is enough: with that one read, others do not matter.)
  ...(['strict-transport-security', 'x-content-type-options', 'x-frame-options'] as const).map((name): CoverageCase => ({ fields: ['compliance.security.headersCut', 'compliance.security.undecided'], what: `every value of ${name} left out`, change: { response: okResponse({ headers: okResponse().headers.flatMap((entry) => (entry.name === name ? [] : [entry.name === 'content-security-policy' ? { ...entry, value: "default-src 'self'" } : entry])), headersDropped: [name] }) }, areas: ['security'] })),
  { fields: ['indexability.http.headers[].truncated'], what: 'an X-Robots-Tag cut', change: cutHeader('x-robots-tag', 'max-snippet:20'), areas: ['indexability'] },
  { fields: ['indexability.http.headers[].truncated'], what: 'a Link header cut', change: cutHeader('link', '</a.css>; rel=preload'), areas: ['indexability', 'hreflang'] },
  { fields: ['indexability.http.headers[].truncated'], what: 'a security header cut', change: cutHeader('referrer-policy', 'strict-origin'), areas: ['security'] },
  { fields: ['indexability.robots'], what: 'robots.txt not fetched', change: { robots: null }, areas: ['indexability'] },
  { fields: ['indexability.robots.outcome', 'indexability.verdict'], what: 'robots.txt still being fetched', change: { robots: okRobots(undefined, { outcome: 'pending', body: new Uint8Array() }) }, areas: ['indexability'] },
  { fields: ['indexability.robots.outcome'], what: 'robots.txt timed out', change: { robots: okRobots(undefined, { outcome: 'timeout', status: null, body: new Uint8Array() }) }, areas: ['indexability'] },
  { fields: ['indexability.robots.truncated'], what: 'robots.txt over its limit', change: { robots: okRobots(undefined, { truncated: true }) }, areas: ['indexability'] },
  // Security.
  { fields: ['compliance.security.cspCut', 'compliance.security.mixed.upgradeUnknown'], what: 'a CSP header cut', change: cutHeader('content-security-policy', "script-src 'self'"), areas: ['security'] },
  { fields: ['compliance.security.cspCut'], what: 'more meta policies than are kept', change: { security: cleanSecurity({ metaCspCut: true }) }, areas: ['security'] },
  { fields: ['compliance.security.referrerCut'], what: 'more meta tags than are looked at', change: { security: cleanSecurity({ metaReferrerCut: true }) }, areas: ['security'] },
  { fields: ['compliance.security.mixed.truncated'], what: 'the resource scan stopped early', change: { security: cleanSecurity({ resourcesTruncated: true }) }, areas: ['security'] },
  { fields: ['compliance.security.mixed.total'], what: 'more http resources than are kept', change: { security: cleanSecurity({ insecureResourceTotal: 3 }) }, areas: ['security'] },
  // Page speed.
  { fields: ['performance'], what: 'no measurement', change: { performance: null }, areas: ['performance'] },
  { fields: ['performance.paintUnavailable', 'performance.vitals[].value'], what: 'paint times unavailable', change: speed({ paintUnavailable: true }, { lcp: null, cls: null, fcp: null }), areas: ['performance'] },
  { fields: ['performance.loadedHidden'], what: 'loaded in the background', change: speed({ loadedHidden: true }, { lcp: null, cls: null, fcp: null }), areas: ['performance'] },
  ...(['lcp', 'cls', 'fcp', 'ttfb'] as const).map((metric): CoverageCase => ({ fields: ['performance.vitals[].value'], what: `no ${metric.toUpperCase()}`, change: speed({}, { [metric]: null }), areas: ['performance'] })),
  { fields: ['performance.bufferFull'], what: 'the timing buffer was full', change: speed({ bufferFull: true }), areas: ['performance'] },
  { fields: ['performance.requests.notItemised', 'performance.requests.itemised', 'performance.requests.total'], what: 'more requests than are itemised', change: speed({ resourceTotal: 40 }), areas: ['performance'] },
  { fields: ['performance.requests.unavailable', 'performance.byType[].unavailable', 'performance.thirdParty.hosts[].unavailable'], what: 'requests that reported no size', change: speed({ resources: [...measurement().resources, { ...measurement().resources[0]!, transfer: 0, encoded: 0, decoded: 0 }], resourceTotal: 4 }), areas: ['performance'] },
  { fields: ['performance.resourcesLow'], what: 'far fewer requests than the page asks for', change: speed({ resourceHints: 400 }), areas: ['performance'] },
  // The served HTML.
  { fields: ['javascript.status'], what: 'the served HTML still being fetched', change: { served: { status: 'pending' } as PageSnapshot['served'] }, areas: ['javascript'] },
  { fields: ['javascript.status'], what: 'the served HTML not available', change: { served: null }, areas: ['javascript'] },
  { fields: ['javascript.partial'], what: 'the served HTML parsed in part', change: served({ partial: true }), areas: ['javascript'] },
  ...(['titleTotal', 'metaDescriptionTotal', 'metaRobotsTotal', 'canonicalTotal', 'hreflangTotal', 'headingTotal', 'jsonLdTotal'] as const).map((total): CoverageCase => ({ fields: ['javascript.partial'], what: `more of the served page than is kept (${total})`, change: served({ [total]: 400 }), areas: ['javascript'] })),
  { fields: ['javascript.partial'], what: 'the served text cut', change: served({ textTruncated: true }), areas: ['javascript'] },
  { fields: ['javascript.fetch.truncated', 'javascript.partial'], what: 'the served body cut', change: served({}, { truncated: true }), areas: ['javascript'] },
  { fields: ['javascript.partial'], what: 'more served links than are kept', change: served({ linkTotal: 4_000 }), areas: ['javascript'] },
  // The accessibility check.
  { fields: ['compliance.accessibility.status'], what: 'the accessibility check not run', change: { accessibility: null }, areas: ['accessibility'] },
  { fields: ['compliance.accessibility.status'], what: 'the accessibility answer rejected', change: { accessibility: 'invalid' }, areas: ['accessibility'] },
  { fields: ['compliance.accessibility.partial'], what: 'the accessibility check stopped at its deadline', change: checked({ partial: true }), areas: ['accessibility'] },
  { fields: ['compliance.accessibility.truncated', 'compliance.accessibility.violationTotal'], what: 'more violated rules than are kept', change: checked({ violationTotal: 90 }), areas: ['accessibility'] },
];

/** A page with something in every list the audit has: only so are all of the audit's fields there to look at (`coverage-knows-every-field-that-says-so`). */
export const BUSY_PAGE: Partial<PageSnapshot> = {
  ...speed({ resources: [...measurement().resources, resource({ url: 'https://cdn.example/app.js', initiator: 'script', contentType: 'text/javascript', contentEncoding: '', transfer: 90_300, encoded: 90_000, decoded: 90_000 })], resourceTotal: 4 }),
  ...served({ titles: [], titleTotal: 0, headings: [], headingTotal: 0, links: [], linkTotal: 0, jsonLd: [jsonLd({ '@type': 'Old' })] }),
  images: cleanSnapshot().images.map((image) => ({ ...image, srcTruncated: true as const })),
  ...checked({ violations: [{ id: 'label', impact: 'critical', help: 'Help', description: 'About', helpUrl: 'https://help.example/rules/label', tags: ['wcag2a'], nodeTotal: 1, nodes: [{ selector: 'input', summary: 'Fix it' }] }], violationTotal: 1 }),
  security: cleanSecurity({ insecureResources: [{ kind: 'script', url: 'http://cdn.example/a.js', tag: 'script' }, { kind: 'image', url: 'http://cdn.example/a.png', tag: 'img' }], insecureResourceTotal: 2 }),
  response: okResponse({ redirects: [{ url: 'https://example.com/old', status: 301 }], redirectTotal: 1 } as never),
  robots: okRobots('User-agent: *\nDisallow: /guides/\nSitemap: https://example.com/sitemap.xml\n'),
  metaRobots: [{ name: 'robots', content: 'noindex' }],
  microdata: [item(['https://schema.org/Thing'], [{ name: 'name', value: 'Tea' }])],
  microdataTotal: 1,
};

/** Fields that sound like it and leave no check unread, with the reason. */
export const NOT_A_GAP: Readonly<Record<string, string>> = {
  'passed': 'the count itself',
  'page.partial': 'the time ran out somewhere: what was not read then says so itself',
  'page.imageList[].srcTruncated': 'no rule reads the end of an image address; Margin asks it (`missingAltSource`)',
  'page.links.nofollow': 'a kind of link, not a reading',
  'content.available': 'the Content panel’s own analysis (n-grams, readability); its rule reads `page.wordCount`',
  'content.truncated': 'the Content panel’s own analysis; its rule reads `page.wordCount` and `page.textTruncated`',
  'content.snippet.title.truncated': 'a search result cuts the title, not frost',
  'content.snippet.descriptionDesktop.truncated': 'a search result cuts the description, not frost',
  'content.snippet.descriptionMobile.truncated': 'a search result cuts the description, not frost',
  'indexability.http.redirectTotal': 'redirects past the list are still counted (`serverRedirects`)',
  'indexability.robots.sitemapTotal': 'the rule reads the total, not the list',
  'indexability.robots.textCut': 'only the text shown is cut; the whole file was judged',
  'javascript.links.addedTotal': 'a list shown in part, counted in full',
  'javascript.links.removedTotal': 'a list shown in part, counted in full',
  'javascript.headings.addedTotal': 'a list shown in part, counted in full',
  'javascript.headings.removedTotal': 'a list shown in part, counted in full',
  'javascript.structuredData.addedTotal': 'a list shown in part, counted in full',
  'javascript.structuredData.removedTotal': 'a list shown in part, counted in full',
  'performance.uncompressedTotal': 'a list shown in part, counted in full',
  'performance.thirdParty.hostTotal': 'a list shown in part, counted in full',
  'performance.largest[].urlCut': 'an address shown shorter',
  'performance.uncompressed[].urlCut': 'an address shown shorter',
  'performance.dom.depthComplete': 'the depth is shown; no rule reads it',
  'performance.softNavigation': 'says which address the requests are counted from; nothing is missing',
  'compliance.accessibility.incomplete': 'rules a person has to judge: they ran',
  'compliance.accessibility.groups[].nodeTotal': 'elements shown in part, counted in full',
  'compliance.accessibility.groups[].rules[].nodeTotal': 'elements shown in part, counted in full',
  'aiReadiness.bots[].rule.allow': 'the word in the rule, not a reading',
  'indexability.robots.agents[].rule.allow': 'the word in the rule, not a reading',
};
