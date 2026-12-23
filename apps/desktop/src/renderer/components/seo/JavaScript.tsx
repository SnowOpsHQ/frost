import { useLayoutEffect, useRef, type ReactNode } from 'react';
import type { JavascriptComparison, JsFieldDiff, JsListDiff, JsListItem, SeoAudit } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { FETCH_DISCLOSURE } from '@app/specs/fetcher.spec';
import { pageRefOf, type PageStart } from '@app/specs/page-ref.spec';
import {
  JS_CRAWLER_NOTE,
  JS_FIELD_STATUS_LABELS,
  JS_PARTIAL_NOTE,
  SERVED_RETRYABLE_REASONS,
  SERVED_UNAVAILABLE_MESSAGES,
  type JsFieldStatus,
  type ServedUnavailableReason,
} from '@app/specs/seo-javascript.spec';
import { OpenTabIcon, PassCheck, ReloadIcon } from '../../icons';
import { actions, ipc } from '../../ipc';
import { useFocusFallback } from '../../hooks/usePanelParts';
import { javascriptPaletteSources } from '../../javascript-palette';
import { pageStartMessage } from '../../page-start';
import { registerPaletteActions } from '../../palette/registry';
import { formatCount, openProblem } from '../../seo-view';
import { Chip, ChipGroup } from '../Chips';
import { StatusMark } from '../StatusMark';
import { CutNote, Flash, PanelIssues, useFlash } from './actions';
import { JavascriptIcon } from './javascript-icons';
import { FactRow, PageText, Section } from './parts';
import { ShowMore } from './Schema';
import { SheetCard, SheetSection, useKept } from './SheetSection';
import { useSheetFlash } from './sheet-status';
import '../../seo-page.css';

// The JavaScript panel (acceptance `seo-javascript.feature.md`, Panel): the served HTML compared
// with the rendered page. Its state (pending, unavailable with the reason, identical, ready), how many
// fields match and what that means for crawlers, the `javascript` issues, every field on its line, what
// JavaScript added or removed (links, headings, structured data), and how the served HTML was fetched.
// Everything page- or server-derived is React text (`PageText`); URLs open only through "Open" buttons
// (`browser.openBackgroundTab`, http(s) only).

// The command palette's JavaScript actions (`javascript-palette.ts`), once per module instance.
const unregisterPaletteActions = registerPaletteActions(...javascriptPaletteSources({ refetchServed: (page) => ipc.javascript.refetchServed.mutate({ page }).catch((): PageStart => 'not-started') }));
import.meta.hot?.dispose(unregisterPaletteActions);

const CATEGORIES = ['javascript'] as const;
const RETRYABLE: ReadonlySet<ServedUnavailableReason> = new Set(SERVED_RETRYABLE_REASONS);
/** List entries shown before "Show more", and how many more each press shows. */
const FIRST_ROWS = 20;

const STATUS_TONE: Readonly<Record<JsFieldStatus, 'ok' | 'warn' | 'muted'>> = { same: 'ok', changed: 'warn', 'only-served': 'warn', 'only-rendered': 'warn', unknown: 'muted' };
/** Whether the field is known to differ: `unknown` is neither that nor a match. */
const differs = ({ status }: JsFieldDiff): boolean => status !== 'same' && status !== 'unknown';
/** What was counted: of a side not read to its end, at least that. */
const counted = (n: number, whole: boolean): string => `${formatCount(n)}${whole ? '' : '+'}`;

function Pill({ tone, children, testId }: { readonly tone: 'ok' | 'warn' | 'error' | 'muted'; readonly children: ReactNode; readonly testId?: string }) {
  return (
    <span className="seo-pill" data-tone={tone} data-testid={testId}>
      {children}
    </span>
  );
}

