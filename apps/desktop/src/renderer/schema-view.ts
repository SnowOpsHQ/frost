import type { Reading, SchemaBlock, SchemaEntity, SchemaIssue, SchemaReport } from '@app/seo-core';
import type { SchemaSyntax } from '@app/specs/schema-types.spec';
import { SEO_SEVERITIES, type SeoSeverity } from '@app/specs/seo-rules.spec';
import { entityIndex, formatCount } from './seo-view';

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

/**
 * What names each node in any audit of the page (its key is only its place in one): its `@id`, else
 * what it says itself, and which of the equal ones it is.
 */
export function nodeIds(report: SchemaReport): ReadonlyMap<number, string> {
  const seen = new Map<string, number>();
  const ids = new Map<number, string>();
  for (const { key, syntax, types, id, properties } of entityIndex(report.entities).values()) {
    const says = id ?? properties.map(({ name, values }) => [name, ...values.map((value) => (value.kind === 'text' ? value.text : value.kind === 'ref' ? value.id : value.entity.types))]);
    const name = JSON.stringify([syntax, types, says]);
    const nth = (seen.get(name) ?? 0) + 1;
    seen.set(name, nth);
    ids.set(key, `${name}#${nth}`);
  }
  return ids;
}

/** What names a choice in any audit of the page: its node's name, or its block's text. */
export function choiceId(report: SchemaReport, choice: SchemaChoice): string | null {
  if ('entity' in choice) return nodeIds(report).get(choice.entity) ?? null;
  const at = report.blocks.findIndex((block) => block.index === choice.block);
  if (at === -1) return null;
  const same = (block: SchemaBlock) => block.text === report.blocks[at]!.text && block.length === report.blocks[at]!.length;
  return `block:${report.blocks[at]!.length}:${report.blocks[at]!.text}#${report.blocks.slice(0, at + 1).filter(same).length}`;
}

/** The choice `id` names in `report`, or `null` when the page has it no longer. */
export function choiceOf(report: SchemaReport, id: string): SchemaChoice | null {
  if (id.startsWith('block:')) {
    const block = report.blocks.find((one) => choiceId(report, { block: one.index }) === id);
    return block ? { block: block.index } : null;
  }
  for (const [key, name] of nodeIds(report)) if (name === id) return { entity: key };
  return null;
}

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
  return { groups, shown: limit - left, total: report.entityCount + bare };
}

/** The first line with the worst issue, else the first; `null` with none. */
export function worstLine(groups: readonly OutlineGroup[], issues: readonly SchemaIssue[]): SchemaChoice | null {
  const rank = (matches: (issue: SchemaIssue) => boolean) => {
    const severity = SEO_SEVERITIES.findIndex((one) => issues.some((issue) => issue.severity === one && matches(issue)));
    return severity === -1 ? SEO_SEVERITIES.length : severity;
  };
  let best: { choice: SchemaChoice; rank: number } | null = null;
  const consider = (choice: SchemaChoice, at: number) => {
    if (best === null || at < best.rank) best = { choice, rank: at };
  };
  const walk = (nodes: readonly OutlineNode[]) => {
    for (const { entity, children } of nodes) {
      consider({ entity: entity.key }, rank((issue) => issue.entity === entity.key));
      walk(children);
    }
  };
  for (const { block, nodes } of groups) {
    if (nodes.length === 0 && block) consider({ block: block.index }, rank((issue) => issue.entity === null && issue.block === block.index));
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
    plural(report.entityCount, 'node', 'nodes'),
    ...(optional > 0 ? [`${plural(optional, 'optional property', 'optional properties')} to consider`] : []),
  ];
  const clean = read !== 'full' ? 'No problems found in the part checked' : 'Structured data looks valid';
  return { title: worst === 'error' ? 'Errors to fix' : worst === 'warning' ? 'Warnings to review' : clean, line: parts.join(', ') };
}
