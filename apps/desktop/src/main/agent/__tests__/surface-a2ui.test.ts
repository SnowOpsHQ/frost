// Spec: specs/agent-surfaces-catalog.spec.ts (AGENT_SURFACE_CATALOG, surfaceMessages) · Acceptance:
// specs/agent-surfaces.feature.md (`surfaces-are-a2ui`, `no-a2ui-ships`) · plan docs/plans/agent-surfaces.md, Decision 13.
// A2UI's own SDK (`@a2ui/web_core`, a devDependency imported by this test alone) proves that what frost
// accepts is a valid A2UI v1.0 surface over frost's catalog, and that what the SDK refuses frost refuses
// too. Only its Lit-free entry points: its `v1_0` entry point loads Lit.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Catalog } from '@a2ui/web_core/catalog';
import { MessageProcessor, STRICT_VALIDATION } from '@a2ui/web_core/processing';
import { describe, expect, test } from 'vitest';
import { AGENT_SURFACE_CATALOG, surfaceMessages } from '@app/specs/agent-surfaces-catalog.spec';
import { ShowSurfaceInputSchema } from '@app/specs/agent-surfaces.schema';
import { checkSurface } from '../surface-check';
import { ACCEPTED_SURFACES, surfaceFixture, tile, type SurfaceInput } from './surface-cases';

/** What A2UI's SDK, strict, says of `input` as a surface's messages over frost's catalog: its errors. */
function sdkErrors(input: SurfaceInput): readonly unknown[] {
  const catalog = Catalog.fromJson(AGENT_SURFACE_CATALOG as never);
  const reported: unknown[] = [];
  const processor = new MessageProcessor([catalog] as never, () => undefined, { errorHandler: (error: unknown) => reported.push(error), validationConfig: STRICT_VALIDATION, reportErrorsOnly: true });
  const errors = processor.processMessagesWithErrors(surfaceMessages('call_1', input) as never);
  return [...errors, ...reported];
}

const withChild = (component: Record<string, unknown>): SurfaceInput => {
  const input = surfaceFixture();
  (input.components[0]!['children'] as string[]).push(component['id'] as string);
  input.components.push(component);
  return input;
};

describe('surfaces are A2UI', () => {
  test('surfaces-are-a2ui: the fixture and every accepted case pass the SDK, strict', () => {
    for (const [name, input] of ACCEPTED_SURFACES) {
      expect(checkSurface('call_1', input).ok, name).toBe(true);
      // What the schema hands on is what the SDK reads.
      expect(sdkErrors(ShowSurfaceInputSchema.parse(input) as SurfaceInput), name).toEqual([]);
    }
  });

  test('surfaces-are-a2ui: what the SDK refuses, frost refuses', () => {
    const dangling = surfaceFixture();
    (dangling.components[0]!['children'] as string[]).push('ghost');
    const unknownProperty = surfaceFixture();
    unknownProperty.components[1]!['foo'] = 1;
    const call = surfaceFixture();
    call.components[1]!['value'] = { '@call': 'formatNumber', args: { value: 72 } };
    const refused: [string, SurfaceInput][] = [
      ['an unknown component', withChild({ id: 'img', component: 'Image', url: 'https://example.com/a.png' })],
      ['an unknown property', unknownProperty],
      ['a common property frost does not draw', withChild(tile('w', { weight: 1 }))],
      ['a @call', call],
      ['a dangling child', dangling],
    ];
    for (const [name, input] of refused) {
      expect(sdkErrors(input).length, name).toBeGreaterThan(0);
      expect(checkSurface('call_1', input).ok, name).toBe(false);
    }
  });
});

/** An import, a re-export, a dynamic import or a require of an `@a2ui/` module, or of frost's A2UI catalog (a test's file). */
const IMPORTS_A2UI = /(?:\bfrom|\bimport|\brequire)\s*\(?\s*['"`](?:@a2ui\/|[^'"`]*agent-surfaces-catalog\.spec)/;

describe('no A2UI ships', () => {
  test('no-a2ui-ships: the guard sees every way of loading a module', () => {
    for (const line of ["import { Catalog } from '@a2ui/web_core/catalog';", 'export * from "@a2ui/web_core";', "const m = await import('@a2ui/web_core/processing');", "require('@a2ui/react')", "import '@a2ui/web_core/v1_0';", "import { AGENT_SURFACE_CATALOG } from '@app/specs/agent-surfaces-catalog.spec';", "export * from './agent-surfaces-catalog.spec';"])
      expect(IMPORTS_A2UI.test(line), line).toBe(true);
    for (const line of ['// No source outside a test imports `@a2ui/`.', "const name = '@a2ui/web_core';"]) expect(IMPORTS_A2UI.test(line), line).toBe(false);
  });

  test('no-a2ui-ships: no source outside a test under the desktop app, the runtime, the packages or specs imports @a2ui/ or the catalog', () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '../../../../../..');
    const packages = readdirSync(join(root, 'packages'), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => join('packages', entry.name, 'src'));
    const roots = ['apps/desktop/src', 'apps/agent-runtime/src', ...packages, 'specs'];
    const offenders: string[] = [];
    let read = 0;
    const walk = (dir: string) => {
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === 'node_modules' || entry.name === '__tests__' || entry.name === '__fixtures__') continue;
          walk(path);
          continue;
        }
        if (!/\.(?:[cm]?[jt]sx?)$/.test(entry.name) || /\.test\.[cm]?[jt]sx?$/.test(entry.name)) continue;
        read += 1;
        if (IMPORTS_A2UI.test(readFileSync(path, 'utf8'))) offenders.push(relative(root, path));
      }
    };
    for (const dir of roots) walk(join(root, dir));
    expect(read).toBeGreaterThan(100);
    expect(offenders).toEqual([]);
  });
});
