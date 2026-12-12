// Acceptance: specs/brand.feature.md
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { SEO_PANELS } from '@app/specs/seo-sidebar.spec';

const read = (file: string) => readFileSync(new URL('../../../../' + file, import.meta.url), 'utf8');

test('outlined-wordmark', () => {
  const light = read('docs/brand/lockup-light.svg');
  const dark = read('docs/brand/lockup-dark.svg');
  for (const svg of [light, dark]) {
    expect(svg).toContain('viewBox="0 0 232 64"');
    expect(svg).toContain('aria-label="frost"');
    expect(svg).not.toMatch(/<text\b|font-family|@font-face/i);
  }
  const wordmark = (svg: string) => svg.match(/<path\b(?=[^>]*id="wordmark")(?=[^>]*\sd="\s*M)[^>]+>/)?.[0];
  expect(wordmark(light)).toContain('fill="#18181b"');
  expect(wordmark(dark)).toBe(wordmark(light)?.replace('#18181b', '#fafafa'));
});

test('social-preview-panel-count', () => {
  const panels = SEO_PANELS.filter((panel) => panel.available);
  const count = new Set(panels.map((panel) => panel.id)).size;
  // The badge is raster artwork. Check its transcription and review the PNG if this fails.
  const caption = read('docs/brand/README.md').split('\n').find((line) => line.includes('](social-preview.png)'));
  expect(caption?.match(/\b(\d+) SEO Panels\b/)?.[1]).toBe(String(count));
});
