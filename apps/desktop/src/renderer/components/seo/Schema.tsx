import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { auditCoverage, formatJson, panelStatus, type SchemaBlock, type SchemaEntity, type SchemaIssue, type SchemaValue, type SeoAudit } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { SCHEMA_PANEL_LIMITS, SCHEMA_PARSE_LIMITS, SCHEMA_SYNTAX_LABELS, SCHEMA_URL_PROPERTIES, type SchemaView } from '@app/specs/schema-types.spec';
import { SEO_RULE_SPECS, SEO_SEVERITIES, type SeoSeverity } from '@app/specs/seo-rules.spec';
import { pageRefOf } from '@app/specs/page-ref.spec';
import { ChevronIcon, CopyIcon, OpenTabIcon, RefIcon, SchemaArt } from '../../icons';
import { actions } from '../../ipc';
import { useFocusFallback } from '../../hooks/usePanelParts';
import { choiceId, choiceOf, lineIssues, nodeIds, optionalProperties, outlineLimit, schemaOutline, schemaVerdict, worstLine, type OutlineNode, type SchemaChoice } from '../../schema-view';
import { entityIndex, errorExcerpt, firstShown, formatCount, moreShown, openProblem, schemaTypeSummary, typesLine, UNTYPED_LABEL } from '../../seo-view';
import { StatusMark } from '../StatusMark';
import { auditRef, Flash, PanelIssues, useFlash } from './actions';
import { GscInspectionCard } from './GscInspectionCard';
import { PageText, RawText, SEVERITY_LABEL, SeverityGlyph } from './parts';
import { SheetCard, SheetSection, useKept } from './SheetSection';
import '../../seo-page.css';

// Schema (acceptance `seo-schema.feature.md`, Panel): the page's structured data as main read it
// (`audit.schema`): the verdict over an outline of every node, then the chosen node's fields, or the
// raw text of the block that holds it. Everything from the page is React text (`PageText`, `<pre>`);
// URLs are text with an "Open in new tab" button (main opens http(s) only); "Copy JSON" asks main to
// copy the block from its own audit. "Detected by Google" (Phase 9) shows the rich results Google's
// URL Inspection found when the user asks; it feeds no rule or status.

const RULE_TITLES = new Map<string, string>(SEO_RULE_SPECS.map((spec) => [spec.id, spec.title]));
const URL_PROPERTIES: ReadonlySet<string> = new Set(SCHEMA_URL_PROPERTIES);
const SEVERITY_ORDER: Readonly<Record<SeoSeverity, number>> = { error: 0, warning: 1, info: 2 };
const STATUS_MARKS = { error: 'error', warn: 'warning', pass: 'pass', unchecked: 'unchecked' } as const;
const BLOCK_STATUS_LABEL: Readonly<Record<SchemaBlock['status'], string>> = { valid: 'Valid JSON', invalid: 'Invalid JSON', cut: 'Not read to its end' };
/** Nesting deeper than this is drawn at the same indent: the names need the room. */
const DEEPEST_INDENT = 5;

/** What a field needs: every node by key, and how to choose one. */
interface Nodes {
  readonly index: ReadonlyMap<number, SchemaEntity>;
  readonly flash: (message: string) => void;
  /** Whether all of the page's structured data was read: only then is something said to be missing from it. */
  readonly whole: boolean;
  /** Chooses a node from another one's fields: the focus goes to its heading. */
  readonly follow: (entity: number) => void;
}
const NodesContext = createContext<Nodes | null>(null);
const useNodes = (): Nodes => useContext(NodesContext)!;

const plural = (n: number, one: string, many: string): string => `${formatCount(n)} ${n === 1 ? one : many}`;

/** An entity's label for its row: its `name`, else its `headline`, `alternateName`, `text`, `url` or `contentUrl`, else its `@id`. */
function nameOf(entity: SchemaEntity): string | null {
  for (const key of ['name', 'headline', 'alternateName', 'text', 'url', 'contentUrl']) {
    for (const property of entity.properties) {
      if (property.name !== key) continue;
      for (const value of property.values) if (value.kind === 'text' && value.json !== 'null' && value.text.trim() !== '') return value.text;
    }
  }
  return entity.id;
}

