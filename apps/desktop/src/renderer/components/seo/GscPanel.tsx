import { useSheetStatus } from './sheet-status';
import { GscInspectionCard } from './GscInspectionCard';
import { useRef, useState, useSyncExternalStore, type KeyboardEvent, type RefObject } from 'react';
import type { TabState } from '@app/specs/browser.spec';
import type { GscPerformanceRow, GscQueryRow } from '@app/specs/gsc.schema';
import {
  GSC_CHART,
  GSC_DEVICE_LABELS,
  GSC_DEVICE_ORDER,
  GSC_FILTER_TEXT,
  GSC_METRIC_LABELS,
  GSC_PANEL_TEXT,
  GSC_RANGE_MONTHS,
  GSC_RANGE_PRESET_LABELS,
  GSC_SCOPE_LABELS,
  GSC_SCOPE_SEGMENTS,
  type GscMonthPreset,
  type GscPanelAction,
  type GscPanelMetric,
} from '@app/specs/gsc-panel.spec';
import { GSC_DEVICES, GSC_QUERY_SCOPES, GSC_RANGE_DAYS, type GscDateRange, type GscDevice } from '@app/specs/gsc.spec';
import { pageRefOf } from '@app/specs/page-ref.spec';
import { chartModel } from '../../gsc-chart';
import { gscPaletteSources } from '../../gsc-palette';
import {
  datesLabel,
  formatDay,
  formatMetric,
  gscCalendarBounds,
  gscPanelView,
  gscPrefs,
  gscReadRequest,
  hasFilters,
  reportedDays,
  type GscPanelView,
  type GscPrefs,
  type GscTile,
} from '../../gsc-view';
import { useFocusKept } from '../../hooks/useFocusKept';
import { useGscData } from '../../hooks/useGscData';
import { ChevronIcon, ReloadIcon } from '../../icons';
import { registerPaletteActions } from '../../palette/registry';
import { useGscStatus } from '../../settings-hooks';
import { requestSettings } from '../../settings-open';
import { GscCalendar, localeWeekStart } from './GscCalendar';
import { GscIcon } from './gsc-icons';
import { PageText } from './parts';
import { SheetCard, useKept } from './SheetSection';
import '../../gsc-panel.css';

// The Search Console panel (Phase 4 Task 10; spec `gsc-panel.spec.ts`; acceptance `gsc-panel.feature.md`):
// the active tab's page (or its whole property) over 7, 28 or 90 days, the last 3 to 16 months or a
// custom range (Phase 9: a calendar, `GscCalendar.tsx`), optionally for one country and one device —
// totals, a frost-drawn line chart of one metric, and the top queries. It reads only while it is shown
// (it is mounted only while the sidebar is open on it), and only once main says Search Console is
// configured and connected (it is not gated: no frost account or plan). Connect happens in Settings (it
// needs a click there). The chart is SVG attributes only (no `style=`: strict CSP); queries, country
// names and the property are inert text.

// The command palette's Search Console actions (`gsc-palette.ts`), once per module instance.
const unregisterPaletteActions = registerPaletteActions(
  ...gscPaletteSources({
    scope: () => gscPrefs.get().scope,
    setScope: (scope) => gscPrefs.set({ scope }),
    filtered: () => hasFilters(gscPrefs.get()),
    clearFilters: () => gscPrefs.clearFilters(),
  }),
);
import.meta.hot?.dispose(unregisterPaletteActions);

const MONTH_PRESETS = Object.keys(GSC_RANGE_MONTHS) as GscMonthPreset[];
const WEEK_START = localeWeekStart();
const isDevice = (value: string): value is GscDevice => (GSC_DEVICES as readonly string[]).includes(value);

