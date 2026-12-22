// Spec: specs/schema-types.spec.ts (SCHEMA_PANEL_LIMITS)
// Acceptance: specs/seo-schema.feature.md (Renderer helpers)
import { describe, expect, test } from 'vitest';
import { analyseSchema, type SchemaBlock, type SchemaEntity, type SchemaIssue, type SchemaReport } from '@app/seo-core';
import { optionalProperties, schemaOutline, schemaVerdict, worstLine, type OutlineNode } from '../schema-view';

const node = (key: number, changes: Partial<SchemaEntity> = {}, held: SchemaEntity[] = []): SchemaEntity => ({
  key,
  syntax: 'json-ld',
  block: 0,
  types: [`T${key}`],
  id: null,
  topLevel: false,
  extends: null,
  properties: held.length > 0 ? [{ name: 'has', values: [{ kind: 'ref', id: '#x', target: 99 }, ...held.map((entity) => ({ kind: 'entity', entity }) as const)] }] : [],
  ...changes,
});
const block = (index: number, status: SchemaBlock['status'] = 'valid'): SchemaBlock => ({ index, text: '', length: 0, status, error: null, entities: [], droppedKeys: 0, overLimit: false });
const issue = (changes: Partial<SchemaIssue>): SchemaIssue => ({ ruleId: 'schema-recommended-missing', severity: 'info', entity: null, block: null, subject: '', detail: '', ...changes });
const report = (changes: Partial<SchemaReport>): SchemaReport => ({ blocks: [], blockTotal: 0, entities: [], entityCount: 0, markup: { microdata: { read: 0, total: 0 }, rdfa: { read: 0, total: 0 } }, issues: [], partial: false, ...changes });
type Keys = readonly (number | Keys)[];
const keys = (nodes: readonly OutlineNode[]): Keys => nodes.flatMap((one) => (one.children.length > 0 ? [one.entity.key, keys(one.children)] : [one.entity.key]));

const PAGE = report({
  blocks: [block(0), block(1, 'invalid'), block(2)],
  blockTotal: 3,
  entities: [node(0), node(1, {}, [node(2, {}, [node(3)]), node(4)]), node(5, { block: 2 }), node(6, { syntax: 'microdata', block: null }), node(7, { syntax: 'rdfa', block: null })],
  entityCount: 8,
});

describe('schema view', () => {
  test('schema-outline-nests-every-node', () => {
    const { groups, shown, total } = schemaOutline(PAGE, 60);
    expect(groups.map((group) => [group.syntax, group.block?.index ?? null, keys(group.nodes)])).toEqual([
      ['json-ld', 0, [0, 1, [2, [3], 4]]],
      ['json-ld', 1, []],
      ['json-ld', 2, [5]],
      ['microdata', null, [6]],
      ['rdfa', null, [7]],
    ]);
    expect([shown, total]).toEqual([9, 9]);
  });

  test('schema-outline-is-bounded', () => {
    const { groups, shown, total } = schemaOutline(PAGE, 4);
    expect(groups.map((group) => keys(group.nodes))).toEqual([[0, 1, [2, [3]]]]);
    expect([shown, total]).toEqual([4, 9]);
  });

  test('schema-outline-starts-at-the-worst', () => {
    const { groups } = schemaOutline(PAGE, 60);
    expect(worstLine(groups, [])).toEqual({ entity: 0 });
    expect(worstLine(groups, [issue({ entity: 3 })])).toEqual({ entity: 3 });
    expect(worstLine(groups, [issue({ entity: 3 }), issue({ entity: 6, severity: 'warning' })])).toEqual({ entity: 6 });
    expect(worstLine(groups, [issue({ entity: 6, severity: 'warning' }), issue({ block: 1, severity: 'error' })])).toEqual({ block: 1 });
    expect(worstLine([], [])).toBeNull();
  });

  test('schema-optional-properties', () => {
    const text = JSON.stringify({ '@context': 'https://schema.org', '@type': 'Organization', name: 'A', url: 'https://a.example/' });
    const page = { url: 'https://a.example/', jsonLd: [{ text, length: text.length }], jsonLdTotal: 1, microdata: [], microdataTotal: 0, rdfa: [], rdfaTotal: 0 };
    const found = analyseSchema(page as unknown as Parameters<typeof analyseSchema>[0]);
    expect(optionalProperties(found.issues)).toEqual(['logo', 'sameAs']);
    expect(optionalProperties([issue({ ruleId: 'schema-required-missing', detail: 'Missing name' })])).toEqual([]);
  });

  test('schema-verdict-says-what-was-checked', () => {
    const optional = issue({ entity: 0, detail: 'Could add sameAs' });
    expect(schemaVerdict(report({ blockTotal: 3, entityCount: 8, issues: [optional] }), null, { read: 'full' })).toEqual({ title: 'Structured data looks valid', line: '3 blocks, 8 nodes, 1 optional property to consider' });
    expect(schemaVerdict(report({ entityCount: 1 }), 'warning', { read: 'full' })).toEqual({ title: 'Warnings to review', line: '1 node' });
    expect(schemaVerdict(report({ blockTotal: 1, entityCount: 2 }), 'error', { read: 'full' }).title).toBe('Errors to fix');
    expect(schemaVerdict(report({ blockTotal: 1, entityCount: 2, partial: true }), null, { read: 'part' }).title).toBe('No problems found in the part checked');
  });
});
