import { memo, useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { filterLinks, linkCounts, relFlags, type LinkFilter, type PageLink, type SeoAudit } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { LINK_REL_FILTERS, LINK_REL_FLAGS, LINK_TYPE_FILTERS, type LinkRelFilter, type LinkTypeFilter } from '@app/specs/seo-sidebar.spec';
import { CopyIcon, SearchIcon } from '../../icons';
import { actions } from '../../ipc';
import { destinationsUnchecked, linkGroups, linkMarkup, linkPath } from '../../links-view';
import { formatCount, linkQuery } from '../../seo-view';
import { sectionAnswer } from '../../sheet-view';
import { Chip, ChipGroup } from '../Chips';
import { StatusMark } from '../StatusMark';
import { auditRef, Flash, HighlightToggle, IssueList, UrlActions, useFlash } from './actions';
import { PageText } from './parts';
import { KeptDetails, SheetCard, SheetSection, useKept } from './SheetSection';
// Phase 2.5 Task 7 (`seo-checks.feature.md`): the link check, its row status and "Broken only".
import type { LinkCheckResult } from '@app/specs/seo-checks.spec';
import { CHECKS_RULE_SPECS, IDLE_LINK_RUN } from '@app/specs/seo-checks.spec';
import { checksFor, linkResultIndex } from '../../checks-view';
import { useChecks } from '../../hooks/useChecks';
import { LinkChecks, LinkDestination } from './LinkChecks';
import '../../seo-page.css';

// Links (acceptance `seo-panels.feature.md`, Panels): one table of the page's links (the snapshot's
// first `maxLinks`) by site, each with what is known about its markup and its destination; filters by
// type and rel and a text search; Copy CSV (main formats the rows shown, "Broken only" included, and
// writes its own clipboard); the highlight toggles; then the bar that checks the destinations.
// Every href is text: a row opens its full URL and its actions (a background tab through main, copy).

const DESTINATION_RULES: ReadonlySet<string> = new Set(CHECKS_RULE_SPECS.filter((rule) => rule.category === 'links').map((rule) => rule.id));
const TYPE_LABELS: Readonly<Record<LinkTypeFilter, string>> = { all: 'All', internal: 'Internal', external: 'External', other: 'Other' };
const REL_LABELS: Readonly<Record<LinkRelFilter, string>> = { all: 'Any rel', nofollow: 'nofollow', sponsored: 'sponsored', ugc: 'ugc', followed: 'Followed (none of them)' };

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
  const markup = linkMarkup(link);
  const path = linkPath(link.href);
  const target = link.target ? `target ${link.target}` : null;
  return (
    <>
      <tr className="links-row" data-testid="seo-link-row" data-kind={link.kind} data-rel={labels.join(' ')} data-open={open} data-status={result?.kind ?? ''}>
        <td>
          <button type="button" className="links-open" aria-expanded={open} onClick={() => onToggle(open ? null : setOpen)}>
            {link.text === '' ? <span className="seo-missing links-text">No anchor text</span> : <PageText value={link.text} className="links-text" testId="seo-link-text" />}
            {path === null ? <span className="seo-missing">No usable URL</span> : <PageText value={path} className="seo-mono" testId="seo-link-href" />}
            {labels.length > 0 || target !== null ? (
              <span className="links-flags">
                {labels.map((flag) => (
                  <span key={flag} className="seo-flag" data-flag={flag}>
                    {flag}
                  </span>
                ))}
                {target === null ? null : <PageText value={target} className="seo-flag" />}
              </span>
            ) : null}
          </button>
        </td>
        <td>
          <span className="links-status" data-testid="seo-link-markup">
            <StatusMark status={markup.status} />
            <span>{markup.text}</span>
          </span>
        </td>
        <td>
          <LinkDestination result={result} checking={checking} />
        </td>
      </tr>
      {open ? (
        <tr className="links-detail" data-testid="seo-link-detail">
          <td colSpan={3}>
            {link.href === '' ? (
              <span className="seo-missing">No usable URL</span>
            ) : (
              <bdi className="links-url seo-mono" dir="auto" data-testid="seo-link-url">
                {link.href}
              </bdi>
            )}
            <UrlActions tabId={tabId} audit={audit} url={link.href} icons flash={flash} />
            {result?.finalUrl && result.finalUrl !== link.href ? (
              <p className="links-ended">
                Ends at{' '}
                <bdi className="seo-mono" dir="auto">
                  {result.finalUrl}
                </bdi>
              </p>
            ) : null}
          </td>
        </tr>
      ) : null}
    </>
  );
});

