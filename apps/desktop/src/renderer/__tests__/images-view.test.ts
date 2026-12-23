// Acceptance: specs/seo-panels.feature.md (Page panel helpers)
import { describe, expect, test } from 'vitest';
import type { Finding, PageImage, SeoAudit } from '@app/seo-core';
import { imageCheckResult, imageCheckStatus, imageRestTitle, imagesHeading, imagesLeadStatus, otherImageFindings, worstImageCheck } from '../images-view';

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
    const line = (images: PageImage[], check: Parameters<typeof imageCheckResult>[1]) => [imageCheckResult(page(images), check, FULL), imageCheckStatus(images, check, FULL)];
    expect(line([noAlt, image()], 'missing-alt')).toEqual(['1 of 2', 'warning']);
    expect(line([image()], 'oversized')).toEqual(['None', 'pass']);
    expect(line([image(), unread], 'oversized')).toEqual(['None · 1 not measured', 'unchecked']);
    expect(line([unread], 'oversized')).toEqual(['1 not measured', 'unchecked']);
    expect(line([image(), unread, hidden], 'no-dimensions')).toEqual(['None · 1 not measured', 'unchecked']);
    // What frost did not get to measure (`unread`) is neither a fault nor sound.
    expect(line([image({ width: null, unread: ['cssSized'] })], 'no-dimensions')).toEqual(['1 not measured', 'unchecked']);
    expect(line([image({ natural: { width: 900, height: 450 }, unread: ['natural'] })], 'oversized')).toEqual(['1 not measured', 'unchecked']);
    expect(line([image({ loading: 'lazy', rendered: null, inFirstViewport: false, unread: ['rendered'] })], 'lazy-first-viewport')).toEqual(['1 not measured', 'unchecked']);
    expect(line([image({ rendered: null, inFirstViewport: false, unread: ['rendered'] })], 'lazy-first-viewport')).toEqual(['None', 'pass']);
    // A vector scales for free: it is judged without a size.
    expect(line([image({ src: 'https://a.example/a.svg', natural: null })], 'oversized')).toEqual(['None', 'pass']);
    // Of a list cut at its limit: none among those, and no pass.
    const cut = page([image(), image()], { images: { total: 900 } });
    expect(imageCheckResult(cut, 'missing-alt', PART)).toBe('None in the first 2');
    expect(imageCheckStatus(cut.imageList, 'missing-alt', PART)).toBe('unchecked');
    expect(imagesHeading(page([image(), unread]), null, FULL)).toBe('No problems found in 2 images, 1 not measured');
    // A check's own heading claims no more than its line: none among those judged, and nothing at all with none judged.
    const noCss = image({ width: null, unread: ['cssSized'] });
    const lazyUnread = image({ loading: 'lazy', rendered: null, inFirstViewport: false, unread: ['rendered'] });
    expect(imagesHeading(page([image(), noCss]), 'no-dimensions', FULL)).toBe('No image shown lacks a width and height, 1 not measured');
    expect(imagesHeading(page([noCss]), 'no-dimensions', FULL)).toBe('1 image not measured');
    expect(imagesHeading(page([image(), lazyUnread]), 'lazy-first-viewport', FULL)).toBe('No image loads lazily on the first screen, 1 not measured');
    expect(imagesHeading(page([lazyUnread, lazyUnread]), 'lazy-first-viewport', FULL)).toBe('2 images not measured');
    expect(imagesHeading(page([image(), unread], { images: { total: 900 } }), 'oversized', PART)).toBe('No image measured is over 2× the size shown in the first 2, 1 not measured');
    const decorative = image({ alt: { text: '', length: 0 } });
    expect(imageRestTitle([image()], 'missing-alt')).toBe('Has alt text');
    expect(imageRestTitle([image(), decorative], 'missing-alt')).toBe('Has alt text or is decorative');
    expect(imageRestTitle([decorative], 'missing-alt')).toBe('Marked decorative');
    expect(imageRestTitle([image()], null)).toBe('Images');
  });

  test('images-keep-findings-no-check-has', () => {
    const finding = (ruleId: string, severity: string, category = 'images') => ({ ruleId, severity, category }) as unknown as Finding;
    const long = finding('image-alt-too-long', 'info');
    expect(otherImageFindings([finding('images-missing-alt', 'warning'), long, finding('title-missing', 'error', 'title')])).toEqual([long]);
    expect(imagesHeading(page([image()]), null, FULL, 1)).toBe('1 notice for 1 image');
    expect(imagesHeading(page([image(), image()], { images: { total: 900 } }), null, PART, 1)).toBe('1 notice for the first 2 images');
    expect(imagesLeadStatus([image()], [long], FULL)).toBe('info');
    expect(imagesLeadStatus([image()], [], FULL)).toBe('pass');
    expect(imagesLeadStatus([image()], [], PART)).toBe('unchecked');
    expect(imagesLeadStatus([image({ natural: null })], [], FULL)).toBe('unchecked');
    expect(imagesLeadStatus([], [], FULL)).toBe('unchecked');
  });
});
