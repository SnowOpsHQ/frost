import { useMemo, type MouseEvent, type ReactNode } from 'react';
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
// block. Only the user's own message box and the session bound the reply's length.

/** The reply's text as a tree: CommonMark and GFM, no HTML string anywhere. */
export function parseMarkdown(text: string): Root {
  return fromMarkdown(text, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
}

/** `url` when it is an absolute `http:` or `https:` URL, else `null` (drawn as text). */
export function linkTarget(url: string): string | null {
  if (!/^https?:\/\//i.test(url)) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

/** Any click on a reply's link (left, middle, modified): main opens it in a new tab; the panel stays put. */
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
      onAuxClick={(event) => openLink(event, url)}
    >
      {children}
    </a>
  );
}

interface Context {
  readonly source: string;
  readonly definitions: ReadonlyMap<string, Definition>;
}

/** A node's own source, for what is drawn as text. */
function sourceOf(node: Nodes, context: Context): string {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start === undefined || end === undefined) return 'value' in node && typeof node.value === 'string' ? node.value : '';
  return context.source.slice(start, end);
}

/** Every text inside a node (an image's alt, a refused link's words). */
function textOf(node: Nodes): string {
  if ('value' in node && typeof node.value === 'string') return node.value;
  if (node.type === 'image' || node.type === 'imageReference') return node.alt ?? '';
  if ('children' in node) return (node.children as Nodes[]).map(textOf).join('');
  return '';
}

function children(node: Parents, context: Context, tight = false): ReactNode[] {
  return (node.children as RootContent[]).map((child, index) => draw(child, context, index, tight));
}

const HEADING_TAGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const;
const HEADING = 'tw:mt-3 tw:mb-1 tw:text-sm tw:font-semibold tw:text-foreground tw:first:mt-0';

function draw(node: RootContent, context: Context, key: number, tight = false): ReactNode {
  switch (node.type) {
    case 'text':
      return node.value;
    case 'paragraph':
      // A tight list's item holds its words without a paragraph's margins.
      return tight ? (
        <span key={key}>{children(node, context)}</span>
      ) : (
        <p key={key} className="tw:my-0 tw:not-last:mb-2">
          {children(node, context)}
        </p>
      );
    case 'heading': {
      const Tag = HEADING_TAGS[node.depth - 1] ?? 'h6';
      return (
        <Tag key={key} className={HEADING}>
          {children(node, context)}
        </Tag>
      );
    }
    case 'strong':
      return (
        <strong key={key} className="tw:font-semibold">
          {children(node, context)}
        </strong>
      );
    case 'emphasis':
      return <em key={key}>{children(node, context)}</em>;
    case 'delete':
      return <del key={key}>{children(node, context)}</del>;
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
          {children(node, context)}
        </blockquote>
      );
    case 'list': {
      const items = children(node, context, node.spread !== true);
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
          {children(node, context, tight && node.spread !== true)}
        </li>
      );
    case 'table':
      return <MarkdownTable key={key} node={node} context={context} />;
    case 'link': {
      const url = linkTarget(node.url);
      return url === null ? <span key={key}>{children(node, context)}</span> : <Link key={key} url={url}>{children(node, context)}</Link>;
    }
    case 'linkReference': {
      const definition = context.definitions.get(node.identifier);
      const url = definition === undefined ? null : linkTarget(definition.url);
      if (url === null) return <span key={key}>{definition === undefined ? sourceOf(node, context) : children(node, context)}</span>;
      return <Link key={key} url={url}>{children(node, context)}</Link>;
    }
    case 'image':
    case 'imageReference': {
      const target = node.type === 'image' ? node.url : context.definitions.get(node.identifier)?.url;
      const url = target === undefined ? null : linkTarget(target);
      const alt = textOf(node);
      const label = alt === '' ? AGENT_MARKDOWN_IMAGE_LABEL : `${AGENT_MARKDOWN_IMAGE_LABEL}: ${alt}`;
      return url === null ? <span key={key}>{label}</span> : <Link key={key} url={url} image>{label}</Link>;
    }
    case 'html':
      return <span key={key}>{node.value}</span>;
    default:
      // Not on the list (a definition, a footnote, anything new): its own source, as text.
      return <span key={key}>{sourceOf(node, context)}</span>;
  }
}

function MarkdownTable({ node, context }: { readonly node: Table; readonly context: Context }) {
  const [head, ...body] = node.children;
  const cell = (row: Table['children'][number], header: boolean) =>
    row.children.map((item, index) => {
      const Tag = header ? 'th' : 'td';
      return (
        <Tag key={index} className="tw:border tw:border-border tw:px-2 tw:py-1 tw:text-start tw:align-top">
          {children(item, context)}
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
  const walk = (node: Nodes) => {
    if (node.type === 'definition' && !found.has(node.identifier)) found.set(node.identifier, node);
    if ('children' in node) for (const child of node.children as Nodes[]) walk(child);
  };
  walk(root);
  return found;
}

/** The reply's Markdown as React elements (parsed again only when the text changes). */
export function Markdown({ text }: { readonly text: string }) {
  const tree = useMemo(() => parseMarkdown(text), [text]);
  const context = useMemo<Context>(() => ({ source: text, definitions: definitionsOf(tree) }), [text, tree]);
  return (
    <div className="tw:min-w-0 tw:text-sm tw:text-foreground tw:wrap-anywhere" data-testid={AGENT_CHAT_TEST_IDS.markdown}>
      {children(tree, context)}
    </div>
  );
}
