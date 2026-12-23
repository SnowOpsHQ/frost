import type { TabState } from '@app/specs/browser.spec';
import {
  INSPECTOR_LABELS,
  INSPECTOR_REFUSAL_MESSAGES,
  INSPECTOR_REGION_LABELS,
  INSPECTOR_SOURCE_VIEW,
  type InspectorBox,
  type InspectorChild,
  type InspectorChildrenAnswer,
  type InspectorNode,
  type InspectorNodeAnswer,
  type InspectorPickAnswer,
  type InspectorRefusal,
  type InspectorSearchMatch,
  type InspectorUnread,
  type NodePath,
} from '@app/specs/inspector.spec';
import { isWebUrl } from '@app/specs/web-url.spec';

// The Inspector panel's pure helpers (acceptance `inspector.feature.md`, The panel): the tree's
// model (loaded lazily, one page of children at a time), its keyboard navigation (the ARIA tree-view
// pattern), row labels and the details' text; a source's rows and find-in-view (Phase 11 Task 5).
// Page text stays plain strings here; the panel renders it as React text only.

/** A tree entry: the element's row as it was read last, its loaded children (`null`: not read yet; `kidSet` the same keys, for lookups), whether more are left, and whether it is open. */
export interface TreeEntry {
  readonly path: NodePath;
  readonly row: InspectorChild;
  readonly kids: readonly string[] | null;
  readonly kidSet: ReadonlySet<string> | null;
  readonly more: boolean;
  readonly expanded: boolean;
}
export type Tree = ReadonlyMap<string, TreeEntry>;

/** A tree row as shown: an element (its key, path, level — 1 for `<html>` — and whether it can open), or an open node's "Show more". */
export type VisibleRow =
  | { readonly kind: 'node'; readonly key: string; readonly path: NodePath; readonly level: number; readonly row: InspectorChild; readonly expanded: boolean; readonly expandable: boolean }
  | { readonly kind: 'more'; readonly key: string; readonly parent: string; readonly path: NodePath; readonly level: number };

/** The root's key (`<html>`, path `[]`). */
export const ROOT_KEY = '';

/** A path's key in the tree (`1.0.3`; `''` for `<html>`). */
export const pathKey = (path: NodePath): string => path.join('.');

/** The key of `parent`'s "Show more" row. */
export const moreKey = (parent: string): string => `${parent}:more`;

/** Whether the tab shows a page the inspector can read (main still decides). */
export function canInspect(tab: TabState | undefined): tab is TabState {
  return tab !== undefined && !tab.crashed && isWebUrl(tab.url);
}

/** A row's label: `tag#id.class.class` (the panel wraps it in angle brackets). */
export function rowLabel(row: Pick<InspectorChild, 'tag' | 'id' | 'classes'>): string {
  return `${row.tag}${row.id === '' ? '' : `#${row.id}`}${row.classes.map((name) => `.${name}`).join('')}`;
}

/** What a row says for search, in words, at its end (`warn`: something to fix), or `null` for nothing to say. `counts`: whether how many links are inside may be said. */
export function rowMark({ seo }: Pick<InspectorChild, 'seo'>, counts = true): { readonly text: string; readonly warn: boolean } | null {
  const said: string[] = [];
  const unread = (name: InspectorUnread): boolean => seo.unread?.includes(name) ?? false;
  if (seo.headingLevel !== null) said.push(`Level ${seo.headingLevel}`);
  if (seo.image && !unread('alt')) said.push(seo.image.alt === null ? 'No alt' : seo.image.alt === '' ? 'Empty alt' : 'Has alt');
  if (seo.link) said.push(!seo.link.address ? 'No address' : seo.link.rel.length > 0 ? seo.link.rel.join(', ') : 'Link');
  if (counts && seo.links !== null) said.push(seo.links === 0 ? 'No links' : `${seo.links.toLocaleString('en-US')} ${seo.links === 1 ? 'link' : 'links'}`);
  if (seo.lang) said.push(seo.lang);
  for (const name of seo.unread ?? []) said.push(`${name} not read`);
  return said.length === 0 ? null : { text: said.join(' · '), warn: seo.image?.alt === null };
}

/** The text a row shows after its name: its own, or for an image its `alt`, else its file's name. */
export const rowPreview = (row: InspectorChild): string => row.textPreview || row.seo.image?.alt || row.seo.image?.file || '';

