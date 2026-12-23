import { PreviewImage } from '../PreviewImage';
import { socialPreview, type SeoAudit, type SocialCard, type SocialImage, type SocialSource } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { SOCIAL_TAGS, type SocialTag } from '@app/specs/seo-limits.spec';
import { ImagePlaceholderArt } from '../../icons';
import { auditRef, Flash, PanelIssues, UrlActions, useFlash } from './actions';
import { FactRow, PageText, Section } from './parts';
import { KeptDetails, useKept } from './SheetSection';

// Social (acceptance `seo-panels.feature.md`, Social): the Open Graph and Twitter card tags, and two
// previews drawn by frost from their text, each from its own fallback chain: the large-image card
// from Open Graph, then the page; the summary card from the Twitter card tags, then Open Graph,
// then the page. Main resolves the same chain against the ready audit.

const OG_TAGS = SOCIAL_TAGS.filter((tag) => tag.startsWith('og:'));
const TWITTER_TAGS = SOCIAL_TAGS.filter((tag) => tag.startsWith('twitter:'));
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

/** Where a card's title and description came from (`SOURCE_LABEL`), as one line. */
function Sources({ card, testId }: { readonly card: SocialCard; readonly testId: string }) {
  const part = (label: string, value: SocialCard['title']) => `${label} ${value.source === 'none' ? 'missing' : SOURCE_LABEL[value.source]}`;
  return (
    <p className="seo-note seo-card-source" data-testid={testId}>
      {part('Title', card.title)} · {part('description', card.description)} · image {card.image ? SOURCE_LABEL[card.image.source] : 'missing'}
    </p>
  );
}

/** A card's image: its URL (resolved) and declared size as text, with its actions. */
function CardImage({ label, image, size, tab, audit, flash, testId }: { readonly label: string; readonly image: SocialImage; readonly size?: string | null; readonly tab: TabState; readonly audit: SeoAudit; readonly flash: (message: string) => void; readonly testId: string }) {
  return (
    <div className="seo-card-image-info" data-testid={testId}>
      <span className="seo-row-label">
        {label} ({SOURCE_LABEL[image.source]})
      </span>
      <PageText value={image.resolved ?? image.raw} className="seo-mono" testId={`${testId}-url`} lines={2} />
      {size !== undefined ? (
        <span className="seo-note seo-card-size" data-testid={`${testId}-size`}>
          {size ? `Declared ${size} px` : 'No declared size (og:image:width / og:image:height)'}
        </span>
      ) : null}
      {image.resolved ? <UrlActions tabId={tab.id} audit={audit} url={image.resolved} openLabel="Open image in new tab" flash={flash} /> : null}
    </div>
  );
}

