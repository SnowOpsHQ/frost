// Spec: specs/tabs.spec.ts (PAGE_HEADER), specs/render-profile.spec.ts (RENDER_CONTROL_TEST_IDS)
// Context: the Browser-menu plan's contract commit (the page header's controls by test id, and the render control's ids).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { RENDER_CONTROL_TEST_IDS } from '@app/specs/render-profile.spec';
import { PAGE_HEADER } from '@app/specs/tabs.spec';

const RENDERER = fileURLToPath(new URL('../renderer/', import.meta.url));

function rendererSources(dir: string = RENDERER): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : rendererSources(path);
    return entry.name.endsWith('.tsx') ? [readFileSync(path, 'utf8')] : [];
  });
}

test('page-header-names-controls-the-chrome-renders', () => {
  const sources = rendererSources().join('\n');
  expect(PAGE_HEADER).toEqual(['tab-strip', 'new-tab', 'render-control']);
  expect(PAGE_HEADER.at(-1)).toBe(RENDER_CONTROL_TEST_IDS.control);
  for (const id of PAGE_HEADER) expect(sources, id).toContain(`data-testid="${id}"`);
});

test('render-control-test-ids-are-unique', () => {
  const ids = Object.values(RENDER_CONTROL_TEST_IDS);
  expect(new Set(ids).size).toBe(ids.length);
  for (const id of ids) expect(id).toMatch(/^render-[a-z-]+$/);
  expect(Object.keys(RENDER_CONTROL_TEST_IDS)).toEqual([
    'control',
    'chip',
    'reload',
    'reset',
    'pin',
    'crawler',
    'warning',
    'status',
    'notesToggle',
    'notes',
    'customField',
    'customUserAgent',
    'customLatitude',
    'customLongitude',
    'customAccuracy',
    'customSet',
    'customCancel',
  ]);
});
