import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
// Type-only from the Zod spec (its schemas must stay out of this bundle: strict Trusted Types).
import type { CrawlPageFilter, CrawlPageListRow, CrawlPagesAnswer, CrawlPagesSummary } from '@app/specs/site-crawl.schema';
import {
  CRAWL_INDEXABLE_FILTERS,
  CRAWL_LIMITS,
  CRAWL_PAGE_FILTER_LABELS,
  CRAWL_PAGE_SORT_LABELS,
  CRAWL_PAGE_SORTS,
  CRAWL_REFUSAL_TEXT,
  CRAWL_RULE_IDS,
  CRAWL_STATUS_CLASSES,
  CRAWL_VIEW_TEXT,
  type CrawlIndexableFilter,
  type CrawlPageSort,
  type CrawlStatusClass,
} from '@app/specs/site-crawl.spec';
import { CRAWL_PAGE_COLUMNS, DEFAULT_PAGES_QUERY, findingTitle, openTargetOf, pageFindings, pageFlagsText, pageLabel, pageOutcomeText, pagesQueryWith, pagingOf, robotsSummary, robotsText, statusClassOf, statusCounts, type CrawlPagesQuery } from '../../crawl-view';
import { ChevronIcon, OpenTabIcon } from '../../icons';
import { Chip, ChipGroup } from '../Chips';
import { StatusMark } from '../StatusMark';
import { crawlActions } from './crawl-actions';

// The crawl sheet's Pages view (Phase 12 Task 7, SL-096; acceptance `site-crawl.feature.md`, Pages and
// Site structure: Pages): one run's pages, a page at a time (`crawl.pages`, at most
// `CRAWL_PAGES_LIMITS.maxPageSize` rows), filtered and sorted in main's SQL; never a full list here. The
// status chips count the whole run (main's `summary`). A page holds its path, title, marks and findings by
// name; the score column is `CRAWL_SCORE_LABEL`; each page opens in the active tab through the address
// bar's path ("Open in tab"). robots.txt is one line under the table when the run's pages agree. Page text
// is React text in a `<bdi>`; links are not clickable (only "Open in tab" opens one).

const STATUS_LABELS: Readonly<Record<CrawlStatusClass, string>> = { '2xx': '2xx', '3xx': '3xx', '4xx': '4xx', '5xx': '5xx', none: 'No answer' };
const INDEXABLE_LABELS: Readonly<Record<CrawlIndexableFilter, string>> = { yes: 'Yes', no: 'No', unknown: 'Not judged' };
const ANY = '';
/** The findings a row names before it folds the rest. */
const FINDINGS_SHOWN = 5;

const yesNo = (value: boolean | null): string => (value === null ? '—' : value ? 'Yes' : 'No');
const numberOr = (value: number | null): string => (value === null ? '—' : String(value));

export interface CrawlPagesState {
  readonly query: CrawlPagesQuery;
  readonly setQuery: Dispatch<SetStateAction<CrawlPagesQuery>>;
  /** Main's last answer, and the query it answers. */
  readonly answer: CrawlPagesAnswer | null | 'loading';
  readonly answered: CrawlPagesQuery | null;
  /** The run's counts as last answered. */
  readonly summary: CrawlPagesSummary | null;
  /** The last read failed: `summary` is an earlier one's. */
  readonly stale: boolean;
}

/** One run's pages as asked for, read again when the query or `refreshKey` moves (`null`: nothing read yet). */
export function useCrawlPages(runId: string, refreshKey: string | null): CrawlPagesState {
  const [query, setQuery] = useState<CrawlPagesQuery>(DEFAULT_PAGES_QUERY);
  const [{ answer, answered }, setAnswer] = useState<Pick<CrawlPagesState, 'answer' | 'answered'>>({ answer: 'loading', answered: null });
  const summary = useRef<CrawlPagesSummary | null>(null);
  useEffect(() => {
    if (refreshKey === null) return;
    let live = true;
    void crawlActions.pages({ runId, ...query }).then((next) => {
      if (live) setAnswer({ answer: next, answered: query });
    });
    return () => {
      live = false;
    };
  }, [runId, query, refreshKey]);
  const failed = answer === null || (answer !== 'loading' && answer.status !== 'ok');
  if (answer !== null && answer !== 'loading' && answer.status === 'ok') summary.current = answer.summary;
  return { query, setQuery, answer, answered, summary: summary.current, stale: failed && summary.current !== null };
}

