// Spec: specs/seo-snapshot.spec.ts and specs/seo-javascript.schema.ts (what was left out of a value says so where the value is)
// Acceptance: specs/seo-rules.feature.md (What was read, capture-boundaries)
import { JSDOM } from 'jsdom';
import { describe, expect, test } from 'vitest';
import { auditCoverage, runAudit, type SeoAudit } from '@app/seo-core';
import { SECURITY_LIMITS } from '@app/specs/seo-compliance.spec';
import { VISIBLE_TEXT_BLOCKS, VISIBLE_TEXT_LIMITS } from '@app/specs/seo-content.spec';
import { ServedSnapshotSchema, type ServedSnapshot } from '@app/specs/seo-javascript.schema';
import { SERVED_PARSE_LIMITS } from '@app/specs/seo-javascript.spec';
import { EXTRACT_BUDGET_MS, ROBOTS_META_NAMES, SNAPSHOT_LIMITS as L, SOCIAL_TAGS, SOCIAL_URL_TAGS, type SnapshotLimits } from '@app/specs/seo-limits.spec';
import { PageSnapshotSchema, type ExtractedSnapshot, type PageSnapshot } from '@app/specs/seo-snapshot.spec';
import { okResponse, okRobots } from '../../../../../../packages/seo-core/src/__tests__/fixtures';
import { extractPage, type PageDocument } from '../extract';
import { extractSecurity, RESOURCE_SELECTOR, type SecurityDocument } from '../security-extract';
import { parseServedHtml, type ParseLimits } from '../served-parse';

const PAGE = 'https://example.com/guides/tea';
const encode = (html: string) => new TextEncoder().encode(html);

/** The page's DOM read by the extractor. */
function extract(html: string, { url = PAGE, limits = {} }: { url?: string; limits?: Partial<SnapshotLimits> } = {}): ExtractedSnapshot {
  const { document } = new JSDOM(html, { url }).window;
  const page = extractPage(document as unknown as PageDocument, { ...L, ...limits }, EXTRACT_BUDGET_MS, ROBOTS_META_NAMES, SOCIAL_TAGS, SOCIAL_URL_TAGS, 20, VISIBLE_TEXT_LIMITS.maxVisibleTextChars, VISIBLE_TEXT_BLOCKS) as ExtractedSnapshot;
  const snapshot = { ...page, security: extractSecurity(document as unknown as SecurityDocument, SECURITY_LIMITS, RESOURCE_SELECTOR) as ExtractedSnapshot['security'] };
  expect(PageSnapshotSchema.safeParse(snapshot).success).toBe(true);
  return snapshot;
}

/** The server's HTML parsed; `truncated`: the page went on after it. */
function parse(body: string | Uint8Array, truncated = false, { url = PAGE, limits = SERVED_PARSE_LIMITS }: { url?: string; limits?: ParseLimits } = {}): ServedSnapshot {
  const result = parseServedHtml({ url, contentType: 'text/html; charset=utf-8', body: typeof body === 'string' ? encode(body) : body, truncated }, limits);
  if (!result.ok) throw new Error(result.reason);
  expect(ServedSnapshotSchema.safeParse(result.snapshot).success).toBe(true);
  return result.snapshot;
}

/** The audit of a page rendered as `page` that the server sent as `snapshot`. */
function audited(page: ExtractedSnapshot, snapshot: ServedSnapshot, truncated = false): SeoAudit {
  const fetch = { url: page.url, finalUrl: page.url, status: 200, redirects: 0, bytes: 1, truncated, contentType: 'text/html', userAgent: null, durationMs: 1 };
  return runAudit({ ...page, response: okResponse({ url: page.url }), robots: okRobots(), served: { status: 'ready', fetch, snapshot } } as PageSnapshot);
}

/** The differences said between what the server sent and what is rendered. */
function differences({ javascript, findings }: SeoAudit): string[] {
  if (!('fields' in javascript)) return [javascript.status];
  return [
    ...javascript.fields.filter((field) => field.status !== 'same' && field.status !== 'unknown').map((field) => `${field.id}: ${field.served} / ${field.rendered}`),
    ...(['links', 'headings', 'structuredData'] as const).flatMap((id) => [...javascript[id].added, ...javascript[id].removed].map((item) => `${id}: ${item.label}`)),
    ...(javascript.verdict === null || javascript.verdict === 'independent' ? [] : [javascript.verdict]),
    ...findings.map((finding) => finding.ruleId).filter((id) => id.startsWith('js-')),
  ];
}

