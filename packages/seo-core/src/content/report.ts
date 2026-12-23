import { CONTENT_LIMITS, type NgramPlace, type TargetQueryPlace } from '@app/specs/seo-content.spec';
import { headingsReading, type Reading } from '../coverage';
import type { CappedText, PageHeading, PageSnapshot } from '../types';
import { described } from '../rules/head';
import { parseUrl } from '../util';
import { ngramTables, type NgramTables } from './ngrams';
import { readability, sentenceTerms, type Readability } from './readability';
import { sentenceReport, type SentenceReport } from './sentences';
import { measureSnippet, snippetText, type SnippetCut } from './widths';
import { cappedRuns, contentLanguage, fieldRuns, primaryLanguage, stopWordsFor, wordRuns, type ContentLanguage } from './words';

// The Content panel's report (spec `seo-content.spec.ts`; acceptance `seo-content.feature.md`):
// built by `runAudit`, so in the analysis worker, from the validated snapshot only.

/**
 * The page's fields as runs of normalised words (`fieldRuns`: a run ends at punctuation and between
 * elements, so a phrase never spans two of them), each field at most `maxFieldWords` words.
 */
export type ContentFields = Readonly<Record<TargetQueryPlace | NgramPlace, readonly (readonly string[])[]>>;

type FieldId = keyof ContentFields;

export interface ContentReport {
  /** The snapshot carried visible text (an older extractor's did not). */
  readonly available: boolean;
  /** The visible text was cut (`VisibleTextSchema.truncated`): counts are of what was read. */
  readonly truncated: boolean;
  readonly language: ContentLanguage;
  /** Words read from the visible text. */
  readonly words: number;
  readonly ngrams: NgramTables;
  readonly readability: Readability;
  /** Sentence statistics and difficult sentences (information; for every language). */
  readonly sentences: SentenceReport;
  /** The page's title and description cut at the budgets; `null` when it has none. */
  readonly snippet: {
    readonly title: SnippetCut | null;
    readonly descriptionDesktop: SnippetCut | null;
    readonly descriptionMobile: SnippetCut | null;
  };
  readonly fields: ContentFields;
  /** How far each field was read: a word that is not in it is absent only from one read in `full`; `none`: no word of it was. */
  readonly fieldsRead: Readonly<Record<FieldId, Reading['read']>>;
}

/** A text's words; one that was cut may have lost part of its last word, which is then not one the page has. */
function textRuns(text: string, cut: boolean, lang: string | null): string[][] {
  const runs = fieldRuns(text, lang);
  return cut && /[\p{L}\p{N}]$/u.test(text) ? [...runs.slice(0, -1), ...runs.slice(-1).map((run) => run.slice(0, -1)).filter((run) => run.length > 0)] : runs;
}

/** Headings' words, each a run of its own, at most `maxFieldWords` in all. */
function headingRuns(headings: readonly PageHeading[], lang: string | null): string[][] {
  return headings.some((heading) => heading.truncated)
    ? headings.flatMap((heading) => textRuns(heading.text, heading.truncated === true, lang))
    : fieldRuns(headings.map((heading) => heading.text), lang);
}

/** How far each of `fields` was read. */
function fieldsRead(s: PageSnapshot, fields: ContentFields): ContentReport['fieldsRead'] {
  const headings = headingsReading(s.partial, s.headings.length, s.headingTotal).read === 'full';
  const uncut = (list: readonly PageHeading[]) => headings && list.every((heading) => !heading.truncated);
  const text = s.visibleText;
  const description = described(s);
  const count = (id: FieldId) => fields[id].reduce((sum, run) => sum + run.length, 0);
  const whole: Record<FieldId, boolean> = {
    title: s.titleTotal === 0 || (s.titles[0] !== undefined && !isCut(s.titles[0])),
    h1: uncut(s.headings.filter((h) => h.level === 1)),
    description: description ? !isCut(description) : s.metaDescriptions.length >= s.metaDescriptionTotal,
    url: true,
    // The first words are the text's start, which is read first.
    'first-words': text !== undefined && (!text.truncated || count('first-words') >= CONTENT_LIMITS.firstWords),
    headings: uncut(s.headings.filter((h) => h.level > 1)),
  };
  const read = (id: FieldId): Reading['read'] => (whole[id] && (id === 'first-words' || count(id) < CONTENT_LIMITS.maxFieldWords) ? 'full' : count(id) === 0 ? 'none' : 'part');
  return { title: read('title'), h1: read('h1'), description: read('description'), url: read('url'), 'first-words': read('first-words'), headings: read('headings') };
}

const isCut = (value: CappedText): boolean => value.length > value.text.length;

/** A URL's words: its host (without `www.`), then each decoded path segment, as runs; words split at `- _ . + ~ = &`. */
export function urlTerms(url: string, lang: string | null): string[][] {
  const parsed = parseUrl(url);
  if (!parsed) return [];
  let path = parsed.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // Keep the path as written.
  }
  const host = parsed.hostname.replace(/^www\./, '');
  return fieldRuns([host, ...path.split('/')].map((part) => part.replace(/[-_.+~=&]+/g, ' ')), lang);
}

/** The report of `s` (validated snapshot). */
export function contentReport(s: PageSnapshot): ContentReport {
  const text = s.visibleText?.text ?? '';
  const declared = primaryLanguage(s.lang);
  // Words are segmented for the declared language; a detected one only chooses the stop-words.
  const unfiltered = wordRuns(text, declared, null);
  const language = contentLanguage(s.lang, unfiltered.flat());
  const stop = stopWordsFor(language.code);
  const runs = stop ? unfiltered.map((run) => run.map((word) => (word.weak || !stop.has(word.term) ? word : { term: word.term, weak: true }))) : unfiltered;
  const lang = language.code;
  const title = s.titles[0]?.text ?? '';
  const describedBy = described(s);
  const description = describedBy?.text ?? '';
  const fields: ContentFields = {
    title: textRuns(title, s.titles[0] !== undefined && isCut(s.titles[0]), lang),
    h1: headingRuns(s.headings.filter((h) => h.level === 1), lang),
    description: textRuns(description, describedBy !== null && isCut(describedBy), lang),
    url: urlTerms(s.url, lang),
    // The words already read, when they were read for the same language.
    'first-words': lang === declared ? cappedRuns(unfiltered, CONTENT_LIMITS.firstWords) : fieldRuns(text, lang, CONTENT_LIMITS.firstWords),
    headings: headingRuns(s.headings.filter((h) => h.level > 1), lang),
  };
  const parts = sentenceTerms(text, lang);
  const measured = measureSnippet(title, description);
  return {
    available: s.visibleText !== undefined,
    truncated: s.visibleText?.truncated ?? false,
    language,
    words: runs.reduce((sum, run) => sum + run.length, 0),
    ngrams: ngramTables(runs, fields),
    readability: readability(text, lang, parts),
    sentences: sentenceReport(text, lang, parts),
    snippet: {
      title: snippetText(title) === '' ? null : measured.title,
      descriptionDesktop: snippetText(description) === '' ? null : measured.descriptionDesktop,
      descriptionMobile: snippetText(description) === '' ? null : measured.descriptionMobile,
    },
    fields,
    fieldsRead: fieldsRead(s, fields),
  };
}
