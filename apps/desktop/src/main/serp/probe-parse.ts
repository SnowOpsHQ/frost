import { createHash } from 'node:crypto';
import { defaultTreeAdapter, Parser, type DefaultTreeAdapterMap, type TreeAdapter } from 'parse5';
import { parseLinkHeader } from '@app/seo-core';
import { SERVED_PARSE_LIMITS } from '@app/specs/seo-javascript.spec';
import { ROBOTS_META_NAMES, SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { RobotsFetchSchema } from '@app/specs/seo-snapshot.spec';
import { PROBE_AGENTS, PROBE_LIMITS, PROBE_TEXT_SIMILARITY, probeAgent } from '@app/specs/visibility-probes.spec';
import { ProbeJobSchema, ProbePageAnswerSchema, ProbeRobotsAnswerSchema, type ProbeJobResult, type ProbePageAnswer, type ProbePageJob, type ProbeUnread } from '@app/specs/visibility-probes.schema';
import { decodeServed, parseServedHtml } from '../seo/served-parse';
import { agentDirectives, canonicalsOf, robotsVerdict, xRobotsTags, type ProbeMeta } from './probe-compare';

// The SERP worker's probe jobs (spec `visibility-probes.spec.ts`, How a run goes and Reading an
// agent's answer; acceptance `visibility-probes.feature.md`, `probes-page-facts`). Runs only in the
// SERP worker (`serp-worker.ts`, `kind: 'probe'`), never on main's thread: every job is validated with
// `ProbeJobSchema` first and every answer with its schema before it leaves.
// - `robots`: an origin's robots.txt as main's cached fetcher answered it (checked as
//   `RobotsFetchSchema`), decided for one agent's token on the URL it ended on (`robotsVerdict`).
// - `page`: one agent's answer. Its headers are read for every answer (each `X-Robots-Tag` value on
//   its own, a `Link` canonical); a 2xx HTML body (`html`) is also parsed twice, each bounded by `SERVED_PARSE_LIMITS`:
//   by the served-HTML parse (`parseServedHtml`, so the title, canonical and word count are the
//   JavaScript panel's), and by a walk of this file's own over a `parse5` tree for the visible text
//   (hashed) and the `<meta name>` values of every probed agent (the served snapshot keeps only the
//   search engines'). The walk reads the text exactly as the served word count does: the body, the
//   same subtrees left out (`script`, `style`, `noscript`, `template`, `svg`, `math`, `iframe`,
//   `object`, `[hidden]`), the same node and character budgets; the text nodes are joined with
//   spaces, whitespace collapsed and trimmed, hashed with sha256 (identity) and signed with a MinHash
//   of its word shingles (`PROBE_TEXT_SIMILARITY`, similarity).

type Node = DefaultTreeAdapterMap['node'];
type Element = DefaultTreeAdapterMap['element'];
type ParentNode = DefaultTreeAdapterMap['parentNode'];
type ChildNode = DefaultTreeAdapterMap['childNode'];

const XHTML = 'http://www.w3.org/1999/xhtml';
const STOP = Symbol('probe-parse-cap');
/** The subtrees the served word count leaves out (`served-parse.ts`). */
const SKIP = ['script', 'style', 'noscript', 'template', 'svg', 'math', 'iframe', 'object'];
/** The meta names read by this walk: every probed agent's that the served snapshot does not keep. */
const EXTRA_META_NAMES: ReadonlySet<string> = new Set(PROBE_AGENTS.flatMap((agent) => agent.metaNames).filter((name) => !(ROBOTS_META_NAMES as readonly string[]).includes(name)));
/** `<meta>` tags kept per name (as the served snapshot's `maxRepeated`). */
const MAX_METAS = SNAPSHOT_LIMITS.maxRepeated * EXTRA_META_NAMES.size;

interface Budget {
  nodes: number;
  hit: boolean;
}

/** `defaultTreeAdapter`, counting the nodes it creates and how deep it attaches them; past either cap the parse stops (`STOP`). */
function boundedAdapter(budget: Budget): TreeAdapter<DefaultTreeAdapterMap> {
  const depth = new WeakMap<object, number>();
  const templateOf = new WeakMap<object, object>();
  const levelOf = (node: object): number => depth.get(node) ?? (templateOf.has(node) ? levelOf(templateOf.get(node)!) : 0);
  const count = (): void => {
    budget.nodes += 1;
    if (budget.nodes > SERVED_PARSE_LIMITS.maxNodes) {
      budget.hit = true;
      throw STOP;
    }
  };
  const attach = (parent: ParentNode, child: ChildNode): void => {
    const level = levelOf(parent) + 1;
    if (level > SERVED_PARSE_LIMITS.maxDepth) {
      budget.hit = true;
      throw STOP;
    }
    depth.set(child, level);
  };
  const endsWithText = (parent: ParentNode, before?: ChildNode): boolean => {
    const nodes = parent.childNodes;
    const prev = before === undefined ? nodes[nodes.length - 1] : nodes[nodes.indexOf(before) - 1];
    return prev !== undefined && defaultTreeAdapter.isTextNode(prev);
  };
  return {
    ...defaultTreeAdapter,
    createElement(tagName, namespaceURI, attrs) {
      count();
      return defaultTreeAdapter.createElement(tagName, namespaceURI, attrs.length > SERVED_PARSE_LIMITS.maxAttributes ? attrs.slice(0, SERVED_PARSE_LIMITS.maxAttributes) : attrs);
    },
    setTemplateContent(template, content) {
      templateOf.set(content, template);
      defaultTreeAdapter.setTemplateContent(template, content);
    },
    createCommentNode(data) {
      count();
      return defaultTreeAdapter.createCommentNode(data);
    },
    appendChild(parent, node) {
      attach(parent, node);
      defaultTreeAdapter.appendChild(parent, node);
    },
    insertBefore(parent, node, reference) {
      attach(parent, node);
      defaultTreeAdapter.insertBefore(parent, node, reference);
    },
    insertText(parent, text) {
      if (!endsWithText(parent)) count();
      defaultTreeAdapter.insertText(parent, text);
    },
    insertTextBefore(parent, text, reference) {
      if (!endsWithText(parent, reference)) count();
      defaultTreeAdapter.insertTextBefore(parent, text, reference);
    },
  };
}

/** Keeps at most `maxAttributes` attributes of a tag in the tokenizer (as the served parse does; parse5 internals, checked at runtime). */
function capAttributes(parser: Parser<DefaultTreeAdapterMap>): void {
  const tokenizer = parser.tokenizer as unknown as { currentToken: { readonly attrs?: readonly unknown[] } | null; _leaveAttrName(): void };
  const leave = tokenizer._leaveAttrName;
  if (typeof leave !== 'function') return;
  tokenizer._leaveAttrName = function (this: typeof tokenizer) {
    if ((this.currentToken?.attrs?.length ?? 0) >= SERVED_PARSE_LIMITS.maxAttributes) return;
    leave.call(this);
  };
}

const isElement = (node: Node): node is Element => 'tagName' in node;
const childrenOf = (node: Node): readonly ChildNode[] => ('childNodes' in node ? node.childNodes : []);
const attr = (el: Element, name: string): string | null => {
  for (const a of el.attrs) if (a.name === name && !a.namespace) return a.value;
  return null;
};
const childNamed = (node: Node | null, name: string): Element | null => (node ? (childrenOf(node).find((child): child is Element => isElement(child) && child.namespaceURI === XHTML && child.tagName === name) ?? null) : null);

function* walk(root: Node, skip?: (el: Element) => boolean): Generator<Node> {
  const stack: Node[] = [...childrenOf(root)].reverse();
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (isElement(node) && skip?.(node)) continue;
    yield node;
    const children = childrenOf(node);
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]!);
  }
}

