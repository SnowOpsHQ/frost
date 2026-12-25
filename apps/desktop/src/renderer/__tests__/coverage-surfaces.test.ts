// @vitest-environment jsdom
// Acceptance: specs/seo-rules.feature.md (What was read), specs/seo-sidebar.feature.md (Overview and On-Page; rail-statuses)
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { auditCoverage, runAudit, type AuditCoverage, type JavascriptComparison, type PageSnapshot, type SeoAudit } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { IDLE_A11Y_RUN } from '@app/specs/seo-compliance.spec';
import { SEO_CATEGORIES, type SeoCategory } from '@app/specs/seo-rules.spec';
import { SEO_PANELS } from '@app/specs/seo-sidebar.spec';
import { SNAPSHOT_LIMITS } from '@app/specs/seo-snapshot.spec';
import { okResponse } from '../../../../../packages/seo-core/src/__tests__/fixtures';
import { collectedSnapshot, COVERAGE_CASES } from '../../../../../packages/seo-core/src/__tests__/coverage-cases';
import { a11yView } from '../compliance-view';
import { aiTileView } from '../ai-readiness-view';
import { checkAreas, checkLegend, railStatuses } from '../overview-view';

vi.mock('../hooks/useSerp', () => ({ serpActions: {}, useIntentState: () => ['off', () => {}], useProbes: () => null }));
// Main has answered: nothing was checked.
vi.mock('../hooks/useChecks', async () => {
  const { IDLE_HREFLANG_RUN, IDLE_LINK_RUN, IDLE_SITEMAP_RUN } = await import('@app/specs/seo-checks.spec');
  return { useChecks: (tabId: number) => ({ version: 1, tabId, url: '', links: IDLE_LINK_RUN, sitemaps: IDLE_SITEMAP_RUN, hreflang: IDLE_HREFLANG_RUN }), checksActions: {} };
});
vi.mock('../ipc', () => {
  const never = () => new Promise<never>(() => undefined);
  const procedure: unknown = new Proxy(() => undefined, { get: (_target, key) => (key === 'then' ? undefined : key === 'query' || key === 'mutate' ? never : procedure) });
  return { ipc: procedure, actions: {} };
});
vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
const { OnPage } = await import('../components/seo/OnPage');
const { Overview } = await import('../components/seo/Overview');
const { Links } = await import('../components/seo/Links');
const { Images } = await import('../components/seo/Images');
const { Schema } = await import('../components/seo/Schema');
const { Speed } = await import('../components/seo/Speed');
const { Compliance } = await import('../components/seo/Compliance');
const { JavaScript } = await import('../components/seo/JavaScript');
const { Indexability } = await import('../components/seo/Indexability');
const { SnippetEditor } = await import('../components/seo/SnippetEditor');
const { IssuesPanel } = await import('../components/devtools/IssuesPanel');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// What frost read, as the reader sees it: the table of `coverage-cases.ts` (each field that says
// something was cut, late or missing, alone on a page that is otherwise read whole) against every
// surface that gives an area's result.

const TAB = { id: 1, url: 'https://example.com/guides/seo-basics', documentSeq: 1, title: '', loading: false, error: null, crashed: false, highlight: 'off' } as unknown as TabState;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const view = (audit: SeoAudit) => a11yView(IDLE_A11Y_RUN, audit.compliance.accessibility);
const onPage = (audit: SeoAudit) => {
  act(() => root.render(createElement(OnPage, { audit, tab: TAB, shortcut: () => undefined })));
  return [...host.querySelectorAll('details')].map((row) => [...row.querySelectorAll('.sheet-section-answer, .sheet-section-body')].map((part) => part.textContent).join(' | ')).join('\n');
};
const overview = (audit: SeoAudit) => {
  act(() => root.render(createElement(Overview, { audit, tab: TAB, accessibility: view(audit), onOpenPanel: () => undefined })));
  return host;
};
/** Everything On-Page and the search preview say of something the page lacks. */
const ABSENT = /\bNo (?:H1|title|canonical|meta description|description|headings|images|visible)|no title|Not set|robots not set|\bMissing\b|\bEmpty\b|(?<![\d,])0 (?:characters|words|internal)/;

