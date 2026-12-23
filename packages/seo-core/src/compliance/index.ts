import {
  A11Y_IMPACTS,
  ACTIVE_RESOURCE_KINDS,
  SECURITY_HEADER_LABELS,
  SECURITY_HEADERS,
  UNSAFE_REFERRER_POLICIES,
  type A11yImpact,
  type InsecureResourceKind,
  type SecurityHeaderName,
  type SecurityVerdict,
} from '@app/specs/seo-compliance.spec';
import type { SeoRuleId, SeoSeverity } from '@app/specs/seo-rules.spec';
import type { A11yViolation, PageSnapshot } from '@app/specs/seo-snapshot.spec';
import { analyseIndexability, headerReading, headerValues } from '../indexability';
import { parseUrl, withoutFragment } from '../util';
import { allowsInlineScripts, forbidsInlineScripts, frameAncestors, frameAncestorsProtect, parseCsp, scriptSources, upgradesInsecureRequests, type CspPolicy } from './csp';
import { formatDuration, frameOptionsProtect, headerReferrerPolicy, isNosniff, metaReferrerPolicy, parseHsts } from './headers';
import type { A11yImpactGroup, AccessibilityReport, ComplianceReport, MixedContent, SecurityFacts, SecurityHeaderRow, SecurityReport } from './model';

export {
  allowsInlineScripts,
  cspDirective,
  frameAncestors,
  frameAncestorsProtect,
  parseCsp,
  parseCspPolicy,
  scriptSources,
  sourcesAllowInline,
  upgradesInsecureRequests,
  type CspDirective,
  type CspPolicy,
  type CspSource,
} from './csp';
export { formatDuration, frameOptionsProtect, headerReferrerPolicy, isNosniff, metaReferrerPolicy, parseHsts, type Hsts } from './headers';
export type { A11yImpactGroup, AccessibilityReport, ComplianceReport, MixedContent, SecurityFacts, SecurityHeaderRow, SecurityReport } from './model';

// The page's security and accessibility facts (acceptance `seo-compliance.feature.md`), read once per
// snapshot (memoised, like `analyseIndexability`) so the `security` / `accessibility` rules and the
// panel share one pass. Everything here runs in the analysis worker, on validated data.

const ACTIVE: ReadonlySet<InsecureResourceKind> = new Set(ACTIVE_RESOURCE_KINDS);

/** Whether `kind` is active (blockable) mixed content (`ACTIVE_RESOURCE_KINDS`); else passive. */
export function isActiveKind(kind: InsecureResourceKind): boolean {
  return ACTIVE.has(kind);
}

/** Whether `hostname` (`URL.hostname`) is this computer (`LOOPBACK_HOST_PATTERNS`). */
export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host === '[::1]') return true;
  const octets = host.split('.');
  return octets.length === 4 && octets[0] === '127' && octets.every((octet) => /^\d{1,3}$/.test(octet) && Number(octet) <= 255);
}

/**
 * The snapshot's http subresources (only on an https page): split into active and passive, or all
 * `upgraded` when an enforced policy has `upgrade-insecure-requests` (`upgrade`); `upgradeUnknown`
 * when a cut CSP header might have it (`cspCut`, and none was found).
 */
export function mixedContent(s: PageSnapshot, upgrade = false, cspCut = false): MixedContent {
  const https = parseUrl(s.url)?.protocol === 'https:';
  const list = https ? s.security.insecureResources : [];
  const kept = upgrade ? [] : list;
  return {
    active: kept.filter((resource) => isActiveKind(resource.kind)),
    passive: kept.filter((resource) => !isActiveKind(resource.kind)),
    upgraded: upgrade ? list : [],
    upgradeUnknown: !upgrade && cspCut && list.length > 0,
    total: https ? s.security.insecureResourceTotal : 0,
    truncated: https && s.security.resourcesTruncated,
  };
}

const facts = new WeakMap<PageSnapshot, SecurityFacts>();

