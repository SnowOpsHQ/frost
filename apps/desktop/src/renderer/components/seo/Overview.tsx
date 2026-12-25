import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { auditCoverage, missingAltSource, type Finding, type SeoAudit } from '@app/seo-core';
import { AI_READINESS_COPY } from '@app/specs/ai-readiness.spec';
import { findingsToFix } from '@app/specs/audit-summary.spec';
import type { TabState } from '@app/specs/browser.spec';
import { PAGE_TYPE_COPY } from '@app/specs/page-type.spec';
import { NOT_INDEXABLE_LABEL, SCORE_BANDS, SEO_CATEGORY_LABELS, type SeoCategory } from '@app/specs/seo-rules.spec';
import { SEO_PANELS, type SeoPanelId } from '@app/specs/seo-sidebar.spec';
import type { A11yView } from '../../compliance-view';
import { aiTileView } from '../../ai-readiness-view';
import { checkAreas, checkLegend, type CheckArea } from '../../overview-view';
import { usePageIntent } from '../../hooks/usePageIntent';
import { useProbes } from '../../hooks/useSerp';
import { panelForCategory } from '../../devtools-view';
import { actions } from '../../ipc';
import { CheckCircleIcon, ChevronIcon, CopyIcon } from '../../icons';
import { StatusMark } from '../StatusMark';
import { intentNote, pageTypeView } from '../../page-type-view';
import { intentChip } from '../../serp-view';
import { formatCount } from '../../seo-view';
import { sourceName, auditRef, HighlightToggle, useFlash } from './actions';
import { AiChecksCard } from './AiChecksCard';
import { PageText, Section, SEVERITY_LABEL, SeverityGlyph } from './parts';
import { ResultStrip } from './ResultStrip';
import { KeptDetails, useKept } from './SheetSection';

// Overview (spec `seo-sidebar.feature.md`, Sidebar): the health score with its band, the check areas
// as one strip (`overview-view.ts`), and the ranked issues, the first one open, each expandable to how
// to fix it, why it matters and the offending values. Phase 9 Task 8 adds the AI-readiness row
// (`ai-readiness.feature.md`: the score of the Visibility panel's section, and a button that opens it) and the "Page" card
// (`page-type.feature.md`: the page type worked out on this device, and the target query's intent).
// Task 11 adds the "AI judgment" card under it (`ai-checks.feature.md`, UI; one line while AI checks are off).

function plural(n: number, [one, many]: [string, string]): string {
  return `${formatCount(n)} ${n === 1 ? one : many}`;
}

/** A search-result style preview, drawn by frost from the page's title, URL and description (text only). */
function SearchPreview({ audit }: { readonly audit: SeoAudit }) {
  const { page } = audit;
  const { title: titleRead, description: descriptionRead } = auditCoverage(audit).inputs;
  let crumbs = page.url;
  try {
    const url = new URL(page.url);
    crumbs = [url.host, ...url.pathname.split('/').filter((part) => part !== '')].join(' › ');
  } catch {
    // Shown as is.
  }
  const title = page.title?.text || (titleRead.read === 'none' ? '(title not read)' : '(no title)');
  return (
    <section className="seo-section seo-preview" data-testid="seo-preview" aria-label="Search result preview">
      <header className="seo-section-head">
        <h3 className="seo-section-title">Search preview</h3>
      </header>
      <PageText value={crumbs} className="seo-preview-url" />
      <PageText value={title} className="seo-preview-title" />
      {page.description?.text ? (
        <PageText value={page.description.text} className="seo-preview-description" lines={2} />
      ) : (
        <span className="seo-preview-description seo-missing">
          {descriptionRead.read === 'none' ? 'Meta description not read.' : 'No meta description: search engines will pick text from the page.'}
        </span>
      )}
    </section>
  );
}

