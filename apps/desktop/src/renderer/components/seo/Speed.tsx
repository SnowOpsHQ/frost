import { useRef, type ReactNode } from 'react';
import { auditCoverage, formatMs, formatVital, type Finding, type LargeResource, type NavigationReport, type Reading, type SeoAudit, type SpeedReport, type VitalReading } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { profileLabDataNote, type AuditRenderProfile } from '@app/specs/render-profile.spec';
import {
  CORE_WEB_VITALS,
  LAB_DATA_NOTE,
  SCORE_SOURCE_NOTE,
  SINCE_LOAD_LABEL,
  SOFT_NAVIGATION_NOTE,
  SPEED_SOURCE_LABELS,
  WAYLAND_PAINT_NOTE,
  RESOURCE_TYPE_LABELS,
  SIZE_UNAVAILABLE_NOTE,
  SPEED_LIVE_MAX_POLLS,
  SPEED_UNAVAILABLE_MESSAGES,
  VITAL_BAND_LABELS,
  VITAL_LABELS,
  VITAL_THRESHOLDS,
  type VitalBand,
} from '@app/specs/seo-speed.spec';
import { CopyIcon, OpenTabIcon, ReloadIcon } from '../../icons';
import { exportStatus } from '../../export-palette';
import { actions } from '../../ipc';
import { useNow } from '../../hooks/useNow';
import { useFocusFallback } from '../../hooks/usePanelParts';
import { useSpeed } from '../../hooks/useSpeed';
import { formatCount, rowIds } from '../../seo-view';
import { agoText, barWidth, largestNone, loadTimeline, meterGeometry, missingVitalText, openableResource, PHASE_LABELS, requestWords, shownSpeed, sizeText, speedIssues, speedIssuesAnswer, speedNotes, speedVerdict, thirdPartyShare, rowWords, vitalsMeasured, waterfall, type RequestWords } from '../../speed-view';
import type { SpeedPollState } from '../../speed-poller';
import { auditRef, Flash, useFlash } from './actions';
import { Issue } from './Overview';
import { PageText } from './parts';
import { SheetCard, SheetSection, useKept } from './SheetSection';
import { StatusMark, type StatusMarkStatus } from '../StatusMark';
import '../../seo-page.css';

// Page Speed (acceptance `seo-speed.feature.md`, Panel): the lab verdict with how many vitals it rests
// on and the live line, each Core Web Vital on its thresholds, one timeline of the page load, then a row
// per question: the ranked `performance` issues, the supporting metrics, the navigation timing, the
// requests by type, the largest ones, the hosts and the DOM. Values come from main's live measurement
// while the panel is open (`useSpeed`), else from the one taken with the audit. Every bar is an SVG
// shape sized by attributes (no `style=`: strict CSP); every URL is React text, opened only through
// "Open" (`browser.openBackgroundTab`, http(s) only).
// Copy as CSV (Phase 11 Task 1, `seo-exports.feature.md`) exports the audit's own measurement, never
// the live one: main formats it and writes its own clipboard; disabled when the audit has none.

// ---- Icons (frost's own, 24×24, stroked; colour from styles.css) ------------------------------