function Findings({ row }: { readonly row: CrawlPageListRow }) {
  const findings = pageFindings(row);
  if (findings.length === 0) return null;
  const list = (items: typeof findings) => (
    <ul className="crawl-findings" data-testid="crawl-page-findings">
      {items.map((finding) => (
        <li key={finding.id}>
          <StatusMark status={finding.severity} />
          <span>
            <span className="visually-hidden">{finding.word}: </span>
            {finding.title}
          </span>
        </li>
      ))}
    </ul>
  );
  const rest = findings.slice(FINDINGS_SHOWN);
  return (
    <>
      {list(findings.slice(0, FINDINGS_SHOWN))}
      {rest.length > 0 ? (
        <details className="crawl-findings-more">
          <summary>{rest.length} more</summary>
          {list(rest)}
        </details>
      ) : null}
    </>
  );
}

// Reuse the visible column headings when the row folds under its page name.
const metricLabel = new Map(CRAWL_PAGE_COLUMNS.map(({ id, short, label }) => [id, short ?? label]));

function PageRow({ row, startUrl, robots, onOpenUrl }: { readonly row: CrawlPageListRow; readonly startUrl: string; /** The run's pages disagree on robots.txt: this one says its own. */ readonly robots: boolean; readonly onOpenUrl: (url: string) => void }) {
  const target = openTargetOf(row);
  const flags = pageFlagsText(row);
  const outcome = pageOutcomeText(row);
  const label = pageLabel(row.url, startUrl);
  return (
    <tr data-testid="crawl-page">
      <th scope="row">
        <div className="crawl-page-name">
          <bdi className="crawl-url" dir="auto" title={row.url}>
            {label}
          </bdi>
          {target !== null ? (
            <button type="button" className="tool" data-testid="crawl-open-in-tab" aria-label={`${CRAWL_VIEW_TEXT.openInTab}: ${label}`} title={CRAWL_VIEW_TEXT.openInTab} onClick={() => onOpenUrl(target)}>
              <OpenTabIcon />
            </button>
          ) : null}
        </div>
        {row.title !== null ? (
          <bdi className="crawl-page-title" dir="auto" title={row.title}>
            {row.title}
          </bdi>
        ) : null}
        {outcome !== null ? <span className="crawl-page-title">{outcome}</span> : null}
        {flags.length > 0 ? (
          <span className="crawl-page-title" data-testid="crawl-page-flags">
            {flags.join('; ')}
          </span>
        ) : null}
        {robots && (row.robotsCrawl !== 'allowed' || row.robotsGooglebot !== 'allowed') ? (
          <span className="crawl-page-title" data-testid="crawl-page-robots">
            {robotsText(row)}
          </span>
        ) : null}
        <Findings row={row} />
      </th>
      <td data-label={metricLabel.get('status')}>
        {row.status === null ? (
          '—'
        ) : (
          <span className="crawl-answer" data-class={statusClassOf(row.status) ?? undefined}>
            {row.status}
          </span>
        )}
      </td>
      <td data-label={metricLabel.get('indexable')}>{yesNo(row.indexable)}</td>
      <td className="crawl-number" data-label={metricLabel.get('score')}>{numberOr(row.score)}</td>
      <td className="crawl-number" data-label={metricLabel.get('findings')}>{row.findings.length}</td>
      <td className="crawl-number" data-label={metricLabel.get('words')}>{numberOr(row.wordCount)}</td>
      <td className="crawl-number" data-label={metricLabel.get('inlinks')}>{row.inlinks}</td>
      <td className="crawl-number" data-label={metricLabel.get('depth')}>{row.depth}</td>
    </tr>
  );
}

const NUMBER_COLUMNS: ReadonlySet<string> = new Set(['score', 'findings', 'words', 'inlinks', 'depth']);