/** The body's visible text (as the served word count reads it), whitespace collapsed, and the extra agents' meta tags (`metasCut`: there are more). */
export function readVisible(html: string): { text: string; truncated: boolean; partial: boolean; metas: ProbeMeta[]; metasCut: boolean } {
  const budget: Budget = { nodes: 0, hit: false };
  const adapter = boundedAdapter(budget);
  let document: Node | null = null;
  const parser = new Parser<DefaultTreeAdapterMap>({
    treeAdapter: {
      ...adapter,
      createDocument() {
        const created = adapter.createDocument();
        document = created;
        return created;
      },
    },
    scriptingEnabled: true,
  });
  capAttributes(parser);
  try {
    parser.tokenizer.write(html, true);
  } catch (error) {
    if (error !== STOP) throw error;
  }
  const root = document as Node | null;
  if (root === null) return { text: '', truncated: false, partial: budget.hit, metas: [], metasCut: false };
  const metas: ProbeMeta[] = [];
  let metasCut = false;
  for (const node of walk(root)) {
    if (!isElement(node) || node.namespaceURI !== XHTML || node.tagName !== 'meta') continue;
    const raw = attr(node, 'name');
    const name = raw === null ? '' : raw.toLowerCase();
    if (raw === null || !EXTRA_META_NAMES.has(name)) continue;
    if (metas.length >= MAX_METAS) {
      metasCut = true;
      break;
    }
    const content = attr(node, 'content') ?? '';
    const kept = SNAPSHOT_LIMITS.maxAttributeChars * 4;
    metas.push({ name, content: content.slice(0, kept).toLowerCase(), truncated: content.length > kept });
  }
  const body = childNamed(childNamed(root, 'html'), 'body');
  const L = SNAPSHOT_LIMITS;
  const parts: string[] = [];
  let truncated = false;
  if (body) {
    let textNodes = 0;
    let scanned = 0;
    let visited = 0;
    const skipped = (el: Element): boolean => SKIP.includes(el.tagName) || attr(el, 'hidden') !== null;
    for (const node of walk(body, skipped)) {
      visited += 1;
      if (textNodes >= L.maxTextNodes || scanned >= L.maxTextScanChars || visited > L.maxTextNodes * 4) {
        truncated = true;
        break;
      }
      if (node.nodeName !== '#text') continue;
      const value = (node as DefaultTreeAdapterMap['textNode']).value;
      textNodes += 1;
      const take = Math.min(value.length, L.maxTextScanChars - scanned);
      scanned += take;
      parts.push(value.slice(0, take));
    }
  }
  return { text: parts.join(' ').replace(/\s+/g, ' ').trim(), truncated, partial: budget.hit, metas, metasCut };
}

