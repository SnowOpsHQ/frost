// @vitest-environment jsdom
// Spec: specs/seo-content.spec.ts (SERP_PREVIEW_VARIANT_MISSING, SERP_PREVIEW_NOTE)
// Acceptance: specs/seo-content.feature.md (Panel: the four views, the lost words, Preview options)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { measureSnippet, runAudit, type PageSnapshot, type SeoAudit } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { MAX_SNIPPET_VARIANTS, SERP_PREVIEW_NOTE, SERP_PREVIEW_VARIANT_MISSING } from '@app/specs/seo-content.spec';
import { collectedSnapshot } from '../../../../../packages/seo-core/src/__tests__/coverage-cases';
import { audit as cleanAudit } from './ai-readiness-fixtures';

/** The stored notes' answer; held back when a test wants it late. */
const notes = vi.hoisted(() => ({ answer: () => Promise.resolve({ query: '', variants: [], generation: 0 }) }));
vi.mock('../ipc', () => {
  const never = { query: () => new Promise<never>(() => undefined) };
  return {
    actions: {},
    ipc: {
      account: { watch: never, settingsWatch: never },
      gsc: { watch: never },
      aiChecks: { watch: never },
      agent: { watch: never },
      content: {
        getNotes: { query: () => notes.answer() },
        setTarget: { mutate: () => Promise.resolve(true) },
        saveVariant: { mutate: () => Promise.resolve(true) },
        deleteVariant: { mutate: () => Promise.resolve(true) },
      },
    },
  };
});
const { Content } = await import('../components/seo/Content');
const { documentKey, requestTargetQueryFocus } = await import('../content-palette');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const URL_ = 'https://kitchen.example/guide';
const TITLE = 'Cold-brew coffee at home: a simple guide';
const DESCRIPTION = 'How to make smooth cold-brew coffee at home: the ratio, the grind, steeping times and storage, with no special kit.';
const audit = (description = DESCRIPTION, page: object = {}): SeoAudit =>
  ({
    ...cleanAudit(),
    url: URL_,
    takenAt: 1,
    findings: [],
    schema: { ...cleanAudit().schema, blocks: [], entities: [] },
    page: { ...cleanAudit().page, url: URL_, title: { text: TITLE }, description: { text: description }, headings: [], social: {}, ...page },
    content: {
      available: true,
      truncated: false,
      words: 3,
      language: { code: 'en', source: 'declared', stopWords: true },
      fields: { title: [], h1: [], url: [], 'first-words': [], headings: [] },
      fieldsRead: { title: 'full', h1: 'full', description: 'full', url: 'full', 'first-words': 'full', headings: 'full' },
      ngrams: { 1: [], 2: [], 3: [] },
      readability: { status: 'not-available', reason: 'too-short' },
      sentences: { status: 'not-available' },
      snippet: measureSnippet(TITLE, description),
    },
  }) as unknown as SeoAudit;

let host: HTMLDivElement;
let root: Root;
const TAB = { id: 1, documentSeq: 1, url: URL_, highlight: 'off' } as TabState;
const render = (props: { audit: SeoAudit; destination?: string; tab?: TabState }) => act(async () => root.render(createElement(Content, { tab: TAB, ...props })));
const one = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const all = (selector: string) => [...host.querySelectorAll<HTMLElement>(selector)];
const click = (selector: string) => act(async () => host.querySelector<HTMLElement>(selector)!.click());
/** The sections in sight, and the pressed view. */
const shown = () => ({
  sections: ['snippet', 'query', 'ngrams', 'readability'].filter((id) => !one(`seo-content-${id}`)!.hidden),
  pressed: all('[data-testid="seo-content-view"][aria-pressed="true"]').map((button) => button.textContent),
});

beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

