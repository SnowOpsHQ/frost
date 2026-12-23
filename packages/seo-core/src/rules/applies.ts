import type { SeoRuleId } from '@app/specs/seo-rules.spec';
import { robotsFileState } from '../checks/sitemaps';
import type { PageSnapshot } from '../types';

// Whether a rule applies to the page at all (acceptance `seo-rules.feature.md`, Audit and score,
// passed-counts-rules-that-ran). What a rule reads, and whether it was read, is `coverage.ts`'s; here
// is the rest: HSTS and mixed content only exist over https, INP has a value only once the reader has
// used the page, a robots.txt that was refused says nothing of its lines, and the link, sitemap and
// hreflang checks run when the reader starts them. A rule that does not apply finds nothing, and is
// not counted as passed either.

type Applies = (snapshot: PageSnapshot) => boolean;

const https: Applies = (s) => /^https:/i.test(s.url);
const interacted: Applies = (s) => s.performance?.vitals.inp != null;

const APPLIES: Partial<Readonly<Record<SeoRuleId, Applies>>> = {
  'hsts-missing': https,
  'hsts-short-max-age': https,
  'mixed-content-active': https,
  'mixed-content-passive': https,
  'inp-poor': interacted,
  'inp-needs-improvement': interacted,
  'robots-txt-no-sitemap': (s) => s.robots == null || robotsFileState(s.robots) !== 'unread',
  'render-blocking-scripts': (s) => !!s.blockingScripts,
  'links-broken': (s) => !!s.checks?.links,
  'links-internal-redirect': (s) => !!s.checks?.links,
  'sitemap-page-not-listed': (s) => s.checks?.sitemaps?.listed != null,
  'sitemap-unreachable': (s) => !!s.checks?.sitemaps,
  'hreflang-no-return-link': (s) => !!s.checks?.hreflang,
};

export function ruleApplies(id: SeoRuleId, snapshot: PageSnapshot): boolean {
  return APPLIES[id]?.(snapshot) ?? true;
}
