import { type ReactNode } from 'react';
import { auditCoverage, headerReading, type CanonicalReport, type HreflangReport, type HttpReport, type IndexabilityReport, type RobotsReport, type SeoAudit } from '@app/seo-core';
import { HREFLANG_RECIPROCITY_CHECKED, INDEXABILITY_VERDICT_LABELS, ROBOTS_ALLOW_ALL_OUTCOMES, type IndexabilityVerdict, type RobotsFetchOutcome } from '@app/specs/seo-indexability.spec';
import { BlockedIcon, CanonicalIcon, CheckCircleIcon, CodeIcon, ExchangeIcon, GlobeIcon, HopIcon, OpenTabIcon, RobotIcon } from '../../icons';
import { actions } from '../../ipc';
import { hreflangFlags, robotsFetchText, robotsGroupText, robotsRuleText, robotsVerdictLabel, sourceNote, statusText, statusTone, verdictSignals, verdictSummary, type Tone } from '../../indexability-view';
import { formatCount, openableUrl } from '../../seo-view';
import { Flash, PanelIssues, useFlash } from './actions';
import { FactRow, PageText, RawText } from './parts';
// Phase 2.5 Task 7 (`seo-checks.feature.md`): the Sitemaps check and hreflang return links.
import type { TabState } from '@app/specs/browser.spec';
import { IDLE_HREFLANG_RUN, IDLE_SITEMAP_RUN } from '@app/specs/seo-checks.spec';
import { pageRefOf } from '@app/specs/page-ref.spec';
import { checksFor } from '../../checks-view';
import { useChecks } from '../../hooks/useChecks';
import { HreflangChecks, SitemapChecks } from './SitemapChecks';
// Phase 9 Task 4 (`gsc-inspection.feature.md`, Card): Google's view, read only on a click.
import { GscInspectionCard } from './GscInspectionCard';
import { KeptDetails, useKept } from './SheetSection';

// Indexability (acceptance `seo-indexability.feature.md`, Panel): the verdict with its reasons and
// signals, the ranked indexability / hreflang / robots meta issues, then the evidence: the HTTP
// response (status, redirects, the kept headers), the robots directives, the canonical, robots.txt
// (how the fetch went, each crawler's verdict with the deciding rule, the sitemaps, the file itself)
// and the hreflang set. Every server- or page-derived value is React text (`PageText`, `<pre>`); URLs
// open only through "Open" buttons (`browser.openBackgroundTab`, http(s) only). "Google's view"
// (Phase 9) shows Google's URL Inspection of the page when the user asks; it feeds no rule or verdict.

/** The panel's categories (`SEO_PANELS`). */
const CATEGORIES = ['indexing', 'indexability', 'hreflang'] as const;
const ALLOW_ALL: ReadonlySet<RobotsFetchOutcome> = new Set(ROBOTS_ALLOW_ALL_OUTCOMES);
/** hreflang rows shown before "Show all". */
const HREFLANG_FIRST_ROWS = 25;

const VERDICT_ICON: Readonly<Record<IndexabilityVerdict, typeof CheckCircleIcon>> = { indexable: CheckCircleIcon, 'not-indexable': BlockedIcon, canonicalised: CanonicalIcon, pending: RobotIcon };

