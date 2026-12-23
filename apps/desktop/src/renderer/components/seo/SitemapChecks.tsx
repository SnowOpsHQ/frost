import type { ComponentType } from 'react';
import type { TabState } from '@app/specs/browser.spec';
import { SITEMAP_ERROR_LABELS, type HreflangRunState, type SitemapFileReport, type SitemapRunState } from '@app/specs/seo-checks.spec';
import { hreflangLine, reciprocityText, reciprocityTone, sitemapFacts, sitemapRunSaid } from '../../checks-view';
import { checksActions } from '../../hooks/useChecks';
import { useSaid } from '../../hooks/usePanelParts';
import { GlobeIcon, SitemapIcon, StopIcon } from '../../icons';
import { formatCount } from '../../seo-view';
import { ChecksNotice } from './LinkChecks';
import { PageText } from './parts';

// The Indexability panel's checks (acceptance `seo-checks.feature.md`, Panels): the sitemap step's check
// ("Check sitemaps": the files read, URLs listed, whether this page is one of them, `lastmod`
// problems and errors) and, in the hreflang card, "Check return links" with each alternate's
// outcome. Both on request only; both say the sites can see the requests. Every URL is text.

function fileState(file: SitemapFileReport): { label: string; tone: 'ok' | 'warn' | 'error' | 'muted' } {
  if (file.error !== null) return { label: SITEMAP_ERROR_LABELS[file.error], tone: 'error' };
  return { label: `${file.type === 'index' ? 'Index' : 'Sitemap'} · ${formatCount(file.entries)}`, tone: 'ok' };
}

/** One button, so the focus stays on it while the check starts, stops and ends. */
function StartStop({ running, done, start, stop, label, Icon, testId }: { readonly running: boolean; readonly done: boolean; readonly start: () => void; readonly stop: () => void; readonly label: string; readonly Icon: ComponentType; readonly testId: string }) {
  const Shown = running ? StopIcon : Icon;
  return (
    <button type="button" className={running ? 'seo-toggle' : 'seo-toggle seo-checks-start'} data-testid={running ? `${testId}-stop` : `${testId}-start`} onClick={running ? stop : start}>
      <Shown />
      <span>{running ? 'Stop' : done ? 'Check again' : label}</span>
    </button>
  );
}

/** What a check began and came to, said once each. */
function Said({ run, text }: { readonly run: Pick<SitemapRunState, 'status' | 'startedAt'> | null; readonly text: string }) {
  return (
    <span className="visually-hidden" role="status">
      {useSaid(run && `${run.status} ${run.startedAt}`, text)}
    </span>
  );
}