/** The steps to the node at `path`, from `<body>` or `<head>` (`<html>` only for itself): each `tag#id`, the last its whole label. */
export function pathSteps(tree: Tree, path: NodePath): string[] {
  return Array.from({ length: path.length + 1 }, (_, i) => {
    const row = tree.get(pathKey(path.slice(0, i)))?.row;
    return !row || (i === 0 && path.length > 0) ? '' : rowLabel(i === path.length ? row : { ...row, classes: [] });
  }).filter(Boolean);
}

/** Whether two readings of a row say the same: if not, the details read with the one are not the other's. */
export const sameRow = (a: InspectorChild, b: InspectorChild): boolean => JSON.stringify(a) === JSON.stringify(b);

/** An entry with nothing listed in it. */
const closed = (path: NodePath, row: InspectorChild): TreeEntry => ({ path, row, kids: null, kidSet: null, more: false, expanded: false });

/** Takes what is under the `dropped` keys out of `tree` (an entry's key is under each of its ancestors'). */
function dropUnder(tree: Map<string, TreeEntry>, dropped: ReadonlySet<string>): void {
  if (dropped.size === 0) return;
  for (const key of [...tree.keys()]) {
    for (let at = key; at !== ROOT_KEY; ) {
      at = at.slice(0, Math.max(0, at.lastIndexOf('.')));
      if (dropped.has(at)) {
        tree.delete(key);
        break;
      }
    }
  }
}

/**
 * `tree` with the `rows` it has as they were read again. What is listed under one stays only while it has the same tag, id and
 * number of children; otherwise it closes, and what was under it goes. (No other two readings are compared.)
 */
export function readAgain(tree: Tree, rows: readonly InspectorSearchMatch[]): Map<string, TreeEntry> {
  const next = new Map(tree);
  const dropped = new Set<string>();
  for (const { path, node } of rows) {
    const key = pathKey(path);
    const had = next.get(key);
    if (!had) continue;
    const same = had.row.tag === node.tag && had.row.id === node.id && had.row.childElementCount === node.childElementCount;
    next.set(key, same ? { ...had, row: node } : closed(had.path, node));
    if (!same) dropped.add(key);
  }
  dropUnder(next, dropped);
  return next;
}

/**
 * `tree` with a node's answer: its row, and what those around it say for search. They were not read for themselves: each keeps
 * the listing the node is in, with the id and number of children that is of, unless another element (another tag) is there now.
 */
export function readNode(tree: Tree, { path, row, around }: Pick<Extract<InspectorNodeAnswer, { status: 'ok' }>, 'path' | 'row' | 'around'>): Map<string, TreeEntry> {
  const outer = around.map((read) => {
    const had = tree.get(pathKey(read.path))?.row;
    return had?.tag === read.node.tag ? { path: read.path, node: { ...had, seo: read.node.seo } } : read;
  });
  return readAgain(tree, [...outer, { path, node: row }]);
}

/** The language the rows from `path` up say: the nearest one's. */
export function languageAt(tree: Tree, path: NodePath): string | null {
  for (let depth = path.length; depth >= 0; depth -= 1) {
    const lang = tree.get(pathKey(path.slice(0, depth)))?.row.seo.lang ?? null;
    if (lang !== null) return lang;
  }
  return null;
}

/**
 * `tree` with a children answer merged in: the node's row and its children's (`readAgain`), and the node opened. The first page
 * replaces what was listed (what is no longer there goes, with what is under it); a later one is joined to the listing it
 * follows, and to no other: with that one closed, or longer by now, only the row is taken.
 */
export function mergeChildren(tree: Tree, answer: Extract<InspectorChildrenAnswer, { status: 'ok' }>): Map<string, TreeEntry> {
  const key = pathKey(answer.path);
  const children = answer.children.map((node) => ({ path: [...answer.path, node.index], node }));
  const read = readAgain(tree, [{ path: answer.path, node: answer.node }]);
  const known = read.get(key);
  // Another element around it by now: what it was asked for went with the one before.
  if (!known && tree.size > 0) return read;
  if (answer.offset > 0 && answer.offset !== known?.kids?.length) return read;
  const next = readAgain(read, children);
  const kids = answer.offset > 0 ? [...known!.kids!] : [];
  for (const { path, node } of children) {
    const child = pathKey(path);
    if (!next.has(child)) next.set(child, closed(path, node));
    kids.push(child);
  }
  const kidSet = new Set(kids);
  const gone = new Set((known?.kids ?? []).filter((kid) => !kidSet.has(kid)));
  for (const kid of gone) next.delete(kid);
  dropUnder(next, gone);
  next.set(key, { path: answer.path, row: answer.node, kids, kidSet, more: answer.more, expanded: true });
  return next;
}

