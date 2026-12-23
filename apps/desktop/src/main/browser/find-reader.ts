import { z } from 'zod';
import { FIND_PLACE_MAX_CHARS, FIND_READ_BUDGET_MS, FIND_READ_MAX, FIND_READ_MAX_CHARS, FIND_READ_TIMEOUT_MS, FIND_SENTENCE_LIMITS, FIND_WORLD_ID } from '@app/specs/browser-polish.spec';
import { FindPlacesSchema, FindSentenceSchema } from '@app/specs/floating-view.schema';

// The words around each match of find in page (spec `browser-polish.feature.md`, Matches in their
// sentences). `readMatches` runs in the tab's isolated world `FIND_WORLD_ID`, serialised with its arguments
// as JSON data: it only reads (no node, attribute, style, selection or global is changed), and finds the
// text the way Chromium's own find does, or closely enough that `find.ts` can tell when it did not. Its
// answer is another process's word: `runFindReader` checks it against a strict schema and a time limit.

export interface FindReaderArgs {
  readonly text: string;
  readonly matchCase: boolean;
  /** The match expected to become the active one (from 1): the matches answered are the ones around it. */
  readonly around: number;
}

const RectSchema = z.tuple([z.number(), z.number(), z.number(), z.number()]);
const FindReadingSchema = z.strictObject({
  total: z.int().nonnegative(),
  /** The ordinal of `matches[0]`, from 1. */
  from: z.int().positive(),
  matches: z.array(z.strictObject({ rect: RectSchema, field: z.boolean(), sentence: FindSentenceSchema.nullable() })).max(FIND_READ_MAX),
  places: FindPlacesSchema,
  /** The ordinal of the match asked `around`, if it is on screen where its `rect` says (so Chromium scrolls nothing for it); else 0. In a field: 0, as `rect` is the field's. */
  seen: z.int().nonnegative(),
  /** The size of the page's view (CSS px). */
  view: z.tuple([z.number(), z.number()]),
});
export type FindReading = z.infer<typeof FindReadingSchema>;

/** What the reader needs of a tab's WebContents. */
export interface FindReadTarget {
  executeJavaScriptInIsolatedWorld(worldId: number, scripts: { code: string }[]): Promise<unknown>;
}

interface PageLimits {
  readonly budgetMs: number;
  readonly maxChars: number;
  readonly maxMatches: number;
  /** How much of the title and of the meta description is looked at. */
  readonly maxPlaceChars: number;
  readonly before: number;
  readonly match: number;
  readonly after: number;
}

