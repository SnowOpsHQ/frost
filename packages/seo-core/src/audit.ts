import { NOINDEX_SCORE_CAP, NOT_INDEXABLE_RULES, SCORE_BANDS, SEO_SEVERITIES, SEVERITY_WEIGHTS, type ScoreBand, type SeoCategory, type SeoRuleId, type SeoSeverity } from '@app/specs/seo-rules.spec';
import type { PanelStatus } from '@app/specs/seo-sidebar.spec';
import { RULES } from './rules';
import type { Finding, PageFacts, PageSnapshot, SeoAudit, SeoRule, SeverityCounts } from './types';
import { described, robotsWith } from './rules/head';
import { ruleApplies } from './rules/applies';
import { aiReadinessReport } from './ai-readiness';
import { complianceReport } from './compliance';
import { contentReport } from './content/report';
import { auditCoverage, ruleRead } from './coverage';
import { indexabilityReport } from './indexability';
import { javascriptReport } from './javascript/report';
import { pageTypeOf } from './page-type';
import { speedReport } from './performance';
import { analyseSchema } from './schema';
import { relFlags } from './links';

// Running the rules over a snapshot, ranking the findings and scoring them (spec
// `seo-rules.spec.ts`, Health score; acceptance `seo-rules.feature.md`, Audit and score).

/** The `security` rules (the Compliance panel's verdict reads their severities). */
const SECURITY_RULES: ReadonlySet<SeoRuleId> = new Set(RULES.filter((rule) => rule.category === 'security').map((rule) => rule.id));

const NO_CHECK_RUNS: SeoAudit['checkRuns'] = { links: null, sitemaps: null, hreflang: null };

const SEVERITY_RANK: Readonly<Record<SeoSeverity, number>> = { error: 0, warning: 1, info: 2 };

/**
 * The health score of `findings` (0–100): `round(100 × Π (1 − SEVERITY_WEIGHTS[severity]))` over
 * the failing rules, each rule once however many findings it has; at most `NOINDEX_SCORE_CAP` while
 * a rule in `NOT_INDEXABLE_RULES` fails.
 */
export function scoreAudit(findings: readonly Pick<Finding, 'ruleId' | 'severity'>[]): number {
  const seen = new Set<string>();
  let remaining = 1;
  for (const finding of findings) {
    if (seen.has(finding.ruleId)) continue;
    seen.add(finding.ruleId);
    remaining *= 1 - SEVERITY_WEIGHTS[finding.severity];
  }
  const score = Math.min(100, Math.max(0, Math.round(100 * remaining)));
  return NOT_INDEXABLE_RULES.some((id) => seen.has(id)) ? Math.min(score, NOINDEX_SCORE_CAP) : score;
}

/** The band a score falls in (`SCORE_BANDS`, first match). */
export function scoreBand(score: number): ScoreBand {
  return (SCORE_BANDS.find((band) => score >= band.min) ?? SCORE_BANDS[SCORE_BANDS.length - 1]!).id;
}

const RULE_ORDER = new Map(RULES.map((rule, index) => [rule.id, index]));

/** Errors first, then warnings, then info; each group in catalog order (stable). */
export function rankFindings(findings: readonly Finding[]): Finding[] {
  return [...findings].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || (RULE_ORDER.get(a.ruleId) ?? 0) - (RULE_ORDER.get(b.ruleId) ?? 0));
}

export function countSeverities(findings: readonly Finding[]): SeverityCounts {
  const counts = Object.fromEntries(SEO_SEVERITIES.map((severity) => [severity, 0])) as Record<SeoSeverity, number>;
  for (const finding of findings) counts[finding.severity] += 1;
  return counts;
}

/**
 * A panel's rail dot: `error` if a finding in `categories` is an error, `warn` if one is a
 * warning, else `pass` (info never colours a dot).
 */
export function panelStatus(findings: readonly Pick<Finding, 'category' | 'severity'>[], categories: readonly SeoCategory[]): PanelStatus {
  const mine = findings.filter((finding) => categories.includes(finding.category));
  if (mine.some((finding) => finding.severity === 'error')) return 'error';
  if (mine.some((finding) => finding.severity === 'warning')) return 'warn';
  return 'pass';
}