export function Social({ audit, tab }: { readonly audit: SeoAudit; readonly tab: TabState }) {
  const [message, flash] = useFlash();
  const preview = socialPreview(audit.page);
  const { large, summary } = preview;
  const site = preview.siteName ?? preview.domain;
  const [mode, setMode] = useKept('social-card', 'Open Graph');
  const insecure = audit.findings.find((f) => f.ruleId === 'og-image-not-https');
  const sameImage = !!large.image?.resolved && summary.image !== null && large.image.resolved === summary.image.resolved;
  return (
    <div className="seo-social" data-testid="seo-social">
      {insecure && (
        <Section title="og:image needs a secure URL">
          <bdi className="seo-mono full-value">{audit.page.social['og:image']}</bdi>
          <p className="seo-note">Publish the image over HTTPS and verify it loads. Set og:image to that absolute URL.</p>
          {large.image?.resolved && <UrlActions tabId={tab.id} audit={audit} url={large.image.resolved} openLabel="Open image" flash={flash} />}
        </Section>
      )}
      {(!insecure || audit.findings.some((f) => f.category === 'social' && f !== insecure)) && (
        <PanelIssues audit={audit} exclude={insecure?.ruleId} categories={['social']} clean="Every social tag check passed." />
      )}

      <Section title="Share preview" testId="seo-social-preview">
        <div className="seo-chips" role="group" aria-label="Preview">
          {['Open Graph', 'Twitter', 'Compare both'].map((label) => (
            <button type="button" className="seo-chip-button" aria-pressed={mode === label} key={label} onClick={() => setMode(label)}>
              {label}
            </button>
          ))}
        </div>
        {sameImage && <p className="seo-note">Both cards share the same image.</p>}
        <p className="seo-note seo-preview-note">{tab.location ? 'Image previews are unavailable in proxy locations.' : 'Preview images are requested from the site without cookies.'}</p>
        <div hidden={mode === 'Twitter'}>
          <p className="seo-card-heading">Large image card · Open Graph</p>
          <figure className="seo-card seo-card-large" data-testid="seo-social-card-large">
            <div className="seo-card-image" data-has-image={large.image !== null}>
              {!tab.location && mode !== 'Twitter' && large.image?.resolved ? (
                <PreviewImage
                  key={`${tab.id}:${audit.takenAt}:large`}
                  className="social-picture"
                  input={{ kind: 'social', tabId: tab.id, audit: auditRef(audit), card: 'large' }}
                  fallback={<ImagePlaceholderArt />}
                />
              ) : <ImagePlaceholderArt />}
              <span className="seo-card-image-label">{large.image ? (preview.imageSize ?? 'Image') : 'No image'}</span>
            </div>
            <figcaption className="seo-card-body">
              <PageText value={preview.domain.toUpperCase()} className="seo-card-domain" />
              <PageText value={large.title.value || 'No title'} className="seo-card-title" lines={2} testId="seo-social-card-title" />
              {large.description.value ? <PageText value={large.description.value} className="seo-card-description" lines={2} testId="seo-social-card-description" /> : null}
            </figcaption>
          </figure>
          <Sources card={large} testId="seo-social-large-sources" />
        </div>
        <div hidden={mode === 'Open Graph'}>
          <p className="seo-card-heading">Summary card · Twitter card tags</p>
          <figure className="seo-card seo-card-summary" data-testid="seo-social-card-summary" data-card={preview.card ?? 'none'}>
            <div className="seo-card-thumb" data-has-image={summary.image !== null}>
              {!tab.location && mode !== 'Open Graph' && summary.image?.resolved ? (
                <PreviewImage
                  key={`${tab.id}:${audit.takenAt}:summary`}
                  className="social-picture"
                  input={{ kind: 'social', tabId: tab.id, audit: auditRef(audit), card: 'summary' }}
                  fallback={<ImagePlaceholderArt />}
                />
              ) : <ImagePlaceholderArt />}
            </div>
            <figcaption className="seo-card-body">
              <PageText value={summary.title.value || 'No title'} className="seo-card-title" lines={2} testId="seo-social-summary-title" />
              {summary.description.value ? <PageText value={summary.description.value} className="seo-card-description" lines={2} /> : null}
              <PageText value={site} className="seo-card-domain" />
            </figcaption>
          </figure>
          <Sources card={summary} testId="seo-social-summary-sources" />
          <dl className="seo-rows seo-card-sources">
            <FactRow label="Card type" value={preview.card} testId="seo-social-card-type" />
          </dl>
        </div>
        {large.image && (sameImage || mode !== 'Twitter') ? (
          <CardImage label="Large card image" image={large.image} size={preview.imageSize} tab={tab} audit={audit} flash={flash} testId="seo-social-image" />
        ) : null}
        {summary.image && !sameImage && mode !== 'Open Graph' ? (
          <CardImage label="Summary card image" image={summary.image} tab={tab} audit={audit} flash={flash} testId="seo-social-summary-image" />
        ) : null}
      </Section>

      <KeptDetails id="og-tags" className="sheet-details">
        <summary>Open Graph tags</summary>
        <TagRows tags={OG_TAGS} values={audit.page.social} ogUrl={audit.page.ogUrl} />
      </KeptDetails>
      <KeptDetails id="twitter-tags" className="sheet-details">
        <summary>Twitter card tags</summary>
        <TagRows tags={TWITTER_TAGS} values={audit.page.social} />
      </KeptDetails>
      <Flash message={message} testId="seo-social-flash" />
    </div>
  );
}