/** The page's security facts (memoised per snapshot). */
export function analyseSecurity(s: PageSnapshot): SecurityFacts {
  const known = facts.get(s);
  if (known) return known;
  const url = parseUrl(s.url);
  const headersKnown = s.response?.headersAvailable === true;
  const { http } = analyseIndexability(s);
  const cut = (name: SecurityHeaderName): boolean => headerReading(http, name) === 'part';
  const headers = headersKnown ? s.response!.headers : [];
  const all = (name: SecurityHeaderName) => headers.filter((header) => header.name === name);
  // Browsers go by the first value of these: known unless it was cut, or none was kept of those sent.
  const [hstsHeader] = all('strict-transport-security');
  const [nosniffHeader] = all('x-content-type-options');
  const nosniffCut = nosniffHeader ? nosniffHeader.truncated === true && !nosniffHeader.value.includes(',') : cut('x-content-type-options');
  const cspPolicies: CspPolicy[] = [...headerValues(s, 'content-security-policy').flatMap((value) => parseCsp(value, 'header')), ...s.security.metaCsp.flatMap((value) => parseCsp(value, 'meta'))];
  // A policy that was not read to its end (`CSP_CUT_IS_UNKNOWN`): what it might say further on is unknown.
  const cspCut = cut('content-security-policy') || s.security.metaCspCut === true;
  const upgradeInsecure = upgradesInsecureRequests(cspPolicies);
  const referrerCut = s.security.metaReferrerCut === true;
  const meta = referrerCut ? null : metaReferrerPolicy(s.security.metaReferrer);
  // The last value that names a policy counts: one after it that was cut, or left out, may.
  const policies = all('referrer-policy');
  const lastCut = policies.findLastIndex((value) => value.truncated);
  const afterCut = headerReferrerPolicy(policies.slice(lastCut + 1).map(({ value }) => value));
  const policyCut = s.response?.headersDropped?.includes('referrer-policy') === true || (lastCut >= 0 && afterCut === null);
  const header = referrerCut || policyCut ? null : afterCut;
  // An enforced frame-ancestors (header policies only) overrides X-Frame-Options, even when open.
  const ancestors = frameAncestors(cspPolicies);
  const framing = all('x-frame-options');
  const optionsProtect = frameOptionsProtect(framing.filter((entry) => !entry.truncated).map(({ value }) => value), framing.filter((entry) => entry.truncated).map(({ value }) => value));
  const undecided: Partial<Record<SecurityHeaderName, boolean>> = {
    'strict-transport-security': !headersKnown || (hstsHeader ? hstsHeader.truncated === true : cut('strict-transport-security')),
    // Every policy counts: one in a header that was not read may be stricter than the page's own, unless that one settles it.
    'content-security-policy': cspCut || (!headersKnown && !forbidsInlineScripts(cspPolicies)),
    'x-content-type-options': !headersKnown || nosniffCut,
    // A frame-ancestors after a policy's cut would override X-Frame-Options.
    'x-frame-options': cspCut || !headersKnown || (ancestors.length === 0 && !optionsProtect && cut('x-frame-options')),
    'referrer-policy': meta === null && (referrerCut || !headersKnown || policyCut),
  };
  const result: SecurityFacts = {
    url: s.url,
    https: url?.protocol === 'https:',
    loopback: url !== null && isLoopbackHost(url.hostname),
    headersKnown,
    responseSource: s.response?.source ?? null,
    hsts: hstsHeader === undefined || hstsHeader.truncated ? null : parseHsts(hstsHeader.value),
    cspPolicies,
    inlineScriptsAllowed: headersKnown && !cspCut && allowsInlineScripts(cspPolicies),
    frameAncestorsSet: ancestors.length > 0,
    frameAncestors: ancestors.some(frameAncestorsProtect),
    upgradeInsecure,
    cspCut,
    headersCut: SECURITY_HEADERS.filter(cut),
    undecided: SECURITY_HEADERS.filter((name) => undecided[name]),
    frameOptionsProtect: ancestors.length === 0 && optionsProtect,
    nosniff: !nosniffCut && isNosniff(headerValues(s, 'x-content-type-options')),
    referrerPolicy: meta ?? header,
    referrerFrom: meta !== null ? 'meta' : header !== null ? 'header' : null,
    referrerCut,
    mixed: mixedContent(s, upgradeInsecure, cspCut || !headersKnown),
  };
  facts.set(s, result);
  return result;
}

/** Whether HSTS is in effect for the page (an https page with a valid header and a max-age above 0). */
export function hstsActive(f: SecurityFacts): boolean {
  return f.https && f.hsts !== null && f.hsts.maxAge > 0;
}

