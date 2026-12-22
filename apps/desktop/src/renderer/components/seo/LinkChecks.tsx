import type { Finding } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { CHECKS_VISIBILITY_NOTICE, LINK_STATUS_KINDS, LINK_STATUS_LABELS, type LinkCheckResult, type LinkRunState } from '@app/specs/seo-checks.spec';
import { checksPaletteSources } from '../../checks-palette';
import type { Tone } from '../../indexability-view';
import { knownChecks, linkKindCounts, linkStatusText, linkTone, runSummary } from '../../checks-view';
import { checksActions } from '../../hooks/useChecks';
import { LinksIcon, StopIcon } from '../../icons';
import { registerPaletteActions } from '../../palette/registry';
import { formatCount } from '../../seo-view';
import { StatusMark, type StatusMarkStatus } from '../StatusMark';
import { IssueList } from './actions';

// The Links panel's link check (acceptance `seo-checks.feature.md`, Panels): the bar under the table
// ("Check links", Stop while it runs), a count per outcome and the "Broken only" filter; a row's
// destination. Every check surface says the sites can see the requests.

// The command palette's check actions (`checks-palette.ts`), registered once at load.
const unregisterPaletteActions = registerPaletteActions(...checksPaletteSources({ ...checksActions, known: knownChecks }));
import.meta.hot?.dispose(unregisterPaletteActions);

/** The visibility notice every check surface shows. */
export function ChecksNotice({ testId }: { readonly testId: string }) {
  return (
    <p className="seo-note seo-checks-notice" data-testid={testId}>
      {CHECKS_VISIBILITY_NOTICE}
    </p>
  );
}

const MARKS: Readonly<Record<Tone, StatusMarkStatus>> = { ok: 'pass', warn: 'warning', error: 'error', muted: 'unchecked' };

/** What is known about a link's destination: "Not checked" until a check answered for it. */
export function LinkDestination({ result, checking }: { readonly result: LinkCheckResult | undefined; readonly checking: boolean }) {
  const tone = result ? linkTone(result.kind) : 'muted';
  return (
    <span className="links-status" data-testid="seo-link-status" data-status={result?.kind ?? (checking ? 'pending' : 'unchecked')} data-tone={tone}>
      <StatusMark status={MARKS[tone]} />
      <span>{result ? linkStatusText(result) : checking ? 'Checking…' : 'Not checked'}</span>
    </span>
  );
}

export function LinkChecks({ tab, run, unchecked, findings, brokenOnly, onBrokenOnly }: { readonly findings: readonly Finding[]; readonly tab: TabState; readonly run: LinkRunState; /** The heading before a check ran. */ readonly unchecked: string; readonly brokenOnly: boolean; readonly onBrokenOnly: (on: boolean) => void }) {
  const running = run.status === 'running';
  const counts = linkKindCounts(run);
  const checked = run.status !== 'idle';
  const noneBroken = counts.broken === 0 && !brokenOnly;
  const Icon = running ? StopIcon : LinksIcon;
  return (
    <section className="seo-section links-check" data-testid="seo-link-checks" data-status={run.status}>
      <div className="links-check-bar">
        <h3 className="links-check-title" data-testid="seo-link-checks-summary" aria-live="polite">
          {checked ? runSummary(run.status, run.settled, run.total) : unchecked}
        </h3>
        {/* One button, so the focus stays on it while the check starts, stops and ends. */}
        <button
          type="button"
          className={checked ? 'panel-button' : 'panel-button panel-button-primary'}
          data-testid={running ? 'seo-link-checks-stop' : 'seo-link-checks-start'}
          onClick={() => void (running ? checksActions.stop(tab.id, 'links') : checksActions.checkLinks(tab.id))}
        >
          <Icon />
          <span>{running ? 'Stop' : checked ? 'Check again' : 'Check links'}</span>
        </button>
      </div>
      <ChecksNotice testId="seo-link-checks-notice" />
      {checked ? (
        <div className="links-check-results">
          <ul className="seo-checks-counts" aria-label="Link status counts">
            {LINK_STATUS_KINDS.filter((kind) => counts[kind] > 0).map((kind) => (
              <li key={kind} className="seo-flag-chip" data-tone={linkTone(kind)} data-testid="seo-link-checks-count" data-kind={kind}>
                {LINK_STATUS_LABELS[kind]} <span className="seo-checks-count">{formatCount(counts[kind])}</span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="seo-toggle"
            data-testid="seo-links-broken-only"
            aria-pressed={brokenOnly}
            aria-disabled={noneBroken || undefined}
            title={noneBroken ? 'No broken links found' : undefined}
            onClick={() => {
              if (!noneBroken) onBrokenOnly(!brokenOnly);
            }}
          >
            Broken only
          </button>
        </div>
      ) : null}
      {findings.length > 0 && <IssueList findings={findings} />}
    </section>
  );
}
