// @vitest-environment jsdom
// Spec: specs/seo-rules.spec.ts (SEO_RULE_SPECS), specs/seo-sidebar.spec.ts (SEO_PANELS)
// Acceptance: specs/seo-panels.feature.md (Panels: every-finding-in-every-state, panel-claims-of-a-page-read-in-part)
//
// Whatever state a page panel is in, a finding the audit has is on it with its title, why it matters and
// how to fix it: in sight, or in a row or check of the panel that opens. A panel that draws a finding in
// a way of its own, or returns early for an empty page, must not lose it.
//
// And of a page something was left out of, no panel claims what it would not of the page read whole.
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { runAudit, type Finding, type PageSnapshot, type SeoAudit } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { IDLE_HREFLANG_RUN, IDLE_LINK_RUN, IDLE_SITEMAP_RUN } from '@app/specs/seo-checks.spec';
import { IDLE_A11Y_RUN } from '@app/specs/seo-compliance.spec';
import { SERVED_UNAVAILABLE_REASONS } from '@app/specs/seo-javascript.spec';
import { SEO_RULE_SPECS, type SeoRuleId } from '@app/specs/seo-rules.spec';
import { SEO_PANELS } from '@app/specs/seo-sidebar.spec';
import { SNAPSHOT_PERFORMANCE_RULES } from '@app/specs/seo-speed.spec';
import { BUSY_PAGE, collectedSnapshot } from '../../../../../packages/seo-core/src/__tests__/coverage-cases';
import { CASES, cutsOf } from '../../../../../packages/seo-core/src/__tests__/coverage-claims-cases';
import { Compliance } from '../components/seo/Compliance';
import { Images } from '../components/seo/Images';
import { Indexability } from '../components/seo/Indexability';
import { JavaScript } from '../components/seo/JavaScript';
import { Links } from '../components/seo/Links';
import { Schema } from '../components/seo/Schema';
import { Social } from '../components/seo/Social';
import { Speed } from '../components/seo/Speed';

const mocks = vi.hoisted(() => ({ checks: null as unknown }));
vi.mock('../hooks/useChecks', () => ({ useChecks: () => mocks.checks, checksActions: {} }));
vi.mock('../hooks/useSpeed', () => ({ useSpeed: () => ({ state: { session: null, response: null, polls: 0, paused: false }, resume: () => undefined, restart: () => undefined }) }));
vi.mock('../hooks/useGscInspection', () => ({ useGscInspection: () => ({ status: null, entry: null, inspect: () => undefined, openLink: async () => 'opened' }), gscInspectPaletteApi: {} }));
vi.mock('../ipc', () => ({ ipc: {}, actions: { preview: () => Promise.resolve('data:image/png;base64,AA==') } }));
vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
Element.prototype.scrollIntoView = () => undefined;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PAGE = collectedSnapshot(BUSY_PAGE as Partial<PageSnapshot>);
const TAB = { id: 1, url: PAGE.url, highlight: 'off' } as unknown as TabState;
const audited = (change: Partial<PageSnapshot> = {}) => runAudit({ ...PAGE, ...change });
const FULL = audited();
const NOTHING: Partial<PageSnapshot> = { links: [], linkTotal: 0, images: [], imageTotal: 0, jsonLd: [], jsonLdTotal: 0, microdata: [], microdataTotal: 0, rdfa: [], rdfaTotal: 0, hreflang: [], hreflangTotal: 0, performance: null, served: null };
const EMPTY = audited(NOTHING);
const PART = audited({ partial: true });
const UNREAD = audited({ ...NOTHING, partial: true, linkTotal: 9, imageTotal: 9, jsonLdTotal: 9 });

