import { useRef } from 'react';
import { auditCoverage, socialPreview, urlMayBeCut, type SeoAudit, type SocialCard, type SocialImage, type SocialSource } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { SOCIAL_TAGS, type SocialTag } from '@app/specs/seo-limits.spec';
import { ImagePlaceholderArt } from '../../icons';
import { useFocusFallback } from '../../hooks/usePanelParts';
import { borrowedLine, imageWarning, tagsSet, type PageWords } from '../../social-view';
import { PreviewImage } from '../PreviewImage';
import { StatusMark } from '../StatusMark';
import { auditRef, CutNote, Flash, PanelIssues, UrlActions, useFlash } from './actions';
import { FactRow, PageText } from './parts';
import { KeptDetails, SheetCard, SheetSection, useKept } from './SheetSection';
import '../../seo-page.css';

// Social (acceptance `seo-panels.feature.md`, Panels): two previews drawn by frost from the tags' text,
// a warning joined to the card it affects, and the Open Graph and Twitter card tags. Each card is from its own fallback chain: the large-image card
// from Open Graph, then the page; the summary card from the Twitter card tags, then Open Graph,
// then the page. Main resolves the same chain against the ready audit.

const OG_TAGS = SOCIAL_TAGS.filter((tag) => tag.startsWith('og:'));
const TWITTER_TAGS = SOCIAL_TAGS.filter((tag) => tag.startsWith('twitter:'));
const MODES = ['Open Graph', 'Twitter', 'Both'] as const;
const SOURCE_LABEL: Readonly<Record<SocialSource, string>> = { og: 'from Open Graph', twitter: 'from Twitter tags', page: 'from the page', none: 'missing' };

function TagRows({ tags, values, ogUrl }: { readonly tags: readonly SocialTag[]; readonly values: SeoAudit['page']['social']; readonly ogUrl?: string | null }) {
  return (
    <dl className="seo-rows">
      {tags.map((tag) => (
        <div key={tag} className="seo-social-field" data-testid="seo-social-field" data-tag={tag}>
          <FactRow label={tag} value={values[tag]} mono={tag.endsWith(':image')} testId={`seo-social-${tag.replace(/:/g, '-')}`} />
        </div>
      ))}
      {ogUrl !== undefined ? (
        <div className="seo-social-field" data-testid="seo-social-field" data-tag="og:url">
          <FactRow label="og:url" value={ogUrl} mono testId="seo-social-og-url" />
        </div>
      ) : null}
    </dl>
  );
}

/** Where a card's title, description and image came from (`SOURCE_LABEL`), as one line. */
function Sources({ card, read, testId }: { readonly card: SocialCard; readonly read: PageWords; readonly testId: string }) {
  const part = (label: string, value: SocialCard['title'], known: boolean) => `${label} ${value.source === 'none' && !known ? 'not read' : SOURCE_LABEL[value.source]}`;
  return (
    <p className="social-sources" data-testid={testId}>
      {part('Title', card.title, read.title)} · {part('description', card.description, read.description)} · image {card.image ? SOURCE_LABEL[card.image.source] : 'missing'}
    </p>
  );
}

/** Whether only the start of `image`'s address was kept. */
const imageCut = (image: SocialImage) => urlMayBeCut(image.raw) || (image.resolved !== null && urlMayBeCut(image.resolved));

/**
 * A card's image under it: its URL (resolved) and declared size as text, with its actions. `warned`: the
 * warning has the value as written and the actions, so only an address that differs from it is said here.
 */
function CardImage({ image, size, warned, tab, audit, flash, testId }: { readonly image: SocialImage; readonly size?: string | null; readonly warned: boolean; readonly tab: TabState; readonly audit: SeoAudit; readonly flash: (message: string) => void; readonly testId: string }) {
  return (
    <div className="social-image" data-testid={testId}>
      {warned && (image.resolved ?? image.raw) === image.raw ? null : <PageText value={image.resolved ?? image.raw} className="seo-mono" testId={`${testId}-url`} lines={2} />}
      {warned ? null : (
        <>
          {image.resolved ? <UrlActions tabId={tab.id} audit={audit} url={image.resolved} openLabel="Open image in new tab" icons cut={imageCut(image)} flash={flash} /> : null}
          <CutNote url={image.resolved ?? image.raw} cut={imageCut(image)} />
        </>
      )}
      {size !== undefined ? (
        <p className="social-size" data-testid={`${testId}-size`}>
          {size ? `Declared ${size} px` : 'No declared size (og:image:width / og:image:height)'}
        </p>
      ) : null}
    </div>
  );
}