function hstsNote(f: SecurityFacts): string | null {
  if (!f.hsts) return null;
  if (f.hsts.maxAge === 0) return 'max-age 0 (turns HSTS off)';
  return [`max-age ${formatDuration(f.hsts.maxAge)}`, f.hsts.includeSubDomains ? 'includeSubDomains' : null, f.hsts.preload ? 'preload' : null].filter((part) => part !== null).join(' · ');
}

/** Why what header `name` says is not known (`SecurityFacts.undecided`), though something was sent for it. */
function undecidedNote(name: SecurityHeaderName, f: SecurityFacts): string {
  if (name === 'content-security-policy' && f.cspCut) return 'Cut: there is more of the policy than frost keeps, so what it says about inline scripts, framing and upgrades is unknown.';
  if (!f.headersKnown) return 'From the page alone: its response headers were not read, and they may say otherwise.';
  if (name === 'x-frame-options' && f.cspCut) return 'The Content-Security-Policy was read in part: a frame-ancestors in the rest of it would override this.';
  return 'Read in part: frost keeps 8 values of up to 2 KB each.';
}

/** The header table's rows (`SECURITY_HEADERS`), from the facts and the failing rules. */
function headerRows(s: PageSnapshot, f: SecurityFacts, failing: ReadonlySet<SeoRuleId>): SecurityHeaderRow[] {
  const row = (name: SecurityHeaderName): SecurityHeaderRow => {
    const label = SECURITY_HEADER_LABELS[name];
    const values = headerValues(s, name);
    const base = { name, label, values, fromMeta: false, note: null as string | null };
    // A meta tag stands in for a missing or unknown header (CSP, referrer).
    const metaValues = name === 'content-security-policy' ? s.security.metaCsp : name === 'referrer-policy' && s.security.metaReferrer !== null ? [s.security.metaReferrer] : [];
    if (name === 'strict-transport-security' && !f.https) return { ...base, state: 'not-applicable', note: 'Browsers ignore HSTS on pages not served over https.' };
    const cut = f.headersCut.includes(name) || (name === 'content-security-policy' ? f.cspCut : name === 'referrer-policy' && f.referrerCut);
    if (values.length === 0 && metaValues.length === 0) return { ...base, state: f.headersKnown && !cut ? 'missing' : 'unknown' };
    const fromMeta = values.length === 0;
    const shown = fromMeta ? metaValues : values;
    // What was sent does not settle it (the other headers' rows only say what was sent).
    if (f.undecided.includes(name)) return { ...base, values: shown, fromMeta, state: 'unknown', note: undecidedNote(name, f) };
    switch (name) {
      case 'strict-transport-security':
        return { ...base, values: shown, state: !hstsActive(f) ? 'weak' : failing.has('hsts-short-max-age') ? 'weak' : 'good', note: f.hsts ? hstsNote(f) : 'Not valid: browsers ignore it.' };
      case 'content-security-policy': {
        const inline = failing.has('csp-unsafe-inline');
        const scripts = f.cspPolicies.some((policy) => scriptSources(policy) !== null);
        const note = inline ? "Allows inline scripts ('unsafe-inline')" : scripts ? 'Restricts scripts' : 'Does not restrict scripts';
        const framing = f.frameAncestors ? ' · frame-ancestors set' : f.frameAncestorsSet ? ' · frame-ancestors allows framing' : '';
        return { ...base, values: shown, fromMeta, state: inline || (f.frameAncestorsSet && !f.frameAncestors) ? 'weak' : 'good', note: `${note}${framing}` };
      }
      case 'x-content-type-options':
        return { ...base, values: shown, state: f.nosniff ? 'good' : 'weak', note: f.nosniff ? null : 'Only nosniff has an effect.' };
      case 'x-frame-options':
        // A Content-Security-Policy frame-ancestors makes browsers ignore X-Frame-Options, whatever it allows.
        if (f.frameAncestorsSet)
          return f.frameAncestors
            ? { ...base, values: shown, state: 'good', note: 'Overridden by CSP frame-ancestors, which protects the page.' }
            : { ...base, values: shown, state: 'weak', note: 'Overridden by CSP frame-ancestors, which lets any site frame the page.' };
        return { ...base, values: shown, state: f.frameOptionsProtect ? 'good' : 'weak', note: f.frameOptionsProtect ? null : 'Does not block framing (DENY or SAMEORIGIN would).' };
      case 'referrer-policy': {
        const unsafe = f.referrerPolicy !== null && (UNSAFE_REFERRER_POLICIES as readonly string[]).includes(f.referrerPolicy);
        const plain = shown.length === 1 && shown[0]!.trim().toLowerCase() === f.referrerPolicy;
        const note =
          f.referrerPolicy === null ? 'No known policy value: browsers use their default.' : !fromMeta && f.referrerFrom === 'meta' ? `In effect: ${f.referrerPolicy} (set by a meta tag)` : plain ? null : `In effect: ${f.referrerPolicy}`;
        return { ...base, values: shown, fromMeta, state: f.referrerPolicy === null || unsafe ? 'weak' : 'good', note };
      }
      default:
        return { ...base, values: shown, state: 'good' };
    }
  };
  return SECURITY_HEADERS.map(row);
}

