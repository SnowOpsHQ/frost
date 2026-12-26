import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import {
  EXPORT_REDACTION_HINT,
  EXPORT_URLS_REDACTED_NOTE,
  NETWORK_EXPORT_FORMATS,
  NETWORK_EXPORT_LABELS,
  NETWORK_LIMITS,
  NETWORK_RESOURCE_TYPES,
  NETWORK_SEARCH_MAX_CHARS,
  NETWORK_TYPE_LABELS,
  ROBOTS_VERDICTS,
  type NetworkEntry,
  type NetworkExportResult,
  type NetworkHeader,
  type NetworkHeadersAnswer,
  type NetworkLogAnswer,
  type NetworkTypeFilter,
} from '@app/specs/devtools.spec';
import { filterNetwork, formatBytes, formatDuration, hostOf, isFailed, mergeRows, networkTypes, NO_NETWORK_FILTER, requestMark, requestName, ROBOTS_VERDICT_LABELS, statusLabel, waterfall, WATERFALL_WIDTH, type NetworkFilter } from '../../devtools-view';
import { rowGroups, useDrawnRows } from '../../hooks/useDrawnRows';
import { useDocumentMessage, useOneLoad } from '../../hooks/useDevtools';
import { CloseIcon } from '../../icons';
import { formatCount } from '../../seo-view';
import { Chip, ChipGroup } from '../Chips';
import { TABLE_MARKS } from '../StatusMark';
import { devtoolsApi } from './api';
import type { DevtoolsPanelProps } from './DevtoolsDrawer';

// The Network tab (spec `devtools.feature.md`, Network): the active tab's requests as main recorded
// them (masked: secret headers are `•••`, bodies never captured), filters, and a waterfall drawn
// with SVG `<rect>` attributes (never `style=`). Every URL and header is inert text. The list is
// fetched incrementally (rows changed since the last cursor, no headers, `mergeRows`); a row's
// headers are fetched only when the user opens it (`devtools.requestHeaders`). Export (Phase 11 Task
// 4): the chrome names the tab and the format only; main builds the file from its own log, redacts
// its URLs (best effort, as the menu says) and saves it where the user chose in its own dialog.

const EXPORT_MESSAGES: Readonly<Record<NetworkExportResult, string>> = {
  saved: 'Saved.',
  cancelled: 'Nothing was saved.',
  empty: 'There are no requests to export.',
  failed: 'Couldn’t save the file.',
};

