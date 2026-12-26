import { memo, useContext, useMemo, useRef, useSyncExternalStore } from 'react';
import { auditCoverage, filterLinks, linkCounts, relFlags, type LinkFilter, type PageLink, type SeoAudit } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { LINK_REL_FILTERS, LINK_REL_FLAGS, LINK_TYPE_FILTERS, type LinkRelFilter, type LinkTypeFilter } from '@app/specs/seo-sidebar.spec';
import { CopyIcon, SearchIcon } from '../../icons';
import { actions } from '../../ipc';
import { destinationsUnchecked, linkGroups, linkMarkup, relCount, linkPath, linkTargets } from '../../links-view';
import { formatCount, linkQuery, rowIds } from '../../seo-view';
import { readScope, sectionAnswer } from '../../sheet-view';
import { Chip, ChipGroup } from '../Chips';
import { TABLE_MARKS } from '../StatusMark';
import { auditRef, CutNote, Flash, HighlightToggle, IssueList, UrlActions, useFlash } from './actions';
import { PageText } from './parts';
import { KeptDetails, SheetCard, SheetKept, SheetSection, rememberChoice, useKept } from './SheetSection';
// Phase 2.5 Task 7 (`seo-checks.feature.md`): the link check, its row status and "Broken only".
import type { CheckRunStatus, LinkStatusKind } from '@app/specs/seo-checks.spec';
import { CHECKS_RULE_SPECS } from '@app/specs/seo-checks.spec';
import { checksFor, earlierFindings, linkResultIndex, linkStatusText, LOADING_LINK_CHECK, noBrokenShown } from '../../checks-view';
import { useChecks } from '../../hooks/useChecks';
import { rowGroups, useDrawnRows } from '../../hooks/useDrawnRows';
import { useFocusFallback, useSaid } from '../../hooks/usePanelParts';
import { LinkChecks, linkDestinationCell } from './LinkChecks';
import '../../seo-page.css';

// Links (acceptance `seo-panels.feature.md`, Panels): one table of the page's links (the snapshot's
// first `maxLinks`) by site, each with what is known about its markup and its destination; filters by
// type and rel and a text search; Copy CSV (main formats the rows shown, "Broken only" included, and
// writes its own clipboard); the highlight toggles; then the bar that checks the destinations.
// Every href is text: a row opens its full URL and its actions (a background tab through main, copy).

const JUMP_AFTER = 20;
const DESTINATION_RULES: ReadonlySet<string> = new Set(CHECKS_RULE_SPECS.filter((rule) => rule.category === 'links').map((rule) => rule.id));
const TYPE_LABELS: Readonly<Record<LinkTypeFilter, string>> = { all: 'All', internal: 'Internal', external: 'External', other: 'Other' };
const REL_LABELS: Readonly<Record<LinkRelFilter, string>> = { all: 'Any rel', nofollow: 'nofollow', sponsored: 'sponsored', ugc: 'ugc', followed: 'Followed (none of them)' };

// Keep only the selected identity with the document. One subscription
// per group lets a click notify the two affected groups directly.
function useLinkDetails() {
  const kept = useContext(SheetKept);
  return useMemo(() => {
    const saved = kept?.chosen.get('links-open');
    let openId = typeof saved === 'string' ? saved : null;
    const listeners = new Map<string, () => void>();
    return {
      watch(ids: readonly string[]) {
        return {
          selected: () => openId !== null && ids.includes(openId) ? openId : null,
          subscribe(notify: () => void) {
            for (const id of ids) listeners.set(id, notify);
            return () => { for (const id of ids) listeners.delete(id); };
          },
        };
      },
      select(next: string | null) {
        if (openId === next) return;
        const previous = openId;
        openId = next;
        rememberChoice(kept, 'links-open', next);
        const before = previous === null ? undefined : listeners.get(previous);
        const after = next === null ? undefined : listeners.get(next);
        before?.();
        if (before !== after) after?.();
      },
    };
  }, [kept]);
}
type LinkDetails = ReturnType<typeof useLinkDetails>;

