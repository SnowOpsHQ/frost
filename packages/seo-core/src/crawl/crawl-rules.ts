import type { ExtractedSnapshot, PageContext } from '@app/specs/seo-snapshot.spec';
import { CRAWL_RULE_IDS } from '@app/specs/site-crawl.spec';
import { auditSummary } from '../audit';
import { RULES } from '../rules';
import type { SeoRule } from '../types';

// The crawl's rule set (spec `site-crawl.spec.ts`, `CRAWL_RULE_IDS`, `CRAWL_SCORE_LABEL`; acceptance
// `site-crawl.feature.md`, The audit; plan Decision 6 and Decision 3 K-B2). A crawled page is audited
// with these rules only, so its score is the served-HTML score, never the sidebar's health score.

const CRAWL: ReadonlySet<string> = new Set(CRAWL_RULE_IDS);

/** The catalogue's rules listed in `CRAWL_RULE_IDS`, in catalogue order. */
export const CRAWL_RULES: readonly SeoRule[] = RULES.filter((rule) => CRAWL.has(rule.id));

/** The served-HTML audit of a crawled page: its snapshot with its context, no speed measurement, no served comparison, `CRAWL_RULES` only. */
export function crawlAudit(snapshot: ExtractedSnapshot, context: PageContext) {
  // `lang` and the viewport have no count: in HTML not read to its end, one that was not found is not known to be missing.
  const rules = snapshot.partial ? CRAWL_RULES.filter((rule) => !(rule.id === 'lang-missing' && snapshot.lang === null) && !(rule.id === 'viewport-missing' && snapshot.viewport === null)) : CRAWL_RULES;
  return auditSummary({ ...snapshot, ...context, performance: null, served: null }, rules);
}
