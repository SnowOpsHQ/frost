import { Component, memo, useLayoutEffect, useMemo, type MouseEvent, type ReactNode } from 'react';
import type { Definition, Nodes, Parents, Root, RootContent, Table } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import { AGENT_CHAT_TEST_IDS, AGENT_MARKDOWN_IMAGE_LABEL } from '@app/specs/agent-panel.spec';
import { actions } from '../../ipc';
import { CodeBlock } from '../ai-elements/code-block';

// The assistant's reply, formatted (`agent-panel.feature.md`, Inert text; plan `docs/plans/agent-ai-elements.md`,
// Decision 4). The reply is parsed to a tree (mdast, with GFM's tables, strikethrough, task lists and autolinks),
// never to an HTML string, and an allowlist of its nodes is drawn as React elements. Every value is a React text
// child, so markup in the reply stays text:
// - raw HTML (`html`) is drawn as its literal source, as is any node not on the list (a definition, a footnote);
// - an image (`image`, `imageReference`) is a link to its URL, never an `<img>`: it is never loaded, because a
//   model-written image URL would send data out with no click;
// - only an `http:` or `https:` URL becomes a link; any other scheme, or a URL that does not parse on its own, is
//   drawn as the link's text. A link shows its whole URL as its title and opens in a new background tab through
//   main (`actions.openBackgroundTab`, which checks the scheme again) on any click; the panel never navigates.
// The reply is parsed again whenever its text changes (each streamed delta); an unclosed fence is an open code
// block. The session bounds the reply's length, and its nesting is bounded here: a line that opens more than
// `MARKDOWN_MAX_DEPTH` containers (quotes, list items) makes the whole reply plain text before the parser sees it,
// a parse that throws does the same, a node deeper than that bound is drawn as its own source, and a reply whose
// drawing throws falls back to its plain text (`MarkdownBoundary`), so no reply can take the chrome down.
// While the reply streams, the caret sits at the end of its last paragraph or heading (`trailer`).

/** The deepest container nesting a reply is drawn with (deeper is text). */
export const MARKDOWN_MAX_DEPTH = 32;

// One container opener at the start of a line: a quote marker, or a list marker followed by a space.
// Any indent before it: under a list item, a marker indented four or more columns still opens a nested container.
// An empty list item (its marker ends the line) opens one too, and so does a GFM footnote definition (its label
// may escape a bracket or backslash, as the parser reads it).
const CONTAINER_OPENER = /[ \t]*(?:>|\[\^(?:\\[\s\S]|[^\]\\]){1,999}\]:|[*+-](?=[ \t]|$)|\d{1,9}[.)](?=[ \t]|$))[ \t]?/y;

/**
 * How many columns of spaces and tabs a line's container prefix (its first `end` characters) holds, wherever they
 * sit in it: before the first marker or between markers (a tab stops at the next multiple of four).
 */
function prefixIndent(line: string, end: number): number {
  let column = 0;
  let indent = 0;
  for (let at = 0; at < end; at += 1) {
    const char = line[at];
    const width = char === '\t' ? 4 - (column % 4) : 1;
    if (char === ' ' || char === '\t') indent += width;
    column += width;
  }
  return indent;
}