test('lost-words-stay-in-the-preview', async () => {
  await render({ audit: audit() });
  // Mobile cuts the description, so it shows first, alone.
  const mobile = one('seo-serp-mobile-description')!;
  const lost = mobile.querySelector('s')!.textContent!;
  expect(lost.length).toBeGreaterThan(0);
  expect(DESCRIPTION.endsWith(lost)).toBe(true);
  expect(mobile.textContent!.replace('Not shown: ', '')).toBe(DESCRIPTION);
  expect(one('seo-serp-desktop')!.parentElement!.hidden).toBe(true);
  expect(one('seo-serp-key')!.textContent).toBe('Marked words do not show on mobile');
  expect(one('seo-width-description-text')!.textContent).toBe('Cut on mobile');
  expect(one('seo-width-title-text')!.textContent).toBe('Fits');
  // Desktop shows it whole: nothing to key.
  await click('[data-testid="seo-serp-device"][data-device="desktop"]');
  expect(one('seo-serp-mobile')!.parentElement!.hidden).toBe(true);
  expect(one('seo-serp-desktop-description')!.querySelector('s')).toBeNull();
  expect(one('seo-serp-key')).toBeNull();
  await click('[data-testid="seo-serp-device"][data-device="both"]');
  expect(one('seo-serp-key')!.textContent).toBe('Marked words do not show on mobile');
  await render({ audit: audit('Short.') });
  expect(all('s')).toEqual([]);
  expect(one('seo-serp-key')).toBeNull();
});

// Words not found in what frost did not read, or not whole, may be there.
test('query-says-what-was-not-read', async () => {
  const rows = () => all('[data-testid="seo-query-place"]');
  const places = () => Object.fromEntries(rows().map((row) => [row.dataset.place, row.querySelector('[data-testid="seo-query-unread"]')?.textContent ?? null]));
  /** Every place marked as without a word, by its glyph or a term. */
  const absent = () => rows().filter((row) => row.dataset.presence === 'none' || row.querySelector('[data-present="false"], [title="No terms"], [title="Not present"]')).map((row) => row.dataset.place);
  const ask = async (change: Partial<PageSnapshot>) => {
    const read = { url: 'https://example.com/tea', titles: [{ text: 'A guide', length: 7 }], headings: [{ level: 1, text: 'A guide' }, { level: 2, text: 'More' }], headingTotal: 2, visibleText: { text: 'A guide to tea.', truncated: false } };
    await render({ audit: runAudit(collectedSnapshot({ ...read, ...change })), destination: 'seo-content-query' });
    const field = one('seo-query-input') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'cold brew');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  await ask({});
  expect(places()).toEqual({ title: null, h1: null, url: null, 'first-words': null, headings: null });
  expect(absent()).toEqual(['title', 'h1', 'url', 'first-words', 'headings']);
  await ask({ partial: true, titles: [], titleTotal: 1, headings: [{ level: 2, text: 'More' }], headingTotal: 5, headingsTruncated: true });
  expect(places()).toEqual({ title: 'not read', h1: 'not read', url: null, 'first-words': null, headings: 'read in part' });
  expect(absent()).toEqual(['url', 'first-words']);
  // No word of the text read before the time ran out; then some, and a hundred.
  await ask({ partial: true, textTruncated: true, wordCount: 0, visibleText: { text: '', truncated: true } });
  expect(places()['first-words']).toBe('not read');
  expect(absent()).not.toContain('first-words');
  await ask({ textTruncated: true, visibleText: { text: 'Cold drinks for summer', truncated: true } });
  expect(places()['first-words']).toBe('read in part');
  const first = rows().find((row) => row.dataset.place === 'first-words')!;
  // What was found is said.
  expect(first.dataset.presence).toBe('some');
  expect([...first.querySelectorAll<HTMLElement>('.seo-query-term')].map((term) => [term.dataset.present, term.title])).toEqual([['true', 'Present'], ['unknown', 'Not found in the part read']]);
  await ask({ textTruncated: true, visibleText: { text: 'tea '.repeat(100), truncated: true } });
  expect(places()['first-words']).toBeNull();
  expect(absent()).toContain('first-words');
  // An older snapshot without the text.
  await ask({ visibleText: undefined });
  expect(places()['first-words']).toBe('not read');
});