export function Links({ audit, tab }: { readonly audit: SeoAudit; readonly tab: TabState }) {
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
  const unchecked = useMemo(() => destinationsUnchecked(list, page.links.total), [list, page.links.total]);
  const findings = audit.findings.filter((finding) => finding.category === 'links');
  const markup = findings.filter((finding) => !DESTINATION_RULES.has(finding.ruleId));
  const destinations = findings.filter((finding) => DESTINATION_RULES.has(finding.ruleId));
  const linkRun = checksFor(useChecks(tab.id), tab.id)?.links ?? IDLE_LINK_RUN;
  const resultOf = useMemo(() => linkResultIndex(linkRun), [linkRun]);
  const [asked, setBrokenOnly] = useKept('links-broken', false);
  // Another page's run is idle: its filter goes with it.
  const brokenOnly = asked && linkRun.status !== 'idle';
  const shown = useMemo(() => (brokenOnly ? rows.filter((link) => resultOf(link)?.kind === 'broken') : rows), [brokenOnly, rows, resultOf]);
  const groups = useMemo(() => linkGroups(shown), [shown]);
  // A row is its link: an open one stays that link's while a running check adds broken rows before it.
  const places = useMemo(() => new Map(list.map((link, index) => [link, index])), [list]);
  const all = shown.length === list.length;
  return (
    <div className="seo-links" data-testid="seo-links">
      {markup.length > 0 ? (
        <SheetCard>
          <SheetSection title="Link markup" answer={sectionAnswer({ findings: markup }, ['links'], 'Nothing to fix')} testId="seo-links-section">
            <IssueList findings={markup} />
          </SheetSection>
        </SheetCard>
      ) : null}

      <section className="seo-section links-card">
        <ChipGroup label="Link type">
          {LINK_TYPE_FILTERS.map((value) => (
            <Chip
              key={value}
              pressed={type === value}
              count={formatCount(value === 'all' ? counts.all : counts[value])}
              countTestId={value === 'all' ? 'seo-links-total-count' : `seo-links-count-${value}`}
              data-testid="seo-links-type"
              data-type={value}
              onClick={() => {
                setType(value);
                setOpenRow(null);
              }}
            >
              {TYPE_LABELS[value]}
            </Chip>
          ))}
        </ChipGroup>
        <div className="links-find">
          <label className="seo-search">
            <SearchIcon />
            <input
              type="search"
              className="seo-search-input"
              data-testid="seo-links-search"
              placeholder="Search URLs and text"
              aria-label="Search links"
              value={query}
              spellCheck={false}
              onChange={(event) => {
                setQuery(linkQuery(event.target.value));
                setOpenRow(null);
              }}
            />
          </label>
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
        </div>
        {page.links.total > list.length ? (
          <p className="links-note" data-testid="seo-links-capped">
            Showing the first {formatCount(list.length)} of {formatCount(page.links.total)} links.
          </p>
        ) : null}
        {/* With every link listed, the chips and the sites say it. */}
        <p className={all ? 'visually-hidden' : 'links-note'} role="status" data-testid="seo-links-shown" data-count={shown.length}>
          {all ? `${formatCount(shown.length)} ${shown.length === 1 ? 'link' : 'links'}` : `${formatCount(shown.length)} of ${formatCount(list.length)} links match`}
        </p>
        {shown.length === 0 ? (
          <p className="links-note">{list.length === 0 ? (page.links.total > 0 || page.partial ? 'No links in the part read.' : 'This page has no links.') : 'No links match these filters.'}</p>
        ) : (
          <table className="links-table" data-testid="seo-links-table" aria-label="Links">
            <thead>
              <tr>
                <th scope="col">Link</th>
                <th scope="col">Markup</th>
                <th scope="col">Destination</th>
              </tr>
            </thead>
            {groups.map((group) => (
              <tbody key={group.key}>
                <tr className="links-site">
                  <th scope="rowgroup" colSpan={3} data-testid="seo-link-site">
                    <PageText value={group.title} />
                  </th>
                </tr>
                {group.links.map((link) => (
                  <LinkRow key={places.get(link)} place={places.get(link)!} onOpened={opened} link={link} audit={audit} onToggle={setOpenRow} tabId={tab.id} flash={flash} result={resultOf(link)} checking={linkRun.status === 'running'} />
                ))}
              </tbody>
            ))}
          </table>
        )}
        <div className="links-foot">
          <KeptDetails id="links-highlight" className="sheet-details">
            <summary>Highlight on page{['internal', 'external', 'links', 'broken'].includes(tab.highlight) && ` · ${tab.highlight}`}</summary>
            <div className="links-highlights">
              <HighlightToggle tab={tab} mode="links" label="All links" testId="seo-highlight-links" />
              <HighlightToggle tab={tab} mode="internal" label="Internal" testId="seo-highlight-internal" />
              <HighlightToggle tab={tab} mode="external" label="External" testId="seo-highlight-external" />
              {linkRun.results.some((result) => result.kind === 'broken') && <HighlightToggle tab={tab} mode="broken" label="Broken" testId="seo-highlight-broken" />}
            </div>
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
              Copy CSV · {formatCount(shown.length)} {shown.length === 1 ? 'row' : 'rows'}
            </span>
          </button>
        </div>
      </section>

      <LinkChecks
        tab={tab}
        findings={destinations}
        run={linkRun}
        unchecked={unchecked}
        brokenOnly={brokenOnly}
        onBrokenOnly={(on) => {
          setBrokenOnly(on);
          setOpenRow(null);
        }}
      />
      <Flash message={message} testId="seo-links-flash" />
    </div>
  );
}