function RefetchButton({ tab, flash, onAsked }: { readonly tab: TabState; readonly flash: (message: string) => void; readonly onAsked: () => void }) {
  const say = useSheetFlash();
  return (
    <button
      type="button"
      className="panel-button seo-js-refetch"
      data-testid="seo-js-refetch"
      onClick={() => {
        onAsked();
        void ipc.javascript.refetchServed
          .mutate({ page: pageRefOf(tab) })
          .catch((): PageStart => 'not-started')
          .then((outcome) => (outcome === 'page-changed' ? say : flash)(pageStartMessage(outcome, 'Fetching the served HTML again', 'Could not fetch again')));
      }}
    >
      <ReloadIcon />
      <span>Fetch again without cookies</span>
    </button>
  );
}

/** The state card: pending, unavailable, identical or the verdict. */
function StateCard({ audit, tab, flash, onAsked }: { readonly audit: SeoAudit; readonly tab: TabState; readonly flash: (message: string) => void; readonly onAsked: () => void }) {
  const report = audit.javascript;
  if (report.status === 'pending') {
    return (
      <section tabIndex={-1} className="seo-verdict seo-js-state" data-verdict="pending" data-testid="seo-js-state" data-state="pending">
        <p className="seo-robots-pending">
          <span className="seo-robots-pending-dot" aria-hidden="true" />
          Fetching the page as the server sends it…
        </p>
      </section>
    );
  }
  if (report.status === 'unavailable') {
    const message = SERVED_UNAVAILABLE_MESSAGES[report.reason].replace('{status}', report.httpStatus === null ? '' : String(report.httpStatus));
    return (
      <section tabIndex={-1} className="seo-verdict seo-js-state" data-verdict="unavailable" data-testid="seo-js-state" data-state="unavailable" data-reason={report.reason}>
        <span className="seo-eyebrow">Served HTML unavailable</span>
        <p className="seo-verdict-summary" data-testid="seo-js-unavailable-message">
          {message}
        </p>
        {report.finalUrl ? <FactRow label="Answered by" value={report.finalUrl} mono /> : null}
        {RETRYABLE.has(report.reason) ? (
          <>
            <p className="seo-note">{FETCH_DISCLOSURE}</p>
            <RefetchButton tab={tab} flash={flash} onAsked={onAsked} />
          </>
        ) : null}
      </section>
    );
  }
  const matches = report.fields.filter((f) => f.status === 'same').length;
  const unknown = report.fields.filter((f) => f.status === 'unknown').length;
  return (
    <section tabIndex={-1} className="seo-section seo-js-state" data-verdict={`js-${report.verdict ?? 'unknown'}`} data-testid="seo-js-state" data-state={report.status} data-js-verdict={report.verdict ?? 'unknown'}>
      <div className="seo-verdict-head">
        <span className="seo-verdict-icon" aria-hidden="true">
          <JavascriptIcon />
        </span>
        <div className="seo-verdict-text">
          <span className="seo-eyebrow">Served HTML vs. rendered page</span>
          <h3 className="seo-verdict-label" data-testid="seo-js-verdict">
            {matches} of {report.fields.length} fields match{unknown === 0 ? '' : `, ${unknown} not read in full`}
          </h3>
        </div>
      </div>
      <CrawlerNote />
      {report.partial && (
        <p className="seo-js-note" data-tone="warn" data-testid="seo-js-partial">
          {JS_PARTIAL_NOTE}
        </p>
      )}
    </section>
  );
}

/** What the comparison means for crawlers. */
function CrawlerNote() {
  return (
    <p className="js-crawlers" data-testid="seo-js-crawler-note">
      {JS_CRAWLER_NOTE}
    </p>
  );
}

