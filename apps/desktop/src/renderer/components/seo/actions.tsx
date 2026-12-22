import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { auditCoverage, urlMayBeCut, type Finding, type SeoAudit } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import type { SeoCategory } from '@app/specs/seo-rules.spec';
import type { HighlightMode } from '@app/specs/seo-sidebar.spec';
import { CopyIcon, HighlightIcon, OpenTabIcon } from '../../icons';
import { actions } from '../../ipc';
import { EARLIER_FINDINGS } from '../../checks-view';
import { CUT_URL, formatCount, openProblem } from '../../seo-view';
import { Issue } from './Overview';

// Shared parts of the Links, Images and Social panels (acceptance `seo-panels.feature.md`): the
// panel's own ranked issues, a row's actions (open in a background tab, copy the URL: both through
// main), the highlight toggle, and a short-lived status line. Page URLs are never rendered as
// links: "Open in new tab" is a button that asks main (`browser.openBackgroundTab`, http(s) only).

/** The ranked issues of `categories` (each expands to why / how to fix / samples); a line when there are none: `clean` only when all they read was read. */
export function PanelIssues({
  audit,
  categories,
  clean,
  testId,
  exclude,
  earlier,
}: {
  readonly audit: SeoAudit;
  readonly categories: readonly SeoCategory[];
  readonly clean: string;
  readonly exclude?: string;
  readonly earlier?: ReadonlySet<string>;
  readonly testId?: string;
}) {
  const mine = audit.findings.filter((finding) => categories.includes(finding.category) && finding.ruleId !== exclude);
  const { areas } = auditCoverage(audit);
  const whole = categories.every((category) => areas[category].read === 'full');
  return (
    <section className="seo-issues" data-testid={testId}>
      <header className="seo-section-head">
        <h3 className="seo-section-title">Issues</h3>
        {mine.length > 0 ? <span className="seo-badge">{formatCount(mine.length)}</span> : null}
      </header>
      {mine.length === 0 ? (
        <p className={whole ? 'seo-empty-line seo-all-clear-line' : 'seo-empty-line'}>{whole ? clean : 'No issues found in what frost read.'}</p>
      ) : (
        <IssueList findings={mine} earlier={earlier} />
      )}
    </section>
  );
}

/** `earlier`: the rules whose findings are of an earlier run of a check than the one that shows (`earlierFindings`): under a label that says so. */
export function IssueList({ findings, earlier }: { readonly findings: readonly Finding[]; readonly earlier?: ReadonlySet<string> }) {
  const before = findings.filter((finding) => earlier?.has(finding.ruleId));
  const now = before.length === 0 ? findings : findings.filter((finding) => !before.includes(finding));
  const list = (mine: readonly Finding[]) => (
    <ol className="seo-issue-list">
      {mine.map((finding) => (
        <Issue key={finding.ruleId} finding={finding} />
      ))}
    </ol>
  );
  return (
    <>
      {now.length > 0 && list(now)}
      {before.length > 0 && (
        <>
          <p className="seo-note" data-testid="seo-checks-earlier">
            {EARLIER_FINDINGS}
          </p>
          {list(before)}
        </>
      )}
    </>
  );
}

/** A status message shown for a moment after an action (polite live region). */
export function useFlash(): [string, (message: string) => void] {
  const [message, setMessage] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const flash = useCallback((next: string) => {
    clearTimeout(timer.current);
    setMessage(next);
    timer.current = setTimeout(() => setMessage(''), 2_400);
  }, []);
  return [message, flash];
}

export function Flash({ message, testId }: { readonly message: string; readonly testId?: string }) {
  return (
    <span className="seo-flash" role="status" aria-live="polite" data-testid={testId} data-shown={message !== ''}>
      {message}
    </span>
  );
}

/** The audit a panel shows, as main checks it before copying (`SeoAuditRef`). */
export function auditRef(audit: SeoAudit): { url: string; takenAt: number } {
  return { url: audit.url, takenAt: audit.takenAt };
}

/** Beside an address the audit cut: it is not whole, and does not open. */
export function CutNote({ url, cut = url !== null && urlMayBeCut(url) }: { readonly url: string | null; readonly cut?: boolean }) {
  return cut ? (
    <span className="seo-url-cut" data-testid="seo-url-cut">
      {CUT_URL}
    </span>
  ) : null;
}

/** A row's actions on `url` (from `audit`): open it in a background tab (only `http(s)`), copy it. `cut`: only its start was kept, so neither. */
export function UrlActions({
  tabId,
  audit,
  url,
  openLabel = 'Open in new tab',
  icons,
  cut = urlMayBeCut(url),
  flash,
}: {
  readonly tabId: number;
  readonly audit: SeoAudit;
  readonly url: string;
  readonly openLabel?: string;
  /** Their names as tooltips only, beside the URL they act on. */
  readonly icons?: boolean;
  readonly cut?: boolean;
  readonly flash: (message: string) => void;
}) {
  const problem = openProblem(url, cut);
  return (
    <div className={icons ? 'sheet-icon-actions' : 'seo-row-actions'} data-testid="seo-row-actions">
      <button
        type="button"
        className="seo-action"
        data-testid="seo-open-url"
        disabled={problem !== null}
        title={problem ?? (icons ? openLabel : undefined)}
        onClick={() => {
          // A page of the audited site: it renders under the tab's own profile (`render-profile.feature.md`).
          void actions.openBackgroundTab(url, { inherit: true }).then((id) => flash(id === null ? 'Could not open a tab' : 'Opened in a background tab'));
        }}
      >
        <OpenTabIcon />
        <span className={icons ? 'visually-hidden' : undefined}>{openLabel}</span>
      </button>
      <button
        type="button"
        className="seo-action"
        data-testid="seo-copy-url"
        disabled={url === '' || cut}
        title={cut ? CUT_URL : icons ? 'Copy URL' : undefined}
        onClick={() => {
          void actions.copyUrl(tabId, auditRef(audit), url).then((ok) => flash(ok ? 'URL copied' : 'Nothing to copy'));
        }}
      >
        <CopyIcon />
        <span className={icons ? 'visually-hidden' : undefined}>Copy URL</span>
      </button>
    </div>
  );
}

/** Turns the page overlay for `mode` on or off in the active tab (its state comes from main, `TabState.highlight`). */
export function HighlightToggle({ tab, mode, label, testId }: { readonly tab: TabState; readonly mode: Exclude<HighlightMode, 'off'>; readonly label: ReactNode; readonly testId: string }) {
  const on = tab.highlight === mode;
  return (
    <button
      type="button"
      className="seo-toggle"
      data-testid={testId}
      aria-pressed={on}
      title={on ? 'Remove the outlines from the page' : 'Outline them on the page'}
      onClick={() => void actions.setHighlight(tab.id, on ? 'off' : mode)}
    >
      <HighlightIcon />
      <span>{label}</span>
    </button>
  );
}

export function sourceName(src: string): string {
  try {
    const url = new URL(src);
    if (url.protocol === 'data:') return 'Embedded image';
    return url.pathname.split('/').pop() || url.hostname || src;
  } catch {
    return src;
  }
}
