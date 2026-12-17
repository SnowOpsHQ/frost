import { formatPx, minSnippetWidth, type SeoAudit, type SnippetCut } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { DESCRIPTION_MAX_CHARS, DESCRIPTION_MIN_CHARS, TITLE_MAX_CHARS, TITLE_MIN_CHARS, type SeoCategory } from '@app/specs/seo-rules.spec';
import { SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { snippetIndicator } from '../../content-view';
import { exportStatus } from '../../export-palette';
import { CopyIcon } from '../../icons';
import { actions } from '../../ipc';
import { formatCount } from '../../seo-view';
import { auditRef, Flash, HighlightToggle, useFlash } from './actions';
import { FactRow, LengthMeter, PageText, Section } from './parts';

// On-Page (spec `seo-sidebar.feature.md`, Sidebar): what search engines read from the page —
// title and description with their lengths, the URL and indexing tags, the heading outline, word
// count, and the link and image summaries. Everything is the audit's bounded snapshot facts.
// The headings' Copy as CSV (Phase 11 Task 1, `seo-exports.feature.md`) is formatted and written by main.

/** `n issue(s)` for a section whose categories have findings; nothing when it is clean. */
function IssueBadge({ audit, categories }: { readonly audit: SeoAudit; readonly categories: readonly SeoCategory[] }) {
  const mine = audit.findings.filter((finding) => categories.includes(finding.category));
  if (mine.length === 0) return null;
  const worst = mine.some((f) => f.severity === 'error') ? 'error' : mine.some((f) => f.severity === 'warning') ? 'warning' : 'info';
  return (
    <span className="seo-badge" data-severity={worst}>
      {mine.length === 1 ? '1 issue' : `${mine.length} issues`}
    </span>
  );
}

function Measured({ label, kind, value, total, min, max, cut, testId }: { readonly label: string; readonly kind: 'title' | 'description'; readonly value: SeoAudit['page']['title']; readonly total: number; readonly min: number; readonly max: number; readonly cut: SnippetCut | null; readonly testId: string }) {
  const text = value?.text ?? '';
  // Characters are counted against the guide range; "too long" is the width (Phase 2.5 Task 3, seo-content.spec.ts).
  const indicator = snippetIndicator(value?.length ?? null, cut, minSnippetWidth(kind));
  return (
    <div className="seo-measured" data-testid={testId}>
      <div className="seo-measured-head">
        <span className="seo-row-label">{label}</span>
        {total > 1 ? <span className="seo-chip">{formatCount(total)} found</span> : null}
      </div>
      {text === '' ? (
        <span className="seo-missing seo-measured-value" data-testid={`${testId}-value`} data-missing="true">
          {total === 0 ? 'Missing' : 'Empty'}
        </span>
      ) : (
        <PageText value={text} lines={3} className="seo-measured-value" testId={`${testId}-value`} />
      )}
      <LengthMeter length={value?.length ?? 0} min={min} max={max} indicator={indicator} testId={`${testId}-length`} />
      {cut ? (
        <p className="seo-note seo-measured-width" data-testid={`${testId}-width`} data-truncated={cut.truncated}>
          {formatPx(cut.width)} wide, about {formatPx(cut.budget)} fit{cut.truncated ? ': a result cuts it (see Content)' : ''}
        </p>
      ) : null}
    </div>
  );
}

function Addresses({ url, canonical }: Pick<SeoAudit['page'], 'url' | 'canonical'>) {
  const same = canonical === url && url.length < SNAPSHOT_LIMITS.maxUrlChars;
  if (same)
    return (
      <div className="seo-row">
        <dt className="seo-row-label">Self-canonical</dt>
        <dd className="seo-row-value seo-mono" data-testid="seo-fact-canonical">
          <bdi data-testid="seo-fact-url">{url}</bdi>
        </dd>
      </div>
    );
  if (!canonical || canonical === url)
    return (
      <>
        <FactRow label="URL" value={url} testId="seo-fact-url" mono />
        <FactRow label="Canonical" value={canonical} testId="seo-fact-canonical" mono />
      </>
    );
  let start = 0,
    end = 0;
  const length = Math.min(url.length, canonical.length);
  while (start < length && url[start] === canonical[start]) start++;
  while (start + end < length && url.at(-end - 1) === canonical.at(-end - 1)) end++;
  return (
    <>
      {[url, canonical].map((address, i) => (
        <div className="seo-row" key={i}>
          <dt className="seo-row-label">{i ? 'Canonical' : 'URL'}</dt>
          <dd className="seo-row-value seo-mono">
            <bdi data-testid={i ? 'seo-fact-canonical' : 'seo-fact-url'}>
              {address.slice(0, start)}
              <mark>{address.slice(start, address.length - end)}</mark>
              {address.slice(address.length - end)}
            </bdi>
          </dd>
        </div>
      ))}
    </>
  );
}

export function OnPage({
  audit,
  tab,
  shortcut,
}: {
  readonly audit: SeoAudit;
  readonly tab: TabState;
  readonly shortcut: (to: 'content' | 'links' | 'images', source: HTMLElement, destination: string) => void;
}) {
  const mobile = audit.content.snippet.descriptionMobile;
  const page = audit.page;
  const levels = [1, 2, 3, 4, 5, 6].map((level) => page.headings.filter((h) => h.level === level).length);
  const [message, flash] = useFlash();
  return (
    <div className="seo-onpage" data-testid="seo-onpage">
      <Section title="Search appearance" badge={<IssueBadge audit={audit} categories={['title', 'meta-description']} />}>
        <Measured label="Title" kind="title" value={page.title} total={page.titleTotal} min={TITLE_MIN_CHARS} max={TITLE_MAX_CHARS} cut={audit.content.snippet.title} testId="seo-fact-title" />
        <Measured label="Meta description" kind="description" value={page.description} total={page.descriptionTotal} min={DESCRIPTION_MIN_CHARS} max={DESCRIPTION_MAX_CHARS} cut={audit.content.snippet.descriptionDesktop} testId="seo-fact-description" />
        {mobile?.truncated && (
          <button type="button" className="seo-link-button mobile-cut" data-testid="seo-mobile-cut" onClick={(e) => shortcut('content', e.currentTarget, 'seo-content-snippet')}>
            Mobile cuts off at {formatPx(mobile.budget)} · Preview in Content
          </button>
        )}
      </Section>

      <Section title="URL and indexing" badge={<IssueBadge audit={audit} categories={['url', 'canonical', 'indexing', 'language', 'mobile']} />}>
        <dl className="seo-rows">
          <Addresses url={page.url} canonical={page.canonical} />
          <FactRow label="Meta robots" value={page.robots} testId="seo-fact-robots" />
          <FactRow label="Language" value={page.lang} testId="seo-fact-lang" />
          <FactRow label="Viewport" value={page.viewport} testId="seo-fact-viewport" />
        </dl>
      </Section>

      <Section title="Headings" badge={<IssueBadge audit={audit} categories={['headings']} />} testId="seo-headings-section">
        <div className="seo-heading-counts" aria-label="Headings by level">
          {levels.map((count, index) => (
            <span key={index} className="seo-heading-count" data-empty={count === 0}>
              <span className="seo-tag">H{index + 1}</span>
              {formatCount(count)}
            </span>
          ))}
        </div>
        {page.headings.length > 0 ? (
          <div className="seo-panel-tools">
            <HighlightToggle tab={tab} mode="headings" label="Highlight on page" testId="seo-highlight-headings" />
            <button
              type="button"
              className="seo-toggle"
              data-testid="seo-headings-copy-csv"
              onClick={() => {
                void actions.copySeoCsv(tab.id, auditRef(audit), 'headings').then((copied) => flash(exportStatus('headings', copied)));
              }}
            >
              <CopyIcon />
              <span>Copy as CSV</span>
            </button>
          </div>
        ) : null}
        {page.headings.length === 0 ? (
          <p className="seo-empty-line">No headings on this page.</p>
        ) : (
          <ol className="seo-outline" data-testid="seo-headings">
            {page.headings.map((heading, index) => (
              <li key={index} className={`seo-outline-item seo-outline-level-${heading.level}`} data-testid="seo-heading" data-level={heading.level}>
                <span className="seo-tag" data-level={heading.level}>
                  H{heading.level}
                </span>
                {heading.imageOnly && <span className="seo-tag">{heading.text ? 'Image alt' : 'Image'}</span>}
                {heading.text === '' ? <span className="seo-missing">Empty heading</span> : <PageText value={heading.text} />}
              </li>
            ))}
          </ol>
        )}
        {page.headingTotal > page.headings.length ? <p className="seo-note">Showing the first {formatCount(page.headings.length)} of {formatCount(page.headingTotal)} headings.</p> : null}
      </Section>

      <nav className="sheet-shortcuts" aria-label="Page totals">
        <button type="button" className="seo-toggle" data-testid="seo-jump-content" onClick={(e) => shortcut('content', e.currentTarget, 'seo-content-ngrams')}>
          Content <span data-testid="seo-fact-words">{formatCount(page.wordCount)}</span>
          {page.textTruncated && '+'} words
        </button>
        <button type="button" className="seo-toggle" data-testid="seo-jump-links" onClick={(e) => shortcut('links', e.currentTarget, 'seo-links-search')}>
          Links <span>{formatCount(page.links.total)}</span>
        </button>
        <button type="button" className="seo-toggle" data-testid="seo-jump-images" onClick={(e) => shortcut('images', e.currentTarget, 'seo-images-shown')}>
          Images <span data-testid="seo-images-total">{formatCount(page.images.total)}</span>
        </button>
      </nav>
      <details className="sheet-details">
        <summary>Link and image totals</summary>
        <p data-testid="seo-links-total">
          {page.links.analysed < page.links.total
            ? `First ${formatCount(page.links.analysed)} of ${formatCount(page.links.total)} links analysed.`
            : `${formatCount(page.links.total)} links on the page.`}
        </p>
        <span data-testid="seo-links-internal">{formatCount(page.links.internal)}</span> internal · <span data-testid="seo-links-external">{formatCount(page.links.external)}</span> external ·{' '}
        <span data-testid="seo-links-nofollow">{formatCount(page.links.nofollow)}</span> nofollow · <span data-testid="seo-links-other">{formatCount(page.links.other)}</span> other
        <p>
          <span data-testid="seo-images-missing-alt">{formatCount(page.images.missingAlt)}</span> missing alt text among {formatCount(page.images.analysed)} checked images
        </p>
      </details>
      <Flash message={message} testId="seo-onpage-flash" />
    </div>
  );
}
