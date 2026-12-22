// Spec: specs/schema-types.spec.ts (SCHEMA_PANEL_LIMITS)
// Acceptance: specs/seo-schema.feature.md (Renderer helpers)
import { describe, expect, test } from 'vitest';
import { analyseSchema, type SchemaBlock, type SchemaEntity, type SchemaIssue, type SchemaReport } from '@app/seo-core';
import { choiceId, choiceOf, optionalProperties, outlineLimit, schemaOutline, schemaVerdict, worstLine, type OutlineNode } from '../schema-view';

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

  test('schema-outline-reaches-the-chosen-line', () => {
    // 3 is the fourth line, 6 the eighth (the block that did not parse is one too).
    expect(outlineLimit(PAGE, 4, 3, 2)).toBe(4);
    expect(outlineLimit(PAGE, 3, 3, 2)).toBe(5);
    expect(outlineLimit(PAGE, 2, 6, 2)).toBe(8);
    expect(outlineLimit(PAGE, 2, null, 2)).toBe(2);
    expect(outlineLimit(PAGE, 2, 404, 2)).toBe(2);
    expect(schemaOutline(PAGE, 60).shown).toBe(9);
  });

  test('schema-choice-is-known-by-what-it-says', () => {
    const named = (key: number, name: string, changes: Partial<SchemaEntity> = {}) => node(key, { types: ['Thing'], properties: [{ name: 'name', values: [{ kind: 'text', text: name, length: name.length, json: 'string' }] }], ...changes });
    const page = (...entities: SchemaEntity[]) => report({ entities, entityCount: entities.length });
    const before = page(named(0, 'Tea'), named(1, 'Cup'), named(2, 'Cup'), named(3, 'Pot', { id: '#pot' }));
    const after = page(named(0, 'New'), named(1, 'Cup'), named(2, 'Tea'), named(3, 'A better pot', { id: '#pot' }), named(4, 'Cup'));
    const now = (key: number, to = after) => choiceOf(to, choiceId(before, { entity: key })!);
    expect(now(0)).toEqual({ entity: 2 });
    expect(now(1)).toEqual({ entity: 1 });
    expect(now(2)).toEqual({ entity: 4 }); // The second of two that say the same.
    expect(now(3)).toEqual({ entity: 3 }); // Its @id names it, whatever else it says.
    expect(now(0, page(named(0, 'Cup')))).toBeNull();
    expect(now(0, page(named(0, 'Tea', { types: ['Product'] })))).toBeNull();
    // A block with no node to show, by its text.
    const text = (index: number, value: string): SchemaBlock => ({ ...block(index, 'invalid'), text: value, length: value.length });
    const id = choiceId(report({ blocks: [text(0, '{'), text(1, '{x')], blockTotal: 2 }), { block: 1 })!;
    expect(choiceOf(report({ blocks: [text(0, '{x'), text(1, '{')], blockTotal: 2 }), id)).toEqual({ block: 0 });
    expect(choiceOf(report({ blocks: [text(0, '{')], blockTotal: 1 }), id)).toBeNull();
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