const paragraph = 'Green tea is steamed, then dried. '.repeat(3);
const HTML = `<!doctype html><html lang="en"><head><title>Tea &amp; 🍵 pots</title><meta name="description" content="How to brew."><meta name="robots" content="index, follow">
<link rel="canonical" href="${PAGE}"><link rel="alternate" hreflang="en" href="${PAGE}"><meta property="og:url" content="${PAGE}"><meta name="viewport" content="width=device-width">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Thing","name":"Tea"}</script></head>
<body><h1>Brewing <b>green</b> tea 🍵 at home</h1><p>${paragraph}<a href="/a" rel="nofollow">One <i>link</i></a></p><h2><img src="/pot.png" alt="A pot">Pots</h2>
<p>${paragraph}<a href="/b"><span></span>Two</a></p><noscript><p>None</p></noscript></body></html>`;

describe('capture-boundaries', () => {
  test('a page the server sent as it is, cut at any byte, is not one that changed', () => {
    const page = extract(HTML);
    const bytes = encode(HTML);
    expect(differences(audited(page, parse(HTML)))).toEqual([]);
    const said: string[] = [];
    for (let end = 0; end < bytes.length; end++) {
      const found = differences(audited(page, parse(bytes.slice(0, end), true), true));
      if (found.length > 0) said.push(`${HTML.slice(Math.max(0, end - 20), end)}| ${found.join(', ')}`);
    }
    expect(said).toEqual([]);
  });

  test('nor is one whose parse stopped at any node', () => {
    const page = extract(HTML);
    const { nodes } = parse(HTML);
    const said: string[] = [];
    for (let maxNodes = 1; maxNodes < nodes; maxNodes++) {
      const snapshot = parse(HTML, false, { limits: { ...SERVED_PARSE_LIMITS, maxNodes } });
      expect(snapshot.partial).toBe(true);
      const found = differences(audited(page, snapshot));
      if (found.length > 0) said.push(`${maxNodes} nodes: ${found.join(', ')}`);
    }
    expect(said).toEqual([]);
  });

  test('what was sent whole before the cut is still another title, canonical and heading', () => {
    const page = extract(HTML);
    const sent = HTML.replace('Tea &amp; 🍵 pots', 'Loading').replace(`href="${PAGE}"`, 'href="https://example.com/old"').replace('Brewing', 'Loading');
    for (const [until, id] of [['</title>', 'title'], ['href="https://example.com/old">', 'canonical'], ['</h1>', 'h1']] as const) {
      const at = sent.indexOf(until) + until.length;
      const found = differences(audited(page, parse(sent.slice(0, at), true), true));
      expect(found.some((entry) => entry.startsWith(`${id}: `)), id).toBe(true);
    }
    // One cut inside its title is one that starts another way.
    expect(differences(audited(page, parse('<title>Load', true), true))).toEqual(expect.arrayContaining(['js-title-changed']));
  });

  test('an address that a base could still move is not another one', () => {
    const based = `<base href="https://example.com/guides/"><link rel="canonical" href="tea"><link rel="alternate" hreflang="en" href="tea">`;
    const page = extract(`<!doctype html><title>Tea</title><!-- -->${based}<h1>Tea</h1>`, { url: 'https://example.com/' });
    const head = '<!doctype html><title>Tea</title><link rel="canonical" href="tea"><link rel="alternate" hreflang="en" href="tea">';
    const said = (html: string, truncated = true) => differences(audited(page, parse(html, truncated, { url: 'https://example.com/' }), truncated)).filter((entry) => /canonical|hreflang/.test(entry));
    // The base may follow what was read of the head.
    expect(said(head)).toEqual([]);
    // Not once the body was reached, nor where the page ends.
    expect(said(`${head}<body><p>Green tea`)).toEqual(expect.arrayContaining(['js-canonical-changed', expect.stringMatching(/^hreflang: /)]));
    expect(said(head, false)).toEqual(expect.arrayContaining(['js-canonical-changed']));
    // An address with its host is the one it is.
    expect(said(head.replaceAll('href="tea"', 'href="https://example.com/old"'))).toEqual(expect.arrayContaining(['js-canonical-changed', expect.stringMatching(/^hreflang: /)]));
    // The language is known all the same.
    expect(said(head.replace('hreflang="en"', 'hreflang="de"'))).toEqual([expect.stringMatching(/^hreflang: /)]);
  });

  test('an element cut inside says so', () => {
    const heading = (html: string, truncated = true) => parse(html, truncated).headings;
    expect(parse('<title>Halfway', true).titles).toEqual([{ text: 'Halfway', length: 7, truncated: true }]);
    expect(parse('<title>Halfway', false).titles).toEqual([{ text: 'Halfway', length: 7 }]);
    expect(parse('<title>Halfway</title>', true).titles).toEqual([{ text: 'Halfway', length: 7 }]);
    // Not the start of its end tag, of a character reference, or of a character.
    for (const tail of ['</', '</tit', '&am', '&#12']) expect(parse(`<title>Half${tail}`, true).titles, tail).toEqual([{ text: 'Half', length: 4, truncated: true }]);
    expect(parse(encode('<title>Pot 🍵').slice(0, -2), true).titles).toEqual([{ text: 'Pot', length: 3, truncated: true }]);
    expect(heading('<body><h1>One</h1><h2>Tw')).toEqual([{ level: 1, text: 'One' }, { level: 2, text: 'Tw', truncated: true }]);
    // Text may follow the image.
    expect(heading('<body><h1><img src="/a.png" alt="Pot">')).toEqual([{ level: 1, text: '', truncated: true }]);
    expect(heading('<body><h1><img src="/a.png" alt="Pot"></h1>')).toEqual([{ level: 1, text: 'Pot', imageOnly: true }]);
    expect(parse('<body><a href="/a"><b></b>', true).links[0]).toMatchObject({ text: '', textTruncated: true });
    expect(parse('<script type="application/ld+json">{"a":1}', true).jsonLd).toEqual([{ text: '{"a":1}', length: 7, truncated: true }]);
  });

  // ---- Each limit: one under, at it, one over ---------------------------------------------------------

  /** Whether each of `one under`, `at` and `one over` the limit is said to be cut, by the extractor and by the served parse. */
  function marks(max: number, html: (size: number) => string, read: (page: ExtractedSnapshot | ServedSnapshot) => boolean) {
    return [max - 1, max, max + 1].map((size) => {
      const page = html(size);
      const [rendered, sent] = [read(extract(page)), read(parse(page))];
      expect(sent).toBe(rendered);
      return rendered;
    });
  }
  const x = (n: number) => 'x'.repeat(n);
  const fill = (base: string, n: number) => base + x(n - base.length);
  const cut = (value: { readonly text: string; readonly length: number; readonly truncated?: true } | undefined) => value!.truncated === true || value!.length > [...value!.text].length;

  test.each<[string, number, (size: number) => string, (page: ExtractedSnapshot | ServedSnapshot) => boolean]>([
    ['title', L.maxTextChars, (n) => `<title>${x(n)}</title>`, (page) => cut(page.titles[0])],
    ['title of two-unit characters', L.maxTextChars / 2, (n) => `<title>${'🍵'.repeat(n)}</title>`, (page) => cut(page.titles[0])],
    ['description', L.maxTextChars, (n) => `<meta name="description" content="${x(n)}">`, (page) => cut(page.metaDescriptions[0])],
    ['robots meta', L.maxAttributeChars, (n) => `<meta name="robots" content="${x(n)}">`, (page) => page.metaRobots[0]!.truncated === true],
    ['canonical as written', L.maxUrlChars, (n) => `<link rel="canonical" href="${fill('https://example.com/', n)}">`, (page) => page.canonicals[0]!.truncated === true],
    ['canonical as resolved', L.maxUrlChars, (n) => `<link rel="canonical" href="/${x(n - 'https://example.com/'.length)}">`, (page) => page.canonicals[0]!.truncated === true],
    ['og:url', L.maxUrlChars, (n) => `<meta property="og:url" content="${fill('https://example.com/', n)}">`, (page) => page.truncatedFields?.includes('ogUrl') === true],
    ['lang', L.maxLangChars, (n) => `<html lang="${x(n)}">`, (page) => page.truncatedFields?.includes('lang') === true],
    ['viewport', L.maxAttributeChars, (n) => `<meta name="viewport" content="${x(n)}">`, (page) => page.truncatedFields?.includes('viewport') === true],
    ['hreflang', L.maxHreflangChars, (n) => `<head><link rel="alternate" hreflang="${x(n)}" href="/"></head>`, (page) => page.hreflang[0]!.hreflangTruncated === true],
    ['hreflang address', L.maxUrlChars, (n) => `<head><link rel="alternate" hreflang="en" href="${fill('https://example.com/', n)}"></head>`, (page) => page.hreflang[0]!.hrefTruncated === true],
    ['heading', L.maxHeadingChars, (n) => `<h1>${x(n)}</h1>`, (page) => page.headings[0]!.truncated === true],
    ['heading of images', L.maxHeadingChars, (n) => `<h1><img src="/a.png" alt="${x(n)}"></h1>`, (page) => page.headings[0]!.truncated === true],
    ['link address', L.maxUrlChars, (n) => `<a href="${fill('https://example.com/', n)}">a</a>`, (page) => page.links[0]!.hrefTruncated === true],
    ['link rel', L.maxAttributeChars, (n) => `<a href="/" rel="${x(n)}">a</a>`, (page) => page.links[0]!.relTruncated === true],
    ['link text, by its nodes', L.maxElementTextVisits, (n) => `<a href="/">${'<b></b>'.repeat(n)}</a>`, (page) => page.links[0]!.textTruncated === true],
    ['image alt', L.maxAltChars, (n) => `<img src="/a.png" alt="${x(n)}">`, (page) => cut(page.images[0]!.alt!)],
    ['JSON-LD', L.maxJsonLdChars, (n) => `<script type="application/ld+json">"${x(n - 2)}"</script>`, (page) => page.jsonLd[0]!.length > page.jsonLd[0]!.text.length],
  ])('%s: one under, at and one over its limit', (_name, max, html, read) => {
    expect(marks(max, html, read)).toEqual([false, false, true]);
  });

  test('image and page addresses: one under, at and one over their limit', () => {
    const at = (n: number) => fill('https://example.com/', n);
    const sizes = [L.maxUrlChars - 1, L.maxUrlChars, L.maxUrlChars + 1];
    expect(sizes.map((n) => extract(`<img src="${at(n)}">`).images[0]!.srcTruncated === true)).toEqual([false, false, true]);
    expect(sizes.map((n) => extract('<p>Tea', { url: at(n) }).truncatedFields?.includes('url') === true)).toEqual([false, false, true]);
  });

  test('each list: one under, at and one over its limit', () => {
    const limits = { maxRepeated: 3, maxHeadings: 3, maxLinks: 3, maxImages: 3, maxHreflang: 3, maxJsonLdBlocks: 3 };
    const html = (n: number) => `<head>${'<title>T</title><meta name="description" content="D"><meta name="robots" content="index"><link rel="canonical" href="/"><link rel="alternate" hreflang="en" href="/"><script type="application/ld+json">{}</script>'.repeat(n)}</head><body>${'<h2>H</h2><a href="/">a</a><img src="/a.png" alt="">'.repeat(n)}`;
    const left = (n: number) => {
      const page = extract(html(n), { limits });
      return [page.titleTotal - page.titles.length, page.metaDescriptionTotal - page.metaDescriptions.length, page.metaRobotsTotal! - page.metaRobots.length, page.canonicalTotal - page.canonicals.length, page.hreflangTotal - page.hreflang.length, page.jsonLdTotal - page.jsonLd.length, page.headingTotal - page.headings.length, page.linkTotal - page.links.length, page.imageTotal - page.images.length];
    };
    expect([2, 3, 4].map(left)).toEqual([Array(9).fill(0), Array(9).fill(0), Array(9).fill(1)]);
  });

  // ---- What the time ran out on ---------------------------------------------------------------------------

  /** `html` read by the extractor with its time running out when `when` says so. */
  function late(html: string, when: (document: Document, late: () => void) => void, limits: Partial<SnapshotLimits> = {}): ExtractedSnapshot {
    const { document } = new JSDOM(html, { url: PAGE }).window;
    const now = performance.now.bind(performance);
    let over = 0;
    performance.now = () => now() + over;
    try {
      when(document, () => (over = 10 * EXTRACT_BUDGET_MS));
      const page = extractPage(document as unknown as PageDocument, { ...L, ...limits }, EXTRACT_BUDGET_MS, ROBOTS_META_NAMES, SOCIAL_TAGS, SOCIAL_URL_TAGS) as ExtractedSnapshot;
      const snapshot = { ...page, security: extractSecurity(document as unknown as SecurityDocument, SECURITY_LIMITS, RESOURCE_SELECTOR) as ExtractedSnapshot['security'] };
      expect(PageSnapshotSchema.safeParse(snapshot).success).toBe(true);
      return snapshot;
    } finally {
      performance.now = now;
    }
  }
  const found = (page: ExtractedSnapshot) => {
    const audit = audited(page, parse(HTML));
    return { rules: audit.findings.map((finding) => finding.ruleId), inputs: auditCoverage(audit).inputs };
  };

  test('lists finished before the time ran out are whole', () => {
    // Out of time as the text is walked: after every list.
    const page = late('<h2>Only one</h2><a href="/a"></a><img src="/a.png"><p>Tea</p>', (document, over) => {
      const walk = document.createTreeWalker.bind(document);
      document.createTreeWalker = (root, ...rest) => {
        if (root === document.body) over();
        return walk(root, ...rest);
      };
    });
    expect(page).toMatchObject({ partial: true, textTruncated: true, headingTotal: 1, linkTotal: 1 });
    expect(page.headingsTruncated).toBeUndefined();
    const { rules, inputs } = found(page);
    expect(rules).toEqual(expect.arrayContaining(['h1-missing', 'links-empty-anchor', 'images-missing-alt']));
    expect(rules).not.toContain('content-thin');
    for (const input of ['headings', 'links', 'images', 'hreflang', 'schema', 'blockingScripts'] as const) expect(inputs[input].read, input).toBe('full');
    expect(inputs.text.read).not.toBe('full');
  });

  test('a list the time ran out in is not', () => {
    const page = late('<h2>One</h2><h2>Two</h2><h1>Three</h1>', (document, over) => {
      const second = document.querySelectorAll('h2')[1]!;
      const closest = second.closest.bind(second);
      second.closest = ((selector: string) => (over(), closest(selector))) as typeof second.closest;
    });
    expect(page.headingsTruncated).toBe(true);
    const { rules, inputs } = found(page);
    expect(rules).not.toContain('h1-missing');
    expect(inputs.headings.read).toBe('part');
  });

  test('scripts not all looked at are said to be', () => {
    const page = late('<head><script src="/a.js"></script><script src="/b.js"></script></head>', (document, over) => {
      const first = document.querySelector('script')!;
      const read = first.getAttribute.bind(first);
      first.getAttribute = (name) => (over(), read(name));
    });
    expect(page.blockingScripts).toMatchObject({ total: 1, truncated: true });
    expect(found(page).inputs.blockingScripts.read).toBe('part');
  });

  test('an empty link whose rel was cut is an empty link', () => {
    const rel = `${'noopener '.repeat(40)}nofollow`;
    const page = extract(`<a href="/a" rel="${rel}"></a>`);
    expect(page.links[0]).toMatchObject({ text: '', relTruncated: true });
    const { rules, inputs } = found(page);
    expect(rules).toContain('links-empty-anchor');
    expect([inputs.links.read, inputs.linkText.read, inputs.linkRel.read]).toEqual(['full', 'full', 'part']);
    // A rel cut inside its last word does not say nofollow; one cut right after the word does.
    const [inside, after] = [8, 9].map((room) => `${x(L.maxAttributeChars - room)} nofollow`) as [string, string];
    expect(extract(`<a href="/a" rel="${after} me">a</a>`).links[0]).toMatchObject({ rel: after, relTruncated: true });
    expect(found(extract(`<a href="/a" rel="${after} me">a</a>`)).rules).toContain('links-nofollow');
    expect(found(extract(`<a href="/a" rel="${after}">a</a>`)).rules).toContain('links-nofollow');
    expect(found(extract(`<a href="/a" rel="${inside}">a</a>`)).rules).not.toContain('links-nofollow');
    // So does a robots meta.
    const robots = `${x(L.maxAttributeChars - 9)}, noindex`;
    expect(found(extract(`<meta name="robots" content="${robots}, noarchive">`)).rules).toContain('robots-noindex');
    expect(parse(`<meta name="robots" content="${robots}, noarchive">`).metaRobots).toEqual([{ name: 'robots', content: robots, truncated: true }]);
  });

  // Review round 5: no value is trimmed or split before it is cut.
  test('a value past what is looked at of it is cut', () => {
    const budget = L.maxAttributeChars * 4;
    const read = (html: string) => {
      const [rendered, sent] = [extract(html), parse(html)];
      const said = (page: ExtractedSnapshot | ServedSnapshot) => ({ link: [page.links[0]!.rel, page.links[0]!.relTruncated], robots: page.metaRobots });
      expect(said(sent)).toEqual(said(rendered));
      return said(rendered);
    };
    const link = (rel: string) => read(`<meta name="robots" content="${rel}"><a href="/a" rel="${rel}">a</a>`);
    const spaces = (n: number) => ' '.repeat(n);
    // Up to the budget what the value says is known, spaces and all.
    expect(link(`nofollow${spaces(budget - 8)}`)).toEqual({ link: ['nofollow', undefined], robots: [{ name: 'robots', content: 'nofollow' }] });
    // One more and the rest was not looked at.
    expect(link(`nofollow${spaces(budget - 7)}`)).toEqual({ link: ['nofollow', true], robots: [{ name: 'robots', content: 'nofollow', truncated: true }] });
    expect(link(`${spaces(budget)}nofollow`)).toEqual({ link: ['', true], robots: [{ name: 'robots', content: '', truncated: true }] });
    // Nor are the names of an item.
    const names = L.maxSchemaNameChars * L.maxItemTypes;
    const item = (type: string) => extract(`<div itemscope itemtype="${type}"></div>`).microdata[0]!;
    expect(item(`Thing${spaces(names - 5)}`)).toEqual(expect.not.objectContaining({ truncated: true }));
    expect(item(`Thing${spaces(names)}`)).toMatchObject({ types: ['Thing'], truncated: true });
    expect(item(Array.from({ length: L.maxItemTypes + 1 }, (_, i) => `T${i}`).join(' '))).toMatchObject({ truncated: true });
  });

  test('an image whose size could not be told is not one without', () => {
    const image = (css: string, limits: Partial<SnapshotLimits>) => {
      const { document } = new JSDOM(`<style>${css}</style><img src="/a.png" alt="">`, { url: PAGE }).window;
      document.images[0]!.getBoundingClientRect = () => ({ left: 0, top: 0, width: 10, height: 10, right: 10, bottom: 10, x: 0, y: 0, toJSON: () => ({}) });
      return extractPage(document as unknown as PageDocument, { ...L, ...limits }, EXTRACT_BUDGET_MS, ROBOTS_META_NAMES, SOCIAL_TAGS, SOCIAL_URL_TAGS) as ExtractedSnapshot;
    };
    const css = '.a { color: red } .b { color: red } img { width: 10px; height: 10px }';
    expect(image(css, { maxSizingRules: 3 }).images[0]).toMatchObject({ cssSized: true });
    expect(image(css, { maxSizingRules: 2 }).images[0]).toMatchObject({ cssSized: false, unread: ['cssSized'] });
    expect(image('.a { color: red }', { maxSizingRules: 2 }).images[0]!.unread).toBeUndefined();
  });

  test('a page read whole, every value just under its limit, is read in full', () => {
    const url = fill('https://example.com/', L.maxUrlChars);
    const page = `<!doctype html><html lang="en"><head><title>${x(L.maxTextChars)}</title><meta name="description" content="${x(L.maxTextChars)}"><link rel="canonical" href="${url}"><meta property="og:url" content="${url}">
      <link rel="alternate" hreflang="en" href="${url}"><meta name="viewport" content="width=device-width, ${x(200)}"></head><body><h1>${x(L.maxHeadingChars)}</h1><a href="${url}">a</a></body></html>`;
    const audit = audited(extract(page, { url }), parse(page, false, { url }));
    expect('fields' in audit.javascript && audit.javascript.fields.every((field) => field.status === 'same' && field.servedWhole && field.renderedWhole)).toBe(true);
    expect(audit.javascript.status).toBe('identical');
    const { inputs } = auditCoverage(audit);
    for (const input of ['url', 'title', 'description', 'canonical', 'canonicalUrl', 'ogUrl', 'headings', 'headingText', 'links', 'linkText', 'linkRel', 'hreflang', 'compared'] as const) expect(inputs[input].read, input).toBe('full');
  });
});
