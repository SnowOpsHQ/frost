import { NOINDEX_VERDICT_NAMES } from '@app/specs/seo-indexability.spec';
import type { PageSnapshot } from '@app/specs/seo-snapshot.spec';
import { tokens } from '../util';

// Whose noindex decides the verdict (spec `seo-indexability.spec.ts`, `NOINDEX_VERDICT_NAMES`): the
// generic robots tag and Googlebot's; another crawler's is a warning naming it.

const VERDICT_NAMES: ReadonlySet<string> = new Set(NOINDEX_VERDICT_NAMES);

/** Which tags a check reads: all of them, those that decide the verdict (`NOINDEX_VERDICT_NAMES`), or the other crawlers'. */
export type NoindexScope = 'all' | 'verdict' | 'other';

/** Whether a robots name (`robots` for the generic tag) is in `scope`. */
export function inScope(name: string, scope: NoindexScope): boolean {
  return scope === 'all' || (scope === 'verdict') === VERDICT_NAMES.has(name);
}

/** The robots metas (generic or crawler-specific, in `scope`) carrying any of `directives`; of one that was cut, not its last word, which may go on. */
export function robotsMetaWith(metas: Readonly<PageSnapshot['metaRobots']>, directives: readonly string[], scope: NoindexScope = 'all'): PageSnapshot['metaRobots'] {
  return metas.filter((meta) => inScope(meta.name, scope) && tokens(meta.content, meta.truncated).some((token) => directives.includes(token)));
}
