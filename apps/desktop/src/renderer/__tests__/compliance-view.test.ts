// Spec: specs/seo-compliance.spec.ts (SECURITY_VERDICTS, HEADER_STATES, A11Y_RUN_STATUSES, A11Y_PANEL_NODES, A11Y_TIMEOUT_MS)
// Acceptance: specs/seo-compliance.feature.md (Renderer helpers)
import { describe, expect, test } from 'vitest';
import { runAudit, type AccessibilityReport, type SecurityReport } from '@app/seo-core';
import { cleanSnapshot } from '../../../../../packages/seo-core/src/__tests__/fixtures';
import { A11Y_FAIL_MESSAGES, A11Y_PANEL_NODES, A11Y_TIMEOUT_MS, IDLE_A11Y_RUN, type AccessibilityRunState } from '@app/specs/seo-compliance.spec';
import { a11yMessage, a11yNote, a11ySummary, a11yView, countLabel, mixedNote, elapsedSeconds, headersToAdd, securityFix, STEP_FINDINGS, headersUnknownNote, headerTone, impactCounts, nodesShown, runButtonLabel, runProgress, securitySteps, a11yLiveText, securityLabel, securitySummary } from '../compliance-view';

const done: Extract<AccessibilityReport, { status: 'done' }> = {
  status: 'done',
  url: 'https://a.example/',
  axeVersion: '4.14.0',
  ranAt: 1_200,
  durationMs: 400,
  groups: [
    { impact: 'critical', rules: [], nodeTotal: 0 },
    { impact: 'serious', rules: [{ id: 'color-contrast', impact: 'serious', help: 'h', description: 'd', helpUrl: '', tags: [], nodes: [], nodeTotal: 7 }], nodeTotal: 7 },
    { impact: 'moderate', rules: [], nodeTotal: 0 },
    { impact: 'minor', rules: [], nodeTotal: 0 },
  ],
  violationTotal: 1,
  truncated: false,
  passes: 30,
  incomplete: 1,
  inapplicable: 20,
  partial: false,
};
const running = (startedAt = 1_000): AccessibilityRunState => ({ status: 'running', startedAt, finishedAt: null, reason: null });
const ended = (status: AccessibilityRunState['status'], reason: AccessibilityRunState['reason'] = null): AccessibilityRunState => ({ status, startedAt: 1_000, finishedAt: 2_000, reason });

function security(changes: Partial<SecurityReport> = {}): SecurityReport {
  return {
    url: 'https://a.example/',
    https: true,
    loopback: false,
    headersKnown: true,
    responseSource: 'network',
    hsts: { maxAge: 31_536_000, includeSubDomains: true, preload: false },
    cspPolicies: [],
    inlineScriptsAllowed: false,
    frameAncestorsSet: false,
    frameAncestors: false,
    upgradeInsecure: false,
    cspCut: false,
    headersCut: [], undecided: [],
    referrerCut: false,
    frameOptionsProtect: true,
    nosniff: true,
    referrerPolicy: 'same-origin',
    referrerFrom: 'header',
    mixed: { active: [], passive: [], upgraded: [], upgradeUnknown: false, total: 0, truncated: false },
    verdict: 'secure',
    headers: [{ name: 'strict-transport-security', label: 'Strict-Transport-Security', state: 'good', values: ['max-age=31536000'], fromMeta: false, note: null }],
    ...changes,
  };
}

