import { SITEMAP_LIMITS } from '@app/specs/seo-checks.spec';
import { SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { parseUrl } from '../util';
import { linkTargetKey } from './links';
import { ROBOTS_ABSENT_STATUSES, type RobotsFetchOutcome } from '@app/specs/seo-indexability.spec';

/**
 * How much of a site's robots.txt was read, so what is known of the lines it has: another question than
 * what crawlers may do, who treat a file they are refused as none. Only one that is not there (404, 410) has none.
 */
export function robotsFileState({ outcome, status, truncated }: { readonly outcome: RobotsFetchOutcome; readonly status: number | null; readonly truncated: boolean }): 'pending' | 'full' | 'part' | 'absent' | 'unread' {
  if (outcome === 'pending') return 'pending';
  if (outcome === 'ok') return truncated ? 'part' : 'full';
  return outcome === 'unavailable' && status !== null && ROBOTS_ABSENT_STATUSES.includes(status) ? 'absent' : 'unread';
}

/** Which of robots.txt's sitemaps a check starts from. */
export interface SitemapPlan {
  /** The addresses it reads, in the order named: none, and it tries /sitemap.xml. */
  readonly sources: readonly string[];
  /** Usable addresses past `SITEMAP_LIMITS.maxSources`: left out, unless an index names one of them. */
  readonly over: readonly string[];
  /** Lines with no address frost can read: not `http(s)`, or longer than it keeps. */
  readonly unusable: number;
}

/** The plan for the `Sitemap:` values `raws` of a robots.txt at `base`: each usable address once, the first ones of those. */
export function sitemapPlan(raws: readonly string[], base: string): SitemapPlan {
  const named = raws.map((raw) => linkTargetKey(parseUrl(raw, base)?.href ?? '')).filter((url) => url !== null && url.length <= SNAPSHOT_LIMITS.maxUrlChars) as string[];
  const usable = [...new Set(named)];
  return { sources: usable.slice(0, SITEMAP_LIMITS.maxSources), over: usable.slice(SITEMAP_LIMITS.maxSources), unusable: raws.length - named.length };
}