test('phrases-of-a-part-claim-nothing-of-the-rest', async () => {
  const say = async (change: Partial<PageSnapshot>, size = '1') => {
    await render({ audit: runAudit(collectedSnapshot(change)), destination: 'seo-content-ngrams' });
    await click(`[data-testid="seo-ngram-size"][data-size="${size}"]`);
    return one('seo-content-ngrams')!.textContent!;
  };
  expect(await say({ visibleText: { text: 'Tea leaves', truncated: false } }, '2')).toContain('No 2 words phrase appears twice.');
  expect(await say({ textTruncated: true, visibleText: { text: 'Tea leaves', truncated: true } }, '2')).toContain('No 2 words phrase appears twice in the part read.');
  expect(await say({ textTruncated: true, visibleText: { text: '', truncated: true } })).toContain('Words not counted.');
  expect(one('seo-content-ngrams')!.textContent).not.toMatch(/No words/);
  // Whether a word is in a title that was not read is not known.
  const marks = () => Object.fromEntries(all('[data-testid="seo-ngram"] [data-place]').map((mark) => [mark.dataset.place, [mark.dataset.present, mark.title]]));
  await say({ partial: true, titles: [], titleTotal: 1, headings: [], headingTotal: 3, headingsTruncated: true, visibleText: { text: 'Zebra', truncated: false } });
  expect(marks()).toEqual({ title: ['unknown', 'Title not read'], h1: ['unknown', 'H1 not read'], description: ['false', 'Not in the Meta description'], url: ['false', 'Not in the URL'] });
  expect(one('seo-ngram')!.querySelector('[aria-label^="In:"]')!.getAttribute('aria-label')).toBe('In: none of Meta description, URL; not known: Title, H1');
});

test('readability-of-a-part-says-so', async () => {
  const say = async (truncated: boolean) => {
    await render({ audit: runAudit(collectedSnapshot({ textTruncated: truncated, visibleText: { text: 'Tea is a drink. It is hot.', truncated } })), destination: 'seo-content-readability' });
    return one('seo-content-readability')!.textContent!;
  };
  expect(await say(false)).toContain('No difficult sentences.');
  expect(await say(false)).not.toMatch(/part/);
  expect(await say(true)).toContain('No difficult sentences in the part read.');
  expect(await say(true)).toContain('Not available: too little text was read to score.');
});

test('four-views', async () => {
  await render({ audit: audit() });
  expect(shown()).toEqual({ sections: ['snippet'], pressed: ['Preview'] });
  expect(all('[data-testid="seo-content-view"]').map((button) => button.textContent)).toEqual(['Preview', 'Query', 'Phrases', 'Readability']);
  await click('[data-testid="seo-content-view"][data-view="readability"]');
  expect(shown()).toEqual({ sections: ['readability'], pressed: ['Readability'] });
  // The palette's "Set target query…": the view, then the field.
  await act(async () => requestTargetQueryFocus(documentKey(TAB)));
  expect(shown()).toEqual({ sections: ['query'], pressed: ['Query'] });
  expect(document.activeElement).toBe(one('seo-query-input'));
  // What belongs to no view stays under each.
  expect(one('seo-content-notes')!.closest('[hidden]')).toBeNull();
  act(() => root.unmount());
  root = createRoot(host);
  await render({ audit: audit(), destination: 'seo-content-ngrams' });
  expect(shown()).toEqual({ sections: ['ngrams'], pressed: ['Phrases'] });
});