/** A titled card with an icon in its heading. */
function Card({ title, icon, aside, children, testId }: { readonly title: string; readonly icon: ReactNode; readonly aside?: ReactNode; readonly children: ReactNode; readonly testId?: string }) {
  return (
    <section className="seo-section seo-index-card" data-testid={testId}>
      <header className="seo-section-head">
        <h3 className="seo-section-title seo-index-title">
          <span className="seo-index-title-icon" aria-hidden="true">
            {icon}
          </span>
          {title}
        </h3>
        {aside}
      </header>
      {children}
    </section>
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

function VerdictCard({ report }: { readonly report: IndexabilityReport }) {
  const Icon = VERDICT_ICON[report.verdict];
  return (
    <section className="seo-verdict" data-testid="seo-index-verdict" data-verdict={report.verdict}>
      <div className="seo-verdict-head">
        <span className="seo-verdict-icon" aria-hidden="true">
          <Icon />
        </span>
        <span className="seo-verdict-text">
          <span className="seo-eyebrow">Current page · indexing signals</span>
          <span className="seo-verdict-label" data-testid="seo-index-verdict-label">
            {INDEXABILITY_VERDICT_LABELS[report.verdict]}
          </span>
        </span>
      </div>
      <p className="seo-verdict-summary">{verdictSummary(report.verdict)}</p>
      {report.reasons.length > 0 ? (
        <ul className="seo-verdict-reasons" data-testid="seo-index-reasons">
          {report.reasons.map((reason, index) => (
            <li key={index} data-testid="seo-index-reason">
              <PageText value={reason} lines={2} />
            </li>
          ))}
        </ul>
      ) : null}
      <p className="seo-note">Only Google can confirm whether this URL is in its index.</p>
    </section>
  );
}

function HttpCard({ http }: { readonly http: HttpReport | null }) {
  if (!http) {
    return (
      <Card title="HTTP response" icon={<ExchangeIcon />} testId="seo-index-http">
        <p className="seo-empty-line" data-testid="seo-index-http-none">
          frost saw no response for this tab (it was opened before frost started listening). Reload the page to see it.
        </p>
      </Card>
    );
  }
  const note = sourceNote(http);
  const tone = statusTone(http.status);
  return (
    <Card title="HTTP response" icon={<ExchangeIcon />} testId="seo-index-http" aside={<Pill tone={tone} testId="seo-index-status">{statusText(http.status)}</Pill>}>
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
            <FactRow label="Redirects" value="None" />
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
            <p className="seo-empty-line">None of the headers frost reads were sent.</p>
          )
        ) : null}
        {http.headersCut.length > 0 ? <p className="seo-note" data-testid="seo-index-headers-cut">Read in part: {http.headersCut.join(', ')}.</p> : null}
      </div>
    </Card>
  );
}

