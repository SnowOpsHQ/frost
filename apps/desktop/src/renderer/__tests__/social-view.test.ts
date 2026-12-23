// Acceptance: specs/seo-panels.feature.md (Page panel helpers)
import { describe, expect, test } from 'vitest';
import type { SocialCard, SocialSource } from '@app/seo-core';
import { borrowedLine, imageWarning, tagsSet } from '../social-view';

const card = (title: SocialSource, description: SocialSource, image: SocialSource): SocialCard => ({
  title: { value: 'x', source: title },
  description: { value: 'x', source: description },
  image: image === 'none' ? null : { raw: 'x', resolved: null, source: image },
});

describe('social view', () => {
  test('social-cards-say-what-they-borrow', () => {
    expect(borrowedLine('Twitter', card('og', 'og', 'og'), 'twitter')).toBe('The Twitter card takes its title, description and image from Open Graph.');
    expect(borrowedLine('Twitter', card('twitter', 'og', 'twitter'), 'twitter')).toBe('The Twitter card takes its description from Open Graph.');
    expect(borrowedLine('Twitter', card('og', 'page', 'none'), 'twitter')).toBe('The Twitter card takes its title from Open Graph, and its description from the page. It has no image.');
    expect(borrowedLine('Open Graph', card('og', 'none', 'none'), 'og')).toBe('The Open Graph card has no description or image.');
    expect(borrowedLine('Open Graph', card('og', 'og', 'og'), 'og')).toBeNull();
    // A page read in part may have the title or description the card would take from it.
    const unread = { title: false, description: false };
    expect(borrowedLine('Open Graph', card('none', 'og', 'og'), 'og', unread)).toBe('The Open Graph card’s title is not known: the page’s was not read.');
    expect(borrowedLine('Twitter', card('none', 'none', 'none'), 'twitter', unread)).toBe('The Twitter card has no image. Its title and description are not known: the page’s were not read.');
    expect(borrowedLine('Twitter', card('og', 'none', 'og'), 'twitter', unread)).toBe('The Twitter card takes its title and image from Open Graph. Its description is not known: the page’s was not read.');
  });

  test('social-warning-fits-the-value', () => {
    expect(imageWarning('http://a.example/x.png').title).toBe('This image needs a secure URL');
    expect(imageWarning('/x.png').title).toBe('This image needs a full https:// URL');
    expect(imageWarning('data:image/png;base64,').title).toBe('This image needs a full https:// URL');
  });

  test('social-tags-set-are-counted', () => {
    expect(tagsSet(['a', null, ' ', ''])).toBe('1 of 4 set');
  });
});