describe('a-late-target-query-field-asks-nothing-of-a-reader-who-moved-on', () => {
  /** The palette's "Set target query…" while the notes are still read; `meanwhile`, then their answer. */
  const late = async (meanwhile: () => unknown, tab = TAB) => {
    let answer = (): void => undefined;
    notes.answer = () => new Promise((resolve) => (answer = () => resolve({ query: '', variants: [], generation: 0 })));
    await render({ audit: audit() });
    await act(async () => requestTargetQueryFocus(documentKey(TAB)));
    expect(shown().pressed).toEqual(['Preview']);
    await act(async () => void (await meanwhile()));
    await render({ audit: audit(), tab });
    await act(async () => answer());
    notes.answer = () => Promise.resolve({ query: '', variants: [], generation: 0 });
    return { pressed: shown().pressed, focused: document.activeElement === one('seo-query-input') };
  };
  test('it opens for one who waits', async () => {
    expect(await late(() => undefined)).toEqual({ pressed: ['Query'], focused: true });
  });
  test('not after another view', async () => {
    expect(await late(() => click('[data-testid="seo-content-view"][data-view="readability"]'))).toEqual({ pressed: ['Readability'], focused: false });
  });
  test('nor after the focus went elsewhere, though it has left there since', async () => {
    expect(
      await late(() => {
        const button = all('[data-testid="seo-content-view"]')[0]!;
        button.focus();
        button.blur();
      }),
    ).toEqual({ pressed: ['Preview'], focused: false });
  });
  test('nor after a press on something that takes no focus', async () => {
    expect(await late(() => one('seo-content')!.dispatchEvent(new Event('pointerdown', { bubbles: true })))).toEqual({ pressed: ['Preview'], focused: false });
  });
  test('nor on another tab, or another page of this one', async () => {
    expect(await late(() => undefined, { ...TAB, id: 2 })).toEqual({ pressed: ['Preview'], focused: false });
    act(() => root.unmount());
    root = createRoot(host);
    expect(await late(() => undefined, { ...TAB, documentSeq: 2 })).toEqual({ pressed: ['Preview'], focused: false });
  });
});

test('preview-options', async () => {
  await render({ audit: audit() });
  const options = one('seo-serp-options') as HTMLDetailsElement;
  expect(options.open).toBe(false);
  expect(one('seo-serp-options-answer')!.textContent).toBe('Standard format');
  const formats = all('[data-testid="seo-serp-variant"]') as HTMLButtonElement[];
  expect(formats.map((format) => [format.textContent, format.disabled])).toEqual([['Standard', false], ['Top stories', true], ['Video', true], ['Recipe', true]]);
  // Why, in words, not in a tooltip alone.
  expect(all('[data-testid="seo-serp-variant-reasons"] li').map((reason) => reason.textContent)).toEqual(Object.values(SERP_PREVIEW_VARIANT_MISSING));
  expect(one('seo-serp-preview-note')!.textContent).toBe(SERP_PREVIEW_NOTE);
  // Nothing to choose between until there is a draft; then this page and it.
  expect(all('[data-testid="seo-snippet-source"]')).toEqual([]);
  await click('[data-testid="seo-snippet-add"]');
  expect(all('[data-testid="seo-snippet-source"]').map((source) => [source.textContent, source.getAttribute('aria-pressed')])).toEqual([['This page', 'false'], ['Draft 1', 'true']]);
});

test('drafts-keep-the-focus', async () => {
  await render({ audit: audit() });
  const add = () => one('seo-snippet-add') as HTMLButtonElement;
  const press = async (id: string) => {
    one(id)!.focus();
    await click(`[data-testid="${id}"]`);
  };
  // A new draft is there to be written: its title takes the focus, also when no slot is left for another.
  for (let draft = 1; draft <= MAX_SNIPPET_VARIANTS; draft++) {
    await press('seo-snippet-add');
    expect(document.activeElement, `draft ${draft}`).toBe(one('seo-draft-title'));
  }
  expect(add().disabled).toBe(true);
  // Delete draft goes with its draft: the page's own snippet shows next, and with no draft left, New draft.
  for (let left = MAX_SNIPPET_VARIANTS - 1; left > 0; left--) {
    await press('seo-draft-delete');
    expect(document.activeElement, `${left} left`).toBe(all('[data-testid="seo-snippet-source"][aria-pressed="true"]')[0]);
    expect(document.activeElement!.textContent).toBe('This page');
    await click('[data-testid="seo-snippet-source"][data-source="draft"]');
  }
  await press('seo-draft-delete');
  expect(all('[data-testid="seo-snippet-source"]')).toEqual([]);
  expect(document.activeElement).toBe(add());
});

test('clearing-the-query-keeps-the-focus', async () => {
  await render({ audit: audit(), destination: 'seo-content-query' });
  const field = one('seo-query-input') as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'cold brew');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  one('seo-query-clear')!.focus();
  await click('[data-testid="seo-query-clear"]');
  expect(field.value).toBe('');
  expect(one('seo-query-clear')).toBeNull();
  expect(document.activeElement).toBe(field);
});
