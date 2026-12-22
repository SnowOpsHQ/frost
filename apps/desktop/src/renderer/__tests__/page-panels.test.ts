// @vitest-environment jsdom
// Acceptance: specs/seo-panels.feature.md (Panels), specs/seo-checks.feature.md (Panels)
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { checksContextOf, runAudit, type PageSnapshot } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { collectedSnapshot } from '../../../../../packages/seo-core/src/__tests__/coverage-cases';
import { IDLE_HREFLANG_RUN, IDLE_LINK_RUN, IDLE_SITEMAP_RUN, type ChecksState, type LinkCheckResult } from '@app/specs/seo-checks.spec';
import { Images } from '../components/seo/Images';
import { Indexability } from '../components/seo/Indexability';
import { Links } from '../components/seo/Links';

const mocks = vi.hoisted(() => ({ checks: null as unknown, observed: [] as { el: Element; show: (entries: unknown[]) => void }[] }));
vi.mock('../hooks/useChecks', () => ({ useChecks: () => mocks.checks, checksActions: { checkLinks: () => true, checkSitemaps: () => true, checkHreflang: () => true, stop: () => true } }));
vi.mock('../hooks/useGscInspection', () => ({ useGscInspection: () => ({ status: null, entry: null, inspect: () => undefined, openLink: async () => 'opened' }), gscInspectPaletteApi: {} }));
vi.mock('../ipc', () => ({ ipc: {}, actions: { preview: () => Promise.resolve('data:image/png;base64,AA==') } }));
vi.stubGlobal(
  'IntersectionObserver',
  class {
    constructor(private readonly show: (entries: unknown[]) => void) {}
    observe(el: Element) {
      mocks.observed.push({ el, show: this.show });
    }
    unobserve() {}
    disconnect() {}
  },
);
Element.prototype.scrollIntoView = () => {}; // jsdom has none
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TAB = { id: 1, url: 'https://example.com/guides/seo-basics', highlight: 'off' } as unknown as TabState;
const CUT = `https://example.com/${'a'.repeat(SNAPSHOT_LIMITS.maxUrlChars)}`.slice(0, SNAPSHOT_LIMITS.maxUrlChars);
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  mocks.checks = null;
  mocks.observed = [];
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(() => root.unmount());
  host.remove();
});
const show = (element: ReactElement) => act(async () => root.render(element));
const audited = (change: Partial<PageSnapshot> = {}, takenAt?: number) => runAudit(collectedSnapshot({ ...change, ...(takenAt === undefined ? {} : { takenAt }) }));
const all = <E extends HTMLElement>(testId: string) => [...host.querySelectorAll<E>(`[data-testid="${testId}"]`)];
const one = <E extends HTMLElement>(testId: string) => {
  const [first, ...more] = all<E>(testId);
  expect(first, testId).toBeDefined();
  expect(more, testId).toHaveLength(0);
  return first!;
};
const click = (el: HTMLElement) => act(async () => el.click());

const IMAGE = collectedSnapshot().images[0]!;
const alt = (length: number) => ({ text: 'a'.repeat(length), length });

test('images-keep-findings-no-check-has', async () => {
  // Healthy but for its alt text, which no check line is about.
  await show(createElement(Images, { audit: audited({ images: [{ ...IMAGE, alt: alt(126) }], imageTotal: 1 }), tab: TAB }));
  expect(one('seo-images-shown').textContent).toBe('1 notice for 1 image');
  expect(host.textContent).not.toContain('No problems found');
  const issue = one('seo-issue');
  expect(issue.dataset.ruleId).toBe('image-alt-too-long');
  expect(one('seo-images-lead').contains(issue)).toBe(true);
  await click(issue.querySelector<HTMLElement>('[data-testid="seo-issue-toggle"]')!);
  expect(issue.textContent).toContain('126 characters');
  // With a check to lead, it follows; and it stays whichever check is chosen.
  await show(createElement(Images, { audit: audited({ images: [{ ...IMAGE, alt: alt(126) }, { ...IMAGE, src: 'https://example.com/b.png', alt: null }], imageTotal: 2 }), tab: TAB }));
  expect(one('seo-images-shown').textContent).toContain('1 of 2 images has no alt text');
  expect(one('seo-images-other').querySelector('[data-rule-id="image-alt-too-long"]')).not.toBeNull();
  await click(host.querySelector<HTMLElement>('[data-filter="oversized"]')!);
  expect(one('seo-images-other').querySelector('[data-rule-id="image-alt-too-long"]')).not.toBeNull();
});

