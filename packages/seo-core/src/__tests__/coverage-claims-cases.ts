import { RESPONSE_HEADER_ALLOWLIST } from '@app/specs/seo-indexability.spec';
import { SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import type { SeoRuleId } from '@app/specs/seo-rules.spec';
import type { PageSnapshot } from '../types';
import { collectedSnapshot } from './coverage-cases';
import { chars, cleanSecurity, cleanSnapshot, header, item, jsonLd, okResponse, okRobots, PAGE_URL, robots, servedOf, socialTags, text } from './fixtures';
import { measurement, resource, withVitals } from './performance-fixtures';

// What `coverage-claims.test.ts` generates from (acceptance `seo-rules.feature.md`, What was read): a page
// with a known problem for each rule, pages whose answer stands in the part read last, and every way
// capture can leave something of a page out (`cutsOf`), each marked as capture marks it.

type Served = Extract<NonNullable<PageSnapshot['served']>, { status: 'ready' }>;
type ServedPage = Served['snapshot'];
type HeaderName = Parameters<typeof header>[0];

type Fields = Partial<Omit<PageSnapshot, 'served'>>;
type Change = Fields & { readonly served?: Partial<ServedPage> };

/** A page collected whole, that the server sent as it is drawn (unless `served` says what it sent). */
function whole({ served, ...change }: Change): PageSnapshot {
  const page = collectedSnapshot(change);
  const state = page.served as Served;
  return { ...page, served: { ...state, fetch: { ...state.fetch, url: page.url, finalUrl: page.url }, snapshot: servedOf(page, served) } };
}

export interface Case {
  readonly name: string;
  readonly page: PageSnapshot;
  /** The rule that has something to say, and all it needs to have seen to say it (`seen`'s paths). */
  readonly problem?: { readonly rule: SeoRuleId; readonly evidence: readonly string[] };
}

const good = cleanSnapshot();
const [internal, external] = good.links as [PageSnapshot['links'][number], PageSnapshot['links'][number]];
const [photo] = good.images as [PageSnapshot['images'][number]];
const headers = (...more: ReturnType<typeof header>[]) => okResponse({ headers: [...okResponse().headers, ...more] });
/** The clean response with these values, and no others, of the headers named. */
const instead = (...values: readonly (readonly [HeaderName, string?])[]) =>
  okResponse({ headers: [...okResponse().headers.filter((entry) => !values.some(([name]) => name === entry.name)), ...values.flatMap(([name, value]) => (value === undefined ? [] : [header(name, value)]))] });
const list = <K extends 'headings' | 'links' | 'images' | 'hreflang' | 'metaRobots' | 'jsonLd' | 'titles' | 'metaDescriptions' | 'canonicals'>(key: K, values: PageSnapshot[K]): Fields =>
  ({ [key]: values, [{ headings: 'headingTotal', links: 'linkTotal', images: 'imageTotal', hreflang: 'hreflangTotal', metaRobots: 'metaRobotsTotal', jsonLd: 'jsonLdTotal', titles: 'titleTotal', metaDescriptions: 'metaDescriptionTotal', canonicals: 'canonicalTotal' }[key]]: values.length }) as Fields;
const h = (level: number, words = `Heading of level ${level}`) => ({ level, text: words });
const links = (...bad: Partial<typeof internal>[]) => list('links', [internal, external, ...bad.map((change) => ({ ...internal, ...change }))]);
const images = (...bad: Partial<typeof photo>[]) => list('images', [photo, photo, ...bad.map((change) => ({ ...photo, ...change }))]);
const alternate = (hreflang: string, href = `https://example.com/${hreflang}`, resolved: string | null = href) => ({ hreflang, href, resolved });
const self = alternate('en', PAGE_URL);
const fallback = alternate('x-default', PAGE_URL);
/** Structured data: the clean block, then these. */
const data = (...blocks: unknown[]) => list('jsonLd', [...good.jsonLd, ...blocks.map((block) => jsonLd(block))]);
const node = (type: string, properties: object) => ({ '@context': 'https://schema.org', '@type': type, ...properties });
const vitals = (change: Parameters<typeof withVitals>[0], more: Parameters<typeof measurement>[0] = {}) => ({ performance: withVitals({ inp: 80, ...change }, more) });
const requests = (...more: ReturnType<typeof resource>[]) => {
  const resources = [...measurement().resources, ...more];
  return vitals({}, { resources, resourceTotal: resources.length });
};
const violation = (impact: string) => ({ id: impact, impact, help: 'Help', description: 'About', helpUrl: 'https://help.example/rules/a', tags: ['wcag2a'], nodeTotal: 1, nodes: [{ selector: 'input', summary: 'Fix it' }] });
const checked = (...violations: ReturnType<typeof violation>[]) => ({ accessibility: { ...(collectedSnapshot().accessibility as object), violations, violationTotal: violations.length } as PageSnapshot['accessibility'] });
const insecure = (kind: string) => ({ security: cleanSecurity({ insecureResources: [{ kind: 'image', url: 'http://a.example/1.png', tag: 'img' }, { kind, url: 'http://a.example/2', tag: 'x' }] as PageSnapshot['security']['insecureResources'], insecureResourceTotal: 2 }) });
const hop = (from: string, to: string) => ({ url: `https://example.com/${from}`, status: 301, location: `https://example.com/${to}`, internal: false });
const checks = (change: object) => ({ checks: { ...collectedSnapshot().checks!, ...change } as PageSnapshot['checks'] });
const txt = (body: string) => ({ robots: okRobots(body) });
const at = (url: string): Fields => ({ url, canonicals: [{ href: url, resolved: url }], ogUrl: url, response: okResponse({ url }) });

const HEADINGS = ['headings', 'headingTotal', 'headingsTruncated'];
const TEXT = ['wordCount', 'textTruncated'];
const HREFLANG = ['hreflang', 'hreflangTotal', 'header:link'];
/** An alternate of the page's canonical is one of the page. */
const SELF = [...HREFLANG, 'canonicals.0', 'canonicalTotal'];
const ROBOTS = ['robots.outcome', 'robots.body', 'robots.truncated'];
const FRAMING = ['header:x-frame-options', 'header:content-security-policy', 'security.metaCsp', 'security.metaCspCut'];
const CSP = ['header:content-security-policy', 'security.metaCsp', 'security.metaCspCut'];
const REFERRER = ['header:referrer-policy', 'security.metaReferrer', 'security.metaReferrerCut'];
const PAINT = ['performance.loadedHidden', 'performance.paintUnavailable'];
const SERVED = 'served.snapshot.';
/** The server's page parsed to its end: only then is what it has none of not there. */
const PARSED = [`${SERVED}partial`, 'served.fetch.truncated'];
const NO_DATA = ['jsonLdTotal', 'microdataTotal', 'rdfaTotal'];

type Problem = readonly [change: Change, ...evidence: string[]];

/** For each rule a page it finds something on, the evidence after others of its kind where there can be any. */
const PROBLEMS: Readonly<Record<SeoRuleId, Problem>> = {
  'title-missing': [list('titles', []), 'titleTotal', 'truncatedFields'],
  'title-empty': [list('titles', [text('')]), 'titles.0'],
  'title-multiple': [list('titles', [good.titles[0]!, text('Another title')]), 'titleTotal'],
  'title-too-short': [list('titles', [text('Tea')]), 'titles.0'],
  'title-too-wide': [list('titles', [text('Everything there is to know about brewing green tea at home, from leaf to cup')]), 'titles.0'],
  'meta-description-missing': [list('metaDescriptions', []), 'metaDescriptionTotal'],
  'meta-description-too-short': [list('metaDescriptions', [text('Tea.')]), 'metaDescriptions.0'],
  'meta-description-too-wide': [list('metaDescriptions', [text('How to brew tea. '.repeat(20).trim())]), 'metaDescriptions.0'],
  'meta-description-multiple': [list('metaDescriptions', [good.metaDescriptions[0]!, text('Another')]), 'metaDescriptionTotal'],
  'h1-missing': [list('headings', [h(2), h(3)]), ...HEADINGS],
  'h1-multiple': [list('headings', [h(1), h(2), h(1, 'Another'), h(2)]), 'headings.0', 'headings.2'],
  'h1-empty': [list('headings', [h(1, ''), h(2)]), 'headings.0'],
  'heading-level-skipped': [list('headings', [h(1), h(2), h(4), h(2)]), 'headings.0', 'headings.1', 'headings.2'],
  'canonical-missing': [list('canonicals', []), 'canonicalTotal'],
  'canonical-multiple': [list('canonicals', [...good.canonicals, { href: 'https://example.com/b', resolved: 'https://example.com/b' }]), 'canonicalTotal'],
  'canonical-relative': [list('canonicals', [{ href: '/guides/seo-basics', resolved: PAGE_URL }]), 'canonicals.0'],
  'canonical-off-host': [list('canonicals', [{ href: 'https://other.example/a', resolved: 'https://other.example/a' }]), 'canonicals.0'],
  'canonical-og-url-mismatch': [{ ogUrl: 'https://example.com/other' }, 'canonicals.0', 'ogUrl'],
  'canonical-has-query': [list('canonicals', [{ href: `${PAGE_URL}?utm_source=a`, resolved: `${PAGE_URL}?utm_source=a` }]), 'canonicals.0'],
  'robots-noindex': [list('metaRobots', [robots('max-snippet:20'), robots('nosnippet, noindex')]), 'metaRobots.1'],
  'robots-noindex-other-bot': [list('metaRobots', [robots('max-snippet:20'), robots('noindex', 'bingbot')]), 'metaRobots.1'],
  'robots-nofollow': [list('metaRobots', [robots('max-snippet:20'), robots('nosnippet, nofollow')]), 'metaRobots.1'],
  'lang-missing': [{ lang: null }, 'lang'],
  'viewport-missing': [{ viewport: null }, 'viewport'],
  'content-thin': [{ wordCount: 40 }, ...TEXT],
  'images-missing-alt': [images({ alt: null }), 'images.2'],
  'image-alt-too-long': [images({ alt: text(chars(400)) }), 'images.2'],
  'images-missing-dimensions': [images({ width: null, height: null }), 'images.2'],
  'images-oversized': [images({ natural: { width: 9_000, height: 6_000 } }), 'images.2'],
  'images-lazy-in-first-viewport': [images({ loading: 'lazy', inFirstViewport: true }), 'images.2'],
  'links-empty-anchor': [links({ text: '' }), 'links.2'],
  'links-javascript-href': [links({ href: 'javascript:void(0)', scheme: 'javascript:', kind: 'other' }), 'links.2'],
  'links-nofollow': [links({ rel: 'nofollow' }), 'links.2'],
  'links-broken': [checks({ links: { checked: 3, broken: [{ url: 'https://example.com/gone', status: 404, reason: 'status' }], internalRedirects: [] } }), 'checks.links'],
  'links-internal-redirect': [checks({ links: { checked: 3, broken: [], internalRedirects: [{ url: 'https://example.com/a', finalUrl: 'https://example.com/b', status: 301 }] } }), 'checks.links'],
  'url-too-long': [at(`https://example.com/${chars(200)}`), 'url'],
  'url-uppercase': [at('https://example.com/Guides'), 'url'],
  'url-underscores': [at('https://example.com/seo_basics'), 'url'],
  'og-title-missing': [{ social: socialTags({ 'og:title': null }) }, 'social'],
  'og-description-missing': [{ social: socialTags({ 'og:description': null }) }, 'social'],
  'og-image-missing': [{ social: socialTags({ 'og:image': null }) }, 'social'],
  'og-image-not-https': [{ social: socialTags({ 'og:image': 'http://example.com/a.png' }) }, 'social'],
  'twitter-card-missing': [{ social: socialTags({ 'twitter:card': null }) }, 'social'],
  'schema-none': [list('jsonLd', []), ...NO_DATA],
  'schema-json-invalid': [data('{"@type": "Thing",'), 'jsonLd.1'],
  'schema-over-limit': [{ jsonLd: [...good.jsonLd, jsonLd('{"@type":', 900_000)], jsonLdTotal: 2 }, 'jsonLd.1'],
  'schema-context-missing': [data({ '@type': 'Thing', name: 'Tea' }), 'jsonLd.1'],
  'schema-context-not-schema-org': [data({ '@context': 'https://vocab.example', '@type': 'Thing', name: 'Tea' }), 'jsonLd.1'],
  'schema-type-missing': [data({ '@context': 'https://schema.org', name: 'Tea' }), 'jsonLd.1'],
  'schema-type-unknown': [data(node('Teapotty', { name: 'Tea' })), 'jsonLd.1'],
  'schema-required-missing': [data(node('Product', { name: 'Tea' })), 'jsonLd.1'],
  'schema-recommended-missing': [data(node('Article', { headline: 'Tea' })), 'jsonLd.1'],
  'schema-url-not-absolute': [data(node('Organization', { name: 'Tea', url: '/tea' })), 'jsonLd.1'],
  'schema-date-invalid': [data(node('Article', { headline: 'Tea', datePublished: 'last week' })), 'jsonLd.1'],
  'schema-breadcrumb-positions': [data(node('BreadcrumbList', { itemListElement: [{ '@type': 'ListItem', position: 'first', name: 'A', item: 'https://example.com/a' }, { '@type': 'ListItem', position: 2, name: 'B' }] })), 'jsonLd.1'],
  'schema-price-invalid': [data(node('Product', { name: 'Tea', offers: { '@type': 'Offer', price: 'cheap', priceCurrency: 'EUR' } })), 'jsonLd.1'],
  'schema-entity-conflict': [data(node('Organization', { name: 'Another name', url: 'https://example.com/' })), 'jsonLd.0', 'jsonLd.1'],
  'http-status-redirect': [{ response: okResponse({ status: 302 }) }, 'response.status'],
  'http-status-client-error': [{ response: okResponse({ status: 404 }) }, 'response.status'],
  'http-status-server-error': [{ response: okResponse({ status: 500 }) }, 'response.status'],
  'http-redirect-chain': [{ response: okResponse({ redirects: [hop('a', 'b'), hop('b', 'guides/seo-basics')], redirectTotal: 2 }) }, 'response.source', 'response.redirects'],
  'x-robots-noindex': [{ response: headers(header('x-robots-tag', 'max-snippet:20'), header('x-robots-tag', 'noindex')) }, 'header:x-robots-tag=noindex'],
  'x-robots-noindex-other-bot': [{ response: headers(header('x-robots-tag', 'max-snippet:20'), header('x-robots-tag', 'bingbot: noindex')) }, 'header:x-robots-tag=bingbot: noindex'],
  'x-robots-nofollow': [{ response: headers(header('x-robots-tag', 'max-snippet:20'), header('x-robots-tag', 'nofollow')) }, 'header:x-robots-tag=nofollow'],
  'robots-txt-blocks-googlebot': [txt('User-agent: *\nAllow: /a\n\nUser-agent: Googlebot\nDisallow: /\n\nSitemap: https://example.com/s.xml\n'), ...ROBOTS],
  'robots-txt-blocks-all': [txt('User-agent: Googlebot\nAllow: /\n\nUser-agent: *\nDisallow: /\n\nSitemap: https://example.com/s.xml\n'), ...ROBOTS],
  'robots-txt-unreachable': [{ robots: okRobots('', { outcome: 'server-error', status: 503 }) }, 'robots.outcome'],
  'robots-txt-no-sitemap': [txt('User-agent: *\nDisallow: /private/\n'), ...ROBOTS],
  'sitemap-page-not-listed': [checks({ sitemaps: { files: 1, urlCount: 10, listed: false, errors: [] } }), 'checks.sitemaps'],
  'sitemap-unreachable': [checks({ sitemaps: { files: 1, urlCount: 10, listed: true, errors: [{ url: 'https://example.com/s.xml', kind: 'malformed' }] } }), 'checks.sitemaps'],
  'canonical-elsewhere': [list('canonicals', [{ href: 'https://example.com/b', resolved: 'https://example.com/b' }]), 'canonicals.0'],
  'canonical-header-conflict': [{ response: headers(header('link', '</a.css>; rel=preload'), header('link', '<https://example.com/b>; rel="canonical"')) }, 'canonicals.0', 'header:link=1=<https://example.com/b>; rel="canonical"'],
  'hreflang-invalid-code': [list('hreflang', [self, fallback, alternate('english')]), 'hreflang.2'],
  'hreflang-missing-self': [list('hreflang', [fallback, alternate('de')].map((entry) => (entry === fallback ? alternate('x-default', 'https://example.com/') : entry))), ...SELF],
  'hreflang-no-x-default': [list('hreflang', [self, alternate('de')]), ...HREFLANG],
  'hreflang-duplicate': [list('hreflang', [self, fallback, alternate('de'), alternate('de', 'https://example.com/de-2')]), 'hreflang.2', 'hreflang.3'],
  'hreflang-relative-url': [list('hreflang', [self, fallback, alternate('de', '/de', 'https://example.com/de')]), 'hreflang.2'],
  'hreflang-no-return-link': [checks({ hreflang: { checked: 1, noReturn: [{ lang: 'de', url: 'https://example.com/de', status: 'missing' }] } }), 'checks.hreflang'],
  'lcp-poor': [vitals({ lcp: 6_000 }), 'performance.vitals.lcp', ...PAINT],
  'lcp-needs-improvement': [vitals({ lcp: 3_000 }), 'performance.vitals.lcp', ...PAINT],
  'cls-poor': [vitals({ cls: 0.4 }), 'performance.vitals.cls', ...PAINT],
  'cls-needs-improvement': [vitals({ cls: 0.2 }), 'performance.vitals.cls', ...PAINT],
  'inp-poor': [vitals({ inp: 700 }), 'performance.vitals.inp'],
  'inp-needs-improvement': [vitals({ inp: 300 }), 'performance.vitals.inp'],
  'fcp-poor': [vitals({ fcp: 5_000 }), 'performance.vitals.fcp', ...PAINT],
  'fcp-needs-improvement': [vitals({ fcp: 2_500 }), 'performance.vitals.fcp', ...PAINT],
  'ttfb-poor': [vitals({ ttfb: 3_000 }), 'performance.vitals.ttfb'],
  'ttfb-needs-improvement': [vitals({ ttfb: 1_200 }), 'performance.vitals.ttfb'],
  'page-weight-heavy': [requests(resource({ url: 'https://example.com/film.mp4', initiator: 'video', contentType: 'video/mp4', contentEncoding: '', transfer: 9_000_300, encoded: 9_000_000, decoded: 9_000_000 })), 'performance.resources.3'],
  'request-count-high': [requests(...Array.from({ length: 200 }, (_, i) => resource({ url: `https://example.com/${i}.js`, transfer: 400, encoded: 100, decoded: 200 }))), 'performance.resourceTotal'],
  'dom-size-large': [vitals({}, { dom: { elements: 9_000, depth: 12, depthComplete: true } }), 'performance.dom'],
  'uncompressed-text-resources': [requests(resource({ url: 'https://example.com/plain.js', contentEncoding: '', transfer: 90_300, encoded: 90_000, decoded: 90_000 })), 'performance.resources.3'],
  'render-blocking-scripts': [{ blockingScripts: { total: 3, urls: ['https://example.com/a.js', 'https://example.com/b.js', 'https://example.com/c.js'] } }, 'blockingScripts'],
  'https-missing': [at('http://example.com/guides/seo-basics'), 'url'],
  'mixed-content-active': [insecure('script'), 'security.insecureResources.1', ...CSP],
  'mixed-content-passive': [insecure('image'), 'security.insecureResources.1', ...CSP],
  'hsts-missing': [{ response: instead(['strict-transport-security']) }, 'header:strict-transport-security'],
  'hsts-short-max-age': [{ response: instead(['strict-transport-security', 'max-age=600']) }, 'header:strict-transport-security=max-age=600'],
  'csp-missing': [{ response: instead(['content-security-policy']) }, ...CSP],
  'csp-unsafe-inline': [{ response: instead(['content-security-policy', "default-src 'self' 'unsafe-inline'; frame-ancestors 'self'"]) }, ...CSP],
  'nosniff-missing': [{ response: instead(['x-content-type-options']) }, 'header:x-content-type-options'],
  'clickjacking-unprotected': [{ response: instead(['x-frame-options'], ['content-security-policy', "default-src 'self'"]) }, ...FRAMING],
  'referrer-policy-missing': [{ response: instead(['referrer-policy']) }, ...REFERRER],
  'referrer-policy-unsafe': [{ response: instead(['referrer-policy', 'unsafe-url']) }, ...REFERRER],
  'a11y-critical': [checked(violation('minor'), violation('critical')), 'accessibility.violations.1'],
  'a11y-serious': [checked(violation('minor'), violation('serious')), 'accessibility.violations.1'],
  'js-canonical-changed': [{ served: { canonicals: [{ href: '/old', resolved: 'https://example.com/old' }] } }, 'canonicals.0', `${SERVED}canonicals.0`],
  'js-robots-changed': [{ served: { metaRobots: [robots('noindex')] } }, 'metaRobots', 'metaRobotsTotal', `${SERVED}metaRobots.0`],
  'js-title-changed': [{ served: { titles: [text('Loading')] } }, 'titles.0', `${SERVED}titles.0`],
  'js-content-added': [{ served: { wordCount: 20 } }, 'wordCount', `${SERVED}wordCount`, `${SERVED}textTruncated`, ...PARSED],
  'js-links-added': [{ ...links(...Array.from({ length: 40 }, (_, i) => ({ href: `https://example.com/l${i}` }))), served: { links: [], linkTotal: 0 } }, 'links', `${SERVED}linkTotal`, ...PARSED],
};

/** More pages with a problem, whose evidence is elsewhere, or beside something that says less. */
const MORE: readonly (readonly [string, SeoRuleId, ...Problem])[] = [
  ['noindex in a tag before others', 'robots-noindex', list('metaRobots', [robots('noindex'), robots('max-snippet:20'), robots('nosnippet')]), 'metaRobots.0'],
  ['noindex as the ninth header', 'x-robots-noindex', { response: headers(...Array.from({ length: 8 }, (_, i) => header('x-robots-tag', `max-snippet:${i}`)), header('x-robots-tag', 'noindex')) }, 'header:x-robots-tag=noindex'],
  ['noindex after others in one header', 'x-robots-noindex', { response: headers(header('x-robots-tag', 'max-snippet:20, max-image-preview:large, noindex')) }, 'header:x-robots-tag=max-snippet:20, max-image-preview:large, noindex'],
  ['a canonical in the header alone', 'canonical-elsewhere', { ...list('canonicals', []), response: headers(header('link', '</a.css>; rel=preload'), header('link', '<https://example.com/b>; rel="canonical"')) }, 'canonicalTotal', 'header:link=1=<https://example.com/b>; rel="canonical"'],
  ['a language alternate in the header alone', 'hreflang-missing-self', { ...list('hreflang', []), response: headers(header('link', '<https://example.com/de>; rel="alternate"; hreflang="de"'), header('link', '<https://example.com/>; rel="alternate"; hreflang="x-default"')) }, ...SELF],
  ['a wrong code in the header', 'hreflang-invalid-code', { response: headers(header('link', '</a.css>; rel=preload'), header('link', '<https://example.com/x>; rel="alternate"; hreflang="english"')) }, 'header:link=<https://example.com/x>; rel="alternate"; hreflang="english"'],
  ['a canonical in the first of two links', 'canonical-elsewhere', { ...list('canonicals', []), response: headers(header('link', '<https://example.com/b>; rel="canonical", </a.css>; rel="preload"')) }, 'canonicalTotal', 'header:link^=<https://example.com/b>; rel="canonical"'],
  ['a first value that is not valid', 'hsts-missing', { response: okResponse({ headers: [header('strict-transport-security', 'includeSubDomains'), ...okResponse().headers] }) }, 'header:strict-transport-security=includeSubDomains'],
  ['a first value too short, a second that is not', 'hsts-short-max-age', { response: okResponse({ headers: [header('strict-transport-security', 'max-age=600'), ...okResponse().headers] }) }, 'header:strict-transport-security=max-age=600'],
  ['a first word that is not nosniff', 'nosniff-missing', { response: okResponse({ headers: [header('x-content-type-options', 'sniff, nosniff'), ...okResponse().headers] }) }, 'header:x-content-type-options^=sniff,'],
  ['a last value that is unsafe', 'referrer-policy-unsafe', { response: instead(['referrer-policy', 'same-origin'], ['referrer-policy', 'no-referrer, unsafe-url']) }, 'header:referrer-policy=no-referrer, unsafe-url', 'security.metaReferrerCut'],
  ['a policy in a meta tag', 'csp-unsafe-inline', { response: instead(['content-security-policy']), security: cleanSecurity({ metaCsp: ["default-src 'self' 'unsafe-inline'"] }) }, ...CSP],
  ['a referrer policy in a meta tag', 'referrer-policy-unsafe', { security: cleanSecurity({ metaReferrer: 'unsafe-url' }) }, 'security.metaReferrer'],
  ['a price in a later block that is not one', 'schema-price-invalid', data(node('Product', { name: 'Tea', offers: { '@id': '#sale' } }), node('Thing', { name: 'Between' }), node('Offer', { '@id': '#sale', price: 'cheap', priceCurrency: 'EUR' })), 'jsonLd.1', 'jsonLd.3'],
  ['a product in microdata without an offer', 'schema-required-missing', { microdata: [item(['https://schema.org/Thing'], [{ name: 'name', value: 'Pot' }]), item(['https://schema.org/Product'], [{ name: 'name', value: 'Tea' }])], microdataTotal: 2 }, 'microdata.1'],
  ['a date in RDFa that is not one', 'schema-date-invalid', { rdfa: [item(['Article'], [{ name: 'headline', value: 'Tea' }, { name: 'datePublished', value: 'last week' }], { vocab: 'https://schema.org/' })], rdfaTotal: 1 }, 'rdfa.0'],
  ['no title sent', 'js-title-changed', { served: { titles: [], titleTotal: 0 } }, 'titles.0', `${SERVED}titleTotal`, ...PARSED],
  ['another title, canonical and noindex sent', 'js-canonical-changed', { served: { titles: [text('Loading')], canonicals: [{ href: '/old', resolved: 'https://example.com/old' }], metaRobots: [robots('noindex')] } }, 'canonicals.0', `${SERVED}canonicals.0`],
];

const offer = { '@type': 'Offer', price: 3, priceCurrency: 'EUR' };
const manyBlocks = (last: object) => Array.from({ length: 4 }, (_, i) => node('Thing', { name: `Thing ${i}` })).concat(last as never);

/** Pages with nothing wrong that only what is read last, or somewhere else, shows to be so. */
const CLEAN: Readonly<Record<string, Change>> = {
  'everything collected': {},
  'its H1 after other headings': list('headings', [h(2), h(2), h(1), h(2)]),
  'itself and x-default the last alternates': list('hreflang', [alternate('de'), alternate('fr'), fallback, self]),
  'itself and x-default in the Link header': { ...list('hreflang', [alternate('de')]), response: headers(header('link', '</a.css>; rel=preload'), header('link', `<${PAGE_URL}>; rel="alternate"; hreflang="en", <${PAGE_URL}>; rel="alternate"; hreflang="x-default"`)) },
  'its canonical in the Link header': { ...list('canonicals', []), response: headers(header('link', '</a.css>; rel=preload'), header('link', `<${PAGE_URL}>; rel="canonical"`)) },
  'an offer in the last block': data(node('Product', { name: 'Tea', image: 'https://example.com/tea.png', description: 'Tea', brand: 'Leaf', sku: '1', offers: { '@id': '#sale' } }), ...manyBlocks(node('Offer', { '@id': '#sale', price: 3, priceCurrency: 'EUR' }))),
  'offers told of the same node in the last block': data(node('Product', { '@id': '#tea', name: 'Tea' }), ...manyBlocks(node('Product', { '@id': '#tea', offers: offer, image: 'https://example.com/tea.png', description: 'Tea', brand: 'Leaf', sku: '1' }))),
  'a type told in the last block': data({ '@context': 'https://schema.org', '@id': '#pot', name: 'Pot' }, ...manyBlocks(node('Thing', { '@id': '#pot' }))),
  'an offer as the last microdata item': {
    microdata: [item(['https://schema.org/Product'], [{ name: 'name', value: 'Tea' }, { name: 'image', value: 'https://example.com/tea.png' }, { name: 'offers', item: 1 }]), item(['https://schema.org/Offer'], [{ name: 'url', value: 'https://example.com/tea' }, { name: 'priceCurrency', value: 'EUR' }, { name: 'price', value: '3' }])],
    microdataTotal: 2,
  },
  'a breadcrumb trail': data(node('BreadcrumbList', { itemListElement: [1, 2, 3].map((position) => ({ '@type': 'ListItem', position, name: `Step ${position}`, item: `https://example.com/${position}` })) })),
  'its framing policy in the CSP alone': { response: instead(['x-frame-options']) },
  'its policies in meta tags': { response: instead(['content-security-policy'], ['referrer-policy']), security: cleanSecurity({ metaCsp: ["img-src 'self'", "default-src 'self'"], metaReferrer: 'same-origin' }) },
  'http resources the policy upgrades': { ...insecure('script'), response: instead(['content-security-policy', "default-src 'self'; frame-ancestors 'self'; upgrade-insecure-requests"]) },
  'a policy in its header stricter than its meta tag': { security: cleanSecurity({ metaCsp: ["default-src 'self' 'unsafe-inline'"] }) },
  'its sitemap at the end of robots.txt': txt(`User-agent: *\nDisallow: /private/\n${'# tea\n'.repeat(40)}Sitemap: https://example.com/sitemap.xml\n`),
  'the page allowed at the end of robots.txt': txt('Sitemap: https://example.com/s.xml\nUser-agent: *\nDisallow: /guides/\nAllow: /guides/seo\n'),
  'over http without security headers to miss': { ...at('http://example.com/guides/seo-basics'), response: null },
  'no reader has used it yet': vitals({ inp: null }),
  'no checks started': { checks: undefined },
  'many links': links(...Array.from({ length: 6 }, (_, i) => ({ href: `https://example.com/l${i}` }))),
  'many headings': list('headings', [h(1), ...Array.from({ length: 5 }, () => h(2))]),
};

const LIMITS = { url: SNAPSHOT_LIMITS.maxUrlChars, attribute: SNAPSHOT_LIMITS.maxAttributeChars, text: SNAPSHOT_LIMITS.maxTextChars, heading: SNAPSHOT_LIMITS.maxHeadingChars, lang: SNAPSHOT_LIMITS.maxLangChars, anchor: SNAPSHOT_LIMITS.maxAnchorChars } as const;
const fill = (start: string, size: number, unit = 'x'): string => start + unit.repeat(Math.max(0, Math.ceil((size - start.length) / unit.length)));
/** A page of long values: each `by` more characters than its limit (fewer below zero). `unit`: what they are filled with. */
function long(by: number, unit = 'x'): Change {
  const url = fill(`${PAGE_URL}?q=`, LIMITS.url + by);
  const words = (max: number) => fill('Tea ', max + by, unit);
  return {
    ...at(url),
    ...list('titles', [text(words(LIMITS.text))]),
    ...list('metaDescriptions', [text(words(LIMITS.text))]),
    ...list('headings', [h(1, words(LIMITS.heading)), h(2, words(LIMITS.heading))]),
    ...links({ href: url, text: words(LIMITS.anchor), rel: fill('noopener ', LIMITS.attribute + by) }),
    ...list('images', [photo, { ...photo, src: url, alt: text(words(SNAPSHOT_LIMITS.maxAltChars)) }]),
    ...list('hreflang', [alternate('en', url), alternate('x-default', url)]),
    ...list('metaRobots', [robots(fill('max-snippet:20, ', LIMITS.attribute + by))]),
    lang: fill('en-', LIMITS.lang + by),
    viewport: fill('width=device-width, ', LIMITS.attribute + by),
  };
}
/** `tail` standing across the limit of an attribute: `before` of its characters are kept. */
const across = (tail: string, before: number, max: number = LIMITS.attribute): string => `${'x'.repeat(max - before - 1)} ${tail}`;
/** One URL of `size` characters, ending in `tail`. */
const longUrl = (size: number, tail = ''): string => fill(`${PAGE_URL}?q=`, size - tail.length) + tail;
const canonicalTo = (href: string) => list('canonicals', [{ href, resolved: href }]);

/** Pages with values at their limits: under and at them they are read whole, over them the first characters are all there is. */
const BOUNDARIES: Readonly<Record<string, Change>> = {
  ...Object.fromEntries([-1, 0, 1].map((by) => [`every value ${by === 0 ? 'at' : by < 0 ? 'one under' : 'one over'} its limit`, long(by)])),
  ...Object.fromEntries([-2, 0, 2].map((by) => [`every value of emoji ${by === 0 ? 'at' : by < 0 ? 'one under' : 'one over'} its limit`, long(by, '😀')])),
  'a rel whose cut leaves the start of another token': links({ rel: across('nofollow-me', 7) }),
  'a robots meta whose cut leaves the start of another directive': list('metaRobots', [robots(across('noindexifembedded', 6))]),
  'a page and its canonical that part after the limit': { ...at(longUrl(3_000, 'a')), ...canonicalTo(longUrl(3_000, 'a')) },
  'an og:url longer once it is written out': { ...at(encodeURI(fill(`${PAGE_URL}?q=`, 2_040, 'é'))), ogUrl: fill(`${PAGE_URL}?q=`, 2_040, 'é') },
};
/** The same with something wrong: seen before the limit, or known from a value that was read whole. */
const BOUNDARY_PROBLEMS: readonly (readonly [string, SeoRuleId, ...Problem])[] = [
  ['nofollow before the cut', 'links-nofollow', links({ rel: `nofollow ${across('x', 0)}` }), 'links.2.rel^=nofollow x'],
  ['noindex before the cut', 'robots-noindex', list('metaRobots', [robots(`noindex, ${across('x', 0)}`)]), 'metaRobots.0.content^=noindex, '],
  ['an empty link whose rel is cut', 'links-empty-anchor', links({ text: '', rel: across('x', 0) }), 'links.2.text', 'links.2.textTruncated'],
  ['a long page whose canonical is another', 'canonical-elsewhere', { ...at(longUrl(3_000)), ...canonicalTo('https://example.com/b') }, 'canonicals.0', 'url^=https://example.com/g'],
  ['a long canonical of another page', 'canonical-elsewhere', canonicalTo(`https://example.com/b?q=${chars(3_000)}`), 'canonicals.0.resolved^=https://example.com/b'],
  ['a long og:url of another page', 'canonical-og-url-mismatch', { ogUrl: `https://example.com/b?q=${chars(3_000)}` }, 'canonicals.0'],
  ['alternates of others only, one of them long', 'hreflang-missing-self', list('hreflang', [alternate('de', `https://example.com/de?q=${chars(3_000)}`), alternate('x-default', 'https://example.com/')]), ...SELF],
  ['another long title sent', 'js-title-changed', { ...list('titles', [text(fill('Tea ', 1_100, '😀'))]), served: { titles: [text(fill('Pot ', 1_100, '😀'))] } }, 'titles.0.text^=Tea ', `${SERVED}titles.0.text^=Pot `],
];

export const CASES: readonly Case[] = [
  ...Object.entries(BOUNDARIES).map(([name, change]): Case => ({ name, page: whole(change) })),
  ...BOUNDARY_PROBLEMS.map(([name, rule, change, ...evidence]): Case => ({ name: `${rule}: ${name}`, page: whole(change), problem: { rule, evidence } })),
  ...Object.entries(CLEAN).map(([name, change]): Case => ({ name, page: whole(change) })),
  ...(Object.entries(PROBLEMS) as [SeoRuleId, Problem][]).map(([rule, [change, ...evidence]]): Case => ({ name: rule, page: whole(change), problem: { rule, evidence } })),
  ...MORE.map(([name, rule, change, ...evidence]): Case => ({ name: `${rule}: ${name}`, page: whole(change), problem: { rule, evidence } })),
];

/** What `path` names in `page`: a field (`links.2`), whether one starts with something (`links.2.rel^=nofollow`), a header's values and whether all are known (`header:link`), whether it has one (`header:link=value`), whether nothing before it was cut either (`header:link=1=value`), or how its first starts (`header:link^=value`). */
function valueAt(page: PageSnapshot, path: string): unknown {
  if (path.startsWith('header:') && path.includes('^=')) {
    const [name, start] = path.slice('header:'.length).split('^=') as [string, string];
    return page.response?.headers.find((entry) => entry.name === name)?.value.startsWith(start);
  }
  if (path.startsWith('header:')) {
    const [, name, first, value] = /^header:([^=]+)(?:=(1=)?(.*))?$/s.exec(path)!;
    const all = page.response?.headers.filter((entry) => entry.name === name) ?? [];
    if (first !== undefined) {
      const upTo = all.slice(0, all.findIndex((entry) => entry.value === value) + 1);
      return (upTo.length > 0 && upTo.every((entry) => !entry.truncated)) || undefined;
    }
    if (value !== undefined) return all.some((entry) => entry.value === value && !entry.truncated) || undefined;
    return { all, known: page.response?.headersAvailable === true && !page.response.headersDropped?.includes(name as HeaderName) };
  }
  const [field, start] = path.split('^=') as [string, string?];
  if (start !== undefined) return String(valueAt(page, field)).startsWith(start);
  return path.split('.').reduce<unknown>((value, key) => (value as Record<string, unknown> | null | undefined)?.[key], page);
}

const plain = (value: unknown) => JSON.stringify(value instanceof Uint8Array ? [...value] : value);

/** Whether all that shows the problem on `full` was still read on `cut`. */
export function seen(evidence: readonly string[], full: PageSnapshot, cut: PageSnapshot): boolean {
  return evidence.every((path) => plain(valueAt(cut, path)) === plain(valueAt(full, path)));
}

export interface Cut {
  readonly name: string;
  readonly page: PageSnapshot;
  /** The page as it is for those who stop reading where frost did (crawlers, at robots.txt's limit): what is true of it is true. */
  readonly truth?: PageSnapshot;
}

const half = (value: string): string => kept(value, Math.floor(value.length / 2));
/** What can be left of `value`: nothing, half of it, all but its last character. */
const parts = (value: string): string[] => (value === '' ? [] : [...new Set(['', half(value), kept(value, value.length - 1)])]);

/** `value` as capture keeps it: at most `max` UTF-16 units, no half of a surrogate pair at the end. */
const kept = (value: string, max: number): string => (value.length <= max ? value : value.slice(0, /[\uD800-\uDBFF]/.test(value[max - 1]!) ? max - 1 : max));

/** The page as capture keeps it: every value at its limit, and what was cut said where it was. */
function atLimits<P extends PageSnapshot | ServedPage>(one: P): P {
  const page = one as unknown as PageSnapshot;
  const L = SNAPSHOT_LIMITS;
  const over = (value: string | null, max: number): value is string => value !== null && value.length > max;
  const flag = (name: string, cut: boolean) => (cut ? { [name]: true } : {});
  const address = <T extends { href: string; resolved: string | null }>(entry: T, name: string) => ({ ...entry, href: kept(entry.href, L.maxUrlChars), resolved: entry.resolved === null ? null : kept(entry.resolved, L.maxUrlChars), ...flag(name, over(entry.href, L.maxUrlChars) || over(entry.resolved, L.maxUrlChars)) });
  const measured = (max: number) => (value: { text: string; length: number }) => ({ ...value, text: kept(value.text, max) });
  const fields = ([['url', L.maxUrlChars], ['lang', L.maxLangChars], ['ogUrl', L.maxUrlChars], ['viewport', L.maxAttributeChars]] as const).filter(([field, max]) => over(page[field], max));
  return {
    ...page,
    ...Object.fromEntries(fields.map(([field, max]) => [field, kept(page[field]!, max)])),
    ...(fields.length > 0 ? { truncatedFields: fields.map(([field]) => field) } : {}),
    titles: page.titles.map(measured(L.maxTextChars)),
    metaDescriptions: page.metaDescriptions.map(measured(L.maxTextChars)),
    jsonLd: page.jsonLd.map(measured(L.maxJsonLdChars)),
    canonicals: page.canonicals.map((entry) => address(entry, 'truncated')),
    hreflang: page.hreflang.map((entry) => ({ ...address(entry, 'hrefTruncated'), hreflang: kept(entry.hreflang, L.maxHreflangChars), ...flag('hreflangTruncated', over(entry.hreflang, L.maxHreflangChars)) })),
    metaRobots: page.metaRobots.map((meta) => ({ ...meta, content: kept(meta.content, L.maxAttributeChars), ...flag('truncated', over(meta.content, L.maxAttributeChars)) })),
    headings: page.headings.map((heading) => ({ ...heading, text: kept(heading.text, L.maxHeadingChars), ...flag('truncated', over(heading.text, L.maxHeadingChars)) })),
    links: page.links.map((link) => ({ ...link, href: kept(link.href, L.maxUrlChars), rel: kept(link.rel, L.maxAttributeChars), text: kept(link.text, L.maxAnchorChars), ...flag('hrefTruncated', over(link.href, L.maxUrlChars)), ...flag('relTruncated', over(link.rel, L.maxAttributeChars)) })),
    ...('security' in one ? { images: page.images.map((image) => ({ ...image, src: kept(image.src, L.maxUrlChars), alt: image.alt && measured(L.maxAltChars)(image.alt), ...flag('srcTruncated', over(image.src, L.maxUrlChars)) })) } : {}),
  } as unknown as P;
}

/** `list` at each length it can stop at. */
const shorter = <T>(values: readonly T[]): T[][] => values.map((_, length) => values.slice(0, length));
const swap = <T>(values: readonly T[], index: number, value: T): T[] => values.map((old, i) => (i === index ? value : old));

const LISTS = [
  ['titles', 'titleTotal'],
  ['metaDescriptions', 'metaDescriptionTotal'],
  ['metaRobots', 'metaRobotsTotal'],
  ['canonicals', 'canonicalTotal'],
  ['headings', 'headingTotal'],
  ['links', 'linkTotal'],
  ['images', 'imageTotal'],
  ['hreflang', 'hreflangTotal'],
  ['jsonLd', 'jsonLdTotal'],
  ['microdata', 'microdataTotal'],
  ['rdfa', 'rdfaTotal'],
] as const;

/** The lengths a list of `n` is cut at: all of a short one, the ends and the middle of a long one. */
const lengths = (n: number): number[] => (n <= 8 ? Array.from({ length: n }, (_, i) => i) : [0, 1, Math.floor(n / 2), n - 1]);

/** The cuts of a page's own fields, or of what the server sent (`one` a page of either kind; only the rendered page says that its headings were not all looked at). */
function* fieldCuts<P extends PageSnapshot | ServedPage>(one: P): Generator<readonly [string, P]> {
  const noHeadings = 'images' in one ? { headingsTruncated: true } : {};
  const page = one as unknown as Record<string, readonly never[]> & P;
  const change = (changes: object): P => ({ ...page, ...changes });
  for (const [key, total] of LISTS) {
    const values = page[key];
    if (values === undefined) continue;
    const known = { [total]: (page[total] as unknown as number | undefined) ?? values.length };
    for (const length of lengths(values.length)) {
      // An item cannot point at one that was not kept: capture drops the property and says so.
      const kept = values.slice(0, length).map((entry: unknown) => {
        const { properties } = entry as { properties?: readonly { item?: number }[] };
        const left = properties?.filter((property) => property.item === undefined || property.item < length);
        return left && left.length < properties!.length ? { ...(entry as object), properties: left, truncated: true } : entry;
      });
      yield [`${key}: ${length} of ${values.length}, out of time`, change({ [key]: kept, ...known, partial: true, ...(key === 'headings' ? noHeadings : {}) })];
      // A list of headings shorter than its limit has hidden ones, not a cut.
      if (length > 0 && key !== 'headings') yield [`${key}: ${length} of ${values.length}, at its limit`, change({ [key]: kept, ...known })];
    }
  }
  // A measured text is cut at its limit (what it measures is known), or, an element's, where that was left (that is all there is to measure).
  for (const key of ['titles', 'metaDescriptions', 'jsonLd'] as const) {
    const values = page[key] as unknown as readonly { text: string; length: number }[];
    for (const [i, value] of values.entries())
      for (const text of parts(value.text)) {
        if (text !== '') yield [`${key}[${i}] cut at ${text.length}`, change({ [key]: swap(values, i, { text, length: value.length }) })];
        if (key !== 'metaDescriptions') yield [`${key}[${i}] left at ${text.length}`, change({ [key]: swap<object>(values, i, { text, length: text.length, truncated: true }) })];
      }
  }
  // The others say themselves that they were cut. (Of a link's text only an empty one is no answer: one that starts with something is not empty.)
  for (const [key, field, flag] of [['headings', 'text', 'truncated'], ['links', 'text', 'textTruncated'], ['links', 'rel', 'relTruncated'], ['metaRobots', 'content', 'truncated']] as const) {
    const values = page[key] as unknown as readonly Record<string, string>[];
    for (const i of lengths(values.length))
      for (const kept of flag === 'textTruncated' ? [''] : parts(values[i]![field]!)) yield [`${key}[${i}].${field} cut at ${kept.length}`, change({ [key]: swap<object>(values, i, { ...values[i]!, [field]: kept, [flag]: true }) })];
  }
  const limited = atLimits(one);
  if (plain(limited) !== plain(one)) yield ['every value at its limit', limited];
  // More title elements than are looked at (a page of SVG titles).
  if ('security' in one) for (const titles of [...shorter(page.titles), page.titles]) yield [`${titles.length} titles, more not looked at`, change({ titles, titleTotal: titles.length, truncatedFields: ['titles'] })];
  const words = (page as unknown as PageSnapshot).wordCount;
  yield ['half its words', change({ wordCount: Math.floor(words / 2), textTruncated: true })];
  yield ['none of its words', change({ wordCount: 0, textTruncated: true, partial: true })];
  yield ['words up to the limit', change({ textTruncated: true })];
  yield ['out of time at the end', change({ partial: true })];
  yield ['nothing but its totals', change({ ...Object.fromEntries(LISTS.flatMap(([key, total]) => (page[key] ? [[key, []], [total, (page[total] as unknown as number | undefined) ?? page[key].length]] : []))), wordCount: 0, textTruncated: true, partial: true, ...noHeadings })];
}

/** Image sizes whose search ended early. */
function* imageCuts(page: PageSnapshot): Generator<readonly [string, PageSnapshot]> {
  const unknown = { rendered: { rendered: null, inFirstViewport: false }, natural: { natural: null }, cssSized: { cssSized: false } } as const;
  for (const i of lengths(page.images.length))
    for (const [measure, without] of Object.entries(unknown)) yield [`images[${i}].${measure} not told`, { ...page, images: swap(page.images, i, { ...page.images[i]!, ...without, unread: [measure as keyof typeof unknown] }) }];
}

function* markupCuts(page: PageSnapshot): Generator<readonly [string, PageSnapshot]> {
  for (const key of ['microdata', 'rdfa'] as const)
    for (const [i, entry] of page[key].entries())
      for (const [j, property] of entry.properties.entries()) {
        yield [`${key}[${i}]: ${j} properties`, { ...page, [key]: swap(page[key], i, { ...entry, properties: entry.properties.slice(0, j).filter((kept) => !('item' in kept)), truncated: true }) }];
        if ('value' in property) yield [`${key}[${i}].${property.name} cut`, { ...page, [key]: swap(page[key], i, { ...entry, properties: swap(entry.properties, j, { ...property, value: half(property.value), truncated: true }) }) }];
      }
}

/** Where a header's value can be cut: in the middle, before its last character, and at the end of each part of it. */
const ends = (value: string): string[] => [...new Set([half(value), value.slice(0, -1), ...[...value.matchAll(/[",; ]/g)].flatMap(({ index }) => [value.slice(0, index), value.slice(0, index + 1)])])].filter((kept) => kept !== '' && kept !== value);

function* responseCuts(page: PageSnapshot): Generator<readonly [string, PageSnapshot]> {
  const { response } = page;
  if (!response) return;
  const change = (changes: Partial<typeof response>): PageSnapshot => ({ ...page, response: { ...response, ...changes } });
  yield ['no response', { ...page, response: null }];
  yield ['no headers', change({ source: 'navigation', headersAvailable: false, headers: [] })];
  yield ['no status', change({ status: null })];
  for (const name of RESPONSE_HEADER_ALLOWLIST) {
    const values = response.headers.filter((entry) => entry.name === name);
    for (const kept of values.length === 0 ? [[]] : shorter(values)) yield [`${name}: ${kept.length} values and one left out`, change({ headers: [...response.headers.filter((entry) => entry.name !== name), ...kept], headersDropped: [name] })];
    for (const entry of values)
      for (const value of ends(entry.value)) yield [`${name}: ${entry.value} cut at ${value.length}`, change({ headers: response.headers.map((other) => (other === entry ? { ...entry, value, truncated: true as const } : other)) })];
  }
}

function* robotsCuts(page: PageSnapshot): Generator<readonly [string, PageSnapshot, PageSnapshot?]> {
  const { robots } = page;
  if (!robots) return;
  yield ['no robots.txt', { ...page, robots: null }];
  yield ['robots.txt on its way', { ...page, robots: { ...robots, outcome: 'pending', status: null, body: new Uint8Array() } }];
  yield ['robots.txt timed out', { ...page, robots: { ...robots, outcome: 'timeout', status: null, body: new Uint8Array() } }];
  for (const share of [0.3, 0.6, 0.9]) {
    const body = robots.body.slice(0, Math.floor(robots.body.length * share));
    yield [`robots.txt cut at ${share}`, { ...page, robots: { ...robots, body, truncated: true } }, { ...page, robots: { ...robots, body } }];
  }
}

function* speedCuts(page: PageSnapshot): Generator<readonly [string, PageSnapshot]> {
  const speed = page.performance;
  if (!speed) return;
  const change = (changes: Partial<typeof speed>): PageSnapshot => ({ ...page, performance: { ...speed, ...changes } });
  const unpainted = { ...speed.vitals, lcp: null, cls: null, fcp: null };
  yield ['not measured', { ...page, performance: null }];
  yield ['loaded in the background', change({ loadedHidden: true, vitals: unpainted })];
  yield ['paint times unavailable', change({ paintUnavailable: true, vitals: unpainted })];
  for (const metric of ['lcp', 'cls', 'inp', 'fcp', 'ttfb'] as const) yield [`no ${metric}`, change({ vitals: { ...speed.vitals, [metric]: null } })];
  for (const length of lengths(speed.resources.length)) {
    const kept = speed.resources.slice(0, length);
    yield [`${length} requests, the buffer full`, change({ resources: kept, resourceTotal: length, bufferFull: true })];
    const rest = speed.resources.slice(length);
    const sum = (of: 'transfer' | 'encoded' | 'decoded') => rest.reduce((total, request) => total + request[of], 0);
    // Those past the list are still added up.
    yield [`${length} requests itemised`, change({ resources: kept, overflow: { transfer: sum('transfer'), encoded: sum('encoded'), decoded: sum('decoded'), weight: sum('transfer'), unavailable: rest.filter((request) => request.transfer === 0 && request.encoded === 0 && request.decoded === 0).length } })];
    yield [`request ${length} without its size`, change({ resources: swap(speed.resources, length, { ...speed.resources[length]!, transfer: 0, encoded: 0, decoded: 0 }) })];
  }
  yield ['far fewer requests than the page asks for', change({ resourceHints: 4_000 })];
  yield ['out of time before its scripts', { ...page, blockingScripts: { total: 0, urls: [], truncated: true }, partial: true }];
}

function* securityCuts(page: PageSnapshot): Generator<readonly [string, PageSnapshot]> {
  const { security } = page;
  const change = (changes: Partial<typeof security>): PageSnapshot => ({ ...page, security: { ...security, ...changes } });
  for (const kept of [...shorter(security.insecureResources), [...security.insecureResources]]) {
    yield [`${kept.length} http resources, the scan stopped`, change({ insecureResources: kept, insecureResourceTotal: kept.length, resourcesTruncated: true })];
    if (kept.length < security.insecureResources.length) yield [`${kept.length} http resources, at the limit`, change({ insecureResources: kept })];
  }
  for (const kept of [...shorter(security.metaCsp), security.metaCsp]) yield [`${kept.length} meta policies and one left out`, change({ metaCsp: kept, metaCspCut: true })];
  yield ['a referrer meta not looked at', change({ metaReferrer: null, metaReferrerCut: true })];
}

function* checkCuts(page: PageSnapshot): Generator<readonly [string, PageSnapshot]> {
  const { accessibility } = page;
  yield ['the accessibility check not run', { ...page, accessibility: null }];
  yield ['the accessibility answer rejected', { ...page, accessibility: 'invalid' }];
  if (accessibility && accessibility !== 'invalid')
    for (const kept of [...shorter(accessibility.violations), accessibility.violations]) {
      yield [`${kept.length} violations, out of time`, { ...page, accessibility: { ...accessibility, violations: kept, violationTotal: kept.length, partial: true } }];
      yield [`${kept.length} violations, at the limit`, { ...page, accessibility: { ...accessibility, violations: kept, violationTotal: accessibility.violationTotal + 1 } }];
    }
  yield ['no checks started', { ...page, checks: undefined }];
}

function* servedCuts(page: PageSnapshot): Generator<readonly [string, PageSnapshot]> {
  const state = page.served as Served;
  yield ['nothing fetched', { ...page, served: null }];
  yield ['the fetch on its way', { ...page, served: { status: 'pending' } }];
  yield ['the fetch failed', { ...page, served: { status: 'unavailable', reason: 'timeout', httpStatus: null, finalUrl: null } }];
  for (const [name, snapshot] of fieldCuts(state.snapshot)) {
    yield [`served ${name}`, { ...page, served: { ...state, snapshot } }];
    // A body cut at its size limit: the parse itself ran to the end of what there was, so its totals are of that.
    if (name.endsWith('out of time')) {
      const totals = Object.fromEntries(LISTS.flatMap(([key, total]) => (key in snapshot ? [[total, (snapshot as unknown as Record<string, unknown[]>)[key]!.length]] : [])));
      yield [`served ${name.replace('out of time', 'its body cut')}`, { ...page, served: { ...state, fetch: { ...state.fetch, truncated: true }, snapshot: { ...snapshot, ...totals, partial: false } } }];
    }
  }
}

/** Every way capture can leave something of `page` out, one at a time. */
export function cutsOf(page: PageSnapshot): Cut[] {
  const all: Iterable<readonly [string, PageSnapshot, PageSnapshot?]>[] = [fieldCuts(page), imageCuts(page), markupCuts(page), responseCuts(page), robotsCuts(page), speedCuts(page), securityCuts(page), checkCuts(page), servedCuts(page)];
  return all.flatMap((cuts) => [...cuts].map(([name, cut, truth]) => ({ name, page: cut, ...(truth ? { truth } : {}) })));
}
