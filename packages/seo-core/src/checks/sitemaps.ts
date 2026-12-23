import { SITEMAP_LIMITS } from '@app/specs/seo-checks.spec';
import { SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { parseUrl } from '../util';
import { linkTargetKey } from './links';

/** Which of robots.txt's sitemaps a check starts from. */
export interface SitemapPlan {
  /** The addresses it reads, in the order named: none, and it tries /sitemap.xml. */
  readonly sources: readonly string[];
  /** Usable addresses past `SITEMAP_LIMITS.maxSources`. */
  readonly over: number;
  /** Lines with no address frost can read: not `http(s)`, or longer than it keeps. */
  readonly unusable: number;
}

/** The plan for the `Sitemap:` values `raws` of a robots.txt at `base`: each usable address once, the first ones of those. */
export function sitemapPlan(raws: readonly string[], base: string): SitemapPlan {
  const named = raws.map((raw) => linkTargetKey(parseUrl(raw, base)?.href ?? '')).filter((url) => url !== null && url.length <= SNAPSHOT_LIMITS.maxUrlChars) as string[];
  const usable = [...new Set(named)];
  const sources = usable.slice(0, SITEMAP_LIMITS.maxSources);
  return { sources, over: usable.length - sources.length, unusable: raws.length - named.length };
}
