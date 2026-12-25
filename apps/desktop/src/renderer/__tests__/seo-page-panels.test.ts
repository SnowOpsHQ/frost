// @vitest-environment jsdom
// Acceptance: specs/seo-panels.feature.md (Panels), specs/seo-checks.feature.md (Panels)
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { checksContextOf, runAudit, type PageSnapshot } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { SCHEMA_PANEL_LIMITS } from '@app/specs/schema-types.spec';
import { SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { collectedSnapshot } from '../../../../../packages/seo-core/src/__tests__/coverage-cases';
import { measurement, resource } from '../../../../../packages/seo-core/src/__tests__/performance-fixtures';
import { IDLE_HREFLANG_RUN, IDLE_LINK_RUN, IDLE_SITEMAP_RUN, type ChecksState, type LinkCheckResult } from '@app/specs/seo-checks.spec';
import { Images } from '../components/seo/Images';
import { Indexability } from '../components/seo/Indexability';
import { Links } from '../components/seo/Links';
import { Speed } from '../components/seo/Speed';
import { Schema } from '../components/seo/Schema';
import { Social } from '../components/seo/Social';

const mocks = vi.hoisted(() => ({ checks: null as unknown, speed: { session: null, response: null, polls: 0, paused: false } as unknown, observed: [] as { el: Element; show: (entries: unknown[]) => void }[] }));
vi.mock('../hooks/useChecks', () => ({ useChecks: () => mocks.checks, checksActions: { checkLinks: async () => 'started', checkSitemaps: async () => 'started', checkHreflang: async () => 'started', stop: () => true } }));
vi.mock('../hooks/useSpeed', () => ({ useSpeed: () => ({ state: mocks.speed, resume: () => undefined, restart: () => undefined }) }));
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
  run({}); // Main has answered: nothing was checked.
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

test('lazy-highlight-reaches-past-the-list', async () => {
  const eager = { ...IMAGE, loading: null, inFirstViewport: false };
  const toggles = async (change: Partial<PageSnapshot>, highlight = 'off') => {
    await show(createElement(Images, { audit: audited(change), tab: { ...TAB, highlight } as TabState }));
    return all('seo-highlight-lazy-images').length;
  };
  // Five hundred eager images, and one more that was not read.
  const past = { images: Array.from({ length: SNAPSHOT_LIMITS.maxImages }, () => eager), imageTotal: SNAPSHOT_LIMITS.maxImages + 1 };
  expect(await toggles(past)).toBe(1);
  expect(one('seo-images-lazy-count').textContent).toBe('0 in the first 500');
  // None read at all, and with the highlight on.
  expect(await toggles({ partial: true, images: [], imageTotal: 9 })).toBe(1);
  expect(one('seo-images-lazy-count').textContent).toBe('Not read');
  expect(await toggles({ images: [], imageTotal: 0 }, 'lazy-images')).toBe(1);
  expect(await toggles({ images: [eager], imageTotal: 1 }, 'lazy-images')).toBe(1);
  // All read, none lazy: nothing to highlight.
  expect(await toggles({ images: [eager], imageTotal: 1 })).toBe(0);
  expect(await toggles({ images: [], imageTotal: 0 })).toBe(0);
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

test('open-row-is-known-by-all-it-says', async () => {
  // Two pictures of one source, two links to one address: turned round, the open one is still the one that was opened.
  const images = ['Tea', 'Cup'].map((text) => ({ ...IMAGE, src: 'https://example.com/a.png', alt: { text, length: text.length } }));
  const opened = () => [...host.querySelectorAll('[data-open="true"]')].map((el) => el.textContent);
  await show(createElement(Images, { audit: audited({ images, imageTotal: 2 }), tab: TAB }));
  await click([...host.querySelectorAll<HTMLElement>('.images-row')].find((el) => el.textContent!.includes('Tea'))!.querySelector<HTMLElement>('.images-open')!);
  await show(createElement(Images, { audit: audited({ images: images.toReversed(), imageTotal: 2 }, 2), tab: TAB }));
  expect(opened()).toEqual([expect.stringContaining('Tea')]);
  // Alike in the markup, but not in what was measured.
  const sized = [40, 80].map((width) => ({ ...images[0]!, rendered: { width, height: 40 } }));
  await show(createElement(Images, { key: 'sized', audit: audited({ images: sized, imageTotal: 2 }), tab: TAB }));
  await click(host.querySelectorAll<HTMLElement>('.images-open')[0]!);
  await show(createElement(Images, { key: 'sized', audit: audited({ images: sized.toReversed(), imageTotal: 2 }, 2), tab: TAB }));
  expect(opened()).toEqual([expect.stringContaining('40 × 40')]);

  const pair = ['Tea', 'Cup'].map((text) => ({ ...LINK, href: 'https://example.com/a', text }));
  await showLinks(audited({ links: pair, linkTotal: 2 }));
  const toggles = () => [...host.querySelectorAll<HTMLButtonElement>('.links-open')];
  await click(toggles()[0]!);
  await showLinks(audited({ links: pair.toReversed(), linkTotal: 2 }, 2));
  expect(toggles().filter((el) => el.getAttribute('aria-expanded') === 'true').map((el) => el.closest('tr')!.textContent)).toEqual([expect.stringContaining('Tea')]);
});

test('cut-address-is-not-opened-or-copied: images', async () => {
  await show(createElement(Images, { audit: audited({ images: [{ ...IMAGE, src: CUT, srcTruncated: true }], imageTotal: 1 }), tab: TAB }));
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
const showLinks = (audit: ReturnType<typeof audited>, highlight = 'off') => show(createElement(Links, { audit, audited: true, tab: { ...TAB, highlight } as TabState }));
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
  await showLinks(audited({ links: [{ ...LINK, href: CUT, hrefTruncated: true }], linkTotal: 1 }));
  await click(host.querySelector<HTMLElement>('.links-open')!);
  expect(one<HTMLButtonElement>('seo-open-url').disabled).toBe(true);
  expect(one<HTMLButtonElement>('seo-copy-url').disabled).toBe(true);
  expect(one('seo-url-cut').textContent).toContain('Only the start of this address');
  // What the check asked for was that start, not the link's address.
  expect(one('seo-link-status').textContent).toBe('404 Broken, for a cut address');
  expect(one('seo-link-status').dataset.tone).toBe('muted');
});

test('address-at-the-limit-is-whole', async () => {
  // Exactly as long as frost keeps, and not marked as cut: it is the link's, or the image's, own address.
  await showLinks(audited({ links: [{ ...LINK, href: CUT }], linkTotal: 1 }));
  await click(host.querySelector<HTMLElement>('.links-open')!);
  expect(one<HTMLButtonElement>('seo-open-url').disabled).toBe(false);
  expect(all('seo-url-cut')).toEqual([]);
  await show(createElement(Images, { audit: audited({ images: [{ ...IMAGE, src: CUT }], imageTotal: 1 }), tab: TAB }));
  expect(one<HTMLButtonElement>('seo-open-url').disabled).toBe(false);
  expect(all('seo-url-cut')).toEqual([]);
});

test('image-row-says-what-was-not-measured', async () => {
  await show(createElement(Images, { audit: audited({ images: [{ ...IMAGE, rendered: null, natural: null, unread: ['rendered', 'natural'] }], imageTotal: 1 }), tab: TAB }));
  expect([one('seo-image-rendered').textContent, one('seo-image-natural').textContent]).toEqual(['Size not read', 'not read']);
  await show(createElement(Images, { audit: audited({ images: [{ ...IMAGE, rendered: null, natural: null }], imageTotal: 1 }, 2), tab: TAB }));
  expect([one('seo-image-rendered').textContent, one('seo-image-natural').textContent]).toEqual(['No layout size', 'not loaded']);
});

test('link-markup-not-read-whole', async () => {
  const cut = { ...LINK, href: 'https://example.com/a', text: '', textTruncated: true as const };
  const whole = { ...LINK, href: 'https://example.com/a', text: '' };
  const audit = audited({ links: [cut, whole], linkTotal: 2 });
  await showLinks(audit);
  const rows = () => all('seo-link-row').map((row) => [row.querySelector('.links-text')!.textContent, row.querySelector('[data-testid="seo-link-markup"]')!.textContent]);
  expect(rows()).toEqual([['No anchor text read', 'Not read whole'], ['No anchor text', 'No text']]);
  // The one that was opened is still the one, turned round.
  await click(host.querySelectorAll<HTMLElement>('.links-open')[0]!);
  await showLinks(audited({ links: [whole, cut], linkTotal: 2 }, 2));
  expect(host.querySelector('.links-row[data-open="true"]')!.textContent).toContain('Not read whole');
});

test('empty-filter-is-not-an-empty-page', async () => {
  const audit = audited({ links: [LINK, { ...LINK, href: 'https://other.example/gone', kind: 'external' }], linkTotal: 2 });
  const gone = { ...answer(''), url: 'https://other.example/gone', kind: 'broken' as const, status: 404 };
  for (const [status, words] of [['running', 'No broken links match these filters so far.'], ['done', 'No broken links match these filters.']]) {
    ran([gone], { status, total: 2 });
    await showLinks(audit);
    if (one('seo-links-broken-only').getAttribute('aria-pressed') === 'false') await click(one('seo-links-broken-only'));
    await click(host.querySelector<HTMLElement>('[data-testid="seo-links-type"][data-type="internal"]')!);
    expect(one('seo-link-checks-count').textContent).toBe('Broken 1');
    expect(host.textContent).toContain(words);
  }
  // Links the page has and frost read none of are not "no links to check".
  ran([]);
  await showLinks(audited({ partial: true, links: [], linkTotal: 40 }));
  expect(one('seo-link-checks-summary').textContent).toBe('No links checked');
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

test('said-is-cleared-when-out-of-date', async () => {
  const audit = audited({ links: links('a', 'b', 'c'), linkTotal: 3 });
  const live = () => host.querySelector('[data-testid="seo-links-shown"] + [role="status"]')!.textContent;
  ran([gone('a')], { status: 'running', total: 3, settled: 1 });
  await showLinks(audit);
  await click(one('seo-links-broken-only'));
  expect(live()).toBe('1 of 3 links match');
  // Another one fails: what was said is no longer so, and progress is not said.
  ran([gone('a'), gone('b')], { status: 'running', total: 3, settled: 2 });
  await showLinks(audit);
  expect(one('seo-links-shown').textContent).toBe('2 of 3 links match');
  expect(live()).toBe('');
  // Nor is it said again when the count comes back to it.
  ran([gone('a')], { status: 'running', total: 3, settled: 1 });
  await showLinks(audit);
  expect(live()).toBe('');
  await click(one('seo-links-broken-only'));
  expect(live()).toBe('3 links');
});

test('said-is-cleared-when-out-of-date: a run after another', async () => {
  // The second run's start came and went between two renders: its result is a new one.
  const audit = audited({ links: links('a', 'b'), linkTotal: 2 });
  const said = () => one('seo-link-checks').querySelector('[role="status"]')!.textContent;
  ran([answer('a'), answer('b')]);
  await showLinks(audit);
  ran([gone('a'), answer('b')], { startedAt: 200, finishedAt: 201 });
  await showLinks(audit);
  expect(said()).toBe('Checked 2 links, 1 broken');
  const sitemaps = () => one('seo-sitemap-checks').querySelector('[role="status"]')!.textContent;
  run({ sitemaps: { status: 'done', startedAt: 100, finishedAt: 101, listed: true } });
  await showIndexability();
  run({ sitemaps: { status: 'done', startedAt: 200, finishedAt: 201, listed: false } });
  await showIndexability();
  expect(sitemaps()).toBe('Page is not listed.');
});

// ---- The checks of Indexability ----

const HREFLANG = [{ hreflang: 'de', href: 'https://example.com/de', resolved: 'https://example.com/de' }];
const showIndexability = (audit = audited({ hreflang: HREFLANG, hreflangTotal: 1 })) => show(createElement(Indexability, { audit, audited: true, tab: { ...TAB } }));

test.each([
  ['sitemaps', 'seo-sitemap-checks', 'Reading sitemaps…', 'Page is listed.', { listed: true }],
  ['hreflang', 'seo-hreflang-checks', 'Checking return links…', 'The alternate does not link back.', { alternates: [{ lang: 'de', url: 'https://example.com/de', status: 'missing-return', httpStatus: 200, returnLangs: [] }] }],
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

test('checks-are-said-as-they-show', async () => {
  const alternate = (status: string) => ({ lang: 'de', url: `https://example.com/${status}`, status, httpStatus: null, returnLangs: [] });
  const said = (testId: string) => one(testId).querySelector('[role="status"]')!.textContent;
  for (const status of ['reciprocal', 'wrong-language', 'missing-return', 'unreachable', 'skipped']) {
    run({ hreflang: { status: 'running', startedAt: 100 } });
    await showIndexability();
    run({ hreflang: { status: 'done', startedAt: 100, finishedAt: 101, alternates: [alternate(status)], over: 2 } });
    await showIndexability();
    expect(said('seo-hreflang-checks')).toBe(one('seo-hreflang-check-line').textContent);
    expect(said('seo-hreflang-checks')).toContain('2 more were not checked.');
    // In the row's own words.
    expect(said('seo-hreflang-checks').toLowerCase()).toContain(one('seo-hreflang-check-row').querySelector('.seo-flag-chip')!.textContent!.toLowerCase().replace('not checked', 'was not checked'));
  }
  for (const listed of [true, false, null]) {
    run({ sitemaps: { status: 'running', startedAt: 100 } });
    await showIndexability();
    run({ sitemaps: { status: 'done', startedAt: 100, finishedAt: 101, source: 'robots', listed, complete: listed !== null, omitted: listed === null ? 1 : 0 } });
    await showIndexability();
    expect(said('seo-sitemap-checks')).toBe([`${one('seo-sitemap-listed').textContent}.`, ...all('seo-sitemap-note').map((el) => el.textContent)].join(' '));
  }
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

test('open-sitemap-is-known-by-its-address', async () => {
  const at = (...names: string[]) => {
    const audit = audited();
    const robots = { ...audit.indexability.robots!, sitemaps: names.map((name, i) => ({ raw: `https://example.com/${name}.xml`, url: `https://example.com/${name}.xml`, line: i + 1 })), sitemapTotal: names.length };
    return createElement(Indexability, { audit: { ...audit, indexability: { ...audit.indexability, robots } }, audited: true, tab: TAB });
  };
  await show(at('a', 'b'));
  all<HTMLButtonElement>('seo-index-open-sitemap')[1]!.focus();
  await show(at('new', 'a', 'b'));
  expect(document.activeElement!.closest('li')!.textContent).toContain('/b.xml');
});

// ---- Social ----

const social = (changes: Partial<PageSnapshot['social']>) => audited({ social: { ...collectedSnapshot().social, ...changes } });
const button = (area: HTMLElement, name: string) => area.querySelector<HTMLButtonElement>(`[data-testid="${name}"]`)!;

test('social-warning-keeps-the-address', async () => {
  await show(createElement(Social, { audit: social({ 'og:image': '/cover.png', 'twitter:image': null }), tab: TAB }));
  expect(one('seo-social-warning-url').textContent).toBe('/cover.png');
  // Both cards use it, so both say the address "Open image" opens.
  expect(one('seo-social-image-url').textContent).toBe('https://example.com/cover.png');
  expect(one('seo-social-summary-image-url').textContent).toBe('https://example.com/cover.png');
  // An address as written is in the warning alone.
  await show(createElement(Social, { audit: social({ 'og:image': 'http://example.com/cover.png', 'twitter:image': null }), tab: TAB }));
  expect(one('seo-social-warning-url').textContent).toBe('http://example.com/cover.png');
  expect(all('seo-social-image-url')).toHaveLength(0);
});

test('social-warning-in-every-mode', async () => {
  const mode = (label: string) => click([...host.querySelectorAll<HTMLElement>('[aria-label="Preview"] button')].find((el) => el.textContent === label)!);
  const issue = () => host.querySelector<HTMLElement>('[data-testid="seo-issue"][data-rule-id="og-image-not-https"]');
  /** The one card the warning is joined to. */
  const warned = () => one('seo-social-warning').parentElement!.querySelector<HTMLElement>('.seo-card')!.dataset.testid;
  // Both tags name the one image: whichever card is out has the warning.
  const same = 'http://example.com/cover.png';
  await show(createElement(Social, { audit: social({ 'og:image': same, 'twitter:image': same }), tab: TAB }));
  expect(warned()).toBe('seo-social-card-large');
  await mode('Twitter');
  expect(warned()).toBe('seo-social-card-summary');
  expect(one('seo-social-warning').closest('[hidden]')).toBeNull();
  expect(one('seo-social-warning').textContent).toContain('Why it matters');
  await mode('Both');
  expect(warned()).toBe('seo-social-card-large');
  // Twitter's own image is another one: the finding is with the others.
  await show(createElement(Social, { audit: social({ 'og:image': same, 'twitter:image': 'https://example.com/other.png' }), tab: TAB }));
  expect(issue()).toBeNull();
  await mode('Twitter');
  expect(all('seo-social-warning')).toHaveLength(0);
  expect(issue()).not.toBeNull();
});

test('cut-address-is-not-opened-or-copied: social', async () => {
  await show(createElement(Social, { audit: social({ 'og:image': CUT, 'twitter:image': null }), tab: TAB }));
  for (const area of [one('seo-social-image'), one('seo-social-summary-image')]) {
    expect(button(area, 'seo-open-url').disabled).toBe(true);
    expect(button(area, 'seo-copy-url').disabled).toBe(true);
    expect(area.querySelector('[data-testid="seo-url-cut"]')).not.toBeNull();
  }
  await show(createElement(Social, { audit: social({ 'og:image': CUT.replace('https:', 'http:') + 'a', 'twitter:image': null }), tab: TAB }));
  const warning = one('seo-social-warning');
  expect(button(warning, 'seo-open-url').disabled).toBe(true);
  expect(warning.querySelector('[data-testid="seo-url-cut"]')).not.toBeNull();
});

test('social-cut-images-are-not-the-same', async () => {
  const same = 'Both cards share the same image.';
  const both = async (og: string, twitter: string) => {
    await show(createElement(Social, { audit: social({ 'og:image': og, 'twitter:image': twitter }), tab: TAB }));
    return host.textContent!.includes(same);
  };
  expect(await both('https://example.com/a.png', 'https://example.com/a.png')).toBe(true);
  expect(await both(CUT, CUT)).toBe(false);
});

// ---- Schema ----

const structured = (...values: object[]) => values.map((value) => JSON.stringify(value)).map((text) => ({ text, length: text.length }));
const schema = (values: object[], changes: Partial<PageSnapshot> = {}) => createElement(Schema, { audit: audited({ jsonLd: structured(...values), jsonLdTotal: values.length, ...changes }), tab: TAB });
const THING = { '@context': 'https://schema.org', '@type': 'Thing' };

test('schema-words-for-a-part', async () => {
  const page = [{ ...THING, name: 'Tea', subjectOf: { '@id': '#away' } }];
  await show(schema(page));
  expect(host.textContent).toContain('Not on this page');
  expect(host.textContent).toContain('JSON-LD only');
  expect(all('seo-schema-types-part')).toHaveLength(0);
  // Sixty blocks, one of them read: what it points at may be in the others.
  await show(schema(page, { jsonLdTotal: 60 }));
  expect(host.textContent).not.toMatch(/Not on this page|JSON-LD only|looks valid/);
  expect(host.textContent).toContain('Not in the part that was read');
  expect(host.textContent).toContain('1 node read');
  one('seo-schema-types-part');
});

test('schema-node-without-a-name', async () => {
  await show(schema([{ ...THING, image: { '@type': 'ImageObject' } }]));
  expect(all('seo-entity-name').map((name) => name.textContent)).toEqual(['No name', '']);
});

test('schema-block-says-its-types', async () => {
  const product = { '@context': 'https://schema.org', '@type': 'Product', name: 'Shoe' };
  const says = () => [one('seo-schema-block-status').textContent, all('seo-schema-block-types').map((el) => el.textContent).join()];
  await show(schema([product, { '@context': 'https://schema.org', '@graph': [{ '@type': 'Product', name: 'Boot' }, { '@type': 'Offer', price: '1' }, { '@type': 'Product', name: 'Sock', offers: { '@type': 'Offer' } }] }]));
  for (const [name, block, types] of [['Shoe', 'JSON-LD block 1 of 2 · Valid JSON', 'Product'], ['Sock', 'JSON-LD block 2 of 2 · Valid JSON', 'Product ×2 · Offer']] as const) {
    await click(all('seo-entity-name').find((el) => el.textContent === name)!.closest('button')!);
    expect(says()[0]).toContain(block);
    expect(says()[1]).toBe(types);
  }
  // One read up to a limit, and one that does not parse.
  let deep: object = { '@type': 'Thing', name: 'Deepest' };
  for (let i = 0; i < 80; i += 1) deep = { '@type': 'Thing', name: `Level ${i}`, subjectOf: deep };
  await show(schema([{ '@context': 'https://schema.org', ...deep }]));
  expect(says()[1]).toBe('Read in part: Thing');
  await show(createElement(Schema, { key: 'invalid', audit: audited({ jsonLd: [{ text: '{', length: 1 }], jsonLdTotal: 1 }), tab: TAB }));
  expect(all('seo-schema-block-types')).toHaveLength(0);
});

test('schema-items-read', async () => {
  // A list of 1,002 nodes, more than frost reads: what it holds is what was read of it.
  const list = { '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: Array.from({ length: 1_002 }, (_, i) => ({ '@type': 'ListItem', name: `Tea ${i}` })) };
  const names = () => all('seo-entity-name').map((name) => name.textContent);
  await show(schema([{ ...list, itemListElement: ['a', 'b', 'c'] }, { ...THING, name: 'Shop', subjectOf: { '@type': 'ItemList', itemListElement: ['a'] } }]));
  expect(names()).toEqual(['3 items', 'Shop', '1 item']);
  await show(schema([{ ...THING, name: 'Shop', subjectOf: list }]));
  expect(names()[1]).toMatch(/^[\d,]+ items read$/);
  await click(host.querySelector<HTMLElement>('[data-testid="seo-entity-choose"]')!);
  expect(one('seo-schema-follow').textContent).toMatch(/[\d,]+ items read$/);
  await show(schema([THING], { jsonLdTotal: 60 }));
  expect(names()).toEqual(['No name read']);
});

test('schema-block-issue-on-its-first-node', async () => {
  // Nested deeper than frost reads: an issue of the block, which has nodes.
  let deep: object = { '@type': 'Thing', name: 'Deepest' };
  for (let i = 0; i < 80; i += 1) deep = { '@type': 'Thing', name: `Level ${i}`, subjectOf: deep };
  await show(schema([{ ...THING, name: 'Sound' }, { '@context': 'https://schema.org', ...deep }]));
  expect(one('seo-schema-summary').textContent).toContain('Warnings to review');
  expect(one('seo-schema-node').dataset.block).toBe('1');
  const line = host.querySelector<HTMLElement>('.schema-outline [aria-current]')!;
  expect(line.textContent).toContain('Level 79');
  expect(line.querySelector('[data-testid="seo-entity-issue-count"]')!.textContent).toBe('1 warning');
  // Said once in its card.
  expect(all('seo-entity-issue').filter((row) => row.dataset.ruleId === 'schema-over-limit')).toHaveLength(1);
});

test('cut-address-is-not-opened-or-copied: schema', async () => {
  const opens = (name: string) => button(host.querySelector<HTMLElement>(`[data-testid="seo-prop"][data-name="${name}"]`)!, 'seo-schema-open-url');
  await show(schema([{ ...THING, '@id': CUT, url: CUT, image: 'https://example.com/a.png' }]));
  expect(opens('image').disabled).toBe(false);
  for (const name of ['url', '@id']) {
    expect(opens(name).disabled, name).toBe(true);
    expect(opens(name).title, name).toContain('Only the start of this address');
  }
});

test('schema-starts-at-the-worst-of-the-page', async () => {
  // Sixty sound nodes, then a block that does not parse: past the outline's first batch.
  const things = JSON.stringify({ '@context': 'https://schema.org', '@graph': Array.from({ length: 60 }, (_, i) => ({ '@type': 'Thing', name: `Tea${i}` })) });
  await show(createElement(Schema, { audit: audited({ jsonLd: [things, '{'].map((text) => ({ text, length: text.length })), jsonLdTotal: 2 }), tab: TAB }));
  expect(one('seo-schema-summary').textContent).toContain('Errors to fix');
  expect(one('seo-schema-node').dataset.block).toBe('1');
  expect(host.querySelector('.schema-outline [aria-current]')!.textContent).toContain('Block 2');
});

test('schema-show-more-lands-on-the-property', async () => {
  const properties = Object.fromEntries(Array.from({ length: SCHEMA_PANEL_LIMITS.rowsShown + 1 }, (_, i) => [`extra${String(i).padStart(2, '0')}`, `v${i}`]));
  for (const id of [{}, { '@id': '#org' }]) {
    await show(createElement('div', { key: JSON.stringify(id) }, schema([{ '@context': 'https://schema.org', '@type': 'Organization', ...id, ...properties }])));
    expect(all('seo-prop-optional').length).toBeGreaterThan(0);
    const before = new Set(all('seo-prop').map((el) => el.dataset['name']));
    await click(one('seo-schema-show-more'));
    expect(host.querySelector('[data-testid="seo-schema-show-more"]')).toBeNull();
    const added = all('seo-prop').find((el) => !before.has(el.dataset['name']))!;
    expect(added.dataset['name']).toBe(`extra${SCHEMA_PANEL_LIMITS.rowsShown}`);
    expect(document.activeElement).toBe(added);
  }
});

test('schema-value-not-read-to-its-end', async () => {
  // The page's budget for markup text ran out: one value was cut, of the next nothing was kept.
  const markup = { types: ['https://schema.org/Article'], id: null, vocab: null, properties: [{ name: 'url', value: 'https://example.com/te', truncated: true as const }, { name: 'headline', value: '', truncated: true as const }] };
  await show(schema([], { microdata: [markup], microdataTotal: 1 }));
  const value = (name: string) => host.querySelector(`[data-testid="seo-prop"][data-name="${name}"] [data-testid="seo-prop-value"]`)!.textContent;
  expect(value('url')).toBe('https://example.com/te…');
  expect(one<HTMLButtonElement>('seo-schema-open-url').disabled).toBe(true);
  expect(value('headline')).toBe('Not read');
  // An optional property is listed only when the node is known to lack it, whatever else of the page was not read.
  const optional = all('seo-prop-optional');
  expect(optional.length).toBeGreaterThan(0);
  for (const row of optional) expect(row.textContent).toContain('Not set. Optional, could be added.');
  expect(optional.map((row) => row.dataset.name)).not.toContain('headline');
});

// specs/seo-schema.feature.md (schema-outline-reuses-unchanged-nodes)
test('schema-outline-reuses-unchanged-nodes', async () => {
  const nodes = Array.from({ length: 80 }, (_, i) => ({ '@type': 'Thing', '@id': `#${i}`, name: `Item ${i}` }));
  const page = (graph: typeof nodes) => audited({ jsonLd: structured({ '@context': 'https://schema.org', '@graph': graph }), jsonLdTotal: 1 });
  const audit = page(nodes);
  const text = audit.schema.entities[30]!.properties[0]!.values[0]!;
  if (text.kind !== 'text') throw new Error('Expected a text name');
  const value = text.text;
  const read = vi.fn(() => value);
  Object.defineProperty(text, 'text', { get: read });
  await show(createElement(Schema, { audit, tab: TAB }));
  await click(one('seo-schema-summary').querySelector<HTMLElement>('[data-testid="seo-schema-show-more"]')!);
  const lines = all('seo-entity-choose');
  expect(lines).toHaveLength(nodes.length);
  expect(read).toHaveBeenCalled();
  read.mockClear();
  const selected = () => all('seo-entity-choose').filter((button) => button.hasAttribute('aria-current'));
  for (const at of [2, 64, 12]) {
    await click(lines[at]!);
    expect(selected()).toEqual([lines[at]]);
    expect(one('seo-schema-node').textContent).toContain(`Item ${at}`);
  }
  expect(read).not.toHaveBeenCalled();
  const revision = page([{ ...nodes[12]!, name: 'Updated' }, ...nodes.filter((_, i) => i !== 12)]);
  await show(createElement(Schema, { audit: revision, tab: TAB }));
  expect(selected()).toHaveLength(1);
  expect(selected()[0]!.textContent).toContain('Updated');
  expect(one('seo-schema-node').textContent).toContain('Updated');
});

test('schema-outline-shows-the-followed-node', async () => {
  // The first of eighty nodes points at the last one, past the lines shown.
  const graph = Array.from({ length: 80 }, (_, i) => ({ '@type': 'Thing', '@id': `#${i}`, name: `Thing ${i}`, ...(i === 0 ? { subjectOf: { '@id': '#79' } } : {}) }));
  await show(schema([{ '@context': 'https://schema.org', '@graph': graph }]));
  const current = () => [...host.querySelectorAll('.schema-line[aria-current="true"]')].map((line) => line.textContent);
  expect(one('seo-schema-outline').dataset.shown).toBe('60');
  await click(host.querySelectorAll<HTMLElement>('[data-testid="seo-entity-choose"]')[0]!);
  await click(one('seo-schema-follow'));
  expect(current()).toHaveLength(1);
  expect(current()[0]).toContain('Thing 79');
  expect(document.activeElement?.textContent).toBe('Thing');
});

// ---- Page Speed ----

const speed = (changes: Parameters<typeof measurement>[0]) => audited({ performance: measurement(changes) });
const live = (report: ReturnType<typeof speed>['performance'], paused = false) => {
  mocks.speed = { session: null, polls: 1, paused, response: report ? { status: 'ready', url: TAB.url, report } : null };
};
const file = (name: string, size: number) => resource({ url: `https://example.com/${name}.js`, transfer: size, encoded: size, decoded: size });
const NO_SIZE = { transfer: 0, encoded: 0, decoded: 0 };
const segments = () => [...host.querySelectorAll<HTMLButtonElement>('.speed-reading .seo-segment')];

test('speed-rows-say-what-was-measured', async () => {
  live(null);
  const rows = () => ['requests', 'largest', 'hosts'].map((id) => one(`seo-speed-${id}-row`).querySelector('.sheet-section-answer')!.textContent);
  await show(createElement(Speed, { audit: speed({ navigation: null, resources: [{ ...file('a', 0), ...NO_SIZE }], resourceTotal: 1 }), tab: TAB }));
  expect(rows()).toEqual(['1 · size unavailable', 'No sizes', '1']);
  expect(one('seo-speed-resources').querySelector('dl')!.textContent).not.toContain('0 B');
  expect(one('seo-speed-host').textContent).toContain('size unavailable');
  expect(one('seo-speed-third-share').textContent).toContain('bytes unknown');
  // Bytes with no host are in no one's share.
  await show(createElement(Speed, { audit: speed({ navigation: null, resources: [resource({ url: 'https://cdn.other.test/a.js', transfer: 100, encoded: 100 })], resourceTotal: 10, overflow: { transfer: 900, encoded: 900, decoded: 900, weight: 900, unavailable: 0 } }), tab: TAB }));
  expect(one('seo-speed-third-share').textContent).toBe('Third parties: 100% of the first request, 100% of their bytes');
  expect(rows()).toEqual(['10 · 1.0 kB', '1 in the first request', '1+']);
});

test('speed-rows-are-known-by-address', async () => {
  const audit = speed({});
  const files = (...resources: ReturnType<typeof resource>[]) => live(speed({ navigation: null, resources, resourceTotal: resources.length }).performance);
  const url = () => document.activeElement!.closest('li')?.querySelector('.seo-speed-large-url')?.textContent;
  files(file('a', 900), file('b', 500));
  await show(createElement(Speed, { audit, tab: TAB }));
  all<HTMLButtonElement>('seo-speed-open')[1]!.focus();
  expect(url()).toBe('https://example.com/b.js');
  files(file('a', 900), file('b', 500), file('new', 9_000));
  await show(createElement(Speed, { audit, tab: TAB }));
  expect(url()).toBe('https://example.com/b.js');
  // Gone from the list: the focus is not lost with it.
  files(file('a', 900));
  await show(createElement(Speed, { audit, tab: TAB }));
  expect(url()).toBe('https://example.com/a.js');
});

test('speed-controls-keep-the-focus', async () => {
  const audit = speed({});
  live(audit.performance, true);
  await show(createElement(Speed, { audit, tab: TAB }));
  one('seo-speed-resume').focus();
  live(audit.performance);
  await show(createElement(Speed, { audit, tab: TAB }));
  expect(all('seo-speed-resume')).toHaveLength(0);
  expect(document.activeElement).toBe(segments()[1]);
  segments()[0]!.focus();
  // A reload has no live answer yet: Live has nothing to show and keeps the focus.
  live(null);
  await show(createElement(Speed, { audit, tab: TAB }));
  const [first, second] = segments();
  expect(document.activeElement).toBe(first);
  expect([first!.disabled, first!.getAttribute('aria-disabled')]).toEqual([false, 'true']);
  await click(first!);
  expect(second!.getAttribute('aria-pressed')).toBe('true');
});