/** The Export menu: a row under the toolbar with one button per format, the redaction note and its hint. */
function ExportMenu({ tabId, onDone }: { readonly tabId: number; readonly onDone: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const run = async (format: (typeof NETWORK_EXPORT_FORMATS)[number]) => {
    setBusy(true);
    const result = await devtoolsApi.exportNetwork(tabId, format);
    setBusy(false);
    onDone(result === null ? EXPORT_MESSAGES.failed : EXPORT_MESSAGES[result]);
  };
  return (
    <div className="devtools-export-menu" role="group" aria-label="Export the network log" data-testid="devtools-network-export-menu">
      {NETWORK_EXPORT_FORMATS.map((format) => (
        <button key={format} type="button" className="devtools-button" data-testid="devtools-network-export-format" data-format={format} disabled={busy} onClick={() => void run(format)}>
          {NETWORK_EXPORT_LABELS[format]}
        </button>
      ))}
      <span className="devtools-muted" data-testid="devtools-network-export-note">
        {EXPORT_URLS_REDACTED_NOTE} {EXPORT_REDACTION_HINT} Bodies are never recorded.
      </span>
    </div>
  );
}

type ReadyLog = Extract<NetworkLogAnswer, { status: 'ready' }>;

/** The tab's rows, merged from incremental answers whenever `version` changes; the last answer's counts beside them. */
function useNetworkRows(tabId: number, documentSeq: number, version: number): { readonly rows: readonly NetworkEntry[]; readonly meta: ReadyLog | null } {
  const [state, setState] = useState<{ readonly tabId: number; readonly rows: readonly NetworkEntry[]; readonly meta: ReadyLog | null }>({ tabId, rows: [], meta: null });
  const cursor = useRef({ tabId, rev: 0, rows: [] as readonly NetworkEntry[] });
  useOneLoad(`${tabId}:${documentSeq}`, String(version), async (live) => {
    if (cursor.current.tabId !== tabId) cursor.current = { tabId, rev: 0, rows: [] };
    // Pages until main has nothing more (`more`), each merged into what the chrome holds.
    for (let page = 0; page < 20 && live(); page++) {
      const answer = await devtoolsApi.network(tabId, cursor.current.rev);
      if (!live() || answer === null || answer.status !== 'ready') return;
      const rows = mergeRows(cursor.current.rows, answer);
      cursor.current = { tabId, rev: answer.rev, rows };
      setState({ tabId, rows, meta: answer });
      if (!answer.more) return;
    }
  });
  return state.tabId === tabId ? state : { rows: [], meta: null };
}

function Headers({ title, headers, omitted, testId }: { readonly title: string; readonly headers: readonly NetworkHeader[]; readonly omitted: number; readonly testId: string }) {
  return (
    <div className="devtools-headers" data-testid={testId}>
      <h3 className="devtools-subhead">{title}</h3>
      {headers.length === 0 ? <p className="devtools-muted">None recorded.</p> : null}
      <dl className="devtools-header-list">
        {headers.map((h, i) => (
          <div key={`${h.name}-${i}`} className="devtools-header" data-testid="devtools-header" data-name={h.name} data-masked={h.masked}>
            <dt>{h.name}</dt>
            <dd title={h.masked ? 'frost never stores this header’s value' : undefined}>
              <bdi>{h.value}</bdi>
              {h.truncated ? <span className="devtools-muted"> (cut)</span> : null}
            </dd>
          </div>
        ))}
      </dl>
      {omitted > 0 ? <p className="devtools-muted">{omitted === 1 ? '1 other header not kept.' : `${omitted} other headers not kept.`}</p> : null}
    </div>
  );
}

/** The open row's headers, fetched on demand (again when the row changes). */
function useRowHeaders(tabId: number, entry: NetworkEntry): NetworkHeadersAnswer | null {
  const [answer, setAnswer] = useState<{ readonly key: number; readonly value: NetworkHeadersAnswer } | null>(null);
  useEffect(() => {
    let live = true;
    void devtoolsApi.requestHeaders(tabId, entry.key).then((value) => {
      if (live && value !== null) setAnswer({ key: entry.key, value });
    });
    return () => {
      live = false;
    };
  }, [tabId, entry.key, entry.rev]);
  return answer?.key === entry.key ? answer.value : null;
}

function Details({ tabId, entry, onClose }: { readonly tabId: number; readonly entry: NetworkEntry; readonly onClose: () => void }) {
  const headers = useRowHeaders(tabId, entry);
  return (
    <div className="devtools-details" data-testid="devtools-network-details" role="region" aria-label="Request details" tabIndex={0}>
      <div className="devtools-details-head">
        <p className="devtools-details-url">
          <span className="devtools-method">{entry.method}</span> <bdi>{entry.url}</bdi>
          {entry.urlTruncated ? <span className="devtools-muted"> (cut)</span> : null}
        </p>
        <button type="button" className="tool devtools-close" aria-label="Close request details" title="Close request details (Esc)" onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
      {entry.redirectTo !== null ? (
        <p className="devtools-muted">
          Redirected to <bdi>{entry.redirectTo}</bdi>
        </p>
      ) : null}
      {entry.error !== null ? <p className="devtools-error-text">{entry.error}</p> : null}
      {headers === null ? (
        <p className="devtools-muted">Loading headers…</p>
      ) : headers.status !== 'ready' ? (
        <p className="devtools-muted">This request is no longer in the log.</p>
      ) : (
        <>
          <Headers title="Request headers" headers={headers.requestHeaders} omitted={headers.omittedRequestHeaders} testId="devtools-request-headers" />
          <Headers title="Response headers" headers={headers.responseHeaders} omitted={headers.omittedResponseHeaders} testId="devtools-response-headers" />
          {headers.headersDropped ? <p className="devtools-notice-inline">Some headers weren’t kept: the log’s memory budget was full.</p> : null}
        </>
      )}
      <p className="devtools-muted">Bodies are never recorded.</p>
    </div>
  );
}

/**
 * Shows the type chips while they fit beside the rest of the toolbar, else the select (`data-select`,
 * `devtools.css`), whatever types the log holds. Measured on the chips themselves (`data-measure`), with
 * the select still drawn, so its open list and its focus stay.
 */
function useChipsOrSelect(box: RefObject<HTMLDivElement | null>, labels: string): void {
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      el.setAttribute('data-measure', '');
      const select = el.scrollWidth > el.clientWidth;
      el.removeAttribute('data-measure');
      if (select === el.hasAttribute('data-select')) return;
      const focused = el.contains(document.activeElement);
      el.toggleAttribute('data-select', select);
      if (focused) el.querySelector<HTMLElement>(select ? 'select' : '[aria-pressed="true"]')?.focus();
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(fit);
    observer.observe(el.parentElement!);
    return () => observer.disconnect();
  }, [box, labels]);
}