/** What the On-Page panel shows, from the snapshot. */
export function pageFacts(s: PageSnapshot): PageFacts {
  const count = (kind: string) => s.links.filter((link) => link.kind === kind).length;
  return {
    url: s.url,
    title: s.titles[0] ?? null,
    titleTotal: s.titleTotal,
    description: described(s),
    descriptionTotal: s.metaDescriptionTotal,
    canonical: s.canonicals[0] ? (s.canonicals[0].resolved ?? s.canonicals[0].href) : null,
    canonicalTruncated: s.canonicals[0]?.truncated === true,
    canonicalTotal: s.canonicalTotal,
    robotsTotal: s.metaRobotsTotal ?? (s.partial ? null : s.metaRobots.length),
    robots: s.metaRobots.length > 0 ? s.metaRobots.map((meta) => `${meta.name}: ${meta.content}`).join(' · ') : null,
    noindexFor: [...new Set(robotsWith(s, ['noindex', 'none']).map((meta) => meta.name))],
    ogUrl: s.ogUrl,
    lang: s.lang,
    viewport: s.viewport,
    headings: s.headings,
    headingTotal: s.headingTotal,
    headingsTruncated: s.headingsTruncated === true,
    truncatedFields: s.truncatedFields ?? [],
    wordCount: s.wordCount,
    textTruncated: s.textTruncated,
    blockingScriptsTruncated: s.blockingScripts?.truncated === true,
    partial: s.partial,
    links: {
      analysed: s.links.length,
      total: s.linkTotal,
      internal: count('internal'),
      external: count('external'),
      other: count('other'),
      nofollow: s.links.filter((link) => relFlags(link).nofollow).length,
    },
    images: { analysed: s.images.length, total: s.imageTotal, missingAlt: s.images.filter((image) => image.alt === null).length },
    linkList: s.links,
    imageList: s.images,
    social: s.social,
  };
}

/** Shared by Site Crawl and the SEO Sheet. Only the latter needs the panel reports. */
export function auditSummary(snapshot: PageSnapshot, rules: readonly SeoRule[]) {
  const findings: Finding[] = [];
  for (const rule of rules) {
    const result = rule.check(snapshot);
    if (result === null) continue;
    findings.push({ ruleId: rule.id, category: rule.category, severity: rule.severity, title: rule.title, why: rule.why, fix: rule.fix, details: result });
  }
  const ranked = rankFindings(findings);
  const score = scoreAudit(ranked);
  const page = pageFacts(snapshot);
  const indexability = indexabilityReport(snapshot, new Set(ranked.map((finding) => finding.ruleId)), page.noindexFor);
  return {
    url: snapshot.url,
    takenAt: snapshot.extractedAt,
    durationMs: snapshot.durationMs,
    score,
    band: scoreBand(score),
    indexable: indexability.verdict !== 'not-indexable',
    counts: countSeverities(ranked),
    findings: ranked,
    page,
    indexability,
  };
}

/** The complete audit for the SEO Sheet. */
export function runAudit(snapshot: PageSnapshot, rules: readonly SeoRule[] = RULES): SeoAudit {
  const summary = auditSummary(snapshot, rules);
  const compliance = complianceReport(snapshot, new Map(summary.findings.map((finding) => [finding.ruleId, finding.severity])), SECURITY_RULES);
  const audit = {
    ...summary,
    schema: analyseSchema(snapshot),
    performance: snapshot.performance ? speedReport(snapshot.performance) : null,
    compliance,
    content: contentReport(snapshot),
    javascript: javascriptReport(snapshot),
    aiReadiness: aiReadinessReport(snapshot),
    pageType: pageTypeOf(snapshot),
    checkRuns: snapshot.checks?.startedAt ?? NO_CHECK_RUNS,
  };
  // A rule passed when it applies here, all it reads was read, and it found nothing.
  const coverage = auditCoverage(audit);
  const failed = new Set(audit.findings.map((finding) => finding.ruleId));
  return { ...audit, passed: rules.filter((rule) => !failed.has(rule.id) && ruleApplies(rule.id, snapshot) && ruleRead(rule.id, coverage)).length };
}
