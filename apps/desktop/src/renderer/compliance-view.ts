import { accessibilityReading, formatDuration, scriptSources, type AccessibilityReport, type AuditCoverage, type Finding, type SecurityHeaderRow, type SecurityReport } from '@app/seo-core';
import type { ResponseSource } from '@app/specs/seo-indexability.spec';
import { SECURITY_VERDICT_LABELS, A11Y_FAIL_MESSAGES, A11Y_IMPACTS, A11Y_PANEL_NODES, A11Y_RUN_MESSAGES, A11Y_TIMEOUT_MS, type A11yImpact, type AccessibilityRunState, type SecurityHeaderName, type SecurityVerdict } from '@app/specs/seo-compliance.spec';
import type { Tone } from './indexability-view';
import { formatCount } from './seo-view';

// Pure helpers behind the Compliance panel (acceptance `seo-compliance.feature.md`, Renderer
// helpers): frost's own labels and tones for the security card and header rows, and what the
// accessibility section shows for a run state and the audit's report. Every value they take from
// the audit is rendered as text by the panel.

/** What the security verdict card says under its label. `whole`: all of the headers and resources were read, so what was not found is not there. */
export function securitySummary(security: Pick<SecurityReport, 'verdict' | 'headersKnown' | 'mixed' | 'https'>, whole = true): string {
  const summaries: Readonly<Record<SecurityVerdict, string>> = {
    secure: whole ? 'Served over HTTPS with no mixed content or risky settings.' : 'Served over HTTPS. No mixed content or risky settings in what frost read.',
    attention: `Served over ${security.https ? 'HTTPS' : 'http from this computer'}, but something weakens it.`,
    insecure: security.mixed.active.length > 0 ? 'The page names scripts, styles or frames over plain HTTP.' : 'The page is not served over HTTPS.',
    unknown: 'Served over HTTPS. The page asks for something over plain HTTP, and what browsers do with it is not known.',
    local: 'Served over http from this computer, which browsers treat as secure.',
  };
  const base = summaries[security.verdict];
  return security.headersKnown ? base : `${base} Its response headers are not available, so header checks are unknown.`;
}

/** A header row's tone: present and good is ok; weak or missing is a warning (Permissions-Policy, which no rule reads, is muted); unknown and not applicable are muted. */
export function headerTone(row: Pick<SecurityHeaderRow, 'name' | 'state'>): Tone {
  switch (row.state) {
    case 'good':
      return 'ok';
    case 'weak':
      return 'warn';
    case 'missing':
      return row.name === 'permissions-policy' ? 'muted' : 'warn';
    default:
      return 'muted';
  }
}

/** Why the header checks are unknown (`null` when the headers are known). */
export function headersUnknownNote(security: Pick<SecurityReport, 'headersKnown' | 'responseSource'>): string | null {
  if (security.headersKnown) return null;
  const notes: Readonly<Record<ResponseSource, string>> = {
    network: 'The response’s headers are not available.',
    cache: 'The response’s headers are not available.',
    navigation: 'Headers unknown: this page came from the back/forward cache or memory, so frost saw no response. Reload to check them.',
    'in-page': 'Headers unknown: the address changed inside the page, so there is no response for it. Reload to check them.',
  };
  return security.responseSource === null ? 'Headers unknown: frost saw no response for this tab. Reload the page to check them.' : notes[security.responseSource];
}

export interface SecurityStep {
  readonly id: 'https' | 'mixed' | 'hsts';
  readonly title: string;
  readonly note: string;
  /** `muted`: waiting for the page to be on HTTPS, or not known. */
  readonly tone: Tone;
}

/** The verdict in words. "Secure" is the whole page's: with something not read it is only what was found. */
export function securityLabel(verdict: SecurityVerdict, whole: boolean): string {
  return verdict === 'secure' && !whole ? 'Nothing risky found' : SECURITY_VERDICT_LABELS[verdict];
}

