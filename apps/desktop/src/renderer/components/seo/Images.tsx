import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { altState, auditCoverage, filterImages, isLazyInFirstViewport, isOversized, lacksDimensions, type PageImage, type SeoAudit } from '@app/seo-core';
import type { SeoRuleId } from '@app/specs/seo-rules.spec';
import type { TabState } from '@app/specs/browser.spec';
import type { ImageFilter } from '@app/specs/seo-sidebar.spec';
import { exportStatus } from '../../export-palette';
import { CopyIcon, ImagesIcon } from '../../icons';
import { useFocusFallback } from '../../hooks/usePanelParts';
import { IMAGE_CHECKS, IMAGES_SHOWN, imageCheckResult, imageCheckRule, imageCheckStatus, imageCheckWords, imageRestTitle, imagesHeading, imagesLeadStatus, otherImageFindings, worstImageCheck, type ImageCheck } from '../../images-view';
import { actions } from '../../ipc';
import { declaredSize, formatCount, formatSize, rowIds, oversizeRatio } from '../../seo-view';
import { readScope } from '../../sheet-view';
import { PreviewImage } from '../PreviewImage';
import { StatusMark } from '../StatusMark';
import { auditRef, CutNote, Flash, HighlightToggle, IssueList, sourceName, UrlActions, useFlash } from './actions';
import { ImagePreview } from './ImagePreview';
import { Evidence } from './Overview';
import { PageText, SEVERITY_LABEL } from './parts';
import { KeptDetails, useKept } from './SheetSection';
import '../../seo-page.css';

// Images (acceptance `seo-panels.feature.md`, Panels): the worst check's result and the images it
// names, then the rest, then every check as a line that filters them. Each image's source is text;
// only http(s) sources can be opened, in a background tab through main. Thumbnails use only raster
// previews from main. Copy CSV (Phase 11 Task 1, `seo-exports.feature.md`): main formats the rows the
// chosen check selects from the shown audit and writes its own clipboard.

interface Entry {
  readonly image: PageImage;
  /** Its place in the audit's list. */
  readonly index: number;
  /** Its address and which of the images with that address it is: the same image in a later audit's list. */
  readonly id: string;
}

const isLazy = (image: PageImage) => image.loading?.trim().toLowerCase() === 'lazy';