/** sha256 (hex) of `text` as UTF-8. */
export const textHash = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

// ---- MinHash ------------------------------------------------------------------------------------

/** murmur3's 32-bit finaliser. */
const fmix = (value: number): number => {
  let h = value >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85eb_ca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2_ae35);
  return (h ^ (h >>> 16)) >>> 0;
};
/** The signature's fixed seeds (a fixed sequence, so signatures compare across runs and versions). */
const SEEDS: readonly number[] = Array.from({ length: PROBE_TEXT_SIMILARITY.signatureSize }, (_, i) => fmix(Math.imul(i + 1, 0x9e37_79b9)));
/** Two FNV-1a hashes of `text` (different offsets), for `h1 + i·h2` per seed. */
const hashPair = (text: string): [number, number] => {
  let a = 0x811c_9dc5;
  let b = 0x01c9_3b5f;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x0100_0193);
    b = Math.imul(b ^ c, 0x0100_0193);
  }
  return [a >>> 0, fmix(b) | 1];
};
const SEGMENTER = typeof Intl === 'object' && typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;
/** `text`'s words, lowercased, as the word count segments them. */
function wordsOf(text: string): string[] {
  if (!SEGMENTER) return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) as string[];
  const words: string[] = [];
  for (const segment of SEGMENTER.segment(text.toLowerCase())) if (segment.isWordLike) words.push(segment.segment);
  return words;
}

/** The MinHash signature of `text`'s word shingles (`PROBE_TEXT_SIMILARITY`); `null` for a text without words. */
export function textSignature(text: string): number[] | null {
  const words = wordsOf(text);
  if (words.length === 0) return null;
  const size = PROBE_TEXT_SIMILARITY.shingleWords;
  const signature = new Array<number>(SEEDS.length).fill(0xffff_ffff);
  const count = Math.max(1, words.length - size + 1);
  for (let start = 0; start < count; start++) {
    const [h1, h2] = hashPair(words.slice(start, start + size).join(' '));
    for (let i = 0; i < SEEDS.length; i++) {
      const value = fmix((h1 + Math.imul(i, h2)) ^ SEEDS[i]!);
      if (value < signature[i]!) signature[i] = value;
    }
  }
  return signature;
}

/** Whether the fetcher cut this header (one exactly at the cap may have gone on). */
const headerCut = (value: string | null): boolean => value !== null && value.length >= PROBE_LIMITS.maxHeaderChars;

/** The canonical a `Link` header names (resolved against `url`), if any; `cut`: it may name one past what was read. */
function headerCanonical(link: string | null, url: string): { canonical: string | null; cut: boolean } {
  if (link === null) return { canonical: null, cut: false };
  const values = parseLinkHeader(link, SNAPSHOT_LIMITS.maxHreflang, headerCut(link));
  const value = values.find((candidate) => candidate.rel.includes('canonical'));
  if (!value) return { canonical: null, cut: headerCut(link) || values.length >= SNAPSHOT_LIMITS.maxHreflang };
  try {
    const href = new URL(value.target, url).href;
    return href.length <= SNAPSHOT_LIMITS.maxUrlChars ? { canonical: href, cut: false } : { canonical: null, cut: true };
  } catch {
    return { canonical: null, cut: false };
  }
}