/** Self-contained: everything it uses is inside it or a page global of the isolated world. */
export function readMatches(args: FindReaderArgs, limits: PageLimits): unknown {
  const deadline = performance.now() + limits.budgetMs;
  const over = (): boolean => performance.now() > deadline;
  /** Ignored by Chromium's find: soft hyphen, zero-width characters. */
  const IGNORED = /[\u00AD\u200B-\u200F\u2060\uFEFF]/u;
  /** Accents and points are ignored; the signs that are letters of their own (Indic, Thai, kana voicing) are not. */
  const MARK = /(?![\u3099\u309A])(?=\p{M})[\p{Script=Inherited}\p{Script=Hebrew}]/u;
  const foldPoint = (point: string): string => {
    if (point === '\u00A0') return ' ';
    if (IGNORED.test(point)) return '';
    if (args.matchCase) return point;
    // A letter of its own, though it decomposes.
    if (point === '\u0439' || point === '\u0419') return '\u0439';
    let out = '';
    for (const part of point.normalize('NFKD')) if (!MARK.test(part)) out += part;
    out = out.toLowerCase();
    return out === '\u00DF' ? 'ss' : out.replace(/[\u30A1-\u30F6]/gu, (kana) => String.fromCharCode(kana.charCodeAt(0) - 0x60));
  };
  /** Over the budget or the size, inside any loop: there is no answer then, rather than a part of one. */
  let gaveUp = false;
  let work = 0;
  /**
   * Charges what is about to be done (a character folded or looked at is 1), and looks at the clock each time 4096 are
   * spent; `true`: stop. One count for the whole reading: many short texts are as much work as a long one.
   */
  const spend = (amount: number): boolean => {
    work += amount;
    if (work >= 4096) {
      work = 0;
      if (over()) gaveUp = true;
    }
    return gaveUp;
  };
  /** Folded text, with the raw index each folded unit came from (`null`: the same index). */
  const fold = (raw: string): { text: string; map: number[] | null } => {
    // ASCII, the usual case, folds one to one, all of it at once.
    if (spend(1 + (raw.length >> 6))) return { text: '', map: null };
    // eslint-disable-next-line no-control-regex
    if (/^[\x00-\x7F]*$/.test(raw)) return { text: args.matchCase ? raw : raw.toLowerCase(), map: null };
    let text = '';
    const map: number[] = [];
    let index = 0;
    for (const point of raw) {
      if (spend(1)) break;
      const folded = foldPoint(point);
      for (let i = 0; i < folded.length; i += 1) map.push(index);
      text += folded;
      index += point.length;
    }
    return { text, map };
  };
  const needle = fold(args.text).text;
  if (needle === '') return null;

  interface Block {
    raw: string;
    /** Where each run of `raw` came from: its start in `raw`, the text node and the offsets there; `heading`: the one it is drawn in. */
    runs: { at: number; node: Text; offsets: number[] | null; heading: Element | null }[];
    field: Element | null;
  }
  interface Found {
    block: Block;
    start: number;
    end: number;
  }
  const found: Found[] = [];
  let chars = 0;
  /** A match is in a heading. Never that none is: a closed shadow root, which no script can see, can draw any of them in one. */
  let inHeadings = false;

  const search = (block: Block): void => {
    if (block.raw.length === 0 || gaveUp) return;
    const { text, map } = fold(block.raw);
    if (gaveUp) return;
    for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + needle.length)) {
      const last = at + needle.length - 1;
      const start = map ? map[at]! : at;
      let end = map ? map[last]! : last;
      // The whole of the last character, with the marks folded away after it.
      end += (block.raw.codePointAt(end) ?? 0) > 0xffff ? 2 : 1;
      if (!args.matchCase) while (end < block.raw.length && !spend(1) && MARK.test(block.raw[end]!)) end += 1;
      found.push({ block, start, end });
      if (spend(16)) return;
      if (!inHeadings && !block.field) inHeadings = inOneHeading(block, start, end);
    }
  };
  /** Counts `length` more characters; `false`: that is too many. */
  const take = (length: number): boolean => {
    chars += length;
    if (chars > limits.maxChars) gaveUp = true;
    return !gaveUp;
  };
  /** The lines of a field or a list box (counted by who yields them): matched like text, never quoted. */
  const searchField = (field: Element, lines: Iterable<string>): void => {
    for (const raw of lines) {
      if (spend(32)) return;
      search({ raw, runs: [], field });
    }
  };
  /** The place in `block.runs` of the run that `index` is in. */
  const runIndex = (block: Block, index: number): number => {
    let low = 0;
    let high = block.runs.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (block.runs[middle]!.at <= index) low = middle;
      else high = middle - 1;
    }
    return low;
  };
  const runAt = (block: Block, index: number): Block['runs'][number] | undefined => block.runs[runIndex(block, index)];
  /** Whether all of the match, through every run it has a part in, is drawn in one and the same heading. */
  const inOneHeading = (block: Block, start: number, end: number): boolean => {
    let at = runIndex(block, start);
    const heading = block.runs[at]?.heading ?? null;
    if (heading === null) return false;
    for (at += 1; at < block.runs.length && block.runs[at]!.at < end; at += 1) if (spend(1) || block.runs[at]!.heading !== heading) return false;
    return true;
  };

  let open: Block = { raw: '', runs: [], field: null };
  const flush = (): void => {
    if (open.raw !== '') search(open);
    open = { raw: '', runs: [], field: null };
  };
  const addText = (node: Text, style: CSSStyleDeclaration, heading: Element | null): void => {
    const data = node.data;
    if (!take(data.length)) return;
    const keeps = /^(preserve|break-spaces)/.test(style.getPropertyValue('white-space-collapse')) || /^(pre|break-spaces)/.test(style.whiteSpace);
    let raw = data;
    let offsets: number[] | null = null;
    if (!keeps && /[\t\n\f\r]| {2}|^ /.test(data)) {
      raw = '';
      offsets = [];
      let space = open.raw === '' || open.raw.endsWith(' ');
      for (let i = 0; i < data.length; i += 1) {
        if (spend(1)) return;
        const char = data[i]!;
        const blank = char === ' ' || char === '\t' || char === '\n' || char === '\f' || char === '\r';
        if (blank && space) continue;
        space = blank;
        raw += blank ? ' ' : char;
        offsets.push(i);
      }
    }
    if (raw === '') return;
    if (args.matchCase && style.textTransform !== 'none') {
      const cased = style.textTransform === 'uppercase' ? raw.toUpperCase() : style.textTransform === 'lowercase' ? raw.toLowerCase() : raw;
      if (cased.length === raw.length) raw = cased;
    }
    open.runs.push({ at: open.raw.length, node, offsets, heading });
    open.raw += raw;
  };

  const REPLACED = new Set(['IMG', 'VIDEO', 'AUDIO', 'CANVAS', 'IFRAME', 'OBJECT', 'EMBED', 'METER', 'PROGRESS', 'SELECT']);
  const FIELD_TYPES = new Set(['text', 'search', 'url', 'tel', 'email', 'number', 'submit', 'button', 'reset']);
  const inline = (display: string): boolean => display === 'inline' || display === 'contents' || display.startsWith('ruby');

  function* labelsOf(select: HTMLSelectElement): Generator<string> {
    for (const { label } of select.options) {
      if (!take(label.length)) return;
      yield label;
    }
  }
  /** One at a time: a line for each line break is a lot of a long value. */
  function* linesOf(value: string): Generator<string> {
    let from = 0;
    for (let to = value.indexOf('\n'); to >= 0; to = value.indexOf('\n', from)) {
      yield value.slice(from, to);
      from = to + 1;
    }
    yield value.slice(from);
  }
  // The flat tree in order, on a stack of its own (a page can nest deeper than the call stack), one child at a time
  // (an element can have a million). `heading`: the outermost heading it is drawn in, which the tree a text was
  // written in doesn't say (a slot's text, a shadow root in a heading). `slotted`: what a slot shows, and which this is.
  type Step = { node: Node; style: CSSStyleDeclaration | null; heading: Element | null; slotted: { readonly nodes: readonly Node[]; readonly at: number } | null } | null;
  const root = document.body ?? document.documentElement;
  const steps: Step[] = root ? [{ node: root, style: null, heading: null, slotted: null }] : [];
  while (steps.length > 0 && !gaveUp) {
    const step = steps.pop()!;
    if (step === null) {
      flush();
      continue;
    }
    // (Its style is computed.)
    if (spend(32)) break;
    const { node, slotted } = step;
    // What comes after it, once it is done.
    const next = slotted ? slotted.nodes[slotted.at + 1] : node === root ? null : node.nextSibling;
    if (next) steps.push({ ...step, node: next, slotted: slotted && { nodes: slotted.nodes, at: slotted.at + 1 } });
    if (node instanceof Text) {
      if (step.style && step.style.visibility === 'visible') addText(node, step.style, step.heading);
      continue;
    }
    if (!(node instanceof Element)) continue;
    const style = getComputedStyle(node);
    // Not found by Chromium: what is not drawn, and what can't be interacted with.
    if (style.display === 'none' || node.tagName === 'NOSCRIPT' || node.hasAttribute('inert')) continue;
    if (node.tagName === 'BR') {
      flush();
      continue;
    }
    // The rows of a list box are found; a closed menu's are not.
    if (node instanceof HTMLSelectElement && (node.multiple || node.size > 1)) {
      flush();
      if (style.visibility === 'visible') searchField(node, labelsOf(node));
      continue;
    }
    if (REPLACED.has(node.tagName)) {
      if (!inline(style.display)) flush();
      else if (open.raw !== '') open.raw += '\uFFFC';
      continue;
    }
    if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) {
      flush();
      if (style.visibility === 'visible' && (node instanceof HTMLTextAreaElement || FIELD_TYPES.has(node.type))) {
        const shown = node.value === '' ? node.placeholder : node.value;
        // (All of it, its line breaks too, and once, before a line of it is looked at.)
        if (take(shown.length)) searchField(node, linesOf(shown));
      }
      continue;
    }
    const block = !inline(style.display);
    if (block) {
      flush();
      steps.push(null);
    }
    // (`hidden="until-found"` hides its content the same way, and is found.)
    if (style.getPropertyValue('content-visibility') === 'hidden' && node.getAttribute('hidden') !== 'until-found' && node.tagName !== 'DETAILS') continue;
    const heading = step.heading ?? (node.matches('h1, h2, h3, h4, h5, h6, [role="heading"]') ? node : null);
    const assigned = !node.shadowRoot && node instanceof HTMLSlotElement ? node.assignedNodes() : [];
    const first = assigned[0] ?? (node.shadowRoot ?? node).firstChild;
    if (first) steps.push({ node: first, style, heading, slotted: assigned.length > 0 ? { nodes: assigned, at: 0 } : null });
  }
  flush();
  if (gaveUp || over()) return null;

  const total = found.length;
  const around = Math.min(Math.max(1, ((((args.around - 1) % Math.max(1, total)) + Math.max(1, total)) % Math.max(1, total)) + 1), Math.max(1, total));
  const from = Math.max(1, Math.min(around - Math.floor(limits.maxMatches / 2), total - limits.maxMatches + 1));
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' });
  const clean = (text: string): string => text.replace(/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFFFC]/gu, '').replace(/[\p{Cc}\s]+/gu, ' ');
  /** At most `max` characters (whole code points), from the end or the start, `…` where cut. */
  const cut = (text: string, max: number, keep: 'start' | 'end'): string => {
    const points = [...text];
    if (points.length <= max) return text;
    return keep === 'start' ? `${points.slice(0, max - 1).join('')}\u2026` : `\u2026${points.slice(points.length - max + 1).join('')}`;
  };
  const pointIn = (block: Block, index: number): { node: Text; offset: number } | null => {
    const run = runAt(block, index);
    if (!run) return null;
    const within = index - run.at;
    return { node: run.node, offset: run.offsets ? (run.offsets[within] ?? run.node.data.length) : within };
  };
  const rectOf = ({ block, start, end }: Found): [number, number, number, number] => {
    let box: DOMRect | null = null;
    if (block.field) box = block.field.getBoundingClientRect();
    else {
      const first = pointIn(block, start);
      const last = pointIn(block, end - 1);
      if (first && last) {
        const range = document.createRange();
        range.setStart(first.node, first.offset);
        range.setEnd(last.node, Math.min(last.node.data.length, last.offset + 1));
        box = range.getBoundingClientRect();
      }
    }
    return box ? [box.x, box.y, box.width, box.height] : [0, 0, 0, 0];
  };
  const sentenceOf = ({ block, start, end }: Found): { before: string; match: string; after: string } => {
    // Only the text near the match is split into sentences: a block can be the whole page.
    const windowStart = Math.max(0, start - 400);
    const near = block.raw.slice(windowStart, Math.min(block.raw.length, end + 400));
    let from = 0;
    let to = near.length;
    for (const segment of segmenter.segment(near)) {
      const stop = segment.index + segment.segment.length;
      if (segment.index <= start - windowStart) from = segment.index;
      if (stop >= end - windowStart) {
        to = stop;
        break;
      }
    }
    return {
      before: cut(clean(near.slice(from, start - windowStart)).trimStart(), limits.before, 'end'),
      match: cut(clean(block.raw.slice(start, end)), limits.match, 'start'),
      after: cut(clean(near.slice(end - windowStart, to)).trimEnd(), limits.after, 'start'),
    };
  };
  /** Whether what is drawn at the middle of the match is what it is in: not off the view, scrolled out of a box, or covered. */
  const onScreen = (one: Found): boolean => {
    const [x, y, width, height] = rectOf(one);
    const hit = width > 0 ? document.elementFromPoint?.(x + width / 2, y + height / 2) : null;
    const holder = runAt(one.block, one.start)?.node.parentElement;
    return hit != null && holder != null && (hit.contains(holder) || holder.contains(hit));
  };
  const matches: unknown[] = [];
  for (const one of found.slice(from - 1, from - 1 + limits.maxMatches)) {
    if (over()) return null;
    matches.push({ rect: rectOf(one), field: one.block.field !== null, sentence: one.block.field ? null : sentenceOf(one) });
  }
  /** Whether `text` has the words; `null`: not in its start, which is all that is looked at of an endless one. */
  const has = (text: string | null | undefined): boolean | null => {
    if (typeof text !== 'string') return false;
    if (fold(text.slice(0, limits.maxPlaceChars).replace(/\s+/gu, ' ')).text.includes(needle)) return true;
    return text.length > limits.maxPlaceChars ? null : false;
  };
  const description = document.querySelector('meta[name="description" i]');
  const active = found[around - 1];
  const places = { title: has(document.title), description: has(description?.getAttribute('content')), headings: inHeadings || null };
  // (A title cut short by the clock isn't one without the words.)
  if (gaveUp) return null;
  return { total, from, matches, seen: active && !active.block.field && onScreen(active) ? around : 0, view: [innerWidth, innerHeight], places };
}