function RangeChoices({ prefs, range, calendar, onRange, onCalendar }: { readonly prefs: GscPrefs; readonly range: GscDateRange; readonly calendar: boolean; readonly onRange: () => void; readonly onCalendar: () => void }) {
  const custom = prefs.range === 'custom' && prefs.custom !== null;
  return (
    <>
      <div className="seo-chips" role="group" aria-label={GSC_FILTER_TEXT.rangeLabel} data-testid="gsc-ranges">
        {[...GSC_RANGE_DAYS, ...MONTH_PRESETS].map((preset) => (
          <button
            key={preset}
            type="button"
            className="seo-chip-button"
            data-testid="gsc-range"
            data-days={preset}
            aria-pressed={prefs.range === preset}
            onClick={() => {
              gscPrefs.set({ range: preset });
              onRange();
            }}
          >
            {GSC_RANGE_PRESET_LABELS[preset]}
          </button>
        ))}
      </div>
      {/* The calendar opens only from this button: "Custom range…", or the picked dates once set. */}
      <button
        type="button"
        className="seo-chip-button gsc-dates"
        data-testid="gsc-custom-range"
        aria-haspopup="dialog"
        aria-expanded={calendar}
        data-active={custom ? 'true' : undefined}
        aria-label={custom ? `${GSC_FILTER_TEXT.customButton}: ${formatDay(range.start)} – ${formatDay(range.end)}` : undefined}
        onClick={onCalendar}
      >
        {custom ? datesLabel(range, Date.now()) : GSC_FILTER_TEXT.customOption}
      </button>
    </>
  );
}

