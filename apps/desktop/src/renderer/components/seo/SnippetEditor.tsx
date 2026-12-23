import { Fragment, useId, useLayoutEffect, useMemo, useRef } from 'react';
import { auditCoverage, measureSnippet, serpPreview, type SeoAudit } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import {
  MAX_SNIPPET_VARIANTS,
  SERP_PREVIEW_LIMITS,
  SERP_PREVIEW_NOTE,
  SERP_PREVIEW_TOGGLE_LABELS,
  SERP_PREVIEW_TOGGLES,
  SNIPPET_VARIANT_DESCRIPTION_MAX_CHARS,
  SNIPPET_VARIANT_TITLE_MAX_CHARS,
  type SerpPreviewVariant,
} from '@app/specs/seo-content.spec';
import { capDescription, capTitle, cleanSiteName, SERP_TOGGLES_ON, siteNameOverride, standardPreview, trailCrumbs, variantChoices, widthRuler, type SerpToggles, type SnippetWidths, type StandardPreviewView } from '../../content-view';
import { copyPreviewJsonLd, copySnippetHtml, type ContentNotesApi } from '../../hooks/useContentNotes';
import { CodeIcon, PlusIcon } from '../../icons';
import { cutWords } from '../../sheet-view';
import { Chip, ChipGroup } from '../Chips';
import { StatusMark } from '../StatusMark';
import { auditRef } from './actions';
import { DesktopIcon, MobileIcon, PencilIcon, TagsIcon, TrashIcon } from './content-icons';
import { Section } from './parts';
import { Monogram, SerpPreviewVariants } from './SerpPreviewVariants';
import { CutText, SheetSection, useKept } from './SheetSection';

// The snippet editor (spec `seo-content.spec.ts`, Pixel widths and Snippet drafts; acceptance
// `seo-content.feature.md`): desktop and mobile result previews drawn by frost as text (no favicon,
// no remote resource: a monogram of the site name), the words a result would drop struck through. The page's own title and
// description come measured from the analysis worker (`audit.content.snippet`); a draft is the
// user's own text, measured here with the same table (`measureSnippet`). Not to scale.
// Phase 11 Task 3: the site name, breadcrumb trail, date and rating come from the audit alone
// (`serpPreview`); Top stories, Video and Recipe are frost's own cards (`SerpPreviewVariants`). The
// variant, the toggles and the site-name override are this panel's state for the session only.

export type Device = 'mobile' | 'desktop';
const DEVICE_LABEL: Readonly<Record<Device | 'both', string>> = { mobile: 'Mobile', desktop: 'Desktop', both: 'Both' };

/** A draft's measure, `null` parts for empty values (like the page's). */
function measureDraft(title: string, description: string): SnippetWidths {
  const m = measureSnippet(title, description);
  return { title: m.title.width > 0 ? m.title : null, descriptionDesktop: m.descriptionDesktop.width > 0 ? m.descriptionDesktop : null, descriptionMobile: m.descriptionMobile.width > 0 ? m.descriptionMobile : null };
}

