import { useEffect } from 'react';
import { ADDRESS_PROMPT } from '@app/specs/browser-polish.spec';
import type { TabState } from '@app/specs/browser.spec';
import { ADDRESS_AUDIT } from '@app/specs/tabs.spec';
import { useAddressInput } from '../hooks/useAddressInput';
import { useSeqChange } from '../hooks/useSeqChange';
import { LockIcon, NotSecureIcon, SearchIcon } from '../icons';
import { auditCounts, auditMark, auditWords } from '../audit-summary-view';
import { formatCount } from '../seo-view';
import { hostOf, tabSecurity } from '../security';
import { RenderControl } from './RenderControl';
import { StatusMark } from './StatusMark';
import '../chrome.css';

// The address bar of the browser chrome (`App.tsx`; spec `browser-chrome.feature.md`, Layout): the render
// control at its leading end and its divider (`render-profile.feature.md`, The render control), the
// security badge and the input, then the page's audit result (`tabs.feature.md`, The audit result). Styling is
// the bundled styles.css and chrome.css only (strict CSP). What typing in it does
// is `useAddressInput`'s, which the new tab's search field shares (`StartView.tsx`).

/** The page's URL at rest, drawn over the field with its site apart; the field's own text shows while it has focus. */
function AddressUrl({ url }: { readonly url: string }) {
  const host = hostOf(url);
  // After the scheme (and any credentials): never a match in the path.
  const at = host === '' ? -1 : url.indexOf(host, url.indexOf('//') + 2);
  if (at < 0) return null;
  return (
    <span className="address-url" dir="ltr" aria-hidden="true">
      {url.slice(0, at)}
      <b>{host}</b>
      {url.slice(at + host.length)}
    </span>
  );
}

/** The page's last audit result: opens Overview. It folds to the mark and the number in a narrow bar. */
function AddressAudit({ summary, onOpen }: { readonly summary: NonNullable<TabState['auditSummary']>; readonly onOpen: () => void }) {
  const counts = auditCounts(summary);
  return (
    <button
      type="button"
      className="address-audit"
      data-testid={ADDRESS_AUDIT}
      aria-label={`${auditWords(summary)}${counts === '' ? '' : `: ${counts}`}. Open Overview`}
      title={`${counts === '' ? auditWords(summary) : counts}. Open Overview`}
      onClick={onOpen}
    >
      <StatusMark status={auditMark(summary)} />
      {summary.toFix > 0 ? (
        <span>
          {formatCount(summary.toFix)}
          <span className="address-words"> to fix</span>
        </span>
      ) : (
        <span className="address-words">{auditWords(summary)}</span>
      )}
    </button>
  );
}

export function AddressBar({ tab, focusSeq, onOpenOverview }: { readonly tab: TabState | undefined; readonly focusSeq: number | undefined; readonly onOpenOverview: () => void }) {
  const url = tab?.url ?? '';
  const empty = url === '';
  const tabId = tab?.id;
  const { field, focusAll, inputProps } = useAddressInput({ id: tabId, url, documentSeq: tab?.documentSeq ?? 0, loading: tab?.loading === true });

  // An empty tab puts the caret in the address bar, unless keyboard focus is on a tab: the tablist's
  // Delete keeps it on the neighbour tab (`tabs.feature.md`), even when that tab is empty.
  useEffect(() => {
    if (empty && tabId !== undefined && document.activeElement?.getAttribute('role') !== 'tab') focusAll();
  }, [empty, tabId]);
  // Main asked for the address bar (new tab, Cmd/Ctrl+L, switching to an empty tab).
  useSeqChange(focusSeq, focusAll);

  const typed = field.draft !== null || field.submitted !== null;
  const security = typed ? 'none' : tabSecurity(tab);
  return (
    <div className="address" data-security={security}>
      <RenderControl tab={tab} />
      <span className="address-badge" title={security === 'secure' ? 'Secure connection' : security === 'insecure' ? 'Not secure' : undefined}>
        {security === 'secure' ? <LockIcon /> : security === 'insecure' ? <NotSecureIcon /> : <SearchIcon />}
        {security === 'insecure' ? <span className="address-security address-words">Not secure</span> : null}
      </span>
      <div className="address-field">
        <input {...inputProps} data-testid="address" className="address-input" aria-label="Address and search bar" placeholder={ADDRESS_PROMPT} />
        {typed || empty ? null : <AddressUrl url={url} />}
      </div>
      {tab?.auditSummary ? <AddressAudit summary={tab.auditSummary} onOpen={onOpenOverview} /> : null}
    </div>
  );
}