function FilterControls({ prefs, view }: { readonly prefs: GscPrefs; readonly view: GscPanelView }) {
  const country = useRef<HTMLSelectElement>(null);
  return (
    <div className="gsc-filter-row" role="group" aria-label="Filters" data-testid="gsc-filters">
      <select
        ref={country}
        className="seo-select gsc-select"
        data-testid="gsc-country"
        aria-label={GSC_FILTER_TEXT.countryLabel}
        data-active={prefs.country === null ? undefined : 'true'}
        aria-busy={view.countriesNote === GSC_FILTER_TEXT.countriesPending}
        value={prefs.country ?? ''}
        onChange={(event) => gscPrefs.set({ country: event.target.value === '' ? null : event.target.value })}
      >
        <option value="">{GSC_FILTER_TEXT.allCountries}</option>
        {view.countriesNote === null ? null : (
          <option value="note" disabled>
            {view.countriesNote}
          </option>
        )}
        {view.countryOptions.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <select
        className="seo-select gsc-select"
        data-testid="gsc-device"
        aria-label={GSC_FILTER_TEXT.deviceLabel}
        data-active={prefs.device === null ? undefined : 'true'}
        value={prefs.device ?? ''}
        onChange={(event) => {
          const value = event.target.value;
          gscPrefs.set({ device: isDevice(value) ? value : null });
        }}
      >
        <option value="">{GSC_FILTER_TEXT.allDevices}</option>
        {GSC_DEVICE_ORDER.map((device) => (
          <option key={device} value={device}>
            {GSC_DEVICE_LABELS[device]}
          </option>
        ))}
      </select>
      {view.filtered ? (
        <button
          type="button"
          className="seo-chip-button gsc-clear"
          data-testid="gsc-clear-filters"
          onClick={() => {
            gscPrefs.clearFilters();
            // The button goes away: focus stays in the filters.
            country.current?.focus();
          }}
        >
          {GSC_FILTER_TEXT.clear}
        </button>
      ) : null}
    </div>
  );
}

/** Which choices show under the controls' two lines. */
type OpenChoices = 'range' | 'filters' | null;

function Controls({ prefs, view }: { readonly prefs: GscPrefs; readonly view: GscPanelView }) {
  const [open, setOpen] = useState<OpenChoices>(null);
  const [calendar, setCalendar] = useState(false);
  const rangeButton = useRef<HTMLButtonElement>(null);
  const filterButton = useRef<HTMLButtonElement>(null);
  const site = view.property?.siteUrl ?? null;
  const preset = prefs.range === 'custom' && prefs.custom === null ? GSC_FILTER_TEXT.rangeLabel : GSC_RANGE_PRESET_LABELS[prefs.range];
  const country = view.countryOptions.find((option) => option.value === prefs.country)?.label ?? prefs.country ?? GSC_FILTER_TEXT.allCountries;
  const device = prefs.device ? GSC_DEVICE_LABELS[prefs.device] : GSC_FILTER_TEXT.allDevices.toLowerCase();
  const toggle = (choices: OpenChoices) => {
    setCalendar(false);
    setOpen((now) => (now === choices ? null : choices));
  };
  // Escape closes the choices the focus is in, and gives it back to their button.
  const closes = (button: RefObject<HTMLButtonElement | null>) => (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    setOpen(null);
    button.current?.focus();
  };
  return (
    <div className="gsc-controls">
      <div className="gsc-top">
        <div className="seo-segmented" role="group" aria-label="Scope" data-testid="gsc-scopes">
          {GSC_QUERY_SCOPES.map((scope) => (
            <button
              key={scope}
              type="button"
              className="seo-segment"
              data-testid="gsc-scope"
              data-scope={scope}
              aria-label={GSC_SCOPE_LABELS[scope]}
              aria-pressed={prefs.scope === scope}
              title={scope === 'property' && site ? site : undefined}
              onClick={() => gscPrefs.set({ scope })}
            >
              {GSC_SCOPE_SEGMENTS[scope]}
            </button>
          ))}
        </div>
        <button ref={rangeButton} type="button" className="panel-button gsc-range-button" data-testid="gsc-range-select" aria-expanded={open === 'range'} aria-controls="gsc-range-choices" onClick={() => toggle('range')}>
          <span>
            <span className="visually-hidden">{preset}, </span>
            {datesLabel(view.period, Date.now())}
          </span>
          <ChevronIcon />
        </button>
        {calendar ? (
          <div className="gsc-cal-pop">
            <GscCalendar
              bounds={gscCalendarBounds(Date.now())}
              value={prefs.range === 'custom' ? prefs.custom : null}
              weekStart={WEEK_START}
              onPick={(custom) => gscPrefs.set({ range: 'custom', custom })}
              onClose={() => setCalendar(false)}
              returnFocus={rangeButton.current}
            />
          </div>
        ) : null}
      </div>
      <div className="gsc-line-two">
        {site ? (
          <p className="gsc-property" data-testid="gsc-property" data-kind={view.property!.kind}>
            <span className="visually-hidden">Property </span>
            <PageText value={site} testId="gsc-property-site" />
          </p>
        ) : null}
        <button ref={filterButton} type="button" className="gsc-filter-button" data-testid="gsc-filter-summary" aria-expanded={open === 'filters'} aria-controls="gsc-filter-choices" data-active={view.filtered ? 'true' : undefined} onClick={() => toggle('filters')}>
          <span className="visually-hidden">Filters: </span>
          <span className="gsc-filter-words">
            <bdi>{country}</bdi>, {device}
          </span>
          <ChevronIcon />
        </button>
      </div>
      <div className="gsc-choices" id="gsc-range-choices" hidden={open !== 'range'} onKeyDown={closes(rangeButton)}>
        <RangeChoices
          prefs={prefs}
          range={view.period}
          calendar={calendar}
          onRange={() => {
            setOpen(null);
            rangeButton.current?.focus();
          }}
          onCalendar={() => {
            setOpen(null);
            setCalendar((shown) => !shown);
          }}
        />
      </div>
      <div className="gsc-choices" id="gsc-filter-choices" hidden={open !== 'filters'} onKeyDown={closes(filterButton)}>
        <FilterControls prefs={prefs} view={view} />
        {site ? (
          <p className="gsc-property-whole" data-testid="gsc-property-whole">
            Property <bdi className="seo-mono">{site}</bdi>
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Notice({ view, onAction }: { readonly view: GscPanelView; readonly onAction: (action: GscPanelAction) => void }) {
  const notice = view.notice!;
  return (
    <section className="gsc-notice" data-testid="gsc-notice" data-state={view.state} role="status">
      <span className="gsc-notice-art" aria-hidden="true">
        <GscIcon />
      </span>
      <p className="gsc-notice-title" tabIndex={-1} data-testid="gsc-notice-title">
        {notice.title}
      </p>
      <p className="gsc-notice-message" data-testid="gsc-notice-message">
        {notice.message}
      </p>
      {notice.action ? (
        <button type="button" className="panel-button panel-button-primary gsc-notice-button" data-testid="gsc-action" data-action={notice.action} onClick={() => onAction(notice.action!)}>
          {notice.action === 'retry' ? <ReloadIcon /> : null}
          <span>{notice.actionLabel}</span>
        </button>
      ) : null}
    </section>
  );
}

function Loading() {
  return (
    <div className="gsc-loading" data-testid="gsc-loading" aria-busy="true">
      <span className="visually-hidden">{GSC_PANEL_TEXT.loading}</span>
      <div className="gsc-tiles" aria-hidden="true">
        {[0, 1, 2, 3].map((n) => (
          <span key={n} className="seo-skeleton-block gsc-skeleton-tile" />
        ))}
      </div>
      <span className="seo-skeleton-block gsc-skeleton-chart" aria-hidden="true" />
    </div>
  );
}

function Tiles({ tiles, through }: { readonly tiles: readonly GscTile[]; readonly through: string | null }) {
  return (
    <div className="gsc-tiles" role="group" aria-label={through ? `Totals, ${through.replace('Through', 'through')} (choose the chart's metric)` : "Totals (choose the chart's metric)"} data-testid="gsc-tiles">
      {tiles.map((tile) => (
        <button key={tile.metric} type="button" className="gsc-tile" data-testid="gsc-tile" data-metric={tile.metric} aria-pressed={tile.selected} title={tile.hint ? `${tile.label}, ${tile.hint}` : undefined} onClick={() => gscPrefs.set({ metric: tile.metric })}>
          <span className="gsc-tile-label">
            {tile.metric === 'position' ? (
              <>
                <span className="visually-hidden">Average </span>Position
              </>
            ) : (
              tile.label
            )}
          </span>
          <span className="gsc-tile-value" data-testid={`gsc-total-${tile.metric}`}>
            {tile.value}
          </span>
          {tile.hint ? <span className="visually-hidden">{tile.hint}</span> : null}
        </button>
      ))}
    </div>
  );
}

function Chart({ rows, metric, range }: { readonly rows: readonly GscPerformanceRow[]; readonly metric: GscPanelMetric; readonly range: GscDateRange }) {
  const model = chartModel(rows, metric, range);
  const { width, height, padLeft, padRight, padTop, padBottom } = GSC_CHART;
  const last = model.xTicks.length - 1;
  return (
    <figure className="gsc-chart" data-testid="gsc-chart" data-metric={metric} data-inverted={model.inverted}>
      <svg className="gsc-chart-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={model.summary} data-testid="gsc-chart-svg">
        {model.gap ? <rect className="gsc-gap" data-testid="gsc-gap" x={model.gap.x} y={padTop} width={model.gap.width} height={height - padTop - padBottom} rx="4" /> : null}
        {model.yTicks.map((tick) => (
          <g key={tick.value} className="gsc-y-tick" data-testid="gsc-y-tick" data-value={tick.value}>
            <line className="gsc-grid" x1={padLeft} x2={width - padRight} y1={tick.pos} y2={tick.pos} />
            <text className="gsc-axis-label" x={padLeft - 6} y={tick.pos} textAnchor="end" dominantBaseline="middle">
              {tick.label}
            </text>
          </g>
        ))}
        {model.xTicks.map((tick, i) => (
          <text key={tick.value} className="gsc-axis-label" data-testid="gsc-x-tick" x={tick.pos} y={height - 6} textAnchor={i === 0 ? 'start' : i === last ? 'end' : 'middle'}>
            {tick.label}
          </text>
        ))}
        {model.segments.map((d, i) => (
          <path key={i} className="gsc-line" data-testid="gsc-line" d={d} />
        ))}
        {model.marks.map((mark) => (
          <circle key={mark.date} className="gsc-dot" data-testid="gsc-dot" cx={mark.x} cy={mark.y} r="3.5" />
        ))}
        {model.gap?.label ? (
          <text className="gsc-gap-label" data-testid="gsc-gap-label" x={model.gap.x + model.gap.width / 2} y={(padTop + height - padBottom) / 2} textAnchor="middle" dominantBaseline="middle">
            {model.gap.label}
          </text>
        ) : null}
        {model.last ? (
          <text className="gsc-last" data-testid="gsc-last" x={model.last.x} y={model.last.y} textAnchor={model.last.anchor}>
            {model.last.label}
          </text>
        ) : null}
      </svg>
      {/* A table never shrinks to the 1px box itself: its wrapper is the hidden one. */}
      <div className="visually-hidden">
        <table data-testid="gsc-chart-table">
          <caption>{GSC_METRIC_LABELS[metric]} per day</caption>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">{GSC_METRIC_LABELS[metric]}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.date} data-testid="gsc-chart-row" data-date={row.date} data-value={row[metric]}>
                <td>{formatDay(row.date)}</td>
                <td>{formatMetric(metric, row[metric])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

const QUERY_COLUMNS: readonly { readonly metric: GscPanelMetric; readonly head: string; readonly title?: string; readonly fullOnly?: boolean }[] = [
  { metric: 'clicks', head: 'Clicks' },
  { metric: 'impressions', head: 'Impr.', title: GSC_METRIC_LABELS.impressions },
  { metric: 'ctr', head: 'CTR', fullOnly: true },
  { metric: 'position', head: 'Pos.', title: GSC_METRIC_LABELS.position },
];

function QueryTable({ rows, full }: { readonly rows: readonly GscQueryRow[]; readonly full: boolean }) {
  const columns = QUERY_COLUMNS.filter((column) => full || !column.fullOnly);
  return (
    <table className="gsc-queries-table" data-full={full} aria-labelledby="gsc-queries-title">
      <thead>
        <tr>
          <th scope="col">Query</th>
          {columns.map(({ metric, head, title }) => (
            <th key={metric} scope="col" className="gsc-num" data-metric={metric}>
              {title ? <abbr title={title}>{head}</abbr> : head}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i} data-testid="gsc-query-row">
            <th scope="row" className="gsc-query">
              <bdi data-testid="gsc-query-text">{row.query}</bdi>
            </th>
            {columns.map(({ metric }) => (
              <td key={metric} className="gsc-num" data-testid={`gsc-query-${metric}`}>
                {formatMetric(metric, row[metric])}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Queries({ queries }: { readonly queries: NonNullable<GscPanelView['queries']> }) {
  const [full, setFull] = useKept('gsc-full-table', false);
  const rows: readonly GscQueryRow[] = queries.status === 'ok' ? queries.rows : [];
  return (
    <section className="sheet-card gsc-queries" data-testid="gsc-queries">
      <header className="gsc-queries-head">
        <h3 className="seo-section-title" id="gsc-queries-title">
          {rows.length > 1 ? `Top ${rows.length} queries` : 'Top queries'}
        </h3>
        {rows.length > 0 ? (
          <button type="button" className="seo-chip-button" aria-pressed={full} onClick={() => setFull(!full)}>
            Full table
          </button>
        ) : null}
      </header>
      {queries.status === 'unavailable' ? (
        <p className="gsc-muted" data-testid="gsc-queries-unavailable">
          {queries.message}
        </p>
      ) : rows.length === 0 ? (
        <p className="gsc-muted">{GSC_PANEL_TEXT.noQueries}</p>
      ) : full ? (
        <div className="query-scroll" tabIndex={0} role="region" aria-label="All query metrics">
          <QueryTable rows={rows} full />
        </div>
      ) : (
        <QueryTable rows={rows} full={false} />
      )}
    </section>
  );
}

/** Under the chart: how many days it has, why not more, the dates and what a lower position means. */
function DataNote({ view, rows }: { readonly view: GscPanelView; readonly rows: readonly GscPerformanceRow[] }) {
  const reported = reportedDays(rows, view.range);
  return (
    <p className="gsc-note">
      {view.earlier === null ? null : (
        <>
          <strong data-testid="gsc-earlier">{view.earlier}</strong>{' '}
        </>
      )}
      <strong data-testid="gsc-reported">{reported.text}</strong> {reported.why ? `${reported.why} ` : null}
      <span className="gsc-freshness" data-testid="gsc-freshness">
        {view.freshness}
      </span>{' '}
      {GSC_PANEL_TEXT.positionNote}
    </p>
  );
}

/** Where focus goes when its control does ("Try again" as the read starts): the range, which stays while anything is read, else what the panel says. */
function focusAfter(panel: HTMLElement | null, near: Element): HTMLElement | null | undefined {
  // The calendar moves its own focus.
  if (near.closest('.gsc-cal-pop')) return null;
  return panel?.querySelector<HTMLElement>('.gsc-range-button') ?? panel?.querySelector<HTMLElement>('.gsc-notice-title, .gsc-inspection-title');
}

export function GscPanel({ tab, inspection, auditCanonical }: { readonly inspection?: boolean; readonly auditCanonical?: string | null; readonly tab: TabState | undefined }) {
  const gsc = useGscStatus();
  const prefs = useSyncExternalStore(gscPrefs.subscribe, gscPrefs.get);
  const base = { gsc, url: tab?.url ?? '', prefs, answers: null, pending: false, now: Date.now() };
  const { answers, answered, pending, countries, countriesPending, retry } = useGscData(inspection ? null : gscReadRequest(base));
  const view = gscPanelView({ ...base, answers, answered, pending, countries, countriesPending });
  const panel = useRef<HTMLDivElement>(null);
  useFocusKept(panel, (near) => focusAfter(panel.current, near));
  useSheetStatus(
    inspection
      ? 'URL Inspection'
      : view.pending || view.state === 'loading'
        ? 'Reading performance…'
        : view.state === 'data'
          ? `${GSC_SCOPE_LABELS[prefs.scope]} · ${GSC_METRIC_LABELS[prefs.metric]}`
          : (view.notice?.title ?? 'No data'),
  );
  if (inspection && tab)
    return (
      <div ref={panel} className="gsc" data-testid="gsc-panel">
        <h3 className="seo-section-title gsc-inspection-title" tabIndex={-1}>
          URL Inspection
        </h3>
        <GscInspectionCard kind="index" page={pageRefOf(tab)} auditCanonical={auditCanonical} />
      </div>
    );
  const act = (action: GscPanelAction) => {
    if (action === 'retry') retry();
    else requestSettings('search-console');
  };
  return (
    <div ref={panel} className="gsc" data-testid="gsc-panel" data-state={view.state} data-pending={view.pending} aria-busy={view.pending || view.state === 'loading'}>
      {view.controls ? <Controls prefs={prefs} view={view} /> : null}
      {view.state === 'loading' ? <Loading /> : null}
      {view.notice ? <Notice view={view} onAction={act} /> : null}
      {view.state === 'data' && view.tiles && view.rows ? (
        <div className="gsc-data">
          <SheetCard>
            <Tiles tiles={view.tiles} through={view.through} />
            <Chart rows={view.rows} metric={prefs.metric} range={view.range} />
            <DataNote view={view} rows={view.rows} />
          </SheetCard>
          {view.queries ? <Queries queries={view.queries} /> : null}
        </div>
      ) : view.freshness ? (
        <p className="gsc-freshness" data-testid="gsc-freshness">
          {view.freshness}
        </p>
      ) : null}
    </div>
  );
}
