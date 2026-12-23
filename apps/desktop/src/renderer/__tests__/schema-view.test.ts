// Spec: specs/schema-types.spec.ts (SCHEMA_PANEL_LIMITS)
// Acceptance: specs/seo-schema.feature.md (Renderer helpers)
import { describe, expect, test } from 'vitest';
import { analyseSchema, type SchemaBlock, type SchemaEntity, type SchemaIssue, type SchemaReport } from '@app/seo-core';
import { choiceId, choiceOf, lineIssues, optionalProperties, outlineLimit, schemaOutline, schemaVerdict, worstLine, type OutlineNode } from '../schema-view';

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
const report = (changes: Partial<SchemaReport>): SchemaReport => ({ blocks: [], blockTotal: 0, entities: [], entityCount: 0, markup: { microdata: { read: 0, total: 0 }, rdfa: { read: 0, total: 0 } }, issues: [], partial: false, whole: true, ...changes });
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
    const worst = (...issues: SchemaIssue[]) => worstLine({ ...PAGE, issues });
    expect(worst()).toEqual({ entity: 0 });
    expect(worst(issue({ entity: 3 }))).toEqual({ entity: 3 });
    expect(worst(issue({ entity: 3 }), issue({ entity: 6, severity: 'warning' }))).toEqual({ entity: 6 });
    expect(worst(issue({ entity: 6, severity: 'warning' }), issue({ block: 1, severity: 'error' }))).toEqual({ block: 1 });
    expect(worstLine(report({}))).toBeNull();
    // However far down it is.
    const long = report({ blocks: [block(0), block(1, 'invalid')], blockTotal: 2, entities: Array.from({ length: 60 }, (_, key) => node(key)), entityCount: 60, issues: [issue({ block: 1, severity: 'error' })] });
    expect(worstLine(long)).toEqual({ block: 1 });
  });

  test('schema-outline-reaches-the-chosen-line', () => {
    // 3 is the fourth line, 6 the eighth (the block that did not parse is one too).
    expect(outlineLimit(PAGE, 4, { entity: 3 }, 2)).toBe(4);
    expect(outlineLimit(PAGE, 3, { entity: 3 }, 2)).toBe(5);
    expect(outlineLimit(PAGE, 2, { entity: 6 }, 2)).toBe(8);
    expect(outlineLimit(PAGE, 2, null, 2)).toBe(2);
    expect(outlineLimit(PAGE, 2, { entity: 404 }, 2)).toBe(2);
    // The block that did not parse is the sixth.
    expect(outlineLimit(PAGE, 2, { block: 1 }, 2)).toBe(6);
    expect(outlineLimit(PAGE, 2, { block: 9 }, 2)).toBe(2);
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

  test('schema-choice-is-known-by-what-is-in-it', () => {
    const text = (name: string, value: string) => ({ name, values: [{ kind: 'text' as const, text: value, length: value.length, json: 'string' as const }] });
    const holds = (name: string, ...held: SchemaEntity[]) => ({ name, values: held.map((entity) => ({ kind: 'entity' as const, entity })) });
    const page = (...entities: SchemaEntity[]) => report({ entities, entityCount: entities.length });
    /** The node `key` of `before` as `after` numbers it. */
    const now = (before: SchemaReport, after: SchemaReport, key: number) => choiceOf(after, choiceId(before, { entity: key })!);
    // Two list items alike but for the name of what they hold.
    const item = (key: number, name: string) => node(key, { types: ['ListItem'], properties: [holds('item', node(key + 10, { types: ['Thing'], properties: [text('name', name)] }))] });
    expect(now(page(item(0, 'Tea'), item(1, 'Cup')), page(item(0, 'Cup'), item(1, 'Tea')), 0)).toEqual({ entity: 1 });
    // Two nodes of one @id that say something else.
    const same = (key: number, name: string) => node(key, { id: '#offer', types: ['Offer'], properties: [text('name', name)] });
    expect(now(page(same(0, 'Tea'), same(1, 'Cup')), page(same(0, 'Cup'), same(1, 'Tea')), 0)).toEqual({ entity: 1 });
    // Two ratings alike, each in a review of its own.
    const review = (key: number, name: string) => node(key, { types: ['Review'], properties: [text('name', name), holds('reviewRating', node(key + 10, { types: ['Rating'], properties: [text('ratingValue', '5')] }))] });
    expect(now(page(review(0, 'Tea'), review(1, 'Cup')), page(review(0, 'Cup'), review(1, 'Tea')), 10)).toEqual({ entity: 11 });
    // A name stays short however much is in the node.
    let deep = node(0, { types: ['Thing'], properties: [text('name', 'x'.repeat(5_000))] });
    for (let key = 1; key < 40; key += 1) deep = node(key, { types: ['Thing'], properties: [holds('subjectOf', deep)] });
    expect(choiceId(page(deep), { entity: 0 })!.length).toBeLessThan(200);
  });

  test('schema-choice-is-known-by-its-block', () => {
    /** The node `key` of these blocks as they are numbered turned round. */
    const turned = (blocks: readonly string[], key: number) => {
      const of = (texts: readonly string[]) => analyseSchema({ jsonLd: texts.map((text) => ({ text, length: text.length })), jsonLdTotal: texts.length, microdata: [], microdataTotal: 0, rdfa: [], rdfaTotal: 0, partial: false } as unknown as Parameters<typeof analyseSchema>[0]);
      return choiceOf(of([...blocks].reverse()), choiceId(of(blocks), { entity: key })!);
    };
    const X = { '@type': 'Thing', name: 'X' };
    // The same node in two blocks: only their text differs.
    expect(turned([JSON.stringify({ '@context': 'https://schema.org', ...X }), JSON.stringify(X)], 1)).toEqual({ entity: 0 });
    expect(turned([JSON.stringify({ '@context': 'https://schema.org', ...X }), JSON.stringify(X)], 0)).toEqual({ entity: 1 });
    // The same text, of another type; and one that was cut there.
    const value = (key: number, changes: object) => node(key, { types: ['Offer'], block: null, syntax: 'microdata', properties: [{ name: 'price', values: [{ kind: 'text', text: '5', length: 1, json: 'string', ...changes }] }] });
    for (const changes of [{ json: 'number' }, { cut: true }]) {
      const before = report({ entities: [value(0, {}), value(1, changes)], entityCount: 2 });
      const after = report({ entities: [value(0, changes), value(1, {})], entityCount: 2 });
      expect(choiceOf(after, choiceId(before, { entity: 1 })!), JSON.stringify(changes)).toEqual({ entity: 0 });
    }
  });

  test('schema-block-issue-on-its-first-node', () => {
    // Block 2 was read in part: its one node is the line that says so, and the worst of the page.
    const issues = [issue({ entity: 3 }), issue({ ruleId: 'schema-over-limit', severity: 'warning', block: 2 }), issue({ ruleId: 'schema-json-invalid', severity: 'warning', block: 1 })];
    expect(worstLine({ ...PAGE, blocks: [block(0), block(2)], blockTotal: 2, issues: issues.slice(0, 2) })).toEqual({ entity: 5 });
    const lines = lineIssues({ ...PAGE, issues });
    expect([...lines.nodes].map(([key, mine]) => [key, mine.map((one) => one.ruleId)])).toEqual([[3, ['schema-recommended-missing']], [5, ['schema-over-limit']]]);
    expect([...lines.blocks].map(([index, mine]) => [index, mine.map((one) => one.ruleId)])).toEqual([[1, ['schema-json-invalid']]]);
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