/** The security card's verdict (`SECURITY_VERDICTS`) from the failing security rules' severities and what is not known. */
export function securityVerdict(f: Pick<SecurityFacts, 'https' | 'loopback'> & { readonly mixed: Pick<SecurityFacts['mixed'], 'upgradeUnknown'> }, severities: readonly SeoSeverity[]): SecurityVerdict {
  if (severities.includes('error')) return 'insecure';
  if (severities.includes('warning')) return 'attention';
  if (f.mixed.upgradeUnknown) return 'unknown';
  // Local only while nothing above info fails.
  if (!f.https && f.loopback) return 'local';
  return 'secure';
}

/** The accessibility check's answer for this snapshot (`AccessibilityReport`): `not-run` without one, or for another URL. */
export function accessibilityReport(s: PageSnapshot): AccessibilityReport {
  const result = s.accessibility;
  if (result === undefined || result === null) return { status: 'not-run' };
  if (result === 'invalid') return { status: 'invalid' };
  const page = parseUrl(s.url);
  const checked = parseUrl(result.url);
  if (!page || !checked || withoutFragment(page) !== withoutFragment(checked)) return { status: 'not-run' };
  const byImpact = new Map<A11yImpact, A11yViolation[]>(A11Y_IMPACTS.map((impact) => [impact, []]));
  for (const rule of result.violations) byImpact.get(rule.impact)!.push(rule);
  const groups: A11yImpactGroup[] = A11Y_IMPACTS.map((impact) => {
    const rules = [...byImpact.get(impact)!].sort((a, b) => b.nodeTotal - a.nodeTotal);
    return { impact, rules, nodeTotal: rules.reduce((sum, rule) => sum + rule.nodeTotal, 0) };
  });
  return {
    status: 'done',
    url: result.url,
    axeVersion: result.axeVersion,
    ranAt: result.ranAt,
    durationMs: result.durationMs,
    groups,
    violationTotal: result.violationTotal,
    truncated: result.violationTotal > result.violations.length,
    passes: result.passes,
    incomplete: result.incomplete,
    inapplicable: result.inapplicable,
    partial: result.partial,
  };
}

const reports = new WeakMap<PageSnapshot, AccessibilityReport>();
/** `accessibilityReport`, memoised per snapshot (the rules and the audit share it). */
export function analyseAccessibility(s: PageSnapshot): AccessibilityReport {
  let report = reports.get(s);
  if (!report) {
    report = accessibilityReport(s);
    reports.set(s, report);
  }
  return report;
}

/**
 * The Compliance panel's data: the security facts with their verdict and header rows (`failing`: the
 * ids of the rules that fail, with their severities), and the accessibility report.
 */
export function complianceReport(s: PageSnapshot, failing: ReadonlyMap<SeoRuleId, SeoSeverity>, securityRules: ReadonlySet<SeoRuleId>): ComplianceReport {
  const f = analyseSecurity(s);
  const severities = [...failing].filter(([id]) => securityRules.has(id)).map(([, severity]) => severity);
  const security: SecurityReport = { ...f, verdict: securityVerdict(f, severities), headers: headerRows(s, f, new Set(failing.keys())) };
  return { security, accessibility: analyseAccessibility(s) };
}
