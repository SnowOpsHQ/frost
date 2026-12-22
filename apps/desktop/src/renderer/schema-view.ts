import type { SchemaBlock, SchemaEntity, SchemaIssue, SchemaReport } from '@app/seo-core';
import type { SchemaSyntax } from '@app/specs/schema-types.spec';
import { SEO_SEVERITIES, type SeoSeverity } from '@app/specs/seo-rules.spec';
import { formatCount } from './seo-view';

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

/** The panel's verdict and its line of counts; `worst`: the audit's worst schema finding to fix. */
export function schemaVerdict(report: SchemaReport, worst: Exclude<SeoSeverity, 'info'> | null): { readonly title: string; readonly line: string } {
  const optional = report.issues.filter((issue) => issue.ruleId === 'schema-recommended-missing').reduce((sum, issue) => sum + optionalProperties([issue]).length, 0);
  const parts = [
    ...(report.blockTotal > 0 ? [plural(report.blockTotal, 'block', 'blocks')] : []),
    plural(report.entityCount, 'node', 'nodes'),
    ...(optional > 0 ? [`${plural(optional, 'optional property', 'optional properties')} to consider`] : []),
  ];
  const clean = report.partial ? 'No problems found in the part checked' : 'Structured data looks valid';
  return { title: worst === 'error' ? 'Errors to fix' : worst === 'warning' ? 'Warnings to review' : clean, line: parts.join(', ') };
}