/** One agent's answer read (`ProbePageAnswer`); `null` when its body could not be parsed. */
function readPage(job: ProbePageJob): ProbePageAnswer | null {
  const agent = probeAgent(job.agent);
  const tagsCut = headerCut(job.xRobotsTag);
  const tags = xRobotsTags(job.xRobotsTag, tagsCut);
  const fromHeader = headerCanonical(job.link, job.url);
  /** The directives' facts and the canonicals, with what of them was not read. */
  const facts = ({ unread = [], ...verdicts }: ReturnType<typeof agentDirectives>, canonicals: ReturnType<typeof canonicalsOf>, canonicalCut: boolean) => {
    const all: ProbeUnread = canonicals.canonical === null && canonicalCut ? [...unread, 'canonical'] : unread;
    return { ...verdicts, ...canonicals, ...(all.length > 0 ? { unread: all } : {}) };
  };
  if (!job.html) {
    // Not a page to parse: its headers still count (a PDF's `Link: rel=canonical`, its `X-Robots-Tag`).
    return { kind: 'page', ...facts(agentDirectives(agent, null, tags, tagsCut), canonicalsOf([], fromHeader.canonical), fromHeader.cut), title: null, wordCount: null, textHash: null, textSignature: null, textTruncated: false, partial: false };
  }
  const served = parseServedHtml({ url: job.url, contentType: job.contentType, body: job.body, truncated: job.bodyCut === true, scriptingEnabled: true });
  if (!served.ok) return null;
  const visible = readVisible(decodeServed(job.body, job.contentType, SERVED_PARSE_LIMITS.prescanBytes));
  const snapshot = served.snapshot;
  // The served snapshot's robots metas for the names it keeps, this walk's for the rest.
  const metas: ProbeMeta[] = [...snapshot.metaRobots.map((meta) => ({ name: meta.name, content: meta.content, truncated: meta.truncated })), ...visible.metas];
  const metasCut = (snapshot.metaRobotsTotal ?? 0) > snapshot.metaRobots.length || (visible.metasCut && agent.metaNames.some((name) => EXTRA_META_NAMES.has(name)));
  const html = snapshot.canonicals.map((link) => link.resolved ?? link.href).filter((href) => href !== '');
  const canonicalsCut = snapshot.canonicalTotal > snapshot.canonicals.length;
  const partial = snapshot.partial || visible.partial;
  // The hash and signature cover the text the word count read (`countWords` over the same walk and budgets).
  return {
    kind: 'page',
    ...facts(agentDirectives(agent, metas, tags, tagsCut || metasCut), canonicalsOf(html, fromHeader.canonical, canonicalsCut || partial || job.bodyCut === true), fromHeader.cut || canonicalsCut),
    title: snapshot.titles[0]?.text ?? null,
    wordCount: snapshot.wordCount,
    textHash: textHash(visible.text),
    textSignature: textSignature(visible.text),
    textTruncated: snapshot.textTruncated || visible.truncated,
    partial,
  };
}

/** Validates and runs one probe job (`ProbeJobSchema`). Never throws. */
export function runProbeJob(raw: unknown): ProbeJobResult {
  let job;
  try {
    const parsed = ProbeJobSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, reason: 'invalid-job' };
    job = parsed.data;
  } catch {
    return { ok: false, reason: 'invalid-job' };
  }
  try {
    if (job.kind === 'robots') {
      const fetched = RobotsFetchSchema.safeParse(job.robots);
      const answer = ProbeRobotsAnswerSchema.safeParse(robotsVerdict(fetched.success ? fetched.data : null, job.agent, job.url));
      return answer.success ? { ok: true, answer: answer.data } : { ok: false, reason: 'parse-failed' };
    }
    const read = readPage(job);
    if (read === null) return { ok: false, reason: 'parse-failed' };
    const answer = ProbePageAnswerSchema.safeParse(read);
    return answer.success ? { ok: true, answer: answer.data } : { ok: false, reason: 'parse-failed' };
  } catch {
    return { ok: false, reason: 'parse-failed' };
  }
}