/** A text's width against its limits, on one scale (`widthRuler`): lengths are SVG attributes, the numbers and the verdict are text. */
function Ruler({ field, widths }: { readonly field: 'title' | 'description'; readonly widths: SnippetWidths }) {
  const ruler = widthRuler(field, widths);
  const testId = `seo-width-${field}`;
  // The fills are square (their boundary's crisp ends, styles.css); this clip rounds the outer ends as the track's.
  const clip = `seo-width-clip-${useId().replace(/[^\w-]/g, '')}`;
  return (
    <div className="seo-width-meter" data-state={ruler.state} data-testid={testId}>
      <span className="seo-width-meter-label">{field === 'title' ? 'Title' : 'Description'}</span>
      <span className="seo-width-meter-width">
        {ruler.width}
        <span className="visually-hidden"> {ruler.limits}</span>
      </span>
      <span className="seo-width-meter-text" data-testid={`${testId}-text`}>
        {ruler.state === 'empty' ? null : <StatusMark status={ruler.state === 'fits' ? 'pass' : 'warning'} />}
        {ruler.verdict}
      </span>
      <svg className="seo-width-meter-bar" aria-hidden="true" focusable="false">
        <clipPath id={clip}>
          <rect x="0" y="3" width="100%" height="6" rx="3" />
        </clipPath>
        <rect className="seo-width-meter-track" x="0" y="3" width="100%" height="6" rx="3" />
        <g clipPath={`url(#${clip})`}>
          <rect className="seo-width-meter-fill" x="0" y="3" width={`${ruler.within}%`} height="6" />
          {ruler.past > 0 ? <rect className="seo-width-meter-fill" data-past="true" x={`${ruler.within}%`} y="3" width={`${ruler.past}%`} height="6" /> : null}
        </g>
        {ruler.marks.map((mark, i) => (
          <Fragment key={mark.label}>
            <rect className="seo-width-meter-mark" x={`${mark.at}%`} y="0" width="2" height="12" />
            {/* Its label ends at the mark; the last of two ends with the scale, clear of the first. */}
            <text className="seo-width-meter-limit" x={i > 0 ? '100%' : `${mark.at}%`} y="25" textAnchor="end">
              {mark.label}
            </text>
          </Fragment>
        ))}
      </svg>
    </div>
  );
}

/** A text and its cut on one device: `null` with no text; the kept and lost words only when a result drops some. */
interface ShownText {
  readonly shown: string;
  readonly truncated: boolean;
  readonly words: { readonly kept: string; readonly lost: string } | null;
}

function shownText(text: string, cut: SnippetWidths['title']): ShownText | null {
  return cut === null ? null : { shown: cut.shown, truncated: cut.truncated, words: cutWords(text, cut) };
}

/** A value whole, the words a result drops struck through; bidi-isolated text, a placeholder when empty. */
function Shown({ value, empty, className, testId }: { readonly value: ShownText | null; readonly empty: string; readonly className: string; readonly testId: string }) {
  if (value === null) {
    return (
      <span className={`${className} seo-serp-empty`} data-testid={testId} data-empty="true">
        {empty}
      </span>
    );
  }
  return (
    <bdi className={className} dir="auto" data-testid={testId} data-truncated={value.truncated}>
      {value.words ? <CutText {...value.words} struck /> : value.shown}
    </bdi>
  );
}

function Preview({ device, view, title, description, unread, named }: { /** Of this page's own texts, those it has and frost did not read. */ readonly unread: { readonly title: boolean; readonly description: boolean }; readonly device: Device; readonly view: StandardPreviewView; readonly title: ShownText | null; readonly description: ShownText | null; /** Its device in sight above it (the two side by side). */ readonly named: boolean }) {
  const Glyph = device === 'desktop' ? DesktopIcon : MobileIcon;
  return (
    <figure className="seo-serp" data-device={device} data-testid={`seo-serp-${device}`}>
      <figcaption className={named ? 'seo-serp-device' : 'visually-hidden'}>
        <Glyph />
        <span>{DEVICE_LABEL[device]}</span>
      </figcaption>
      <div className="seo-serp-card">
        <div className="seo-serp-site">
          <Monogram letter={view.monogram} testId={`seo-serp-${device}-monogram`} />
          <span className="seo-serp-site-text">
            <bdi className="seo-serp-host" dir="auto" data-testid={`seo-serp-${device}-site-name`}>
              {view.siteName}
            </bdi>
            <bdi className="seo-serp-path" dir="auto" data-testid={`seo-serp-${device}-trail`} data-truncated={view.trailTruncated}>
              {trailCrumbs(view.trail).map((crumb, i) => (
                <Fragment key={i}>
                  {i > 0 ? ' ' : null}
                  <span className="seo-serp-crumb">{crumb}</span>
                </Fragment>
              ))}
            </bdi>
          </span>
        </div>
        <Shown value={title} empty={unread.title ? 'Title not read' : 'No title'} className="seo-serp-title" testId={`seo-serp-${device}-title`} />
        {view.rating ? (
          <span className="seo-serp-rating" data-testid={`seo-serp-${device}-rating`}>
            <span className="seo-serp-stars" aria-hidden="true">
              {view.rating.stars}
            </span>
            <span>{view.rating.label}</span>
          </span>
        ) : null}
        <span className="seo-serp-description-row">
          {view.date ? (
            <span className="seo-serp-date" data-testid={`seo-serp-${device}-date`}>
              {view.date}
              {' — '}
            </span>
          ) : null}
          <Shown value={description} empty={unread.description ? 'Description not read' : 'No description: a search engine picks text from the page.'} className="seo-serp-description" testId={`seo-serp-${device}-description`} />
        </span>
      </div>
    </figure>
  );
}