/** Every check area with its worst result; the summary's strip jumps to its rows. */
function CheckList({ areas, onBack }: { readonly areas: readonly CheckArea[]; readonly onBack: () => void }) {
  return (
    <section
      className="seo-section"
      aria-label="Checks by category"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        onBack();
      }}
    >
      <header className="seo-section-head">
        <h3 className="seo-section-title">Checks</h3>
      </header>
      <ul className="seo-categories" data-testid="seo-categories">
        {areas.map((area) => (
          <li key={area.id} className="seo-category" tabIndex={-1} data-status={area.status} data-category={area.id} data-count={area.count}>
            <StatusMark status={area.status} />
            <span className="seo-category-name">{area.name}</span>
            {area.status === 'pass' ? (
              <span className="visually-hidden">passed</span>
            ) : (
              <span className="seo-category-state">{[area.notRun, area.count > 0 ? plural(area.count, ['issue', 'issues']) : null].filter(Boolean).join(' · ')}</span>
            )}
          </li>
        ))}
      </ul>
      <button type="button" className="seo-link-button" onClick={onBack}>
        Back to score
      </button>
    </section>
  );
}

/** One ranked issue: its heading row toggles the details. */
export function Issue({
  finding,
  showSeverity,
  selected,
  onToggle,
  children,
}: {
  readonly showSeverity?: boolean;
  readonly finding: Finding;
  readonly selected?: boolean;
  readonly onToggle?: () => void;
  readonly children?: ReactNode;
}) {
  const [expanded, setExpanded] = useKept(`issue:${finding.ruleId}`, false);
  const open = selected ?? expanded;
  const detailsId = `seo-issue-${finding.ruleId}`;
  const lead = finding.details.facts[0];
  return (
    <li className="seo-issue" data-testid="seo-issue" data-rule-id={finding.ruleId} data-severity={finding.severity} data-open={open}>
      <button type="button" className="seo-issue-head" data-testid="seo-issue-toggle" aria-expanded={open} aria-controls={detailsId} onClick={onToggle ?? (() => setExpanded(!open))}>
        {!showSeverity && <span className="visually-hidden">{SEVERITY_LABEL[finding.severity][0]} · </span>}
        <SeverityGlyph severity={finding.severity} />
        <span className="seo-issue-text">
          <span className="seo-issue-title">{finding.title}</span>
          <span className="seo-issue-meta">
            {showSeverity ? SEVERITY_LABEL[finding.severity][0] : SEO_CATEGORY_LABELS[finding.category]}
            {lead ? (
              <>
                {' · '}
                <PageText value={lead.value} className="seo-issue-lead" />
              </>
            ) : null}
          </span>
        </span>
        <ChevronIcon className="seo-chevron" />
      </button>
      {open ? (
        <div className="seo-issue-body" id={detailsId} data-testid="seo-issue-details">
          {children ?? (
            <>
              <Evidence finding={finding} />
              <p className="seo-issue-label">How to fix</p>
              <p className="seo-issue-copy" data-testid="seo-issue-fix">{finding.fix}</p>
            </>
          )}
        </div>
      ) : null}
    </li>
  );
}