/** What an outline line says beside the type: the name, else how many items a list holds, or how many were read (`whole`: all were). */
function labelOf(entity: SchemaEntity, whole: boolean): string {
  const name = nameOf(entity);
  if (name !== null) return name;
  const items = entity.properties.find((property) => property.name === 'itemListElement')?.values.length ?? 0;
  return items > 0 ? `${plural(items, 'item', 'items')}${whole ? '' : ' read'}` : '';
}

const typesOf = (entity: SchemaEntity): string => entity.types.join(', ') || UNTYPED_LABEL;

/** The first rows of a long list, and "Show more" for the next `step` (`SCHEMA_PANEL_LIMITS`). `id`: unique in the sheet. */
function useShown(id: string, total: number, step: number): [number, () => void] {
  const [shown, setShown] = useKept(id, firstShown(total, step));
  return [Math.min(shown, total), () => setShown(moreShown(shown, total, step))];
}

/** "Show more" under a long list; `items`: what it adds, beside it. */
export function ShowMore({ shown, total, onMore, noun, items, testId = 'seo-schema-show-more' }: { readonly shown: number; readonly total: number; readonly onMore: () => void; readonly noun: string; readonly items: string; readonly testId?: string }) {
  const asked = useRef<{ readonly within: Element; readonly count: number } | null>(null);
  useLayoutEffect(() => {
    if (!asked.current) return;
    const { within, count } = asked.current;
    asked.current = null;
    if (shown < total) return;
    // The button had nothing left to show and is gone: on to the first item it added.
    const first = within.querySelectorAll<HTMLElement>(items)[count];
    if (first && first.tagName !== 'BUTTON') first.tabIndex = -1;
    first?.focus();
  }, [shown, total, items]);
  if (shown >= total) return null;
  return (
    <button
      type="button"
      className="seo-show-more"
      data-testid={testId}
      onClick={(event) => {
        const within = event.currentTarget.parentElement!;
        asked.current = { within, count: within.querySelectorAll(items).length };
        onMore();
      }}
    >
      Show more {noun} ({formatCount(total - shown)} hidden)
    </button>
  );
}