/** The three checks that build on each other: HTTPS, then mixed content and HSTS, which wait for it. `read`: the page's readings. */
export function securitySteps(security: SecurityReport, read: Pick<AuditCoverage['inputs'], 'mixedActive' | 'mixedPassive' | 'hsts'>): SecurityStep[] {
  const { https, loopback, mixed } = security;
  const count = mixed.active.length + mixed.passive.length;
  const header = security.headers.find((row) => row.name === 'strict-transport-security');
  const state = header?.state;
  const whole = read.mixedActive.read === 'full' && read.mixedPassive.read === 'full';
  const waiting = loopback ? 'Checked only on a page served over HTTPS.' : null;
  const first: SecurityStep = https
    ? { id: 'https', title: 'Served over HTTPS', note: 'Browsers encrypt what this page sends and receives.', tone: 'ok' }
    : loopback
      ? { id: 'https', title: 'Served from this computer', note: 'Over http, which browsers treat as secure here.', tone: 'muted' }
      : { id: 'https', title: 'Page is not served over HTTPS', note: '', tone: 'error' };
  const mixedStep = (note: string, tone: Tone): SecurityStep => ({ id: 'mixed', title: 'Mixed content', note, tone });
  const hstsStep = (note: string, tone: Tone): SecurityStep => ({ id: 'hsts', title: 'HSTS', note, tone });
  return [
    first,
    !https
      ? mixedStep(waiting ?? 'Checked once the page is on HTTPS.', 'muted')
      : mixed.upgradeUnknown
        ? mixedStep(`${mixed.truncated ? 'At least ' : ''}${countLabel(mixed.total, 'http address', 'http addresses')}, not known whether upgraded.`, 'muted')
        : count > 0
          ? mixedStep(`The page names ${mixed.truncated ? 'at least ' : ''}${countLabel(mixed.total, 'address', 'addresses')} over plain http.`, mixed.active.length > 0 ? 'error' : 'warn')
          : mixed.upgraded.length > 0
            ? whole
              ? mixedStep('Upgraded to https by the page’s policy.', 'ok')
              : mixedStep('What frost read is upgraded to https by the page’s policy. Not all of the page was read.', 'muted')
            : !whole
              ? mixedStep('None in the part of the page frost read.', 'muted')
              : mixedStep('None found on the page.', 'ok'),
    !https
      ? hstsStep(waiting ?? 'Browsers ignore it until then.', 'muted')
      : state === 'good'
        ? read.hsts.read === 'full'
          ? hstsStep('On: browsers go straight to https.', 'ok')
          : hstsStep('On: browsers go straight to https. The header was read in part.', 'muted')
        : state === 'weak'
          ? hstsStep(security.hsts === null ? 'Sent, but not valid: browsers ignore it.' : security.hsts.maxAge === 0 ? 'Sent with max-age 0, which turns it off.' : `On, but only for ${formatDuration(security.hsts.maxAge)}.`, 'warn')
          : state === 'missing'
            ? hstsStep('Not sent.', 'warn')
            : hstsStep(read.hsts.read === 'part' ? 'Not known: the header was read in part.' : 'Not known: the response’s headers were not seen.', 'muted'),
  ];
}

/** Which step a security finding belongs to; the others are about the headers. */
export const STEP_FINDINGS: Readonly<Partial<Record<string, SecurityStep['id']>>> = {
  'https-missing': 'https',
  'mixed-content-active': 'mixed',
  'mixed-content-passive': 'mixed',
  'hsts-missing': 'hsts',
  'hsts-short-max-age': 'hsts',
};

/** What a finding about the headers asks to change. */
export interface SecurityFix {
  /** The header whose row it is under. */
  readonly row: SecurityHeaderName;
  /** What to change, in words; `null`: the header itself, by its label. */
  readonly part: string | null;
  /** It is a tag of the page, not a header. */
  readonly tag: boolean;
  /** There is one, to tighten; else one is to add. */
  readonly weak: boolean;
}

type FixFacts = Pick<SecurityReport, 'headers' | 'frameAncestorsSet' | 'referrerFrom' | 'cspPolicies'>;

/**
 * What the finding of `ruleId` asks to change: the policy in effect, for the summary and for where its fix is
 * shown alike. A header's `frame-ancestors` overrides X-Frame-Options, and a referrer meta tag its header:
 * changing the one overridden does nothing. `null`: it is not about the headers.
 */