function ServedHtml({ report, tab, flash, onAsked }: { readonly report: JavascriptComparison; readonly tab: TabState; readonly flash: (message: string) => void; readonly onAsked: () => void }) {
  const { fetch } = report;
  const size = `${formatCount(fetch.bytes)} bytes${fetch.truncated ? ' (cut)' : ''}`;
  const time = `${formatCount(Math.round(fetch.durationMs))} ms`;
  return (
    <SheetCard>
      <SheetSection title="Served HTML" answer={{ text: `${fetch.status} · ${size} · ${time}`, status: null }} inline testId="seo-js-fetch">
        <dl className="seo-rows">
          <FactRow label="Status" value={String(fetch.status)} testId="seo-js-status" />
          <FactRow label="Fetched as" value={fetch.userAgent ?? 'frost’s own user agent'} testId="seo-js-user-agent" />
          <FactRow label="Answered by" value={fetch.finalUrl} mono />
          <FactRow label="Size" value={size} />
          <FactRow label="Redirects" value={formatCount(fetch.redirects)} />
          <FactRow label="Time" value={time} testId="seo-js-duration" />
        </dl>
        <p className="seo-js-note" data-testid="seo-js-disclosure">
          {FETCH_DISCLOSURE}
        </p>
        <RefetchButton tab={tab} flash={flash} onAsked={onAsked} />
      </SheetSection>
    </SheetCard>
  );
}

/** Fields whose value is an address or code. */
const MONO_FIELDS: ReadonlySet<JsFieldDiff['id']> = new Set(['canonical', 'og-url']);

/** Fields that count: none is 0, not "Not set", and of a side not read to its end what was counted is the least it has. */
const COUNT_FIELDS: ReadonlySet<JsFieldDiff['id']> = new Set(['word-count', 'links', 'headings', 'images', 'structured-data']);

function FieldValue({ field, side }: { readonly field: JsFieldDiff; readonly side: 'served' | 'rendered' }) {
  const value = field[side];
  const whole = side === 'served' ? field.servedWhole : field.renderedWhole;
  const counts = COUNT_FIELDS.has(field.id);
  if (value === null && !(counts && whole)) return <span className="seo-missing">{whole ? 'Not set' : 'Not read'}</span>;
  if (counts) return <span>{`${value ?? '0'}${whole ? '' : '+'}`}</span>;
  return (
    <>
      <PageText value={value!} lines={field.status === 'same' ? 1 : 2} className={MONO_FIELDS.has(field.id) ? 'seo-mono' : undefined} />
      {whole ? null : <span className="js-field-note">Read in part</span>}
    </>
  );
}

/** The two totals a field's one value leaves out; `null` when it says it all. */
function totalsNote(field: JsFieldDiff, { links, headings, structuredData }: JavascriptComparison): string | null {
  const both = (served: string, rendered: string) => (served === rendered ? served : `${served} served, ${rendered} rendered`);
  // Every link and its address: a page links to one address more than once. The count of links can be whole and their list not.
  if (field.id === 'links') {
    const addresses = both(counted(links.served, links.servedWhole), counted(links.rendered, links.renderedWhole));
    return `${addresses} different web ${addresses === '1' ? 'address' : 'addresses'}`;
  }
  const list = field.id === 'headings' ? headings : field.id === 'structured-data' ? structuredData : null;
  if (list === null || (formatCount(list.served) === (field.served ?? '0') && formatCount(list.rendered) === (field.rendered ?? '0'))) return null;
  return `${both(formatCount(list.served), formatCount(list.rendered))} compared`;
}

/** A field on one line: its value and a match mark, or an empty one when both sides read the same and not to their end. Else both sides and how they differ. */
function FieldRow({ field, report }: { readonly field: JsFieldDiff; readonly report: JavascriptComparison }) {
  const label = JS_FIELD_STATUS_LABELS[field.status];
  const oneLine = field.status === 'same' || (field.status === 'unknown' && field.served === field.rendered && field.servedWhole === field.renderedWhole);
  const { servedWords, renderedWords } = report.metrics;
  // Close enough to match, and not the same number.
  const close = field.status === 'same' && field.id === 'word-count' && servedWords !== renderedWords;
  const totals = totalsNote(field, report);
  const note = totals === null ? null : (
    <span className="js-field-note" data-testid="seo-js-totals">
      {totals}
    </span>
  );
  return (
    <li className="js-field" data-testid="seo-js-field" data-field={field.id} data-status={field.status} data-sides={oneLine ? 'one' : 'both'}>
      <span className="js-field-label">{field.label}</span>
      {oneLine ? (
        <>
          <span className="js-field-value">
            {close ? <span>{`${formatCount(servedWords)} served, ${formatCount(renderedWords)} rendered`}</span> : <FieldValue field={field} side="served" />}
            {note}
          </span>
          {field.status === 'same' ? <PassCheck /> : <StatusMark status="unchecked" />}
          <span className="visually-hidden">{label}</span>
        </>
      ) : (
        <>
          <span className="js-field-value">
            <Pill tone={STATUS_TONE[field.status]}>{label}</Pill>
          </span>
          <dl className="js-field-sides">
            <dt>Served</dt>
            <dd data-testid="seo-js-served-value">
              <FieldValue field={field} side="served" />
            </dd>
            <dt>Rendered</dt>
            <dd data-testid="seo-js-rendered-value">
              <FieldValue field={field} side="rendered" />
            </dd>
          </dl>
          {note}
        </>
      )}
    </li>
  );
}

