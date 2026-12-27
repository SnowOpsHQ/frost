import { useRef, type ReactNode } from 'react';
import { auditCoverage, type AuditCoverage, type CanonicalReport, type HreflangReport, type HttpReport, type IndexabilityReport, type RobotsReport, type SeoAudit } from '@app/seo-core';
import { HREFLANG_RECIPROCITY_CHECKED, INDEXABILITY_VERDICT_LABELS, ROBOTS_ALLOW_ALL_OUTCOMES, type IndexabilityVerdict, type RobotsFetchOutcome } from '@app/specs/seo-indexability.spec';
import { BlockedIcon, CanonicalIcon, CheckCircleIcon, ChevronIcon, CodeIcon, HopIcon, OpenTabIcon, PassCheck, RobotIcon } from '../../icons';
import { actions } from '../../ipc';
import { useFocusFallback } from '../../hooks/usePanelParts';
import { canonicalState, hreflangFlags, indexPath, languagesAnswer, passedSteps, robotsFetchText, robotsGroupText, robotsRuleText, robotsVerdictLabel, sourceNote, statusText, statusTone, verdictSummary, type CanonicalState, type PathStep, type Tone } from '../../indexability-view';
import { formatCount, rowIds, openableUrl } from '../../seo-view';
import { StatusMark } from '../StatusMark';
import { Flash, PanelIssues, useFlash } from './actions';
import { FactRow, PageText, RawText } from './parts';
import { KeptDetails, SheetCard, SheetSection, useKept } from './SheetSection';
// Phase 2.5 Task 7 (`seo-checks.feature.md`): the Sitemaps check and hreflang return links.
import type { TabState } from '@app/specs/browser.spec';
import { pageRefOf } from '@app/specs/page-ref.spec';
import { checksFor, earlierFindings } from '../../checks-view';
import { useChecks } from '../../hooks/useChecks';
import { HreflangChecks, SitemapChecks } from './SitemapChecks';
// Phase 9 Task 4 (`gsc-inspection.feature.md`, Card): Google's view, read only on a click.
import { gscInspectionView } from '../../gsc-inspection-view';
import { useGscInspection } from '../../hooks/useGscInspection';
import { GscInspectionCard } from './GscInspectionCard';
import '../../seo-page.css';

// Indexability (acceptance `seo-indexability.feature.md`, Panel): the verdict with its reasons over
// the path to the index, each step opening what it was read from: robots.txt (how the fetch went, each
// crawler's verdict with the deciding rule, the file itself), the HTTP response (status, redirects, the
// kept headers), the robots directives, the canonical, the sitemap check and Google's index. Then the
// ranked indexability / hreflang / robots meta issues and the hreflang set. Every server- or page-derived value is React text (`PageText`, `<pre>`); URLs
// open only through "Open" buttons (`browser.openBackgroundTab`, http(s) only). "Google's view"
// (Phase 9) shows Google's URL Inspection of the page when the user asks; it feeds no rule or verdict.

/** The panel's categories (`SEO_PANELS`). */
const CATEGORIES = ['indexing', 'indexability', 'hreflang'] as const;
const ALLOW_ALL: ReadonlySet<RobotsFetchOutcome> = new Set(ROBOTS_ALLOW_ALL_OUTCOMES);
/** hreflang rows shown before "Show all". */
const HREFLANG_FIRST_ROWS = 25;

const VERDICT_ICON: Readonly<Record<IndexabilityVerdict, typeof CheckCircleIcon>> = { indexable: CheckCircleIcon, 'not-indexable': BlockedIcon, canonicalised: CanonicalIcon, pending: RobotIcon };

/** What a step was read from: its state in words, then the evidence. */
function Evidence({ aside, children, testId }: { readonly aside?: ReactNode; readonly children: ReactNode; readonly testId?: string }) {
  return (
    <div className="index-evidence" data-testid={testId}>
      {aside}
      {children}
    </div>
  );
}

function Pill({ tone, children, testId }: { readonly tone: Tone; readonly children: ReactNode; readonly testId?: string }) {
  return (
    <span className="seo-pill" data-tone={tone} data-testid={testId}>
      {children}
    </span>
  );
}