export function SitePages({ pages, startUrl, onOpenUrl }: { readonly pages: CrawlPagesState; /** The run's: its origin's pages are named by their path. */ readonly startUrl: string; readonly onOpenUrl: (url: string) => void }) {
  const { query, setQuery, answered, summary } = pages;
  const filter = (change: { readonly [K in keyof CrawlPageFilter]?: CrawlPageFilter[K] | undefined }) => setQuery((was) => pagesQueryWith(was, { filter: change }));
  const { status, indexable, finding, depth, linksCut } = query.filter;
  const allStatuses = useRef<HTMLButtonElement>(null);
  const filtered = Object.keys(query.filter).length > 0;
  const clearFilters = () => {
    allStatuses.current?.focus();
    setQuery((was) => ({ ...was, filter: {}, offset: 0 }));
  };
  const counts = statusCounts(summary?.statuses ?? []);
  /** A chip's count, once the run's have been read. */
  const countOf = (pages: number) => (summary === null ? {} : { count: String(pages) });
  const robots = robotsSummary(summary?.robots ?? []);
  // Asked again another way: the last answer's rows keep their room, unseen, until its own come (so the
  // sheet does not jump, and Next keeps its place and focus). A failure is not kept.
  const pending = answered !== query;
  const answer = pending && (pages.answer === null || (pages.answer !== 'loading' && pages.answer.status !== 'ok')) ? 'loading' : pages.answer;
  const total = answer !== null && answer !== 'loading' && answer.status === 'ok' && (!pending || answered?.filter === query.filter) ? answer.total : 0;
  const paging = pagingOf(query, total);

  return (
    <section className="crawl-pages" aria-label={CRAWL_VIEW_TEXT.pagesTab}>
      <div className="crawl-toolbar" role="group" aria-label="Filter and sort pages">
        <ChipGroup label={CRAWL_PAGE_FILTER_LABELS.status}>
          <Chip ref={allStatuses} pressed={status === undefined} {...countOf(counts.total)} data-testid="crawl-filter-status" data-status="all" onClick={() => filter({ status: undefined })}>
            All
          </Chip>
          {CRAWL_STATUS_CLASSES.filter((value) => counts.classes.has(value) || status === value).map((value) => (
            <Chip key={value} pressed={status === value} {...countOf(counts.classes.get(value) ?? 0)} data-testid="crawl-filter-status" data-status={value} onClick={() => filter({ status: value })}>
              {STATUS_LABELS[value]}
            </Chip>
          ))}
        </ChipGroup>
        <select className="crawl-chip-select" data-testid="crawl-filter-finding" aria-label={CRAWL_PAGE_FILTER_LABELS.finding} data-set={finding !== undefined} value={finding ?? ANY} onChange={(event) => filter({ finding: (event.target.value || undefined) as CrawlPageFilter['finding'] })}>
          <option value={ANY}>Finding: any</option>
          {CRAWL_RULE_IDS.map((id) => (
            <option key={id} value={id}>
              {findingTitle(id)}
            </option>
          ))}
        </select>
        <select className="crawl-chip-select" data-testid="crawl-filter-indexable" aria-label={CRAWL_PAGE_FILTER_LABELS.indexable} data-set={indexable !== undefined} value={indexable ?? ANY} onChange={(event) => filter({ indexable: (event.target.value || undefined) as CrawlIndexableFilter | undefined })}>
          <option value={ANY}>Indexable: any</option>
          {CRAWL_INDEXABLE_FILTERS.map((value) => (
            <option key={value} value={value}>
              Indexable: {INDEXABLE_LABELS[value]}
            </option>
          ))}
        </select>
        <select className="crawl-chip-select" data-testid="crawl-filter-depth" aria-label={CRAWL_PAGE_FILTER_LABELS.depth} data-set={depth !== undefined} value={depth === undefined ? ANY : String(depth)} onChange={(event) => filter({ depth: event.target.value === ANY ? undefined : Number(event.target.value) })}>
          <option value={ANY}>Depth: any</option>
          {Array.from({ length: CRAWL_LIMITS.maxDepth + 1 }, (_, value) => (
            <option key={value} value={String(value)}>
              Depth: {value}
            </option>
          ))}
        </select>
        <Chip pressed={linksCut === true} data-testid="crawl-filter-links-cut" onClick={() => filter({ linksCut: linksCut === true ? undefined : true })}>
          {CRAWL_PAGE_FILTER_LABELS.linksCut}
        </Chip>
        {filtered ? (
          <button type="button" className="crawl-link-button" data-testid="crawl-clear-filters" onClick={clearFilters}>
            Clear filters
          </button>
        ) : null}
        <span className="crawl-sort">
          <select className="crawl-chip-select" data-testid="crawl-sort" aria-label="Sort" value={query.sort} onChange={(event) => setQuery((was) => pagesQueryWith(was, { sort: event.target.value as CrawlPageSort }))}>
            {CRAWL_PAGE_SORTS.map((sort) => (
              <option key={sort} value={sort}>
                {CRAWL_PAGE_SORT_LABELS[sort]}
              </option>
            ))}
          </select>
          <button type="button" className="tool" data-testid="crawl-sort-direction" data-direction={query.direction} aria-label={query.direction === 'asc' ? 'Ascending; sort descending' : 'Descending; sort ascending'} title={query.direction === 'asc' ? 'Ascending' : 'Descending'} onClick={() => setQuery((was) => pagesQueryWith(was, { direction: was.direction === 'asc' ? 'desc' : 'asc' }))}>
            <ChevronIcon />
          </button>
        </span>
      </div>
      {answer === 'loading' ? <p className="crawl-note">Loading pages…</p> : null}
      {answer === null ? <p className="crawl-note">{CRAWL_REFUSAL_TEXT['store-failed']}</p> : null}
      {answer !== null && answer !== 'loading' && answer.status === 'refused' ? <p className="crawl-note">{CRAWL_REFUSAL_TEXT[answer.reason]}</p> : null}
      {answer !== null && answer !== 'loading' && answer.status === 'ok' ? (
        <>
          <div className="crawl-table-wrap" data-testid="crawl-pages" hidden={!answer.rows.length} data-pending={pending || undefined} aria-busy={pending}>
            {pending ? <p className="crawl-note crawl-pending">Loading pages…</p> : null}
            {answer.rows.length > 0 ? (
              <table className="crawl-table">
                <thead>
                  <tr>
                    {CRAWL_PAGE_COLUMNS.map((column) => (
                      <th key={column.id} scope="col" className={NUMBER_COLUMNS.has(column.id) ? 'crawl-number' : undefined} data-column={column.id} title={column.short === undefined ? undefined : column.label}>
                        {column.short === undefined ? (
                          column.label
                        ) : (
                          <>
                            <span aria-hidden="true">{column.short}</span>
                            <span className="visually-hidden">{column.label}</span>
                          </>
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {answer.rows.map((row) => (
                    <PageRow key={row.url} row={row} startUrl={startUrl} robots={robots.split} onOpenUrl={onOpenUrl} />
                  ))}
                </tbody>
              </table>
            ) : null}
          </div>
          <div className="crawl-paging">
            <p className="crawl-note" data-testid="crawl-robots">
              {robots.text}
            </p>
            {/* At an end the button stays focusable: pressing it may have got there. */}
            {paging.prev !== null || paging.next !== null ? (
              <button type="button" className="panel-button" data-testid="crawl-prev" aria-disabled={paging.prev === null || undefined} onClick={() => paging.prev !== null && setQuery((was) => pagesQueryWith(was, { offset: paging.prev! }))}>
                <span>Previous</span>
              </button>
            ) : null}
            <span className="crawl-note crawl-range" role="status" data-testid="crawl-range">
              {pending ? 'Loading pages…' : filtered && total === 0 && counts.total > 0 ? 'No pages match these filters.' : paging.text}
            </span>
            {paging.prev !== null || paging.next !== null ? (
              <button type="button" className="panel-button" data-testid="crawl-next" aria-disabled={paging.next === null || undefined} onClick={() => paging.next !== null && setQuery((was) => pagesQueryWith(was, { offset: paging.next! }))}>
                <span>Next</span>
              </button>
            ) : null}
          </div>
        </>
      ) : null}
    </section>
  );
}