function DirectivesCard({ report, meta, read }: { readonly meta: boolean; readonly report: IndexabilityReport; /** How much of these tags, or of the header, was read. */ readonly read: 'full' | 'part' | 'none' }) {
  return (
    <Card title="Robots directives" icon={<RobotIcon />} testId="seo-index-directives">
      {meta ? (
        <>
          <p className="seo-row-label seo-index-sub">Meta robots</p>
          {report.robotsMeta.length === 0 ? (
            <p className="seo-empty-line seo-index-empty" data-testid="seo-index-meta-none">
              {read !== 'full' ? 'Robots meta tags not read.' : 'No robots meta tag (crawlers index and follow by default).'}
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
        </>
      ) : (
        <>
          <p className="seo-row-label seo-index-sub">X-Robots-Tag header</p>
          {read === 'none' ? (
            <p className="seo-empty-line seo-index-empty">Unknown: the response’s headers are not available.</p>
          ) : report.xRobotsTag.length === 0 ? (
            <p className="seo-empty-line seo-index-empty" data-testid="seo-index-xrobots-none">
              {read === 'full' ? 'Not sent.' : 'Sent, but not read.'}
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
        </>
      )}
      {read === 'part' ? <p className="seo-note">Read in part: there may be others.</p> : null}
    </Card>
  );
}

function canonicalState(canonical: CanonicalReport, unread: boolean, headerUnread: boolean): { label: string; tone: Tone } {
  if (canonical.effective === null) return { label: unread ? 'Not read' : headerUnread ? 'None in HTML' : 'None', tone: 'muted' };
  if (canonical.conflict) return { label: 'HTML and header disagree', tone: 'warn' };
  if (canonical.elsewhere) return { label: 'Points to another URL', tone: 'warn' };
  // The same as far as it was read: an address over the limit was cut.
  if (canonical.unsure) return { label: 'Read in part', tone: 'muted' };
  return { label: 'Points to this page', tone: 'ok' };
}

function CanonicalCard({ canonical, unread, headerUnread }: { readonly canonical: CanonicalReport; /** The page has a canonical tag and frost did not read it. */ readonly unread: boolean; /** Not all of the Link header was read. */ readonly headerUnread: boolean }) {
  const state = canonicalState(canonical, unread, headerUnread);
  return (
    <Card title="Canonical" icon={<CanonicalIcon />} testId="seo-index-canonical" aside={<Pill tone={state.tone} testId="seo-index-canonical-state">{state.label}</Pill>}>
      <dl className="seo-rows">
        <FactRow label="<link> tag" value={canonical.html} mono testId="seo-index-canonical-html" unread={unread} />
        <FactRow label="Link header" value={canonical.header} mono testId="seo-index-canonical-header" unread={headerUnread} />
      </dl>
    </Card>
  );
}

function RobotsCard({ robots, flash }: { readonly robots: RobotsReport | null; readonly flash: (message: string) => void }) {
  const [view, setView] = useKept('robots-text', false);
  if (!robots) {
    return (
      <Card title="robots.txt" icon={<RobotIcon />} testId="seo-index-robots">
        <p className="seo-empty-line">Not checked for this page.</p>
      </Card>
    );
  }
  if (robots.outcome === 'pending') {
    return (
      <Card title="robots.txt" icon={<RobotIcon />} testId="seo-index-robots" aside={<Pill tone="muted" testId="seo-index-robots-outcome">{robotsFetchText(robots)}</Pill>}>
        <div className="seo-robots" data-outcome="pending">
          <PageText value={robots.url} className="seo-mono seo-robots-url" testId="seo-index-robots-url" />
          <p className="seo-robots-pending" data-testid="seo-index-robots-pending" aria-busy="true">
            <span className="seo-robots-pending-dot" aria-hidden="true" />
            Fetching robots.txt… The other checks are ready; the verdict follows once it answers.
          </p>
        </div>
      </Card>
    );
  }
  const tone: Tone = robots.outcome === 'ok' ? 'ok' : ALLOW_ALL.has(robots.outcome) ? 'muted' : 'warn';
  return (
    <Card title="robots.txt" icon={<RobotIcon />} testId="seo-index-robots" aside={<Pill tone={tone} testId="seo-index-robots-outcome">{robotsFetchText(robots)}</Pill>}>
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
                <PageText value={robotsGroupText(verdict)} className="seo-robots-group" />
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
              <pre className="seo-raw seo-robots-text" data-testid="seo-index-robots-text">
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
    </Card>
  );
}

function HreflangCard({ hreflang, whole, children }: { readonly hreflang: HreflangReport; /** Every annotation was read: only then is one missing. */ readonly whole: boolean; readonly children?: ReactNode }) {
  const [all, setAll] = useKept('hreflang-all', false);
  const shown = all ? hreflang.entries : hreflang.entries.slice(0, HREFLANG_FIRST_ROWS);
  const aside = hreflang.entries.length > 0 ? <span className="seo-badge">{formatCount(hreflang.total)}</span> : null;
  return (
    <Card title="hreflang" icon={<GlobeIcon />} testId="seo-index-hreflang" aside={aside}>
      {hreflang.entries.length === 0 ? (
        <p className="seo-empty-line seo-index-empty" data-testid="seo-index-hreflang-none">
          {whole ? 'No hreflang annotations (only needed when the page has versions in other languages or regions).' : hreflang.total > 0 ? 'hreflang annotations not read.' : 'No hreflang links in the page. Its Link header was not read whole.'}
        </p>
      ) : (
        <>
          <div className="seo-hreflang-summary">
            {hreflang.hasSelf || (whole && !hreflang.selfUnsure) ? <Pill tone={hreflang.hasSelf ? 'ok' : 'warn'}>{hreflang.hasSelf ? 'Lists itself' : 'Does not list itself'}</Pill> : null}
            {hreflang.hasXDefault || whole ? <Pill tone={hreflang.hasXDefault ? 'ok' : 'muted'}>{hreflang.hasXDefault ? 'x-default set' : 'No x-default'}</Pill> : null}
            {whole && !hreflang.selfUnsure ? null : <Pill tone="muted">Read in part</Pill>}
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
    </Card>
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
  const robots = report.robots;
  const { inputs, areas } = auditCoverage(audit);
  const checks = checksFor(useChecks(tab?.id), tab?.id ?? 0);
  const alternatives = areas.hreflang.read === 'full';
  return (
    <div className="seo-index" data-testid="seo-indexability">
      <VerdictCard report={report} />
      <GscInspectionCard kind="index" page={pageRefOf(tab)} auditCanonical={report.canonical.effective} onInspection={shortcut && ((el) => shortcut('search-console', el, 'gsc-inspection'))} />
      <section className="seo-section">
        {!robots || robots.sitemaps.length === 0 ? (
          <p className="seo-note" data-testid="seo-index-sitemaps-none">
            {robots?.outcome === 'ok' ? (robots.truncated ? 'No Sitemap line in the part read.' : 'No Sitemap line.') : 'No sitemap declaration available.'} The check tries /sitemap.xml.
          </p>
        ) : (
          <>
            <ul className="seo-sitemaps" data-testid="seo-index-sitemaps">
              {robots.sitemaps.map((sitemap, index) => (
                <li key={index} className="seo-sitemap" data-testid="seo-index-sitemap">
                  <PageText value={sitemap.raw} className="seo-mono" />
                  <OpenButton url={sitemap.url} label="Open" flash={flash} testId="seo-index-open-sitemap" />
                </li>
              ))}
            </ul>
            {robots.sitemapTotal > robots.sitemaps.length && (
              <p className="seo-note">
                Showing {formatCount(robots.sitemaps.length)} of {formatCount(robots.sitemapTotal)} sitemaps.
              </p>
            )}
          </>
        )}
        {tab && <SitemapChecks tab={tab} audited={audited} run={checks?.sitemaps ?? IDLE_SITEMAP_RUN} />}
      </section>
      {audit.findings.some((f) => CATEGORIES.some((category) => category === f.category) && f.ruleId !== 'robots-txt-no-sitemap') && (
        <PanelIssues audit={audit} categories={CATEGORIES} exclude="robots-txt-no-sitemap" clean="" testId="seo-index-issues" />
      )}
      <section className="seo-section evidence-list">
        {verdictSignals(report, inputs).map((signal) => (
          <KeptDetails id={`index-${signal.id}`} className="sheet-details" key={signal.id} data-signal={signal.id} data-tone={signal.tone} data-testid={`seo-index-signal-${signal.id}`}>
            <summary>
              {signal.label} <strong className="seo-signal-value">{signal.value}</strong>
            </summary>
            {signal.id === 'http' ? (
              <HttpCard http={report.http} />
            ) : signal.id === 'robots' ? (
              <RobotsCard robots={report.robots} flash={flash} />
            ) : signal.id === 'canonical' ? (
              <CanonicalCard canonical={report.canonical} unread={inputs.canonical.read === 'none'} headerUnread={inputs.linkHeader.read !== 'full'} />
            ) : (
              <DirectivesCard report={report} meta={signal.id === 'meta'} read={signal.id === 'meta' ? inputs.robotsMeta.read : headerReading(report.http, 'x-robots-tag')} />
            )}
          </KeptDetails>
        ))}
        <KeptDetails id="hreflang" className="sheet-details">
          <summary>
            Language alternatives <strong>{alternatives ? report.hreflang.total : report.hreflang.total === 0 ? 'Partial' : `${formatCount(report.hreflang.total)} · partial`}</strong>
          </summary>
          <HreflangCard hreflang={report.hreflang} whole={alternatives}>{tab ? <HreflangChecks tab={tab} audited={audited} run={checks?.hreflang ?? IDLE_HREFLANG_RUN} /> : null}</HreflangCard>
        </KeptDetails>
      </section>
      <Flash message={message} testId="seo-index-flash" />
    </div>
  );
}
