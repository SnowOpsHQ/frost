// @vitest-environment jsdom
// Spec: specs/seo-rules.spec.ts (SEO_RULE_SPECS), specs/seo-sidebar.spec.ts (SEO_PANELS)
// Acceptance: specs/seo-panels.feature.md (Panels: every-finding-in-every-state)
//
// Whatever state a page panel is in, a finding the audit has is on it with its title, why it matters and
// how to fix it: in sight, or in a row or check of the panel that opens. A panel that draws a finding in
// a way of its own, or returns early for an empty page, must not lose it.
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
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
  /** What the checks have come to. */
  readonly checks?: object;
  /** Presses in it, by text or selector, that bring the panel into a mode. */
  readonly press?: string;
}
const PAGES = { normal: { audit: FULL }, empty: { audit: EMPTY }, 'read in part': { audit: PART }, 'not read': { audit: UNREAD } } satisfies Record<string, State>;
const runs = (status: string) => ({ links: { ...IDLE_LINK_RUN, status, startedAt: 5 }, sitemaps: { ...IDLE_SITEMAP_RUN, status, startedAt: 5 }, hreflang: { ...IDLE_HREFLANG_RUN, status, startedAt: 5 } });
const CHECKED = Object.fromEntries(['running', 'done', 'stopped', 'failed', 'cancelled'].map((status) => [`checks ${status}`, { audit: FULL, checks: runs(status) }]));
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
  links: (audit) => createElement(Links, { audit, tab: TAB }),
  images: (audit) => createElement(Images, { audit, tab: TAB }),
  social: (audit) => createElement(Social, { audit, tab: TAB }),
  schema: (audit) => createElement(Schema, { audit, tab: TAB }),
  indexability: (audit) => createElement(Indexability, { audit, tab: TAB }),
  speed: (audit) => createElement(Speed, { audit, tab: TAB }),
  compliance: (audit) => createElement(Compliance, { audit, tab: TAB, run: IDLE_A11Y_RUN }),
  javascript: (audit) => createElement(JavaScript, { audit, tab: TAB }),
};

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
  mocks.checks = checks ? { version: 1, tabId: 1, url: TAB.url, ...checks } : null;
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
