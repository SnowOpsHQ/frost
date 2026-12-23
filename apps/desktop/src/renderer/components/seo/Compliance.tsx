import { useRef, type ReactNode } from 'react';
import { auditCoverage, type A11yImpactGroup, type AccessibilityReport, type AuditCoverage, type Finding, type SecurityReport, type SeoAudit } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import {
  A11Y_IMPACT_LABELS,
  A11Y_RUN_MESSAGES,
  A11Y_SCORED_IMPACTS,
  A11Y_TIMEOUT_MS,
  HEADER_STATE_LABELS,
  INSECURE_RESOURCE_LABELS,
  type AccessibilityRunState,
  type SecurityVerdict,
} from '@app/specs/seo-compliance.spec';
import type { A11yViolation, InsecureResource } from '@app/specs/seo-snapshot.spec';
import { ChevronIcon, OpenTabIcon, PassCheck } from '../../icons';
import { actions } from '../../ipc';
import { useNow } from '../../hooks/useNow';
import { useFocusFallback } from '../../hooks/usePanelParts';
import { a11yLiveText, a11yMessage, a11yNote, a11ySummary, a11yView, countLabel, elapsedSeconds, headersToAdd, headersUnknownNote, headerTone, impactCounts, mixedNote, nodesShown, runButtonLabel, runProgress, securityFix, securityLabel, securitySteps, securitySummary, STEP_FINDINGS, type A11yView } from '../../compliance-view';
import type { Tone } from '../../indexability-view';
import { formatCount, openProblem } from '../../seo-view';
import { StatusMark } from '../StatusMark';
import { Flash, useFlash } from './actions';
import { ElementIcon, LocalHostIcon, ShieldCheckIcon, ShieldIcon, ShieldOffIcon, ShieldWarnIcon, StopwatchIcon } from './compliance-icons';
import { PageText, SEVERITY_LABEL, SeverityGlyph } from './parts';
import { KeptDetails, useKept, Verdict } from './SheetSection';
import '../../seo-page.css';

// Compliance (acceptance `seo-compliance.feature.md`, Panel): the page's security (the verdict over
// HTTPS, mixed content and HSTS in the order they depend on each other, each fix written out where it
// belongs; then the headers to add, all of them with their values one click away) and its
// accessibility check (run on request: progress, then the violations grouped by impact, each rule
// expandable to its elements). Every page- or server-derived value is React text (`PageText`); help
// URLs open only through "Open in new tab" (`browser.openBackgroundTab`, http(s) only).

const VERDICT_ICON: Readonly<Record<SecurityVerdict, typeof ShieldCheckIcon>> = { secure: ShieldCheckIcon, attention: ShieldWarnIcon, insecure: ShieldOffIcon, unknown: ShieldWarnIcon, local: LocalHostIcon };

function Pill({ tone, children, testId }: { readonly tone: Tone; readonly children: ReactNode; readonly testId?: string }) {
  return (
    <span className="seo-pill" data-tone={tone} data-testid={testId}>
      {children}
    </span>
  );
}

// ---- Security ------------------------------------------------------------------------------------

