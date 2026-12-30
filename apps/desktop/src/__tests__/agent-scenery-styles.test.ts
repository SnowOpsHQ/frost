// Spec: specs/agent-scenery.spec.ts (SCENERY_ROOM, SCENERY_MIN_PANEL_HEIGHT)
// Acceptance: specs/agent-scenery.feature.md (The message box: scenery-styles)
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { SCENERY_MIN_PANEL_HEIGHT, SCENERY_ROOM } from '@app/specs/agent-scenery.spec';
import { FACE, GLOW, SIDE, TOP } from '../renderer/components/agent/scenery/kit';

const AGENT = fileURLToPath(new URL('../renderer/components/agent/', import.meta.url));
const css = readFileSync(`${AGENT}agent.css`, 'utf8').replaceAll(/\/\*[\s\S]*?\*\//g, '');
/** The block `opener` starts, braces matched. */
const block = (source: string, opener: string) => {
  const from = source.indexOf(opener);
  expect(from, opener).toBeGreaterThanOrEqual(0);
  let depth = 0;
  for (let i = from; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(from, i + 1);
  }
  throw new Error(`${opener} is not closed`);
};

test('scenery-styles', () => {
  // The foot's own 8px of padding and this margin are the strip a scene always has.
  expect(block(css, '.agent-foot {')).toContain('padding: var(--space-3) ');
  expect(readFileSync(`${AGENT}../../tokens.css`, 'utf8')).toContain('--space-3: 8px;');
  expect(block(css, '.agent-foot > :has(> .agent-scenery) {')).toContain(`margin-top: ${SCENERY_ROOM.low - 8}px;`);
  // The canvases are where the stage draws them, and every press goes through.
  const scene = block(css, '.agent-scenery {');
  expect(scene).toContain(`top: calc(anchor(top) - ${TOP}px);`);
  expect(scene).toContain(`left: calc(anchor(left) - ${SIDE}px);`);
  expect(scene).toContain(`width: calc(anchor-size(width) + ${SIDE * 2}px);`);
  expect(scene).toContain(`height: ${TOP + FACE}px;`);
  expect(scene).toContain('pointer-events: none;');
  const glow = block(css, '.agent-scenery-glow {');
  expect(glow).toContain(`height: ${GLOW}px;`);
  expect(glow).toContain('pointer-events: none;');
  expect(TOP).toBe(SCENERY_ROOM.tall);
  expect(css).toMatch(/:has\(> \.agent-scenery-glow\) \[data-slot='input-group-control'\]::placeholder \{\s*color: var\(--text-muted\);/);
  // A low panel and forced colours take back all of it, and the same.
  const rules = (source: string) => source.slice(source.indexOf('{') + 1, -1).replaceAll(/\s+/g, ' ').trim();
  const from = css.indexOf('.agent-foot > :has(> .agent-scenery) {');
  const low = block(css.slice(from), `@container agent-panel (height < ${SCENERY_MIN_PANEL_HEIGHT}px) {`);
  expect(rules(block(css.slice(from), '@media (forced-colors: active) {'))).toBe(rules(low));
  expect(rules(block(low, '.agent-scenery,\n  .agent-scenery-glow {'))).toBe('display: none;');
  expect(rules(block(low, '.agent-foot > :has(> .agent-scenery) {'))).toBe('margin-top: 0;');
  // What the rest of the stylesheet gives the foot's line and the empty chat.
  const line = /border-top: 1px solid (.+);/.exec(block(css, '.agent-foot {'))![1]!;
  expect(rules(block(low, '.agent-main:has(.agent-scenery[data-rises]) .agent-foot {'))).toBe(`border-top-color: ${line};`);
  const flex = /flex: .+;/.exec(block(css, '\n.agent-empty {'))![0];
  expect(rules(block(low, '.agent-main:has(.agent-scenery) .agent-empty {'))).toBe(flex);
});

test('a scene takes nothing from outside: no picture, font, page text or style attribute', () => {
  const files = readdirSync(`${AGENT}scenery`);
  expect(files.length).toBeGreaterThanOrEqual(8);
  for (const name of files) {
    const source = readFileSync(`${AGENT}scenery/${name}`, 'utf8');
    expect(source, name).not.toMatch(/new Image\b|fetch\(|https?:|url\(|fillText|strokeText|\.style\b|style=|innerHTML|dangerouslySetInnerHTML/);
  }
});