/** Every compared field: the ones that differ, the ones not known, the ones that match. "Different" leaves only the first. */
function Fields({ report }: { readonly report: JavascriptComparison }) {
  const [only, setOnly] = useKept('js-different', false);
  const different = report.fields.filter(differs);
  const unknown = report.fields.filter((field) => field.status === 'unknown');
  const shown = only ? different : [...different, ...unknown, ...report.fields.filter((field) => field.status === 'same')];
  return (
    <section className="seo-section" aria-label="Compared fields" data-testid="seo-js-fields">
      <div className="js-bar">
        <ChipGroup label="Fields">
          <Chip pressed={!only} count={formatCount(report.fields.length)} data-testid="seo-js-filter" data-filter="all" onClick={() => setOnly(false)}>
            All
          </Chip>
          <Chip pressed={only} count={formatCount(different.length)} data-testid="seo-js-filter" data-filter="different" onClick={() => setOnly(true)}>
            Different
          </Chip>
        </ChipGroup>
        {different.length === 0 ? <span className="js-bar-note">{report.status === 'identical' ? 'Same on both sides' : unknown.length === 0 ? 'Every field matches' : 'No field differs in what was read'}</span> : null}
      </div>
      {shown.length === 0 ? (
        <p className="seo-empty-line">{unknown.length === 0 ? 'No field differs.' : 'No field differs in what was read.'}</p>
      ) : (
        <ul className="js-fields">
          {shown.map((field) => (
            <FieldRow key={field.id} field={field} report={report} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ItemRow({ item, flash }: { readonly item: JsListItem; readonly flash: (message: string) => void }) {
  const openable = item.url !== null && openProblem(item.url) === null;
  return (
    <li className="seo-js-item" data-testid="seo-js-item">
      <span className="seo-js-item-text">
        <PageText value={item.label} />
        {item.detail !== '' ? <PageText value={item.detail} className="seo-js-item-detail" /> : null}
        <CutNote url={item.url} />
      </span>
      {item.count > 1 ? <Pill tone="muted">×{formatCount(item.count)}</Pill> : null}
      {openable ? (
        <button
          type="button"
          className="seo-action seo-js-open"
          aria-label="Open in a background tab"
          title="Open in a background tab"
          onClick={() => void actions.openBackgroundTab(item.url!, { inherit: true }).then((id) => flash(id === null ? 'Could not open a tab' : 'Opened in a background tab'))}
        >
          <OpenTabIcon />
        </button>
      ) : null}
    </li>
  );
}

function ItemList({ title, items, total, testId, flash }: { readonly title: string; readonly items: readonly JsListItem[]; readonly total: number; readonly testId: string; readonly flash: (message: string) => void }) {
  const [shown, setShown] = useKept(`rows:${testId}`, FIRST_ROWS);
  if (total === 0) return null;
  return (
    <div className="seo-js-list" data-testid={testId} data-total={total}>
      <h4 className="seo-js-list-title">
        {title} <span className="seo-badge">{formatCount(total)}</span>
      </h4>
      <ul className="seo-js-items">
        {items.slice(0, shown).map((item) => (
          <ItemRow key={item.key} item={item} flash={flash} />
        ))}
      </ul>
      <ShowMore shown={Math.min(shown, items.length)} total={items.length} onMore={() => setShown(shown + FIRST_ROWS)} noun="items" items=".seo-js-item" testId="seo-js-show-more" />
      {total > items.length ? <p className="seo-js-note">Showing the first {formatCount(items.length)}.</p> : null}
    </div>
  );
}

/** What JavaScript added and removed; where a side was not read to its end, that there may be more. `noun`: one of the list's. */
function ListCard({ title, noun, diff, testId, flash }: { readonly title: string; readonly noun: string; readonly diff: JsListDiff; readonly testId: string; readonly flash: (message: string) => void }) {
  const whole = diff.servedWhole && diff.renderedWhole;
  const none = diff.addedTotal === 0 && diff.removedTotal === 0;
  if (none && whole) return null;
  return (
    <Section title={title} testId={testId}>
      <ItemList title="Added by JavaScript" items={diff.added} total={diff.addedTotal} testId={`${testId}-added`} flash={flash} />
      <ItemList title="Only in served HTML" items={diff.removed} total={diff.removedTotal} testId={`${testId}-removed`} flash={flash} />
      {whole ? null : (
        <p className="seo-js-note" data-testid={`${testId}-part`}>
          {none ? 'No difference is known.' : 'These are the known differences.'} Not every {noun} was read in full on both sides, so there may be {none ? 'some' : 'more'}.
        </p>
      )}
    </Section>
  );
}

export function JavaScript({ audit, tab }: { readonly audit: SeoAudit; readonly tab: TabState }) {
  const [message, flash] = useFlash();
  const report = audit.javascript;
  const root = useRef<HTMLDivElement>(null);
  // "Fetch again" goes away with the comparison it asked for: the state that takes its place gets the focus,
  // unless it went elsewhere meanwhile.
  const asked = useRef(false);
  const onAsked = () => {
    asked.current = true;
  };
  useLayoutEffect(() => {
    if (!asked.current || report.status !== 'pending') return;
    asked.current = false;
    if (document.activeElement === null || document.activeElement === document.body) root.current?.querySelector<HTMLElement>('.seo-js-state')?.focus();
  }, [report.status]);
  useFocusFallback(root);
  const comparison = report.status === 'ready' || report.status === 'identical' ? report : null;
  return (
    <div ref={root} className="seo-js" data-testid="seo-javascript">
      <StateCard audit={audit} tab={tab} flash={flash} onAsked={onAsked} />
      {audit.findings.some((f) => f.category === 'javascript') && <PanelIssues audit={audit} categories={CATEGORIES} clean="" testId="seo-js-issues" />}
      {comparison ? (
        <>
          <Fields report={comparison} />
          <ListCard title="Links" noun="link" diff={comparison.links} testId="seo-js-links" flash={flash} />
          <ListCard title="Headings" noun="heading" diff={comparison.headings} testId="seo-js-headings" flash={flash} />
          <ListCard title="Structured data" noun="block" diff={comparison.structuredData} testId="seo-js-structured" flash={flash} />
          {comparison.noscript.count > 0 ? (
            <Section title="noscript" testId="seo-js-noscript">
              <p className="seo-js-note">
                {`The served HTML has ${comparison.fields.find((f) => f.id === 'images')!.servedWhole ? '' : 'at least '}${formatCount(comparison.noscript.count)} <noscript> element${comparison.noscript.count === 1 ? '' : 's'} with ${formatCount(comparison.noscript.wordCount)} words and ${formatCount(comparison.noscript.linkCount)} links. Crawlers that do not run JavaScript may read them; the rendered page does not show them.`}
              </p>
            </Section>
          ) : null}
          <ServedHtml report={comparison} tab={tab} flash={flash} onAsked={onAsked} />
        </>
      ) : (
        <CrawlerNote />
      )}
      <Flash message={message} testId="seo-js-flash" />
    </div>
  );
}