/** The script: the function and its arguments, which reach it as data (JSON), never as code. */
export function findReaderScript(args: FindReaderArgs): string {
  const limits: PageLimits = { budgetMs: FIND_READ_BUDGET_MS, maxChars: FIND_READ_MAX_CHARS, maxMatches: FIND_READ_MAX, maxPlaceChars: FIND_PLACE_MAX_CHARS, ...FIND_SENTENCE_LIMITS };
  // U+2028 / U+2029 are line breaks in a script's source, though not in JSON.
  const data = (value: unknown): string => JSON.stringify(value).replace(/\u2028/gu, '\\u2028').replace(/\u2029/gu, '\\u2029');
  return `(${readMatches.toString()})(${data({ text: args.text, matchCase: args.matchCase, around: args.around })}, ${data(limits)})`;
}

/** Reads the matches in `target`'s page; `null` when it can't, takes too long or answers anything unexpected. */
export async function runFindReader(target: FindReadTarget, args: FindReaderArgs): Promise<FindReading | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const answer = await Promise.race([
      target.executeJavaScriptInIsolatedWorld(FIND_WORLD_ID, [{ code: findReaderScript(args) }]),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), FIND_READ_TIMEOUT_MS);
      }),
    ]);
    const parsed = FindReadingSchema.safeParse(answer);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