test('images-total-of-a-cut-list', async () => {
  await show(createElement(Images, { audit: audited({ imageTotal: 900 }), tab: TAB }));
  expect(one('seo-images-total-count').textContent).toBe('2 of 900');
  expect(one('seo-images-count-missing-alt').textContent).toBe('None in the first 2');
});

test('open-image-is-known-by-its-address', async () => {
  const images = ['a', 'b', 'a'].map((name) => ({ ...IMAGE, src: `https://example.com/${name}.png` }));
  const opened = () => host.querySelector('.images-row[data-open="true"] [data-testid="seo-image-src"]')?.textContent;
  await show(createElement(Images, { audit: audited({ images, imageTotal: 3 }), tab: TAB }));
  await click(host.querySelectorAll<HTMLElement>('.images-open')[1]!);
  expect(opened()).toBe('https://example.com/b.png');
  // A later audit found one more image before it.
  await show(createElement(Images, { audit: audited({ images: [{ ...IMAGE, src: 'https://example.com/new.png' }, ...images], imageTotal: 4 }, 2), tab: TAB }));
  expect(opened()).toBe('https://example.com/b.png');
  expect(host.querySelectorAll('.images-row[data-open="true"]')).toHaveLength(1);
});

test('cut-address-is-not-opened-or-copied: images', async () => {
  await show(createElement(Images, { audit: audited({ images: [{ ...IMAGE, src: CUT }], imageTotal: 1 }), tab: TAB }));
  expect(one<HTMLButtonElement>('seo-open-url').disabled).toBe(true);
  expect(one<HTMLButtonElement>('seo-copy-url').disabled).toBe(true);
  expect(one('seo-url-cut').textContent).toContain('Only the start of this address');
});

test('thumbnail-off-screen-keeps-the-focus', async () => {
  await show(createElement(Images, { audit: audited(), tab: TAB }));
  const thumbnail = host.querySelector<HTMLButtonElement>('.image-thumbnail')!;
  const slot = mocks.observed.find(({ el }) => thumbnail.contains(el))!;
  const see = (isIntersecting: boolean) => act(async () => slot.show([{ target: slot.el, isIntersecting }]));
  await see(true);
  await act(async () => thumbnail.querySelector('img')!.dispatchEvent(new Event('load')));
  expect(thumbnail.getAttribute('aria-disabled')).toBeNull();
  thumbnail.focus();
  await see(false);
  expect(thumbnail.getAttribute('aria-disabled')).toBe('true');
  expect(document.activeElement).toBe(thumbnail);
  expect(thumbnail.disabled).toBe(false);
  // Without a picture it opens nothing.
  await click(thumbnail);
  expect(host.querySelector('.image-preview')).toBeNull();
});

// ---- Links ----

const LINK = collectedSnapshot().links[0]!;
const links = (...names: string[]) => names.map((name) => ({ ...LINK, href: `https://example.com/${name}`, text: name }));
const answer = (name: string, changes: Partial<LinkCheckResult> = {}): LinkCheckResult => ({ url: `https://example.com/${name}`, kind: 'ok', status: 200, finalUrl: null, redirects: 0, reason: null, method: 'HEAD', cached: false, ...changes });
const gone = (name: string) => answer(name, { kind: 'broken', status: 404, reason: 'http-error' });
/** What the checks have come to; `useChecks` answers it on the next render. */
const run = (changes: { readonly links?: object; readonly sitemaps?: object; readonly hreflang?: object }) => {
  mocks.checks = { version: 1, tabId: 1, url: TAB.url, links: { ...IDLE_LINK_RUN, ...changes.links }, sitemaps: { ...IDLE_SITEMAP_RUN, ...changes.sitemaps }, hreflang: { ...IDLE_HREFLANG_RUN, ...changes.hreflang } };
};
const ran = (results: LinkCheckResult[], changes: object = {}) => run({ links: { status: 'done', startedAt: 100, finishedAt: 101, total: results.length, settled: results.length, results, ...changes } });
/** A new `tab` object, as main sends one: a memoised panel renders again. */
const showLinks = (audit: ReturnType<typeof audited>, highlight = 'off') => show(createElement(Links, { audit, tab: { ...TAB, highlight } as TabState }));
/** An audit that scored the finished run `mocks.checks` holds. */
const scored = (snapshot: Partial<PageSnapshot>) => runAudit(collectedSnapshot({ ...snapshot, checks: checksContextOf(mocks.checks as ChecksState, snapshot.links ?? []) }));

