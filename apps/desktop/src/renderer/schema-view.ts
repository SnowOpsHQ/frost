import type { Reading, SchemaBlock, SchemaEntity, SchemaIssue, SchemaReport } from '@app/seo-core';
import type { SchemaSyntax } from '@app/specs/schema-types.spec';
import { SEO_SEVERITIES, type SeoSeverity } from '@app/specs/seo-rules.spec';
import { formatCount, rowIds } from './seo-view';

// The Schema panel's outline (acceptance `seo-schema.feature.md`, Renderer helpers): every node under
// the one that holds it, bounded. Pure, from the audit's own report.

export interface OutlineNode {
  readonly entity: SchemaEntity;
  readonly children: readonly OutlineNode[];
}

export interface OutlineGroup {
  readonly syntax: SchemaSyntax;
  readonly block: SchemaBlock | null;
  /** Empty: the block itself is the line (it did not parse, or holds no node). */
  readonly nodes: readonly OutlineNode[];
}

/** What the outline's chosen line is: a node by key, or a block with no node to show. */
export type SchemaChoice = { readonly entity: number } | { readonly block: number };

/** A short stand-in for `text` (two 32-bit hashes): a node's name must not hold every node under it. */
function digest(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x1000193;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x5bd1e995) ^ (b >>> 15);
  }
  return `${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}

/**
 * What names each node in any audit of the page (its key is only its place in one): its `@id`, else all
 * it says with the nodes in it; when several share that, what they say, then the nodes they are in, then
 * the block they are in; and for those alike in all of it, which of them it is.
 */
export function nodeIds(report: SchemaReport): ReadonlyMap<number, string> {
  const keys: number[] = [];
  const rows: string[][] = [];
  const contents = new Map<number, string>();
  const content = (entity: SchemaEntity): string => {
    const known = contents.get(entity.key);
    if (known !== undefined) return known;
    const says = entity.properties.map(({ name, values }) => [name, ...values.map((value) => (value.kind === 'text' ? ['text', value.text, value.length, value.json, value.cut === true] : value.kind === 'ref' ? ['ref', value.id] : ['node', content(value.entity)]))]);
    const own = digest(JSON.stringify([entity.syntax, entity.types, entity.id, says]));
    contents.set(entity.key, own);
    return own;
  };
  const blocks = new Map(report.blocks.map((block) => [block.index, digest(`${block.length}:${block.text}`)]));
  const walk = (entities: readonly SchemaEntity[], within: string) => {
    for (const entity of entities) {
      const says = content(entity);
      keys.push(entity.key);
      rows.push([JSON.stringify([entity.syntax, entity.types, entity.id ?? says]), says, within, (entity.block === null ? undefined : blocks.get(entity.block)) ?? '']);
      const inside = digest(`${within} ${says}`);
      for (const property of entity.properties) {
        for (const value of property.values) if (value.kind === 'entity') walk([value.entity], `${inside} ${property.name}`);
      }
    }
  };
  walk(report.entities, '');
  const ids = rowIds(rows);
  return new Map(keys.map((key, index) => [key, ids[index]!]));
}

/** What names a choice in any audit of the page: its node's name, or its block's text. */
export function choiceId(report: SchemaReport, choice: SchemaChoice, ids?: ReadonlyMap<number, string>): string | null {
  if ('entity' in choice) return (ids ?? nodeIds(report)).get(choice.entity) ?? null;
  const at = report.blocks.findIndex((block) => block.index === choice.block);
  if (at === -1) return null;
  const same = (block: SchemaBlock) => block.text === report.blocks[at]!.text && block.length === report.blocks[at]!.length;
  return `block:${report.blocks[at]!.length}:${report.blocks[at]!.text}#${report.blocks.slice(0, at + 1).filter(same).length}`;
}

/** The choice `id` names in `report`, or `null` when the page has it no longer. */
export function choiceOf(report: SchemaReport, id: string, ids?: ReadonlyMap<number, string>): SchemaChoice | null {
  if (id.startsWith('block:')) {
    const block = report.blocks.find((one) => choiceId(report, { block: one.index }) === id);
    return block ? { block: block.index } : null;
  }
  for (const [key, name] of ids ?? nodeIds(report)) if (name === id) return { entity: key };
  return null;
}

const listedIn = (groups: readonly OutlineGroup[]): number => {
  const count = (nodes: readonly OutlineNode[]): number => nodes.reduce((sum, { children }) => sum + 1 + count(children), 0);
  return groups.reduce((sum, { nodes }) => sum + (nodes.length === 0 ? 1 : count(nodes)), 0);
};

/** Every node under the one that holds it, one group per JSON-LD block then one per other format: at most `limit` lines. */
export function schemaOutline(report: SchemaReport, limit: number): { readonly groups: readonly OutlineGroup[]; readonly shown: number; readonly total: number } {
  let left = limit;
  const grow = (entities: readonly SchemaEntity[]): OutlineNode[] => {
    const nodes: OutlineNode[] = [];
    for (const entity of entities) {
      if (left <= 0) break;
      left -= 1;
      nodes.push({ entity, children: grow(entity.properties.flatMap((property) => property.values.flatMap((value) => (value.kind === 'entity' ? [value.entity] : [])))) });
    }
    return nodes;
  };
  const groups: OutlineGroup[] = [];
  let bare = 0;
  for (const block of report.blocks) {
    const entities = report.entities.filter((entity) => entity.syntax === 'json-ld' && entity.block === block.index);
    if (entities.length === 0) bare += 1;
    if (left <= 0) continue;
    if (entities.length === 0) left -= 1;
    groups.push({ syntax: 'json-ld', block, nodes: grow(entities) });
  }
  for (const syntax of ['microdata', 'rdfa'] as const) {
    const entities = report.entities.filter((entity) => entity.syntax === syntax);
    if (entities.length > 0 && left > 0) groups.push({ syntax, block: null, nodes: grow(entities) });
  }
  return { groups, shown: listedIn(groups), total: report.entityCount + bare };
}