type Panel = 'links' | 'images' | 'social' | 'schema' | 'indexability' | 'speed' | 'compliance' | 'javascript';
interface State {
  readonly audit: SeoAudit;
  /** What the checks have come to (`null`: main has not answered); idle without it. */
  readonly checks?: object | null;
  /** Presses in it, by text or selector, that bring the panel into a mode. */
  readonly press?: string;
}
const PAGES = { normal: { audit: FULL }, empty: { audit: EMPTY }, 'read in part': { audit: PART }, 'not read': { audit: UNREAD } } satisfies Record<string, State>;
const runs = (status: string) => ({ links: { ...IDLE_LINK_RUN, status, startedAt: 5 }, sitemaps: { ...IDLE_SITEMAP_RUN, status, startedAt: 5 }, hreflang: { ...IDLE_HREFLANG_RUN, status, startedAt: 5 } });
const IDLE = { links: IDLE_LINK_RUN, sitemaps: IDLE_SITEMAP_RUN, hreflang: IDLE_HREFLANG_RUN };
const CHECKED: Record<string, State> = Object.fromEntries(['running', 'done', 'stopped', 'failed', 'cancelled'].map((status) => [`checks ${status}`, { audit: FULL, checks: runs(status) as object | null }]).concat([['checks loading', { audit: FULL, checks: null }]]));
const social = (values: object) => {
  const audit = runAudit({ ...PAGE, social: { ...PAGE.social, ...values } } as PageSnapshot);
  return Object.fromEntries(['Open Graph', 'Twitter', 'Both'].map((press) => [press, { audit, press }]));
};
const named = (prefix: string, states: Record<string, State>) => Object.fromEntries(Object.entries(states).map(([name, state]) => [`${prefix}, ${name}`, state]));
const unavailable = (reason: string): State => ({ audit: { ...FULL, javascript: { status: 'unavailable', reason, httpStatus: null, finalUrl: null } } as unknown as SeoAudit });

const STATES: Readonly<Record<Panel, Readonly<Record<string, State>>>> = {
  links: { ...PAGES, ...CHECKED, 'a filter on': { audit: FULL, press: '[data-testid="seo-links-type"][data-type="external"]' } },
  images: PAGES,
  social: {
    ...PAGES,
    ...named('one insecure image', social({ 'og:image': 'http://example.com/a.png', 'twitter:image': 'http://example.com/a.png' })),
    ...named('Twitter takes og:image', social({ 'og:image': 'http://example.com/a.png', 'twitter:image': null })),
    ...named('Twitter has another', social({ 'og:image': 'http://example.com/a.png', 'twitter:image': 'https://example.com/b.png' })),
    ...named('no image', social({ 'og:image': null, 'twitter:image': null })),
  },
  schema: { ...PAGES, 'no other format': { audit: audited({ ...NOTHING, jsonLd: [{ text: '{', length: 1 }], jsonLdTotal: 1 }) } },
  indexability: { ...PAGES, ...CHECKED, 'robots.txt pending': { audit: audited({ robots: null }) }, 'no response seen': { audit: audited({ response: null }) } },
  speed: { ...PAGES },
  compliance: {
    ...PAGES,
    http: { audit: runAudit({ ...PAGE, url: PAGE.url.replace('https:', 'http:') }) },
    'this computer': { audit: runAudit({ ...PAGE, url: 'http://localhost/' }) },
    'headers not known': { audit: audited({ response: null }) },
  },
  javascript: { ...PAGES, pending: { audit: { ...FULL, javascript: { status: 'pending' } } as SeoAudit }, ...Object.fromEntries(SERVED_UNAVAILABLE_REASONS.map((reason) => [reason, unavailable(reason)])) },
};
const VIEW: Readonly<Record<Panel, (audit: SeoAudit) => ReactElement>> = {
  links: (audit) => createElement(Links, { audit, audited: true, tab: TAB }),
  images: (audit) => createElement(Images, { audit, tab: TAB }),
  social: (audit) => createElement(Social, { audit, tab: TAB }),
  schema: (audit) => createElement(Schema, { audit, tab: TAB }),
  indexability: (audit) => createElement(Indexability, { audit, audited: true, tab: TAB }),
  speed: (audit) => createElement(Speed, { audit, tab: TAB }),
  compliance: (audit) => createElement(Compliance, { audit, tab: TAB, run: IDLE_A11Y_RUN }),
  javascript: (audit) => createElement(JavaScript, { audit, tab: TAB }),
};

// specs/desktop-performance.feature.md — link-details-static-state
test('link-details-static-state', () => {
  const markup = renderToStaticMarkup(VIEW.links(FULL));
  const panel = new DOMParser().parseFromString(markup, 'text/html');
  const rows = panel.querySelectorAll('[data-testid="seo-link-row"]');
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) expect(row.querySelector('button')?.getAttribute('aria-expanded')).toBe('false');
});

