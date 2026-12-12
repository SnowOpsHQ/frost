// Spec: specs/design-tokens.spec.ts (the --e-ring and --focus-ring tokens)
// Acceptance: specs/design-tokens.feature.md (ring-edges-keep-a-forced-colours-border, agent-focus-shows-the-ring, agent-pressed-tool-holds-on-hover)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const read = (relative: string) => readFileSync(fileURLToPath(new URL(`../renderer/${relative}`, import.meta.url)), 'utf8');

/** The declarations of every top-level rule whose selector (or one of its list) is exactly `selector` in `file`, comments stripped. */
function rule(file: string, selector: string): string {
  const plain = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
  const found = [...plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((match) => match[1]!.split(',').some((part) => part.trim() === selector));
  expect(found.length, `${file}: ${selector}`).toBeGreaterThan(0);
  return found.map((match) => match[2]!).join('\n');
}

test('ring-edges-keep-a-forced-colours-border', () => {
  for (const [file, selector] of [['styles.css', '.palette'], ['styles.css', '.palette-kbd'], ['help.css', '.help-kbd']] as const) {
    const body = rule(file, selector);
    // --e-ring is a shadow, which forced colours drop: the transparent border is the edge they draw.
    expect(body, `${selector} draws --e-ring`).toContain('box-shadow: var(--e-ring);');
    expect(body, `${selector} has a transparent 1px border`).toMatch(/border:\s*1px solid transparent;/);
  }
  // The border takes 1px a side from the hints' padding, so their boxes stay the size they were.
  expect(rule('styles.css', '.palette-kbd')).toMatch(/padding:\s*0 calc\(var\(--space-2\) - 1px\);/);
  expect(rule('help.css', '.help-kbd')).toMatch(/padding:\s*0 calc\(var\(--space-2\) - 1px\);/);
});

test('agent-focus-shows-the-ring', () => {
  // The attach menu's options are the vendored Button and the code blocks the vendored CodeBlock (AI Elements): their
  // classes draw focus as a 2px accent outline, offset 2px, which forced colours keep.
  for (const file of ['components/ui/button.tsx', 'components/ai-elements/code-block.tsx']) {
    const text = read(file);
    for (const utility of ['tw:focus-visible:outline-2', 'tw:focus-visible:outline-offset-2', 'tw:focus-visible:outline-primary']) expect(text, `${file}: ${utility}`).toContain(utility);
  }
  expect(read('components/agent/AgentComposer.tsx')).toMatch(/<Button[^>]*data-testid="agent-attach-option"/);
  // agent.css keeps no rule of its own for them.
  expect(read('components/agent/agent.css')).not.toMatch(/\.agent-(attach-option|code|pre)\b/);
});

test('agent-pressed-tool-holds-on-hover', () => {
  // The chrome's hover weighs two classes (`:where()` weighs nothing), and styles.css loads after the agent's
  // sheet, so a tie goes to it: the pressed rule carries three (`.tool`, `.agent-head-tool`, the attribute).
  expect(rule('styles.css', '.tool:hover:where(:not(:disabled))')).toMatch(/background:/);
  expect(rule('components/agent/agent.css', ".tool.agent-head-tool[aria-pressed='true']")).toContain('background: var(--bg-selected)');
});