/** `limit`, or as many steps more as it takes to list `choice` too. */
export function outlineLimit(report: SchemaReport, limit: number, choice: SchemaChoice | null, step: number): number {
  if (choice === null) return limit;
  const key = 'entity' in choice ? choice.entity : null;
  const bare = 'block' in choice ? choice.block : null;
  let place = 0;
  const walk = (nodes: readonly OutlineNode[]): boolean =>
    nodes.some(({ entity, children }) => {
      place += 1;
      return entity.key === key || walk(children);
    });
  const listed = schemaOutline(report, Infinity).groups.some(({ block, nodes }) => {
    if (nodes.length > 0) return walk(nodes);
    place += 1;
    return block !== null && block.index === bare;
  });
  return listed && place > limit ? limit + Math.ceil((place - limit) / step) * step : limit;
}

/** The issues each outline line speaks for: a node its own, and the first of a block those of the whole block; a block with no node its own. */
export function lineIssues(report: SchemaReport): { readonly nodes: ReadonlyMap<number, readonly SchemaIssue[]>; readonly blocks: ReadonlyMap<number, readonly SchemaIssue[]> } {
  const nodes = new Map<number, SchemaIssue[]>();
  const blocks = new Map<number, SchemaIssue[]>();
  const firsts = new Map<number, number>();
  for (const { syntax, block, key } of report.entities) if (syntax === 'json-ld' && block !== null && !firsts.has(block)) firsts.set(block, key);
  const add = (lines: Map<number, SchemaIssue[]>, line: number, issue: SchemaIssue) => {
    const mine = lines.get(line);
    if (mine) mine.push(issue);
    else lines.set(line, [issue]);
  };
  for (const issue of report.issues) {
    const node = issue.entity ?? (issue.block === null ? undefined : firsts.get(issue.block));
    if (node !== undefined) add(nodes, node, issue);
    else if (issue.block !== null) add(blocks, issue.block, issue);
  }
  return { nodes, blocks };
}

/** The first line of the whole report with the worst issue, else its first; `null` with none. */
export function worstLine(report: SchemaReport): SchemaChoice | null {
  const lines = lineIssues(report);
  const rank = (issues: readonly SchemaIssue[] = []) => Math.min(SEO_SEVERITIES.length, ...issues.map(({ severity }) => SEO_SEVERITIES.indexOf(severity)));
  let best: { choice: SchemaChoice; rank: number } | null = null;
  const consider = (choice: SchemaChoice, at: number) => {
    if (best === null || at < best.rank) best = { choice, rank: at };
  };
  const walk = (nodes: readonly OutlineNode[]) => {
    for (const { entity, children } of nodes) {
      consider({ entity: entity.key }, rank(lines.nodes.get(entity.key)));
      walk(children);
    }
  };
  for (const { block, nodes } of schemaOutline(report, Infinity).groups) {
    if (nodes.length === 0 && block) consider({ block: block.index }, rank(lines.blocks.get(block.index)));
    walk(nodes);
  }
  return (best as { choice: SchemaChoice } | null)?.choice ?? null;
}

const COULD_ADD = 'Could add ';

/** The optional properties a node's issues say it could add (`check.ts` lists them after "Could add", "; " between). */
export function optionalProperties(issues: readonly SchemaIssue[]): readonly string[] {
  const names = issues.filter((issue) => issue.ruleId === 'schema-recommended-missing' && issue.detail.startsWith(COULD_ADD)).flatMap((issue) => issue.detail.slice(COULD_ADD.length).split('; '));
  return [...new Set(names)];
}

const plural = (n: number, one: string, many: string) => `${formatCount(n)} ${n === 1 ? one : many}`;

/** The panel's verdict and its line of counts; `worst`: the audit's worst schema finding to fix; `read`: how much of the page's structured data was read. */
export function schemaVerdict(report: SchemaReport, worst: Exclude<SeoSeverity, 'info'> | null, { read }: Pick<Reading, 'read'>): { readonly title: string; readonly line: string } {
  const optional = report.issues.filter((issue) => issue.ruleId === 'schema-recommended-missing').reduce((sum, issue) => sum + optionalProperties([issue]).length, 0);
  const parts = [
    ...(report.blockTotal > 0 ? [plural(report.blockTotal, 'block', 'blocks')] : []),
    `${plural(report.entityCount, 'node', 'nodes')}${read === 'full' ? '' : ' read'}`,
    ...(optional > 0 ? [`${plural(optional, 'optional property', 'optional properties')} to consider`] : []),
  ];
  const clean = read !== 'full' ? 'No problems found in the part checked' : 'Structured data looks valid';
  return { title: worst === 'error' ? 'Errors to fix' : worst === 'warning' ? 'Warnings to review' : clean, line: parts.join(', ') };
}