export function securityFix(ruleId: string, { headers, frameAncestorsSet, referrerFrom, cspPolicies }: FixFacts): SecurityFix | null {
  const header = (row: SecurityHeaderName): SecurityFix => ({ row, part: null, tag: false, weak: headers.some(({ name, state, fromMeta }) => name === row && state === 'weak' && !fromMeta) });
  switch (ruleId) {
    case 'csp-missing':
      return header('content-security-policy');
    case 'csp-unsafe-inline': {
      const scripts = cspPolicies.filter((policy) => scriptSources(policy) !== null);
      return scripts.length > 0 && scripts.every((policy) => policy.source === 'meta')
        ? { row: 'content-security-policy', part: 'The Content-Security-Policy meta tag', tag: true, weak: true }
        : { ...header('content-security-policy'), weak: true };
    }
    case 'nosniff-missing':
      return header('x-content-type-options');
    case 'clickjacking-unprotected':
      return frameAncestorsSet ? { row: 'content-security-policy', part: 'Content-Security-Policy frame-ancestors', tag: false, weak: true } : header('x-frame-options');
    case 'referrer-policy-missing':
      return header('referrer-policy');
    case 'referrer-policy-unsafe':
      return referrerFrom === 'meta' ? { row: 'referrer-policy', part: 'The referrer meta tag', tag: true, weak: true } : { ...header('referrer-policy'), weak: true };
    default:
      return null;
  }
}

/** The headers block: its title, and the headers the findings ask for (`weak`: sent, but to tighten). `findings`: all of the page's security; HSTS has a check of its own. `whole`: every header was read whole. */
export function headersToAdd(security: FixFacts & Pick<SecurityReport, 'headersKnown'>, findings: readonly Pick<Finding, 'ruleId'>[], whole = true): { readonly title: string; readonly named: readonly { readonly label: string; readonly weak: boolean }[] } {
  const fixes = findings.flatMap(({ ruleId }) => securityFix(ruleId, security) ?? []);
  const asked = security.headers.flatMap((row) => fixes.filter((fix) => fix.row === row.name).map((fix) => ({ ...fix, label: fix.part ?? row.label })));
  const named = asked.filter(({ label }, i) => asked.findIndex((one) => one.label === label) === i).map(({ label, weak }) => ({ label, weak }));
  const hsts = findings.some((finding) => STEP_FINDINGS[finding.ruleId] === 'hsts');
  const missing = named.filter((row) => !row.weak).length;
  // Two things to change in one header are one; a header and a meta tag of one name are two.
  const weak = new Set(asked.map(({ row, tag }) => `${row}${tag ? ' tag' : ''}`)).size;
  const policies = asked.some(({ tag }) => tag);
  const title =
    missing > 0 ? `${countLabel(missing, 'security header', 'security headers')} to add` : named.length > 0 ? `${policies ? countLabel(weak, 'security policy', 'security policies') : countLabel(weak, 'security header', 'security headers')} to tighten` : !security.headersKnown ? 'Security headers not known' : `No ${hsts ? 'other ' : ''}security header to fix${whole ? '' : ' in what frost read'}`;
  return { title, named };
}

/** What the mixed content card adds under its list: upgraded by the CSP, or maybe (a CSP not read to its end); `null` otherwise. */
export function mixedNote(mixed: SecurityReport['mixed']): string | null {
  if (mixed.upgraded.length > 0) return 'The page’s Content Security Policy has upgrade-insecure-requests: browsers fetch these over https, so they are not mixed content.';
  if (mixed.upgradeUnknown) return 'The page’s Content Security Policy was cut, left out or not read, so whether it upgrades these to https is unknown: not counted as issues.';
  return null;
}

/** What the accessibility section shows. */
export type A11yView =
  | { readonly kind: 'idle' }
  | { readonly kind: 'running'; readonly startedAt: number }
  | { readonly kind: 'scoring' }
  | { readonly kind: 'results'; readonly report: Extract<AccessibilityReport, { status: 'done' }> }
  | { readonly kind: 'timed-out' }
  | { readonly kind: 'failed'; readonly message: string }
  | { readonly kind: 'invalid' };

/**
 * The accessibility section for a run state and the audit's report: a run in progress shows its
 * progress; results in the audit show them (also when the run state is `idle` but the audit has
 * them: an earlier run of the same document); an answer not scored yet shows "Scoring", also when the
 * audit still has an earlier run's.
 */