/** "Open in new tab" for a URL from the audit: a button, enabled only for http(s). */
function OpenButton({ url, label, flash, testId }: { readonly url: string | null; readonly label: string; readonly flash: (message: string) => void; readonly testId: string }) {
  const openable = url !== null && openableUrl(url);
  return (
    <button
      type="button"
      className="seo-action"
      data-testid={testId}
      disabled={!openable}
      title={openable ? undefined : 'Only http and https addresses open in a tab'}
      onClick={() => {
        if (url !== null) void actions.openBackgroundTab(url).then((id) => flash(id === null ? 'Could not open a tab' : 'Opened in a background tab'));
      }}
    >
      <OpenTabIcon />
      <span>{label}</span>
    </button>
  );
}

const STEP_MARK = { warn: 'warning', error: 'error' } as const;

/** One step on the path: its state, its value and, once opened, what frost read. */
function Step({ step, joined, evidence, children }: { readonly step: PathStep; readonly joined: boolean; readonly evidence?: ReactNode; readonly children?: ReactNode }) {
  const head = (
    <>
      <span className="step-title">{step.title}</span>
      <span className="step-value" data-testid={step.id === 'sitemap' ? 'seo-sitemap-listed' : undefined}>
        {step.value}
      </span>
    </>
  );
  return (
    <li className="step" data-testid="seo-index-step" data-step={step.id} data-tone={step.tone} data-joined={joined}>
      <span className="step-mark" aria-hidden="true">
        {step.tone === 'ok' ? <PassCheck /> : step.tone === 'muted' ? null : <StatusMark status={STEP_MARK[step.tone]} />}
      </span>
      {evidence ? (
        <KeptDetails id={`index-${step.id}`} className="step-details" data-tone={step.tone} data-testid={`seo-index-signal-${step.id}`}>
          <summary className="step-head">
            {head}
            <span className="step-note">{step.note}</span>
            <ChevronIcon className="step-chevron" />
          </summary>
          {evidence}
        </KeptDetails>
      ) : (
        <>
          <p className="step-head">{head}</p>
          <p className="step-note">{step.note}</p>
        </>
      )}
      {children}
    </li>
  );
}

/** The verdict, then the path that leads to it (`indexPath`). */
function PathCard({ report, whole, steps, evidence, sitemaps }: { readonly report: IndexabilityReport; /** Every signal behind the verdict was read: only then is its mark a check. */ readonly whole: boolean; readonly steps: readonly PathStep[]; readonly evidence: Readonly<Partial<Record<PathStep['id'], ReactNode>>>; readonly sitemaps: ReactNode }) {
  const Icon = report.verdict === 'indexable' && !whole ? RobotIcon : VERDICT_ICON[report.verdict];
  const passed = passedSteps(steps);
  return (
    <section className="seo-section" data-testid="seo-index-verdict" data-verdict={report.verdict}>
      <div className="index-verdict">
        <span className="seo-verdict-icon" aria-hidden="true">
          <Icon />
        </span>
        <div>
          <h3 className="seo-verdict-label" data-testid="seo-index-verdict-label">
            {INDEXABILITY_VERDICT_LABELS[report.verdict]}
          </h3>
          <p className="index-verdict-note">{verdictSummary(report.verdict, whole)}</p>
        </div>
      </div>
      {report.reasons.length > 0 ? (
        <ul className="seo-verdict-reasons" data-testid="seo-index-reasons">
          {report.reasons.map((reason, index) => (
            <li key={index} data-testid="seo-index-reason">
              <PageText value={reason} lines={2} />
            </li>
          ))}
        </ul>
      ) : null}
      <ol className="step-path" aria-label="The path to the index">
        {steps.map((step, i) => (
          <Step key={step.id} step={step} joined={i + 1 < passed} evidence={evidence[step.id]}>
            {step.id === 'sitemap' ? sitemaps : null}
          </Step>
        ))}
      </ol>
    </section>
  );
}

