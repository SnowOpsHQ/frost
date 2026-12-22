// Spec: specs/devtools.spec.ts (DEVTOOLS_HEIGHT.pageMinVisible)
// Acceptance: specs/devtools.feature.md (devtools-styles-are-its-own)
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { DEVTOOLS_HEIGHT } from '@app/specs/devtools.spec';

const RENDERER = fileURLToPath(new URL('../renderer/', import.meta.url));
const COMPONENTS = fileURLToPath(new URL('../renderer/components/devtools/', import.meta.url));

test('devtools-styles-are-its-own', () => {
  // Every `.devtools` rule lives in the drawer's own stylesheet.
  const others = readdirSync(RENDERER, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.css') && name !== 'devtools.css');
  expect(others).toContain('styles.css');
  for (const name of others) expect(readFileSync(`${RENDERER}${name}`, 'utf8'), name).not.toMatch(/\.devtools[-\s{,:]/);
  // The page keeps the spec's minimum in view.
  expect(readFileSync(`${RENDERER}devtools.css`, 'utf8')).toContain(`--devtools-page-min: ${DEVTOOLS_HEIGHT.pageMinVisible}px;`);
  // Strict CSP: no inline style anywhere in the drawer's components.
  const files = readdirSync(COMPONENTS).filter((name) => name.endsWith('.tsx') || name.endsWith('.ts'));
  expect(files.length).toBeGreaterThanOrEqual(6);
  for (const name of files) {
    const source = readFileSync(`${COMPONENTS}${name}`, 'utf8');
    expect(source, name).not.toMatch(/\bstyle=[{"']|\.style\b|setAttribute\(\s*['"]style|dangerouslySetInnerHTML|innerHTML/);
  }
});