export function a11yView(run: AccessibilityRunState, report: AccessibilityReport): A11yView {
  if (run.status === 'running') return { kind: 'running', startedAt: run.startedAt ?? 0 };
  if (run.status === 'timed-out') return { kind: 'timed-out' };
  if (run.status === 'failed') return { kind: 'failed', message: run.reason ? A11Y_FAIL_MESSAGES[run.reason] : A11Y_RUN_MESSAGES.failed };
  if (report.status === 'done' && (run.startedAt === null || report.ranAt >= run.startedAt)) return { kind: 'results', report };
  if (report.status === 'invalid') return { kind: 'invalid' };
  return run.status === 'done' ? { kind: 'scoring' } : { kind: 'idle' };
}

/** The check in a word or two: why not all of it was read (`accessibilityReading`, as Overview says it), or that it is done. */
export function a11ySummary(view: A11yView): string {
  return accessibilityReading(view).why ?? 'Run complete';
}

/** Whole seconds since `startedAt`, at most the run's time cap (for the progress line). */
export function elapsedSeconds(startedAt: number, now: number): number {
  return Math.max(0, Math.min(Math.floor((now - startedAt) / 1_000), A11Y_TIMEOUT_MS / 1_000));
}

/** How far through the time cap a run is, 0–1 (the progress bar's fill, an SVG attribute). */
export function runProgress(startedAt: number, now: number): number {
  return Math.max(0, Math.min((now - startedAt) / A11Y_TIMEOUT_MS, 1));
}

/** Violated rules per impact, worst first (every impact, zeros included). */
export function impactCounts(report: Extract<AccessibilityReport, { status: 'done' }>): { impact: A11yImpact; rules: number; nodes: number }[] {
  return A11Y_IMPACTS.map((impact) => {
    const group = report.groups.find((g) => g.impact === impact);
    return { impact, rules: group?.rules.length ?? 0, nodes: group?.nodeTotal ?? 0 };
  });
}

/** How many of a rule's kept elements are listed (`A11Y_PANEL_NODES`, all when expanded), and how many the page has beyond the kept ones. */
export function nodesShown(kept: number, total: number, all: boolean): { shown: number; hidden: number; beyond: number } {
  const shown = all ? kept : Math.min(kept, A11Y_PANEL_NODES);
  return { shown, hidden: kept - shown, beyond: Math.max(0, total - kept) };
}

/** `n rule(s)` / `n element(s)`. */
export function countLabel(n: number, one: string, many: string): string {
  return `${formatCount(n)} ${n === 1 ? one : many}`;
}

/** A note under the results of a partial run; `null` otherwise. */
export function a11yNote(view: A11yView): string | null {
  if (view.kind === 'results' && view.report.partial) return 'The check reached its time limit before every rule ran: these are the results of the rules it ran. Not every rule was checked.';
  return null;
}

/** What the card shows, and says, of a check with no results: how it goes, or why it has none; `null` with results, or before one. */
export function a11yMessage(view: A11yView): string | null {
  switch (view.kind) {
    case 'running':
      return A11Y_RUN_MESSAGES.running;
    case 'scoring':
      return A11Y_RUN_MESSAGES.done;
    case 'timed-out':
      return A11Y_RUN_MESSAGES['timed-out'];
    case 'failed':
      return view.message;
    case 'invalid':
      return 'The page returned accessibility results frost could not read safely.';
    default:
      return null;
  }
}

/** What the card's live status says in a view: the running, scoring, timed-out, failed and invalid messages, and the results of a run that was `awaited` here; empty otherwise. */
export function a11yLiveText(view: A11yView, awaited: boolean): string {
  if (view.kind !== 'results') return a11yMessage(view) ?? '';
  if (!awaited) return '';
  return `Accessibility check ${view.report.partial ? 'stopped early' : 'complete'}: ${view.report.violationTotal === 0 ? 'no violations of the rules it checked' : `${countLabel(view.report.violationTotal, 'rule is', 'rules are')} violated`}.`;
}

/** The run button's label. */
export function runButtonLabel(view: A11yView): string {
  if (view.kind === 'running') return 'Checking…';
  if (view.kind === 'idle' || view.kind === 'scoring') return 'Run check';
  return 'Run again';
}