/** Why a finding matters, its facts and its samples. */
export function Evidence({ finding }: { readonly finding: Finding }) {
  return (
    <>
      <p className="seo-issue-label">Why it matters</p>
      <p className="seo-issue-copy" data-testid="seo-issue-why">
        {finding.why}
      </p>
      {finding.details.facts.length > 0 ? (
        <dl className="seo-facts" data-testid="seo-issue-facts">
          {finding.details.facts.map((fact) => (
            <div className="seo-fact" key={fact.label}>
              <dt>{fact.label}</dt>
              <dd>
                <PageText value={fact.value} lines={2} />
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {finding.details.samples.length > 0 ? (
        <ul className="seo-samples" data-testid="seo-issue-samples" aria-label="Examples">
          {finding.details.samples.map((sample, index) => (
            <li key={index}>
              <PageText value={sample} className="seo-mono" />
            </li>
          ))}
          {finding.details.count !== undefined && finding.details.count > finding.details.samples.length ? (
            <li className="seo-samples-more">and {formatCount(finding.details.count - finding.details.samples.length)} more</li>
          ) : null}
        </ul>
      ) : null}
    </>
  );
}

export interface FindingPosition {
  readonly ruleId: Finding['ruleId'];
  readonly all: boolean;
  readonly scroll: number;
  readonly details: boolean;
}

function FindingActions({ finding, audit, tab, asked, onReveal, onInspect }: {
  readonly finding: Finding;
  readonly audit: SeoAudit;
  readonly tab: TabState;
  /** The reader opened it (the first finding starts open, which outlines nothing). */
  readonly asked: boolean;
  /** Outlines the image on the page and brings it into view. */
  readonly onReveal: () => void;
  readonly onInspect: (panel: SeoPanelId) => void;
}) {
  const [message, flash] = useFlash();
  const panel = panelForCategory(finding.category);
  const src = finding.ruleId === 'images-missing-alt' ? missingAltSource(audit.page) : null;
  const [lost, setLost] = useState(false);
  useEffect(() => {
    // Do not flash a stale-target message during the initial round trip to the isolated world.
    if (!src || !asked || tab.highlight !== 'off') {
      setLost(false);
      return;
    }
    const timer = window.setTimeout(() => setLost(true), 300);
    return () => window.clearTimeout(timer);
  }, [src, asked, tab.highlight]);
  const label = SEO_PANELS.find(item => item.id === panel)!.label;
  return (
    <>
      {src && (
        <div className="finding-source">
          <PageText value={sourceName(src)} className="seo-mono" testId="finding-source" />
          <button
            type="button"
            className="seo-toggle"
            aria-label="Copy image URL"
            title="Copy image URL"
            onClick={() => void actions.copyUrl(tab.id, auditRef(audit), src).then((ok) => flash(ok ? 'URL copied' : 'Nothing to copy'))}
          >
            <CopyIcon /> Copy URL
          </button>
          <span role="status">{message}</span>
        </div>
      )}
      <p className="seo-issue-copy" data-testid="seo-issue-fix">{finding.fix}</p>
      <div className="finding-actions">
        <button type="button" className={panel === 'images' ? 'panel-button panel-button-primary' : 'panel-button'} onClick={() => onInspect(panel)}>
          {panel === 'images' ? (finding.details.count === 1 ? 'Inspect image' : 'Inspect images') : `Open in ${label}`}
        </button>
        {/* One button, so the reader's focus stays on it when the image turns out to be gone. */}
        {src && (
          <button type="button" className="seo-link-button" onClick={lost ? () => void actions.rerunAudit(tab.id) : onReveal}>
            {lost ? 'Check the page again' : 'Show on page'}
          </button>
        )}
        <KeptDetails id={`evidence:${finding.ruleId}`} className="finding-evidence">
          <summary>Why and evidence</summary>
          <Evidence finding={finding} />
        </KeptDetails>
      </div>
    </>
  );
}

/** The AI-readiness score in one row: its checks as marks, and the way to the Visibility panel. */
function AiReadinessTile({ audit, tab, onOpenPanel }: { readonly audit: SeoAudit; readonly tab: TabState; readonly onOpenPanel: (panel: SeoPanelId) => void }) {
  const tile = aiTileView(audit, useProbes(tab));
  return (
    <section className="overview-ai" data-testid="ai-readiness-tile" aria-label={AI_READINESS_COPY.tileTitle}>
      <div className="overview-ai-text">
        <h3 className="sheet-section-title">{AI_READINESS_COPY.tileTitle}</h3>
        <span title={tile.hint ?? undefined}>
          {tile.score === null ? null : (
            <>
              <strong data-testid="ai-readiness-score">{tile.value}</strong>{' '}
            </>
          )}
          <span data-testid="ai-readiness-basis">{tile.basis}</span>
        </span>
      </div>
      <ResultStrip label="AI readiness checks" marks={tile.marks} />
      <button type="button" className="panel-button" data-testid="ai-readiness-open" onClick={() => onOpenPanel('visibility')}>
        <span>
          Open<span className="visually-hidden"> AI readiness</span>
        </span>
      </button>
    </section>
  );
}

/** The summary: the score and band, the check areas as one strip with its legend, and AI readiness. */
function Hero({ audit, areas, tab, onPick, onOpenPanel }: { readonly audit: SeoAudit; readonly areas: readonly CheckArea[]; readonly tab: TabState; readonly onPick: (category?: SeoCategory) => void; readonly onOpenPanel: (panel: SeoPanelId) => void }) {
  const band = SCORE_BANDS.find((b) => b.id === audit.band)!;
  return (
    <section className="overview-hero" aria-label="Health">
      <div className="overview-score">
        <span className="overview-score-value" data-testid="seo-score" data-band={audit.band}>
          {audit.score}
        </span>
        <div className="overview-score-text">
          <span className="seo-band" data-band={audit.band} data-testid="seo-band" data-indexable={audit.indexable}>
            {audit.indexable ? band.label : NOT_INDEXABLE_LABEL}
          </span>
          <span>Health score, {plural(audit.passed, ['check', 'checks'])} passed</span>
        </div>
      </div>
      <button type="button" className="overview-strip-label" title="Go to all checks" onClick={() => onPick()}>
        {areas.length} check areas by worst result
        <ChevronIcon />
      </button>
      <ResultStrip label="Check areas" marks={areas} onPick={onPick} testId="seo-check-strip" />
      <ul className="overview-legend" data-testid="seo-check-legend">
        {checkLegend(areas).map(({ status, text }) => (
          <li key={status}>
            <span className="result-mark" data-status={status} aria-hidden="true" />
            {text}
          </li>
        ))}
      </ul>
      <AiReadinessTile audit={audit} tab={tab} onOpenPanel={onOpenPanel} />
    </section>
  );
}

/** The target query's intent, classified on this device only when one is set and intent is ready. */
function PageIntentRow({ url, notesGeneration }: { readonly url: string; readonly notesGeneration?: number }) {
  const { target, intentState, answer } = usePageIntent(url, notesGeneration);
  const chip = intentChip(answer);
  const note = intentNote(target, intentState);
  if (target === null) return null;
  return (
    <div className="page-intent" data-testid="page-intent" data-state={chip.kind === 'ready' ? 'ready' : (intentState ?? 'unknown')}>
      <span className="seo-eyebrow">{PAGE_TYPE_COPY.intentLabel}</span>
      {chip.kind === 'ready' ? (
        <p className="page-intent-row serp-intent">
          <span className="serp-intent-chip" data-testid="page-intent-label" title={chip.definition}>
            {chip.label}
          </span>
          <span className="serp-intent-confidence">
            <span className="visually-hidden">Confidence </span>
            {chip.confidence}
          </span>
          <PageText value={target} className="serp-intent-query" />
        </p>
      ) : note ? (
        <p className="seo-note">{note}</p>
      ) : null}
    </div>
  );
}

/** The "Page" card: what kind of page this is, how sure frost is, and the signals that decided. */
function PageCard({ audit, notesGeneration }: { readonly audit: SeoAudit; readonly notesGeneration?: number }) {
  const view = pageTypeView(audit.pageType);
  return (
    <Section title={PAGE_TYPE_COPY.title} testId="page-card">
      <div className="page-type-head">
        <span className="page-type-label" data-testid="page-type" data-type={audit.pageType.type}>
          {view.label}
        </span>
        <span className="page-type-confidence" data-testid="page-type-confidence" data-confidence={view.confidence}>
          {view.confidenceLabel}
        </span>
      </div>
      {view.note ? (
        <p className="seo-note" data-testid="page-type-note">
          {view.note}
        </p>
      ) : null}
      {view.signals.length > 0 ? (
        <ul className="page-type-signals" aria-label={PAGE_TYPE_COPY.signalsLabel}>
          {view.signals.map((signal) => (
            <li key={signal.signal} className="page-type-signal" data-testid="page-type-signal" data-signal={signal.signal} data-agrees={signal.agrees}>
              <span className="page-type-signal-label">{signal.label}</span>
              <span className="page-type-signal-type">{signal.type}</span>
              <span className="seo-mono">{signal.evidence}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="seo-note">{PAGE_TYPE_COPY.note}</p>
      <PageIntentRow url={audit.url} notesGeneration={notesGeneration} />
    </Section>
  );
}

export function Overview({
  audit,
  tab,
  onOpenPanel,
  visible = true,
  restore,
  accessibility = { kind: 'idle' },
  notesGeneration,
}: {
  readonly audit: SeoAudit;
  readonly tab: TabState;
  /** Opens another panel of the sidebar (the AI-readiness tile opens Visibility). */
  readonly onOpenPanel: (panel: SeoPanelId, from?: FindingPosition) => void;
  readonly visible?: boolean;
  readonly accessibility?: A11yView;
  readonly restore?: FindingPosition;
  /** Main's content notes generation (`BrowserState.contentNotesGeneration`), for the target query. */
  readonly notesGeneration?: number;
}) {
  const [all, setAll] = useKept('overview-notices', false, restore?.all);
  const shown = audit.findings.filter((f) => f.severity !== 'info');
  const notices = audit.findings.filter((f) => f.severity === 'info');
  // The reader's: `undefined` until they open or close one (`null`: closed). Until then the worst finding is
  // open, also a first one that comes late (robots.txt answers after the page), and it stays the open one when
  // a worse one follows. Until the reader acts on a finding, none of it touches the page.
  const [picked, setSelected] = useKept<Finding['ruleId'] | null | undefined>('overview-finding', undefined, restore?.ruleId);
  const worst = shown[0]?.ruleId ?? null;
  const [first, setFirst] = useState(worst);
  if (first === null && worst !== null) setFirst(worst);
  const reported = (id: Finding['ruleId'] | null | undefined) => audit.findings.some((f) => f.ruleId === id);
  // One that is no longer reported hands over to the worst there is.
  const selected = picked === null || (picked !== undefined && reported(picked)) ? picked : picked === undefined && reported(first) ? first : worst;
  const [asked, setAsked] = useState(restore !== undefined);
  const root = useRef<HTMLDivElement>(null);
  // A return is local to this audit. Browser Back and the page's reading position are untouched.
  useLayoutEffect(() => {
    const body = root.current?.closest('.seo-body');
    if (!restore || !body) return;
    const row = root.current?.querySelector('[data-open="true"]');
    const details = row?.querySelector('details');
    if (details) details.open = restore.details;
    body.scrollTop = restore.scroll;
    row?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }, [restore]);
  // A selection may be restored after inspecting a row or lending the width to the Agent Panel.
  // Check the live element again without scrolling it. Leave other highlight modes alone.
  const target = visible && asked && selected === 'images-missing-alt' ? missingAltSource(audit.page) : null;
  const activeMode = useRef(tab.highlight);
  activeMode.current = tab.highlight;
  // "Show on page" on the finding that started open asks for both at once: the outline and its view.
  const outline = useRef<'missing-alt' | 'reveal-missing-alt'>('missing-alt');
  const reveal = () => {
    if (asked) return void actions.setHighlight(tab.id, 'reveal-missing-alt');
    outline.current = 'reveal-missing-alt';
    setAsked(true);
  };
  useEffect(() => {
    if (!target) return;
    void actions.setHighlight(tab.id, outline.current);
    outline.current = 'missing-alt';
    return () => {
      const mode = activeMode.current;
      if (mode === 'missing-alt' || mode === 'reveal-missing-alt' || mode === 'off') void actions.setHighlight(tab.id, 'off');
    };
  }, [target, tab.id]);
  const areas = checkAreas(audit, accessibility);
  const imageHeading = audit.page.headings.find((heading) => heading.level === 1 && heading.imageOnly);
  const blocking = findingsToFix(audit.counts);
  const fromMark = useRef<SeoCategory | undefined>(undefined);
  const jumpTo = (category?: SeoCategory) => {
    const row = root.current?.querySelector<HTMLElement>(category ? `.seo-category[data-category="${category}"]` : '.seo-category');
    if (!row) return;
    fromMark.current = category;
    if (category) row.scrollIntoView({ block: 'center' });
    else row.closest('section')?.scrollIntoView({ block: 'start' });
    row.focus({ preventScroll: true });
  };
  const backToScore = () => {
    const origin = fromMark.current ? `.result-pick[data-id="${fromMark.current}"]` : '.overview-strip-label';
    root.current?.querySelector<HTMLButtonElement>(origin)?.focus({ preventScroll: true });
    const body = root.current?.closest('.seo-body');
    if (body) body.scrollTop = 0;
  };
  const renderIssues = (rows: readonly Finding[]) => (
    <ol className="seo-issue-list">
      {rows.map((finding) => (
        <Issue key={finding.ruleId} finding={finding} selected={selected === finding.ruleId} onToggle={() => {
            setAsked(true);
            setSelected(selected === finding.ruleId ? null : finding.ruleId);
          }}
        >
          <FindingActions
            finding={finding}
            audit={audit}
            tab={tab}
            asked={asked}
            onReveal={reveal}
            onInspect={(panel) => {
              onOpenPanel(panel, {
                ruleId: finding.ruleId,
                all,
                scroll: root.current?.closest('.seo-body')?.scrollTop ?? 0,
                details: !!root.current?.querySelector('details[open]'),
              });
            }}
          />
        </Issue>
      ))}
    </ol>
  );
  return (
    <div ref={root} className="seo-overview" data-testid="seo-overview">
      {audit.page.partial ? (
        <p className="seo-partial" data-testid="seo-partial">
          This page is very large: frost read part of it before its time limit, so some lists are incomplete.
        </p>
      ) : null}
      <Hero audit={audit} areas={areas} tab={tab} onPick={jumpTo} onOpenPanel={onOpenPanel} />
      <section className="seo-issues" aria-label="Findings">
        <header className="seo-priorities">
          <strong>{formatCount(blocking)} to fix</strong>
          {(['error', 'warning'] as const).map((severity) => (
            <span key={severity} data-testid={`seo-count-${severity}`} data-count={audit.counts[severity]}>
              {plural(audit.counts[severity], SEVERITY_LABEL[severity])}
            </span>
          ))}
          {/* Links, headings and lazy images outlined on the page at once (Phase 11, `all`). */}
          <HighlightToggle
            tab={tab}
            mode="all"
            label={
              <>
                Highlight<span className="visually-hidden"> everything</span>
              </>
            }
            testId="seo-highlight-all"
          />
        </header>
        {audit.indexable ? null : (
          <span className="seo-score-summary seo-not-indexable" data-testid="seo-not-indexable">
            <PageText value={NOT_INDEXABLE_LABEL + ' · ' + audit.indexability.reasons.join(' · ')} lines={2} />
          </span>
        )}
        {imageHeading && (
          <p className="seo-note" data-testid="seo-image-heading">
            {imageHeading.text ? <>H1 uses image alt text · <bdi>{imageHeading.text}</bdi></> : 'H1 contains an image without usable alt text.'}
          </p>
        )}
        {blocking === 0 ? (
          <div className="seo-all-clear" data-testid="seo-all-clear">
            <CheckCircleIcon />
            <span>{areas.every((area) => area.status === 'pass') ? 'Every on-page check passed.' : 'No errors or warnings.'}</span>
          </div>
        ) : (
          renderIssues(shown)
        )}
        {notices.length > 0 && (
          <>
            <button
              type="button"
              className="seo-link-button notice-toggle"
              data-testid="seo-show-all"
              aria-expanded={all}
              onClick={() => {
                if (all && notices.some((f) => f.ruleId === selected)) setSelected(null);
                setAll(!all);
              }}
            >
              <span data-testid="seo-count-info" data-count={notices.length}>
                {all ? 'Hide' : 'Show'} {plural(notices.length, SEVERITY_LABEL.info)}
              </span>
              <ChevronIcon />
            </button>
            {all && renderIssues(notices)}
          </>
        )}
      </section>
      <PageCard audit={audit} notesGeneration={notesGeneration} />
      <AiChecksCard audit={audit} tab={tab} />
      <SearchPreview audit={audit} />
      <CheckList areas={areas} onBack={backToScore} />
    </div>
  );
}
