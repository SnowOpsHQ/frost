import { SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { FINDING_SAMPLE_LIMIT } from '@app/specs/seo-rules.spec';
import type { JsonLdBlock } from '@app/specs/seo-snapshot.spec';
import type { CappedText, FindingDetails, FindingFact } from './types';

// Small pure helpers the rules share.

/** `url` parsed, or `null` (never throws). */
export function parseUrl(url: string | null | undefined, base?: string): URL | null {
  if (!url) return null;
  try {
    return new URL(url, base);
  } catch {
    return null;
  }
}

/**
 * Whether `url`, as an audit keeps it, may have lost its end: it is as long as the extractor's cut
 * (`maxUrlChars`; one less where a character of two code units stood there). It is then another address.
 */
export const urlMayBeCut = (url: string): boolean => url.length >= SNAPSHOT_LIMITS.maxUrlChars - 1;

/** A host as a site: lowercased, without one leading `www.` (so `www.example.com` is `example.com`). */
export function siteHost(url: URL): string {
  const host = url.hostname.toLowerCase();
  return host.startsWith('www.') ? host.slice(4) : host;
}

/** `url` serialised without its `#fragment`. */
export function withoutFragment(url: URL): string {
  const copy = new URL(url.href);
  copy.hash = '';
  return copy.href;
}

/** `n characters` (singular for one). */
export function characters(n: number): string {
  return `${n.toLocaleString('en-US')} character${n === 1 ? '' : 's'}`;
}

/** `n` with thousands separators. */
export function formatCount(n: number): string {
  return n.toLocaleString('en-US');
}

/** The first `FINDING_SAMPLE_LIMIT` values. */
export function samples(values: readonly string[]): string[] {
  return values.slice(0, FINDING_SAMPLE_LIMIT);
}

export function fact(label: string, value: string): FindingFact {
  return { label, value };
}

export function details(facts: readonly FindingFact[], sampleValues: readonly string[] = [], count?: number): FindingDetails {
  return count === undefined ? { facts, samples: samples(sampleValues) } : { facts, samples: samples(sampleValues), count };
}

/** The words of a robots value and a `rel` that decide something. */
const DECIDING_WORDS: ReadonlySet<string> = new Set(['noindex', 'nofollow', 'none', 'sponsored', 'ugc', 'canonical', 'alternate']);

/**
 * `words` (lowercased) of a value. `cut`: the value went on, so its last word may be the start of another: it
 * counts only as one that decides something, which it almost always is, and is left out otherwise.
 */
export function wordsRead(words: readonly string[], cut = false): string[] {
  return words.filter((word, i) => word !== '' && (!cut || i < words.length - 1 || DECIDING_WORDS.has(word)));
}

/** The whitespace-separated, lowercased tokens of an attribute value (`rel`, robots `content` split on commas too). `cut`: as `wordsRead`. */
export function tokens(value: string, cut = false): string[] {
  return wordsRead(value.toLowerCase().split(/[\s,]+/), cut);
}

/** Whether a measured text goes on past what was kept of it: it is longer (in characters, as `length` counts), or was not read to its end. */
export const isCut = (value: CappedText): boolean => value.truncated === true || value.length > [...value.text].length;

/** An address that names its scheme: no base element moves it. */
export const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/** What a value is compared by. `starts`: it was cut, so all that is known is how it starts. */
export interface Part {
  readonly key: string;
  readonly starts?: string;
}

export const part = (key: string, cut = false): Part => (cut ? { key, starts: key } : { key });

/** Whether two values can be the same: two whole ones when they are, a cut one with any it can be the start of. */
export function mayMatch(a: Part, b: Part): boolean {
  if (a.starts === undefined && b.starts === undefined) return a.key === b.key;
  if (a.starts !== undefined && (b.starts ?? b.key).startsWith(a.starts)) return true;
  return b.starts !== undefined && (a.starts ?? a.key).startsWith(b.starts);
}

/** Whether a JSON-LD block does (`length` counts its UTF-16 code units). */
export const isBlockCut = (block: Pick<JsonLdBlock, 'text' | 'length' | 'truncated'>): boolean => block.truncated === true || block.length > block.text.length;