const typeLabel = (type: NetworkTypeFilter, all: string) => (type === 'all' ? all : NETWORK_TYPE_LABELS[type]);

// A log repeats these small, fixed vocabularies in every group. Only the
// label definitions live outside the log, never an address or request.
const TYPE_CELLS = new Map(NETWORK_RESOURCE_TYPES.map((type) =>
  [type, <td data-testid="devtools-network-type-cell">{NETWORK_TYPE_LABELS[type]}</td>],
));
const ROBOTS_CELLS = new Map(ROBOTS_VERDICTS.map((verdict) =>
  [verdict, <td className={`devtools-robots-${verdict}`}>{ROBOTS_VERDICT_LABELS[verdict]}</td>],
));

// Filtering and new requests can change the waterfall without changing the request.
const RequestCells = memo(function RequestCells({ entry, pageHost, selected }: {
  readonly entry: NetworkEntry;
  readonly pageHost: string;
  readonly selected: boolean;
}) {
  const { host, folder, name } = requestName(entry.url, pageHost);
  // The row's click (bubbled): selects it, shows its headers.
  const button = (
    <button type="button" className="devtools-row-button" data-testid="devtools-network-name" aria-expanded={selected}>
      <bdi className="devtools-path">
        <span className="devtools-path-folder" data-long={host.length + folder.length > 4}>
          {entry.method === 'GET' ? '' : `${entry.method} `}
          {host}
          {folder}
        </span>
        <span className="devtools-path-name">{name}</span>
      </bdi>
    </button>
  );
  return (
    <>
      <td className="devtools-status" data-testid="devtools-network-status">
        {TABLE_MARKS[requestMark(entry)]}
        {statusLabel(entry)}
      </td>
      <td title={entry.url}>
        {entry.thirdParty || entry.fromCache ? (
          <span className="devtools-name">
            {button}
            {entry.thirdParty ? <span className="devtools-name-note">Third-party</span> : null}
            {entry.fromCache ? <span className="devtools-name-note">Cached</span> : null}
          </span>
        ) : (
          button
        )}
      </td>
      {TYPE_CELLS.get(entry.type)}
      <td>{formatBytes(entry.size)}</td>
      <td>{formatDuration(entry.durationMs)}</td>
      {ROBOTS_CELLS.get(entry.robots)}
    </>
  );
});