// Changes to visibility, expansion and destination checks all leave the
// audited label and the markup cell intact.
function describeLink(link: PageLink) {
  const flags = relFlags(link);
  const labels = LINK_REL_FLAGS.filter((flag) => flags[flag]);
  const markup = linkMarkup(link);
  const path = linkPath(link.href);
  const target = link.target ? `target ${link.target}` : null;
  return {
    rel: labels.join(' '),
    name: (
      <>
        {link.text === '' ? <span className="seo-missing links-text">{link.textTruncated ? 'No anchor text read' : 'No anchor text'}</span> : <PageText value={link.text} className="links-text" testId="seo-link-text" />}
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
      </>
    ),
    markup: (
      <td className="links-status" data-testid="seo-link-markup">
        {TABLE_MARKS[markup.status]}
        {markup.text}
      </td>
    ),
  };
}

const LinkRow = memo(function LinkRow({
  link,
  audit,
  details,
  tabId,
  flash,
  kind,
  statusText,
  finalUrl,
  run,
  id,
  first,
  excluded,
  open,
}: {
  readonly open: boolean;
  readonly excluded: boolean;
  /** What it is known by (`rowIds`): the same link's in a later audit. */
  readonly id: string;
  readonly first: boolean;
  readonly kind: LinkStatusKind | undefined;
  readonly statusText: string | undefined;
  readonly finalUrl: string | null;
  readonly run: CheckRunStatus | null;
  readonly link: PageLink;
  readonly audit: SeoAudit;
  readonly details: LinkDetails;
  readonly tabId: number;
  readonly flash: (message: string) => void;
}) {
  const cut = link.hrefTruncated === true;
  const description = useMemo(() => describeLink(link), [link]);
  const anchor = useMemo(() => (
    <td>
      <button type="button" className="links-open" aria-expanded={open} onClick={() => details.select(open ? null : id)}>
        {description.name}
      </button>
    </td>
  ), [description, open, details, id]);
  return (
    <>
      <tr
        className="links-row"
        inert={excluded}
        data-first={first || undefined}
        data-testid={excluded ? undefined : 'seo-link-row'}
        data-kind={link.kind}
        data-rel={description.rel}
        data-open={open}
        data-status={kind ?? ''}
      >
        {anchor}
        {description.markup}
        {linkDestinationCell(kind, statusText, run, cut)}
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
            <UrlActions tabId={tabId} audit={audit} url={link.href} icons cut={cut} flash={flash} />
            {finalUrl && finalUrl !== link.href ? (
              <p className="links-ended">
                Ends at{' '}
                <bdi className="seo-mono" dir="auto">
                  {finalUrl}
                </bdi>
              </p>
            ) : null}
            <CutNote url={link.href} cut={cut} />
            {link.text === '' && !link.target ? null : (
              <dl className="links-full">
                {link.text === '' ? null : (
                  <>
                    <dt>Text{link.text.length >= SNAPSHOT_LIMITS.maxAnchorChars ? ` (only the first ${formatCount(SNAPSHOT_LIMITS.maxAnchorChars)} characters were kept)` : ''}</dt>
                    <dd>
                      <bdi dir="auto" data-testid="seo-link-full-text">
                        {link.text}
                      </bdi>
                    </dd>
                  </>
                )}
                {link.target ? (
                  <>
                    <dt>Target</dt>
                    <dd>
                      <bdi dir="auto" data-testid="seo-link-full-target">
                        {link.target}
                      </bdi>
                    </dd>
                  </>
                ) : null}
              </dl>
            )}
          </td>
        </tr>
      ) : null}
    </>
  );
});

const NO_MATCHES: ReadonlySet<PageLink> = new Set();

interface LinkTableProps {
  readonly audit: SeoAudit;
  readonly tabId: number;
  readonly flash: (message: string) => void;
  readonly details: LinkDetails;
  readonly resultOf: ReturnType<typeof linkResultIndex>;
  readonly run: CheckRunStatus | null;
}

