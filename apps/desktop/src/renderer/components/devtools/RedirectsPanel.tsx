import { useState } from 'react';
import type { NetworkHeader } from '@app/specs/devtools.spec';
import { requestMark } from '../../devtools-view';
import { useDevtoolsData } from '../../hooks/useDevtools';
import { StatusMark } from '../StatusMark';
import { devtoolsApi } from './api';
import type { DevtoolsPanelProps } from './DevtoolsDrawer';

// The Redirects tab (spec `devtools.feature.md`, Redirects): the main-frame redirect trace of the
// tab's current document from Phase 2's response recorder, one row per response with its status and
// its two search headers, then the final answer; an opened row shows the rest of its key headers
// (`REDIRECT_KEY_HEADERS`). Inert text only.

const SOURCE_NOTES: Readonly<Record<string, string>> = {
  network: '',
  cache: 'The final answer came from the HTTP cache.',
  navigation: 'This page was shown without a recorded response (back/forward cache, or before recording).',
  'in-page': 'The URL changed in place, without a response of its own.',
};

const COLUMN_HEADERS = ['cache-control', 'x-robots-tag'] as const;

interface ResponseRow {
  readonly url: string;
  readonly status: number | null;
  /** Where it redirected; `null`: the final page. */
  readonly location: string | null;
  readonly internal: boolean;
  /** `null`: the drawer never recorded them. */
  readonly headers: readonly NetworkHeader[] | null;
}

function HeaderCell({ name, headers }: { readonly name: string; readonly headers: ResponseRow['headers'] }) {
  const value = headers?.filter((h) => h.name === name).map((h) => h.value).join(', ');
  return (
    <td className={value ? 'devtools-mono' : 'devtools-missing'} data-testid="devtools-header" data-name={name} title={value || undefined}>
      <bdi>{value || (headers === null ? 'Not recorded' : 'Not sent')}</bdi>
    </td>
  );
}

function ResponseDetails({ row }: { readonly row: ResponseRow }) {
  return (
    <section className="devtools-details" data-testid="devtools-redirect-details" aria-label="Response details">
      <p className="devtools-details-url">
        <bdi>{row.url}</bdi>
      </p>
      {row.location !== null ? (
        <p className="devtools-muted">
          Redirected to <bdi>{row.location}</bdi>
          {row.internal ? ' (a redirect Chromium made itself)' : ''}
        </p>
      ) : null}
      {row.headers === null ? (
        <p className="devtools-muted">Headers not recorded.</p>
      ) : row.headers.length === 0 ? (
        <p className="devtools-muted">None of the headers shown here were sent.</p>
      ) : (
        <dl className="devtools-header-list">
          {row.headers.map((h, i) => (
            <div key={`${h.name}-${i}`} className="devtools-header" data-testid="devtools-header" data-name={h.name} data-masked={h.masked}>
              <dt>{h.name}</dt>
              <dd>
                <bdi>{h.value}</bdi>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

export function RedirectsPanel({ tab, version }: DevtoolsPanelProps) {
  // Of the URL shown (main's trace knows no fragment): a route change in place moves neither the document nor `version`.
  const url = tab.url.split('#')[0]!;
  const trace = useDevtoolsData(devtoolsApi.redirects, tab.id, String(version), url, String(tab.documentSeq));
  // The opened row, of the document and URL it was opened in.
  const [opened, setOpened] = useState<{ readonly tabId: number; readonly documentSeq: number; readonly url: string; readonly index: number } | null>(null);
  if (trace === null) return <p className="devtools-empty">Loading…</p>;
  if (trace === 'failed') return <p className="devtools-empty" data-testid="devtools-redirects-failed">This page’s redirects couldn’t be read.</p>;
  if (trace.status !== 'ready') return <p className="devtools-empty" data-testid="devtools-redirects-none">No main-frame response was recorded for this page.</p>;
  const note = SOURCE_NOTES[trace.source] ?? '';
  // Without a recorded response only the status may be known: nothing is said about redirects or headers.
  const recorded = trace.source === 'network' || trace.source === 'cache';
  const rows: readonly ResponseRow[] = [
    ...trace.hops.map((hop) => ({ url: hop.url, status: hop.status, location: hop.location, internal: hop.internal, headers: hop.headersRecorded ? hop.headers : null })),
    { url: trace.url, status: trace.finalStatus, location: null, internal: false, headers: recorded ? trace.finalHeaders : null },
  ];
  const responses = recorded ? trace.hopTotal + 1 : 0;
  const at = opened?.tabId === tab.id && opened.documentSeq === tab.documentSeq && opened.url === url ? opened.index : -1;
  const open = rows[at];
  return (
    <div className="devtools-redirects" data-testid="devtools-redirects">
      <div className="devtools-toolbar">
        {recorded ? (
          <span className="devtools-tag" data-tone={trace.hopTotal > 0 ? 'warning' : 'pass'} data-testid="devtools-redirects-answer">
            {trace.hopTotal > 0 ? 'Redirected' : 'Direct'}
          </span>
        ) : null}
        <span className="devtools-answer" data-testid="devtools-redirects-summary">
          {!recorded ? 'Not recorded: any redirects before this page aren’t known.' : trace.hopTotal === 0 ? 'No redirects: the page answered directly.' : trace.hopTotal === 1 ? '1 redirect before the page.' : `${trace.hopTotal} redirects before the page.`}
          {trace.hopTotal > trace.hops.length ? ` The first ${trace.hops.length} are shown.` : ''}
        </span>
        {note ? <span className="devtools-muted">{note}</span> : null}
        {responses > 0 ? <span className="devtools-count">{responses === 1 ? '1 response' : `${responses} responses`}</span> : null}
      </div>
      <div className="devtools-split">
        <div className="devtools-table-wrap">
          <table className="devtools-table devtools-redirect-table">
            <thead>
              <tr>
                <th scope="col">Status</th>
                <th scope="col">URL</th>
                <th scope="col">Step</th>
                {COLUMN_HEADERS.map((name) => (
                  <th key={name} scope="col">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr
                  key={`${index}-${row.url}`}
                  className={index === at ? 'devtools-row devtools-row-selected' : 'devtools-row'}
                  data-testid={row.location === null ? 'devtools-redirect-final' : 'devtools-redirect-hop'}
                  data-status={row.status ?? ''}
                  onClick={() => setOpened(index === at ? null : { tabId: tab.id, documentSeq: tab.documentSeq, url, index })}
                >
                  <td className="devtools-status">
                    <StatusMark status={requestMark({ state: row.location === null ? 'done' : 'redirected', status: row.status })} />
                    {row.status ?? '—'}
                  </td>
                  <td title={row.url}>
                    {/* The row's click (bubbled) opens it. */}
                    <button type="button" className="devtools-row-button" data-testid="devtools-redirect-open" aria-expanded={index === at}>
                      <bdi>{row.url}</bdi>
                    </button>
                  </td>
                  <td>{row.location === null ? 'Final page' : 'Redirect'}</td>
                  {COLUMN_HEADERS.map((name) => (
                    <HeaderCell key={name} name={name} headers={row.headers} />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {open ? <ResponseDetails row={open} /> : null}
      </div>
    </div>
  );
}
