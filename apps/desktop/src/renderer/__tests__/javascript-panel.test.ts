// @vitest-environment jsdom
// Acceptance: specs/seo-javascript.feature.md (Panel focus, Panel words)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { runAudit, type PageSnapshot, type SeoAudit } from '@app/seo-core';
import { SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { collectedSnapshot } from '../../../../../packages/seo-core/src/__tests__/coverage-cases';
import { cleanSnapshot, servedOf } from '../../../../../packages/seo-core/src/__tests__/fixtures';
import type { TabState } from '@app/specs/browser.spec';
import { JavaScript } from '../components/seo/JavaScript';

vi.mock('../ipc', () => ({ actions: {}, ipc: { javascript: { refetchServed: { mutate: async () => true } } } }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const none = { added: [], addedTotal: 0, removed: [], removedTotal: 0, served: 0, rendered: 0, servedWhole: true, renderedWhole: true };
const links = Array.from({ length: 30 }, (_, i) => ({ key: `k${i}`, label: `Link ${i}`, detail: '', url: `https://example.com/${i}`, count: 1 }));
const ready = {
  status: 'ready', verdict: 'different', fields: [], partial: false, headings: none, structuredData: none,
  links: { ...none, added: links, addedTotal: 30 },
  noscript: { count: 0, wordCount: 0, linkCount: 0 },
  metrics: { servedWords: 10, renderedWords: 10, wordShare: 0, servedLinks: 0, renderedLinks: 30, linksAdded: 30, linkShare: 1 },
  verdictWhole: true, changed: 0,
  fetch: { status: 200, bytes: 10, truncated: false, durationMs: 5, userAgent: null, finalUrl: 'https://example.com/', redirects: 0 },
};
const audit = (javascript: unknown) => ({ ...runAudit(cleanSnapshot()), javascript }) as SeoAudit;
const tab = { id: 1 } as TabState;

let host: HTMLElement;
let root: Root;
const show = (javascript: unknown) => act(() => root.render(createElement(JavaScript, { audit: audit(javascript), tab })));
const press = async (button: HTMLButtonElement) => {
  button.focus();
  await act(async () => button.click());
};
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(() => root.unmount());
  host.remove();
});

test('js-show-more-keeps-the-focus', async () => {
  await show(ready);
  const list = host.querySelector('[data-testid="seo-js-links-added"]')!;
  await press([...list.querySelectorAll('button')].find((button) => button.textContent!.startsWith('Show more'))!);
  // All 30 are listed and the button is gone: the focus is on the first one it added.
  expect(list.querySelectorAll('[data-testid="seo-js-item"]')).toHaveLength(30);
  expect(document.activeElement).toBe(list.querySelectorAll('[data-testid="seo-js-item"]')[20]);
});

test('js-fetch-again-keeps-the-focus', async () => {
  await show(ready);
  await press(host.querySelector<HTMLButtonElement>('[data-testid="seo-js-refetch"]')!);
  await show({ status: 'pending' });
  const state = host.querySelector('[data-testid="seo-js-state"]');
  expect(document.activeElement).toBe(state);
  await show(ready);
  expect(document.activeElement).toBe(host.querySelector('[data-testid="seo-js-state"]'));
  expect((document.activeElement as HTMLElement).tabIndex).toBe(-1);
});

test('js-fetch-again-never-takes-the-focus-back', async () => {
  await show(ready);
  await press(host.querySelector<HTMLButtonElement>('[data-testid="seo-js-refetch"]')!);
  const elsewhere = document.body.appendChild(document.createElement('button'));
  elsewhere.focus();
  await show({ status: 'pending' });
  expect(document.activeElement).toBe(elsewhere);
  elsewhere.remove();
});

/** The panel on `rendered` beside `served`, its own HTML with changes. */
const compare = async (rendered: Partial<PageSnapshot>, served: Parameters<typeof servedOf>[1] = {}, fetch: object = {}) => {
  const page = collectedSnapshot(rendered);
  const base = page.served as Extract<NonNullable<PageSnapshot['served']>, { status: 'ready' }>;
  await act(() => root.render(createElement(JavaScript, { audit: runAudit({ ...page, served: { ...base, fetch: { ...base.fetch, ...fetch }, snapshot: servedOf(page, served) } }), tab })));
};
const field = (id: string) => host.querySelector<HTMLElement>(`[data-testid="seo-js-field"][data-field="${id}"]`)!;
const verdict = () => host.querySelector('[data-testid="seo-js-verdict"]')!.textContent;
const PAGE = collectedSnapshot();

test('js-totals-of-both-sides', async () => {
  await compare({ wordCount: 103, images: [], imageTotal: 0, links: [PAGE.links[0]!, PAGE.links[0]!], linkTotal: 2 }, { wordCount: 100 });
  expect(field('word-count').dataset.status).toBe('same');
  expect(field('word-count').querySelector('.js-field-value')!.textContent).toBe('100 served, 103 rendered');
  expect(field('images').querySelector('.js-field-value')!.textContent).toBe('0');
  expect(field('links').querySelector('[data-testid="seo-js-totals"]')!.textContent).toBe('1 different web address');
  expect(field('headings').querySelector('[data-testid="seo-js-totals"]')).toBeNull();
  // One side with none.
  await compare({}, { images: [], imageTotal: 0, links: [], linkTotal: 0 });
  expect(field('images').querySelector('[data-testid="seo-js-served-value"]')!.textContent).toBe('0');
  expect(field('links').querySelector('[data-testid="seo-js-totals"]')!.textContent).toMatch(/^0 served, \d+ rendered different web addresses$/);
  // Fewer compared than there are.
  await compare({ headingTotal: 900 }, { headingTotal: 900 });
  expect(field('headings').querySelector('[data-testid="seo-js-totals"]')!.textContent).toBe(`${PAGE.headings.length} compared`);
});

const marks = () => host.querySelectorAll('.js-field .seo-pass-check').length;
const served = (id: string) => field(id).querySelector('[data-testid="seo-js-served-value"]')!.textContent;

test('js-part-claims-no-match', async () => {
  const words = /fields match$|Same on both sides|No field differs\.|Added by JavaScript|Only after JavaScript/;
  await compare({});
  expect(verdict()).toMatch(/^(\d+) of \1 fields match$/);
  expect(marks()).toBe(host.querySelectorAll('.js-field').length);
  expect(marks()).toBeGreaterThan(0);
  // The served body was cut before the links and the canonical.
  for (const [changes, fetch] of [[{}, { truncated: true }], [{ partial: true }, {}]] as const) {
    await compare({}, { ...changes, links: [], linkTotal: 0, canonicals: [], canonicalTotal: 0 }, fetch);
    expect(verdict()).toMatch(/^\d+ of \d+ fields match, \d+ not read in full$/);
    expect(host.textContent).not.toMatch(words);
    // Not seen is not "Not set", and no pill says who has it.
    expect(field('canonical').textContent).toContain('Not read in full');
    expect(served('canonical')).toBe('Not read');
    expect(served('links')).toBe('Not read');
    expect(field('links').querySelector('[data-testid="seo-js-totals"]')!.textContent).toMatch(/^0\+ served, \d+ rendered different web addresses$/);
    expect(host.querySelector('[data-testid="seo-js-links-added"]')).toBeNull();
    expect(host.querySelector('[data-testid="seo-js-links-part"]')!.textContent).toBe('No difference is known. Not every link was read in full on both sides, so there may be some.');
    expect(host.querySelector('[data-testid="seo-js-partial"]')).not.toBeNull();
    expect(host.querySelector('.js-bar-note')!.textContent).toBe('No field differs in what was read');
    await act(async () => host.querySelector<HTMLButtonElement>('[data-filter="different"]')!.click());
    expect(host.textContent).not.toMatch(words);
    expect(host.textContent).toContain('No field differs in what was read.');
    await act(async () => host.querySelector<HTMLButtonElement>('[data-filter="all"]')!.click());
  }
  // One field: its mark is empty, the others keep theirs.
  await compare({ headingTotal: 900 }, { headingTotal: 900 });
  expect(field('h1').dataset.status).toBe('unknown');
  expect(field('h1').querySelector('.seo-pass-check')).toBeNull();
  expect(field('h1').querySelector('.js-field-note')!.textContent).toBe('Read in part');
  expect(field('title').querySelector('.seo-pass-check')).not.toBeNull();
  expect(marks()).toBe(host.querySelectorAll('.js-field').length - 1);
});

test('js-same-only-when-identical', async () => {
  const bar = () => host.querySelector('.js-bar-note')?.textContent;
  const state = () => host.querySelector<HTMLElement>('[data-testid="seo-js-state"]')!.dataset.state;
  await compare({});
  expect([state(), bar()]).toEqual(['identical', 'Same on both sides']);
  // As many links, and others: every field matches, the pages do not.
  const other = PAGE.links.map((link, i) => ({ ...link, href: `https://example.com/other-${i}` }));
  await compare({}, { links: other });
  expect(host.querySelector('[data-testid="seo-js-links-added"]')).not.toBeNull();
  expect(host.querySelector('[data-testid="seo-js-links-removed"]')).not.toBeNull();
  expect(marks()).toBe(host.querySelectorAll('.js-field').length);
  expect([state(), bar()]).toEqual(['ready', 'Every field matches']);
  // As many again, and not all of them listed: whether the rest are the same is not known.
  const past = { links: Array.from({ length: SNAPSHOT_LIMITS.maxLinks }, (_, i) => ({ ...PAGE.links[0]!, href: `https://example.com/${i}` })), linkTotal: SNAPSHOT_LIMITS.maxLinks + 1 };
  await compare(past, past);
  expect([state(), bar()]).toEqual(['ready', 'Every field matches']);
});

// Review round 2: values and addresses past a limit, with nothing seen to differ.
test('js-cut-value-is-no-match', async () => {
  const long = 'T'.repeat(SNAPSHOT_LIMITS.maxTextChars);
  const cut = { titles: [{ text: long, length: long.length + 500 }], titleTotal: 1 };
  await compare(cut, cut);
  expect(verdict()).toMatch(/fields match, 1 not read in full$/);
  expect(field('title').dataset.status).toBe('unknown');
  expect(field('title').querySelector('.seo-pass-check')).toBeNull();
  expect(field('title').textContent).toContain('Read in part');
  // One the page has and frost did not read is not one it lacks.
  await compare({ titles: [], titleTotal: 1 }, { titles: [], titleTotal: 1 });
  expect(field('title').textContent).toContain('Not read');
  expect(field('title').textContent).not.toContain('Not set');
  await compare({ titles: [], titleTotal: 0 }, { titles: [], titleTotal: 0 });
  expect(field('title').textContent).toContain('Not set');
});

test('js-distinct-addresses-past-the-list', async () => {
  const links = Array.from({ length: SNAPSHOT_LIMITS.maxLinks }, (_, i) => ({ ...PAGE.links[0]!, href: `https://example.com/${i}` }));
  const past = { links, linkTotal: SNAPSHOT_LIMITS.maxLinks + 1 };
  await compare(past, past);
  expect(host.querySelector('[data-testid="seo-js-state"]')!.getAttribute('data-js-verdict')).toBe('unknown');
  // The links were all counted, their addresses were not.
  expect(field('links').dataset.status).toBe('same');
  expect(field('links').querySelector('[data-testid="seo-js-totals"]')!.textContent).toBe('1,000+ different web addresses');
  expect(host.querySelector('[data-testid="seo-js-links-part"]')!.textContent).toMatch(/there may be some\.$/);
});

test('js-seen-difference-stands', async () => {
  // The served title was read, and so were its links; the rendered page has more links than are listed.
  await compare({ linkTotal: 4_000 }, { titles: [{ text: 'Loading', length: 7 }], links: [], linkTotal: 0, textTruncated: true });
  expect(field('title').textContent).toContain('Changed by JavaScript');
  expect(host.querySelector('[data-testid="seo-js-links-added"]')!.textContent).toContain('Added by JavaScript');
  expect(host.querySelector('[data-testid="seo-js-links-part"]')!.textContent).toBe('These are the known differences. Not every link was read in full on both sides, so there may be more.');
  // Different first, then what is not known, then the matches.
  const order = [...host.querySelectorAll<HTMLElement>('.js-field')].map((row) => (row.dataset.status === 'unknown' ? 1 : row.dataset.status === 'same' ? 2 : 0));
  expect(order).toEqual([...order].sort());
  expect(order).toContain(1);
});

test('js-cut-address-does-not-open', async () => {
  const href = `https://example.com/${'a'.repeat(SNAPSHOT_LIMITS.maxUrlChars)}`.slice(0, SNAPSHOT_LIMITS.maxUrlChars);
  await compare({ links: [{ ...PAGE.links[0]!, href }, PAGE.links[0]!], linkTotal: 2 }, { links: [], linkTotal: 0 });
  const items = [...host.querySelectorAll('[data-testid="seo-js-links-added"] [data-testid="seo-js-item"]')];
  expect(items.map((item) => [item.querySelector('.seo-js-open') !== null, item.querySelector('[data-testid="seo-url-cut"]') !== null])).toEqual([[false, true], [true, false]]);
});
