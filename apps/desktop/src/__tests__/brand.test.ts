// Acceptance: specs/brand.feature.md
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { expect, test } from 'vitest';
import { SEO_PANELS } from '@app/specs/seo-sidebar.spec';

const read = (file: string) => readFileSync(new URL('../../../../' + file, import.meta.url), 'utf8');

test('outlined-wordmark', () => {
  function wordmark(theme: string, fill: string) {
    const svg = read(`docs/brand/lockup-${theme}.svg`);
    const { document } = new JSDOM(svg, { contentType: 'image/svg+xml' }).window;
    expect(document.documentElement.getAttribute('viewBox')).toBe('0 0 232 64');
    expect(document.documentElement.getAttribute('aria-label')).toBe('frost');
    expect(document.querySelector('text, [font-family]')).toBeNull();
    const path = document.querySelector('path#wordmark');
    expect(path?.getAttribute('fill')).toBe(fill);
    expect(path?.getAttribute('d')).toMatch(/^\s*M/);
    return path?.getAttribute('d');
  }
  expect(wordmark('light', '#18181b')).toBe(wordmark('dark', '#fafafa'));
});

test('social-preview-panel-count', () => {
  const panels = SEO_PANELS.filter((panel) => panel.available);
  const count = new Set(panels.map((panel) => panel.id)).size;
  // The badge is raster artwork. Check its transcription and review the PNG if this fails.
  const caption = read('docs/brand/README.md').split('\n').find((line) => line.includes('](social-preview.png)'));
  expect(caption?.match(/\b(\d+) SEO Panels\b/)?.[1]).toBe(String(count));
});

test('readme-glossy-lockup', () => {
  const readme = read('README.md');
  const picture = JSDOM.fragment(readme).querySelector('picture');
  const dark = picture?.querySelector('source[media="(prefers-color-scheme: dark)"]');
  expect(dark?.getAttribute('srcset')).toBe('docs/brand/lockup-dark.png');
  expect(picture?.querySelector('img')).toMatchObject({ src: 'docs/brand/lockup-light.png', alt: 'frost', height: 64 });
  const brand = JSDOM.fragment(readme.split('## Brand')[1] ?? '');
  expect(brand.querySelector('img')).toMatchObject({ src: 'apps/desktop/assets/icons/icon.png', width: 96, height: 96 });
});
