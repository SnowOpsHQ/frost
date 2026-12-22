import type { SeoAudit } from '@app/seo-core';
import { SEO_CATEGORIES, SEO_CATEGORY_LABELS, SEO_SEVERITIES, type SeoCategory, type SeoSeverity } from '@app/specs/seo-rules.spec';
import { a11ySummary, type A11yView } from './compliance-view';
import type { StripMark } from './components/seo/ResultStrip';
import { formatCount } from './seo-view';

// Overview's 19 check areas (specs/seo-sidebar.feature.md, Overview and On-Page): each one's worst
// result, in the strip and in the Checks list, and the legend that counts them.

const SEVERITY_WORDS: Readonly<Record<SeoSeverity, readonly [one: string, many: string, withOne: string]>> = {
  error: ['error', 'errors', 'an error'],
  warning: ['warning', 'warnings', 'a warning'],
  info: ['notice', 'notices', 'a notice'],
};

export interface CheckArea extends StripMark<SeoCategory> {
  /** Its findings, of any severity. */
  readonly count: number;
  /** Why its check did not run, or not whole; `null`: it ran. */
  readonly notRun: string | null;
}

/** Why `category`'s check did not run on this page, as far as the audit says; `null`: it ran. */
function notRun(category: SeoCategory, audit: SeoAudit, accessibility: A11yView): string | null {
  switch (category) {
    case 'accessibility':
      return accessibility.kind === 'results' && !accessibility.report.partial ? null : a11ySummary(accessibility);
    case 'javascript':
      return audit.javascript.status === 'pending' ? 'Checking…' : audit.javascript.status === 'unavailable' ? 'Not available' : null;
    case 'performance':
      return audit.performance === null ? 'Not measured' : null;
    case 'security':
      return audit.compliance.security.headersKnown ? null : 'Headers not read';
    default:
      return null;
  }
}

/** Every check area in the rules' order. An area that did not run is never a pass; what it found still counts. */
export function checkAreas(audit: SeoAudit, accessibility: A11yView): CheckArea[] {
  return SEO_CATEGORIES.map((id) => {
    const findings = audit.findings.filter((finding) => finding.category === id);
    const counts = SEO_SEVERITIES.map((severity) => [severity, findings.filter((finding) => finding.severity === severity).length] as const).filter(([, count]) => count > 0);
    const reason = notRun(id, audit, accessibility);
    const words = counts.map(([severity, count]) => `${formatCount(count)} ${SEVERITY_WORDS[severity][count === 1 ? 0 : 1]}`).join(', ');
    return {
      id,
      name: SEO_CATEGORY_LABELS[id],
      status: counts[0]?.[0] ?? (reason === null ? 'pass' : 'unchecked'),
      result: [reason, words].filter(Boolean).join(' · ') || 'passed',
      count: findings.length,
      notRun: reason,
    };
  });
}

/** The strip's legend: how many areas each status has, only those with any. */
export function checkLegend(areas: readonly CheckArea[]): { readonly status: CheckArea['status']; readonly text: string }[] {
  const of = (status: CheckArea['status']) => areas.filter((area) => area.status === status);
  const legend: { status: CheckArea['status']; text: string }[] = [];
  for (const severity of SEO_SEVERITIES) {
    const count = of(severity).length;
    if (count > 0) legend.push({ status: severity, text: `${count} with ${SEVERITY_WORDS[severity][count === 1 ? 2 : 1]}` });
  }
  const passed = of('pass').length;
  if (passed > 0) legend.push({ status: 'pass', text: `${passed} passed` });
  const unchecked = of('unchecked');
  // One reason is named; several are only counted (each mark says its own).
  const reasons = new Set(unchecked.map((area) => area.result));
  if (unchecked.length > 0) legend.push({ status: 'unchecked', text: `${unchecked.length} ${reasons.size === 1 ? unchecked[0]!.result.toLowerCase() : 'not complete'}` });
  return legend;
}