function Icon({ children, className }: { readonly children: ReactNode; readonly className?: string }) {
  return (
    <svg className={className ? `icon ${className}` : 'icon'} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

/** A flask: lab data. */
function FlaskIcon() {
  return (
    <Icon>
      <path d="M9.5 3.5h5" />
      <path d="M10.5 3.5v5.2L5.2 18a1.8 1.8 0 0 0 1.6 2.6h10.4a1.8 1.8 0 0 0 1.6-2.6l-5.3-9.3V3.5" />
      <path d="M7.6 14.5h8.8" />
    </Icon>
  );
}

// ---- Parts -----------------------------------------------------------------------------------

/**
 * The live line: updating, paused, waiting for the first answer, or why there is none. Each poll
 * re-renders a live line; a paused one has no poll left, so its clock (`useNow`) keeps the age current.
 * Only a paused line that shows an age keeps that clock.
 */
export function LiveLine({ state, report, source, onResume }: { readonly state: SpeedPollState; readonly report: SpeedReport | null; readonly source: 'live' | 'audit' | null; readonly onResume: () => void }) {
  const response = state.response;
  const now = useNow(state.paused && source === 'live' && report !== null);
  let kind: 'live' | 'paused' | 'measuring' | 'unavailable' = 'measuring';
  let text = 'Measuring…';
  if (response?.status === 'unavailable') {
    kind = 'unavailable';
    text = SPEED_UNAVAILABLE_MESSAGES[response.reason];
  } else if (source === 'live' && report) {
    kind = state.paused ? 'paused' : 'live';
    text = state.paused ? `Paused after ${formatCount(SPEED_LIVE_MAX_POLLS)} updates · last ${agoText(report.measuredAt, now)}` : `Updated ${agoText(report.measuredAt, Date.now())}`;
  } else if (state.paused) {
    kind = 'paused';
    text = 'Paused';
  }
  return (
    <div className="seo-speed-live" data-testid="seo-speed-live" data-state={kind} data-polls={state.polls}>
      <span className="seo-speed-live-dot" aria-hidden="true" />
      <span className="seo-speed-live-text">{text}</span>
      {state.paused ? (
        <button type="button" className="seo-speed-resume" data-testid="seo-speed-resume" onClick={onResume}>
          Resume
        </button>
      ) : null}
    </div>
  );
}

const BAND_MARK: Readonly<Record<VitalBand, StatusMarkStatus>> = { good: 'pass', 'needs-improvement': 'warning', poor: 'error' };
const percent = (x: number): string => `${x}%`;

/** A metric on its good and poor thresholds: its value, its band in words, and the scale always drawn. */
function Metric({ reading, report }: { readonly reading: VitalReading; readonly report: SpeedReport }) {
  const label = VITAL_LABELS[reading.metric];
  const { good, poor } = VITAL_THRESHOLDS[reading.metric];
  const geometry = meterGeometry(reading.metric, reading.value);
  const limits = [formatVital(reading.metric, good), formatVital(reading.metric, poor)] as const;
  return (
    <li className="speed-metric" data-testid="seo-speed-metric" data-metric={reading.metric} data-band={reading.band ?? 'none'} data-value={reading.value ?? ''} title={`${label.name}: good up to ${limits[0]}, poor above ${limits[1]}`}>
      <div className="speed-metric-head">
        <span className="speed-metric-short">{label.short}</span>
        <span className="visually-hidden">{label.name}</span>
        {reading.value !== null ? (
          <strong className="speed-metric-value" data-testid="seo-speed-metric-value">
            {formatVital(reading.metric, reading.value)}
          </strong>
        ) : (
          <span className="speed-metric-hint" data-testid="seo-speed-metric-hint">
            {missingVitalText(reading, report)}
          </span>
        )}
        <span className="speed-metric-band">
          <StatusMark status={reading.band ? BAND_MARK[reading.band] : 'unchecked'} />
          {reading.band ? VITAL_BAND_LABELS[reading.band] : 'Not measured'}
        </span>
      </div>
      <span className="visually-hidden">
        Good up to {limits[0]}, poor above {limits[1]}
      </span>
      <svg className="speed-scale" aria-hidden="true" focusable="false">
        {geometry.marker === null ? (
          <rect className="speed-zone" data-zone="none" x="0.5" y="3.5" width="99.6%" height="7" rx="3.5" />
        ) : (
          <>
            <rect className="speed-zone" data-zone="good" x="0" y="3" width={percent(geometry.good)} height="8" rx="3" />
            <rect className="speed-zone" data-zone="needs-improvement" x={percent(geometry.good)} y="3" width={percent(geometry.poor - geometry.good)} height="8" rx="3" />
            <rect className="speed-zone" data-zone="poor" x={percent(geometry.poor)} y="3" width={percent(100 - geometry.poor)} height="8" rx="3" />
            <rect className="speed-marker" data-testid="seo-speed-marker" x={percent(Math.max(0, Math.min(98.6, geometry.marker - 0.7)))} y="0" width="4" height="14" rx="2" />
          </>
        )}
        <text className="speed-tick" x={percent(geometry.good)} y="25" textAnchor="middle">
          {limits[0]}
        </text>
        <text className="speed-tick" x={percent(geometry.poor)} y="25" textAnchor="middle">
          {limits[1]}
        </text>
        <text className="speed-tick" x="100%" y="25" textAnchor="end">
          Poor
        </text>
      </svg>
    </li>
  );
}

/** First byte, load and the paints on one axis, in the order they happened; each label under its place in line. */
function Timeline({ report }: { readonly report: SpeedReport }) {
  const { moments, missing } = loadTimeline(report);
  const last = moments.length - 1;
  // A label's column edge or middle: where its line ends.
  const anchor = (i: number) => (i === 0 ? 1 : i === last ? 99 : ((i + 0.5) / moments.length) * 100);
  const at = (x: number) => Math.max(1.5, Math.min(98.5, x));
  return (
    <section className="seo-section" data-testid="seo-speed-timeline">
      <header className="speed-timeline-head">
        <h3 className="sheet-section-title">Page load</h3>
        <span className="speed-note">Lab data, this visit</span>
      </header>
      {moments.length > 0 ? (
        <>
          <svg className="speed-axis" aria-hidden="true" focusable="false">
            <rect className="speed-axis-line" x="0" y="5" width="100%" height="2" />
            {moments.map((moment, i) => (
              <g key={moment.id} className="speed-axis-moment">
                <line x1={percent(at(moment.x))} y1="6" x2={percent(anchor(i))} y2="24" />
                <circle cx={percent(at(moment.x))} cy="6" r="5" />
              </g>
            ))}
          </svg>
          <ol className="speed-moments">
            {moments.map((moment) => (
              <li key={moment.id} data-testid="seo-speed-moment" data-moment={moment.id}>
                <strong>{formatMs(moment.ms)}</strong>
                <span>{moment.label}</span>
              </li>
            ))}
          </ol>
        </>
      ) : null}
      {missing.length > 0 ? (
        <p className="speed-note" data-testid="seo-speed-moments-missing">
          Not measured: {missing.join(', ').toLowerCase()}.
        </p>
      ) : null}
    </section>
  );
}

function Issues({ findings, source, reading }: { readonly findings: readonly Finding[]; readonly source: 'live' | 'audit' | null; readonly reading: Reading }) {
  return (
    <SheetSection title="Issues" answer={speedIssuesAnswer(findings, source && reading)} inline testId="seo-speed-issues">
      {source ? (
        <p className="speed-note" data-testid="seo-speed-source" data-source={source}>
          {SPEED_SOURCE_LABELS[source]}. {SCORE_SOURCE_NOTE}
        </p>
      ) : null}
      {findings.length === 0 ? (
        <p className={source && reading.read === 'full' ? 'seo-empty-line seo-all-clear-line' : 'seo-empty-line'}>{!source ? 'Nothing is measured yet, so there is nothing to judge.' : reading.read === 'full' ? 'No speed issues on this visit.' : 'No speed issues in what was measured.'}</p>
      ) : (
        <ol className="seo-issue-list">
          {findings.map((finding) => (
            <Issue key={finding.ruleId} finding={finding} />
          ))}
        </ol>
      )}
    </SheetSection>
  );
}

function NavigationCard({ nav }: { readonly nav: NavigationReport | null }) {
  if (!nav) {
    return (
      <div className="speed-evidence" data-testid="seo-speed-navigation">
        <p className="seo-empty-line">This document has no navigation timing.</p>
      </div>
    );
  }
  const row = waterfall(nav);
  return (
    <div className="speed-evidence" data-testid="seo-speed-navigation">
      <svg className="seo-speed-waterfall" data-testid="seo-speed-waterfall" viewBox="0 0 100 16" preserveAspectRatio="none" role="img" aria-label="The page’s request, phase by phase, to the load event">
        <rect className="seo-speed-waterfall-track" x="0" y="5" width="100" height="6" />
        {row.bars.map((bar) => (
          <rect key={bar.phase} className="seo-speed-phase" data-phase={bar.phase} data-testid="seo-speed-phase" x={bar.x} y="4" width={bar.width} height="8" />
        ))}
        {row.markers.map((mark) => (
          <rect key={mark.id} className="seo-speed-mark" data-mark={mark.id} x={Math.max(0, Math.min(99.6, mark.x - 0.2))} y="0" width="0.4" height="16" />
        ))}
      </svg>
      <ul className="seo-speed-phases">
        {nav.spans.map((span) => (
          <li key={span.phase} className="seo-speed-phase-item" data-phase={span.phase}>
            <span className="seo-speed-swatch" aria-hidden="true" />
            <span className="seo-speed-phase-label">{PHASE_LABELS[span.phase]}</span>
            <span className="seo-speed-num">{formatMs(span.end - span.start)}</span>
          </li>
        ))}
      </ul>
      <dl className="seo-speed-milestones">
        <div>
          <dt>TTFB</dt>
          <dd data-testid="seo-speed-ttfb">{formatMs(nav.ttfb)}</dd>
        </div>
        <div data-mark="dcl">
          <dt title="DOMContentLoaded">DOM ready</dt>
          <dd>{nav.domContentLoaded === null ? 'Not yet' : formatMs(nav.domContentLoaded)}</dd>
        </div>
        <div data-mark="load">
          <dt>Load</dt>
          <dd data-testid="seo-speed-load">{nav.load === null ? 'Not yet' : formatMs(nav.load)}</dd>
        </div>
      </dl>
      {nav.redirectCount > 0 ? <p className="seo-note">{formatCount(nav.redirectCount)} redirect{nav.redirectCount === 1 ? '' : 's'} before the page.</p> : null}
    </div>
  );
}

function ResourcesCard({ report, words, counted }: { readonly report: SpeedReport; readonly words: RequestWords; readonly counted: boolean }) {
  const max = Math.max(1, ...report.byType.map((b) => b.weight));
  const { requests } = report;
  return (
    <div className="speed-evidence" data-testid="seo-speed-resources">
      <dl className="seo-speed-totals" data-testid="seo-speed-requests" data-total={requests.total}>
        <div>
          <dt>Page weight</dt>
          <dd data-testid="seo-speed-weight" data-bytes={requests.weight}>
            {words.weight}
          </dd>
        </div>
        <div>
          <dt>Transferred</dt>
          <dd>{words.transfer}</dd>
        </div>
        <div>
          <dt>Decoded</dt>
          <dd>{words.decoded}</dd>
        </div>
      </dl>
      <ul className="seo-speed-types" data-testid="seo-speed-breakdown">
        {report.byType.map((type) => ({ type, own: rowWords(type, requests, counted) })).map(({ type, own }) => (
          <li key={type.type} className="seo-speed-type" data-testid="seo-speed-type" data-type={type.type} data-requests={type.requests} data-bytes={type.weight} data-empty={type.requests === 0}>
            <span className="seo-speed-type-label">{RESOURCE_TYPE_LABELS[type.type]}</span>
            <svg className="seo-speed-bar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true" focusable="false">
              <rect className="seo-speed-bar-track" x="0" y="0" width="100" height="6" />
              <rect className="seo-speed-bar-fill" data-type={type.type} x="0" y="0" width={barWidth(type.weight, max)} height="6" />
            </svg>
            <span className="seo-speed-num">{own.count}</span>
            <span className="seo-speed-num seo-speed-bytes">{own.weight}</span>
          </li>
        ))}
      </ul>
      {requests.unavailable > 0 ? (
        <p className="seo-note" data-testid="seo-speed-unavailable">
          {formatCount(requests.unavailable)} {requests.unavailable === 1 ? 'request has' : 'requests have'} no size: {SIZE_UNAVAILABLE_NOTE}
        </p>
      ) : null}
      {requests.cached > 0 ? <p className="seo-note">{formatCount(requests.cached)} came from the cache (counted at their encoded size).</p> : null}
      {requests.notItemised > 0 ? <p className="seo-note">{formatCount(requests.notItemised)} more requests are counted in the totals but not itemised.</p> : null}
      {speedNotes(report)
        .filter((note) => note.id !== 'wayland' && note.id !== 'soft-navigation')
        .map((note) => (
          <p key={note.id} className="seo-note" data-testid={`seo-speed-note-${note.id}`}>
            {note.text}
          </p>
        ))}
    </div>
  );
}

function LargeRow({ resource, flash }: { readonly resource: LargeResource; readonly flash: (message: string) => void }) {
  const openable = openableResource(resource.url, resource.urlCut);
  return (
    <li className="seo-speed-large" data-testid="seo-speed-large" data-type={resource.type} data-bytes={resource.weight}>
      <span className="seo-speed-large-main">
        <PageText value={resource.url} className="seo-mono seo-speed-large-url" />
        <span className="seo-speed-large-meta">
          <span className="seo-tag">{RESOURCE_TYPE_LABELS[resource.type]}</span>
          <span className="seo-speed-num">{sizeText(resource.weight, 1, 0)}</span>
          <span className="seo-speed-num">{formatMs(resource.duration)}</span>
          {resource.cached ? <span className="seo-speed-flag">cached</span> : null}
          {resource.thirdParty ? <span className="seo-speed-flag" data-party="third">3rd party</span> : null}
        </span>
      </span>
      <button
        type="button"
        className="tool seo-speed-open"
        data-testid="seo-speed-open"
        disabled={!openable}
        aria-label="Open in new tab"
        title={openable ? 'Open in new tab' : 'Only complete http and https addresses open in a tab'}
        onClick={() => void actions.openBackgroundTab(resource.url, { inherit: true }).then((id) => flash(id === null ? 'Could not open a tab' : 'Opened in a background tab'))}
      >
        <OpenTabIcon />
      </button>
    </li>
  );
}

function LargestCard({ report, counted, flash }: { readonly report: SpeedReport; readonly counted: boolean; readonly flash: (message: string) => void }) {
  const ids = rowIds(report.largest.map((resource) => [resource.url, JSON.stringify([resource.type, resource.weight, resource.duration, resource.cached])]));
  return (
    <div className="speed-evidence" data-testid="seo-speed-largest">
      {report.largest.length === 0 ? (
        <p className="seo-empty-line">{largestNone(report.requests, counted)}</p>
      ) : (
        <ol className="seo-speed-large-list">
          {report.largest.map((resource, index) => (
            <LargeRow key={ids[index]} resource={resource} flash={flash} />
          ))}
        </ol>
      )}
    </div>
  );
}

function ThirdPartyCard({ report, counted }: { readonly report: SpeedReport; readonly counted: boolean }) {
  const { thirdParty } = report;
  const share = thirdPartyShare(report, counted);
  return (
    <div className="speed-evidence" data-testid="seo-speed-third-party">
      <p className="seo-speed-share" data-testid="seo-speed-third-share">
        Third parties: <strong>{share.requests}</strong> {share.ofRequests}, {share.bytes === null ? 'bytes unknown' : <><strong>{share.bytes}</strong> {share.ofBytes}</>}
      </p>
      <ul className="seo-speed-hosts">
        {thirdParty.hosts.map((host) => ({ host, own: rowWords(host, report.requests, counted) })).map(({ host, own }) => (
          <li key={host.host} className="seo-speed-host" data-testid="seo-speed-host" data-third-party={host.thirdParty}>
            <PageText value={host.host || '(no host)'} className="seo-mono" />
            <span className="seo-speed-flag" data-party={host.thirdParty ? 'third' : 'first'}>
              {host.thirdParty ? '3rd party' : '1st party'}
            </span>
            <span className="seo-speed-num">{own.count}</span>
            <span className="seo-speed-num seo-speed-bytes">{own.weight}</span>
          </li>
        ))}
      </ul>
      {thirdParty.hostTotal > thirdParty.hosts.length ? <p className="seo-note">and {formatCount(thirdParty.hostTotal - thirdParty.hosts.length)} more hosts.</p> : null}
    </div>
  );
}

function DomCard({ report }: { readonly report: SpeedReport }) {
  return (
    <div className="speed-evidence" data-testid="seo-speed-dom">
      <dl className="seo-speed-totals">
        <div>
          <dt>Elements</dt>
          <dd data-testid="seo-speed-dom-elements">{formatCount(report.dom.elements)}</dd>
        </div>
        <div>
          <dt>Depth</dt>
          <dd>
            {formatCount(report.dom.depth)}
            {report.dom.depthComplete ? '' : '+'}
          </dd>
        </div>
      </dl>
    </div>
  );
}

/** The Speed panel; under a render profile (`render-profile.feature.md`) the lab-data caveat names it. */
export function Speed({ audit, tab, renderProfile = null }: { readonly audit: SeoAudit; readonly tab: TabState; readonly renderProfile?: AuditRenderProfile | null }) {
  const { state, resume, restart } = useSpeed(tab);
  const [message, flash] = useFlash();
  const live = shownSpeed(tab.url, state.response, audit);
  const [atAudit, setAtAudit] = useKept('speed-at-audit', false);
  const { report, source } = atAudit && audit.performance ? shownSpeed(tab.url, null, audit) : live;
  const read = auditCoverage({ ...audit, performance: report });
  const counted = read.inputs.requests.read === 'full';
  const words = report ? requestWords(report, counted) : null;
  // Resume goes when it is pressed, and what a poll no longer has goes with it.
  const panel = useRef<HTMLDivElement>(null);
  useFocusFallback(panel);
  const band = report?.verdict ?? null;
  const vitals = vitalsMeasured(report?.vitals ?? []);
  const metrics = (core: boolean) => (report?.vitals ?? []).filter((reading) => (CORE_WEB_VITALS as readonly string[]).includes(reading.metric) === core);
  return (
    <div ref={panel} className="seo-speed" data-testid="seo-speed" data-source={source ?? 'none'}>
      <section className="seo-section" data-testid="seo-speed-verdict" data-band={band ?? 'none'}>
        <div className="speed-lead">
          <StatusMark status={band ? BAND_MARK[band] : 'unchecked'} />
          <div className="speed-lead-title">
            <h3 className="speed-title" data-testid="seo-speed-verdict-label">
              {speedVerdict(report)}
            </h3>
            <span className="seo-badge">Lab data</span>
          </div>
          <button
            type="button"
            className="seo-toggle"
            data-testid="seo-speed-remeasure"
            title="Reload the page and measure it again"
            onClick={() => {
              void actions.reload();
              restart();
            }}
          >
            <ReloadIcon />
            <span>Re-measure</span>
          </button>
        </div>
        <p className="speed-note" data-testid="seo-speed-measured">
          {report ? `${vitals.measured} of ${vitals.total} vitals measured ${SINCE_LOAD_LABEL.toLowerCase()}` : 'LCP and CLS appear once the page has painted; INP once you interact with it.'}
        </p>
        <div className="speed-reading">
          <div className="seo-segmented sheet-segments" role="group" aria-label="Measurement">
            <button type="button" className="seo-segment" aria-pressed={source === 'live'} aria-disabled={live.source !== 'live' || undefined} onClick={() => live.source === 'live' && setAtAudit(false)}>
              {SPEED_SOURCE_LABELS.live}
            </button>
            <button type="button" className="seo-segment" aria-pressed={source === 'audit'} aria-disabled={!audit.performance || undefined} onClick={() => audit.performance && setAtAudit(true)}>
              {SPEED_SOURCE_LABELS.audit}
            </button>
          </div>
          {/* The live line speaks of the live reading: not while the audit's is on show beside one. */}
          {source === 'audit' && live.source === 'live' ? <span className="speed-note">Taken with the audit</span> : <LiveLine state={state} report={live.report} source={live.source} onResume={resume} />}
        </div>
        {report?.paintUnavailable ? (
          <p className="seo-speed-warning" data-testid="seo-speed-wayland">
            {WAYLAND_PAINT_NOTE}
          </p>
        ) : null}
        {report?.softNavigation ? (
          <p className="speed-note" data-testid="seo-speed-note-soft-navigation">
            {SOFT_NAVIGATION_NOTE}
          </p>
        ) : null}
      </section>

      <section className="seo-section" aria-label="Core Web Vitals">
        {report ? (
          <ul className="speed-metrics" data-testid="seo-speed-metrics">
            {metrics(true).map((reading) => (
              <Metric key={reading.metric} reading={reading} report={report} />
            ))}
          </ul>
        ) : null}
        <p className="speed-lab" data-testid="seo-speed-lab-note">
          <FlaskIcon />
          <span>{renderProfile ? profileLabDataNote(renderProfile.profile) : LAB_DATA_NOTE}</span>
        </p>
      </section>

      {report ? <Timeline report={report} /> : null}

      <SheetCard>
        <Issues findings={speedIssues(report, audit)} source={source} reading={read.areas.performance} />
        {report && words ? (
          <>
            <SheetSection title="Supporting metrics" answer={{ text: metrics(false).map((reading) => `${VITAL_LABELS[reading.metric].short} ${reading.value === null ? 'not measured' : formatVital(reading.metric, reading.value)}`).join(' · '), status: null }} inline testId="seo-speed-supporting">
              <ul className="speed-metrics">
                {metrics(false).map((reading) => (
                  <Metric key={reading.metric} reading={reading} report={report} />
                ))}
              </ul>
            </SheetSection>
            <SheetSection title="Navigation" answer={{ text: !report.navigation ? 'Not available' : report.navigation.load === null ? 'Not loaded yet' : `Loaded in ${formatMs(report.navigation.load)}`, status: null }} inline testId="seo-speed-navigation-row">
              <NavigationCard nav={report.navigation} />
            </SheetSection>
            <SheetSection title="Requests" answer={{ text: `${words.count} · ${words.weight}`, status: null }} inline testId="seo-speed-requests-row">
              <ResourcesCard report={report} counted={counted} words={words} />
            </SheetSection>
            <SheetSection title="Largest files" answer={{ text: words.largest, status: null }} inline testId="seo-speed-largest-row">
              <LargestCard report={report} counted={counted} flash={flash} />
            </SheetSection>
            <SheetSection title="Hosts" answer={{ text: words.hosts, status: null }} inline testId="seo-speed-hosts-row">
              <ThirdPartyCard report={report} counted={counted} />
            </SheetSection>
            <SheetSection title="DOM elements" answer={{ text: formatCount(report.dom.elements), status: null }} inline>
              <DomCard report={report} />
            </SheetSection>
          </>
        ) : null}
      </SheetCard>
      <p className="speed-note">{audit.performance ? 'Page health, the SEO Rail and CSV use the reading at audit time.' : 'No audit reading available for page health, the SEO Rail or CSV.'}</p>
      <div className="seo-panel-tools">
        <button
          type="button"
          className="seo-toggle"
          data-testid="seo-speed-copy-csv"
          aria-disabled={audit.performance === null || undefined}
          title="Copies the measurement taken with the audit, not the live one"
          onClick={() => {
            if (audit.performance === null) return;
            void actions.copySeoCsv(tab.id, auditRef(audit), 'speed').then((copied) => flash(exportStatus('speed', copied)));
          }}
        >
          <CopyIcon />
          <span>Copy audit measurement as CSV</span>
        </button>
      </div>
      <Flash message={message} testId="seo-speed-flash" />
    </div>
  );
}