describe('compliance view helpers', () => {
  test('security-card-text', () => {
    expect(securitySummary(security())).toMatch(/HTTPS/);
    expect(securitySummary(security({ verdict: 'insecure', https: false }))).toMatch(/not served over HTTPS/);
    expect(securitySummary(security({ verdict: 'insecure', mixed: { active: [{ kind: 'script', url: 'http://x/', tag: 'script' }], passive: [], upgraded: [], upgradeUnknown: false, total: 1, truncated: false } }))).toMatch(/scripts, styles or frames/);
    expect(securitySummary(security({ verdict: 'local', https: false, loopback: true }))).toMatch(/this computer/);
    // Something to fix on a local http page: never "over HTTPS".
    expect(securitySummary(security({ verdict: 'attention', https: false, loopback: true }))).toBe('Served over http from this computer, but something weakens it.');
    expect(securitySummary(security({ verdict: 'attention' }))).toBe('Served over HTTPS, but something weakens it.');
    expect(securitySummary(security({ headersKnown: false }))).toMatch(/unknown/);
  });

  const FULL = { read: 'full', why: null } as const;
  const PART = { read: 'part', why: 'Partial' } as const;
  const NONE = { read: 'none', why: 'Headers not read' } as const;
  const READ = { mixedActive: FULL, mixedPassive: FULL, hsts: FULL };
  const steps = (report: SecurityReport, read: Parameters<typeof securitySteps>[1] = READ) => Object.fromEntries(securitySteps(report, read).map((step) => [step.id, [step.title, step.note, step.tone]]));
  test('security-steps', () => {
    expect(steps(security())).toMatchObject({ https: ['Served over HTTPS', expect.any(String), 'ok'], mixed: ['Mixed content', 'None found on the page.', 'ok'], hsts: ['HSTS', 'On: browsers go straight to https.', 'ok'] });
    // On http the two checks that need HTTPS wait for it: neither is empty, neither is passed.
    const hsts = { name: 'strict-transport-security', label: '', state: 'not-applicable', values: [], fromMeta: false, note: null } as const;
    expect(steps(security({ https: false, headers: [hsts] }))).toEqual({
      https: ['Page is not served over HTTPS', '', 'error'],
      mixed: ['Mixed content', 'Checked once the page is on HTTPS.', 'muted'],
      hsts: ['HSTS', 'Browsers ignore it until then.', 'muted'],
    });
    expect(steps(security({ https: false, loopback: true, headers: [hsts] }))['https']).toEqual(['Served from this computer', 'Over http, which browsers treat as secure here.', 'muted']);
    const passive = security({ mixed: { active: [], passive: [{ kind: 'image', url: 'http://x/', tag: 'img' }], upgraded: [], upgradeUnknown: false, total: 3, truncated: false } });
    expect(steps(passive)['mixed']).toEqual(['Mixed content', 'The page names 3 addresses over plain http.', 'warn']);
    // A page frost read in part is never "none"; headers it did not see are never "not sent".
    expect(steps(security({ mixed: { ...security().mixed, truncated: true } }), { ...READ, mixedActive: PART, mixedPassive: PART })['mixed']).toEqual(['Mixed content', 'None in the part of the page frost read.', 'muted']);
    expect(steps(security({ headers: [{ ...hsts, state: 'unknown' }] }))['hsts']?.[2]).toBe('muted');
    expect(steps({ ...passive, mixed: { ...passive.mixed, truncated: true } })['mixed']?.[1]).toBe('The page names at least 3 addresses over plain http.');
  });

  test('security-hsts-says-what-browsers-do', () => {
    const sent = (hsts: SecurityReport['hsts'], state: 'good' | 'weak' | 'missing' | 'unknown', read = READ) => steps(security({ hsts, headers: [{ ...security().headers[0]!, state }] }), read)['hsts'];
    const parsed = (maxAge: number) => ({ maxAge, includeSubDomains: false, preload: false });
    expect(sent(parsed(0), 'weak')).toEqual(['HSTS', 'Sent with max-age 0, which turns it off.', 'warn']);
    expect(sent(null, 'weak')).toEqual(['HSTS', 'Sent, but not valid: browsers ignore it.', 'warn']);
    expect(sent(parsed(86_400), 'weak')).toEqual(['HSTS', 'On, but only for 1 day.', 'warn']);
    expect(sent(null, 'missing')).toEqual(['HSTS', 'Not sent.', 'warn']);
    expect(sent(parsed(31_536_000), 'good', { ...READ, hsts: PART } as never)).toEqual(['HSTS', 'On: browsers go straight to https. The header was read in part.', 'muted']);
    // Sent, and its first value was cut or left out: not "not seen".
    expect(sent(null, 'unknown', { ...READ, hsts: PART } as never)).toEqual(['HSTS', 'Not known: the header was read in part.', 'muted']);
    expect(sent(null, 'unknown', { ...READ, hsts: NONE } as never)).toEqual(['HSTS', 'Not known: the response’s headers were not seen.', 'muted']);
  });

  test('security-verdict-says-what-was-read', () => {
    expect(securityLabel('secure', true)).toBe('Secure');
    expect(securityLabel('secure', false)).toBe('Nothing risky found');
    expect(securityLabel('insecure', false)).toBe('Not secure');
    expect(securitySummary(security(), false)).toBe('Served over HTTPS. No mixed content or risky settings in what frost read.');
    expect(securitySummary(security({ headersKnown: false }), false)).toMatch(/in what frost read\. Its response headers are not available/);
  });

  test('headers-to-add', () => {
    const row = (name: string, state: 'missing' | 'weak' | 'good') => ({ name, label: name.toUpperCase(), state, values: [], fromMeta: false, note: null }) as unknown as SecurityReport['headers'][number];
    const report = security({ headers: [row('content-security-policy', 'missing'), row('x-frame-options', 'good'), row('referrer-policy', 'weak')] });
    expect(headersToAdd(report, [{ ruleId: 'csp-missing' }, { ruleId: 'referrer-policy-unsafe' }, { ruleId: 'https-missing' }])).toEqual({ title: '1 security header to add', named: [{ label: 'CONTENT-SECURITY-POLICY', weak: false }, { label: 'REFERRER-POLICY', weak: true }] });
    expect(headersToAdd(report, [{ ruleId: 'referrer-policy-unsafe' }]).title).toBe('1 security header to tighten');
    expect(headersToAdd(report, []).title).toBe('No security header to fix');
    // HSTS has a check of its own above: while it is to fix, only the others are not.
    expect(headersToAdd(report, [{ ruleId: 'hsts-missing' }]).title).toBe('No other security header to fix');
    expect(headersToAdd(report, [], false).title).toBe('No security header to fix in what frost read');
    expect(headersToAdd({ ...report, headersKnown: false }, []).title).toBe('Security headers not known');
  });

  test('security-fix-names-the-policy-in-effect', () => {
    const clean = cleanSnapshot();
    const says = (headers: Readonly<Record<string, string | null>>, meta: Partial<(typeof clean)['security']> = {}) => {
      const audit = runAudit({
        ...clean,
        security: { ...clean.security, ...meta },
        response: { ...clean.response!, headers: [...clean.response!.headers.filter(({ name }) => !(name in headers)), ...Object.entries(headers).flatMap(([name, value]) => (value === null ? [] : [{ name: name as 'link', value }]))] },
      });
      const { security: found } = audit.compliance;
      const { title, named } = headersToAdd(found, audit.findings);
      const under = audit.findings.filter(({ category, ruleId }) => category === 'security' && !(ruleId in STEP_FINDINGS)).map(({ ruleId }) => [ruleId, securityFix(ruleId, found)!.row]);
      return { title, named: named.map(({ label, weak }) => `${label}${weak ? ' is weak' : ''}`), under: Object.fromEntries(under) };
    };
    const OPEN = "default-src 'self'; frame-ancestors *";
    // A frame-ancestors that lets any site in overrides X-Frame-Options, sent or not.
    for (const frame of ['SAMEORIGIN', 'ALLOWALL', null]) {
      expect(says({ 'content-security-policy': OPEN, 'x-frame-options': frame })).toEqual({
        title: '1 security header to tighten',
        named: ['Content-Security-Policy frame-ancestors is weak'],
        under: { 'clickjacking-unprotected': 'content-security-policy' },
      });
    }
    const NONE_SET = "default-src 'self'";
    expect(says({ 'content-security-policy': NONE_SET, 'x-frame-options': 'ALLOWALL' })).toMatchObject({ title: '1 security header to tighten', named: ['X-Frame-Options is weak'], under: { 'clickjacking-unprotected': 'x-frame-options' } });
    expect(says({ 'content-security-policy': NONE_SET, 'x-frame-options': null })).toMatchObject({ title: '1 security header to add', named: ['X-Frame-Options'] });
    // The referrer meta tag wins over the header, sound or not, sent or not.
    for (const header of ['no-referrer', 'unsafe-url', null]) {
      expect(says({ 'referrer-policy': header }, { metaReferrer: 'unsafe-url' })).toEqual({ title: '1 security policy to tighten', named: ['The referrer meta tag is weak'], under: { 'referrer-policy-unsafe': 'referrer-policy' } });
    }
    // One with no known value sets none: the header does.
    expect(says({ 'referrer-policy': 'unsafe-url' }, { metaReferrer: 'nonsense' })).toMatchObject({ title: '1 security header to tighten', named: ['Referrer-Policy is weak'] });
    expect(says({ 'referrer-policy': null }, { metaReferrer: 'nonsense' })).toMatchObject({ title: '1 security header to add', named: ['Referrer-Policy'] });
    expect(says({ 'referrer-policy': null })).toMatchObject({ title: '1 security header to add', named: ['Referrer-Policy'] });
    // Inline scripts: the policy that speaks of scripts.
    const INLINE = "script-src 'self' 'unsafe-inline'";
    expect(says({ 'content-security-policy': "frame-ancestors 'self'" }, { metaCsp: [INLINE] })).toMatchObject({ title: '1 security policy to tighten', named: ['The Content-Security-Policy meta tag is weak'] });
    expect(says({ 'content-security-policy': `${INLINE}; frame-ancestors 'self'` }, { metaCsp: [INLINE] })).toMatchObject({ title: '1 security header to tighten', named: ['Content-Security-Policy is weak'] });
    // Two things to change in one header are one header.
    expect(says({ 'content-security-policy': `${INLINE}; frame-ancestors *` })).toMatchObject({ title: '1 security header to tighten', named: ['Content-Security-Policy is weak', 'Content-Security-Policy frame-ancestors is weak'] });
    // security-fix-counts-policies: a header and a meta tag of one name are two policies.
    expect(says({ 'content-security-policy': 'frame-ancestors *' }, { metaCsp: [INLINE] })).toMatchObject({
      title: '2 security policies to tighten',
      named: ['The Content-Security-Policy meta tag is weak', 'Content-Security-Policy frame-ancestors is weak'],
    });
  });

  test('header-tones-and-notes', () => {
    expect(headerTone({ name: 'content-security-policy', state: 'good' })).toBe('ok');
    expect(headerTone({ name: 'content-security-policy', state: 'weak' })).toBe('warn');
    expect(headerTone({ name: 'x-frame-options', state: 'missing' })).toBe('warn');
    // No rule reads Permissions-Policy: its absence is not flagged.
    expect(headerTone({ name: 'permissions-policy', state: 'missing' })).toBe('muted');
    expect(headerTone({ name: 'referrer-policy', state: 'unknown' })).toBe('muted');
    expect(headerTone({ name: 'strict-transport-security', state: 'not-applicable' })).toBe('muted');
    expect(headersUnknownNote(security())).toBeNull();
    expect(headersUnknownNote(security({ headersKnown: false, responseSource: 'navigation' }))).toMatch(/back\/forward cache/);
    expect(headersUnknownNote(security({ headersKnown: false, responseSource: 'in-page' }))).toMatch(/inside the page/);
    expect(headersUnknownNote(security({ headersKnown: false, responseSource: null }))).toMatch(/no response/);
  });

  test('a11y-view-states', () => {
    const notRun: AccessibilityReport = { status: 'not-run' };
    expect(a11yView(IDLE_A11Y_RUN, notRun)).toEqual({ kind: 'idle' });
    expect(a11yView(running(5), notRun)).toEqual({ kind: 'running', startedAt: 5 });
    // A run in progress shows its progress even over earlier results.
    expect(a11yView(running(5), done).kind).toBe('running');
    // Answered but not scored yet; then the audit's results.
    expect(a11yView(ended('done'), notRun)).toEqual({ kind: 'scoring' });
    expect(a11yView(ended('done'), done)).toEqual({ kind: 'results', report: done });
    expect(a11yView(IDLE_A11Y_RUN, done).kind).toBe('results');
    // A second run has answered and the audit still holds the first one's results.
    expect(a11yView(ended('done'), { ...done, ranAt: 900 })).toEqual({ kind: 'scoring' });
    expect(a11yLiveText({ kind: 'results', report: done }, true)).toBe('Accessibility check complete: 1 rule is violated.');
    expect(a11yLiveText({ kind: 'results', report: { ...done, violationTotal: 0, partial: true } }, true)).toBe('Accessibility check stopped early: no violations of the rules it checked.');
    expect(a11yLiveText({ kind: 'results', report: done }, false)).toBe('');
    // What the card shows and what it says of a check with no results are one text.
    for (const view of [{ kind: 'running', startedAt: 0 }, { kind: 'scoring' }, { kind: 'timed-out' }, { kind: 'failed', message: 'No.' }, { kind: 'invalid' }] as const) {
      expect(a11yMessage(view)).toBeTruthy();
      expect(a11yLiveText(view, true)).toBe(a11yMessage(view));
    }
    expect(a11yMessage({ kind: 'idle' })).toBeNull();
    expect(a11yView(ended('timed-out'), notRun)).toEqual({ kind: 'timed-out' });
    expect(a11yView(ended('failed', 'busy'), notRun)).toEqual({ kind: 'failed', message: A11Y_FAIL_MESSAGES.busy });
    expect(a11yView(ended('done'), { status: 'invalid' })).toEqual({ kind: 'invalid' });
    expect(runButtonLabel({ kind: 'idle' })).toBe('Run check');
    expect(runButtonLabel({ kind: 'running', startedAt: 0 })).toBe('Checking…');
    expect(runButtonLabel({ kind: 'results', report: done })).toBe('Run again');
  });

  test('compliance-notes', () => {
    const upgraded = security({ upgradeInsecure: true, mixed: { active: [], passive: [], upgraded: [{ kind: 'script', url: 'http://x/', tag: 'script' }], upgradeUnknown: false, total: 1, truncated: false } });
    expect(steps(upgraded)['mixed']).toEqual(['Mixed content', 'Upgraded to https by the page’s policy.', 'ok']);
    // Only part of the page was read: what was seen is upgraded, the rest is not known.
    expect(steps({ ...upgraded, mixed: { ...upgraded.mixed, truncated: true } }, { ...READ, mixedActive: PART, mixedPassive: PART })['mixed']).toEqual(['Mixed content', 'What frost read is upgraded to https by the page’s policy. Not all of the page was read.', 'muted']);
    expect(mixedNote(upgraded.mixed)).toMatch(/upgrade-insecure-requests/);
    const unknown = security({ cspCut: true, mixed: { active: [{ kind: 'script', url: 'http://x/', tag: 'script' }], passive: [], upgraded: [], upgradeUnknown: true, total: 1, truncated: false } });
    expect(steps(unknown)['mixed']).toEqual(['Mixed content', '1 http address, not known whether upgraded.', 'muted']);
    expect(steps({ ...unknown, mixed: { ...unknown.mixed, truncated: true } })['mixed']?.[1]).toBe('At least 1 http address, not known whether upgraded.');
    expect(mixedNote(unknown.mixed)).toMatch(/cut/);
    expect(securitySummary({ ...unknown, verdict: 'unknown' })).toBe('Served over HTTPS. The page asks for something over plain HTTP, and what browsers do with it is not known.');
    expect(mixedNote(security().mixed)).toBeNull();
    // A partial run says not every rule ran; a timed-out one that the page may stay busy.
    expect(a11ySummary({ kind: 'results', report: { ...done, partial: true } })).toBe('Partial');
    expect(a11ySummary({ kind: 'results', report: done })).toBe('Run complete');
    expect(a11yNote({ kind: 'results', report: { ...done, partial: true } })).toMatch(/not every rule/i);
    expect(a11yNote({ kind: 'results', report: done })).toBeNull();
    expect(a11yMessage({ kind: 'timed-out' })).toMatch(/busy/);
  });

  test('a11y-progress-and-counts', () => {
    expect(elapsedSeconds(1_000, 1_000)).toBe(0);
    expect(elapsedSeconds(1_000, 4_600)).toBe(3);
    expect(elapsedSeconds(1_000, 1_000 + A11Y_TIMEOUT_MS * 3)).toBe(A11Y_TIMEOUT_MS / 1_000);
    expect(elapsedSeconds(5_000, 1_000)).toBe(0);
    expect(runProgress(0, A11Y_TIMEOUT_MS / 2)).toBe(0.5);
    expect(runProgress(0, A11Y_TIMEOUT_MS * 2)).toBe(1);
    expect(impactCounts(done)).toEqual([
      { impact: 'critical', rules: 0, nodes: 0 },
      { impact: 'serious', rules: 1, nodes: 7 },
      { impact: 'moderate', rules: 0, nodes: 0 },
      { impact: 'minor', rules: 0, nodes: 0 },
    ]);
    expect(nodesShown(10, 40, false)).toEqual({ shown: A11Y_PANEL_NODES, hidden: 10 - A11Y_PANEL_NODES, beyond: 30 });
    expect(nodesShown(10, 40, true)).toEqual({ shown: 10, hidden: 0, beyond: 30 });
    expect(nodesShown(2, 2, false)).toEqual({ shown: 2, hidden: 0, beyond: 0 });
    expect(countLabel(1, 'rule', 'rules')).toBe('1 rule');
    expect(countLabel(1_200, 'rule', 'rules')).toBe('1,200 rules');
  });
});
