import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Finding, SeoAuditResponse } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import type { IssueSortKey } from '@app/specs/devtools.spec';
import type { SeoSeverity } from '@app/specs/seo-rules.spec';
import { SEO_PANELS, type SeoPanelId } from '@app/specs/seo-sidebar.spec';
import { issueCategoryLabel, panelForCategory, sortIssues } from '../../devtools-view';
import { ChevronIcon } from '../../icons';
import { railStatuses } from '../../overview-view';
import { formatCount } from '../../seo-view';
import { Chip, ChipGroup } from '../Chips';
import { Level, LEVEL_LABELS } from './Level';

// The Issues tab (spec `devtools.feature.md`, Issues): every finding of the audit the sidebar shows,
// in one table sortable by severity, rule and category, the selected one's evidence beside it with a
// button that opens the SEO sidebar on its panel.

const SEVERITIES = ['error', 'warning', 'info'] as const satisfies readonly SeoSeverity[];
const NO_FINDINGS: readonly Finding[] = [];

function Fact({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="devtools-header">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function IssuesPanel({
  tab,
  audit,
  onOpenPanel,
}: {
  readonly tab: Pick<TabState, 'id' | 'documentSeq'> | undefined;
  readonly audit: SeoAuditResponse | null;
  readonly onOpenPanel: (panel: SeoPanelId) => void;
}) {
  const [sort, setSort] = useState<{ readonly key: IssueSortKey; readonly ascending: boolean }>({ key: 'severity', ascending: true });
  const [severity, setSeverity] = useState<SeoSeverity | 'all'>('all');
  // The user's pick, of the document it was made in.
  const [picked, setPicked] = useState<{ readonly document: string; readonly ruleId: string } | null>(null);
  const document = `${tab?.id}:${tab?.documentSeq}`;
  const pick = (ruleId: string) => setPicked({ document, ruleId });
  const list = useRef<HTMLTableSectionElement>(null);
  const findings = audit?.status === 'ready' ? audit.audit.findings : NO_FINDINGS;
  const shown = useMemo(() => sortIssues(severity === 'all' ? findings : findings.filter((f) => f.severity === severity), sort.key, sort.ascending), [findings, severity, sort]);
  if (audit === null) return <p className="devtools-empty">Open a web page to see its issues.</p>;
  if (audit.status === 'pending') return <p className="devtools-empty">Auditing this page…</p>;
  if (audit.status !== 'ready') return <p className="devtools-empty">This page has no audit.</p>;
  if (findings.length === 0)
    return (
      <p className="devtools-empty" data-testid="devtools-issues-none">
        {railStatuses(audit).overview === 'pass' ? 'No issues: every check passed.' : 'No issues found. Some checks did not run, or not on the whole page.'}
      </p>
    );

  // The user's pick while it is listed, else the worst.
  const chosen = shown.find((f) => picked?.document === document && f.ruleId === picked.ruleId) ?? sortIssues(shown, 'severity', true)[0];
  const at = chosen ? shown.indexOf(chosen) : -1;
  /** Selects the issue at `index`; its row's button (in view), or `null` past an end. */
  const select = (index: number): HTMLElement | null => {
    const next = shown[index];
    if (!next) return null;
    pick(next.ruleId);
    const row = list.current?.rows[index];
    row?.scrollIntoView({ block: 'nearest' });
    return row?.querySelector('button') ?? null;
  };
  const onListKey = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    // From the row the focus is in, which Tab moves without selecting.
    const from = [...event.currentTarget.children].findIndex((row) => row.contains(event.target as Node));
    select(from + (event.key === 'ArrowDown' ? 1 : -1))?.focus();
  };
  const sortable = (key: IssueSortKey, label: string) => (
    <th scope="col" aria-sort={sort.key === key ? (sort.ascending ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        className="devtools-sort"
        data-testid="devtools-issue-sort"
        data-key={key}
        onClick={() => setSort((was) => ({ key, ascending: was.key === key ? !was.ascending : true }))}
      >
        {label}
        {sort.key === key ? (sort.ascending ? ' ▲' : ' ▼') : ''}
      </button>
    </th>
  );
  const panel = chosen ? panelForCategory(chosen.category) : null;

  return (
    <div className="devtools-issues" data-testid="devtools-issues">
      <div className="devtools-toolbar">
        <ChipGroup label="Severity">
          {(['all', ...SEVERITIES] as const).map((s) => (
            <Chip
              key={s}
              data-testid="devtools-issue-severity"
              data-severity={s}
              pressed={s === severity}
              count={formatCount(s === 'all' ? findings.length : findings.filter((f) => f.severity === s).length)}
              onClick={() => setSeverity(s)}
            >
              {s === 'all' ? 'All' : LEVEL_LABELS[s]}
            </Chip>
          ))}
        </ChipGroup>
      </div>
      <div className="devtools-split">
        <div className="devtools-table-wrap">
          <table
            className="devtools-table devtools-issue-table"
            onFocus={({ target }) => {
              // A sliver of the next column can already be visible. Reveal
              // the whole keyboard target without moving it on pointer down.
              if (target.matches(':focus-visible')) target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
            }}
          >
            <thead>
              <tr>
                {sortable('severity', 'Severity')}
                <th scope="col">Issue</th>
                {sortable('category', 'Category')}
                {sortable('rule', 'Rule')}
              </tr>
            </thead>
            <tbody ref={list} onKeyDown={onListKey}>
              {shown.map((finding) => (
                <tr
                  key={finding.ruleId}
                  className={finding === chosen ? 'devtools-row devtools-row-selected' : 'devtools-row'}
                  data-testid="devtools-issue"
                  data-rule={finding.ruleId}
                  data-severity={finding.severity}
                  data-panel={panelForCategory(finding.category)}
                  onClick={() => pick(finding.ruleId)}
                >
                  <td>
                    <Level level={finding.severity} />
                  </td>
                  <td title={finding.title}>
                    {/* The row's click (bubbled) selects it. */}
                    <button type="button" className="devtools-row-button" data-testid="devtools-issue-select" aria-current={finding === chosen ? 'true' : undefined}>
                      {finding.title}
                    </button>
                  </td>
                  <td>{issueCategoryLabel(finding.category)}</td>
                  <td title={finding.ruleId}>
                    <code>{finding.ruleId}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length === 0 ? <p className="devtools-empty">No issues of this severity.</p> : null}
        </div>
        {chosen && panel ? (
          <section className="devtools-details" data-testid="devtools-issue-details" aria-label="Issue details">
            <div className="devtools-details-head">
              <span className="devtools-tag" data-tone={chosen.severity}>
                {LEVEL_LABELS[chosen.severity]}
              </span>
              <span className="devtools-position" data-testid="devtools-issue-position">
                {at + 1} of {shown.length}
              </span>
              <button type="button" className="tool devtools-step devtools-step-previous" data-testid="devtools-issue-previous" aria-label="Previous issue" aria-disabled={at === 0 ? 'true' : undefined} onClick={() => select(at - 1)}>
                <ChevronIcon />
              </button>
              <button type="button" className="tool devtools-step" data-testid="devtools-issue-next" aria-label="Next issue" aria-disabled={at === shown.length - 1 ? 'true' : undefined} onClick={() => select(at + 1)}>
                <ChevronIcon />
              </button>
            </div>
            <h3 className="devtools-details-title" aria-live="polite">
              {chosen.title}
            </h3>
            <dl className="devtools-header-list">
              {chosen.details.facts.map((fact, i) => (
                <Fact key={`${fact.label}-${i}`} label={fact.label}>
                  <bdi className="devtools-mono">{fact.value}</bdi>
                </Fact>
              ))}
              {chosen.details.count !== undefined ? <Fact label="Found">{chosen.details.count}</Fact> : null}
              <Fact label="Category">{issueCategoryLabel(chosen.category)}</Fact>
              <Fact label="Rule">
                <code>{chosen.ruleId}</code>
              </Fact>
            </dl>
            <button type="button" className="devtools-button" data-testid="devtools-issue-open" onClick={() => onOpenPanel(panel)}>
              Open the {SEO_PANELS.find((p) => p.id === panel)?.label ?? panel} panel
            </button>
          </section>
        ) : null}
      </div>
    </div>
  );
}