/** Rules a panel has another place for than its findings, here as before the redesign. */
const ELSEWHERE: Readonly<Partial<Record<SeoRuleId, string>>> = {
  'schema-recommended-missing': 'the node’s own optional properties',
  'robots-txt-no-sitemap': 'the sitemap step says what robots.txt names',
  'a11y-critical': 'the rules the check found violated, by impact',
  'a11y-serious': 'the rules the check found violated, by impact',
};
const rulesOf = (panel: Panel) => {
  const { categories } = SEO_PANELS.find(({ id }) => id === panel)!;
  return SEO_RULE_SPECS.filter((rule) => (categories as readonly string[]).includes(rule.category) && !(rule.id in ELSEWHERE));
};

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  mocks.checks = null;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(() => root.unmount());
  host.remove();
});
const click = (el: Element) => act(async () => (el as HTMLElement).click());
/** What the panel shows, with every issue opened; what is `hidden` is not shown. */
const shown = async () => {
  for (const toggle of host.querySelectorAll('[data-testid="seo-issue-toggle"][aria-expanded="false"]')) await click(toggle);
  const copy = host.cloneNode(true) as HTMLElement;
  for (const el of copy.querySelectorAll('[hidden]')) el.remove();
  return copy.textContent!;
};
const missing = (text: string, rules: readonly { readonly id: string; readonly title: string; readonly why: string; readonly fix: string }[]) =>
  rules.flatMap(({ id, title, why, fix }) => [...(text.includes(title) ? [] : [`${id}: title`]), ...(text.includes(why) ? [] : [`${id}: why`]), ...(text.includes(fix) ? [] : [`${id}: fix`])]);

test.each((Object.keys(STATES) as Panel[]).filter((panel) => panel !== 'images').flatMap((panel) => Object.keys(STATES[panel]).map((state) => [panel, state] as const)))('every-finding-in-every-state: %s, %s', async (panel, name) => {
  const { audit, checks, press }: State = STATES[panel][name]!;
  mocks.checks = checks === null ? null : { version: 1, tabId: 1, url: TAB.url, ...(checks ?? IDLE) };
  const rules = rulesOf(panel).filter((rule) => panel !== 'speed' || audit.performance !== null || (SNAPSHOT_PERFORMANCE_RULES as readonly string[]).includes(rule.id));
  expect(rules.length).toBeGreaterThan(0);
  const findings: Finding[] = rules.map(({ id, category, severity, title, why, fix }) => ({ ruleId: id, category, severity, title, why, fix, details: { facts: [], samples: [] } }) as unknown as Finding);
  const speed = findings.filter((finding) => !(SNAPSHOT_PERFORMANCE_RULES as readonly string[]).includes(finding.ruleId));
  await act(async () => root.render(VIEW[panel]({ ...audit, findings, performance: panel === 'speed' && audit.performance ? { ...audit.performance, findings: speed } : audit.performance } as SeoAudit)));
  if (press) await click(host.querySelector(press.startsWith('[') ? press : 'none') ?? [...host.querySelectorAll('button')].find((el) => el.textContent === press)!);
  // The insecure image's warning has words of its own for what to do; the rest of it is the finding's.
  const drawn = host.querySelector('[data-testid="seo-social-warning"]') !== null;
  const text = await shown();
  if (drawn) expect(text).toMatch(/This image needs a (secure|full https:\/\/) URL/);
  expect(missing(text, rules).filter((what) => !drawn || !/^og-image-not-https: (title|fix)$/.test(what))).toEqual([]);
});

test('every-finding-in-every-state: images', async () => {
  // Each check that names an image, and the finding no check has: one leads, the others are a press away.
  const image = PAGE.images[0]!;
  const sized = { ...image, rendered: { width: 10, height: 10 }, natural: { width: 1_000, height: 1_000 } };
  const images = [
    { ...image, alt: null },
    { ...image, alt: { text: 'a'.repeat(126), length: 126 } },
    { ...sized, width: null, height: null, cssSized: false },
    { ...sized, loading: 'lazy', inFirstViewport: true },
  ];
  const audit = audited({ images, imageTotal: images.length });
  const rules = rulesOf('images').map((rule) => ({ ...rule, title: '' }));
  expect(audit.findings.filter((finding) => finding.category === 'images').map((finding) => finding.ruleId).sort()).toEqual(rules.map((rule) => rule.id).sort());
  await act(async () => root.render(VIEW.images(audit)));
  const checks = [...host.querySelectorAll<HTMLElement>('[data-testid="seo-images-filter"]')];
  let text = await shown();
  for (const check of checks) {
    await click(check);
    text += await shown();
  }
  expect(missing(text, rules)).toEqual([]);
});

