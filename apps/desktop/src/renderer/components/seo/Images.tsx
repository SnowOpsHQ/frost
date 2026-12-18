import { PreviewImage } from '../PreviewImage';
import { ImagePreview } from './ImagePreview';
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { altState, filterImages, imageCounts, isLazyInFirstViewport, isOversized, lacksDimensions, type AltState, type PageImage, type SeoAudit } from '@app/seo-core';
import type { SeoRuleId } from '@app/specs/seo-rules.spec';
import type { TabState } from '@app/specs/browser.spec';
import { IMAGE_FILTERS, type ImageFilter } from '@app/specs/seo-sidebar.spec';
import { exportStatus } from '../../export-palette';
import { CopyIcon, ImagesIcon } from '../../icons';
import { actions } from '../../ipc';
import { declaredSize, formatCount, formatSize, oversizeRatio } from '../../seo-view';
import { sourceName, auditRef, Flash, HighlightToggle, PanelIssues, UrlActions, useFlash } from './actions';
import { PageText } from './parts';

// Images (acceptance `seo-panels.feature.md`, Images): each image's source (text; only http(s)
// sources can be opened, in a background tab through main), its alt (missing, decorative or the
// text), the declared width/height attributes, the size it is shown at against its file's size
// (oversized past IMAGE_OVERSIZE_FACTOR), and its `loading`. Thumbnails use only raster previews from main.
// Copy as CSV (Phase 11 Task 1, `seo-exports.feature.md`): main formats the rows the current filter
// selects (No alt: the missing-alt CSV) from the shown audit and writes its own clipboard.

const FILTER_LABELS: Readonly<Record<ImageFilter, string>> = {
  all: 'All',
  'missing-alt': 'No alt',
  'no-dimensions': 'No size attrs',
  oversized: 'Oversized',
  'lazy-first-viewport': 'Lazy, first screen',
};
const ALT_LABELS: Readonly<Record<AltState, string>> = { missing: 'Missing alt', decorative: 'Decorative (alt="")', present: 'Alt' };

const ImageRow = memo(function ImageRow({
  image,
  index,
  audit,
  open,
  row,
  onToggle,
  tabId,
  flash,
}: {
  readonly image: PageImage;
  readonly index: number;
  readonly audit: SeoAudit;
  readonly open: boolean;
  readonly row: number;
  readonly onToggle: (row: number | null) => void;
  readonly tabId: number;
  readonly flash: (message: string) => void;
}) {
  const [thumbnail, setThumbnail] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const name = sourceName(image.src);
  const alt = altState(image);
  const oversized = isOversized(image);
  const lazyFirst = isLazyInFirstViewport(image);
  const noSize = lacksDimensions(image);
  const loading = image.loading?.trim().toLowerCase() || null;
  return (
    <li
      className="seo-table-row"
      data-testid="seo-image-row"
      data-alt={alt}
      data-oversized={oversized}
      data-lazy-first-viewport={lazyFirst}
      data-no-dimensions={noSize}
      data-open={open}
    >
      <div className="image-row-heading">
        <button
          className="image-thumbnail"
          type="button"
          aria-label={`Preview ${name}`}
          aria-haspopup="dialog"
          disabled={!thumbnail}
          title={thumbnail ? 'Preview image' : 'Preview unavailable'}
          onClick={() => setPreview(thumbnail)}
        >
          <PreviewImage
            className="image-thumbnail-content"
            input={{ kind: 'image', tabId, audit: auditRef(audit), index }}
            onReady={setThumbnail}
            fallback={<ImagesIcon />}
          />
        </button>
        <button type="button" className="seo-table-main" aria-expanded={open} onClick={() => onToggle(open ? null : row)}>
          <span className="seo-table-line">
            <PageText value={image.src ? name : 'No source'} className="seo-table-title seo-mono" />
            <span data-testid="seo-image-rendered">{formatSize(image.rendered) ?? 'No layout size'}</span>
          </span>
          <span className="seo-table-line">
            <span className="seo-alt" data-alt={alt}>
              {ALT_LABELS[alt]}
            </span>
            {alt === 'present' ? <PageText value={image.alt!.text} className="seo-table-title" testId="seo-image-alt" /> : <span className="seo-table-title" />}
          </span>
          <span className="seo-table-line seo-image-flags">
            {noSize ? (
              <span className="seo-flag" data-flag="warn">
                no width/height
              </span>
            ) : null}
            {oversized ? (
              <span className="seo-flag" data-flag="warn" data-testid="seo-image-oversized">
                oversized {oversizeRatio(image.rendered, image.natural)}
              </span>
            ) : null}
            {lazyFirst ? (
              <span className="seo-flag" data-flag="warn" data-testid="seo-image-lazy-first">
                lazy in first screen
              </span>
            ) : null}
          </span>
        </button>
      </div>
      {preview && <ImagePreview image={image} source={preview} dismiss={() => setPreview(null)} />}
      <div className="file-details" hidden={!open}>
        <bdi className="seo-mono" data-testid="seo-image-src">
          {image.src}
        </bdi>
        <span className="seo-image-facts">
          <span className="seo-image-fact" data-missing={declaredSize(image.width, image.height) === null}>
            <span className="seo-image-fact-label">Attrs</span>
            <PageText value={declaredSize(image.width, image.height) ?? 'none'} testId="seo-image-declared" />
          </span>
          <span className="seo-image-fact">
            <span className="seo-image-fact-label">File</span>
            <span data-testid="seo-image-natural">{formatSize(image.natural) ?? 'not loaded'}</span>
          </span>
        </span>
        {loading ? <PageText value={`loading=${loading}`} className="seo-flag seo-flag-plain" testId="seo-image-loading" /> : null}
        {image.inFirstViewport ? <span className="seo-flag seo-flag-plain">first screen</span> : null}
      </div>
      {open || alt === 'missing' || oversized || lazyFirst || noSize ? <UrlActions tabId={tabId} audit={audit} url={image.src} flash={flash} /> : null}
    </li>
  );
});