function HttpCard({ http }: { readonly http: HttpReport | null }) {
  if (!http) {
    return (
      <Evidence testId="seo-index-http">
        <p className="seo-empty-line" data-testid="seo-index-http-none">
          frost saw no response for this tab (it was opened before frost started listening). Reload the page to see it.
        </p>
      </Evidence>
    );
  }
  const note = sourceNote(http);
  const tone = statusTone(http.status);
  return (
    <Evidence testId="seo-index-http" aside={<Pill tone={tone} testId="seo-index-status">{statusText(http.status)}</Pill>}>
      <div className="seo-http" data-source={http.source} data-status={http.status ?? ''}>
        {http.redirects.length > 0 ? (
          <ol className="seo-chain" data-testid="seo-index-chain" aria-label="Redirect chain">
            {http.redirects.map((hop, index) => (
              <li key={index} className="seo-chain-hop" data-testid="seo-index-hop" data-internal={hop.internal}>
                <Pill tone={hop.internal ? 'muted' : 'warn'}>{hop.internal ? 'Internal' : hop.status}</Pill>
                <PageText value={hop.url} className="seo-mono" />
                <HopIcon className="seo-chain-arrow" />
              </li>
            ))}
            <li className="seo-chain-hop seo-chain-final" data-testid="seo-index-final">
              <Pill tone={tone}>{http.status ?? '?'}</Pill>
              <PageText value={http.url} className="seo-mono" />
            </li>
          </ol>
        ) : (
          <dl className="seo-rows">
            <FactRow label="URL" value={http.url} mono testId="seo-index-http-url" />
            <FactRow label="Redirects" value={http.source === 'navigation' || http.source === 'in-page' ? 'Not seen' : 'None'} />
          </dl>
        )}
        {http.redirectTotal > http.redirects.length ? <p className="seo-note">and {formatCount(http.redirectTotal - http.redirects.length)} more redirects before these.</p> : null}
        {note ? (
          <p className="seo-index-source" data-testid="seo-index-source" data-source={http.source}>
            {note}
          </p>
        ) : null}
        {http.headersAvailable ? (
          http.headers.length > 0 ? (
            <dl className="seo-headers" data-testid="seo-index-headers" aria-label="Response headers">
              {http.headers.map((header, index) => (
                <div key={index} className="seo-header" data-testid="seo-index-header" data-name={header.name}>
                  <dt>{header.name}</dt>
                  <dd>
                    <PageText value={header.value} className="seo-mono" />
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="seo-empty-line">{http.headersCut.length > 0 ? 'None of the headers frost reads were read.' : 'None of the headers frost reads were sent.'}</p>
          )
        ) : null}
        {http.headersCut.length > 0 ? <p className="seo-note" data-testid="seo-index-headers-cut">Read in part: {http.headersCut.join(', ')}.</p> : null}
      </div>
    </Evidence>
  );
}

type Readings = AuditCoverage['inputs'];

function Directives({ report, read }: { readonly report: IndexabilityReport; readonly read: Readings }) {
  return (
    <Evidence testId="seo-index-directives">
      <p className="seo-row-label seo-index-sub">Meta robots</p>
      {report.robotsMeta.length === 0 ? (
        <p className="seo-empty-line seo-index-empty" data-testid="seo-index-meta-none">
          {read.robotsMeta.read === 'full' ? 'No robots meta tag (crawlers index and follow by default).' : 'Robots meta tags not read.'}
        </p>
      ) : (
        <ul className="seo-directives" data-testid="seo-index-meta">
          {report.robotsMeta.map((meta, index) => (
            <li key={index} className="seo-directive">
              <span className="seo-tag seo-directive-agent">{meta.name}</span>
              <PageText value={meta.content || '(empty)'} className="seo-mono" />
            </li>
          ))}
        </ul>
      )}
      {report.robotsMeta.length > 0 && read.robotsMeta.read !== 'full' ? <p className="seo-note">Not every robots meta tag was read.</p> : null}
      <p className="seo-row-label seo-index-sub">X-Robots-Tag header</p>
      {read.xRobots.read === 'none' ? (
        <p className="seo-empty-line seo-index-empty">Unknown: the response’s headers are not available.</p>
      ) : report.xRobotsTag.length === 0 ? (
        <p className="seo-empty-line seo-index-empty" data-testid="seo-index-xrobots-none">
          {read.xRobots.read === 'full' ? 'Not sent.' : 'Sent, but not read.'}
        </p>
      ) : (
        <ul className="seo-directives" data-testid="seo-index-xrobots">
          {report.xRobotsTag.map((tag, index) => (
            <li key={index} className="seo-directive">
              <span className="seo-tag seo-directive-agent">{tag.agent ?? 'all'}</span>
              <PageText value={tag.value || '(empty)'} className="seo-mono" />
            </li>
          ))}
        </ul>
      )}
      {read.xRobots.read === 'part' && report.xRobotsTag.length > 0 ? <p className="seo-note">The header is longer than frost keeps: read in part.</p> : null}
    </Evidence>
  );
}

const CANONICAL_PILLS: Readonly<Record<CanonicalState, { readonly label: string; readonly tone: Tone }>> = {
  none: { label: 'None', tone: 'muted' },
  'tag-unread': { label: 'Not read', tone: 'muted' },
  'header-unread': { label: 'Not known', tone: 'muted' },
  conflict: { label: 'HTML and header disagree', tone: 'warn' },
  elsewhere: { label: 'Points to another URL', tone: 'warn' },
  cut: { label: 'Read in part', tone: 'muted' },
  invalid: { label: 'Not a valid address', tone: 'warn' },
  self: { label: 'Points to this page', tone: 'ok' },
};

function CanonicalCard({ canonical, read }: { readonly canonical: CanonicalReport; readonly read: Readings }) {
  const state = CANONICAL_PILLS[canonicalState(canonical, read)];
  return (
    <Evidence testId="seo-index-canonical" aside={<Pill tone={state.tone} testId="seo-index-canonical-state">{state.label}</Pill>}>
      <dl className="seo-rows">
        <FactRow label="<link> tag" value={canonical.html} mono testId="seo-index-canonical-html" unread={read.canonical.read !== 'full'} />
        <FactRow label="Link header" value={canonical.header} mono testId="seo-index-canonical-header" unread={read.linkHeader.read !== 'full'} />
      </dl>
    </Evidence>
  );
}

function RobotsCard({ robots, flash }: { readonly robots: RobotsReport | null; readonly flash: (message: string) => void }) {
  const [view, setView] = useKept('robots-text', false);
  if (!robots) {
    return (
      <Evidence testId="seo-index-robots">
        <p className="seo-empty-line">Not checked for this page.</p>
      </Evidence>
    );
  }
  if (robots.outcome === 'pending') {
    return (
      <Evidence testId="seo-index-robots" aside={<Pill tone="muted" testId="seo-index-robots-outcome">{robotsFetchText(robots)}</Pill>}>
        <div className="seo-robots" data-outcome="pending">
          <PageText value={robots.url} className="seo-mono seo-robots-url" testId="seo-index-robots-url" />
          <p className="seo-robots-pending" data-testid="seo-index-robots-pending" aria-busy="true">
            <span className="seo-robots-pending-dot" aria-hidden="true" />
            Fetching robots.txt… The other checks are ready; the verdict follows once it answers.
          </p>
        </div>
      </Evidence>
    );
  }
  const tone: Tone = robots.outcome === 'ok' ? 'ok' : ALLOW_ALL.has(robots.outcome) ? 'muted' : 'warn';
  return (
    <Evidence testId="seo-index-robots" aside={<Pill tone={tone} testId="seo-index-robots-outcome">{robotsFetchText(robots)}</Pill>}>
      <div className="seo-robots" data-outcome={robots.outcome}>
        <PageText value={robots.finalUrl ?? robots.url} className="seo-mono seo-robots-url" testId="seo-index-robots-url" />
        <ul className="seo-robots-agents" data-testid="seo-index-robots-agents">
          {robots.agents.map((verdict) => {
            const label = robotsVerdictLabel(verdict, robots.outcome);
            return (
              <li key={verdict.agent} className="seo-robots-agent" data-testid="seo-index-robots-agent" data-agent={verdict.agent} data-allowed={String(verdict.allowed)}>
                <span className="seo-robots-agent-name">{verdict.agent === '*' ? 'Other crawlers (*)' : verdict.agent}</span>
                <Pill tone={label.tone}>{label.label}</Pill>
                <PageText value={robotsRuleText(verdict, robots)} className="seo-mono seo-robots-rule" testId="seo-index-robots-rule" />
                <PageText value={robotsGroupText(verdict, robots)} className="seo-robots-group" />
              </li>
            );
          })}
        </ul>
        <p className="seo-note seo-robots-path">
          Matched against <bdi className="seo-mono">{robots.path}</bdi>
        </p>
        <div className="seo-panel-tools seo-robots-tools">
          <OpenButton url={robots.finalUrl ?? robots.url} label="Open robots.txt" flash={flash} testId="seo-index-open-robots" />
          {robots.outcome === 'ok' ? (
            <button type="button" className="seo-toggle" data-testid="seo-index-view-robots" aria-pressed={view} aria-expanded={view} onClick={() => setView(!view)}>
              <CodeIcon />
              <span>View robots.txt</span>
            </button>
          ) : null}
        </div>
        {view && robots.outcome === 'ok' ? (
          <>
            {robots.text === '' ? (
              <p className="seo-empty-line">The file is empty.</p>
            ) : (
              <pre className="seo-raw seo-robots-text" data-testid="seo-index-robots-text" role="region" aria-label="robots.txt" tabIndex={0}>
                <RawText text={robots.text} />
              </pre>
            )}
            {robots.textCut || robots.truncated ? (
              <p className="seo-note" data-testid="seo-index-robots-cut">
                {robots.truncated ? 'The file is over 500 KiB (512,000 bytes): crawlers (and frost) ignore the rest. ' : ''}
                {robots.textCut ? `Showing the first ${formatCount(robots.text.length)} characters.` : ''}
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    </Evidence>
  );
}

function Hreflang({ hreflang, whole, children }: { readonly hreflang: HreflangReport; /** Every annotation was read: only then is one missing. */ readonly whole: boolean; readonly children?: ReactNode }) {
  const [all, setAll] = useKept('hreflang-all', false);
  const shown = all ? hreflang.entries : hreflang.entries.slice(0, HREFLANG_FIRST_ROWS);
  return (
    <div data-testid="seo-index-hreflang">
      {hreflang.entries.length === 0 ? (
        <p className="seo-empty-line seo-index-empty" data-testid="seo-index-hreflang-none">
          {whole ? 'No hreflang annotations (only needed when the page has versions in other languages or regions).' : hreflang.total > 0 ? 'hreflang annotations not read.' : 'No hreflang links in the page. Its Link header was not read whole.'}
        </p>
      ) : (
        <>
          <div className="seo-hreflang-summary">
            {hreflang.hasSelf || (whole && !hreflang.selfUnsure) ? <Pill tone={hreflang.hasSelf ? 'ok' : 'warn'}>{hreflang.hasSelf ? 'Lists itself' : 'Does not list itself'}</Pill> : null}
            {hreflang.hasXDefault || whole ? <Pill tone={hreflang.hasXDefault ? 'ok' : 'muted'}>{hreflang.hasXDefault ? 'x-default set' : 'No x-default'}</Pill> : null}
            {whole && !hreflang.selfUnsure && !hreflang.codesCut ? null : <Pill tone="muted">{hreflang.total > hreflang.entries.length ? `First ${formatCount(hreflang.entries.length)} of ${formatCount(hreflang.total)} read` : 'Read in part'}</Pill>}
          </div>
          <ul className="seo-hreflang" data-testid="seo-index-hreflang-rows">
            {shown.map((entry, index) => (
              <li key={index} className="seo-hreflang-row" data-testid="seo-index-hreflang-row" data-valid={entry.valid} data-value={entry.value}>
                <bdi className="seo-tag seo-hreflang-code" title={entry.value}>
                  {entry.value || '(empty)'}
                </bdi>
                <span className="seo-hreflang-body">
                  <PageText value={entry.resolved ?? entry.href} className="seo-mono" />
                  {hreflangFlags(entry).length > 0 ? (
                    <span className="seo-hreflang-flags">
                      {hreflangFlags(entry).map((flag) => (
                        <span key={flag.flag} className="seo-flag-chip" data-tone={flag.tone} data-flag={flag.flag} data-testid="seo-index-hreflang-flag">
                          {flag.label}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
          {hreflang.entries.length > HREFLANG_FIRST_ROWS ? (
            <button type="button" className="seo-link-button" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? 'Show fewer' : `Show all ${formatCount(hreflang.entries.length)}`}
            </button>
          ) : null}
          {HREFLANG_RECIPROCITY_CHECKED ? children : <p className="seo-note">Return links (each alternate listing this page back) are not checked: that needs fetching every alternate.</p>}
        </>
      )}
    </div>
  );
}

export function Indexability({
  audit,
  audited,
  tab,
  shortcut,
}: {
  readonly shortcut?: (to: 'search-console', source: HTMLElement, destination: string) => void;
  readonly audit: SeoAudit;
  /** `audit` is of the document `tab` shows (`readsShownDocument`). */
  readonly audited: boolean;
  readonly tab: TabState;
}) {
  const [message, flash] = useFlash();
  const report = audit.indexability;
  const panel = useRef<HTMLDivElement>(null);
  useFocusFallback(panel);
  const robots = report.robots;
  const checks = checksFor(useChecks(tab.id), tab.id);
  const run = checks?.sitemaps ?? null;
  const page = pageRefOf(tab);
  const inspection = useGscInspection(page);
  const inspected = gscInspectionView({ gsc: inspection.status, url: page.url, entry: inspection.entry, now: Date.now() });
  const google = inspected?.index?.verdict;
  const earlier = earlierFindings(audit.checkRuns, checks);
  const { inputs, areas } = auditCoverage(audit);
  const sitemapIds = rowIds(robots?.sitemaps.map((sitemap) => [sitemap.raw]) ?? []);
  const steps = indexPath(report, inputs, run, google?.known ? google.label : null, inspected?.pending);
  const whole = [inputs.status, inputs.robotsMeta, inputs.xRobots, inputs.robotsTxt, inputs.effectiveCanonical].every((input) => input.read === 'full');
  // Whether one of them is this page is its own question (`selfUnsure`).
  const allLanguages = inputs.hreflang.read === 'full' && inputs.linkHeader.read === 'full';
  return (
    <div ref={panel} className="seo-index" data-testid="seo-indexability">
      <PathCard
        report={report}
        whole={whole}
        steps={steps}
        evidence={{
          robots: <RobotsCard robots={robots} flash={flash} />,
          http: <HttpCard http={report.http} />,
          indexing: <Directives report={report} read={inputs} />,
          canonical: <CanonicalCard canonical={report.canonical} read={inputs} />,
        }}
        sitemaps={
          <>
            {robots && robots.sitemaps.length > 0 ? (
              <>
                <ul className="seo-sitemaps" data-testid="seo-index-sitemaps">
                  {robots.sitemaps.map((sitemap, index) => (
                    <li key={sitemapIds[index]} className="seo-sitemap" data-testid="seo-index-sitemap">
                      <PageText value={sitemap.raw} className="seo-mono" />
                      <OpenButton url={sitemap.url} label="Open" flash={flash} testId="seo-index-open-sitemap" />
                    </li>
                  ))}
                </ul>
                {robots.sitemapTotal > robots.sitemaps.length ? (
                  <p className="seo-note">
                    Showing {formatCount(robots.sitemaps.length)} of {formatCount(robots.sitemapTotal)} sitemaps.
                  </p>
                ) : null}
              </>
            ) : null}
            <SitemapChecks tab={tab} audited={audited} run={run} />
          </>
        }
      />
      <GscInspectionCard kind="index" page={page} auditCanonical={report.canonical.effective} onInspection={shortcut && ((el) => shortcut('search-console', el, 'gsc-inspection'))} />
      {audit.findings.some((f) => CATEGORIES.some((category) => category === f.category) && f.ruleId !== 'robots-txt-no-sitemap') ? (
        <PanelIssues audit={audit} categories={CATEGORIES} exclude="robots-txt-no-sitemap" clean="" earlier={earlier} testId="seo-index-issues" />
      ) : null}
      <SheetCard>
        <SheetSection title="Language alternatives" answer={languagesAnswer({ ...audit, findings: audit.findings.filter((finding) => !earlier.has(finding.ruleId)) }, areas.hreflang)} inline testId="seo-index-languages">
          <Hreflang hreflang={report.hreflang} whole={allLanguages}><HreflangChecks tab={tab} audited={audited} run={checks?.hreflang ?? null} whole={allLanguages} /></Hreflang>
        </SheetSection>
      </SheetCard>
      <Flash message={message} testId="seo-index-flash" />
    </div>
  );
}