/** What to open again once the page has changed: the rows whose children are read (parents first), and the row chosen. */
export interface TreePlan {
  readonly open: readonly { readonly key: string; readonly row: InspectorChild; readonly kids: number; readonly expanded: boolean }[];
  readonly chosen: string | null;
  /** The tree as it was, to tell whether the element at a path is still the same one (`sameUpTo`). */
  readonly was: Tree;
}

/** What `tree` has open, with what leads to the row `chosen`. */
export function treePlan(tree: Tree, chosen: string | null): TreePlan {
  const open: TreePlan['open'][number][] = [];
  const walk = (key: string, shown: boolean): void => {
    const entry = tree.get(key);
    if (!entry?.kids) return;
    const expanded = shown && entry.expanded;
    if (!expanded && !(chosen !== null && chosen !== key && (key === ROOT_KEY || chosen.startsWith(`${key}.`)))) return;
    open.push({ key, row: entry.row, kids: entry.kids.length, expanded: entry.expanded });
    for (const kid of entry.kids) walk(kid, expanded);
  };
  walk(ROOT_KEY, true);
  return { open, chosen, was: tree };
}

/** `tree` with the node at `key` opened or closed (its loaded children kept). */
export function setExpanded(tree: Tree, key: string, expanded: boolean): Map<string, TreeEntry> {
  const next = new Map(tree);
  const entry = next.get(key);
  if (entry) next.set(key, { ...entry, expanded });
  return next;
}

/** The rows shown, in document order: each open node's loaded children under it, then its "Show more" if more are left. */
export function visibleRows(tree: Tree): VisibleRow[] {
  const rows: VisibleRow[] = [];
  const walk = (key: string, level: number): void => {
    const entry = tree.get(key);
    if (!entry) return;
    const expandable = entry.row.childElementCount > 0;
    const expanded = expandable && entry.expanded;
    rows.push({ kind: 'node', key, path: entry.path, level, row: entry.row, expanded, expandable });
    if (!expanded || !entry.kids) return;
    for (const kid of entry.kids) walk(kid, level + 1);
    if (entry.more) rows.push({ kind: 'more', key: moreKey(key), parent: key, path: entry.path, level: level + 1 });
  };
  walk(ROOT_KEY, 1);
  return rows;
}

/** What a key does in the tree (the ARIA tree-view pattern): focus a row, open or close one, select it, or read a node's next children. */
export type TreeKeyAction =
  | { readonly type: 'focus'; readonly key: string }
  | { readonly type: 'expand'; readonly key: string }
  | { readonly type: 'collapse'; readonly key: string }
  | { readonly type: 'select'; readonly key: string }
  | { readonly type: 'more'; readonly key: string };

/**
 * The action of `key` pressed on the row `current`: ↓/↑ the next/previous row, Home/End the first
 * and last; → opens a closed row, or moves into an open one's first child; ← closes an open row, or
 * moves to its parent; Enter and Space select (on "Show more": read the next children). `null`: not
 * a tree key (or nothing to do).
 */
export function treeKeyAction(key: string, rows: readonly VisibleRow[], current: string): TreeKeyAction | null {
  const at = rows.findIndex((row) => row.key === current);
  if (at < 0 || rows.length === 0) return null;
  const row = rows[at]!;
  const focus = (index: number): TreeKeyAction | null => (index === at || index < 0 || index >= rows.length ? null : { type: 'focus', key: rows[index]!.key });
  const parentOf = (r: VisibleRow): string | null => (r.kind === 'more' ? r.parent : r.path.length === 0 ? null : pathKey(r.path.slice(0, -1)));
  switch (key) {
    case 'ArrowDown':
      return focus(at + 1);
    case 'ArrowUp':
      return focus(at - 1);
    case 'Home':
      return focus(0);
    case 'End':
      return focus(rows.length - 1);
    case 'ArrowRight':
      if (row.kind === 'more' || !row.expandable) return null;
      if (!row.expanded) return { type: 'expand', key: row.key };
      return rows[at + 1] && rows[at + 1]!.level > row.level ? focus(at + 1) : null;
    case 'ArrowLeft': {
      if (row.kind === 'node' && row.expanded) return { type: 'collapse', key: row.key };
      const parent = parentOf(row);
      return parent === null ? null : focus(rows.findIndex((r) => r.key === parent));
    }
    case 'Enter':
    case ' ':
      return row.kind === 'more' ? { type: 'more', key: row.parent } : { type: 'select', key: row.key };
    default:
      return null;
  }
}