export const IMAGE_FINDING_FILTERS: Readonly<Partial<Record<SeoRuleId, ImageFilter>>> = {
  'images-missing-alt': 'missing-alt',
  'images-missing-dimensions': 'no-dimensions',
  'images-oversized': 'oversized',
  'images-lazy-in-first-viewport': 'lazy-first-viewport',
};

export function Images({ audit, tab, rule }: { readonly audit: SeoAudit; readonly tab: TabState; readonly rule?: SeoRuleId }) {
  const initialFilter = rule && IMAGE_FINDING_FILTERS[rule];
  const [filter, setFilter] = useState<ImageFilter>(initialFilter ?? 'all');
  const [openRow, setOpenRow] = useState<number | null>(initialFilter ? 0 : null);
  const table = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (initialFilter) table.current?.querySelector<HTMLButtonElement>('.seo-table-main')?.focus();
  }, [initialFilter]);
  const [message, flash] = useFlash();
  const page = audit.page;
  const list = page.imageList;
  const counts = useMemo(() => imageCounts(list), [list]);
  const rows = useMemo(() => {
    const matches = new Set(filterImages(list, filter));
    return list.flatMap((image, index) => matches.has(image) ? [{ image, index }] : []);
  }, [list, filter]);
  const empty = IMAGE_FILTERS.filter((value) => value !== 'all' && !counts[value]);
  const filterButton = (value: ImageFilter) => (
    <button
      key={value}
      type="button"
      className="seo-chip-button"
      data-testid="seo-images-filter"
      data-filter={value}
      aria-pressed={filter === value}
      onClick={() => {
        setFilter(value);
        setOpenRow(null);
      }}
    >
      {FILTER_LABELS[value]}
      <span className="seo-segment-count" data-testid={value === 'all' ? 'seo-images-total-count' : `seo-images-count-${value}`}>
        {formatCount(counts[value])}
      </span>
    </button>
  );
  return (
    <div className="seo-images" data-testid="seo-images">
      <section ref={table} className="seo-section seo-table-section">
        {page.images.total > list.length ? (
          <p className="seo-note" data-testid="seo-images-capped">
            Showing the first {formatCount(list.length)} of {formatCount(page.images.total)} images.
          </p>
        ) : null}
        <div className="seo-chips" role="group" aria-label="Show images">
          {IMAGE_FILTERS.filter((value) => value === 'all' || counts[value] > 0).map(filterButton)}
          {empty.length > 0 && (
            <details className="sheet-details">
              <summary>More</summary>
              {empty.map(filterButton)}
            </details>
          )}
        </div>
        <div className="seo-panel-tools">
          <button
            type="button"
            className="seo-toggle"
            data-testid="seo-images-copy-csv"
            disabled={rows.length === 0}
            onClick={() => {
              void actions.copySeoCsv(tab.id, auditRef(audit), 'images', filter).then((copied) => flash(exportStatus('images', copied)));
            }}
          >
            <CopyIcon />
            <span>Copy as CSV</span>
          </button>
        </div>
        <p className="seo-note">{tab.location ? 'Thumbnails are unavailable in proxy locations.' : 'Thumbnails are requested from the site without cookies.'}</p>
        <p className="seo-table-count" data-testid="seo-images-shown" data-count={rows.length}>
          {filter === 'all' ? `${formatCount(rows.length)} ${rows.length === 1 ? 'image' : 'images'}` : `${formatCount(rows.length)} of ${formatCount(list.length)} images`}
        </p>
        {rows.length === 0 ? (
          <p className="seo-empty-line">{list.length === 0 ? 'This page has no images.' : 'No images match.'}</p>
        ) : (
          <ul className="seo-table" data-testid="seo-images-table" aria-label="Images">
            {rows.map(({ image, index: original }, index) => (
              <ImageRow key={`${tab.id}:${audit.takenAt}:${original}`} index={original} image={image} audit={audit} open={openRow === index} row={index} onToggle={setOpenRow} tabId={tab.id} flash={flash} />
            ))}
          </ul>
        )}
      </section>
      <PanelIssues audit={audit} categories={['images']} clean="No image issues found." />
      <div className="seo-panel-tools">
        <HighlightToggle
          tab={tab}
          mode="lazy-images"
          label={`Highlight lazy images on page (${list.filter((image) => image.loading?.trim().toLowerCase() === 'lazy').length})`}
          testId="seo-highlight-lazy-images"
        />
      </div>
      <Flash message={message} testId="seo-images-flash" />
    </div>
  );
}