/** One request. Memoised: a log holds up to 2,000 rows, and most stay as they are when it changes. */
const NetworkRow = memo(function NetworkRow({
  entry,
  pageHost,
  selected,
  hidden,
  barX,
  barWidth,
  onSelect,
}: {
  readonly entry: NetworkEntry;
  readonly pageHost: string;
  readonly selected: boolean;
  readonly hidden: boolean;
  readonly barX: number;
  readonly barWidth: number;
  readonly onSelect: (key: number) => void;
}) {
  // A hidden request usually keeps its original coordinates. A new log
  // entry can change the colour even at the same position and length.
  const { failed, bar } = useMemo(() => ({
    failed: isFailed(entry),
    bar: (
      <td>
        <svg className="devtools-waterfall" viewBox={`0 0 ${WATERFALL_WIDTH} 10`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
          <rect className={`devtools-bar devtools-bar-${entry.state}`} x={barX} y={2} width={barWidth} height={6} />
        </svg>
      </td>
    ),
  }), [entry, barX, barWidth]);
  return (
    <tr
      className={selected ? 'devtools-row devtools-row-selected' : failed ? 'devtools-row devtools-row-failed' : 'devtools-row'}
      hidden={hidden}
      data-testid={hidden ? undefined : 'devtools-network-row'}
      data-type={entry.type}
      data-status={entry.status ?? ''}
      data-third-party={entry.thirdParty}
      data-failed={failed}
      data-robots={entry.robots}
      aria-selected={selected}
      onClick={() => onSelect(entry.key)}
    >
      <RequestCells entry={entry} pageHost={pageHost} selected={selected} />
      {bar}
    </tr>
  );
});

// While a filter is active only groups with a match need the new scale.
// Unmatched requests keep their original coordinates for the next reset.
const NetworkRows = memo(function NetworkRows({ entries, pageHost, selected, onSelect, full, bars }: {
  readonly entries: readonly NetworkEntry[];
  readonly pageHost: string;
  readonly selected: number | null;
  readonly onSelect: (key: number) => void;
  readonly full: ReturnType<typeof waterfall>;
  readonly bars: ReturnType<typeof waterfall> | null;
}) {
  return (
    <tbody>
      {entries.map((entry) => {
        const match = bars?.get(entry.key);
        const bar = match ?? full.get(entry.key)!;
        return <NetworkRow key={entry.key} entry={entry} hidden={!match} pageHost={pageHost} selected={entry.key === selected} barX={bar.x} barWidth={bar.width} onSelect={onSelect} />;
      })}
    </tbody>
  );
});

const NetworkTable = memo(function NetworkTable({ entries, shown, pageHost, selected, onSelect }: {
  readonly entries: readonly NetworkEntry[];
  readonly shown: readonly NetworkEntry[];
  readonly pageHost: string;
  readonly selected: number | null;
  readonly onSelect: (key: number) => void;
}) {
  const retained = useDrawnRows(entries, shown);
  const groups = useMemo(() => rowGroups(retained), [retained]);
  const full = useMemo(() => waterfall(retained), [retained]);
  const bars = useMemo(() => shown === retained ? full : waterfall(shown), [shown, retained, full]);
  if (!retained.length) return null;
  return (
    <div className="devtools-table-wrap" hidden={!shown.length}>
      <table className="devtools-table devtools-network-table" data-long={groups.length > 1 || undefined}>
        <thead>
          <tr>
            <th scope="col">Status</th>
            <th scope="col">Name</th>
            <th scope="col">Type</th>
            <th scope="col">Size</th>
            <th scope="col">Time</th>
            <th scope="col">robots.txt</th>
            <th scope="col">Waterfall</th>
          </tr>
        </thead>
        {groups.map((group, index) => (
          <NetworkRows
            key={index}
            entries={group}
            pageHost={pageHost}
            selected={selected !== null && group.some((entry) => entry.key === selected) ? selected : null}
            onSelect={onSelect}
            full={full}
            bars={bars === full || group.some((entry) => bars.has(entry.key)) ? bars : null}
          />
        ))}
      </table>
    </div>
  );
});

export function NetworkPanel({ tab, version }: DevtoolsPanelProps) {
  const { rows: entries, meta: log } = useNetworkRows(tab.id, tab.documentSeq, version);
  const [filter, setFilter] = useState<NetworkFilter>(NO_NETWORK_FILTER);
  const [selected, setSelected] = useState<number | null>(null);
  const shown = useMemo(() => filterNetwork(entries, filter), [entries, filter]);
  const types = useMemo(() => networkTypes(entries, filter.type), [entries, filter.type]);
  const typesBox = useRef<HTMLDivElement>(null);
  // The counts have tabular numerals. Re-measure only when a label changes width.
  useChipsOrSelect(typesBox, types.map(({ type, count }) => `${type}:${formatCount(count).length}`).join(','));
  const pageHost = hostOf(log?.pageUrl ?? '');
  const onSelect = useCallback((key: number) => setSelected((was) => (was === key ? null : key)), []);
  const chosen = selected === null ? undefined : shown.find((e) => e.key === selected);
  const split = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const selectedButton = () => split.current?.querySelector<HTMLButtonElement>('[aria-selected="true"] .devtools-row-button');
  const closeDetails = () => {
    (selectedButton() ?? search.current)?.focus();
    setSelected(null);
  };
  // The table's rows collection spans every tbody, including groups outside the viewport.
  const onRowKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target === search.current) {
      const first = split.current?.querySelector<HTMLButtonElement>('tr:not([hidden]) .devtools-row-button');
      if (event.key !== 'ArrowDown' || !first) return;
      event.preventDefault();
      first.focus();
      return;
    }
    const row = target.closest('tr');
    const rows = row?.closest('table')?.rows;
    if (!row || !rows) return;
    // Index zero is the sticky heading. Up from the first result returns to the field.
    const step = event.key === 'Home' || event.key === 'ArrowDown' ? 1 : -1;
    let to = event.key === 'Home' ? 1 : event.key === 'End' ? rows.length - 1 : row.rowIndex + step;
    while (rows[to]?.hidden) to += step;
    const next = to === 0 ? search.current : rows[to]?.querySelector('button');
    if (!next) return;
    event.preventDefault();
    next.focus();
  };
  // A request can have hundreds of rows after it. Its headers come next in the tab order.
  const onDetailsKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!chosen || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeDetails();
      return;
    }
    if (event.key !== 'Tab') return;
    const button = selectedButton();
    const pane = split.current?.querySelector<HTMLElement>('.devtools-details');
    if (!button || !pane || event.target !== (event.shiftKey ? pane : button)) return;
    event.preventDefault();
    (event.shiftKey ? button : pane).focus();
  };
  const set = (change: Partial<NetworkFilter>) => setFilter((was) => ({ ...was, ...change }));
  const preserve = log?.preserve === true;
  const [exportOpen, setExportOpen] = useState(false);
  const [exportStatus, setExportStatus] = useDocumentMessage(tab);

  return (
    <div className="devtools-network" data-testid="devtools-network" onKeyDown={onRowKey}>
      <div className="devtools-toolbar">
        <div className="devtools-types" ref={typesBox}>
          <ChipGroup label="Type">
            {types.map(({ type, count }) => (
              <Chip key={type} data-testid="devtools-network-type" data-type={type} pressed={type === filter.type} count={formatCount(count)} onClick={() => set({ type })}>
                {typeLabel(type, 'All')}
              </Chip>
            ))}
          </ChipGroup>
          {/* The chips' place where they don't fit, and in a narrow drawer (DEVTOOLS_NARROW_BELOW): devtools.css shows one of the two. */}
          <select data-testid="devtools-network-type-select" aria-label="Type" value={filter.type} onChange={(e) => set({ type: e.currentTarget.value as NetworkTypeFilter })}>
            {types.map(({ type, count }) => (
              <option key={type} value={type}>
                {typeLabel(type, 'All types')} ({formatCount(count)})
              </option>
            ))}
          </select>
        </div>
        <span className="devtools-rule" aria-hidden="true" />
        <ChipGroup label="Show only">
          <Chip data-testid="devtools-network-failed" pressed={filter.failed} onClick={() => set({ failed: !filter.failed })}>
            Failed
          </Chip>
          <Chip data-testid="devtools-network-third-party" pressed={filter.thirdParty} onClick={() => set({ thirdParty: !filter.thirdParty })}>
            Third-party
          </Chip>
        </ChipGroup>
        <input
          ref={search}
          type="search"
          className="devtools-search"
          data-testid="devtools-network-search"
          placeholder="Filter URLs"
          aria-label="Filter requests by URL or method"
          aria-keyshortcuts="ArrowDown"
          maxLength={NETWORK_SEARCH_MAX_CHARS}
          value={filter.search}
          onChange={(e) => set({ search: e.currentTarget.value })}
        />
        <span className="devtools-count">
          <span data-testid="devtools-network-count" aria-live="polite">
            {shown.length === entries.length ? null : (
              <>
                {shown.length} of {entries.length}
                <span className="devtools-count-noun"> requests</span>
              </>
            )}
          </span>
          <span data-testid="devtools-network-export-status" aria-live="polite">
            {exportStatus}
          </span>
        </span>
        <Chip data-testid="devtools-network-preserve" pressed={preserve} onClick={() => void devtoolsApi.setPreserveLog(tab.id, !preserve)}>
          Preserve log
        </Chip>
        <button
          type="button"
          className="devtools-button"
          data-testid="devtools-network-export"
          aria-expanded={exportOpen}
          onClick={() => {
            setExportOpen((was) => !was);
            setExportStatus('');
          }}
        >
          Export…
        </button>
      </div>
      {exportOpen ? (
        <ExportMenu
          tabId={tab.id}
          onDone={(message) => {
            setExportStatus(message);
            setExportOpen(false);
          }}
        />
      ) : null}
      {log && (log.notKept > 0 || log.dropped > 0 || log.overBudget.entries > 0 || log.overBudget.bytes > 0) ? (
        <p className="devtools-notice" data-testid="devtools-network-notice">
          {log.notKept > 0 ? `${log.notKept} earlier requests weren’t kept while the drawer was closed. Reload to record them all. ` : ''}
          {log.dropped > 0 ? `${log.dropped} more requests weren’t kept (the log keeps the first ${NETWORK_LIMITS.maxPerDocument.toLocaleString('en')} per page). ` : ''}
          {log.overBudget.entries > 0 || log.overBudget.bytes > 0
            ? `The log’s memory budget is full: ${log.overBudget.entries} requests and ${formatBytes(log.overBudget.bytes)} of headers and text weren’t kept.`
            : ''}
        </p>
      ) : null}
      <div className="devtools-split" ref={split} onKeyDown={onDetailsKey}>
        <NetworkTable entries={entries} shown={shown} pageHost={pageHost} selected={selected} onSelect={onSelect} />
        {shown.length > 0 ? null : entries.length === 0 ? (
          <p className="devtools-empty">No requests recorded yet. Reload the page to record its requests.</p>
        ) : (
          <div className="devtools-empty">
            <span>No requests match these filters.</span>
            <button
              type="button"
              className="devtools-button"
              onClick={() => {
                setFilter(NO_NETWORK_FILTER);
                search.current?.focus();
              }}
            >
              Clear filters
            </button>
          </div>
        )}
        {chosen ? <Details key={chosen.key} tabId={tab.id} entry={chosen} onClose={closeDetails} /> : null}
      </div>
    </div>
  );
}
