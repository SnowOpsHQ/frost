// @vitest-environment jsdom
// Spec: specs/browser-polish.spec.ts (FIND_SENTENCE_LIMITS, FIND_READ_*)
// Acceptance: specs/browser-polish.feature.md (Matches in their sentences). jsdom lays nothing out: what the reader
// makes of real layout, and that it agrees with Chromium, is proved in e2e/browser-polish.e2e.ts.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { FIND_READ_BUDGET_MS, FIND_READ_MAX, FIND_READ_MAX_CHARS, FIND_SENTENCE_LIMITS, FIND_WORLD_ID } from '@app/specs/browser-polish.spec';
import { findReaderScript, readMatches, runFindReader, type FindReading } from '../find-reader';

const LIMITS = { budgetMs: 10_000, maxChars: FIND_READ_MAX_CHARS, maxMatches: FIND_READ_MAX, ...FIND_SENTENCE_LIMITS };
const read = (html: string, text: string, { matchCase = false, around = 1, ...limits }: { matchCase?: boolean; around?: number } & Partial<typeof LIMITS> = {}) => {
  document.body.innerHTML = html;
  return readMatches({ text, matchCase, around }, { ...LIMITS, ...limits }) as FindReading | null;
};
const quotes = (reading: FindReading | null) => reading!.matches.map(({ sentence }) => sentence && `${sentence.before}[${sentence.match}]${sentence.after}`);