/** `lead`: the device whose result a button elsewhere leads to: the page's own, in the standard format, over the reader's choices for this visit. */
export function SnippetEditor({ audit, tab, notes, flash, hidden, lead }: { readonly lead?: Device; readonly hidden: boolean; readonly audit: SeoAudit; readonly tab: TabState; readonly notes: ContentNotesApi; readonly flash: (message: string) => void }) {
  // `null`: the page's own title and description; a number: that draft's slot.
  const [selected, setSelected] = useKept<number | null>('snippet-source', null, lead && null);
  const draft = selected === null ? undefined : notes.drafts.find((d) => d.slot === selected);
  const current = draft ?? null;
  const measured: SnippetWidths = current ? measureDraft(current.title, current.description) : audit.content.snippet;
  const [device, setDevice] = useKept<Device | 'both' | undefined>('snippet-device', undefined, lead);
  // The device that drops words first.
  const first: Device = measured.descriptionMobile?.truncated ? 'mobile' : 'desktop';
  const display = device ?? first;
  const pageTitle = audit.page.title?.text ?? '';
  const pageDescription = audit.page.description?.text ?? '';
  const { inputs } = auditCoverage(audit);
  const unread = { title: current === null && inputs.title.read === 'none', description: current === null && inputs.description.read === 'none' };
  const full = notes.drafts.length >= MAX_SNIPPET_VARIANTS;
  // Session-only (never stored): the variant shown, the toggles and the site-name override.
  const [variant, setVariant] = useKept<SerpPreviewVariant>('snippet-format', 'standard', lead && 'standard');
  const [toggles, setToggles] = useKept<SerpToggles>('snippet-parts', SERP_TOGGLES_ON);
  const [siteNameInput, setSiteNameInput] = useKept('snippet-site-name', '');
  const override = siteNameOverride(siteNameInput);
  const ownFacts = useMemo(() => serpPreview(audit), [audit]);
  const facts = useMemo(() => (override === undefined ? ownFacts : serpPreview(audit, { siteName: override })), [audit, ownFacts, override]);
  const view = standardPreview(facts, toggles);
  const shownVariant = facts.variants[variant] ? variant : 'standard';
  const choices = variantChoices(facts);
  const text = current ?? { title: pageTitle, description: pageDescription };
  const title = shownText(text.title, measured.title);
  const descriptions = { mobile: shownText(text.description, measured.descriptionMobile), desktop: shownText(text.description, measured.descriptionDesktop) };
  const order: readonly Device[] = first === 'mobile' ? ['mobile', 'desktop'] : ['desktop', 'mobile'];
  const cutOn = order.filter((d) => (display === 'both' || display === d) && (title?.words || descriptions[d]?.words));

  // New draft may be the last there is room for, and Delete draft goes with its draft: the focus moves on.
  const root = useRef<HTMLDivElement>(null);
  const focusNext = useRef<'title' | 'source' | null>(null);
  useLayoutEffect(() => {
    const next = focusNext.current;
    if (next === null) return;
    focusNext.current = null;
    const find = (selector: string) => root.current?.querySelector<HTMLElement>(selector);
    if (next === 'title') find('[data-testid="seo-draft-title"]')?.focus();
    else (find('[data-testid="seo-snippet-source"][aria-pressed="true"]') ?? find('[data-testid="seo-snippet-add"]'))?.focus();
  });

  const copy = async () => {
    await notes.flush();
    const ok = await copySnippetHtml(tab.id, auditRef(audit), current ? current.slot : null);
    flash(ok ? 'Copied as HTML' : 'Nothing to copy');
  };
  const copyJsonLd = async (source: 'page' | 'suggested') => {
    const ok = await copyPreviewJsonLd(tab.id, auditRef(audit), source, source === 'suggested' ? { ...(override === undefined ? {} : { siteName: override }), breadcrumb: toggles.breadcrumb, date: toggles.date } : undefined);
    flash(ok ? (source === 'page' ? 'Copied JSON-LD' : 'Copied suggested JSON-LD') : 'Nothing copied');
  };

  const previewNote = (
    <p className="seo-note seo-serp-note" data-testid="seo-serp-preview-note">
      {SERP_PREVIEW_NOTE}
    </p>
  );
  const devices = (
    <div className="seo-segmented sheet-segments" role="group" aria-label="Device">
      {(['mobile', 'desktop', 'both'] as const).map((d) => (
        <button key={d} type="button" className="seo-segment" data-testid="seo-serp-device" data-device={d} aria-pressed={display === d} onClick={() => setDevice(d)}>
          {DEVICE_LABEL[d]}
        </button>
      ))}
    </div>
  );

  return (
    <Section title="Search preview" badge={shownVariant === 'standard' ? devices : undefined} testId="seo-content-snippet" hidden={hidden}>
      <div ref={root} className="seo-snippet" data-testid="seo-snippet">
        {notes.drafts.length > 0 ? (
          <ChipGroup label="Snippet to preview">
            <Chip pressed={current === null} data-testid="seo-snippet-source" data-source="page" onClick={() => setSelected(null)}>
              This page
            </Chip>
            {notes.drafts.map((d, i) => (
              <Chip key={d.slot} pressed={current?.slot === d.slot} data-testid="seo-snippet-source" data-source="draft" data-slot={d.slot} onClick={() => setSelected(d.slot)}>
                <PencilIcon />
                Draft {i + 1}
              </Chip>
            ))}
          </ChipGroup>
        ) : null}
        {shownVariant === 'standard' ? (
          <>
            {order.map((d) => (
              <div key={d} hidden={display !== 'both' && display !== d}>
                <Preview device={d} view={view} title={title} description={descriptions[d]} unread={unread} named={display === 'both'} />
              </div>
            ))}
            {cutOn.length > 0 ? (
              <p className="seo-note seo-serp-key" data-testid="seo-serp-key">
                <span className="cut-lost">Marked words</span> do not show on {cutOn.join(' or ')}
              </p>
            ) : null}
            <div className="seo-width-meters">
              <Ruler field="description" widths={measured} />
              <Ruler field="title" widths={measured} />
            </div>
          </>
        ) : (
          <>
            <SerpPreviewVariants variant={shownVariant} facts={facts} title={text.title.trim()} />
            {previewNote}
          </>
        )}

        {current ? (
          <div className="seo-snippet-form" data-testid="seo-snippet-form">
            <label className="seo-field">
              <span className="seo-field-label">
                Title <span className="seo-field-count">{[...current.title].length} chars</span>
              </span>
              <input
                className="seo-field-input"
                data-testid="seo-draft-title"
                value={current.title}
                maxLength={SNIPPET_VARIANT_TITLE_MAX_CHARS}
                spellCheck
                onChange={(event) => notes.updateDraft({ ...current, title: capTitle(event.target.value) })}
              />
            </label>
            <label className="seo-field">
              <span className="seo-field-label">
                Description <span className="seo-field-count">{[...current.description].length} chars</span>
              </span>
              <textarea
                className="seo-field-input seo-field-textarea"
                data-testid="seo-draft-description"
                value={current.description}
                maxLength={SNIPPET_VARIANT_DESCRIPTION_MAX_CHARS}
                rows={4}
                spellCheck
                onChange={(event) => notes.updateDraft({ ...current, description: capDescription(event.target.value) })}
              />
            </label>
          </div>
        ) : null}

        <div className="seo-snippet-new">
          <button
            type="button"
            className="panel-button panel-button-primary"
            data-testid="seo-snippet-add"
            disabled={!notes.loaded || full}
            title={full ? `At most ${MAX_SNIPPET_VARIANTS} drafts per page` : 'Start a draft from the current title and description'}
            onClick={() => {
              const slot = notes.addDraft(capTitle(text.title), capDescription(text.description));
              if (slot === null) return;
              setSelected(slot);
              focusNext.current = 'title';
            }}
          >
            <PlusIcon />
            New draft
          </button>
          <span className="seo-note">Limits are approximate</span>
        </div>

        <div className="seo-panel-tools seo-snippet-tools">
          <button type="button" className="seo-toggle" data-testid="seo-snippet-copy-html" onClick={() => void copy()}>
            <TagsIcon />
            <span>Copy as HTML</span>
          </button>
          <button
            type="button"
            className="seo-toggle"
            data-testid="seo-snippet-copy-jsonld"
            disabled={ownFacts.blocks.length === 0}
            title={ownFacts.blocks.length === 0 ? 'No JSON-LD block on this page fed the preview' : 'Copy the page’s JSON-LD blocks this preview reads'}
            onClick={() => void copyJsonLd('page')}
          >
            <CodeIcon />
            <span>Copy JSON-LD</span>
          </button>
          <button type="button" className="seo-toggle" data-testid="seo-snippet-copy-jsonld-suggested" title="Copy a minimal JSON-LD frost suggests from this preview" onClick={() => void copyJsonLd('suggested')}>
            <CodeIcon />
            <span>Copy suggested JSON-LD</span>
          </button>
          {current ? (
            <button
              type="button"
              className="seo-toggle seo-toggle-danger"
              data-testid="seo-draft-delete"
              onClick={() => {
                notes.deleteDraft(current.slot);
                setSelected(null);
                focusNext.current = 'source';
                flash('Draft deleted');
              }}
            >
              <TrashIcon />
              <span>Delete draft</span>
            </button>
          ) : null}
        </div>

        <SheetSection inline title="Preview options" answer={{ text: `${choices.find((choice) => choice.variant === shownVariant)!.label} format`, status: null }} testId="seo-serp-options">
          <p className="seo-field-label">Format</p>
          <ChipGroup label="Format">
            {choices.map((choice) => (
              <Chip key={choice.variant} pressed={shownVariant === choice.variant} disabled={!choice.available} title={choice.reason ?? undefined} data-testid="seo-serp-variant" data-variant={choice.variant} onClick={() => setVariant(choice.variant)}>
                {choice.label}
              </Chip>
            ))}
          </ChipGroup>
          {choices.some((choice) => choice.reason) ? (
            <ul className="seo-note seo-serp-missing" data-testid="seo-serp-variant-reasons">
              {choices.map((choice) => (choice.reason ? <li key={choice.variant}>{choice.reason}</li> : null))}
            </ul>
          ) : null}
          <p className="seo-field-label">Show in the preview</p>
          <ChipGroup label="Show in the preview">
            {SERP_PREVIEW_TOGGLES.map((toggle) => (
              <Chip key={toggle} pressed={toggles[toggle]} data-testid="seo-serp-toggle" data-toggle={toggle} onClick={() => setToggles({ ...toggles, [toggle]: !toggles[toggle] })}>
                {SERP_PREVIEW_TOGGLE_LABELS[toggle]}
              </Chip>
            ))}
          </ChipGroup>
          <label className="seo-field">
            <span className="seo-field-label">Site name (this session only)</span>
            <input
              className="seo-field-input"
              data-testid="seo-serp-site-name-input"
              value={siteNameInput}
              placeholder={ownFacts.siteName.text}
              maxLength={SERP_PREVIEW_LIMITS.maxSiteNameChars * 2}
              spellCheck={false}
              onChange={(event) => setSiteNameInput(cleanSiteName(event.target.value))}
            />
          </label>
          <p className="seo-note seo-serp-note">Drawn by frost, not to scale: the text is cut where a result would cut it, by width.</p>
          {shownVariant === 'standard' ? previewNote : null}
        </SheetSection>
      </div>
    </Section>
  );
}
