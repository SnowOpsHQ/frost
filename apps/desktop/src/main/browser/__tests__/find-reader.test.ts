// @vitest-environment jsdom
// Spec: specs/browser-polish.spec.ts (FIND_SENTENCE_LIMITS, FIND_READ_*)
// Acceptance: specs/browser-polish.feature.md (Matches in their sentences). jsdom lays nothing out: what the reader
// makes of real layout, and that it agrees with Chromium, is proved in e2e/browser-polish.e2e.ts.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { FIND_PLACE_MAX_CHARS, FIND_READ_BUDGET_MS, FIND_READ_MAX, FIND_READ_MAX_CHARS, FIND_SENTENCE_LIMITS, FIND_WORLD_ID } from '@app/specs/browser-polish.spec';
import { findReaderScript, readMatches, runFindReader, type FindReading } from '../find-reader';

const LIMITS = { budgetMs: 10_000, maxChars: FIND_READ_MAX_CHARS, maxMatches: FIND_READ_MAX, maxPlaceChars: FIND_PLACE_MAX_CHARS, ...FIND_SENTENCE_LIMITS };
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
    // What is in a field, or in a list box, counts like any text.
    const fields = { input: '<input value="green tea">', textarea: '<textarea>green tea</textarea>', select: '<select multiple><option>green<option>tea</select>' };
    for (const [name, html] of Object.entries(fields)) {
      expect(read(html, 'tea', { maxChars: 9 })!.total, name).toBe(1);
      expect(read(html, 'tea', { maxChars: 7 }), name).toBeNull();
    }
    // All of a field counts, its line breaks too, and once: two fields of them are more than either.
    const breaks = `<textarea>tea${'\n'.repeat(60)}</textarea>`;
    expect(read(breaks, 'tea', { maxChars: 70 })!.total).toBe(1);
    expect(read(breaks + breaks, 'tea', { maxChars: 130 })!.total).toBe(2);
    expect(read(breaks + breaks, 'tea', { maxChars: 100 })).toBeNull();
  });

  test('reader-stops-in-the-middle', () => {
    // One element, or one block, with all the page's text: the clock is looked at inside it too.
    const long: Record<string, string> = {
      options: `<select multiple>${'<option>tea'.repeat(3_000)}</select>`,
      lines: `<textarea>${'tea\n'.repeat(3_000)}</textarea>`,
      block: `<p>${'tea '.repeat(30_000)}</p>`,
    };
    for (const [name, html] of Object.entries(long)) {
      document.body.innerHTML = html;
      let looks = 0;
      // A millisecond goes by with each look: the budget is over after a few.
      const clock = vi.spyOn(performance, 'now').mockImplementation(() => (looks += 1));
      const searches = vi.spyOn(String.prototype, 'indexOf');
      const answer = readMatches({ text: 'tea', matchCase: false, around: 1 }, { ...LIMITS, budgetMs: 5 });
      const searched = searches.mock.calls.filter(([wanted]) => wanted === 'tea').length;
      searches.mockRestore();
      clock.mockRestore();
      expect(answer, name).toBeNull();
      expect(searched, name).toBeLessThan(2_900);
    }
  });

  test('reader-stops-in-a-long-text', () => {
    // No match to stop at: the work is in folding it, in its white space, in the marks after a match, or in the number of its nodes.
    const accents = (count: number) => '\u00e9'.repeat(count);
    const TEXT = 200_000;
    const long: Record<string, () => void> = {
      'a paragraph': () => void (document.body.innerHTML = `<p>${accents(TEXT)}</p>`),
      'a field': () => void (document.body.innerHTML = `<textarea>${accents(TEXT)}</textarea>`),
      'white space': () => void (document.body.innerHTML = `<p>${'a  '.repeat(TEXT)}</p>`),
      'marks after a match': () => void (document.body.innerHTML = `<p>x${'\u0301'.repeat(TEXT)}</p>`),
    };
    for (const [name, build] of Object.entries(long)) {
      build();
      let looks = 0;
      // A millisecond goes by with each look: the budget is over after a few.
      const clock = vi.spyOn(performance, 'now').mockImplementation(() => (looks += 1));
      const folds = vi.spyOn(String.prototype, 'normalize');
      const answer = readMatches({ text: 'x', matchCase: false, around: 1 }, { ...LIMITS, budgetMs: 5 });
      const folded = folds.mock.calls.length;
      folds.mockRestore();
      clock.mockRestore();
      expect(answer, name).toBeNull();
      expect(looks, `${name}: looked at the clock`).toBeGreaterThan(5);
      expect(folded, name).toBeLessThan(TEXT / 2);
    }
    // An element's children are walked one at a time, never listed first.
    document.body.innerHTML = `<div>${'<i></i>'.repeat(2_000)}</div>`;
    const nodes = document.body.firstElementChild!;
    const listed = vi.spyOn(nodes, 'childNodes', 'get');
    const walked = vi.spyOn(globalThis, 'getComputedStyle');
    let looks = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (looks += 1));
    const answer = readMatches({ text: 'x', matchCase: false, around: 1 }, { ...LIMITS, budgetMs: 5 });
    clock.mockRestore();
    expect(answer).toBeNull();
    expect(listed).not.toHaveBeenCalled();
    expect(walked.mock.calls.length).toBeLessThan(1_500);
  });

  test('reader-counts-its-work-once', () => {
    // Many short pieces are as much work as one long one: the count goes on from each to the next, whatever the work is.
    const accents = '\u00e9'.repeat(200);
    const PIECES = 1_000;
    const many: Record<string, string> = {
      'short lines': `<textarea>${`${accents}\n`.repeat(PIECES)}</textarea>`,
      'short blocks': `<p>${accents}</p>`.repeat(PIECES),
      'short options': `<select multiple>${`<option>${accents}`.repeat(PIECES)}</select>`,
      'short texts in one block': `<p>${`<b>${accents}</b>`.repeat(PIECES)}</p>`,
    };
    for (const [name, html] of Object.entries(many)) {
      document.body.innerHTML = html;
      const folds = vi.spyOn(String.prototype, 'normalize');
      let [at, most] = [0, 0];
      const clock = vi.spyOn(performance, 'now').mockImplementation(() => {
        most = Math.max(most, folds.mock.calls.length - at);
        at = folds.mock.calls.length;
        return 0;
      });
      const answer = readMatches({ text: 'x', matchCase: false, around: 1 }, LIMITS) as FindReading;
      const total = folds.mock.calls.length;
      clock.mockRestore();
      folds.mockRestore();
      expect(answer.total, name).toBe(0);
      expect(total, name).toBeGreaterThanOrEqual(200 * PIECES);
      expect(most, `${name}: most foldings between two looks at the clock`).toBeLessThanOrEqual(4_096);
    }
  }, 20_000);

  test('reader-counts-the-runs-of-a-match', () => {
    // Matches that run through hundreds of small texts, each out of its heading at the end: the same page with them and without.
    document.body.innerHTML = `<p>${`<span role="heading">${'<b>a</b>'.repeat(489)}</span><b>a</b>`.repeat(24)}</p>`;
    const looksFor = (letter: string): number => {
      let looks = 0;
      const clock = vi.spyOn(performance, 'now').mockImplementation(() => (looks += 1));
      const answer = readMatches({ text: letter.repeat(490), matchCase: false, around: 1 }, { ...LIMITS, maxMatches: 1 }) as FindReading;
      clock.mockRestore();
      expect(answer).toMatchObject({ total: letter === 'a' ? 24 : 0, places: { headings: null } });
      return looks;
    };
    const none = looksFor('b');
    // (One more for the match it answers, and one more at most for how the counts fall: the runs are the rest.)
    expect(looksFor('a') - none).toBeGreaterThanOrEqual(3);
  }, 20_000);

  test('reader-says-where-else-the-words-are', () => {
    const places = (head: string, body: string, text = 'green tea') => {
      document.head.innerHTML = head;
      return read(body, text)!.places;
    };
    expect(places('<title>Green Tea</title><meta name="Description" content="All about\n green tea">', '<h2>Our <i>green</i> tea</h2>')).toEqual({ title: true, description: true, headings: true });
    expect(places('<title>Coffee</title>', '<p>green tea</p><h2 hidden style="display:none">green tea</h2>')).toEqual({ title: false, description: false, headings: null });
    // Drawn in a heading, whatever tree it is written in: slotted into one, and in a component inside one.
    const inShadow = (html: string, shadow: string) => {
      document.body.innerHTML = html;
      document.querySelector('x-a')!.attachShadow({ mode: 'open' }).innerHTML = shadow;
      return (readMatches({ text: 'green tea', matchCase: false, around: 1 }, LIMITS) as FindReading).places.headings;
    };
    expect(inShadow('<x-a>green tea</x-a>', '<h2><slot></slot></h2>')).toBe(true);
    expect(inShadow('<x-a><b>green</b> tea</x-a>', '<div role="heading"><slot></slot></div>')).toBe(true);
    expect(inShadow('<h2><x-a></x-a></h2>', '<span>green tea</span>')).toBe(true);
    expect(inShadow('<x-a>green tea</x-a>', '<h2>Title</h2><slot></slot>')).toBeNull();
    // Never said to be in none: what holds it can have a closed shadow root, which no script can see, and be drawn in a heading there.
    for (const host of ['x-a', 'div']) {
      document.body.innerHTML = `<${host} id="host"><span>green tea</span></${host}>`;
      document.getElementById('host')!.attachShadow({ mode: 'closed' }).innerHTML = '<h2><slot></slot></h2>';
      expect((readMatches({ text: 'green tea', matchCase: false, around: 1 }, LIMITS) as FindReading).places.headings, host).toBeNull();
    }
    // All of the match, in one heading: not one that starts, ends or passes through one.
    const headings = (body: string) => places('', body).headings;
    expect(headings('<p><span role="heading" aria-level="2">Green</span> tea</p>')).toBeNull();
    expect(headings('<p>Green <span role="heading" aria-level="2">tea</span></p>')).toBeNull();
    expect(headings('<p><span role="heading">green</span> <span role="heading">tea</span></p>')).toBeNull();
    expect(headings('<p>g<span role="heading">reen t</span>ea</p>')).toBeNull();
    expect(headings('<p><span role="heading">gre</span>en t<span role="heading">ea</span></p>')).toBeNull();
    expect(headings('<p><span role="heading">All the <b>green</b> <i>tea</i></span> we have</p>')).toBe(true);
    expect(headings('<h2>Green <span role="heading">tea</span></h2>')).toBe(true);
    // The first match isn't in one, a later one is.
    expect(headings('<p><span role="heading">Green</span> tea</p><h3>green tea</h3>')).toBe(true);
    // Only the start of an endless one is looked at: found there is found, and not found is not known.
    const far = `${'word '.repeat(3_000)}green tea`;
    expect(places(`<title>${far}</title><meta name="description" content="${far}">`, '<p>green tea</p>')).toEqual({ title: null, description: null, headings: null });
    expect(places(`<title>green tea ${far}</title><meta name="description" content="green tea ${far}">`, '<p>green tea</p>')).toMatchObject({ title: true, description: true });
  });

  test('reader-says-if-the-match-is-on-screen', () => {
    const page = document as { elementFromPoint?: (x: number, y: number) => Element | null };
    const seen = (at: () => Element | null, around = 2) => {
      page.elementFromPoint = at;
      return read('<p id="one">tea</p><p id="two">green <b>tea</b></p><p id="over">menu</p>', 'tea', { around })!.seen;
    };
    try {
      expect(seen(() => document.querySelector('#two b'))).toBe(2);
      expect(seen(() => document.querySelector('#two'))).toBe(2);
      expect(seen(() => document.querySelector('#one'), 1)).toBe(1);
      // Covered, scrolled out of its box, or off the view: it isn't where it is drawn yet.
      expect(seen(() => document.querySelector('#over'))).toBe(0);
      expect(seen(() => null)).toBe(0);
      expect(read('<p>none</p>', 'tea')!.seen).toBe(0);
      // That its field is says nothing of a match in it.
      page.elementFromPoint = () => document.querySelector('textarea');
      expect(read('<textarea>tea</textarea>', 'tea')).toMatchObject({ seen: 0, view: [innerWidth, innerHeight] });
    } finally {
      delete page.elementFromPoint;
    }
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