beforeEach(() => {
  document.head.innerHTML = '';
  Range.prototype.getBoundingClientRect = () => ({ x: 1, y: 2, width: 3, height: 4 }) as DOMRect;
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('the reader', () => {
  test('reader-quotes-in-order', () => {
    const page = '<h1>Tea time</h1><p>First. Green <b>te</b>a is good, and\n   tea it is. Last.</p><ul><li>tea</li><li>cof<br>fee te</li><li>a</li></ul>';
    expect(quotes(read(page, 'tea'))).toEqual(['[Tea] time', 'Green [tea] is good, and tea it is.', 'Green tea is good, and [tea] it is.', '[tea]']);
    // Open shadow roots and slots, where they are drawn.
    document.body.innerHTML = '<x-a>slot tea</x-a><p>after tea</p>';
    document.querySelector('x-a')!.attachShadow({ mode: 'open' }).innerHTML = '<p>shadow tea</p><slot></slot>';
    expect(quotes(readMatches({ text: 'tea', matchCase: false, around: 1 }, LIMITS) as FindReading)).toEqual(['shadow [tea]', 'slot [tea]', 'after [tea]']);
    // Only the text near a match is quoted.
    const [long] = quotes(read(`<p>${'word '.repeat(400)}tea ${'word '.repeat(400)}</p>`, 'tea'));
    expect(long!.startsWith('\u2026')).toBe(true);
    expect(long!.endsWith('\u2026')).toBe(true);
    expect([...long!].length).toBeLessThanOrEqual(FIND_SENTENCE_LIMITS.before + 5 + FIND_SENTENCE_LIMITS.after);
    // A page can't turn the row around, or break it.
    expect(quotes(read('<p>a\u202e tea\u2066\u0007 b</p>', 'tea'))).toEqual(['a [tea] b']);
  });

  test('reader-folds-like-chromium', () => {
    const counts = (html: string, text: string) => [read(html, text)!.total, read(html, text, { matchCase: true })!.total];
    expect(counts('<p>Tea TÉA te\u00ada</p>', 'tea')).toEqual([3, 1]);
    expect(counts('<p>green&nbsp;tea</p>', 'green tea')).toEqual([1, 1]);
    expect(counts('<p>Straße strasse</p>', 'strasse')).toEqual([2, 1]);
    expect(counts('<p>ｔｅａ ﬁnd</p>', 'find')).toEqual([1, 0]);
    expect(counts('<p>ガス がす かす</p>', 'がす')).toEqual([2, 1]);
    expect(counts('<p>мой мои</p>', 'мои')).toEqual([1, 1]);
    expect(counts('<p>की क</p>', 'क')[0]).toBe(2);
  });

  test('reader-skips-hidden-text', () => {
    const hidden = '<p style="display:none">tea</p><p style="visibility:hidden">tea <b style="visibility:visible">tea</b></p><script>"tea"</script><style>/*tea*/</style><p inert>tea</p><noscript>tea</noscript><!-- tea --><p>tea</p>';
    expect(quotes(read(hidden, 'tea'))).toEqual(['[tea]', '[tea]']);
  });

  test('reader-never-quotes-fields', () => {
    const fields = '<input value="tea secret"><input type="password" value="tea secret"><input type="hidden" value="tea"><textarea>tea\nand tea</textarea><p>tea</p>';
    const found = read(fields, 'tea')!;
    expect(found.total).toBe(4);
    expect(quotes(found)).toEqual([null, null, null, '[tea]']);
    expect(JSON.stringify(found)).not.toContain('secret');
  });

  test('reader-is-bounded', () => {
    const many = '<p>tea</p>'.repeat(1_000);
    const around = read(many, 'tea', { around: 500 })!;
    expect(around).toMatchObject({ total: 1_000 });
    expect(around.matches).toHaveLength(FIND_READ_MAX);
    expect(around.from).toBeLessThan(500);
    expect(around.from + FIND_READ_MAX).toBeGreaterThan(500);
    // A step back from the first goes to the last.
    expect(read(many, 'tea', { around: 0 })!.from).toBe(1_000 - FIND_READ_MAX + 1);
    expect(read('<p>tea</p>', 'tea', { maxChars: 2 })).toBeNull();
    // Out of time: no answer, rather than a part of one.
    expect(read(many, 'tea', { budgetMs: -1 })).toBeNull();
  });

  test('reader-says-where-else-the-words-are', () => {
    const places = (head: string, body: string, text = 'green tea') => {
      document.head.innerHTML = head;
      return read(body, text)!.places;
    };
    expect(places('<title>Green Tea</title><meta name="Description" content="All about\n green tea">', '<h2>Our <i>green</i> tea</h2>')).toEqual({ title: true, description: true, headings: true });
    expect(places('<title>Coffee</title>', '<p>green tea</p><h2 hidden style="display:none">green tea</h2>')).toEqual({ title: false, description: false, headings: false });
  });

  test('reader-changes-nothing', () => {
    document.body.innerHTML = '<p>Green tea</p><input value="tea">';
    const before = document.documentElement.outerHTML;
    const changes = new MutationObserver(() => {});
    changes.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    readMatches({ text: 'tea', matchCase: false, around: 1 }, LIMITS);
    expect(changes.takeRecords()).toEqual([]);
    expect(document.documentElement.outerHTML).toBe(before);
    expect(getSelection()!.rangeCount).toBe(0);
  });

  test('searched-text-is-data', async () => {
    const texts = ['"});globalThis.pwned=1;({"', "'`${globalThis.pwned=1}`", '\\"+(globalThis.pwned=1)+"', '\u2028globalThis.pwned=1\u2029', '</script>'];
    const run = vi.fn(async (_world: number, [script]: { code: string }[]) => (0, eval)(script!.code) as unknown);
    for (const text of texts) {
      document.body.textContent = `before ${text} after`;
      const found = await runFindReader({ executeJavaScriptInIsolatedWorld: run }, { text, matchCase: true, around: 1 });
      expect(found?.total, text).toBe(1);
      expect(run.mock.lastCall![0]).toBe(FIND_WORLD_ID);
      expect(findReaderScript({ text, matchCase: true, around: 1 })).not.toMatch(/[\u2028\u2029]/);
    }
    expect((globalThis as { pwned?: unknown }).pwned).toBeUndefined();
    expect(findReaderScript({ text: 'tea', matchCase: false, around: 1 })).toContain(`"budgetMs":${FIND_READ_BUDGET_MS}`);
  });
});