// These groups have no DOM of their own. A second keystroke can skip
// an entire run of hidden rows in the middle of a site's results.
const LinkRows = memo(function LinkRows({ links, matches, first, ids, details, resultOf, run, audit, tabId, flash }: LinkTableProps & {
  readonly links: readonly PageLink[];
  readonly matches: ReadonlySet<PageLink> | null;
  readonly first: PageLink | undefined;
  readonly ids: ReadonlyMap<PageLink, string>;
}) {
  const watch = useMemo(() => details.watch(links.map(link => ids.get(link)!)), [details, links, ids]);
  const selected = useSyncExternalStore(watch.subscribe, watch.selected, watch.selected);
  // Neither changing the filter nor expanding a row changes the check snapshot.
  const results = useMemo(() => links.map(link => {
    const result = resultOf(link);
    return result && { kind: result.kind, text: linkStatusText(result), finalUrl: result.finalUrl };
  }), [links, resultOf]);
  return links.map((link, index) => {
    const id = ids.get(link)!;
    const excluded = matches !== null && !matches.has(link);
    const result = results[index];
    return (
      <LinkRow
        key={id}
        excluded={excluded}
        open={!excluded && selected === id}
        first={first === link}
        id={id}
        details={details}
        link={link}
        audit={audit}
        tabId={tabId}
        flash={flash}
        kind={result?.kind}
        statusText={result?.text}
        finalUrl={result?.finalUrl ?? null}
        run={result ? null : run}
      />
    );
  });
});

// Filters that still match the same set of links leave the table alone.
const LinkTable = memo(function LinkTable({
  audit, tabId, shown, brokenOnly, flash, details, resultOf, run,
}: LinkTableProps & {
  readonly shown: readonly PageLink[];
  readonly brokenOnly: boolean;
}) {
  const list = audit.page.linkList;
  const retained = useDrawnRows(list, shown, !brokenOnly);
  const sites = useMemo(() => linkGroups(retained).map((group) => ({
    ...group,
    // Only partition a complete list. A live broken-only view can insert
    // a result anywhere, so its buttons must stay under one parent.
    parts: retained === list && !brokenOnly && group.links.length >= 100 ? rowGroups(group.links) : [group.links],
  })), [retained, list, brokenOnly]);
  const subset = useMemo(() => {
    if (shown === retained) return null;
    const visible = linkGroups(shown);
    const matches = new Map(visible.map((group, order) => [group.key, { ...group, order }]));
    const rank = (key: string) => matches.get(key)?.order ?? sites.length;
    return { rows: new Set(shown), matches, groups: [...sites].sort((a, b) => rank(a.key) - rank(b.key)) };
  }, [sites, shown, retained]);
  // A row is its link, known by all its markup says (several share an address): an open one stays that link's while a running check, or a later audit, moves it.
  const ids = useMemo(() => {
    const known = rowIds(list.map((link) => [JSON.stringify([link.href, link.text, link.rel, link.target, link.hrefTruncated, link.relTruncated, link.textTruncated])]));
    return new Map(list.map((link, index) => [link, known[index]!]));
  }, [list]);
  if (retained.length === 0) return null;
  return (
    <table className="links-table" data-testid="seo-links-table" aria-label="Links" inert={shown.length === 0} data-many-matches={shown.length >= 100 || undefined}>
      <thead>
        <tr>
          <th scope="col">Link</th>
          <th scope="col">Markup</th>
          <th scope="col">Destination</th>
        </tr>
      </thead>
      {(subset?.groups ?? sites).map((group) => {
        const visible = subset ? subset.matches.get(group.key) : group;
        return (
          <tbody key={group.key} inert={!visible}>
            {visible && (
              <tr className="links-site">
                <th scope="rowgroup" colSpan={3} data-testid="seo-link-site">
                  <PageText value={visible.title} />
                </th>
              </tr>
            )}
            {group.parts.map((links, index) => {
              const first = visible?.links[0];
              const matches = subset === null ? null : links.some((link) => subset.rows.has(link)) ? subset.rows : NO_MATCHES;
              return (
                <LinkRows
                  key={index}
                  links={links}
                  matches={matches}
                  first={first && links.includes(first) ? first : undefined}
                  ids={ids}
                  details={details}
                  resultOf={resultOf}
                  run={run}
                  audit={audit}
                  tabId={tabId}
                  flash={flash}
                />
              );
            })}
          </tbody>
        );
      })}
    </table>
  );
});

