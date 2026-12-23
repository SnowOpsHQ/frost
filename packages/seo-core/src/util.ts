import { SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { FINDING_SAMPLE_LIMIT } from '@app/specs/seo-rules.spec';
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

/**
 * The whitespace-separated, lowercased tokens of an attribute value (`rel`, robots `content` split on
 * commas too). `cut`: the value went on, so its last token may be the start of another and is left out.
 */
export function tokens(value: string, cut = false): string[] {
  return value
    .toLowerCase()
    .split(/[\s,]+/)
    .slice(0, cut ? -1 : undefined)
    .filter((token) => token !== '');
}

/** Whether a text was cut at its limit: it is longer than what was kept. */
export const isCut = (value: Pick<CappedText, 'text' | 'length'>): boolean => value.length > [...value.text].length;