// A fence: three or more backticks or tildes, indented up to three. Only one in the first column opens a code
// block known to be top-level (indented, it may be a list item's, which ends with the list); any closes it.
const FENCE = /^( {0,3})(`{3,}|~{3,})(.*)$/;

/**
 * Whether a line of the reply opens more containers than `MARKDOWN_MAX_DEPTH` (or is indented as deep). Lines
 * inside a top-level fenced code block are code, not containers, so they are skipped. (Only a fence the parser
 * agrees is one, in the first column, is skipped: a backtick fence's info has no backtick. A fence missed here,
 * inside a list say, only makes a reply plain text that could have been drawn; and a parse that overflows anyway
 * is caught.)
 */
export function tooDeep(text: string): boolean {
  let fence: { readonly char: string; readonly length: number } | null = null;
  // Inside an HTML block a fence is HTML, not code; once a line could start one, no fence is trusted after it.
  let fencesTrusted = true;
  // CommonMark's line endings: a lone carriage return ends a line too.
  for (const line of text.split(/\r\n?|\n/)) {
    const marks = FENCE.exec(line);
    if (fence !== null) {
      if (marks !== null && marks[2]![0] === fence.char && marks[2]!.length >= fence.length && /^[ \t]*$/.test(marks[3]!)) fence = null;
      continue;
    }
    if (/^ {0,3}</.test(line)) fencesTrusted = false;
    if (fencesTrusted && marks !== null && marks[1] === '' && !(marks[2]![0] === '`' && marks[3]!.includes('`'))) {
      fence = { char: marks[2]![0]!, length: marks[2]!.length };
      continue;
    }
    let depth = 0;
    let at = 0;
    for (;;) {
      CONTAINER_OPENER.lastIndex = at;
      const match = CONTAINER_OPENER.exec(line);
      if (match === null || match[0].length === 0) break;
      at += match[0].length;
      if (++depth > MARKDOWN_MAX_DEPTH) return true;
    }
    // Nested lists can also be opened by indentation, one level per two columns at least: markers behind that much
    // indentation (before or between them) are too deep. Indentation before anything else is not.
    if (depth > 0 && prefixIndent(line, at) > MARKDOWN_MAX_DEPTH * 4) return true;
  }
  return false;
}

/** The reply's text as a tree: CommonMark and GFM, no HTML string anywhere. */
export function parseMarkdown(text: string): Root {
  return fromMarkdown(text, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
}

// A control character, a space, a backslash or a bidi control anywhere in a written URL: the URL parser would
// drop or repair the first three silently, and the last would spoof the shown URL.
const UNSAFE_URL_CHARS = /[\u0000-\u0020\u007f-\u009f\\\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/;

/**
 * The normalised URL (`URL.href`: punycode host, percent-encoded path) when `url` is written as an absolute
 * `http:` or `https:` URL with a host and no unsafe character; else `null` (drawn as text).
 */
export function linkTarget(url: string): string | null {
  if (!/^https?:\/\/[^/]/i.test(url) || UNSAFE_URL_CHARS.test(url)) return null;
  try {
    const parsed = new URL(url);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.host !== '' ? parsed.href : null;
  } catch {
    return null;
  }
}

/** A left click (modified or not) or a middle click on a reply's link: main opens it in a new tab; the panel stays put. */
function openLink(event: MouseEvent<HTMLAnchorElement>, url: string): void {
  event.preventDefault();
  event.stopPropagation();
  void actions.openBackgroundTab(url);
}

function Link({ url, children, image = false }: { readonly url: string; readonly children: ReactNode; readonly image?: boolean }) {
  return (
    <a
      href={url}
      title={url}
      rel="noreferrer noopener"
      data-testid={image ? AGENT_CHAT_TEST_IDS.image : AGENT_CHAT_TEST_IDS.link}
      className="tw:text-primary tw:underline tw:underline-offset-2 tw:wrap-anywhere tw:hover:text-primary-hover tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-primary"
      onClick={(event) => openLink(event, url)}
      onAuxClick={(event) => {
        // Only the middle button opens: a right click (to inspect or copy the link) or a side button never does.
        if (event.button === 1) openLink(event, url);
      }}
    >
      {children}
    </a>
  );
}

interface Context {
  readonly source: string;
  readonly definitions: ReadonlyMap<string, Definition>;
  /** The node the trailer (the streaming caret) ends, if any. */
  readonly trailerAt: Nodes | null;
  readonly trailer: ReactNode;
}

/** Where a node is drawn: its nesting depth, whether its list is tight, whether a link already holds it. */
interface Place {
  readonly depth: number;
  readonly tight: boolean;
  readonly inLink: boolean;
}

const TOP: Place = { depth: 0, tight: false, inLink: false };

/** A node's own source, for what is drawn as text. */
function sourceOf(node: Nodes, context: Context): string {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start === undefined || end === undefined) return 'value' in node && typeof node.value === 'string' ? node.value : '';
  return context.source.slice(start, end);
}

function children(node: Parents, context: Context, place: Place, tight = false): ReactNode[] {
  const inner: Place = { ...place, depth: place.depth + 1, tight };
  const drawn = (node.children as RootContent[]).map((child, index) => draw(child, context, index, inner));
  return node === context.trailerAt ? [...drawn, context.trailer] : drawn;
}

const HEADING_TAGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const;
const HEADING = 'tw:mt-3 tw:mb-1 tw:text-sm tw:font-semibold tw:text-foreground tw:first:mt-0';

function draw(node: RootContent, context: Context, key: number, place: Place): ReactNode {
  // Deeper than the bound (only inline nesting can get here: the reply's containers were checked): its source.
  if (place.depth > MARKDOWN_MAX_DEPTH) return <span key={key}>{sourceOf(node, context)}</span>;
  const tight = place.tight;
  switch (node.type) {
    case 'text':
      return node.value;
    case 'paragraph':
      // A tight list's item holds its words without a paragraph's margins.
      return tight ? (
        <span key={key}>{children(node, context, place)}</span>
      ) : (
        <p key={key} className="tw:my-0 tw:not-last:mb-2">
          {children(node, context, place)}
        </p>
      );
    case 'heading': {
      const Tag = HEADING_TAGS[node.depth - 1] ?? 'h6';
      return (
        <Tag key={key} className={HEADING}>
          {children(node, context, place)}
        </Tag>
      );
    }
    case 'strong':
      return (
        <strong key={key} className="tw:font-semibold">
          {children(node, context, place)}
        </strong>
      );
    case 'emphasis':
      return <em key={key}>{children(node, context, place)}</em>;
    case 'delete':
      return <del key={key}>{children(node, context, place)}</del>;
    case 'inlineCode':
      return (
        <code key={key} className="tw:rounded-sm tw:bg-muted tw:px-1 tw:wrap-anywhere">
          {node.value}
        </code>
      );
    case 'code':
      return <CodeBlock key={key} className="tw:my-2" code={node.value} caption={node.lang ?? undefined} />;
    case 'break':
      return <br key={key} />;
    case 'thematicBreak':
      return <hr key={key} className="tw:my-3 tw:border-0 tw:border-t tw:border-border" />;
    case 'blockquote':
      return (
        <blockquote key={key} className="tw:my-2 tw:border-l-2 tw:border-border tw:py-0.5 tw:pl-3 tw:text-muted-foreground">
          {children(node, context, place)}
        </blockquote>
      );
    case 'list': {
      const items = children(node, context, place, node.spread !== true);
      return node.ordered === true ? (
        <ol key={key} start={node.start ?? undefined} className="tw:my-0 tw:not-last:mb-2 tw:list-decimal tw:pl-5">
          {items}
        </ol>
      ) : (
        <ul key={key} className="tw:my-0 tw:not-last:mb-2 tw:list-disc tw:pl-5">
          {items}
        </ul>
      );
    }
    case 'listItem':
      return (
        <li key={key} className="tw:my-0.5">
          {typeof node.checked === 'boolean' ? <input type="checkbox" className="tw:mr-1.5 tw:align-middle" checked={node.checked} disabled readOnly aria-label={node.checked ? 'Done' : 'Not done'} /> : null}
          {children(node, context, place, tight && node.spread !== true)}
        </li>
      );
    case 'table':
      return <MarkdownTable key={key} node={node} context={context} place={place} />;
    case 'link':
    case 'linkReference': {
      const definition = node.type === 'linkReference' ? context.definitions.get(node.identifier) : undefined;
      if (node.type === 'linkReference' && definition === undefined) return <span key={key}>{sourceOf(node, context)}</span>;
      const written = node.type === 'link' ? node.url : definition?.url;
      const url = written === undefined ? null : linkTarget(written);
      // Inside a link (its words hold another), or refused: the words, unlinked.
      const words = children(node, context, { ...place, inLink: true });
      return url === null || place.inLink ? <span key={key}>{words}</span> : <Link key={key} url={url}>{words}</Link>;
    }
    case 'image':
    case 'imageReference': {
      const target = node.type === 'image' ? node.url : context.definitions.get(node.identifier)?.url;
      const url = target === undefined ? null : linkTarget(target);
      const alt = node.alt ?? '';
      const label = alt === '' ? AGENT_MARKDOWN_IMAGE_LABEL : `${AGENT_MARKDOWN_IMAGE_LABEL}: ${alt}`;
      // Inside a link the image is its words (a link holds no link); elsewhere a link to it, never loaded.
      return url === null || place.inLink ? <span key={key}>{label}</span> : <Link key={key} url={url} image>{label}</Link>;
    }
    case 'html':
      return <span key={key}>{node.value}</span>;
    default:
      // Not on the list (a definition, a footnote, anything new): its own source, as text.
      return <span key={key}>{sourceOf(node, context)}</span>;
  }
}

function MarkdownTable({ node, context, place }: { readonly node: Table; readonly context: Context; readonly place: Place }) {
  const [head, ...body] = node.children;
  const cell = (row: Table['children'][number], header: boolean) =>
    row.children.map((item, index) => {
      const Tag = header ? 'th' : 'td';
      return (
        <Tag key={index} className="tw:border tw:border-border tw:px-2 tw:py-1 tw:text-start tw:align-top">
          {children(item, context, place)}
        </Tag>
      );
    });
  return (
    <div className="tw:my-2 tw:max-w-full tw:overflow-x-auto">
      <table className="tw:border-collapse tw:text-xs">
        {head !== undefined ? (
          <thead>
            <tr className="tw:bg-muted">{cell(head, true)}</tr>
          </thead>
        ) : null}
        <tbody>
          {body.map((row, index) => (
            <tr key={index}>{cell(row, false)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The definitions anywhere in the tree, by identifier (a reference link or image resolves through them). */
function definitionsOf(root: Root): Map<string, Definition> {
  const found = new Map<string, Definition>();
  // A stack, not recursion: the tree's depth is the reply's to choose.
  const stack: Nodes[] = [root];
  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    if (node.type === 'definition' && !found.has(node.identifier)) found.set(node.identifier, node);
    if ('children' in node) for (let index = node.children.length - 1; index >= 0; index -= 1) stack.push(node.children[index] as Nodes);
  }
  return found;
}

/** The last paragraph or heading the reply ends with (down its last children), where a trailer goes. */
function lastTextBlock(root: Root): Nodes | null {
  let node: Nodes | undefined = root.children.at(-1);
  // The root's children are drawn at depth 1, so a block found at step `depth` is drawn only below the bound.
  for (let depth = 0; node !== undefined && depth < MARKDOWN_MAX_DEPTH; depth += 1) {
    if (node.type === 'paragraph' || node.type === 'heading') return node;
    if (node.type !== 'list' && node.type !== 'listItem' && node.type !== 'blockquote') return null;
    node = node.children.at(-1);
  }
  return null;
}

/** The reply's tree, or `null` when it nests too deep or does not parse (it is then plain text). */
function treeOf(text: string): Root | null {
  if (tooDeep(text)) return null;
  try {
    return parseMarkdown(text);
  } catch {
    return null;
  }
}

const BOX = 'tw:min-w-0 tw:text-sm tw:text-foreground tw:wrap-anywhere';

/** The reply as plain text: what a reply too deep to draw, or one whose drawing failed, shows. */
function PlainReply({ text, trailer }: { readonly text: string; readonly trailer: ReactNode }) {
  return (
    <div className={BOX} data-testid={AGENT_CHAT_TEST_IDS.markdown} data-plain="true">
      <p className="tw:my-0 tw:whitespace-pre-wrap">
        {text}
        {trailer}
      </p>
    </div>
  );
}

function MarkdownTree({ text, trailer }: { readonly text: string; readonly trailer: ReactNode }) {
  const tree = useMemo(() => treeOf(text), [text]);
  const context = useMemo<Context | null>(() => {
    if (tree === null) return null;
    const trailerAt = trailer === null ? null : lastTextBlock(tree);
    return { source: text, definitions: definitionsOf(tree), trailerAt, trailer };
  }, [text, tree, trailer]);
  if (tree === null || context === null) return <PlainReply text={text} trailer={trailer} />;
  return (
    <div className={BOX} data-testid={AGENT_CHAT_TEST_IDS.markdown}>
      {children(tree, context, TOP)}
      {context.trailerAt === null ? trailer : null}
    </div>
  );
}

/** Catches a reply whose drawing throws: it shows as plain text until its text changes. */
type BoundaryState = { readonly failed: boolean; readonly text: string | null };

class MarkdownBoundary extends Component<{ readonly text: string; readonly trailer: ReactNode }, BoundaryState> {
  override state: BoundaryState = { failed: false, text: null };

  static getDerivedStateFromError(): BoundaryState {
    // Which text failed is filled in by componentDidCatch; until then (`null`), the one shown now.
    return { failed: true, text: null };
  }

  override componentDidCatch(): void {
    this.setState({ failed: true, text: this.props.text });
  }

  override render() {
    const { text, trailer } = this.props;
    const failed = this.state.failed && (this.state.text === null || this.state.text === text);
    return failed ? <PlainReply text={text} trailer={trailer} /> : <MarkdownTree text={text} trailer={trailer} />;
  }
}

/**
 * The reply's Markdown as React elements (parsed again only when the text changes). `trailer` (the streaming
 * caret) ends the reply's last paragraph or heading, or follows the reply when it ends otherwise.
 */
export const Markdown = memo(function Markdown({ text, trailer = null, onDrawn }: { readonly text: string; readonly trailer?: ReactNode; readonly onDrawn?: () => void }) {
  // Told after each commit of the reply (its first, when the chunk has just loaded, commits apart from the list).
  useLayoutEffect(() => onDrawn?.(), [text, onDrawn]);
  return <MarkdownBoundary text={text} trailer={trailer} />;
});

export default Markdown;
