import type { ReactNode } from 'react';
import type { Finding } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { CHECKS_VISIBILITY_NOTICE, CHECKS_WAIT_FOR_AUDIT, LINK_STATUS_KINDS, LINK_STATUS_LABELS, type CheckRunStatus, type LinkStatusKind, type LinkRunState } from '@app/specs/seo-checks.spec';
import { pageRefOf, type PageStart } from '@app/specs/page-ref.spec';
import { checksPaletteSources } from '../../checks-palette';
import type { Tone } from '../../indexability-view';
import { knownChecks, linkKindCounts, linkRunSaid, linkRunSummary, linkTone, LOADING, LOADING_LINK_CHECK, noBrokenNote } from '../../checks-view';
import { checksActions } from '../../hooks/useChecks';
import { useSaid } from '../../hooks/usePanelParts';
import { LinksIcon, StopIcon } from '../../icons';
import { pageStartMessage } from '../../page-start';
import { registerPaletteActions } from '../../palette/registry';
import { formatCount } from '../../seo-view';
import { TABLE_MARKS, type StatusMarkStatus } from '../StatusMark';
import { IssueList } from './actions';
import { useSheetFlash } from './sheet-status';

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

/**
 * A check's one button: Start, and Stop while it runs. It is the same element all along, so a run that starts,
 * stops or ends never takes the focus off it. Until the sheet has the audit of the document the tab shows
 * (`audited`), Start does nothing and says why (`aria-disabled`, not `disabled`, for the same reason); Stop always works.
 * A start that main refused is said on the sheet: a page loaded again takes the panel away.
 */
export function CheckButton({ running, audited, start, stop, icon, label, testId, className = 'seo-toggle' }: { readonly running: boolean; readonly audited: boolean; readonly start: () => Promise<PageStart>; readonly stop: () => void; readonly icon: ReactNode; readonly label: string; readonly testId: string; readonly className?: string }) {
  const waits = !running && !audited;
  const say = useSheetFlash();
  const press = async () => {
    if (!audited) return;
    const outcome = await start();
    if (outcome !== 'started') say(pageStartMessage(outcome, '', 'The check could not start'));
  };
  return (
    <button type="button" className={className} data-testid={`${testId}-${running ? 'stop' : 'start'}`} aria-disabled={waits ? 'true' : undefined} title={waits ? CHECKS_WAIT_FOR_AUDIT : undefined} onClick={running ? stop : () => void press()}>
      {running ? <StopIcon /> : icon}
      <span>{running ? 'Stop' : label}</span>
    </button>
  );
}

const MARKS: Readonly<Record<Tone, StatusMarkStatus>> = { ok: 'pass', warn: 'warning', error: 'error', muted: 'unchecked' };

function destinationCell(status: LinkStatusKind | 'loading' | 'pending' | 'unchecked', tone: Tone, text: string) {
  return (
    <td className="links-status" data-testid="seo-link-status" data-status={status} data-tone={tone}>
      {TABLE_MARKS[MARKS[tone]]}
      {text}
    </td>
  );
}

const LOADING_CELL = destinationCell('loading', 'muted', LOADING);
const PENDING_CELL = destinationCell('pending', 'muted', 'Checking…');
const UNCHECKED_CELL = destinationCell('unchecked', 'muted', 'Not checked');

/** `run` is null until main answers. For a cut address, the check only saw the start. */
export function linkDestinationCell(kind: LinkStatusKind | undefined, text: string | undefined, run: CheckRunStatus | null, cut: boolean) {
  if (!kind || !text) return run === null ? LOADING_CELL : run === 'running' ? PENDING_CELL : UNCHECKED_CELL;
  return destinationCell(kind, cut ? 'muted' : linkTone(kind), cut ? `${text}, for a cut address` : text);
}

export function LinkChecks({ tab, audited, run, unchecked, findings, earlier, brokenOnly, onBrokenOnly }: { readonly findings: readonly Finding[]; readonly earlier: ReadonlySet<string>; readonly tab: TabState; readonly audited: boolean; /** `null` until main has answered. */ readonly run: LinkRunState | null; /** The heading before a check ran. */ readonly unchecked: string; readonly brokenOnly: boolean; readonly onBrokenOnly: (on: boolean) => void }) {
  const running = run?.status === 'running';
  const counts = linkKindCounts(run ?? undefined);
  const checked = run !== null && run.status !== 'idle';
  const noneBroken = counts.broken === 0 && !brokenOnly;
  const said = useSaid(run && `${run.status} ${run.startedAt}`, run ? linkRunSaid(run) : '');
  return (
    <section className="seo-section links-check" data-testid="seo-link-checks" data-status={run?.status ?? 'loading'}>
      <div className="links-check-bar">
        <h3 className="links-check-title" data-testid="seo-link-checks-summary">
          {run === null ? LOADING_LINK_CHECK : checked ? linkRunSummary(run) : unchecked}
        </h3>
        <span className="visually-hidden" role="status">
          {said}
        </span>
        <CheckButton
          running={running}
          audited={audited}
          start={() => checksActions.checkLinks(pageRefOf(tab))}
          stop={() => void checksActions.stop(tab.id, 'links')}
          icon={<LinksIcon />}
          label={checked ? 'Check again' : 'Check links'}
          testId="seo-link-checks"
          className={checked ? 'panel-button' : 'panel-button panel-button-primary'}
        />
      </div>
      <ChecksNotice testId="seo-link-checks-notice" />
      {checked || brokenOnly ? (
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
            title={noneBroken && run ? noBrokenNote(run) : undefined}
            onClick={() => {
              if (!noneBroken) onBrokenOnly(!brokenOnly);
            }}
          >
            Broken only
          </button>
        </div>
      ) : null}
      {findings.length > 0 && <IssueList findings={findings} earlier={earlier} />}
    </section>
  );
}