/** og:image's problem, as the bottom of the card that shows the image. */
function ImageWarning({ raw, why, image, tab, audit, flash }: { readonly raw: string; readonly why: string; readonly image: SocialImage | null; readonly tab: TabState; readonly audit: SeoAudit; readonly flash: (message: string) => void }) {
  const { title, fix } = imageWarning(raw);
  return (
    <div className="social-warning" data-testid="seo-social-warning" data-rule-id="og-image-not-https">
      <StatusMark status="warning" />
      <div>
        <h4 className="social-warning-title">
          <span className="visually-hidden">Warning: </span>
          {title}
        </h4>
        <bdi className="social-warning-url seo-mono" dir="auto" data-testid="seo-social-warning-url">
          {raw}
        </bdi>
        <p>{fix}</p>
        <KeptDetails id="social-why" className="security-why social-why">
          <summary>Why it matters</summary>
          <p>{why}</p>
        </KeptDetails>
        {image?.resolved ? <UrlActions tabId={tab.id} audit={audit} url={image.resolved} openLabel="Open image" cut={imageCut(image)} flash={flash} /> : null}
        {image ? <CutNote url={image.raw} cut={imageCut(image)} /> : null}
      </div>
    </div>
  );
}

export function Social({ audit, tab }: { readonly audit: SeoAudit; readonly tab: TabState }) {
  const panel = useRef<HTMLDivElement>(null);
  useFocusFallback(panel);
  const [message, flash] = useFlash();
  const preview = socialPreview(audit.page);
  const { large, summary } = preview;
  const site = preview.siteName ?? preview.domain;
  const [mode, setMode] = useKept<(typeof MODES)[number]>('social-card', 'Open Graph');
  const { social, ogUrl } = audit.page;
  const insecure = audit.findings.find((f) => f.ruleId === 'og-image-not-https');
  const sameImage = !!large.image?.resolved && summary.image?.source === 'twitter' && large.image.resolved === summary.image.resolved && !imageCut(large.image) && !imageCut(summary.image);
  const warning = insecure ? <ImageWarning why={insecure.why} raw={social['og:image'] ?? ''} image={large.image} tab={tab} audit={audit} flash={flash} /> : null;
  // The warning is about og:image. The summary card shows that one too when it has no image of its own, or its tag names the same; with both cards out, the large one says it.
  const summaryWarned = warning !== null && (summary.image?.source === 'og' || sameImage);
  const joined = warning !== null && (mode !== 'Twitter' || summaryWarned) ? insecure!.ruleId : undefined;
  // The page's title and description, that a card without its own takes.
  const { inputs } = auditCoverage(audit);
  const read: PageWords = { title: inputs.title.read === 'full', description: inputs.description.read === 'full' };
  const noTitle = read.title ? 'No title' : 'Title not read';
  const lines = [borrowedLine('Open Graph', large, 'og', read), borrowedLine('Twitter', summary, 'twitter', read), sameImage ? 'Both cards share the same image.' : null].filter((line) => line !== null);
  return (
    <div ref={panel} className="seo-social" data-testid="seo-social">
      <section className="seo-section" data-testid="seo-social-preview" aria-label="Share preview">
        <div className="seo-segmented sheet-segments" role="group" aria-label="Preview">
          {MODES.map((label) => (
            <button type="button" className="seo-segment" aria-pressed={mode === label} key={label} onClick={() => setMode(label)}>
              {label}
            </button>
          ))}
        </div>
        <div hidden={mode === 'Twitter'}>
          {mode === 'Both' ? <p className="social-kind">Large image card · Open Graph</p> : null}
          <div className="social-join">
            <figure className="seo-card seo-card-large" data-testid="seo-social-card-large">
              <div className="seo-card-image" data-has-image={large.image !== null}>
                {!tab.location && mode !== 'Twitter' && large.image?.resolved ? (
                  <PreviewImage key={`${tab.id}:${audit.takenAt}:large`} className="social-picture" input={{ kind: 'social', tabId: tab.id, audit: auditRef(audit), card: 'large' }} fallback={<ImagePlaceholderArt />} />
                ) : (
                  <ImagePlaceholderArt />
                )}
                <span className="seo-card-image-label">{large.image ? (preview.imageSize ?? 'Image') : 'No image'}</span>
              </div>
              <figcaption className="seo-card-body">
                <PageText value={preview.domain.toUpperCase()} className="seo-card-domain" />
                <PageText value={large.title.value || noTitle} className="seo-card-title" lines={2} testId="seo-social-card-title" />
                {large.description.value ? <PageText value={large.description.value} className="seo-card-description" lines={2} testId="seo-social-card-description" /> : null}
              </figcaption>
            </figure>
            {mode === 'Twitter' ? null : warning}
          </div>
          {large.image ? <CardImage image={large.image} size={preview.imageSize} warned={warning !== null} tab={tab} audit={audit} flash={flash} testId="seo-social-image" /> : null}
        </div>
        <div hidden={mode === 'Open Graph'}>
          {mode === 'Both' ? <p className="social-kind">Summary card · Twitter card tags</p> : null}
          <div className="social-join">
            <figure className="seo-card seo-card-summary" data-testid="seo-social-card-summary" data-card={preview.card ?? 'none'}>
              <div className="seo-card-thumb" data-has-image={summary.image !== null}>
                {!tab.location && mode !== 'Open Graph' && summary.image?.resolved ? (
                  <PreviewImage key={`${tab.id}:${audit.takenAt}:summary`} className="social-picture" input={{ kind: 'social', tabId: tab.id, audit: auditRef(audit), card: 'summary' }} fallback={<ImagePlaceholderArt />} />
                ) : (
                  <ImagePlaceholderArt />
                )}
              </div>
              <figcaption className="seo-card-body">
                <PageText value={summary.title.value || noTitle} className="seo-card-title" lines={2} testId="seo-social-summary-title" />
                {summary.description.value ? <PageText value={summary.description.value} className="seo-card-description" lines={2} /> : null}
                <PageText value={site} className="seo-card-domain" />
              </figcaption>
            </figure>
            {summaryWarned && mode === 'Twitter' ? warning : null}
          </div>
          {summary.image ? <CardImage image={summary.image} warned={summaryWarned} tab={tab} audit={audit} flash={flash} testId="seo-social-summary-image" /> : null}
        </div>
        <div className="social-notes">
          {lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
          <p>{tab.location ? 'Image previews are unavailable in proxy locations.' : 'Preview images are requested from the site without cookies.'}</p>
        </div>
      </section>

      {/* The warning on a card is that finding's; with no card out that shows og:image, it is with the others. */}
      {joined === undefined || audit.findings.some((f) => f.category === 'social' && f.ruleId !== joined) ? <PanelIssues audit={audit} exclude={joined} categories={['social']} clean="Every social tag check passed." /> : null}

      <SheetCard>
        <SheetSection title="Open Graph tags" answer={{ text: tagsSet([...OG_TAGS.map((tag) => social[tag]), ogUrl]), status: null }} inline testId="seo-social-og">
          <TagRows tags={OG_TAGS} values={social} ogUrl={ogUrl} />
          <Sources card={large} read={read} testId="seo-social-large-sources" />
        </SheetSection>
        <SheetSection title="Twitter card tags" answer={{ text: tagsSet(TWITTER_TAGS.map((tag) => social[tag])), status: null }} inline testId="seo-social-twitter">
          <TagRows tags={TWITTER_TAGS} values={social} />
          <Sources card={summary} read={read} testId="seo-social-summary-sources" />
        </SheetSection>
      </SheetCard>
      <Flash message={message} testId="seo-social-flash" />
    </div>
  );
}