/** `run`: `null` until main has answered. */
export function SitemapChecks({ tab, run }: { readonly tab: TabState; readonly run: SitemapRunState | null }) {
  const running = run?.status === 'running';
  const checked = run !== null && run.status !== 'idle';
  const facts = checked ? sitemapFacts(run) : null;
  return (
    <div className="seo-checks" data-testid="seo-sitemap-checks" data-status={run?.status ?? 'loading'} data-listed={checked && !running ? String(run.listed) : undefined}>
      <ChecksNotice testId="seo-sitemap-checks-notice" />
      <div className="seo-panel-tools">
        <StartStop running={running} done={checked} start={() => void checksActions.checkSitemaps(tab.id)} stop={() => void checksActions.stop(tab.id, 'sitemaps')} label="Check sitemaps" Icon={SitemapIcon} testId="seo-sitemap-checks" />
      </div>
      <Said run={run} text={run ? sitemapRunSaid(run) : ''} />
      {checked && facts ? (
        <>
          <dl className="seo-rows">
            <div className="seo-row">
              <dt className="seo-row-label">Files read</dt>
              <dd className="seo-row-value" data-testid="seo-sitemap-files-count">
                {facts.files}
              </dd>
            </div>
            <div className="seo-row">
              <dt className="seo-row-label">URLs listed</dt>
              <dd className="seo-row-value" data-testid="seo-sitemap-url-count">
                {facts.urls}
              </dd>
            </div>
            <div className="seo-row">
              <dt className="seo-row-label">lastmod</dt>
              <dd className="seo-row-value" data-testid="seo-sitemap-lastmod">
                {facts.lastmod}
              </dd>
            </div>
          </dl>
          {run.lastmod.samples.length > 0 ? (
            <ul className="seo-checks-samples" data-testid="seo-sitemap-lastmod-samples">
              {run.lastmod.samples.map((sample, index) => (
                <li key={index}>
                  <PageText value={sample} className="seo-mono" />
                </li>
              ))}
            </ul>
          ) : null}
          {run.files.length > 0 ? (
            <ul className="seo-sitemaps" data-testid="seo-sitemap-files">
              {run.files.map((file, index) => {
                const state = fileState(file);
                return (
                  <li key={index} className="seo-sitemap seo-checks-file" data-testid="seo-sitemap-file" data-type={file.type ?? ''} data-error={file.error ?? ''} data-depth={file.depth}>
                    <PageText value={file.url} className="seo-mono" />
                    <span className="seo-pill" data-tone={state.tone}>
                      {state.label}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {run.errors.filter((error) => !run.files.some((file) => file.url === error.url)).length > 0 ? (
            <ul className="seo-checks-samples" data-testid="seo-sitemap-errors">
              {run.errors
                .filter((error) => !run.files.some((file) => file.url === error.url))
                .map((error, index) => (
                  <li key={index} data-kind={error.kind}>
                    {SITEMAP_ERROR_LABELS[error.kind]}: <PageText value={error.url} className="seo-mono" />
                  </li>
                ))}
            </ul>
          ) : null}
          {facts.notes.map((note) => (
            <p key={note} className="seo-checks-summary" data-testid="seo-sitemap-note">
              {note}
            </p>
          ))}
        </>
      ) : null}
    </div>
  );
}

/** `run`: `null` until main has answered. */
export function HreflangChecks({ tab, run, whole }: { readonly tab: TabState; readonly run: HreflangRunState | null; /** Every annotation of the page was read. */ readonly whole: boolean }) {
  const running = run?.status === 'running';
  const checked = run !== null && run.status !== 'idle';
  const line = run && hreflangLine(run, whole);
  return (
    <div className="seo-checks seo-hreflang-checks" data-testid="seo-hreflang-checks" data-status={run?.status ?? 'loading'}>
      <p className="seo-row-label seo-index-sub">
        <GlobeIcon className="seo-inline-icon" /> Return links
      </p>
      <ChecksNotice testId="seo-hreflang-checks-notice" />
      <div className="seo-panel-tools">
        <StartStop running={running} done={checked} start={() => void checksActions.checkHreflang(tab.id)} stop={() => void checksActions.stop(tab.id, 'hreflang')} label="Check return links" Icon={GlobeIcon} testId="seo-hreflang-checks" />
      </div>
      <Said run={run} text={line ?? ''} />
      {line === null ? null : (
        <p className="seo-checks-summary" data-testid="seo-hreflang-check-line">
          {line}
        </p>
      )}
      {run && run.alternates.length > 0 ? (
        <ul className="seo-hreflang" data-testid="seo-hreflang-check-rows">
          {run.alternates.map((alternate, index) => (
            <li key={index} className="seo-hreflang-row" data-testid="seo-hreflang-check-row" data-status={alternate.status}>
              <bdi className="seo-tag seo-hreflang-code" title={alternate.lang}>
                {alternate.lang || '(empty)'}
              </bdi>
              <span className="seo-hreflang-body">
                <PageText value={alternate.url} className="seo-mono" />
                <span className="seo-hreflang-flags">
                  <span className="seo-flag-chip" data-tone={reciprocityTone(alternate.status)}>
                    {reciprocityText(alternate.status)}
                    {alternate.status === 'unreachable' && alternate.httpStatus !== null ? ` (${alternate.httpStatus})` : ''}
                  </span>
                  {alternate.returnLangs.length > 0 ? <PageText value={`as ${alternate.returnLangs.join(', ')}`} className="seo-flag seo-flag-plain" /> : null}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