/** `audited`: `audit` is of the document `tab` shows (`readsShownDocument`). */
export function Links({ audit, audited, tab }: { readonly audit: SeoAudit; readonly audited: boolean; readonly tab: TabState }) {
  const [type, setType] = useKept<LinkTypeFilter>('links-type', 'all');
  const [rel, setRel] = useKept<LinkRelFilter>('links-rel', 'all');
  const [query, setQuery] = useKept('links-search', '');
  const details = useLinkDetails();
  const closeRow = () => details.select(null);
  const [message, flash] = useFlash();
  const page = audit.page;
  const list = page.linkList;
  const filter: LinkFilter = { type, rel, query: linkQuery(query) };
  const counts = useMemo(() => linkCounts(list), [list]);
  const relOptions = useMemo(() => LINK_REL_FILTERS.map((value) => (
    <option key={value} value={value}>
      {REL_LABELS[value]}
      {value === 'all' ? '' : ` (${relCount(list, value, counts[value])})`}
    </option>
  )), [list, counts]);
  const rows = useMemo(() => {
    const matches = filterLinks(list, filter);
    // Filtering only ever removes rows. Keep the group and row references
    // when the first characters of a query still match every URL.
    return matches.length === list.length ? list : matches;
  }, [list, type, rel, filter.query]);
  const reading = auditCoverage(audit).inputs.links;
  const targets = useMemo(() => linkTargets(list), [list]);
  const unchecked = useMemo(() => destinationsUnchecked(list, page.links.total, reading.read === 'part', targets), [list, page.links.total, reading.read, targets]);
  const findings = audit.findings.filter((finding) => finding.category === 'links');
  const markup = findings.filter((finding) => !DESTINATION_RULES.has(finding.ruleId));
  const destinations = findings.filter((finding) => DESTINATION_RULES.has(finding.ruleId));
  const checks = checksFor(useChecks(tab.id), tab.id);
  const linkRun = checks?.links ?? null;
  const earlier = earlierFindings(audit.checkRuns, checks);
  const resultOf = useMemo(() => linkResultIndex(linkRun ?? undefined, targets), [linkRun, targets]);
  const [asked, setBrokenOnly] = useKept('links-broken', false);
  // Another page's run is idle: its filter goes with it.
  const brokenOnly = asked && linkRun?.status !== 'idle';
  // Which links are broken is not known until main has answered.
  const waiting = brokenOnly && linkRun === null;
  const shown = useMemo(() => (brokenOnly ? rows.filter((link) => resultOf(link)?.kind === 'broken') : rows), [brokenOnly, rows, resultOf]);
  const all = shown.length === list.length;
  const total = Math.max(page.links.total, list.length);
  const matches = waiting ? LOADING_LINK_CHECK : all ? `${formatCount(shown.length)} ${shown.length === 1 ? 'link' : 'links'}${reading.read === 'full' ? '' : ' read'}` : `${formatCount(shown.length)} of ${formatCount(list.length)} links match`;
  const said = useSaid(waiting ? null : [type, rel, filter.query, brokenOnly].join(), matches);
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const tools = useRef<HTMLElement>(null);
  const long = shown.length > JUMP_AFTER;
  const filtered = type !== 'all' || rel !== 'all' || query !== '' || brokenOnly;
  const reset = () => {
    setType('all');
    setRel('all');
    setQuery('');
    setBrokenOnly(false);
    closeRow();
    search.current?.focus();
  };
  // The focused row went (filtered out, or the page dropped its link): the filter that is on takes the focus.
  useFocusFallback(panel, () => panel.current?.querySelector<HTMLElement>(brokenOnly ? '[data-testid="seo-links-broken-only"]' : '[data-testid="seo-links-type"][aria-pressed="true"]'));
  return (
    <div className="seo-links" data-testid="seo-links" ref={panel}>
      {markup.length > 0 ? (
        <SheetCard>
          <SheetSection title="Link markup" answer={sectionAnswer({ findings: markup }, ['links'], `Nothing to fix${readScope(reading, list.length, total)}`)} testId="seo-links-section">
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
              count={`${formatCount(value === 'all' ? counts.all : counts[value])}${value === 'all' && total > list.length ? ` of ${formatCount(total)}` : ''}`}
              countTestId={value === 'all' ? 'seo-links-total-count' : `seo-links-count-${value}`}
              data-testid="seo-links-type"
              data-type={value}
              onClick={() => {
                setType(value);
                closeRow();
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
              ref={search}
              placeholder="URL or link text"
              aria-label="Search links"
              value={query}
              spellCheck={false}
              onChange={(event) => {
                setQuery(linkQuery(event.target.value));
                closeRow();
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
              closeRow();
            }}
          >
            {relOptions}
          </select>
        </div>
        {list.length > 0 && reading.read !== 'full' ? (
          <p className="links-note" data-testid="seo-links-capped">
            {total > list.length ? `Showing the first ${formatCount(list.length)} of ${formatCount(total)} links.` : 'The page was read in part: it may have more links.'}
          </p>
        ) : null}
        {/* With every link listed, the chips and the sites say it. */}
        <p className={all || (!waiting && shown.length === 0) ? 'visually-hidden' : 'links-note'} data-testid="seo-links-shown" data-count={shown.length}>
          {matches}
        </p>
        <span className="visually-hidden" role="status">
          {said}
        </span>
        {filtered || long ? (
          <div className="links-filter-actions">
            {filtered && <button type="button" className="seo-action" onClick={reset}>Clear filters</button>}
            {long && (
              <button type="button" className="seo-action" data-testid="seo-links-jump" onClick={() => tools.current?.focus()}>
                Jump to link tools
              </button>
            )}
          </div>
        ) : null}
        {!waiting && shown.length === 0 ? (
          <p className="links-note">
            {list.length > 0 ? (brokenOnly && linkRun ? `${noBrokenShown(linkRun)}.` : 'No links match these filters.') : total > 0 ? `Links not read. The page has ${formatCount(total)}.` : reading.read === 'full' ? 'This page has no links.' : 'No links in the part read.'}
          </p>
        ) : null}
        {!waiting && list.length > 0 && (
          <LinkTable
            audit={audit}
            tabId={tab.id}
            shown={shown}
            brokenOnly={brokenOnly}
            flash={flash}
            details={details}
            resultOf={resultOf}
            run={linkRun?.status ?? null}
          />
        )}
        <div className="links-foot">
          <KeptDetails id="links-highlight" className="sheet-details">
            <summary ref={tools}>Highlight on page{['internal', 'external', 'links', 'broken'].includes(tab.highlight) && ` · ${tab.highlight}`}</summary>
            <div className="links-highlights">
              <HighlightToggle tab={tab} mode="links" label="All links" testId="seo-highlight-links" />
              <HighlightToggle tab={tab} mode="internal" label="Internal" testId="seo-highlight-internal" />
              <HighlightToggle tab={tab} mode="external" label="External" testId="seo-highlight-external" />
              {/* On while a new check has found none yet: it can still be turned off. */}
              {(tab.highlight === 'broken' || linkRun?.results.some((result) => result.kind === 'broken')) && <HighlightToggle tab={tab} mode="broken" label="Broken" testId="seo-highlight-broken" />}
            </div>
          </KeptDetails>
          <button
            type="button"
            className="seo-toggle"
            data-testid="seo-links-copy-csv"
            aria-disabled={shown.length === 0 || undefined}
            onClick={() => {
              if (shown.length === 0) return;
              void actions
                .copyLinksCsv(tab.id, auditRef(audit), filter, brokenOnly)
                .then((copied) => flash(copied === null ? 'Nothing to copy' : `Copied ${formatCount(copied)} ${copied === 1 ? 'link' : 'links'} as CSV`));
            }}
          >
            <CopyIcon />
            <span>
              Copy CSV{waiting ? '' : ` · ${formatCount(shown.length)} ${shown.length === 1 ? 'row' : 'rows'}`}
            </span>
          </button>
          {long && (
            <button type="button" className="seo-action" data-testid="seo-links-back" onClick={() => search.current?.focus()}>
              Back to filters
            </button>
          )}
        </div>
      </section>

      <LinkChecks
        tab={tab}
        audited={audited}
        findings={destinations}
        earlier={earlier}
        run={linkRun}
        unchecked={unchecked}
        brokenOnly={brokenOnly}
        onBrokenOnly={(on) => {
          setBrokenOnly(on);
          closeRow();
        }}
      />
      <Flash message={message} testId="seo-links-flash" />
    </div>
  );
}
