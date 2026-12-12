// Acceptance: specs/brand.feature.md
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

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