/** What of a page each panel shows: a cut of anything else changes nothing in it. */
const LISTED = ['links', 'linkTotal'];
const HEAD = ['titles', 'titleTotal', 'metaDescriptions', 'metaDescriptionTotal'];
const DATA = ['jsonLd', 'jsonLdTotal', 'microdata', 'microdataTotal', 'rdfa', 'rdfaTotal'];
const ROBOTS = ['metaRobots', 'metaRobotsTotal', 'canonicals', 'canonicalTotal'];
const SHOWS: Readonly<Record<Panel, readonly string[]>> = {
  links: LISTED,
  images: ['images', 'imageTotal'],
  social: ['social', ...HEAD],
  schema: DATA,
  indexability: [...ROBOTS, 'hreflang', 'hreflangTotal', 'response', 'robots'],
  speed: ['performance', 'blockingScripts'],
  compliance: ['security', 'response', 'accessibility'],
  javascript: [...LISTED, ...HEAD, ...DATA, ...ROBOTS, 'headings', 'headingTotal', 'images', 'imageTotal', 'wordCount', 'textTruncated', 'served'],
};
const changed = (panel: Panel, a: PageSnapshot, b: PageSnapshot, same: (x: unknown, y: unknown) => boolean) => SHOWS[panel].filter((key) => !same(a[key as keyof PageSnapshot], b[key as keyof PageSnapshot]));

/** The panels of a response, a measurement or two whole pages. */
const MANY: ReadonlySet<Panel> = new Set(['indexability', 'speed', 'compliance', 'javascript']);

/** A sentence that rules something out or in, or a count. */
const CLAIM = /\b(no|none|not|never|lacks?|missing|every|all|same|only|ok|passed|allowed|nothing|valid|match|matches|good|weak)\b|^\d/i;
/** It says itself that it is of what was read or seen, or that the rest is not known; "+" is at least that. */
const SCOPED = /\b(read|seen|saw|known|unknown|measured|checked|unavailable|not available|not reported|not itemised|yet|in the first|the first [\d,]+ of)\b|\d( ?[kM]?B)?\+|^[\d,]+ of [\d,]+$|\(cut\)/i;
/** What needs no such words, and why. */
const SETTLED: Readonly<Record<Panel, readonly (readonly [RegExp, string])[]>> = {
  links: [
    [/^\d+$|^Followed \(none of them\) \((up to )?\d+\)$/, 'a filter counts the links listed; the note under it says of how many'],
    [/^All g$/, 'the page’s own text'],
  ],
  images: [
    [/^\d+$/, 'a group counts its rows'],
    [/^Only the start of this address was kept, /, 'says what was not kept'],
  ],
  social: [],
  schema: [
    [/^\d+$|^\d+ top-level · \d+ nested$/, 'under "Counted in the part of the page’s structured data that was read."'],
    [/^JSON-LD block \d+ of \d+ · Valid JSON · \d+ characters$/, 'the chosen block, read whole'],
    [/^frost stopped after [\d,]+ characters, before its end, and did not parse it\.$/, 'says where frost stopped'],
    [/^\d+ warnings?$/, 'found'],
    [/^\d+ optional$/, 'only what a node read whole lacks (`coverage-every-claim-on-every-cut`)'],
  ],
  indexability: [
    [/^✓ Page responds /, 'the status was seen, and its line says that the redirects were not'],
    [/^\d+$/, 'a group counts its findings'],
    [/^No block found so far\. Still reading robots\.txt\.$/, 'says what is still read'],
  ],
  speed: [
    [/^Good so far$/, 'of the vitals measured, counted under it; its mark is no check'],
    [/^The browser’s request log was full: some requests may be missing/, 'says what is missing'],
    [/^\d+ requests? ha(s|ve) no size: /, 'says what is missing'],
    [/^\d+$/, 'the requests a finding counted: past its limit already'],
    [/^No audit reading available for page health, the SEO Rail or CSV\.$/, 'says that there is none'],
  ],
  compliance: [
    [/^Nothing risky found$/, 'the verdict of a page not read whole, over a line that says so'],
    [/^Not run$/, 'the check’s own state'],
    [/^\d+$|^\d+ to fix$/, 'found'],
    [/^same-(origi)?$|^no-referrer(,|, unsafe-ur)?$/, 'the header’s own value, as far as it was kept, beside a state that is not known'],
    [/^Weak \(meta\)$/, 'the referrer meta tag, in effect whatever the header says'],
  ],
  javascript: [
    [/^\d+ served, \d+ rendered compared$/, 'how many were compared, under the count of all'],
    [/^✓ (Headings|JSON-LD blocks) \d+ \d+ served, \d+ rendered compared Same$/, 'the count of all, that both sides gave, with how many were compared'],
    [/^Every field matches$/, 'of the fields, each read whole; the lists say what of them was not'],
    [/^\d+$/, 'found: the list’s note says that there may be more'],
    [/^frost did not fetch the served HTML for this page\.$/, 'says that it did not'],
    [/^All g$/, 'the page’s own text'],
  ],
};
/** The shapes of the icons: most of the markup, and no words. */
const SHAPES = /<(path|circle|rect|line|polyline|polygon|ellipse)\b[^>]*>(?:<\/\1>)?/g;
/** Every claim of `panel` on `page`, and what each mark of "in order" is on. `read`: those of the markup read before, as many pages draw the same. */
const claims = (panel: Panel, page: PageSnapshot, read: Map<string, ReadonlySet<string>>): ReadonlySet<string> => {
  const markup = renderToStaticMarkup(VIEW[panel](runAudit(page))).replace(SHAPES, '');
  const known = read.get(markup);
  if (known) return known;
  const box = document.createElement('div');
  box.innerHTML = markup;
  const texts = (el: Element): string[] => [...el.childNodes].flatMap((node) => (node.nodeType === Node.TEXT_NODE ? [node.textContent!.trim()] : node instanceof Element ? texts(node) : [])).filter(Boolean);
  const said = new Set(texts(box).filter((text) => CLAIM.test(text)));
  for (const mark of box.querySelectorAll('.seo-pass-check, .status-mark[data-status="pass"]:empty, td[data-status-mark="pass"]')) said.add(`✓ ${texts(mark.closest('li, tr, button, h3') ?? mark.closest('.status-mark')?.parentElement ?? mark.parentElement!).slice(0, 4).join(' ')}`);
  read.set(markup, said);
  return said;
};

