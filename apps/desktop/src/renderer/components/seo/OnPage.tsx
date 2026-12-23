import { auditCoverage, formatPx, isCut, minSnippetWidth, relFlags, type Reading, type SeoAudit, type SnippetCut } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { SNIPPET_ELLIPSIS } from '@app/specs/seo-content.spec';
import { DESCRIPTION_MAX_CHARS, DESCRIPTION_MIN_CHARS, TITLE_MAX_CHARS, TITLE_MIN_CHARS } from '@app/specs/seo-rules.spec';
import { SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { snippetIndicator } from '../../content-view';
import { exportStatus } from '../../export-palette';
import { CopyIcon } from '../../icons';
import { actions } from '../../ipc';
import { formatCount, isolatedTooltip, type LengthIndicator } from '../../seo-view';
import { cutWords, onPageAnswers } from '../../sheet-view';
import { StatusMark } from '../StatusMark';
import { auditRef, Flash, HighlightToggle, useFlash } from './actions';
import { FactRow, PageText } from './parts';
import { CutText, SheetCard, SheetSection, Verdict } from './SheetSection';

// On-Page (spec `seo-sidebar.feature.md`, Sidebar): what search engines read from the page —
// title and description with their lengths, the heading outline, the URL and indexing tags, word
// count, and the link and image summaries, each a row of one card that answers in one line
// (`sheet-view.ts`). Everything is the audit's bounded snapshot facts.
// The headings' Copy as CSV (Phase 11 Task 1, `seo-exports.feature.md`) is formatted and written by main.

const VERDICT: Readonly<Record<LengthIndicator, { readonly label: string; readonly tone: 'ok' | 'warning' | 'error' }>> = {
  missing: { label: 'Missing', tone: 'error' },
  short: { label: 'Too short', tone: 'warning' },
  ok: { label: 'Good length', tone: 'ok' },
  long: { label: 'Too long', tone: 'warning' },
};

/** A field of the search result: its verdict beside its name, its text with the words a result drops marked, and one line of numbers. */
function Measured({ label, kind, unread, value, total, min, max, cut, mobile, testId }: { readonly label: string; readonly kind: 'title' | 'description'; /** The page has it, past frost's time limit. */ readonly unread: boolean; readonly value: SeoAudit['page']['title']; readonly total: number; readonly min: number; readonly max: number; readonly cut: SnippetCut | null; readonly mobile?: SnippetCut | null; readonly testId: string }) {
  const text = value?.text ?? '';
  // Characters are counted against the guide range; "too long" is the width (Phase 2.5 Task 3, seo-content.spec.ts).
  const indicator = snippetIndicator(value?.length ?? null, cut, minSnippetWidth(kind));
  const verdict = unread ? ({ label: 'Not read', tone: 'warning' } as const) : mobile?.truncated && indicator !== 'long' ? ({ label: 'Cut off on mobile', tone: 'warning' } as const) : VERDICT[indicator];
  const dropped = cutWords(text, mobile?.truncated ? mobile : cut);
  return (
    <div className="sheet-field" data-testid={testId}>
      <div className="sheet-field-head">
        <span className="seo-row-label">{label}</span>
        {total > 1 ? <span className="seo-chip">{formatCount(total)} found</span> : null}
        <Verdict tone={verdict.tone} testId={`${testId}-verdict`}>
          {verdict.label}
        </Verdict>
      </div>
      {text === '' ? (
        <span className="seo-missing" data-testid={`${testId}-value`} data-missing="true">
          {unread ? 'Not read' : total === 0 ? 'Missing' : 'Empty'}
        </span>
      ) : (
        <bdi className="seo-page-text sheet-field-value" data-kind={kind} dir="auto" title={isolatedTooltip(text)} data-testid={`${testId}-value`}>
          {/* A text not read to its end ends in an ellipsis: more words follow the ones marked. */}
          {dropped ? <CutText kept={dropped.kept} lost={dropped.lost + (isCut(value!) ? SNIPPET_ELLIPSIS : '')} /> : text}
        </bdi>
      )}
      {unread ? null : (
        <p className="sheet-field-line" data-testid={`${testId}-length`} data-indicator={indicator}>
          <span>
            <strong data-testid={`${testId}-length-count`}>{formatCount(value?.length ?? 0)}</strong> characters ({min}–{max})
          </span>
          {cut ? (
            <span data-testid={`${testId}-width`} data-truncated={cut.truncated}>
              <strong>{formatPx(cut.width)}</strong> of {formatPx(cut.budget)}
            </span>
          ) : null}
        </p>
      )}
    </div>
  );
}

/** Why the outline has fewer headings than the page: a full list, a page read in part, or hidden ones, which are never listed. */
function headingsLeftOut(page: SeoAudit['page'], { read }: Reading): string {
  const total = formatCount(page.headingTotal);
  if (read === 'part' && page.headings.length >= SNAPSHOT_LIMITS.maxHeadings) return `Showing the first ${formatCount(page.headings.length)} of ${total} headings, hidden ones included.`;
  if (read !== 'full') return `The page has ${total} ${page.headingTotal === 1 ? 'heading' : 'headings'}, not all of them read.`;
  const hidden = page.headingTotal - page.headings.length;
  return `${formatCount(hidden)} hidden ${hidden === 1 ? 'heading is' : 'headings are'} not listed.`;
}

function Addresses({ url, canonical, unread, cut }: Pick<SeoAudit['page'], 'url' | 'canonical'> & { readonly unread: boolean; readonly cut: boolean }) {
  const same = canonical === url && !cut;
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
        <FactRow label="Canonical" value={canonical} testId="seo-fact-canonical" mono unread={unread} />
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
  const { page } = audit;
  const { title, descriptionDesktop, descriptionMobile } = audit.content.snippet;
  const { inputs } = auditCoverage(audit);
  const answers = onPageAnswers(audit);
  const levels = [1, 2, 3, 4, 5, 6].map((level) => ({ level, count: page.headings.filter((h) => h.level === level).length })).filter(({ count }) => count > 0);
  // A rel that was cut may go on to say it.
  const moreNofollow = page.linkList.some((link) => link.relTruncated && !relFlags(link).nofollow);
  const [message, flash] = useFlash();
  return (
    <div className="seo-onpage" data-testid="seo-onpage">
      <SheetCard>
        <SheetSection title="Search appearance" answer={answers.search} open testId="seo-search-section">
          <Measured label="Title" kind="title" unread={inputs.title.read === 'none'} value={page.title} total={page.titleTotal} min={TITLE_MIN_CHARS} max={TITLE_MAX_CHARS} cut={title} testId="seo-fact-title" />
          <Measured label="Meta description" kind="description" unread={inputs.description.read === 'none'} value={page.description} total={page.descriptionTotal} min={DESCRIPTION_MIN_CHARS} max={DESCRIPTION_MAX_CHARS} cut={descriptionDesktop} mobile={descriptionMobile} testId="seo-fact-description" />
          {descriptionMobile?.truncated && (
            <div className="sheet-next">
              <span className="sheet-next-why">
                <StatusMark status="warning" />
                Mobile stops at about {formatPx(descriptionMobile.budget)}
              </span>
              <button type="button" className="panel-button" data-testid="seo-mobile-cut" onClick={(e) => shortcut('content', e.currentTarget, 'seo-content-snippet')}>
                Preview in Content
              </button>
            </div>
          )}
        </SheetSection>

        <SheetSection title="Headings" answer={answers.headings} open testId="seo-headings-section">
          {page.headings.length === 0 ? (
            <p className="seo-empty-line">{page.headingTotal === 0 ? 'No headings on this page.' : inputs.headings.read === 'none' ? 'Headings not read.' : 'No visible headings on this page.'}</p>
          ) : (
            <>
              <div className="sheet-tools">
                <div className="seo-heading-counts" role="group" aria-label="Headings by level">
                  {levels.map(({ level, count }) => (
                    <span key={level} className="seo-heading-count">
                      <span className="seo-tag">H{level}</span>
                      {formatCount(count)}
                    </span>
                  ))}
                </div>
                <span className="sheet-icon-actions">
                  <HighlightToggle tab={tab} mode="headings" label={<span className="visually-hidden">Highlight on page</span>} testId="seo-highlight-headings" />
                  <button
                    type="button"
                    className="seo-toggle"
                    data-testid="seo-headings-copy-csv"
                    title="Copy as CSV"
                    onClick={() => {
                      void actions.copySeoCsv(tab.id, auditRef(audit), 'headings').then((copied) => flash(exportStatus('headings', copied)));
                    }}
                  >
                    <CopyIcon />
                    <span className="visually-hidden">Copy as CSV</span>
                  </button>
                </span>
              </div>
              <ol className="seo-outline" data-testid="seo-headings">
                {page.headings.map((heading, index) => (
                  <li key={index} className={`seo-outline-item seo-outline-level-${heading.level}`} data-testid="seo-heading" data-level={heading.level}>
                    <span className="seo-tag" data-level={heading.level}>
                      H{heading.level}
                    </span>
                    {heading.imageOnly && <span className="seo-tag">{heading.text ? 'Image alt' : 'Image'}</span>}
                    {heading.text === '' ? <span className="seo-missing">{heading.truncated ? 'Text not read' : 'Empty heading'}</span> : <PageText value={heading.text} />}
                  </li>
                ))}
              </ol>
            </>
          )}
          {page.headingTotal > page.headings.length ? <p className="seo-note">{headingsLeftOut(page, inputs.headings)}</p> : null}
        </SheetSection>

        <SheetSection title="URL and indexing" answer={answers.url} testId="seo-url-section">
          <dl className="seo-rows">
            <Addresses url={page.url} canonical={page.canonical} unread={inputs.canonical.read === 'none'} cut={inputs.url.read !== 'full' || inputs.canonicalUrl.read !== 'full'} />
            <FactRow label="Meta robots" value={page.robots} testId="seo-fact-robots" unread={inputs.robotsMeta.read !== 'full' && !page.robots} note={inputs.robotsMeta.read === 'part' ? (audit.indexability.robotsMeta.length === page.robotsTotal ? 'Not read to its end' : page.robotsTotal === null ? 'Not all of them read' : `${formatCount(audit.indexability.robotsMeta.length)} of ${formatCount(page.robotsTotal)} read`) : null} />
            <FactRow label="Language" value={page.lang} testId="seo-fact-lang" />
            <FactRow label="Viewport" value={page.viewport} testId="seo-fact-viewport" />
          </dl>
        </SheetSection>

        <SheetSection title="Content" answer={answers.content} testId="seo-content-section">
          <div className="sheet-next">
            {inputs.text.read === 'none' ? (
              <span>Words not counted</span>
            ) : (
              <span>
                <strong data-testid="seo-fact-words">{formatCount(page.wordCount)}</strong>
                {page.textTruncated && '+'} words of text{page.partial && ' in the part read'}
              </span>
            )}
            <button type="button" className="panel-button" data-testid="seo-jump-content" onClick={(e) => shortcut('content', e.currentTarget, 'seo-content-ngrams')}>
              Open Content
            </button>
          </div>
        </SheetSection>

        <SheetSection title="Links" answer={answers.links} testId="seo-links-section">
          <p data-testid="seo-links-total">
            {page.links.analysed > 0 && page.links.analysed < page.links.total
              ? `First ${formatCount(page.links.analysed)} of ${formatCount(page.links.total)} links analysed.`
              : `${formatCount(page.links.total)} links on the page.`}
          </p>
          <div className="sheet-next">
            {inputs.links.read === 'none' ? (
              <span>Not read</span>
            ) : (
              <span>
                <strong data-testid="seo-links-internal">{formatCount(page.links.internal)}</strong> internal · <strong data-testid="seo-links-external">{formatCount(page.links.external)}</strong> external ·{' '}
                <strong data-testid="seo-links-nofollow">{formatCount(page.links.nofollow)}</strong>
                {moreNofollow && '+'} nofollow · <strong data-testid="seo-links-other">{formatCount(page.links.other)}</strong> other
              </span>
            )}
            <button type="button" className="panel-button" data-testid="seo-jump-links" onClick={(e) => shortcut('links', e.currentTarget, 'seo-links-search')}>
              Open Links
            </button>
          </div>
        </SheetSection>

        <SheetSection title="Images" answer={answers.images} testId="seo-images-section">
          <p>
            <strong data-testid="seo-images-total">{formatCount(page.images.total)}</strong> {page.images.total === 1 ? 'image' : 'images'} on the page
          </p>
          <div className="sheet-next">
            {inputs.images.read === 'none' ? (
              <span>Alt text not checked</span>
            ) : (
              <span>
                <strong data-testid="seo-images-missing-alt">{formatCount(page.images.missingAlt)}</strong> missing alt text among {formatCount(page.images.analysed)} checked images
              </span>
            )}
            <button type="button" className="panel-button" data-testid="seo-jump-images" onClick={(e) => shortcut('images', e.currentTarget, 'seo-images-shown')}>
              Open Images
            </button>
          </div>
        </SheetSection>
      </SheetCard>
      <Flash message={message} testId="seo-onpage-flash" />
    </div>
  );
}