const ImageRow = memo(function ImageRow({
  image,
  index,
  id,
  audit,
  lead,
  open,
  onToggle,
  tabId,
  flash,
}: Entry & {
  readonly audit: SeoAudit;
  /** The check whose card it is in: a larger picture, and its actions in words. */
  readonly lead: ImageCheck | null;
  readonly open: boolean;
  readonly onToggle: (row: string | null) => void;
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
  const cut = image.srcTruncated === true;
  const act = <UrlActions tabId={tabId} audit={audit} url={image.src} openLabel={lead ? 'Open' : undefined} icons={!lead} cut={cut} flash={flash} />;
  return (
    <li className="images-row" data-testid="seo-image-row" data-lead={lead !== null} data-alt={alt} data-oversized={oversized} data-lazy-first-viewport={lazyFirst} data-no-dimensions={noSize} data-open={open}>
      {/* Off screen its picture is let go, so it is never `disabled`: the focus stays on it. */}
      <button className="image-thumbnail" type="button" aria-label={`Preview ${name}`} aria-haspopup="dialog" aria-disabled={!thumbnail || undefined} title={thumbnail ? 'Preview image' : 'Preview unavailable'} onClick={() => setPreview(thumbnail)}>
        <PreviewImage className="image-thumbnail-content" input={{ kind: 'image', tabId, audit: auditRef(audit), index }} onReady={setThumbnail} fallback={<ImagesIcon />} />
      </button>
      {preview && <ImagePreview image={image} source={preview} dismiss={() => setPreview(null)} />}
      <div className="images-text">
        <button type="button" className="images-open" aria-expanded={open} title={open ? 'Hide the file’s details' : 'Show the file’s details'} onClick={() => onToggle(open ? null : id)}>
          <PageText value={image.src ? name : 'No source'} className="images-name" />
          <span className="images-size" data-testid="seo-image-rendered">
            {image.unread?.includes('rendered') ? 'Size not read' : (formatSize(image.rendered) ?? 'No layout size')}
          </span>
        </button>
        {alt === 'present' ? (
          <PageText value={image.alt!.text} className="images-alt" testId="seo-image-alt" />
        ) : lead === 'missing-alt' ? null : (
          <span className="images-alt" data-missing={alt === 'missing'}>
            {alt === 'missing' ? 'No alt text' : 'Decorative (alt="")'}
          </span>
        )}
        {noSize || oversized || lazyFirst ? (
          <span className="images-flags">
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
        ) : null}
        {lead ? act : null}
      </div>
      {lead ? null : act}
      <dl className="images-details" hidden={!open}>
        <div>
          <dt>URL</dt>
          <dd>
            <bdi className="seo-mono" dir="auto" data-testid="seo-image-src">
              {image.src || 'No source'}
            </bdi>
            <CutNote url={image.src} cut={cut} />
          </dd>
        </div>
        <div data-missing={declaredSize(image.width, image.height) === null}>
          <dt>Attributes</dt>
          <dd>
            <PageText value={declaredSize(image.width, image.height) ?? 'none'} testId="seo-image-declared" />
          </dd>
        </div>
        <div>
          <dt>File</dt>
          <dd data-testid="seo-image-natural">{image.unread?.includes('natural') ? 'not read' : (formatSize(image.natural) ?? 'not loaded')}</dd>
        </div>
        <div>
          <dt>Loading</dt>
          <dd>
            {loading ? <PageText value={loading} testId="seo-image-loading" /> : 'not set'}
            {image.inFirstViewport ? ' · on the first screen' : null}
          </dd>
        </div>
      </dl>
    </li>
  );
});

export const IMAGE_FINDING_FILTERS: Readonly<Partial<Record<SeoRuleId, ImageFilter>>> = Object.fromEntries(IMAGE_CHECKS.map((check) => [imageCheckRule(check).id, check]));

/** One group of images: the first `IMAGES_SHOWN`, then the rest on request. */
function ImageGroup({ id, entries, testId, row }: { /** Unique in the sheet. */ readonly id: string; readonly entries: readonly Entry[]; readonly testId: string; readonly row: (entry: Entry) => ReactNode }) {
  const [all, setAll] = useKept(id, false);
  const list = useRef<HTMLUListElement>(null);
  const added = useRef(false);
  useLayoutEffect(() => {
    if (!added.current) return;
    added.current = false;
    // The button that asked is gone: on to the first image it added.
    list.current?.children[IMAGES_SHOWN]?.querySelector<HTMLButtonElement>('.images-open')?.focus();
  });
  return (
    <>
      <ul ref={list} className="images-list" data-testid={testId}>
        {(all ? entries : entries.slice(0, IMAGES_SHOWN)).map(row)}
      </ul>
      {!all && entries.length > IMAGES_SHOWN ? (
        <button
          type="button"
          className="seo-toggle images-all"
          data-testid="seo-images-show-all"
          onClick={() => {
            added.current = true;
            setAll(true);
          }}
        >
          Show all {formatCount(entries.length)}
        </button>
      ) : null}
    </>
  );
}

export function Images({ audit, tab, rule }: { readonly audit: SeoAudit; readonly tab: TabState; readonly rule?: SeoRuleId }) {
  const panel = useRef<HTMLDivElement>(null);
  useFocusFallback(panel);
  const asked = rule && IMAGE_FINDING_FILTERS[rule];
  const [filter, setFilter] = useKept<ImageFilter>('images-filter', 'all', asked);
  const page = audit.page;
  const reading = auditCoverage(audit).inputs.images;
  const list = page.imageList;
  const entries = useMemo(() => {
    const ids = rowIds(list.map((image) => [JSON.stringify([image.src, image.alt, image.width, image.height, image.loading]), JSON.stringify([image.rendered, image.natural, image.inFirstViewport, image.cssSized, image.unread])]));
    return list.map((image, index) => ({ image, index, id: ids[index]! }));
  }, [list]);
  const worst = useMemo(() => worstImageCheck(list), [list]);
  const check: ImageCheck | null = filter === 'all' ? worst : filter;
  const { named, rest } = useMemo(() => {
    const matches = new Set(check === null ? [] : filterImages(list, check));
    return { named: entries.filter(({ image }) => matches.has(image)), rest: filter === 'all' ? entries.filter(({ image }) => !matches.has(image)) : [] };
  }, [entries, list, check, filter]);
  const [openRow, setOpenRow] = useKept<string | null>('images-row', null, asked ? named[0]?.id : undefined);
  const leadCard = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (asked) leadCard.current?.querySelector<HTMLButtonElement>('.images-open')?.focus();
  }, [asked]);
  const chosen = useRef(false);
  useLayoutEffect(() => {
    if (!chosen.current) return;
    chosen.current = false;
    heading.current?.focus({ preventScroll: true });
    leadCard.current?.scrollIntoView({ block: 'nearest' });
  });
  const choose = (next: ImageFilter) => {
    // The same check again changes nothing: no focus to move later.
    chosen.current = next !== filter;
    setFilter(next);
    setOpenRow(null);
  };
  const [message, flash] = useFlash();
  const finding = check === null ? undefined : audit.findings.find((one) => one.ruleId === imageCheckRule(check).id);
  const others = otherImageFindings(audit.findings);
  const fix = named.length > 0 && check !== null ? imageCheckRule(check) : null;
  const lazy = list.filter(isLazy).length;
  // The highlighter looks for itself: at the images past the list too, and on until it is turned off.
  const highlight = lazy > 0 || reading.read !== 'full' || tab.highlight === 'lazy-images';
  const shown = named.length + rest.length;
  const row = (lead: ImageCheck | null) => (entry: Entry) => (
    <ImageRow key={`${tab.id}:${audit.takenAt}:${entry.index}`} {...entry} audit={audit} lead={lead} open={openRow === entry.id} onToggle={setOpenRow} tabId={tab.id} flash={flash} />
  );
  return (
    <div ref={panel} className="seo-images" data-testid="seo-images">
      <section ref={leadCard} className="seo-section" data-testid="seo-images-lead" data-check={check ?? undefined} data-rule-id={fix?.id}>
        <div className="images-lead">
          <StatusMark status={check === null ? imagesLeadStatus(list, others, reading) : imageCheckStatus(list, check, reading)} />
          <div>
            <h3 ref={heading} tabIndex={-1} className="images-heading" data-testid="seo-images-shown" data-count={shown}>
              {fix ? <span className="visually-hidden">{SEVERITY_LABEL[fix.severity][0]}: </span> : null}
              {imagesHeading(page, check, reading, others.length)}
            </h3>
            {fix ? <p className="images-why">{imageCheckWords(check!).why}</p> : null}
          </div>
        </div>
        {named.length > 0 ? <ImageGroup key={`${filter}:${check}`} id={`images-all:${filter}:${check}`} entries={named} testId="seo-images-named" row={row(check)} /> : null}
        {fix ? (
          <KeptDetails id={`images-fix:${fix.id}`} className="sheet-details images-fix">
            <summary>Why and how to fix</summary>
            {finding ? <Evidence finding={finding} /> : <p>{fix.why}</p>}
            <p data-testid="seo-images-fix">{fix.fix}</p>
          </KeptDetails>
        ) : null}
        {check === null && others.length > 0 ? <IssueList findings={others} /> : null}
      </section>

      {check !== null && others.length > 0 ? (
        <section className="seo-section" data-testid="seo-images-other">
          <header className="seo-section-head">
            <h3 className="seo-section-title">Other image issues</h3>
            <span className="images-count">{formatCount(others.length)}</span>
          </header>
          <IssueList findings={others} />
        </section>
      ) : null}

      {rest.length > 0 ? (
        <section className="seo-section">
          <header className="seo-section-head">
            <h3 className="seo-section-title">{imageRestTitle(rest.map(({ image }) => image), check)}</h3>
            <span className="images-count">{formatCount(rest.length)}</span>
          </header>
          <ImageGroup key={`${check}`} id={`images-rest:${check}`} entries={rest} testId="seo-images-rest" row={row(null)} />
        </section>
      ) : null}

      {list.length > 0 || highlight ? (
        <section className="seo-section">
          <header className="seo-section-head">
            <h3 className="seo-section-title">Checks</h3>
          </header>
          <ul className="images-checks" aria-label="Show images by check">
            {list.length === 0 ? null : (
              <>
                <li>
                  <button type="button" className="images-check" data-testid="seo-images-filter" data-filter="all" aria-pressed={filter === 'all'} onClick={() => choose('all')}>
                    <span>All images</span>
                    <span className="images-result" data-testid="seo-images-total-count">
                      {formatCount(list.length)}
                      {page.images.total > list.length ? ` of ${formatCount(page.images.total)}` : null}
                    </span>
                  </button>
                </li>
                {IMAGE_CHECKS.map((value) => (
                  <li key={value}>
                    <button type="button" className="images-check" data-testid="seo-images-filter" data-filter={value} aria-pressed={filter === value} onClick={() => choose(value)}>
                      <StatusMark status={imageCheckStatus(list, value, reading)} />
                      <span>{imageCheckWords(value).label}</span>
                      <span className="images-result" data-testid={`seo-images-count-${value}`}>
                        {imageCheckResult(page, value, reading)}
                      </span>
                    </button>
                  </li>
                ))}
              </>
            )}
            <li className="images-lazy">
              <span>Lazy-loaded images</span>
              <span className="images-result" data-testid="seo-images-lazy-count">
                {list.length === 0 && page.images.total > 0 ? 'Not read' : `${formatCount(lazy)}${readScope(reading, list.length, page.images.total)}`}
              </span>
              {highlight ? (
                <span className="sheet-icon-actions">
                  <HighlightToggle tab={tab} mode="lazy-images" label={<span className="visually-hidden">Highlight lazy images on page</span>} testId="seo-highlight-lazy-images" />
                </span>
              ) : null}
            </li>
          </ul>
        </section>
      ) : null}

      {list.length > 0 ? (
        <div className="images-foot">
          <p>{tab.location ? 'Thumbnails are unavailable in proxy locations.' : 'Thumbnails are requested from the site without cookies.'}</p>
          <button
            type="button"
            className="seo-toggle"
            data-testid="seo-images-copy-csv"
            disabled={shown === 0}
            onClick={() => {
              void actions.copySeoCsv(tab.id, auditRef(audit), 'images', filter).then((copied) => flash(exportStatus('images', copied)));
            }}
          >
            <CopyIcon />
            <span>
              Copy CSV · {formatCount(shown)} {shown === 1 ? 'row' : 'rows'}
            </span>
          </button>
        </div>
      ) : null}
      <Flash message={message} testId="seo-images-flash" />
    </div>
  );
}