// specs/desktop-performance.feature.md — link-pass-claims
test('link-pass-claims', () => {
  const link = { kind: 'external', text: 'Example anchor', href: 'https://example.org/info', scheme: 'https:', rel: '', target: null } as const;
  const read = new Map<string, ReadonlySet<string>>();
  const passes = (row: PageSnapshot['links'][number]) =>
    [...claims('links', { ...PAGE, links: [row], linkTotal: 1 }, read)].filter((text) => text.startsWith('✓ Example anchor '));
  expect(passes(link)).toHaveLength(1);
  expect(passes({ ...link, textTruncated: true })).toEqual([]);
});

test.each(Object.keys(VIEW) as Panel[])('panel-claims-of-a-page-read-in-part: %s', (panel) => {
  const mine = new Set(SEO_RULE_SPECS.filter((rule) => (SEO_PANELS.find(({ id }) => id === panel)!.categories as readonly string[]).includes(rule.category)).map((rule) => rule.id));
  const plain = CASES[0]!.page;
  const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);
  const wrong = new Map<string, string>();
  const read = new Map<string, ReadonlySet<string>>();
  let cuts = 0;
  for (const { name, page, problem } of CASES) {
    if (problem && !mine.has(problem.rule)) continue;
    const other = page === plain ? SHOWS[panel] : changed(panel, page, plain, same);
    if (other.length === 0) continue;
    // Where there are hundreds of cuts, those of what it has as the plain page does are left to that one.
    const own = MANY.has(panel) ? other : SHOWS[panel];
    const whole = claims(panel, page, read);
    for (const cut of cutsOf(page)) {
      // Its reader has not used it: nothing was left out.
      if (cut.name === 'no inp') continue;
      if (!changed(panel, page, cut.page, Object.is).some((key) => own.includes(key))) continue;
      cuts += 1;
      const truth = cut.truth ? claims(panel, cut.truth, read) : whole;
      for (const claim of claims(panel, cut.page, read)) if (!whole.has(claim) && !truth.has(claim) && !SCOPED.test(claim) && !SETTLED[panel].some(([says]) => says.test(claim)) && !wrong.has(claim)) wrong.set(claim, `${name} / ${cut.name}`);
    }
  }
  expect(cuts).toBeGreaterThan(0);
  expect([...wrong].map(([claim, where]) => `${claim}  <- ${where}`)).toEqual([]);
}, 120_000);