describe('what was read, on every surface', () => {
  test('coverage-surfaces-pass-a-page-read-whole', () => {
    const audit = runAudit(collectedSnapshot());
    const areas = checkAreas(audit, view(audit));
    expect(areas.every((area) => area.status === 'pass')).toBe(true);
    expect(checkLegend(areas)).toEqual([{ status: 'pass', text: '19 passed' }]);
    expect(Object.values(railStatuses({ status: 'ready', url: audit.url, audit })).every((status) => status === 'pass')).toBe(true);
    expect(onPage(audit)).not.toMatch(/not read|part read|first|not counted|not checked/i);
    expect(overview(audit).querySelector('[data-testid="seo-all-clear"]')!.textContent).toBe('Every on-page check passed.');
    act(() => root.render(createElement(IssuesPanel, { audit: { status: 'ready', url: audit.url, audit }, tab: TAB } as never)));
    expect(host.querySelector('[data-testid="devtools-issues-none"]')!.textContent).toBe('No issues: every check passed.');
  });

  test.each(COVERAGE_CASES.map((entry) => [`${entry.fields[0]} (${entry.what})`, entry] as const))('coverage-surfaces-agree: %s', (_name, { change, areas: unread }) => {
    const audit = runAudit(collectedSnapshot(change));
    const areas = checkAreas(audit, view(audit));
    const read = auditCoverage(audit).areas;

    // Overview: the strip, its legend, the Checks list and the all-clear line.
    for (const area of areas) {
      expect(area.notRun, area.id).toBe(read[area.id].why);
      if (unread.includes(area.id)) {
        expect(area.status, area.id).not.toBe('pass');
        expect(area.result, area.id).not.toMatch(/passed/);
        expect(area.result, area.id).toContain(area.notRun);
      } else if (area.count === 0) expect(area.status, area.id).toBe('pass');
    }
    const passed = checkLegend(areas).find((entry) => entry.status === 'pass');
    expect(passed?.text).toBe(`${areas.filter((area) => area.status === 'pass').length} passed`);
    const page = overview(audit);
    for (const id of unread) expect(page.querySelector(`[data-category="${id}"]`)!.textContent, id).not.toMatch(/passed/);
    expect(page.textContent).not.toContain('Every on-page check passed.');
    expect(page.querySelector('[data-testid="seo-preview"]')!.textContent).not.toMatch(ABSENT);

    // The SEO Rail: no check mark on a panel one of whose areas was not read whole.
    const rail = railStatuses({ status: 'ready', url: audit.url, audit });
    for (const panel of SEO_PANELS) if (panel.available && panel.categories.some((id) => unread.includes(id as never))) expect(rail[panel.id], panel.id).not.toBe('pass');
    for (const panel of SEO_PANELS) if (panel.available && panel.categories.length > 0 && panel.categories.every((id) => read[id].read === 'full')) expect(rail[panel.id], panel.id).not.toBe('unchecked');

    // AI readiness: its count is its marks'.
    const tile = aiTileView(audit, null);
    const run = tile.marks.filter((mark) => mark.status !== 'unchecked').length;
    expect(tile.basis).toMatch(run < 3 ? /./ : new RegExp(`\\b${run} of ${tile.marks.length} run`));
    if (unread.includes('javascript')) expect(['unchecked', 'warning']).toContain(tile.marks.find((mark) => mark.id === 'served-content')!.status);

    // On-Page: nothing the page has is said to be missing, nor what was not read counted as none.
    expect(onPage(audit)).not.toMatch(ABSENT);

    // DevTools' issues.
    act(() => root.render(createElement(IssuesPanel, { audit: { status: 'ready', url: audit.url, audit }, tab: TAB } as never)));
    expect(host.textContent).not.toMatch(/every check passed/);
  });

  // What On-Page says of a part, in its own words.
  test('on-page-words-for-what-was-not-read', () => {
    const say = (change: Partial<PageSnapshot>) => onPage(runAudit(collectedSnapshot(change)));
    const head = say({ partial: true, titles: [], titleTotal: 1, metaDescriptions: [], metaDescriptionTotal: 1, canonicals: [], canonicalTotal: 1, metaRobots: [], metaRobotsTotal: 1 });
    expect(head).toContain('Title and description not read');
    expect(head).toContain('Canonical not read, robots not read');
    expect(host.querySelector('[data-testid="seo-fact-title-length"]')).toBeNull();
    expect(host.querySelector('[data-testid="seo-fact-canonical"]')!.textContent).toBe('Not read');
    expect(host.querySelector('[data-testid="seo-fact-robots"]')!.textContent).toBe('Not read');
    // One of them only.
    expect(say({ partial: true, metaDescriptions: [], metaDescriptionTotal: 1 })).toContain('Description not read');
    // Five headings, none of them read; and an H1 may follow the first 300.
    expect(say({ partial: true, headings: [], headingTotal: 5, headingsTruncated: true })).toContain('5 headings · not read');
    expect(say({ headings: Array.from({ length: 300 }, () => ({ level: 2, text: 'More' })), headingTotal: 900 })).toContain('300 H2 in the first 300');
    // Robots metas past those kept: what is shown is said to be a part.
    expect(say({ metaRobotsTotal: 9 })).toContain('robots set in part');
    expect(host.querySelector('[data-testid="seo-fact-robots"]')!.closest('.seo-row')!.textContent).toContain('1 of 9 read');
  });

  // The other panels: every heading, answer, mark's words, count and empty line that calls an area clean, or something of the
  // page's missing. `on`: a page on which it is true. Each is said there, and never where a case leaves
  // something it takes to say it (`reads`) not read whole.
  interface Claim {
    readonly words: RegExp;
    /** What it takes to say it: everything an area reads, only some of it, or what the function says was read whole. */
    readonly reads: SeoCategory | readonly (keyof AuditCoverage['inputs'])[] | ((comparison: JavascriptComparison) => boolean);
    readonly on?: Partial<PageSnapshot>;
  }
  const none = () => undefined;
  const LINK = collectedSnapshot().links[0]!;
  const SERVED = collectedSnapshot().served as Extract<NonNullable<PageSnapshot['served']>, { status: 'ready' }>;
  const PANELS: readonly { readonly name: string; readonly element: (audit: SeoAudit) => ReactElement; readonly claims: readonly Claim[] }[] = [
    {
      name: 'Links',
      element: (audit) => createElement(Links, { audit, audited: true, tab: TAB }),
      claims: [
        { reads: ['links'], words: /This page has no links/, on: { links: [], linkTotal: 0 } },
        { reads: ['links'], words: /No destinations to check(?! in)/, on: { links: [{ ...LINK, href: 'mailto:a@b.example', scheme: 'mailto:', kind: 'other' }], linkTotal: 1 } },
        { reads: ['links'], words: /Nothing to fix · /, on: { links: [{ ...LINK, rel: 'nofollow' }], linkTotal: 1 } },
      ],
    },
    {
      name: 'Images',
      element: (audit) => createElement(Images, { audit, tab: TAB }),
      claims: [
        { reads: ['images'], words: /This page has no images/, on: { images: [], imageTotal: 0 } },
        { reads: ['images'], words: /None(?! in)/ },
        { reads: 'images', words: /No problems found in \d+ images?(?!s|,| read)/, on: { images: [collectedSnapshot().images[0]!], imageTotal: 1 } },
      ],
    },
    {
      name: 'Schema',
      element: (audit) => createElement(Schema, { audit, tab: TAB } as never),
      claims: [
        { reads: 'schema', words: /looks valid/ },
        { reads: 'schema', words: /JSON-LD only/, on: { microdata: [], microdataTotal: 0, rdfa: [], rdfaTotal: 0 } },
        { reads: 'schema', words: /This page has no JSON-LD/, on: { jsonLd: [], jsonLdTotal: 0, microdata: [], microdataTotal: 0, rdfa: [], rdfaTotal: 0 } },
      ],
    },
    {
      name: 'Page Speed',
      element: (audit) => createElement(Speed, { audit, tab: TAB } as never),
      claims: [
        { reads: 'performance', words: /No speed issues on this visit/ },
        { reads: 'performance', words: /IssuesNone(?! in)/ },
        { reads: ['requests'], words: /Requests\d+ · / },
        { reads: ['sizes'], words: /Page weight[\d.,]+ (?:B|kB|MB)(?!\+)/ },
        { reads: ['itemised'], words: /% of requests, \d+% of bytes/ },
        { reads: ['itemised'], words: /Largest files\d+(?! with| in)/ },
      ],
    },
    {
      name: 'Compliance',
      element: (audit) => createElement(Compliance, { audit, tab: TAB, run: IDLE_A11Y_RUN }),
      claims: [
        { reads: 'security', words: /SecuritySecure/ },
        { reads: 'security', words: /no mixed content or risky settings\./ },
        { reads: ['hsts', 'cspSet', 'csp', 'nosniff', 'framing', 'referrer'], words: /No (?:other )?security header to fix(?! in)/ },
      ],
    },
    {
      name: 'JavaScript',
      element: (audit) => createElement(JavaScript, { audit, tab: TAB }),
      claims: [
        { reads: ({ fields }) => fields.every((field) => field.servedWhole && field.renderedWhole), words: /fields match(?!, \d+ not read)|Same on both sides/ },
        { reads: ['comparedLinks'], words: /\d different web address/ },
        // Added is known where the served side is whole, however much more the page has.
        { reads: ({ links }) => links.servedWhole, words: /Added by JavaScript/, on: { served: { ...SERVED, snapshot: { ...SERVED.snapshot, links: [], linkTotal: 0 } } } },
      ],
    },
    {
      name: 'Indexability',
      element: (audit) => createElement(Indexability, { audit, audited: true, tab: TAB, shortcut: none } as never),
      claims: [
        { reads: ['robotsMeta'], words: /No robots meta tag|Meta robotsNone/, on: { metaRobots: [], metaRobotsTotal: 0 } },
        { reads: ['canonical'], words: /No canonical(?! read)|CanonicalNone/, on: { canonicals: [], canonicalTotal: 0 } },
        { reads: ['hreflang', 'linkHeader'], words: /Does not list itself|No x-default/, on: { hreflang: [{ hreflang: 'de', href: 'https://example.com/de', resolved: 'https://example.com/de' }], hreflangTotal: 1 } },
        { reads: ['hreflang', 'linkHeader'], words: /No hreflang annotations/, on: { hreflang: [], hreflangTotal: 0 } },
        { reads: ['status', 'xRobots', 'robotsMeta', 'effectiveCanonical', 'robotsTxt'], words: /The signals checked on this page permit indexing/ },
      ],
    },
    {
      name: 'Search preview',
      element: (audit) => createElement(SnippetEditor, { audit, tab: TAB, notes: { drafts: [] }, flash: none, hidden: false } as never),
      claims: [
        { reads: ['title'], words: /No title/, on: { titles: [], titleTotal: 0 } },
        { reads: ['description'], words: /No description/, on: { metaDescriptions: [], metaDescriptionTotal: 0 } },
      ],
    },
  ];
  test.each(PANELS.flatMap(({ name, element, claims }) => claims.map((claim) => [`${name}: ${claim.words.source}`, element, claim] as const)))('coverage-panels-claim-only-what-was-read: %s', async (_name, element, { reads, words, on }) => {
    const said = async (audit: SeoAudit) => {
      await act(async () => root.render(element(audit)));
      return host.textContent!;
    };
    expect(await said(runAudit(collectedSnapshot(on)))).toMatch(words);
    let unread = 0;
    for (const { what, change } of COVERAGE_CASES) {
      const audit = runAudit(collectedSnapshot({ ...on, ...change }));
      const { inputs, areas } = auditCoverage(audit);
      const report = audit.javascript;
      const whole = typeof reads === 'string' ? areas[reads].read === 'full' : typeof reads === 'function' ? 'fields' in report && reads(report) : reads.every((input) => inputs[input].read === 'full');
      if (whole) continue;
      unread += 1;
      expect.soft(await said(audit), what).not.toMatch(words);
    }
    expect(unread).toBeGreaterThan(0);
  });

  // Review round 5: a script and an image over http, and a policy that may upgrade them not read.
  test('compliance-panel-of-an-upgrade-not-known', () => {
    const insecure = { ...collectedSnapshot().security, insecureResources: [{ kind: 'script', url: 'http://cdn.example/a.js', tag: 'script' }, { kind: 'image', url: 'http://cdn.example/a.png', tag: 'img' }], insecureResourceTotal: 2 } as PageSnapshot['security'];
    const text = (change: Partial<PageSnapshot>) => {
      act(() => root.render(createElement(Compliance, { audit: runAudit(collectedSnapshot({ security: insecure, ...change })), tab: TAB, run: IDLE_A11Y_RUN })));
      return host.textContent!;
    };
    expect(text({})).toMatch(/Not secure.*Blocked by browsers.*Upgraded or blocked/);
    const unread = text({ response: okResponse({ source: 'navigation', headersAvailable: false, headers: [] }) });
    expect(unread).not.toMatch(/SecuritySecure|Not secure|o mixed content|Blocked by browsers|Upgraded or blocked/);
    expect(host.querySelector('[data-testid="seo-security-verdict"]')!.getAttribute('data-verdict')).toBe('unknown');
    expect(host.querySelector('[data-testid="seo-security-verdict-label"]')!.textContent).toBe('Unknown');
    expect(host.querySelector('[data-testid="seo-security-signal-mixed"] .step-note')!.textContent).toBe('2 http addresses, not known whether upgraded.');
    expect(host.querySelector<HTMLElement>('[data-testid="seo-security-signal-mixed"]')!.dataset.tone).toBe('muted');
    // Both are listed, under the one thing that can be said of them.
    const card = host.querySelector('[data-testid="seo-mixed"]')!;
    expect([...card.querySelectorAll('.seo-index-sub')].map((el) => el.textContent)).toEqual(['What browsers do with these is not known']);
    expect([...card.querySelectorAll('[data-testid="seo-mixed-url"]')].map((el) => el.textContent)).toEqual(['http://cdn.example/a.js', 'http://cdn.example/a.png']);
    expect([...card.querySelectorAll('.seo-flag-chip')].map((el) => el.getAttribute('data-tone'))).toEqual(['muted', 'muted']);
  });

  // Review round 3: one German alternate, no canonical in the HTML, and headers frost never saw, or saw a part of.
  test('indexability-panel-of-headers-not-read', () => {
    const german = { hreflang: [{ hreflang: 'de', href: 'https://example.com/de', resolved: 'https://example.com/de' }], hreflangTotal: 1, canonicals: [], canonicalTotal: 0 };
    const text = (response: PageSnapshot['response']) => {
      act(() => root.render(createElement(Indexability, { audit: runAudit(collectedSnapshot({ ...german, response })), audited: true, tab: TAB } as never)));
      return host.textContent!;
    };
    const claims = [/No canonicalNone/, /Link headerNot set/, /no X-Robots-Tag header/, /Not sent\./, /Language alternativesWarning: 1(?!, read in part)/, /Does not list itself/, /No x-default/];
    for (const claim of claims) expect(text(okResponse())).toMatch(claim);
    for (const response of [null, okResponse({ source: 'navigation', headersAvailable: false, headers: [] }), okResponse({ headersDropped: ['link', 'x-robots-tag'] })]) {
      for (const claim of claims) expect(text(response)).not.toMatch(claim);
      expect(host.textContent).toContain('Language alternatives1, read in part');
    }
    expect(host.querySelector('[data-testid="seo-index-headers-cut"]')!.textContent).toBe('Read in part: link, x-robots-tag.');
    // Nine values, noindex among those read: said as before.
    const noindex = okResponse({ headers: [...okResponse().headers, { name: 'x-robots-tag', value: 'noindex' }], headersDropped: ['x-robots-tag'] });
    expect(text(noindex)).toContain('Indexing blockednoindexAsked for by the X-Robots-Tag header');
  });

  // Review round 4: an address cut at its limit, the same as this page's as far as it was read.
  test('indexability-panel-of-a-cut-address', () => {
    const url = `https://example.com/${'a'.repeat(3000)}`;
    const cut = url.slice(0, SNAPSHOT_LIMITS.maxUrlChars);
    const text = (truncated: boolean) => {
      const canonicals = [{ href: truncated ? cut : url.slice(0, 2000), resolved: truncated ? cut : url.slice(0, 2000), ...(truncated ? { truncated: true as const } : {}) }];
      const hreflang = [{ hreflang: 'en', href: canonicals[0]!.href, resolved: canonicals[0]!.resolved, ...(truncated ? { hrefTruncated: true as const } : {}) }];
      const page = truncated ? { url: cut, truncatedFields: ['url' as const] } : { url: url.slice(0, 2000) };
      act(() => root.render(createElement(Indexability, { audit: runAudit(collectedSnapshot({ ...page, canonicals, canonicalTotal: 1, hreflang, hreflangTotal: 1 })), audited: true, tab: TAB } as never)));
      return host.textContent!;
    };
    for (const claim of [/Points to this page/, /Canonical is this page/, /Lists itself/]) {
      expect(text(false)).toMatch(claim);
      expect(text(true)).not.toMatch(claim);
    }
    expect(host.querySelector('[data-testid="seo-index-canonical-state"]')!.textContent).toBe('Read in part');
    expect(host.textContent).not.toContain('Does not list itself');
    // Every annotation was read, so one that is missing is.
    expect(host.textContent).toContain('No x-default');
  });

  test('indexability-panel-of-a-cut-language-code', () => {
    const pills = (change: object) => {
      const hreflang = [{ hreflang: 'de', href: 'https://example.com/de', resolved: 'https://example.com/de', ...change }];
      act(() => root.render(createElement(Indexability, { audit: runAudit(collectedSnapshot({ hreflang, hreflangTotal: 1 })), audited: true, tab: TAB } as never)));
      return host.querySelector('.seo-hreflang-summary')!.textContent;
    };
    expect(pills({})).not.toContain('Read in part');
    expect(pills({ hreflangTruncated: true })).toContain('Read in part');
  });

  // Served HTML with another title and canonical, then more text than frost counts.
  test('javascript-panel-of-a-page-read-in-part', () => {
    const page = collectedSnapshot();
    const { served } = page;
    if (served?.status !== 'ready') throw new Error('the fixture has its served HTML');
    const text = (snapshot: Partial<typeof served.snapshot>) => {
      act(() => root.render(createElement(JavaScript, { audit: runAudit({ ...page, served: { ...served, snapshot: { ...served.snapshot, ...snapshot } } }), tab: TAB })));
      return host.textContent!;
    };
    const field = (id: string) => host.querySelector(`[data-testid="seo-js-field"][data-field="${id}"]`) as HTMLElement;
    text({ titles: [{ text: 'Loading', length: 7 }], textTruncated: true });
    expect(field('title').dataset.status).toBe('changed');
    expect(field('word-count').dataset.status).toBe('unknown');
    expect(field('word-count').textContent).toContain('Not read in full');
    expect(host.querySelector('[data-testid="seo-js-state"]')!.getAttribute('data-js-verdict')).toBe('partly');
    expect(field('word-count').querySelector('[data-testid="seo-js-served-value"]')!.textContent).toMatch(/^[\d,]+\+$/);
    expect(field('word-count').querySelector('[data-testid="seo-js-rendered-value"]')!.textContent).toMatch(/^[\d,]+$/);
    // Nothing differs in what was read, and not all was: no verdict, and an unread value is not "Not set".
    text({ titles: [], titleTotal: 1, partial: true });
    expect(host.querySelector('[data-testid="seo-js-state"]')!.getAttribute('data-js-verdict')).toBe('unknown');
    expect(field('title').querySelector('[data-testid="seo-js-served-value"]')!.textContent).toBe('Not read');
  });

  test('every-area-has-a-case', () => {
    const always = ['url', 'language', 'mobile', 'social', 'crawlability'];
    const covered = new Set(COVERAGE_CASES.flatMap((entry) => entry.areas));
    expect(SEO_CATEGORIES.filter((id) => !covered.has(id) && !always.includes(id))).toEqual([]);
  });
});
