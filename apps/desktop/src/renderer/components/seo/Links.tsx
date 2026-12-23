import { memo, useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { filterLinks, linkCounts, relFlags, type LinkFilter, type PageLink, type SeoAudit } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { LINK_REL_FILTERS, LINK_REL_FLAGS, LINK_TYPE_FILTERS, type LinkRelFilter, type LinkTypeFilter } from '@app/specs/seo-sidebar.spec';
import { CopyIcon, SearchIcon } from '../../icons';
import { actions } from '../../ipc';
import { formatCount, linkQuery } from '../../seo-view';
import { auditRef, Flash, HighlightToggle, IssueList, UrlActions, useFlash } from './actions';
import { PageText } from './parts';
// Phase 2.5 Task 7 (`seo-checks.feature.md`): the link check, its row status and "Broken only".
import type { LinkCheckResult } from '@app/specs/seo-checks.spec';
import { CHECKS_RULE_SPECS, IDLE_LINK_RUN } from '@app/specs/seo-checks.spec';
import { checksFor, linkResultIndex } from '../../checks-view';
import { useChecks } from '../../hooks/useChecks';
import { LinkChecks, LinkStatusChip } from './LinkChecks';
import { KeptDetails, useKept } from './SheetSection';

// Links (acceptance `seo-panels.feature.md`, Links): the page's links (the snapshot's first
// `maxLinks`) with their type, rel flags and target; filters by type and rel and a text search;
// Copy as CSV (main formats the rows shown, "Broken only" included, and writes its own clipboard); the highlight toggle.
// Every href is text: a row opens its actions (open in a background tab through main, copy).

const DESTINATION_RULES: ReadonlySet<string> = new Set(CHECKS_RULE_SPECS.filter((rule) => rule.category === 'links').map((rule) => rule.id));
const TYPE_LABELS: Readonly<Record<LinkTypeFilter, string>> = { all: 'All', internal: 'Internal', external: 'External', other: 'Other' };
const REL_LABELS: Readonly<Record<LinkRelFilter, string>> = { all: 'Any rel', nofollow: 'nofollow', sponsored: 'sponsored', ugc: 'ugc', followed: 'Followed (none of them)' };
const KIND_TAG: Readonly<Record<PageLink['kind'], string>> = { internal: 'int', external: 'ext', other: 'other' };

type SetExpanded = (expanded: boolean) => void;

const LinkRow = memo(function LinkRow({
  link,
  audit,
  onToggle,
  tabId,
  flash,
  result,
  checking,
  place,
  onOpened,
}: {
  /** Its place in the page's list, whatever the filters leave of it. */
  readonly place: number;
  readonly onOpened: (row: SetExpanded) => void;
  readonly result: LinkCheckResult | undefined;
  readonly checking: boolean;
  readonly link: PageLink;
  readonly audit: SeoAudit;
  readonly onToggle: (row: SetExpanded | null) => void;
  readonly tabId: number;
  readonly flash: (message: string) => void;
}) {
  const [open, setOpen] = useKept(`link:${place}:${link.href}`, false);
  // Open from before the panel was away: the row that closes when another opens.
  const wasOpen = useRef(open);
  useLayoutEffect(() => {
    if (wasOpen.current) onOpened(setOpen);
  }, [onOpened, setOpen]);
  const flags = relFlags(link);
  const labels = LINK_REL_FLAGS.filter((flag) => flags[flag]);
  return (
    <li className="seo-table-row" data-testid="seo-link-row" data-kind={link.kind} data-rel={labels.join(' ')} data-open={open} data-status={result?.kind ?? ''}>
      <button type="button" className="seo-table-main" aria-expanded={open} onClick={() => onToggle(open ? null : setOpen)}>
        <span className="seo-table-line">
          <span className="seo-kind" data-kind={link.kind}>
            {KIND_TAG[link.kind]}
          </span>
          {link.text === '' ? <span className="seo-missing seo-table-title">No anchor text</span> : <PageText value={link.text} className="seo-table-title" testId="seo-link-text" />}
          {labels.map((flag) => (
            <span key={flag} className="seo-flag" data-flag={flag}>
              {flag}
            </span>
          ))}
          {link.target !== null && link.target !== '' ? <PageText value={`target ${link.target}`} className="seo-flag seo-flag-plain" /> : null}
          <LinkStatusChip result={result} pending={checking} />
        </span>
        {link.href === '' ? <span className="seo-missing seo-table-sub">No usable URL</span> : <PageText value={link.href} className="seo-table-sub seo-mono" testId="seo-link-href" />}
      </button>
      {open ? <UrlActions tabId={tabId} audit={audit} url={link.href} flash={flash} /> : null}
    </li>
  );
});

/** `audited`: `audit` is of the document `tab` shows (`readsShownDocument`). */
export function Links({ audit, audited, tab }: { readonly audit: SeoAudit; readonly audited: boolean; readonly tab: TabState }) {
  const [type, setType] = useKept<LinkTypeFilter>('links-type', 'all');
  const [rel, setRel] = useKept<LinkRelFilter>('links-rel', 'all');
  const [query, setQuery] = useKept('links-search', '');
  // Expanding a row should not rebuild the entire table or parse every URL again.
  const expanded = useRef<SetExpanded | null>(null);
  const setOpenRow = useCallback((next: SetExpanded | null) => {
    expanded.current?.(false);
    expanded.current = next;
    next?.(true);
  }, []);
  const opened = useCallback((row: SetExpanded) => {
    expanded.current = row;
  }, []);
  const [message, flash] = useFlash();
  const page = audit.page;
  const list = page.linkList;
  const filter: LinkFilter = { type, rel, query: linkQuery(query) };
  const counts = useMemo(() => linkCounts(list), [list]);
  const rows = useMemo(() => filterLinks(list, filter), [list, type, rel, filter.query]);
  const places = useMemo(() => new Map(list.map((link, place) => [link, place])), [list]);
  const capped = page.links.total > list.length;
  const findings = audit.findings.filter((finding) => finding.category === 'links');
  const markup = findings.filter((finding) => !DESTINATION_RULES.has(finding.ruleId));
  const destinations = findings.filter((finding) => DESTINATION_RULES.has(finding.ruleId));
  const linkRun = checksFor(useChecks(tab.id), tab.id)?.links ?? IDLE_LINK_RUN;
  const resultOf = useMemo(() => linkResultIndex(linkRun), [linkRun]);
  const [brokenChosen, setBrokenOnly] = useKept('links-broken', false);
  // Its button is there only once destinations were checked, and a new audit takes the results away.
  const brokenOnly = brokenChosen && linkRun.status !== 'idle';
  const shown = brokenOnly ? rows.filter((link) => resultOf(link)?.kind === 'broken') : rows;
  return (
    <div className="seo-links" data-testid="seo-links">
      <section className="seo-section" data-testid="seo-links-section">
        <header className="seo-section-head">
          <h3 className="seo-section-title">Link markup</h3>
          <span className="seo-note">{linkRun.status === 'idle' ? 'Destinations unchecked' : `${linkRun.settled} of ${linkRun.total} checked`}</span>
        </header>
        {markup.length ? <IssueList findings={markup} /> : <p className="seo-note">No markup issues found.</p>}
        {capped ? (
          <p className="seo-note" data-testid="seo-links-capped">
            Showing the first {formatCount(list.length)} of {formatCount(page.links.total)} links.
          </p>
        ) : null}
      </section>

      <LinkChecks
        tab={tab}
        audited={audited}
        findings={destinations}
        run={linkRun}
        brokenOnly={brokenOnly}
        onBrokenOnly={(on) => {
          setBrokenOnly(on);
          setOpenRow(null);
        }}
      />

      <section className="seo-section seo-table-section">
        <div className="seo-filters">
          <div className="seo-segmented" role="group" aria-label="Link type">
            {LINK_TYPE_FILTERS.map((value) => (
              <button
                key={value}
                type="button"
                className="seo-segment"
                data-testid="seo-links-type"
                data-type={value}
                aria-pressed={type === value}
                onClick={() => {
                  setType(value);
                  setOpenRow(null);
                }}
              >
                {TYPE_LABELS[value]}
                <span className="seo-segment-count" data-testid={value === 'all' ? 'seo-links-total-count' : `seo-links-count-${value}`}>
                  {formatCount(value === 'all' ? counts.all : counts[value])}
                </span>
              </button>
            ))}
          </div>
          <select
            className="seo-select"
            data-testid="seo-links-rel"
            aria-label="Rel"
            value={rel}
            onChange={(event) => {
              setRel(event.target.value as LinkRelFilter);
              setOpenRow(null);
            }}
          >
            {LINK_REL_FILTERS.map((value) => (
              <option key={value} value={value}>
                {REL_LABELS[value]}
                {value === 'all' ? '' : ` (${formatCount(counts[value])})`}
              </option>
            ))}
          </select>
          <p className="seo-rel-counts" data-testid="seo-links-rel-counts">
            {LINK_REL_FLAGS.map((flag) => (
              <span key={flag} className="seo-rel-count">
                <span className="seo-flag" data-flag={flag}>
                  {flag}
                </span>
                <span data-testid={`seo-links-count-${flag}`}>{formatCount(counts[flag])}</span>
              </span>
            ))}
          </p>
          <label className="seo-search">
            <SearchIcon />
            <input
              type="search"
              className="seo-search-input"
              data-testid="seo-links-search"
              placeholder="Search URLs and anchor text"
              aria-label="Search links"
              value={query}
              spellCheck={false}
              onChange={(event) => {
                setQuery(linkQuery(event.target.value));
                setOpenRow(null);
              }}
            />
          </label>
        </div>
        <div className="seo-panel-tools">
          <KeptDetails id="links-highlight" className="sheet-details">
            <summary>Highlight on page{['internal', 'external', 'links', 'broken'].includes(tab.highlight) && ` · ${tab.highlight}`}</summary>
            <HighlightToggle tab={tab} mode="links" label="All links" testId="seo-highlight-links" />
            <HighlightToggle tab={tab} mode="internal" label="Internal" testId="seo-highlight-internal" />
            <HighlightToggle tab={tab} mode="external" label="External" testId="seo-highlight-external" />
            {linkRun.results.some((result) => result.kind === 'broken') && <HighlightToggle tab={tab} mode="broken" label="Broken" testId="seo-highlight-broken" />}
          </KeptDetails>
          <button
            type="button"
            className="seo-toggle"
            data-testid="seo-links-copy-csv"
            disabled={shown.length === 0}
            onClick={() => {
              void actions
                .copyLinksCsv(tab.id, auditRef(audit), filter, brokenOnly)
                .then((copied) => flash(copied === null ? 'Nothing to copy' : `Copied ${formatCount(copied)} ${copied === 1 ? 'link' : 'links'} as CSV`));
            }}
          >
            <CopyIcon />
            <span>
              Copy {formatCount(shown.length)} {shown.length === 1 ? 'row' : 'rows'} as CSV
            </span>
          </button>
        </div>
        <p className="seo-table-count" data-testid="seo-links-shown" data-count={shown.length}>
          {shown.length === list.length ? `${formatCount(shown.length)} ${shown.length === 1 ? 'link' : 'links'}` : `${formatCount(shown.length)} of ${formatCount(list.length)} links match`}
        </p>
        {shown.length === 0 ? (
          <p className="seo-empty-line">{list.length === 0 ? (audit.page.links.total > 0 ? 'Links not read.' : 'This page has no links.') : 'No links match these filters.'}</p>
        ) : (
          <ul className="seo-table" data-testid="seo-links-table" aria-label="Links">
            {shown.map((link) => (
              <LinkRow key={places.get(link)} place={places.get(link)!} onOpened={opened} link={link} audit={audit} onToggle={setOpenRow} tabId={tab.id} flash={flash} result={resultOf(link)} checking={linkRun.status === 'running'} />
            ))}
          </ul>
        )}
      </section>
      <Flash message={message} testId="seo-links-flash" />
    </div>
  );
}