test('links-say-what-was-read', async () => {
  await showLinks(audited({ partial: true, links: [], linkTotal: 40 }));
  expect(host.textContent).toContain('Links not read. The page has 40.');
  expect(host.textContent).not.toContain('This page has no links');
  expect(one('seo-links-total-count').textContent).toBe('0 of 40');
  expect(one('seo-link-checks-summary').textContent).toBe('Destinations not read');
  // Only notices, in a part.
  await showLinks(audited({ links: links('a', 'b').map((link) => ({ ...link, rel: 'nofollow' })), linkTotal: 1_100 }));
  expect(one('seo-links-section-answer').textContent).toMatch(/^Nothing to fix in the first 2 · /);
  expect(one('seo-links-total-count').textContent).toBe('2 of 1,100');
});

test('open-link-shows-its-whole-text', async () => {
  const text = 'w'.repeat(SNAPSHOT_LIMITS.maxAnchorChars);
  await showLinks(audited({ links: [{ ...LINK, text: 'Short', target: 't'.repeat(60) }, { ...LINK, href: 'https://example.com/long', text, target: null }], linkTotal: 2 }));
  await click(host.querySelectorAll<HTMLElement>('.links-open')[0]!);
  expect(one('seo-link-full-text').textContent).toBe('Short');
  expect(one('seo-link-full-target').textContent).toBe('t'.repeat(60));
  await click(host.querySelectorAll<HTMLElement>('.links-open')[1]!);
  expect(one('seo-link-full-text').textContent).toBe(text);
  expect(one('seo-link-full-text').className).not.toContain('seo-ellipsis');
  expect(one('seo-link-detail').textContent).toContain('only the first 200 characters were kept');
  expect(all('seo-link-full-target')).toHaveLength(0);
});

test('open-link-is-known-by-its-address', async () => {
  const opened = () => host.querySelector('.links-row[data-open="true"] [data-testid="seo-link-text"]')?.textContent;
  await showLinks(audited({ links: links('a', 'b', 'a'), linkTotal: 3 }));
  await click(host.querySelectorAll<HTMLElement>('.links-open')[1]!);
  one('seo-open-url').focus();
  // A later audit found one more link before it.
  await showLinks(audited({ links: links('new', 'a', 'b', 'a'), linkTotal: 4 }, 2));
  expect(opened()).toBe('b');
  expect(host.querySelectorAll('.links-row[data-open="true"]')).toHaveLength(1);
  expect(document.activeElement).toBe(one('seo-open-url'));
  // And a later one no longer has it.
  await showLinks(audited({ links: links('new', 'a'), linkTotal: 2 }, 3));
  expect(opened()).toBeUndefined();
  expect(document.activeElement).toBe(host.querySelector('[data-testid="seo-links-type"][data-type="all"]'));
});

test('cut-address-is-not-opened-or-copied: links', async () => {
  ran([{ ...answer(''), url: CUT, kind: 'broken', status: 404 }]);
  await showLinks(audited({ links: [{ ...LINK, href: CUT }], linkTotal: 1 }));
  await click(host.querySelector<HTMLElement>('.links-open')!);
  expect(one<HTMLButtonElement>('seo-open-url').disabled).toBe(true);
  expect(one<HTMLButtonElement>('seo-copy-url').disabled).toBe(true);
  expect(one('seo-url-cut').textContent).toContain('Only the start of this address');
  // What the check asked for was that start, not the link's address.
  expect(one('seo-link-status').textContent).toBe('404 Broken, for a cut address');
  expect(one('seo-link-status').dataset.tone).toBe('muted');
});

test('broken-highlight-can-be-turned-off', async () => {
  const audit = audited({ links: links('a'), linkTotal: 1 });
  run({ links: { status: 'running', startedAt: 200, total: 1 } });
  await showLinks(audit, 'broken');
  expect(one('seo-highlight-broken').getAttribute('aria-pressed')).toBe('true');
  await showLinks(audit);
  expect(all('seo-highlight-broken')).toHaveLength(0);
});

test('checks-findings-from-the-run-before', async () => {
  const snapshot = { links: links('a', 'b'), linkTotal: 2 };
  ran([gone('a'), answer('b')]);
  const audit = scored(snapshot);
  expect(audit.findings.map((finding) => finding.ruleId)).toContain('links-broken');
  await showLinks(audit);
  expect(one('seo-link-checks').querySelector('[data-rule-id="links-broken"]')).not.toBeNull();
  expect(all('seo-checks-earlier')).toHaveLength(0);
  // Check again: nothing has answered, and the finding is the last run's; also until the audit scores this one.
  for (const links of [{ status: 'running', results: [], settled: 0 }, { status: 'failed', results: [], settled: 0 }, { status: 'done', results: [answer('a'), answer('b')] }]) {
    ran([], { startedAt: 200, total: 2, settled: 2, ...links });
    await showLinks(audit);
    expect(one('seo-checks-earlier').textContent, links.status).toBe('From the check before this one');
    expect(one('seo-link-checks').querySelector('[data-rule-id="links-broken"]')).not.toBeNull();
  }
});