/** The row that keeps the tree's tab stop: `current`, or its nearest parent still listed. */
export function tabStop(rows: readonly VisibleRow[], current: string): string {
  const listed = new Set(rows.map((row) => row.key));
  let key = current;
  if (!listed.has(key)) key = key.replace(/:more$/, '');
  while (!listed.has(key) && key !== ROOT_KEY) key = key.slice(0, Math.max(0, key.lastIndexOf('.')));
  return key;
}

/**
 * `key`, if each element of `was` from the top down to it is still in its place in `now`; else the last that is.
 * (A path alone does not say: when an element goes, the next one has its place. The tag tells them apart; an id,
 * classes and children may be what the page changed on the same one.)
 */
export function sameUpTo(was: Tree, now: Tree, key: string): string {
  const steps = key.replace(/:more$/, '').split('.');
  let same = ROOT_KEY;
  for (let i = 1; i <= steps.length; i += 1) {
    const at = steps.slice(0, i).join('.');
    const [old, current] = [was.get(at), now.get(at)];
    if (old && !(current && old.row.tag === current.row.tag)) return same;
    same = at;
  }
  return key;
}

/** The paths to open, top down, to show the node at `path` (`[]`, `[a]`, `[a, b]`, … its parent's). */
export function pathsToReveal(path: NodePath): NodePath[] {
  return Array.from({ length: path.length }, (_, i) => path.slice(0, i));
}

/** How a refusal reads in the panel. */
export const refusalText = (reason: InspectorRefusal): string => INSPECTOR_REFUSAL_MESSAGES[reason];

/** A pick's outcome for the palette's status line and the panel's live region (`null`: the IPC failed). */
export function pickOutcomeText(answer: InspectorPickAnswer | null): string {
  if (answer === null) return INSPECTOR_REFUSAL_MESSAGES.failed;
  return answer.status === 'picked' ? 'Element picked.' : refusalText(answer.reason);
}

const round = (n: number): string => String(Math.round(n * 100) / 100);

/** A box as `width × height at (x, y)`, CSS px. */
export function boxText(box: InspectorBox): string {
  return `${round(box.width)} × ${round(box.height)} at (${round(box.x)}, ${round(box.y)})`;
}

/** A node's own facts as label/value rows (box, document offset, region, child count, tag), in the panel's order. */
export function summaryRows(node: InspectorNode): [string, string][] {
  return [
    ['Box', boxText(node.box)],
    ['In the document', `(${round(node.offset.x)}, ${round(node.offset.y)})`],
    ['Region', node.region === null ? INSPECTOR_LABELS.regionUnknown : INSPECTOR_REGION_LABELS[node.region]],
    ['Child elements', String(node.childElementCount)],
    ['Tag', `<${node.tag}>`],
  ];
}

/** A label and its value; `warn`: something to fix. */
export type FactRow = [name: string, value: string, tone?: 'warn'];

/** A node's SEO facts as label/value rows (only the ones that apply), what to fix in an image first. */
export function seoRows(node: InspectorNode): FactRow[] {
  const { seo } = node;
  const rows: FactRow[] = [];
  if (seo.headingLevel !== null) rows.push(['Heading level', `H${seo.headingLevel}`]);
  if (seo.link) {
    rows.push(['Link', seo.link.href]);
    rows.push(['rel', seo.link.rel === '' ? '(none)' : seo.link.rel]);
    if (seo.link.target !== '') rows.push(['target', seo.link.target]);
  }
  if (seo.image) {
    rows.push(seo.image.alt === null ? ['alt', 'Missing', 'warn'] : ['alt', seo.image.alt === '' ? '(empty)' : seo.image.alt]);
    rows.push(['Image', seo.image.src ?? '(no source)']);
    rows.push(['Natural size', `${seo.image.naturalWidth} × ${seo.image.naturalHeight}`]);
  }
  if (seo.meta) rows.push([`meta ${seo.meta.name}`, seo.meta.content]);
  if (seo.linkRel) rows.push([`link rel=${seo.linkRel.rel}`, seo.linkRel.href]);
  rows.push(['Language', seo.lang ?? '(not set)']);
  return rows;
}

// ---- Sources (Phase 11 Task 5) ---------------------------------------------------------------------

/** A source row as listed: its text (plain, never markup), its line number (only on a line's first row) and where its text starts in the source. */
export interface SourceRow {
  readonly line: number | null;
  readonly text: string;
  readonly start: number;
}

/** The end of a row of at most `max` code units from `start`, never splitting a surrogate pair. */
function rowEnd(text: string, start: number, max: number): number {
  let end = Math.min(text.length, start + max);
  if (end < text.length && end > start + 1) {
    const code = text.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  }
  return end;
}

