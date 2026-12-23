// @vitest-environment jsdom
// Acceptance: specs/seo-rules.feature.md (What was read), specs/seo-sidebar.feature.md (Overview and On-Page; rail-statuses)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { auditCoverage, runAudit, type PageSnapshot, type SeoAudit } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { IDLE_A11Y_RUN } from '@app/specs/seo-compliance.spec';
import { SEO_CATEGORIES } from '@app/specs/seo-rules.spec';
import { SEO_PANELS } from '@app/specs/seo-sidebar.spec';
import { SNAPSHOT_LIMITS } from '@app/specs/seo-snapshot.spec';
import { okResponse } from '../../../../../packages/seo-core/src/__tests__/fixtures';
import { collectedSnapshot, COVERAGE_CASES } from '../../../../../packages/seo-core/src/__tests__/coverage-cases';
import { a11yView } from '../compliance-view';
import { aiTileView } from '../ai-readiness-view';
import { checkAreas, checkLegend, railStatuses } from '../overview-view';

vi.mock('../hooks/useSerp', () => ({ serpActions: {}, useIntentState: () => ['off', () => {}], useProbes: () => null }));
vi.mock('../hooks/useChecks', () => ({ useChecks: () => null, checksActions: {} }));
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
const { Indexability } = await import('../components/seo/Indexability');
const { JavaScript } = await import('../components/seo/JavaScript');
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

  // The other panels: what each says of an area it calls clean, or of something the page lacks, only where all of it was read.
  // `said`: how many of those claims the page read whole, or one of the cuts, does make.
  const none = () => undefined;
  test.each([
    { panel: 'Links', said: 0, element: (audit: SeoAudit) => createElement(Links, { audit, audited: true, tab: TAB }), claims: [['links', /This page has no links/]] },
    { panel: 'Images', said: 1, element: (audit: SeoAudit) => createElement(Images, { audit, tab: TAB }), claims: [['images', /This page has no images|No image issues found\./]] },
    { panel: 'Schema', said: 1, element: (audit: SeoAudit) => createElement(Schema, { audit, tab: TAB } as never), claims: [['schema', /looks valid|No structured data issues found\./]] },
    { panel: 'Speed', said: 1, element: (audit: SeoAudit) => createElement(Speed, { audit, tab: TAB } as never), claims: [['performance', /No speed issues on this visit/]] },
    { panel: 'Compliance', said: 1, element: (audit: SeoAudit) => createElement(Compliance, { audit, tab: TAB, run: IDLE_A11Y_RUN }), claims: [['security', /No security errors or warnings(?! in)|no mixed content or risky settings\./]] },
    { panel: 'Indexability', said: 0, element: (audit: SeoAudit) => createElement(Indexability, { audit, tab: TAB, shortcut: none } as never), claims: [['indexing', /No robots meta tag|Meta robots None/], ['canonical', /Canonical None(?! in HTML)/], ['hreflang', /Does not list itself|No x-default|No hreflang annotations/]] },
    { panel: 'Preview', said: 0, element: (audit: SeoAudit) => createElement(SnippetEditor, { audit, tab: TAB, notes: { drafts: [] }, flash: none, hidden: false } as never), claims: [['title', /No title/], ['meta-description', /No description/]] },
  ] as const)('coverage-panels-claim-only-what-was-read: $panel', ({ element, claims, said: times }) => {
    const said = new Set<RegExp>();
    for (const { what, change, areas } of [{ what: 'read whole', change: {}, areas: [] as readonly string[] }, ...COVERAGE_CASES]) {
      act(() => root.render(element(runAudit(collectedSnapshot(change)))));
      for (const [area, claim] of claims) {
        const claimed = claim.test(host.textContent!);
        if (claimed) said.add(claim);
        if (areas.includes(area)) expect(claimed, `${area}: ${what}`).toBe(false);
      }
    }
    // The clean words are still said where all was read.
    expect(said.size).toBe(times);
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
    expect(host.querySelector('[data-testid="seo-security-signal-mixed"]')!.textContent).toBe('Mixed contentUnknown');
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
      act(() => root.render(createElement(Indexability, { audit: runAudit(collectedSnapshot({ ...german, response })), tab: TAB } as never)));
      return host.textContent!;
    };
    const claims = [/Canonical None(?! in HTML)/, /Link headerNot set/, /X-Robots-Tag None/, /Not sent\./, /Language alternatives 1(?! · partial)/, /Does not list itself/, /No x-default/];
    for (const claim of claims) expect(text(okResponse())).toMatch(claim);
    for (const response of [null, okResponse({ source: 'navigation', headersAvailable: false, headers: [] }), okResponse({ headersDropped: ['link', 'x-robots-tag'] })]) {
      for (const claim of claims) expect(text(response)).not.toMatch(claim);
      expect(host.textContent).toContain('Language alternatives 1 · partial');
    }
    expect(host.querySelector('[data-testid="seo-index-headers-cut"]')!.textContent).toBe('Read in part: link, x-robots-tag.');
    // Nine values, noindex among those read: said as before.
    const noindex = okResponse({ headers: [...okResponse().headers, { name: 'x-robots-tag', value: 'noindex' }], headersDropped: ['x-robots-tag'] });
    expect(text(noindex)).toContain('X-Robots-Tag noindex');
  });

  // Review round 4: an address cut at its limit, the same as this page's as far as it was read.
  test('indexability-panel-of-a-cut-address', () => {
    const url = `https://example.com/${'a'.repeat(3000)}`;
    const cut = url.slice(0, SNAPSHOT_LIMITS.maxUrlChars);
    const text = (truncated: boolean) => {
      const canonicals = [{ href: truncated ? cut : url.slice(0, 2000), resolved: truncated ? cut : url.slice(0, 2000), ...(truncated ? { truncated: true as const } : {}) }];
      const hreflang = [{ hreflang: 'en', href: canonicals[0]!.href, resolved: canonicals[0]!.resolved, ...(truncated ? { hrefTruncated: true as const } : {}) }];
      const page = truncated ? { url: cut, truncatedFields: ['url' as const] } : { url: url.slice(0, 2000) };
      act(() => root.render(createElement(Indexability, { audit: runAudit(collectedSnapshot({ ...page, canonicals, canonicalTotal: 1, hreflang, hreflangTotal: 1 })), tab: TAB } as never)));
      return host.textContent!;
    };
    for (const claim of [/Points to this page/, /Canonical Self/, /Lists itself/]) {
      expect(text(false)).toMatch(claim);
      expect(text(true)).not.toMatch(claim);
    }
    expect(host.querySelector('[data-testid="seo-index-canonical-state"]')!.textContent).toBe('Read in part');
    expect(host.textContent).not.toContain('Does not list itself');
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
    expect(host.querySelector('.compare-totals')!.textContent).toMatch(/Words[\d,]+\+/);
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