/** The chosen line's issues, shown inline: severity, the rule's title and what is wrong. */
function NodeIssues({ issues }: { readonly issues: readonly SchemaIssue[] }) {
  if (issues.length === 0) return null;
  const sorted = [...issues].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  return (
    <ul className="seo-node-issues" aria-label="Issues on this node">
      {sorted.map((issue, i) => (
        <li key={i} className="seo-node-issue" data-testid="seo-entity-issue" data-rule-id={issue.ruleId} data-severity={issue.severity}>
          <SeverityGlyph severity={issue.severity} />
          <span className="seo-node-issue-text">
            <span className="seo-node-issue-title">{RULE_TITLES.get(issue.ruleId) ?? issue.ruleId}</span>
            <PageText value={issue.detail} className="seo-node-issue-detail" lines={3} testId="seo-entity-issue-detail" />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** A text value; a URL (by property or by scheme) is one line with an "Open in new tab" button, enabled for a whole http(s) one only. */
function TextValue({ property, value, cut = value.cut === true || value.length > value.text.length }: { readonly property: string; readonly value: Extract<SchemaValue, { kind: 'text' }>; readonly cut?: boolean }) {
  const { flash } = useNodes();
  const text = value.text;
  // A URL property's value, an absolute URL (`scheme://`), or a script / data URL (shown, never openable).
  const urlLike = URL_PROPERTIES.has(property) || /^[a-z][a-z0-9+.-]*:\/\//i.test(text.trim()) || /^(javascript|vbscript|data):/i.test(text.trim());
  // A value the page's budget left nothing of.
  if (cut && text === '') return <span className="schema-unset" data-testid="seo-prop-value">Not read</span>;
  const shown = cut ? `${text}…` : text;
  if (!urlLike || value.json !== 'string') return <PageText value={shown} className={value.json === 'string' ? undefined : 'schema-literal seo-mono'} lines={3} testId="seo-prop-value" />;
  const problem = openProblem(text.trim(), cut);
  return (
    <span className="schema-url">
      <PageText value={shown} className="seo-mono" testId="seo-prop-value" />
      <button
        type="button"
        className="seo-icon-action"
        data-testid="seo-schema-open-url"
        disabled={problem !== null}
        aria-label="Open in new tab"
        title={problem ?? 'Open in new tab'}
        onClick={() => void actions.openBackgroundTab(text.trim(), { inherit: true }).then((id) => flash(id === null ? 'Could not open a tab' : 'Opened in a background tab'))}
      >
        <OpenTabIcon />
      </button>
    </span>
  );
}

/** A node a field holds, or points at by `@id`: a button that chooses it. */
function NodeValue({ entity }: { readonly entity: SchemaEntity }) {
  const { follow, whole } = useNodes();
  const label = labelOf(entity, whole);
  return (
    <button type="button" className="schema-follow" data-testid="seo-schema-follow" data-target={entity.key} onClick={() => follow(entity.key)}>
      <strong>
        <PageText value={typesOf(entity)} />
      </strong>
      {label === '' ? null : <PageText value={label} />}
      <ChevronIcon />
    </button>
  );
}

function RefValue({ value }: { readonly value: Extract<SchemaValue, { kind: 'ref' }> }) {
  const { index, whole } = useNodes();
  const target = value.target === null ? undefined : index.get(value.target);
  return (
    <span className="schema-ref" data-testid="seo-ref" data-target={value.target ?? 'none'}>
      <span className="schema-ref-id">
        <RefIcon />
        <PageText value={value.id} className="seo-mono" />
      </span>
      {target ? <NodeValue entity={target} /> : <span className="schema-unset">{whole ? 'Not on this page' : 'Not in the part that was read'}</span>}
    </span>
  );
}

/** A property's values (`valuesShown` at first). */
function PropValues({ id, name, values }: { readonly id: string; readonly name: string; readonly values: readonly SchemaValue[] }) {
  const [shown, more] = useShown(id, values.length, SCHEMA_PANEL_LIMITS.valuesShown);
  return (
    <dd className="schema-values">
      {values.slice(0, shown).map((value, j) => (value.kind === 'text' ? <TextValue key={j} property={name} value={value} /> : value.kind === 'ref' ? <RefValue key={j} value={value} /> : <NodeValue key={j} entity={value.entity} />))}
      <ShowMore shown={shown} total={values.length} onMore={more} noun="values" items=":scope > :not(.seo-show-more)" />
    </dd>
  );
}

function Fields({ id, entity, optional }: { /** What names the node in any audit (`nodeIds`). */ readonly id: string; readonly entity: SchemaEntity; readonly optional: readonly string[] }) {
  const { whole } = useNodes();
  const [rows, moreRows] = useShown(`schema-rows:${id}`, entity.properties.length, SCHEMA_PANEL_LIMITS.rowsShown);
  return (
    <>
      <dl className="schema-fields" data-testid="seo-schema-fields">
        {entity.id !== null ? (
          <div className="schema-field" data-testid="seo-prop" data-name="@id">
            <dt className="seo-mono">@id</dt>
            <dd className="schema-values">
              <TextValue property="@id" value={{ kind: 'text', text: entity.id, length: entity.id.length, json: 'string' }} cut={entity.id.length >= SCHEMA_PARSE_LIMITS.maxValueChars - 1} />
            </dd>
          </div>
        ) : null}
        {entity.properties.slice(0, rows).map((property, i) => (
          <div key={i} className="schema-field" data-testid="seo-prop" data-name={property.name}>
            <dt className="seo-mono">
              <PageText value={property.name} />
              {property.values.length > 1 ? <span className="schema-field-count">{formatCount(property.values.length)}{whole ? '' : ' read'}</span> : null}
            </dt>
            <PropValues id={`schema-values:${id}:${i}:${property.name}`} name={property.name} values={property.values} />
          </div>
        ))}
        {/* `seo-core` names only those the node is known to lack. */}
        {optional.map((name) => (
          <div key={name} className="schema-field" data-testid="seo-prop-optional" data-name={name} data-rule-id="schema-recommended-missing">
            <dt className="seo-mono">{name}</dt>
            <dd className="schema-unset">Not set. Optional, could be added.</dd>
          </div>
        ))}
      </dl>
      <ShowMore shown={rows} total={entity.properties.length} onMore={moreRows} noun="properties" items='[data-testid="seo-prop"]' />
      {entity.properties.length === 0 && entity.id === null ? <p className="schema-note">{whole ? 'No properties.' : 'No properties read.'}</p> : null}
    </>
  );
}

/** A block's text: pretty-printed when it parsed; as written otherwise, with the error's character marked. */
function RawView({ block }: { readonly block: SchemaBlock }) {
  const pre = useRef<HTMLPreElement>(null);
  const readingBlock = { ref: pre, role: 'region', 'aria-label': 'Raw JSON-LD', tabIndex: 0 } as const;
  const mark = useRef<HTMLElement>(null);
  const pretty = useMemo(() => (block.status === 'valid' ? formatJson(block.text) : null), [block]);
  const error = block.status === 'invalid' ? block.error : null;
  // Bring the error into view inside the <pre> (not the whole panel).
  useEffect(() => {
    if (pre.current && mark.current) pre.current.scrollTop = Math.max(0, mark.current.offsetTop - pre.current.clientHeight / 2);
  }, [block]);
  if (pretty) {
    return (
      <>
        <pre className="seo-raw" data-testid="seo-schema-raw" {...readingBlock}>
          <RawText text={pretty.text} />
        </pre>
        {pretty.cut ? <p className="schema-note">Shortened for display; Copy JSON copies the same text.</p> : null}
      </>
    );
  }
  if (error) {
    const excerpt = errorExcerpt(block.text, error.offset);
    return (
      <>
        <p className="seo-raw-error" data-testid="seo-schema-error-location">
          <span className="seo-raw-error-at">
            Line {formatCount(error.line)}, column {formatCount(error.column)}
          </span>
          <PageText value={error.message} lines={2} />
        </p>
        <pre className="seo-raw" data-testid="seo-schema-raw" data-invalid="true" {...readingBlock}>
          <RawText text={excerpt.before} />
          <mark className="seo-raw-mark" data-testid="seo-schema-error-mark" data-end={excerpt.at === '' || excerpt.at === '\n'} ref={mark}>
            {excerpt.at === '' || excerpt.at === '\n' ? ' ' : <RawText text={excerpt.at} />}
          </mark>
          {excerpt.at === '\n' ? '\n' : null}
          <RawText text={excerpt.after} />
        </pre>
      </>
    );
  }
  return (
    <>
      <p className="schema-note">{block.length > block.text.length ? `frost read the first ${formatCount(block.text.length)} of its ${formatCount(block.length)} characters` : `frost stopped after ${formatCount(block.text.length)} characters, before its end,`} and did not parse it.</p>
      {block.text !== '' ? (
        <pre className="seo-raw" data-testid="seo-schema-raw" {...readingBlock}>
          <RawText text={block.text} />
        </pre>
      ) : null}
    </>
  );
}

/** The words an outline line carries for its issues: the worst ones counted, else the optional properties. */
function LineTag({ issues }: { readonly issues: readonly SchemaIssue[] }) {
  const worst = SEO_SEVERITIES.find((severity) => issues.some((issue) => issue.severity === severity));
  if (worst === undefined) return null;
  const mine = issues.filter((issue) => issue.severity === worst);
  const optional = optionalProperties(mine).length;
  return (
    <span className="schema-tag" data-severity={worst} data-testid="seo-entity-issue-count">
      {worst === 'info' ? null : <StatusMark status={worst} />}
      {optional > 0 && mine.every((issue) => issue.ruleId === 'schema-recommended-missing') ? `${formatCount(optional)} optional` : plural(mine.length, ...SEVERITY_LABEL[worst])}
    </span>
  );
}

interface OutlineProps {
  /** What each line speaks for (`lineIssues`). */
  readonly issues: ReadonlyMap<number, readonly SchemaIssue[]>;
  readonly index: ReadonlyMap<number, SchemaEntity>;
  readonly whole: boolean;
  readonly choose: (next: SchemaChoice) => void;
}

// A long outline stays open between choices. Only the previous and next
// buttons change until the audit itself changes.
const OutlineLine = memo(function OutlineLine({ entity, issues, index, whole, current, choose }: OutlineProps & { readonly entity: SchemaEntity; readonly current: boolean }) {
  // A node describing part of a typed one (the same @id) is shown as adding to it.
  const extended = entity.extends === null ? undefined : index.get(entity.extends);
  const label = labelOf(entity, whole) || (extended ? labelOf(extended, whole) : entity.topLevel ? (whole ? 'No name' : 'No name read') : '');
  return (
    <button type="button" className="schema-line" data-testid="seo-entity-choose" aria-current={current || undefined} onClick={() => choose({ entity: entity.key })}>
      <PageText value={extended ? `+ ${typesOf(extended)}` : typesOf(entity)} className="schema-type" testId="seo-entity-type" />
      <PageText value={label} className="schema-name" testId="seo-entity-name" />
      <LineTag issues={issues.get(entity.key) ?? []} />
    </button>
  );
});

function Branch({ nodes, depth, chosen, ...outline }: OutlineProps & { readonly nodes: readonly OutlineNode[]; readonly depth: number; readonly chosen: number | null }) {
  if (nodes.length === 0) return null;
  return (
    <ul className="schema-branch" data-nested={depth > 0 && depth <= DEEPEST_INDENT}>
      {nodes.map(({ entity, children }) => {
        const mine = outline.issues.get(entity.key) ?? [];
        return (
          <li key={entity.key} data-testid="seo-entity" data-key={entity.key} data-types={entity.types.join(' ')} data-extends={entity.extends ?? undefined} data-syntax={entity.syntax} data-top={entity.topLevel} data-status={SEO_SEVERITIES.find((severity) => mine.some((issue) => issue.severity === severity)) ?? 'pass'}>
            <OutlineLine entity={entity} current={chosen === entity.key} {...outline} />
            {children.length > 0 ? <Branch nodes={children} depth={depth + 1} chosen={chosen} {...outline} /> : null}
          </li>
        );
      })}
    </ul>
  );
}

export function Schema({ audit, tab }: { readonly audit: SeoAudit; readonly tab: TabState }) {
  const panel = useRef<HTMLDivElement>(null);
  useFocusFallback(panel);
  const [message, flash] = useFlash();
  const report = audit.schema;
  const { index, issues } = useMemo(() => {
    const byNode = new Map<number, SchemaIssue[]>();
    for (const issue of report.issues) {
      if (issue.entity === null) continue;
      const list = byNode.get(issue.entity);
      if (list) list.push(issue);
      else byNode.set(issue.entity, [issue]);
    }
    return { index: entityIndex(report.entities), issues: byNode };
  }, [report]);
  const speaks = useMemo(() => lineIssues(report), [report]);
  const ids = useMemo(() => nodeIds(report), [report]);
  const [limit, setLimit] = useKept<number>('schema-outline', SCHEMA_PANEL_LIMITS.outlineShown);
  const start = useMemo(() => worstLine(report), [report]);
  // By what it says: another audit numbers its nodes afresh.
  const [asked, setAsked] = useKept<string | null>('schema-choice', null);
  const choice = useMemo(() => (asked === null ? null : choiceOf(report, asked, ids)), [asked, report, ids]) ?? start;
  // The chosen line is in the outline, wherever it is: a node followed to, or the worst of the page.
  const lines = useMemo(() => outlineLimit(report, limit, choice, SCHEMA_PANEL_LIMITS.outlineShown), [report, limit, choice]);
  const outline = useMemo(() => schemaOutline(report, lines), [report, lines]);
  const choose = useCallback((next: SchemaChoice) => setAsked(choiceId(report, next, ids)), [report, ids, setAsked]);
  const [asRaw, setAsRaw] = useKept('schema-raw', false);
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const followed = useRef(false);
  useLayoutEffect(() => {
    if (!followed.current) return;
    followed.current = false;
    heading.current?.focus();
    // Its line into the outline's own box; the panel stays where it is.
    const line = list.current?.querySelector('[aria-current]')?.getBoundingClientRect();
    const box = list.current?.getBoundingClientRect();
    if (line && box && (line.top < box.top || line.bottom > box.bottom)) list.current!.scrollTop += line.top - box.top - (box.height - line.height) / 2;
  });
  const read = auditCoverage(audit).areas.schema;
  const whole = read.read === 'full';
  const nodes: Nodes = {
    index,
    flash,
    whole,
    follow: (entity) => {
      followed.current = true;
      choose({ entity });
    },
  };
  const entity = choice && 'entity' in choice ? index.get(choice.entity) : undefined;
  const blockIndex = entity ? entity.block : choice && 'block' in choice ? choice.block : null;
  const block = blockIndex === null ? undefined : report.blocks.find((one) => one.index === blockIndex);
  const blockTypes = block ? typesLine(schemaTypeSummary(report.entities.filter((one) => one.block === block.index))) : '';
  const view: SchemaView = !entity ? 'raw' : block && asRaw ? 'raw' : 'fields';
  const extended = entity && entity.extends !== null ? index.get(entity.extends) : undefined;
  const mine = entity ? (issues.get(entity.key) ?? []) : [];
  const own = [...(block ? report.issues.filter((issue) => issue.block === block.index && issue.entity === null) : []), ...mine.filter((issue) => issue.ruleId !== 'schema-recommended-missing')];
  const found = panelStatus(audit.findings, ['schema']);
  const status = found === 'pass' && !whole ? 'unchecked' : found;
  const verdict = schemaVerdict(report, found === 'error' ? 'error' : found === 'warn' ? 'warning' : null, read);
  const bySyntax = (['json-ld', 'microdata', 'rdfa'] as const).map((syntax) => [syntax, report.entities.filter((one) => one.syntax === syntax).length] as const);
  const used = bySyntax.filter(([syntax, n]) => n > 0 || (syntax === 'json-ld' ? report.blockTotal : report.markup[syntax].total) > 0).map(([syntax]) => SCHEMA_SYNTAX_LABELS[syntax]);
  if (report.blockTotal === 0 && report.markup.microdata.total === 0 && report.markup.rdfa.total === 0) {
    return (
      <div ref={panel} className="seo-schema" data-testid="seo-schema">
        <div className="seo-hint seo-schema-empty" data-testid="seo-schema-none">
          <span className="seo-hint-art" aria-hidden="true">
            <SchemaArt />
          </span>
          <p className="seo-hint-title">No structured data</p>
          <p className="seo-hint-message">This page has no JSON-LD, microdata or RDFa. Describing its main entity with schema.org lets search engines show richer results.</p>
        </div>
        {audit.findings.some((f) => f.category === 'schema') ? <PanelIssues audit={audit} categories={['schema']} clean="" /> : null}
        <GscInspectionCard kind="rich" page={pageRefOf(tab)} />
      </div>
    );
  }
  return (
    <NodesContext.Provider value={nodes}>
      <div ref={panel} className="seo-schema" data-testid="seo-schema">
        <section className="seo-section" data-testid="seo-schema-summary" data-status={status}>
          <div className="schema-lead" data-testid="seo-schema-status" data-status={status}>
            <StatusMark status={STATUS_MARKS[status]} />
            <div>
              <h3 className="schema-title">{verdict.title}</h3>
              <p className="schema-note" data-testid="seo-schema-entity-count" data-count={report.entityCount}>
                {verdict.line}
              </p>
            </div>
          </div>
          <ul ref={list} className="schema-outline" data-testid="seo-schema-outline" aria-label="All nodes" data-shown={outline.shown} data-total={outline.total}>
            {outline.groups.map((group) => (
              <li key={group.block ? group.block.index : group.syntax} className="schema-group" data-testid={group.block ? 'seo-schema-block' : 'seo-schema-markup'} data-block={group.block?.index} data-status={group.block?.status} data-syntax={group.syntax}>
                {used.length > 1 ? <span className="schema-format">{SCHEMA_SYNTAX_LABELS[group.syntax]}</span> : null}
                {group.block && group.nodes.length === 0 ? (
                  <button type="button" className="schema-line" data-testid="seo-schema-choose-block" aria-current={(choice && 'block' in choice && choice.block === group.block.index) || undefined} onClick={() => choose({ block: group.block!.index })}>
                    <span className="schema-type">Block {formatCount(group.block.index + 1)}</span>
                    <span className="schema-name">{group.block.status === 'valid' ? (whole ? 'No nodes in it' : 'No nodes read in it') : BLOCK_STATUS_LABEL[group.block.status]}</span>
                    <LineTag issues={speaks.blocks.get(group.block.index) ?? []} />
                  </button>
                ) : null}
                <Branch nodes={group.nodes} depth={0} issues={speaks.nodes} index={index} whole={whole} chosen={entity?.key ?? null} choose={choose} />
              </li>
            ))}
          </ul>
          <ShowMore shown={outline.shown} total={outline.total} onMore={() => setLimit(moreShown(lines, outline.total, SCHEMA_PANEL_LIMITS.outlineShown))} noun="nodes" items=".schema-line" />
          {report.blockTotal > report.blocks.length ? (
            <p className="schema-note" data-testid="seo-schema-blocks-capped">
              Showing the first {formatCount(report.blocks.length)} of {formatCount(report.blockTotal)} JSON-LD blocks.
            </p>
          ) : null}
          {(['microdata', 'rdfa'] as const).map((syntax) =>
            report.markup[syntax].total > report.markup[syntax].read ? (
              <p key={syntax} className="schema-note" data-testid={`seo-schema-${syntax}-capped`}>
                Showing the first {formatCount(report.markup[syntax].read)} of {plural(report.markup[syntax].total, `${SCHEMA_SYNTAX_LABELS[syntax]} item`, `${SCHEMA_SYNTAX_LABELS[syntax]} items`)}.
              </p>
            ) : null,
          )}
        </section>

        {entity || block ? (
          <section className="seo-section" aria-label="Chosen node" data-testid="seo-schema-node" data-key={entity?.key} data-types={entity?.types.join(' ')} data-block={block?.index} data-status={block?.status} data-view={view}>
            <div className="schema-node-head">
              <h3 ref={heading} tabIndex={-1} className="schema-title">
                {entity ? <PageText value={extended ? `+ ${typesOf(extended)}` : typesOf(entity)} testId="seo-schema-node-type" lines={2} /> : `Block ${formatCount(block!.index + 1)}`}
              </h3>
              {block ? (
                <>
                  <div className="seo-segmented sheet-segments" role="group" aria-label="View">
                    <button type="button" className="seo-segment" data-testid="seo-schema-view" data-view="fields" aria-pressed={view === 'fields'} disabled={!entity} title={entity ? undefined : 'This block has no fields to show'} onClick={() => setAsRaw(false)}>
                      Fields
                    </button>
                    <button type="button" className="seo-segment" data-testid="seo-schema-view" data-view="raw" aria-pressed={view === 'raw'} onClick={() => setAsRaw(true)}>
                      Raw
                    </button>
                  </div>
                  <span className="sheet-icon-actions">
                    <button
                      type="button"
                      className="seo-toggle"
                      data-testid="seo-schema-copy"
                      disabled={block.text === ''}
                      title="Copy JSON"
                      onClick={() =>
                        void actions.copySchemaJson(tab.id, auditRef(audit), block.index).then((ok) => flash(!ok ? 'Nothing to copy' : block.status === 'cut' ? 'Partial text copied (the block was cut)' : 'JSON copied'))
                      }
                    >
                      <CopyIcon />
                      <span className="visually-hidden">Copy JSON</span>
                    </button>
                  </span>
                </>
              ) : null}
            </div>
            <p className="schema-note" data-testid="seo-schema-block-status">
              {block ? `JSON-LD block ${formatCount(block.index + 1)} of ${formatCount(report.blockTotal)} · ${BLOCK_STATUS_LABEL[block.status]} · ${plural(block.length, 'character', 'characters')}` : SCHEMA_SYNTAX_LABELS[entity!.syntax]}
            </p>
            {block && blockTypes !== '' ? (
              <p className="schema-note">
                <PageText value={`${block.overLimit ? 'Read in part: ' : ''}${blockTypes}`} lines={2} testId="seo-schema-block-types" />
              </p>
            ) : null}
            {extended ? (
              <p className="schema-note" data-testid="seo-entity-extends">
                Adds properties to the {typesOf(extended)} with the same @id.
              </p>
            ) : null}
            <NodeIssues issues={own} />
            {view === 'fields' && entity ? <Fields key={ids.get(entity.key)} id={ids.get(entity.key)!} entity={entity} optional={optionalProperties(mine)} /> : block ? <RawView block={block} /> : null}
            {block && block.droppedKeys > 0 ? (
              <p className="schema-note" data-testid="seo-schema-dropped">
                Ignored {plural(block.droppedKeys, 'key', 'keys')} named __proto__, constructor or prototype.
              </p>
            ) : null}
          </section>
        ) : null}

        {audit.findings.some((f) => f.category === 'schema' && f.ruleId !== 'schema-recommended-missing') ? (
          <PanelIssues audit={audit} categories={['schema']} exclude="schema-recommended-missing" clean="No structured data issues found." />
        ) : null}

        <SheetCard>
          <SheetSection title="Types and formats" answer={{ text: used.length === 1 && whole ? `${used[0]!} only` : used.join(', '), status: null }} inline testId="seo-schema-types">
            {whole ? null : (
              <p className="schema-note" data-testid="seo-schema-types-part">
                Counted in the part of the page’s structured data that was read.
              </p>
            )}
            <ul className="seo-type-list" aria-label="Top-level nodes by type">
              {schemaTypeSummary(report.entities).map((t) => (
                <li key={t.type} className="seo-type-count" data-testid="seo-schema-type" data-type={t.type} data-count={t.count}>
                  <PageText value={t.type} className="seo-type-badge" />
                  <span className="seo-type-count-n">{formatCount(t.count)}</span>
                </li>
              ))}
            </ul>
            <p className="schema-note">
              {formatCount(report.entities.length)} top-level · {formatCount(report.entityCount - report.entities.length)} nested
            </p>
            <div className="seo-schema-meta">
              <span className="seo-schema-syntaxes" data-testid="seo-schema-syntaxes">
                {bySyntax.map(([syntax, n]) => `${SCHEMA_SYNTAX_LABELS[syntax]} ${formatCount(n)}`).join(' · ')}
              </span>
              <span className="seo-schema-severities">
                {SEO_SEVERITIES.map((severity) => [severity, report.issues.filter((issue) => issue.severity === severity).length] as const).map(([severity, n]) => (
                  <span key={severity} className="seo-schema-severity" data-severity={severity} data-testid={`seo-schema-count-${severity}`} data-count={n}>
                    <SeverityGlyph severity={severity} />
                    {formatCount(n)}
                    <span className="visually-hidden"> {SEVERITY_LABEL[severity][n === 1 ? 0 : 1]}</span>
                  </span>
                ))}
              </span>
            </div>
          </SheetSection>
        </SheetCard>
        <GscInspectionCard kind="rich" page={pageRefOf(tab)} />
        <Flash message={message} testId="seo-schema-flash" />
      </div>
    </NodesContext.Provider>
  );
}