/**
 * A source split into lines (`\n`, `\r\n` or `\r`), each long line wrapped into rows of at most
 * `rowChars` (`INSPECTOR_SOURCE_VIEW`), numbered from 1, at most `maxRows` rows (`cut`: more were left
 * out). `lines`: the lines read.
 */
export function sourceRows(text: string, view: { readonly rowChars: number; readonly maxRows: number } = INSPECTOR_SOURCE_VIEW): { rows: SourceRow[]; cut: boolean; lines: number } {
  const rows: SourceRow[] = [];
  const width = Math.max(1, view.rowChars);
  let line = 0;
  let at = 0;
  while (at <= text.length) {
    let stop = at;
    while (stop < text.length && text.charCodeAt(stop) !== 10 && text.charCodeAt(stop) !== 13) stop += 1;
    line += 1;
    const content = text.slice(at, stop);
    let start = 0;
    do {
      if (rows.length >= view.maxRows) return { rows, cut: true, lines: line };
      const end = rowEnd(content, start, width);
      rows.push({ line: start === 0 ? line : null, text: content.slice(start, end), start: at + start });
      start = end;
    } while (start < content.length);
    if (stop >= text.length) break;
    at = stop + (text.charCodeAt(stop) === 13 && text.charCodeAt(stop + 1) === 10 ? 2 : 1);
    // A source ending in a line break has no empty last line.
    if (at >= text.length) break;
  }
  return { rows, cut: false, lines: line };
}

/**
 * The indexes of the rows (of `sourceRows(source)`) that a match of `query` in `source` covers, in
 * order, each once, at most `max` (case-insensitive; a blank query finds nothing). The source is
 * searched whole, so a match across a wrapped row's boundary marks every row it covers.
 */
export function findRows(source: string, rows: readonly SourceRow[], query: string, max: number = INSPECTOR_SOURCE_VIEW.maxFindMatches): number[] {
  if (query.trim() === '' || rows.length === 0) return [];
  // A literal, case-insensitive search by code unit (no `u` flag: a lone surrogate is just a unit),
  // so match offsets are offsets in `source`.
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  const last = rows[rows.length - 1]!;
  const viewEnd = last.start + last.text.length;
  const found: number[] = [];
  let row = 0;
  for (let match = pattern.exec(source); match !== null && found.length < max; match = pattern.exec(source)) {
    const from = match.index;
    const to = from + match[0].length;
    // Past the listed rows (`cut`): nothing more to mark.
    if (from >= viewEnd) break;
    while (row + 1 < rows.length && rows[row + 1]!.start <= from) row += 1;
    for (let i = row; i < rows.length && found.length < max; i++) {
      const { start, text } = rows[i]!;
      if (start >= to) break;
      if (start + text.length > from && found[found.length - 1] !== i) found.push(i);
    }
    // Resume one unit past this match's start, so a match overlapping it is still found (a `g`
    // pattern alone resumes at its end); a later match that ends inside the last marked row marks
    // nothing new, so skip past those. Always advances: a match is never empty.
    const marked = rows[found[found.length - 1] ?? 0]!;
    pattern.lastIndex = Math.max(from + 1, marked.start + marked.text.length - match[0].length + 1);
  }
  return found;
}

/** The rows of a source rendered at once: `start` (inclusive) to `end` (exclusive). */
export interface RowWindow {
  readonly start: number;
  readonly end: number;
}

type WindowView = { readonly pageRows: number; readonly maxRendered: number };

/** The window a source opens with: its first `pageRows` rows. */
export function firstWindow(total: number, view: WindowView = INSPECTOR_SOURCE_VIEW): RowWindow {
  return { start: 0, end: Math.min(total, view.pageRows) };
}

/** The window that shows `row`: `current` if it holds it, else the `pageRows` rows around it (within the source). */
export function windowAround(current: RowWindow, row: number, total: number, view: WindowView = INSPECTOR_SOURCE_VIEW): RowWindow {
  if (row >= current.start && row < current.end) return current;
  const size = Math.min(total, view.pageRows);
  const start = Math.max(0, Math.min(total - size, row - Math.floor(size / 2)));
  return { start, end: start + size };
}

/** One more page of rows after (or before) the window, never more than `maxRendered` rows: the far end is dropped. */
export function extendWindow(current: RowWindow, direction: 'after' | 'before', total: number, view: WindowView = INSPECTOR_SOURCE_VIEW): RowWindow {
  const max = Math.max(1, view.maxRendered);
  if (direction === 'after') {
    const end = Math.min(total, current.end + view.pageRows);
    return { start: Math.max(current.start, end - max), end };
  }
  const start = Math.max(0, current.start - view.pageRows);
  return { start, end: Math.min(current.end, start + max) };
}
