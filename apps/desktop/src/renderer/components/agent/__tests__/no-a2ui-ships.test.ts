// Spec: specs/agent-surfaces.spec.ts (the resolved view: plain data, so the panel needs no A2UI package and no Zod)
// Acceptance: specs/agent-surfaces.feature.md (no-a2ui-ships); plan docs/plans/agent-surfaces.md, Decisions 9 and 13
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const RENDERER = fileURLToPath(new URL('../../../', import.meta.url));

/** Every script under the renderer but its tests, relative to it. */
const SOURCES = (readdirSync(RENDERER, { recursive: true }) as string[])
  .map((name) => name.replaceAll('\\', '/'))
  .filter((name) => /\.(?:tsx?|mts|cts|jsx?|mjs)$/.test(name) && !name.split('/').includes('__tests__'))
  .sort();

/** The modules a script loads: static imports and re-exports (a type-only one marked), `import()` and `require()`. */
function loads(text: string): { readonly specifier: string; readonly typeOnly: boolean }[] {
  const found: { specifier: string; typeOnly: boolean }[] = [];
  for (const m of text.matchAll(/(?:^|[\n;])\s*(import|export)\s+(type\s+)?(?:[^'";]*?\sfrom\s*)?['"]([^'"]+)['"]/g)) found.push({ specifier: m[3]!, typeOnly: m[2] !== undefined });
  for (const m of text.matchAll(/\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) found.push({ specifier: m[1]!, typeOnly: false });
  return found;
}

/** What the renderer may not load: any A2UI package, Zod, or (other than for types) a Zod schema spec. */
function refused(text: string): string[] {
  return loads(text)
    .filter(({ specifier, typeOnly }) => specifier.startsWith('@a2ui/') || specifier === 'zod' || specifier.startsWith('zod/') || (!typeOnly && /^@app\/specs\/.*[.-]schema$/.test(specifier)))
    .map(({ specifier }) => specifier);
}

test('no-a2ui-ships: no renderer source loads an A2UI package or Zod', () => {
  // The matcher itself: each of these is caught ...
  const caught: Record<string, string> = {
    'a default import': "import x from '@a2ui/web_core';",
    'a named import from a subpath': "import { MessageProcessor } from '@a2ui/web_core/processing';",
    'a side-effect import': "import '@a2ui/react/styles.css';",
    'a re-export': "export * from '@a2ui/web_core/v1_0';",
    'a type-only import of A2UI': "import type { Catalog } from '@a2ui/web_core/catalog';",
    'a dynamic import': "const m = await import('@a2ui/react');",
    'a require': "const m = require('@a2ui/web_core');",
    'Zod': "import { z } from 'zod';",
    'Zod, double quotes, on a later line': 'const a = 1;\nimport * as z from "zod/v4";',
    'a schema spec for its values': "import { ShowSurfaceInputSchema } from '@app/specs/agent-surfaces.schema';",
    'a multi-line import': "import {\n  a,\n  b,\n} from '@a2ui/web_core';",
  };
  for (const [label, text] of Object.entries(caught)) expect(refused(text), label).not.toEqual([]);
  // ... and these pass: the plain spec, a schema spec for types only, a mention in a string.
  expect(refused("import { surfaceFixtureView } from '@app/specs/agent-surfaces.spec';")).toEqual([]);
  expect(refused("import type { AccountState } from '@app/specs/account-state.schema';")).toEqual([]);
  expect(refused("const note = 'see @a2ui/web_core';")).toEqual([]);

  expect(SOURCES).toContain('components/agent/AgentSurface.tsx');
  expect(SOURCES).toContain('components/ai-elements/suggestion.tsx');
  const offenders = SOURCES.flatMap((name) => refused(readFileSync(`${RENDERER}${name}`, 'utf8')).map((specifier) => `${name}: ${specifier}`));
  expect(offenders).toEqual([]);
});