/** What to do about a finding: frost's fix, always in view, and why it matters one click away. */
function Fix({ finding, titled = true }: { readonly finding: Finding; readonly titled?: boolean }) {
  return (
    <div className="security-fix" data-testid="seo-issue" data-rule-id={finding.ruleId} data-severity={finding.severity}>
      {titled ? (
        <h4 className="security-fix-title">
          <SeverityGlyph severity={finding.severity} />
          <span className="visually-hidden">{SEVERITY_LABEL[finding.severity][0]}: </span>
          {finding.title}
        </h4>
      ) : null}
      {finding.details.facts.length > 0 ? (
        <dl className="seo-facts security-fix-facts" data-testid="seo-issue-facts">
          {finding.details.facts.map((fact) => (
            <div key={fact.label} className="seo-fact">
              <dt>{fact.label}</dt>
              <dd>
                <PageText value={fact.value} lines={3} />
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      <div className="security-fix-how">
        <strong>How to fix it</strong>
        <p data-testid="seo-issue-fix">{finding.fix}</p>
      </div>
      <KeptDetails id={`security-why:${finding.ruleId}`} className="security-why">
        <summary>Why it matters</summary>
        <p data-testid="seo-issue-why">{finding.why}</p>
      </KeptDetails>
    </div>
  );
}

const STEP_MARK = { warn: 'warning', error: 'error' } as const;

/** The verdict over its three checks: what to fix is written out on the check it belongs to. */
function SecurityCard({ security, findings, coverage: { inputs, areas } }: { readonly security: SecurityReport; readonly findings: readonly Finding[]; readonly coverage: AuditCoverage }) {
  const whole = areas.security.read === 'full';
  const Icon = security.verdict === 'secure' && !whole ? ShieldIcon : VERDICT_ICON[security.verdict];
  const fixes = findings.filter((finding) => finding.severity !== 'info');
  const steps = securitySteps(security, inputs);
  return (
    <section className="seo-section" data-testid="seo-security-verdict" data-verdict={security.verdict}>
      <div className="security-verdict">
        <span className="seo-verdict-icon" aria-hidden="true">
          <Icon />
        </span>
        <span className="seo-verdict-text">
          <span className="seo-eyebrow">Security</span>
          <h3 className="seo-verdict-label" data-testid="seo-security-verdict-label">
            {securityLabel(security.verdict, whole)}
          </h3>
        </span>
        {fixes.length > 0 ? (
          <Verdict tone={fixes.some((finding) => finding.severity === 'error') ? 'error' : 'warning'} testId="seo-security-fixes">
            {formatCount(fixes.length)} to fix
          </Verdict>
        ) : null}
      </div>
      {/* On http the first step says it. */}
      {security.https || security.loopback || !security.headersKnown ? <p className="security-note">{securitySummary(security, whole)}</p> : null}
      <ol className="step-path" aria-label="Security checks">
        {steps.map((step, i) => {
          const mine = findings.filter((finding) => STEP_FINDINGS[finding.ruleId] === step.id);
          return (
            <li key={step.id} className="step" data-tone={step.tone} data-joined={i + 1 < steps.length && steps.slice(0, i + 2).every((one) => one.tone === 'ok')} data-testid={`seo-security-signal-${step.id}`}>
              <span className="step-mark" aria-hidden="true">
                {step.tone === 'ok' ? <PassCheck /> : step.tone === 'muted' ? null : <StatusMark status={STEP_MARK[step.tone]} />}
              </span>
              <p className="step-head">
                <span className="step-title">{step.title}</span>
              </p>
              {step.note === '' ? null : <p className="step-note">{step.note}</p>}
              {mine.map((finding) => (
                <Fix key={finding.ruleId} finding={finding} titled={finding.title !== step.title} />
              ))}
              {step.id === 'mixed' ? <MixedContent security={security} /> : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** The headers to add, by name; opened, every header frost reads with its value and what to do about it. */
function HeadersCard({ security, findings, coverage: { inputs } }: { readonly security: SecurityReport; readonly findings: readonly Finding[]; readonly coverage: AuditCoverage }) {
  const note = headersUnknownNote(security);
  const mine = findings.filter((finding) => STEP_FINDINGS[finding.ruleId] === undefined);
  const { title, named } = headersToAdd(security, findings, [inputs.hsts, inputs.cspSet, inputs.csp, inputs.nosniff, inputs.framing, inputs.referrer].every((input) => input.read === 'full'));
  return (
    <section className="seo-section" data-testid="seo-security-headers">
      <KeptDetails id="security-headers" className="security-headers">
        <summary className="security-headers-head">
          <h3 className="sheet-section-title">{title}</h3>
          {mine.length > 0 && mine.every((finding) => finding.severity === 'info') ? <span className="seo-badge">Advisory</span> : null}
          <span className="security-headers-all">
            All {formatCount(security.headers.length)}
            <ChevronIcon className="step-chevron" />
          </span>
        </summary>
        <ul className="seo-sec-headers">
          {security.headers.map((row) => (
            <li key={row.name} className="seo-sec-header" data-testid="seo-security-header" data-name={row.name} data-state={row.state}>
              <span className="seo-sec-header-name">{row.label}</span>
              <Pill tone={headerTone(row)} testId="seo-security-header-state">
                {row.fromMeta ? `${HEADER_STATE_LABELS[row.state]} (meta)` : HEADER_STATE_LABELS[row.state]}
              </Pill>
              {row.values.length > 0 ? (
                <span className="seo-sec-header-values">
                  {row.values.map((value, index) => (
                    <PageText key={index} value={value} className="seo-mono" testId="seo-security-header-value" />
                  ))}
                </span>
              ) : null}
              {row.note ? (
                <span className="seo-sec-header-note" data-testid="seo-security-header-note">
                  <PageText value={row.note} lines={2} />
                </span>
              ) : null}
              {mine
                .filter((finding) => securityFix(finding.ruleId, security)?.row === row.name)
                .map((finding) => (
                  <Fix key={finding.ruleId} finding={finding} />
                ))}
            </li>
          ))}
        </ul>
      </KeptDetails>
      {note ? (
        <p className="security-note" data-testid="seo-security-headers-unknown">
          {note}
        </p>
      ) : null}
      {named.length > 0 ? (
        <ul className="security-names" data-testid="seo-security-headers-named">
          {named.map((row) => (
            <li key={row.label}>
              <StatusMark status="warning" />
              {row.weak ? `${row.label} is weak` : row.label}
            </li>
          ))}
        </ul>
      ) : null}
      {mine
        .filter((finding) => !security.headers.some((row) => row.name === securityFix(finding.ruleId, security)?.row))
        .map((finding) => (
          <Fix key={finding.ruleId} finding={finding} />
        ))}
    </section>
  );
}

function ResourceList({ resources, active = false, upgraded = false, unknown = false }: { readonly resources: readonly InsecureResource[]; readonly active?: boolean; readonly upgraded?: boolean; readonly unknown?: boolean }) {
  return (
    <ul className="seo-mixed-list">
      {resources.map((resource, index) => (
        <li key={index} className="seo-mixed-row" data-testid="seo-mixed-row" data-kind={resource.kind} data-active={active} data-upgraded={upgraded}>
          <span className="seo-flag-chip" data-tone={upgraded || unknown ? 'muted' : active ? 'error' : 'warn'}>
            {INSECURE_RESOURCE_LABELS[resource.kind]}
          </span>
          <PageText value={resource.url} className="seo-mono" testId="seo-mixed-url" />
          <span className="seo-mixed-tag">&lt;{resource.tag}&gt;</span>
        </li>
      ))}
    </ul>
  );
}

/** The http subresources behind the mixed content step (an http page has none to list). */
function MixedContent({ security }: { readonly security: SecurityReport }) {
  const { mixed } = security;
  const listed = mixed.active.length + mixed.passive.length;
  const note = mixedNote(mixed);
  if (!security.https || (mixed.upgraded.length + listed === 0 && note === null && !mixed.truncated)) return null;
  return (
    <div data-testid="seo-mixed">
      {mixed.upgraded.length > 0 ? (
        <>
          <p className="seo-row-label seo-index-sub">Upgraded by CSP</p>
          <ResourceList resources={mixed.upgraded} upgraded />
          {mixed.total > mixed.upgraded.length ? <p className="seo-note">and {formatCount(mixed.total - mixed.upgraded.length)} more.</p> : null}
        </>
      ) : (
        <>
          {mixed.upgradeUnknown ? (
            <>
              <p className="seo-row-label seo-index-sub">What browsers do with these is not known</p>
              <ResourceList resources={[...mixed.active, ...mixed.passive]} unknown />
            </>
          ) : null}
          {!mixed.upgradeUnknown && mixed.active.length > 0 ? (
            <>
              <p className="seo-row-label seo-index-sub">Blocked by browsers (scripts, styles, frames)</p>
              <ResourceList resources={mixed.active} active />
            </>
          ) : null}
          {!mixed.upgradeUnknown && mixed.passive.length > 0 ? (
            <>
              <p className="seo-row-label seo-index-sub">Upgraded or blocked (images, media)</p>
              <ResourceList resources={mixed.passive} />
            </>
          ) : null}
          {mixed.total > listed ? <p className="seo-note">and {formatCount(mixed.total - listed)} more.</p> : null}
        </>
      )}
      {note ? (
        <p className="security-note" data-testid="seo-mixed-note">
          {note}
        </p>
      ) : null}
      {mixed.truncated ? <p className="seo-note">The page is very large: frost stopped looking after the first elements.</p> : null}
    </div>
  );
}

// ---- Accessibility -------------------------------------------------------------------------------

function RunProgress({ startedAt }: { readonly startedAt: number }) {
  const now = useNow(true);
  const fill = Math.round(runProgress(startedAt, now) * 1000) / 10;
  return (
    <div className="seo-a11y-progress" data-testid="seo-a11y-progress">
      <svg className="seo-a11y-progress-bar" viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <rect className="seo-a11y-progress-track" x="0" y="0" width="100" height="4" rx="2" />
        <rect className="seo-a11y-progress-fill" x="0" y="0" width={Math.max(fill, 3)} height="4" rx="2" />
      </svg>
      {/* The card's live region says the running message; the seconds tick every second and stay out of it. */}
      <span className="seo-a11y-progress-text">
        <span aria-hidden="true">{A11Y_RUN_MESSAGES.running}</span> {elapsedSeconds(startedAt, now)} s of at most {A11Y_TIMEOUT_MS / 1_000} s
      </span>
    </div>
  );
}

function NodeList({ rule }: { readonly rule: A11yViolation }) {
  const [all, setAll] = useKept(`a11y-nodes:${rule.id}`, false);
  const { shown, hidden, beyond } = nodesShown(rule.nodes.length, rule.nodeTotal, all);
  return (
    <>
      <ol className="seo-a11y-nodes" aria-label="Affected elements">
        {rule.nodes.slice(0, shown).map((node, index) => (
          <li key={index} className="seo-a11y-node" data-testid="seo-a11y-node">
            <span className="seo-a11y-node-head">
              <ElementIcon className="seo-inline-icon" />
              <PageText value={node.selector || '(no selector)'} className="seo-mono seo-a11y-selector" testId="seo-a11y-selector" />
            </span>
            {node.summary ? (
              <bdi className="seo-a11y-summary" dir="auto">
                {node.summary}
              </bdi>
            ) : null}
          </li>
        ))}
      </ol>
      {hidden > 0 || all ? (
        <button type="button" className="seo-link-button" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${formatCount(rule.nodes.length)}`}
        </button>
      ) : null}
      {beyond > 0 ? <p className="seo-note">and {countLabel(beyond, 'more element', 'more elements')} on the page, not listed.</p> : null}
    </>
  );
}

function RuleRow({ rule, flash }: { readonly rule: A11yViolation; readonly flash: (message: string) => void }) {
  const [open, setOpen] = useKept(`a11y-rule:${rule.id}`, false);
  const bodyId = `seo-a11y-rule-${rule.id}`;
  const problem = openProblem(rule.helpUrl);
  return (
    <li className="seo-a11y-rule" data-testid="seo-a11y-rule" data-rule-id={rule.id} data-impact={rule.impact} data-open={open}>
      <button type="button" className="seo-a11y-rule-head" data-testid="seo-a11y-rule-toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
        <span className="seo-a11y-rule-text">
          <span className="seo-a11y-rule-help">
            <PageText value={rule.help || rule.id} lines={2} />
          </span>
          <span className="seo-a11y-rule-meta">
            <bdi className="seo-mono">{rule.id}</bdi> · {countLabel(rule.nodeTotal, 'element', 'elements')}
          </span>
        </span>
        <span className="seo-a11y-count" data-testid="seo-a11y-rule-count">
          {formatCount(rule.nodeTotal)}
        </span>
      </button>
      {open ? (
        <div className="seo-a11y-rule-body seo-issue-body" id={bodyId} data-testid="seo-a11y-rule-details">
          {rule.description ? (
            <p className="seo-issue-copy">
              <bdi dir="auto">{rule.description}</bdi>
            </p>
          ) : null}
          {rule.helpUrl !== '' ? (
            <div className="seo-a11y-help">
              <PageText value={rule.helpUrl} className="seo-mono" testId="seo-a11y-help-url" />
              <button
                type="button"
                className="seo-action"
                data-testid="seo-a11y-open-help"
                disabled={problem !== null}
                title={problem ?? undefined}
                onClick={() => void actions.openBackgroundTab(rule.helpUrl).then((id) => flash(id === null ? 'Could not open a tab' : 'Opened in a background tab'))}
              >
                <OpenTabIcon />
                <span>Open in new tab</span>
              </button>
            </div>
          ) : null}
          <NodeList rule={rule} />
        </div>
      ) : null}
    </li>
  );
}

function ImpactGroup({ group, flash }: { readonly group: A11yImpactGroup; readonly flash: (message: string) => void }) {
  const scored = (A11Y_SCORED_IMPACTS as readonly string[]).includes(group.impact);
  return (
    <section className="seo-a11y-group" data-testid="seo-a11y-group" data-impact={group.impact}>
      <header className="seo-a11y-group-head">
        <span className="seo-a11y-impact" data-impact={group.impact}>
          {A11Y_IMPACT_LABELS[group.impact]}
        </span>
        <span className="seo-a11y-group-count">
          {countLabel(group.rules.length, 'rule', 'rules')} · {countLabel(group.nodeTotal, 'element', 'elements')}
        </span>
        {scored ? <span className="seo-a11y-scored">Scored</span> : null}
      </header>
      <ol className="seo-a11y-rules">
        {group.rules.map((rule) => (
          <RuleRow key={rule.id} rule={rule} flash={flash} />
        ))}
      </ol>
    </section>
  );
}

function Results({ report, flash }: { readonly report: Extract<AccessibilityReport, { status: 'done' }>; readonly flash: (message: string) => void }) {
  const counts = impactCounts(report);
  const groups = report.groups.filter((group) => group.rules.length > 0);
  return (
    <div className="seo-a11y-results" data-testid="seo-a11y-results">
      <ul className="seo-a11y-tally" aria-label="Violations by impact">
        {counts.map((count) => (
          <li key={count.impact} className="seo-a11y-tally-item" data-impact={count.impact} data-testid={`seo-a11y-count-${count.impact}`} data-count={count.rules}>
            <span className="seo-a11y-tally-value">{formatCount(count.rules)}</span>
            <span className="seo-a11y-tally-label">{A11Y_IMPACT_LABELS[count.impact]}</span>
          </li>
        ))}
      </ul>
      <p className="seo-note seo-a11y-totals" data-testid="seo-a11y-totals">
        {countLabel(report.passes, 'rule passed', 'rules passed')} · {countLabel(report.incomplete, 'needs', 'need')} a person to review · axe {report.axeVersion} · {formatCount(Math.round(report.durationMs))} ms
      </p>
      {groups.length === 0 ? (
        <p className="seo-empty-line seo-all-clear-line" data-testid="seo-a11y-clean">
          No violations of the checked rules. Automated checks find part of the problems; test with a keyboard and a screen reader too.
        </p>
      ) : (
        groups.map((group) => <ImpactGroup key={group.impact} group={group} flash={flash} />)
      )}
      {a11yNote({ kind: 'results', report }) ? (
        <p className="seo-index-source" data-testid="seo-a11y-partial">
          {a11yNote({ kind: 'results', report })}
        </p>
      ) : null}
      {report.truncated ? <p className="seo-note">Showing {formatCount(groups.reduce((sum, g) => sum + g.rules.length, 0))} of {formatCount(report.violationTotal)} violated rules.</p> : null}
    </div>
  );
}

export function AccessibilityCard({ tab, run, report, flash }: { readonly tab: TabState; readonly run: AccessibilityRunState; readonly report: AccessibilityReport; readonly flash: (message: string) => void }) {
  const view: A11yView = a11yView(run, report);
  const busy = view.kind === 'running' || view.kind === 'scoring';
  const awaited = useRef(busy);
  awaited.current ||= busy;
  return (
    <section className="seo-section" data-testid="seo-a11y">
      <div className="seo-a11y" data-testid="seo-a11y-state" data-state={view.kind}>
        {/* Mounted empty in every state (a region inserted with its text is often not announced) and the only live region of the card: its text changes to the running, scoring, timed-out, failed or invalid message, then to what the run found; visually hidden, out of the flex flow. */}
        <span className="visually-hidden" role="status" aria-live="polite" data-testid="seo-a11y-live">
          {a11yLiveText(view, awaited.current)}
        </span>
        <div className="a11y-head">
          <h3 className="sheet-section-title">Accessibility</h3>
          <span className="seo-badge" data-testid="seo-a11y-summary">
            {a11ySummary(view)}
          </span>
          {/* Stays focusable while it runs: the focus is still here when it can run again. */}
          <button
            type="button"
            className="panel-button panel-button-primary a11y-run"
            data-testid="seo-a11y-run"
            data-running={busy}
            aria-disabled={busy || undefined}
            onClick={() => {
              if (!busy) void actions.runAccessibility(tab.id);
            }}
          >
            <span>
              {runButtonLabel(view)}
              {busy ? null : <span className="visually-hidden"> for accessibility</span>}
            </span>
          </button>
        </div>
        <p className="security-note">
          {view.kind === 'idle' ? `${A11Y_RUN_MESSAGES.idle} ` : null}Critical and serious problems count toward the score once checked.
        </p>
        {view.kind === 'running' ? <RunProgress startedAt={view.startedAt} /> : null}
        {view.kind === 'scoring' ? (
          <p className="seo-note" aria-hidden="true">
            {a11yMessage(view)}
          </p>
        ) : null}
        {view.kind === 'timed-out' ? (
          <p className="seo-a11y-problem" data-testid="seo-a11y-timed-out">
            <StopwatchIcon className="seo-inline-icon" />
            <span aria-hidden="true">{a11yMessage(view)}</span>
          </p>
        ) : null}
        {view.kind === 'failed' ? (
          <p className="seo-a11y-problem" data-testid="seo-a11y-failed">
            <span aria-hidden="true">{a11yMessage(view)}</span>
          </p>
        ) : null}
        {view.kind === 'invalid' ? (
          <p className="seo-a11y-problem" data-testid="seo-a11y-invalid">
            <span aria-hidden="true">{a11yMessage(view)}</span>
          </p>
        ) : null}
        {view.kind === 'results' ? <Results report={view.report} flash={flash} /> : null}
      </div>
    </section>
  );
}

export function Compliance({ audit, tab, run }: { readonly audit: SeoAudit; readonly tab: TabState; readonly run: AccessibilityRunState }) {
  const panel = useRef<HTMLDivElement>(null);
  useFocusFallback(panel);
  const [message, flash] = useFlash();
  const { security, accessibility } = audit.compliance;
  const findings = audit.findings.filter((finding) => finding.category === 'security');
  const coverage = auditCoverage(audit);
  return (
    <div ref={panel} className="seo-index seo-compliance" data-testid="seo-compliance">
      <div className="security-cards" data-testid="seo-security-issues">
        <SecurityCard security={security} findings={findings} coverage={coverage} />
        <HeadersCard security={security} findings={findings} coverage={coverage} />
      </div>
      <AccessibilityCard tab={tab} run={run} report={accessibility} flash={flash} />
      <Flash message={message} testId="seo-compliance-flash" />
    </div>
  );
}
