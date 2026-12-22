// Acceptance: specs/seo-panels.feature.md (Page panel helpers)
import { describe, expect, test } from 'vitest';
import type { PageImage, SeoAudit } from '@app/seo-core';
import { imageCheckResult, imageRestTitle, imagesHeading, worstImageCheck } from '../images-view';

const image = (changes: Partial<PageImage> = {}): PageImage =>
  ({ src: 'https://a.example/a.png', alt: { text: 'A', length: 1 }, width: '100', height: '50', loading: null, rendered: { width: 100, height: 50 }, natural: { width: 100, height: 50 }, inFirstViewport: true, cssSized: false, ...changes }) as PageImage;
const page = (imageList: PageImage[], changes: Record<string, unknown> = {}) => ({ partial: false, images: { total: imageList.length }, imageList, ...changes }) as unknown as SeoAudit['page'];

describe('images view', () => {
  test('images-lead-with-the-worst-check', () => {
    expect(worstImageCheck([])).toBeNull();
    expect(worstImageCheck([image()])).toBeNull();
    expect(worstImageCheck([image({ natural: { width: 900, height: 450 } })])).toBe('oversized');
    expect(worstImageCheck([image({ natural: { width: 900, height: 450 } }), image({ alt: null })])).toBe('missing-alt');
  });

  test('images-say-each-result', () => {
    const noAlt = image({ alt: null });
    const unread = image({ natural: null });
    const hidden = image({ rendered: null, natural: null, width: null });
    expect(imagesHeading(page([noAlt, image()]), 'missing-alt')).toBe('1 of 2 images has no alt text');
    expect(imagesHeading(page([noAlt, noAlt]), 'missing-alt')).toBe('2 of 2 images have no alt text');
    expect(imagesHeading(page([noAlt, image()], { images: { total: 900 } }), 'missing-alt')).toBe('1 of 2 images has no alt text in the first 2');
    expect(imagesHeading(page([image(), image()]), null)).toBe('No problems found in 2 images');
    expect(imagesHeading(page([image(), image()], { images: { total: 900 } }), null)).toBe('No problems found in the first 2 images');
    expect(imagesHeading(page([image()], { partial: true }), null)).toBe('No problems found in the part read');
    expect(imagesHeading(page([image()]), 'oversized')).toBe('No image measured is over 2× the size shown');
    expect(imagesHeading(page([]), null)).toBe('This page has no images');
    expect(imagesHeading(page([], { partial: true }), null)).toBe('No images in the part read');
    expect(imageCheckResult([noAlt, image()], 'missing-alt')).toBe('1 of 2');
    expect(imageCheckResult([image()], 'oversized')).toBe('None');
    expect(imageCheckResult([image(), unread], 'oversized')).toBe('None · 1 not measured');
    expect(imageCheckResult([image(), unread, hidden], 'no-dimensions')).toBe('None · 1 not measured');
    // A vector scales for free: it is judged without a size.
    expect(imageCheckResult([image({ src: 'https://a.example/a.svg', natural: null })], 'oversized')).toBe('None');
    const decorative = image({ alt: { text: '', length: 0 } });
    expect(imageRestTitle([image()], 'missing-alt')).toBe('Has alt text');
    expect(imageRestTitle([image(), decorative], 'missing-alt')).toBe('Has alt text or is decorative');
    expect(imageRestTitle([decorative], 'missing-alt')).toBe('Marked decorative');
    expect(imageRestTitle([image()], null)).toBe('Images');
  });
});