test('checks-say-their-result-once', async () => {
  const audit = audited({ links: links('a', 'b'), linkTotal: 2 });
  const live = () => [...host.querySelectorAll('[role="status"], [aria-live="polite"]')].map((el) => el.textContent).filter(Boolean);
  await showLinks(audit);
  expect(live()).toEqual([]);
  await click(host.querySelector<HTMLElement>('[data-testid="seo-links-type"][data-type="external"]')!);
  expect(live()).toEqual(['0 of 2 links match']);
  await click(host.querySelector<HTMLElement>('[data-testid="seo-links-type"][data-type="all"]')!);
  expect(live()).toEqual(['2 links']);
  ran([], { status: 'running', total: 2, settled: 0 });
  await showLinks(audit);
  const begun = live();
  expect(begun).toContain('Checking links');
  // One answered, then both: only the end is said.
  ran([gone('a')], { status: 'running', total: 2, settled: 1 });
  await showLinks(audit);
  expect(live()).toEqual(begun);
  ran([gone('a'), answer('b')]);
  await showLinks(audit);
  expect(live()).toContain('Checked 2 links, 1 broken');
});

// ---- The checks of Indexability ----

const HREFLANG = [{ hreflang: 'de', href: 'https://example.com/de', resolved: 'https://example.com/de' }];
const showIndexability = (audit = audited({ hreflang: HREFLANG, hreflangTotal: 1 })) => show(createElement(Indexability, { audit, tab: { ...TAB } }));

test.each([
  ['sitemaps', 'seo-sitemap-checks', 'Reading sitemaps…', 'Page is listed in a sitemap', { listed: true }],
  ['hreflang', 'seo-hreflang-checks', 'Checking return links…', '0 of 1 alternate links back', { alternates: [{ lang: 'de', url: 'https://example.com/de', status: 'missing-return', httpStatus: 200, returnLangs: [] }] }],
] as const)('check-buttons-keep-the-focus, checks-say-their-result-once: %s', async (kind, testId, began, ended, result) => {
  await showIndexability();
  const button = one<HTMLButtonElement>(`${testId}-start`);
  const live = () => one(testId).querySelector('[role="status"]')!.textContent;
  button.focus();
  expect(live()).toBe('');
  run({ [kind]: { status: 'running', startedAt: 100 } });
  await showIndexability();
  expect(one(`${testId}-stop`)).toBe(button);
  expect(document.activeElement).toBe(button);
  expect(live()).toBe(began);
  run({ [kind]: { status: 'done', startedAt: 100, finishedAt: 101, ...result } });
  await showIndexability();
  expect(one(`${testId}-start`)).toBe(button);
  expect(button.textContent).toBe('Check again');
  expect(document.activeElement).toBe(button);
  expect(live()).toBe(ended);
});

test('checks-findings-from-the-run-before: return links and sitemaps', async () => {
  const done = { status: 'done', startedAt: 100, finishedAt: 101 };
  run({ sitemaps: { ...done, listed: false, urlCount: 3 }, hreflang: { ...done, alternates: [{ lang: 'de', url: 'https://example.com/de', status: 'missing-return', httpStatus: 200, returnLangs: [] }] } });
  const audit = scored({ hreflang: HREFLANG, hreflangTotal: 1 });
  const ids = audit.findings.map((finding) => finding.ruleId).filter((id) => /^(sitemap|hreflang-no-return)/.test(id));
  expect(ids).toEqual(expect.arrayContaining(['hreflang-no-return-link', 'sitemap-page-not-listed']));
  await showIndexability(audit);
  expect(all('seo-checks-earlier')).toHaveLength(0);
  expect(one('seo-index-languages-answer').textContent).toContain(' · ');
  run({ sitemaps: { status: 'running', startedAt: 200 }, hreflang: { status: 'running', startedAt: 200 } });
  await showIndexability(audit);
  const earlier = one('seo-checks-earlier').nextElementSibling!;
  expect([...earlier.querySelectorAll<HTMLElement>('[data-rule-id]')].map((el) => el.dataset.ruleId).sort()).toEqual(['hreflang-no-return-link', 'sitemap-page-not-listed']);
  expect(one('seo-index-languages-answer').textContent).not.toMatch(/link back|return/i);
});
