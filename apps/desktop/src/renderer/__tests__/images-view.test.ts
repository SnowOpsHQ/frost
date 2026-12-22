// Acceptance: specs/seo-panels.feature.md (Page panel helpers)
import { describe, expect, test } from 'vitest';
import type { PageImage, SeoAudit } from '@app/seo-core';
import { imageCheckResult, imageRestTitle, imagesHeading, worstImageCheck } from '../images-view';

const FULL = { read: 'full', why: null } as const;
const PART = { read: 'part', why: 'Partial' } as const;
const NONE = { read: 'none', why: 'Not read' } as const;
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
    expect(imagesHeading(page([noAlt, image()]), 'missing-alt', FULL)).toBe('1 of 2 images has no alt text');
    expect(imagesHeading(page([noAlt, noAlt]), 'missing-alt', FULL)).toBe('2 of 2 images have no alt text');
    expect(imagesHeading(page([noAlt, image()], { images: { total: 900 } }), 'missing-alt', PART)).toBe('1 of 2 images has no alt text in the first 2');
    expect(imagesHeading(page([image(), image()]), null, FULL)).toBe('No problems found in 2 images');
    expect(imagesHeading(page([image(), image()], { images: { total: 900 } }), null, PART)).toBe('No problems found in the first 2 images');
    expect(imagesHeading(page([image()]), null, PART)).toBe('No problems found in the part read');
    expect(imagesHeading(page([image()]), 'oversized', FULL)).toBe('No image measured is over 2× the size shown');
    expect(imagesHeading(page([]), null, FULL)).toBe('This page has no images');
    expect(imagesHeading(page([], { images: { total: 7 } }), null, NONE)).toBe('Images not read. The page has 7.');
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
