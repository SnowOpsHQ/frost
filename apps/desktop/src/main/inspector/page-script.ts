import { REGION_EXTRACT_LIMITS } from '@app/specs/changes.spec';
import { INSPECTOR_LIMITS, INSPECTOR_LINK_RELS, INSPECTOR_SEARCH_LIMITS, INSPECTOR_SOURCE_MAX_CHARS, INSPECTOR_WORLD_ID, type InspectorLimits, type InspectorSearchMode, type NodePath } from '@app/specs/inspector.spec';

// The inspector's page scripts (Phase 6 Task 8; spec `inspector.spec.ts`; acceptance
// `inspector.feature.md`, Page scripts). `inspectPage` is one self-contained function: it is
// serialised with its request and limits into a script and run in the tab's isolated world
// `INSPECTOR_WORLD_ID` (`executeJavaScriptInIsolatedWorld`), so nothing the page defines reaches it,
// and it keeps its state (the document's token, the outline overlay, a pick under way) on that
// world's own global, which page scripts cannot reach.
//
// - `token`: the document's token (made once per document: a new document has a new world).
// - `children`: the node at a path and a capped page of its element children, each with its SEO facts
//   (attributes, and the links inside a landmark, counted within `maxLinkScan` nodes per answer).
// - `node`: a node's details: tag, capped attributes, box, a few computed styles, its landmark region
//   (the rules of `changes/regions.ts`, inlined: a function cannot be shared across serialisation;
//   a test checks the two agree) and its SEO facts, with its row as `children` lists it, read with them.
// - `pick`: a transparent cover in the overlay takes the pointer (so no element or frame under it
//   gets an event), the element under the pointer is found by hit-testing (`elementsFromPoint`,
//   the host left out) for the hover outline, and a trusted click picks it; Esc, the timeout, the
//   page moving on or the overlay's host being removed end it with nothing (`null`). The selection
//   outline stays afterwards.
// - `children` / `node` / `highlight` name a node by path and expected tag: within one document a path
//   can come to name another element, and then it is `not-found`.
// - `highlight` / `clear` / `cancelPick`: a tree row's outline, everything off, the pick ended.
// - `search` (Phase 11 Task 5): elements by their own text (case-insensitive, whitespace collapsed) or
//   a CSS selector (`querySelectorAll`; one it throws on is `invalid-selector`), in document order, at
//   most `maxResults`, looking at no more than `maxNodesVisited` nodes; the query is request data.
// - `source` (Phase 11 Task 5): the doctype, a line break and `<html>`'s `outerHTML`, cut at
//   `maxSourceChars`. While the overlay's host is in the page, `<html>` is serialised child by child
//   with the host left out, its start tag written from its attributes (HTML attribute escaping): the
//   host is never moved or hidden, and nothing is cloned (cloning a customised built-in would run the
//   page's constructor).
//
// Read-only: no page element's attributes, styles or text are ever written. The outlines are drawn
// with the Phase 2 highlight's technique (`seo/highlight.ts`): one host element of the inspector's own
// appended to `<html>`, a **closed** shadow root, inline styles through the CSSOM only
// (`style.setProperty`), removed as soon as nothing is outlined; a host the page appends again is
// inert (empty and hidden, no listener left). Every answer is page data to main: `service.ts`
// validates it with `inspector.schema.ts` before it is used.

/** The part of a WebContents a script runs in. */
export interface InspectorScriptTarget {
  executeJavaScriptInIsolatedWorld(worldId: number, scripts: { code: string }[]): Promise<unknown>;
}

// The parts of the DOM the script uses (structural, so main needs no DOM lib).
interface PageList<T> {
  readonly length: number;
  readonly [index: number]: T;
}
interface PageNode {
  readonly nodeType: number;
  readonly nextSibling: PageNode | null;
  /** A text or comment node's data (`null` for an element). */
  readonly nodeValue?: string | null;
}
interface PageText extends PageNode {
  readonly length: number;
  substringData(offset: number, count: number): string;
}
interface PageStyle {
  setProperty(name: string, value: string, priority?: string): void;
}
interface PageRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
type Listener = (event: PageEvent) => void;
interface PageEvent {
  readonly isTrusted: boolean;
  readonly key?: string;
  readonly target?: unknown;
  readonly clientX?: number;
  readonly clientY?: number;
  preventDefault(): void;
  stopPropagation(): void;
  stopImmediatePropagation?(): void;
}
interface PageElement extends PageNode {
  readonly localName: string;
  readonly parentElement: PageElement | null;
  readonly previousElementSibling: PageElement | null;
  readonly children: PageList<PageElement>;
  readonly childElementCount: number;
  readonly firstChild: PageNode | null;
  readonly attributes: PageList<{ readonly name: string; readonly value: string }>;
  readonly classList?: { readonly length: number; item(index: number): string | null };
  readonly shadowRoot?: unknown;
  readonly isConnected?: boolean;
  readonly outerHTML?: string;
  readonly childNodes?: PageList<PageNode>;
  readonly style: PageStyle;
  textContent: string | null;
  getAttribute(name: string): string | null;
  getBoundingClientRect(): PageRect;
  attachShadow(init: { mode: 'closed' }): { append(...nodes: PageElement[]): void };
  append(...nodes: PageElement[]): void;
  appendChild(node: PageElement): unknown;
  remove(): void;
  // `img`'s
  readonly currentSrc?: string;
  readonly naturalWidth?: number;
  readonly naturalHeight?: number;
}
interface PageView {
  readonly scrollX: number;
  readonly scrollY: number;
  getComputedStyle?(el: PageElement): { getPropertyValue(name: string): string };
  requestAnimationFrame?(callback: () => void): number;
  readonly MutationObserver?: new (callback: () => void) => { observe(target: unknown, options: { childList: boolean }): void; disconnect(): void };
  addEventListener(type: string, listener: Listener, options?: boolean | { capture?: boolean; passive?: boolean }): void;
  removeEventListener(type: string, listener: Listener, options?: boolean | { capture?: boolean }): void;
}
/** The parts of `document` the script uses. */
export interface InspectorDocument {
  readonly baseURI: string;
  readonly doctype?: { readonly name: string; readonly publicId: string; readonly systemId: string } | null;
  readonly documentElement: PageElement | null;
  readonly defaultView: PageView | null;
  createElement(name: string): PageElement;
  querySelectorAll(selectors: string): PageList<PageElement>;
  /** Hit-testing (Chromium has it; a test DOM may not: then the event's own target is used). */
  elementsFromPoint?(x: number, y: number): PageList<PageElement>;
}

/**
 * One call into the page (`op`), with its arguments. `token` `null`: whichever document is shown;
 * `tag`: the tag the caller expects at `path` (another element there is `not-found`; `null`: any).
 */
export type InspectorRequest =
  | { readonly op: 'token' }
  | { readonly op: 'children'; readonly path: NodePath; readonly tag: string | null; readonly token: string | null; readonly offset: number }
  | { readonly op: 'node'; readonly path: NodePath; readonly tag: string; readonly token: string }
  | { readonly op: 'pick'; readonly token: string | null }
  | { readonly op: 'highlight'; readonly node: { readonly path: NodePath; readonly tag: string } | null; readonly token: string }
  | { readonly op: 'clear' }
  | { readonly op: 'cancelPick' }
  | { readonly op: 'search'; readonly token: string | null; readonly mode: InspectorSearchMode; readonly query: string }
  | { readonly op: 'source'; readonly token: string | null };

/**
 * The limits the script takes: the spec's, the search's (`INSPECTOR_SEARCH_LIMITS`), the source's cap
 * (`INSPECTOR_SOURCE_MAX_CHARS`), plus the landmark scan's cap (`REGION_EXTRACT_LIMITS.maxMainScan`).
 */
export type InspectorScriptLimits = InspectorLimits & { readonly maxMainScan: number; readonly maxResults: number; readonly maxNodesVisited: number; readonly maxAround: number; readonly maxSourceChars: number; readonly linkRels: readonly string[] };

export const INSPECTOR_SCRIPT_LIMITS: InspectorScriptLimits = {
  ...INSPECTOR_LIMITS,
  maxMainScan: REGION_EXTRACT_LIMITS.maxMainScan,
  maxResults: INSPECTOR_SEARCH_LIMITS.maxResults,
  maxNodesVisited: INSPECTOR_SEARCH_LIMITS.maxNodesVisited,
  maxAround: INSPECTOR_SEARCH_LIMITS.maxAround,
  maxSourceChars: INSPECTOR_SOURCE_MAX_CHARS,
  linkRels: INSPECTOR_LINK_RELS,
};

/** The isolated world's global property holding the inspector's state. */
export const INSPECTOR_STATE_KEY = '__frostInspector';

/** The state the script keeps on its world's global (`store[key]`); tests read it to reach inside the closed root. */
export interface InspectorState {
  readonly token: string;
  /** The overlay's host and its two outlines, while anything is outlined. */
  overlay: { readonly host: PageElement; readonly hover: PageElement; readonly selected: PageElement; readonly catcher: PageElement; redraw(): void; drop(): void } | null;
  /** Ends the pick under way with nothing picked. */
  pick: { cancel(): void } | null;
  /** The element the hover outline follows (the pointer while picking, or a tree row's node). */
  hover: PageElement | null;
  /** The element the selection outline follows (the last one picked). */
  selected: PageElement | null;
}

/**
 * Runs one inspector request on `document` (self-contained: it must not reference anything outside
 * this function; `store` is the isolated world's global, `key` its state's property). Answers plain
 * data, or a promise of it for `pick`; `{ status: 'stale' }` when `request.token` is not the
 * document's, `{ status: 'not-found' }` when no element is at the path.
 */
export function inspectPage(document: InspectorDocument, store: Record<string, unknown>, key: string, request: InspectorRequest, L: InspectorScriptLimits): unknown {
  const ELEMENT_NODE = 1;
  const TEXT_NODE = 3;
  const view = document.defaultView;
  // ---- State and token ----
  let state = store[key] as InspectorState | undefined;
  if (!state || typeof state.token !== 'string') {
    const bytes = new Uint8Array(16);
    const random = (globalThis as { crypto?: { getRandomValues?(array: Uint8Array): Uint8Array } }).crypto;
    if (random && typeof random.getRandomValues === 'function') random.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    let token = '';
    for (const byte of bytes) token += byte.toString(16).padStart(2, '0');
    state = { token, overlay: null, pick: null, hover: null, selected: null };
    store[key] = state;
  }
  const S = state;
  if (request.op === 'token') return { docToken: S.token };
  if ('token' in request && request.token !== null && request.token !== S.token) return request.op === 'pick' ? Promise.resolve({ status: 'stale' }) : { status: 'stale' };

  // ---- Text helpers ----
  /** `s` cut to at most `max` UTF-16 code units, never splitting a surrogate pair. */
  const cut = (s: string, max: number): string => {
    if (s.length <= max) return s;
    let end = max;
    const code = s.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) end -= 1;
    return s.slice(0, end);
  };
  // An attribute's value is the page's, and as long as the page likes: whatever looks through one takes it from
  // this answer's characters. A short value is always read.
  const SHORT = 256;
  let charsLeft = L.maxFactChars;
  /** Whether the answer may look through `n` more characters (and takes them). */
  const afford = (n: number): boolean => {
    if (n <= SHORT) return true;
    if (n > charsLeft) return false;
    charsLeft -= n;
    return true;
  };
  /** `s` from its first character that is not whitespace (`''`: it has none; `null`: not known, the answer's characters ran out). */
  const lead = (s: string): string | null => {
    const room = Math.max(SHORT, charsLeft);
    const at = (s.length > room ? s.slice(0, room) : s).search(/\S/);
    const looked = at < 0 ? Math.min(s.length, room) : at;
    if (looked > SHORT) charsLeft = Math.max(0, charsLeft - looked);
    return at >= 0 ? s.slice(at) : s.length > room ? null : '';
  };
  const LONE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
  const clean = (s: string): string => s.replace(LONE, '�');
  /** `s` from its first character that is not whitespace (`''`: it has none), so that what is cut from it is never only the space before it. */
  const fromText = (s: string): string => {
    const at = s.search(/\S/);
    return at < 0 ? '' : at === 0 ? s : s.slice(at);
  };
  /** Whitespace runs collapsed to one space, trimmed, cut (`''` only of a text with nothing in it). `s` starts with its text: only what is kept is looked at. */
  const squash = (s: string, max: number): string => cut(clean(cut(s, max * 4)).replace(/\s+/g, ' ').trim(), max);
  const attr = (el: PageElement, name: string): string | null => {
    const value = el.getAttribute(name);
    return value === null ? null : String(value);
  };
  /** `raw` resolved against the document's base URL (`''` stays `''`: a missing URL is not the page's own). */
  const resolveUrl = (raw: string): string => {
    const written = lead(raw);
    if (written === null) return '…';
    const address = cut(written, L.maxUrlChars * 2).trim();
    if (address === '') return '';
    try {
      return cut(new URL(address, document.baseURI).href, L.maxUrlChars);
    } catch {
      return cut(address, L.maxUrlChars);
    }
  };

  // ---- Paths (our own host is never a child) ----
  const ownHost = (): PageElement | null => (S.overlay ? S.overlay.host : null);
  const isElement = (value: unknown): value is PageElement => typeof value === 'object' && value !== null && (value as PageNode).nodeType === ELEMENT_NODE;
  /** `el`'s `i`-th element child, our host left out. */
  const childAt = (el: PageElement, i: number): PageElement | null => {
    const host = ownHost();
    const kids = el.children;
    if (!host || host.parentElement !== el) return kids[i] ?? null;
    for (let j = 0, k = 0; j < kids.length; j++) {
      const kid = kids[j]!;
      if (kid === host) continue;
      if (k === i) return kid;
      k += 1;
    }
    return null;
  };
  const childCount = (el: PageElement): number => {
    const host = ownHost();
    return el.childElementCount - (host && host.parentElement === el ? 1 : 0);
  };
  const resolve = (path: NodePath): PageElement | null => {
    let el = document.documentElement;
    if (path.length > L.maxPathDepth) return null;
    for (const i of path) {
      if (!el) return null;
      el = childAt(el, i);
    }
    return el;
  };
  /** The element at `path` if its tag is `tag` (`null`: any), else `null`: within one document a path can come to name another element. */
  const resolveTagged = (path: NodePath, tag: string | null): PageElement | null => {
    const el = resolve(path);
    return el && (tag === null || tagOf(el) === tag) ? el : null;
  };
  /** The path of `target` (or of its ancestor at `maxPathDepth`), `null` if it is not under `<html>` or is our host. */
  const pathOf = (target: PageElement): NodePath | null => {
    const root = document.documentElement;
    const host = ownHost();
    const chain: PageElement[] = [];
    let el: PageElement | null = target;
    while (el !== null && el !== root) {
      if (el === host) return null;
      chain.push(el);
      el = el.parentElement;
    }
    if (el === null) return null;
    chain.reverse();
    const path: NodePath = [];
    for (const step of chain.slice(0, L.maxPathDepth)) {
      let i = 0;
      for (let sibling = step.previousElementSibling; sibling !== null; sibling = sibling.previousElementSibling) if (sibling !== host) i += 1;
      path.push(i);
    }
    return path;
  };

  // ---- Rows ----
  const tagOf = (el: PageElement): string => cut(cut(String(el.localName), L.maxNameChars).toLowerCase(), L.maxNameChars) || '?';
  /** A name (an `id`, a class) cut before it is cleaned: only what is kept is looked at. */
  const nameOf = (s: string): string => clean(cut(s, L.maxNameChars));
  const idOf = (el: PageElement): string => nameOf(attr(el, 'id') ?? '');
  /** `el`'s own text (its child text nodes, at most 256 looked at), collapsed and cut. */
  const ownText = (el: PageElement): string => {
    let text = '';
    let seen = 0;
    const budget = L.maxTextPreviewChars * 4;
    /** Pieces of `budget` characters still read for one that is not blank. */
    let blank = 64;
    for (let node = el.firstChild; node !== null && seen < 256 && text.length < budget; node = node.nextSibling, seen++) {
      if (node.nodeType !== TEXT_NODE) continue;
      const data = node as PageText;
      let at = 0;
      let piece = fromText(data.substringData(0, budget));
      while (text === '' && piece === '' && at + budget < data.length && --blank > 0) piece = fromText(data.substringData((at += budget), budget));
      if (piece !== '' || text !== '') text += `${cut(piece, budget - text.length)} `;
    }
    return squash(fromText(text), L.maxTextPreviewChars);
  };
  /** Whether `el`, a link, has an address (an SVG's may be in `xlink:href`). */
  const hasAddress = (el: PageElement): boolean => attr(el, 'href') !== null || attr(el, 'xlink:href') !== null;
  const isLink = (el: PageElement): boolean => el.localName === 'a' || el.localName === 'area';
  /** The nodes this answer may still look at to count links. */
  let linkScan = L.maxLinkScan;
  const isLandmark = (tag: string): boolean => tag === 'header' || tag === 'nav' || tag === 'aside' || tag === 'footer';
  /** The links with an address inside `top`, and a number made of where they are (their places among its elements); `null` once `linkScan` runs out: never a part of the count. */
  const linksIn = (top: PageElement): { links: number; linksAt: number } | null => {
    const stack: PageElement[] = [top];
    let links = 0;
    let linksAt = 0;
    let place = 0;
    while (stack.length > 0) {
      for (let node = stack.pop()!.firstChild; node !== null; node = node.nextSibling) {
        if (--linkScan < 0) return null;
        if (node.nodeType !== ELEMENT_NODE) continue;
        const el = node as PageElement;
        place += 1;
        if (isLink(el) && hasAddress(el)) {
          links += 1;
          linksAt = Math.imul(linksAt ^ place, 0x0100_0193) >>> 0;
        }
        stack.push(el);
      }
    }
    return { links, linksAt };
  };
  /** The file name an image's address ends in (`''`: none, a `data:` URL, or an address too long to look through). */
  const fileName = (el: PageElement): string => {
    const address = lead(String(el.currentSrc || (attr(el, 'src') ?? '')));
    if (address === null || /^data:/i.test(address) || !afford(address.length)) return '';
    const end = address.search(/[?#]/);
    const path = end < 0 ? address : address.slice(0, end);
    const file = cut(path.slice(path.lastIndexOf('/') + 1), L.maxUrlChars);
    let name = file;
    try {
      name = decodeURIComponent(file);
    } catch {
      // Not a name that decodes: shown as written.
    }
    return squash(fromText(name), L.maxNameChars);
  };
  /** The words of `linkRels` in the space-separated list `s`, wherever in it: read whole, in one pass, never from a cut copy. */
  const relsIn = (s: string): string[] => {
    const found = new Set<string>();
    for (const [, word] of s.matchAll(new RegExp(`(?:^|[\\t\\n\\f\\r ])(${L.linkRels.join('|')})(?![^\\t\\n\\f\\r ])`, 'gi'))) found.add(word!.toLowerCase());
    return L.linkRels.filter((name) => found.has(name));
  };
  /** What a row says for search: its own attributes, and a landmark's links. */
  const rowFacts = (el: PageElement) => {
    const tag = tagOf(el);
    const unread: string[] = [];
    /** `value`'s text (`null`: no such attribute), or `''` and its name among the `unread`. */
    const read = (name: string, value: string | null, max: number): string | null => {
      if (value === null) return null;
      const text = lead(value);
      if (text === null) unread.push(name);
      return text === null ? '' : squash(text, max);
    };
    let rel: string[] = [];
    if (isLink(el)) {
      const list = attr(el, 'rel') ?? '';
      if (afford(list.length)) rel = relsIn(list);
      else unread.push('rel');
    }
    const facts = {
      headingLevel: /^h[1-6]$/.test(tag) ? Number(tag.slice(1)) : null,
      link: isLink(el) ? { address: hasAddress(el), rel } : null,
      image: tag === 'img' ? { alt: read('alt', attr(el, 'alt'), L.maxTextPreviewChars), file: fileName(el) } : null,
      lang: read('lang', attr(el, 'lang'), L.maxNameChars),
      ...((isLandmark(tag) ? linksIn(el) : null) ?? { links: null }),
    };
    return unread.length === 0 ? facts : { ...facts, unread };
  };
  const row = (el: PageElement, index: number) => {
    const classes: string[] = [];
    const list = el.classList;
    if (list) {
      for (let i = 0; i < list.length && classes.length < L.maxClassNames; i++) {
        const name = nameOf(String(list.item(i) ?? ''));
        if (name !== '') classes.push(name);
      }
    }
    return {
      index,
      tag: tagOf(el),
      id: idOf(el),
      classes,
      childElementCount: childCount(el),
      textPreview: ownText(el),
      shadow: el.shadowRoot !== null && el.shadowRoot !== undefined,
      seo: rowFacts(el),
    };
  };

  /** `els` (the innermost first) as rows, each with its path: what is around what an answer is of, with a budget of its own. */
  const aroundRows = (els: readonly { readonly el: PageElement; readonly path: NodePath }[]) => {
    linkScan = L.maxLinkScan;
    charsLeft = L.maxFactChars;
    return els.map(({ el, path }) => ({ path, node: row(el, path[path.length - 1] ?? 0) }));
  };
  /** The elements `el`, at `path`, is in, up to `<html>`: the innermost first. */
  const parentsOf = (el: PageElement, path: NodePath): { el: PageElement; path: NodePath }[] => {
    const parents: { el: PageElement; path: NodePath }[] = [];
    for (let at = el.parentElement, depth = path.length - 1; at !== null && depth >= 0; at = at.parentElement, depth--) parents.push({ el: at, path: path.slice(0, depth) });
    return parents;
  };

  // ---- Regions: the rules of `changes/regions.ts` (`changes-diff.feature.md`, Regions) ----
  const SECTIONING = ['article', 'aside', 'main', 'nav', 'section'];
  const SECTIONING_ROLES = ['article', 'complementary', 'main', 'navigation', 'region'];
  const roles = new Map<PageElement, string | null>();
  /** The first word of its `role` (cut far past the longest that is a landmark's; `null`: not read), looked for once an answer. */
  const roleOf = (el: PageElement): string | null => {
    let role = roles.get(el);
    if (role === undefined) {
      const written = lead(attr(el, 'role') ?? '');
      role = written === null ? null : cut(written, L.maxNameChars).toLowerCase().split(/\s+/)[0]!;
      roles.set(el, role);
    }
    return role;
  };
  /** `undefined`: not known, a role that decides it was not read. */
  const landmarkOf = (el: PageElement, sectioned: boolean | undefined): string | null | undefined => {
    const role = roleOf(el);
    if (role === null) return undefined;
    if (role !== '') return role === 'main' ? 'main' : role === 'navigation' ? 'nav' : role === 'complementary' ? 'aside' : role === 'banner' ? 'header' : role === 'contentinfo' ? 'footer' : null;
    const tag = el.localName;
    if (tag === 'main' || tag === 'nav' || tag === 'aside') return tag;
    if ((tag === 'header' || tag === 'footer') && sectioned !== true) return sectioned === false ? tag : undefined;
    return null;
  };
  /** Whether what is in `el` is in sectioning content (`outer`: whether `el` is). */
  const sectionedBy = (el: PageElement, outer: boolean | undefined): boolean | undefined => {
    if (outer === true || SECTIONING.includes(el.localName)) return true;
    const role = roleOf(el);
    return role === null ? undefined : SECTIONING_ROLES.includes(role) || outer;
  };
  /** `null`: not known. */
  const regionOf = (target: PageElement): string | null => {
    const chain: PageElement[] = [];
    for (let el: PageElement | null = target; el !== null; el = el.parentElement) chain.push(el);
    // `<head>` and what is in it: not in the page body, so in no landmark.
    if (chain.some((el) => el.localName === 'head' && el.parentElement === document.documentElement)) return 'head';
    let region: string | null | undefined = null;
    let sectioned: boolean | undefined = false;
    for (let i = chain.length - 1; i >= 0; i--) {
      const el = chain[i]!;
      const landmark = landmarkOf(el, sectioned);
      if (landmark !== null) region = landmark;
      sectioned = sectionedBy(el, sectioned);
    }
    if (region !== null) return region ?? null;
    let hasMain: boolean | undefined = false;
    for (const selector of ['main', '[role~="main" i]']) {
      const mains = document.querySelectorAll(selector);
      for (let i = 0, n = Math.min(mains.length, L.maxMainScan); i < n && !hasMain; i++) {
        const el = mains[i];
        const landmark = el ? landmarkOf(el, false) : null;
        if (landmark === 'main') hasMain = true;
        else if (landmark === undefined) hasMain = undefined;
      }
      if (!hasMain && mains.length > L.maxMainScan) hasMain = undefined;
    }
    return hasMain === undefined ? null : hasMain ? 'other' : 'main';
  };

  // ---- Details ----
  const finite = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) ? Math.max(-1e9, Math.min(1e9, n)) : 0);
  const details = (el: PageElement) => {
    const attributes: { name: string; value: string; truncated: boolean }[] = [];
    const all = el.attributes;
    for (let i = 0; i < all.length && attributes.length < L.maxAttributes; i++) {
      const a = all[i]!;
      const value = String(a.value);
      attributes.push({ name: clean(cut(String(a.name), L.maxAttributeNameChars)) || '?', value: clean(cut(value, L.maxAttributeValueChars)), truncated: value.length > L.maxAttributeValueChars });
    }
    const rect = el.getBoundingClientRect();
    const box = { x: finite(rect.x), y: finite(rect.y), width: Math.max(0, finite(rect.width)), height: Math.max(0, finite(rect.height)) };
    const computed = view && typeof view.getComputedStyle === 'function' ? view.getComputedStyle(el) : null;
    const styles = L.computedStyleProps.map((name) => ({ name, value: cut(clean(computed ? String(computed.getPropertyValue(name)) : ''), L.maxValueChars) }));
    const tag = tagOf(el);
    /** `s` as a value shown: from its first character on, and marked where it is cut ("…" alone: too much space before it to look through). */
    const value = (s: string | null): string => {
      const text = lead(s ?? '');
      if (text === null) return '…';
      return clean(text.length > L.maxValueChars ? `${cut(text, L.maxValueChars - 1)}…` : text);
    };
    /** `s`'s words with one space between them: a word that does not fit is left out whole, and the cut marked. */
    const words = (s: string): string => {
      if (!afford(s.length)) return value(s);
      let text = '';
      for (const [word] of s.matchAll(/[^\t\n\f\r ]+/g)) {
        const more = text === '' ? word : `${text} ${word}`;
        if (more.length > L.maxValueChars - 2) return clean(text === '' ? `${cut(word, L.maxValueChars - 1)}…` : `${text} …`);
        text = more;
      }
      return clean(text);
    };
    const href = attr(el, 'href');
    const name = attr(el, 'name') ?? attr(el, 'property');
    const rel = attr(el, 'rel');
    let lang: string | null = null;
    for (let at: PageElement | null = el; at !== null && lang === null; at = at.parentElement) lang = attr(at, 'lang');
    const seo = {
      headingLevel: /^h[1-6]$/.test(tag) ? Number(tag.slice(1)) : null,
      link: (tag === 'a' || tag === 'area') && href !== null ? { href: resolveUrl(href), rel: words(rel ?? ''), target: value(attr(el, 'target')) } : null,
      image:
        tag === 'img'
          ? {
              src: el.currentSrc ? cut(String(el.currentSrc), L.maxUrlChars) : attr(el, 'src') === null ? null : resolveUrl(attr(el, 'src')!),
              alt: attr(el, 'alt') === null ? null : value(attr(el, 'alt')),
              naturalWidth: Math.max(0, Math.floor(finite(el.naturalWidth))),
              naturalHeight: Math.max(0, Math.floor(finite(el.naturalHeight))),
            }
          : null,
      meta: tag === 'meta' && name !== null ? { name: value(name), content: value(attr(el, 'content')) } : null,
      linkRel: tag === 'link' && rel !== null ? { rel: words(rel), href: resolveUrl(href ?? '') } : null,
      lang: lang === null ? null : value(lang),
    };
    return {
      tag: tagOf(el),
      attributes,
      attributesMore: all.length > attributes.length,
      box,
      offset: { x: finite(box.x + (view ? view.scrollX : 0)), y: finite(box.y + (view ? view.scrollY : 0)) },
      styles,
      region: regionOf(el),
      seo,
      childElementCount: childCount(el),
    };
  };

  // ---- The overlay ----
  const css = (el: PageElement, props: Record<string, string>): void => {
    for (const prop of Object.keys(props)) el.style.setProperty(prop, props[prop]!, 'important');
  };
  /** The name on the outline: the element's tag, id and first class, and nothing else of it read (it is drawn on every scroll). */
  const labelOf = (el: PageElement): string => {
    const id = idOf(el);
    const list = el.classList;
    const name = list && list.length > 0 ? nameOf(String(list.item(0) ?? '')) : '';
    return `${tagOf(el)}${id === '' ? '' : `#${id}`}${name === '' ? '' : `.${name}`}`;
  };
  const place = (box: PageElement, el: PageElement | null, label: PageElement | null): void => {
    if (el === null || el.isConnected === false) {
      css(box, { display: 'none' });
      return;
    }
    const r = el.getBoundingClientRect();
    css(box, { display: 'block', left: `${finite(r.x)}px`, top: `${finite(r.y)}px`, width: `${Math.max(0, finite(r.width))}px`, height: `${Math.max(0, finite(r.height))}px` });
    if (label) {
      label.textContent = cut(labelOf(el), 80);
      css(label, r.y >= 22 ? { top: '-22px', bottom: 'auto' } : { top: 'auto', bottom: '-22px' });
    }
  };
  const overlay = (): NonNullable<InspectorState['overlay']> => {
    if (S.overlay) return S.overlay;
    const root = document.documentElement!;
    const host = document.createElement('div');
    css(host, { all: 'initial', display: 'block', position: 'fixed', top: '0px', left: '0px', right: '0px', bottom: '0px', margin: '0px', padding: '0px', overflow: 'hidden', 'z-index': '2147483647', 'pointer-events': 'none' });
    const shadow = host.attachShadow({ mode: 'closed' });
    const layer = document.createElement('div');
    css(layer, { position: 'absolute', top: '0px', left: '0px', right: '0px', bottom: '0px', 'pointer-events': 'none' });
    const outline = (colour: string, fill: string): PageElement => {
      const box = document.createElement('div');
      css(box, { position: 'absolute', display: 'none', 'box-sizing': 'border-box', border: `2px solid ${colour}`, background: fill, 'pointer-events': 'none' });
      return box;
    };
    const selected = outline('#f97316', 'rgba(249, 115, 22, 0.10)');
    const hover = outline('#2563eb', 'rgba(37, 99, 235, 0.14)');
    const label = document.createElement('span');
    css(label, { position: 'absolute', left: '-2px', padding: '2px 6px', 'border-radius': '4px', background: '#1e3a8a', color: '#ffffff', font: '600 11px/14px ui-monospace, SFMono-Regular, Menlo, monospace', 'white-space': 'nowrap', 'pointer-events': 'none' });
    hover.append(label);
    // While picking: a transparent cover over the viewport takes every pointer event, so no page
    // element and no frame under it gets one (the element is found by hit-testing instead).
    const catcher = document.createElement('div');
    css(catcher, { position: 'absolute', display: 'none', top: '0px', left: '0px', right: '0px', bottom: '0px', background: 'transparent', cursor: 'crosshair', 'pointer-events': 'auto', 'touch-action': 'none' });
    layer.append(selected, hover, catcher);
    shadow.append(layer);
    let frame = false;
    const redraw = (): void => {
      frame = false;
      css(catcher, { display: S.pick !== null ? 'block' : 'none' });
      place(selected, S.selected, null);
      place(hover, S.hover, label);
    };
    const onScroll: Listener = () => {
      if (frame) return;
      frame = true;
      if (view && typeof view.requestAnimationFrame === 'function') view.requestAnimationFrame(redraw);
      else redraw();
    };
    const Observer = view ? view.MutationObserver : undefined;
    const observer =
      typeof Observer === 'function'
        ? new Observer(() => {
            if (host.isConnected === false) lost();
          })
        : null;
    const current: NonNullable<InspectorState['overlay']> = {
      host,
      hover,
      selected,
      catcher,
      redraw,
      drop: (): void => {
        if (S.overlay !== current) return;
        S.overlay = null;
        observer?.disconnect();
        view?.removeEventListener('scroll', onScroll, true);
        view?.removeEventListener('resize', onScroll);
        host.remove();
        // Inert from now on: a page that appends the host again gets an empty, hidden element.
        layer.remove();
        css(host, { display: 'none' });
      },
    };
    S.overlay = current;
    view?.addEventListener('scroll', onScroll, { capture: true, passive: true });
    view?.addEventListener('resize', onScroll);
    root.appendChild(host);
    observer?.observe(root, { childList: true });
    observer?.observe(document, { childList: true });
    return current;
  };
  /** The page took the host out: the pick ends, and nothing is outlined any more. */
  function lost(): void {
    S.hover = null;
    S.selected = null;
    S.pick?.cancel();
    S.overlay?.drop();
  }
  /** Draws both outlines (and the cover while picking); the host goes once nothing is outlined and no pick is under way. */
  const refresh = (): void => {
    if (S.overlay && S.overlay.host.isConnected === false) return lost();
    const nothing = (S.hover === null || S.hover.isConnected === false) && (S.selected === null || S.selected.isConnected === false);
    if (nothing && S.pick === null) {
      S.overlay?.drop();
      return;
    }
    overlay().redraw();
  };

  // ---- Requests ----
  if (request.op === 'clear') {
    S.pick?.cancel();
    S.hover = null;
    S.selected = null;
    refresh();
    return { status: 'ok' };
  }
  if (request.op === 'cancelPick') {
    if (S.pick === null) return false;
    S.pick.cancel();
    return true;
  }
  if (request.op === 'children') {
    const el = resolveTagged(request.path, request.tag);
    if (!el) return { status: 'not-found' };
    const host = ownHost();
    const kids = el.children;
    const children: ReturnType<typeof row>[] = [];
    let more = false;
    const skip = host !== null && host.parentElement === el;
    for (let j = skip ? 0 : request.offset, k = j; j < kids.length; j++) {
      const kid = kids[j]!;
      if (kid === host) continue;
      if (k >= request.offset) {
        if (children.length >= L.maxChildren) {
          more = true;
          break;
        }
        children.push(row(kid, k));
      }
      k += 1;
    }
    const index = request.path.length === 0 ? 0 : request.path[request.path.length - 1]!;
    return { status: 'ok', docToken: S.token, path: request.path, node: row(el, index), offset: request.offset, children, more, around: aroundRows(parentsOf(el, request.path)).reverse() };
  }
  if (request.op === 'node') {
    const el = resolveTagged(request.path, request.tag);
    if (!el) return { status: 'not-found' };
    const node = details(el);
    // The row has characters of its own, as in a listing: what the details looked through does not leave it unread.
    charsLeft = L.maxFactChars;
    return { status: 'ok', docToken: S.token, path: request.path, node, row: row(el, request.path[request.path.length - 1] ?? 0), around: aroundRows(parentsOf(el, request.path)).reverse() };
  }
  if (request.op === 'highlight') {
    if (request.node === null) {
      S.hover = null;
      refresh();
      return { status: 'ok' };
    }
    const el = resolveTagged(request.node.path, request.node.tag);
    if (!el) return { status: 'not-found' };
    S.hover = el;
    refresh();
    return { status: 'ok' };
  }

  if (request.op === 'search') {
    const matches: { path: NodePath; node: ReturnType<typeof row> }[] = [];
    /** The landmarks the matches are in: their rows count what is in them. */
    const landmarks = new Map<PageElement, { el: PageElement; path: NodePath }>();
    let more = false;
    let deep = false;
    /** Whether `el`'s ancestor chain is longer than a path may be (checked before its path is made). */
    const tooDeep = (el: PageElement): boolean => {
      let depth = 0;
      for (let at = el.parentElement; at !== null; at = at.parentElement) if (++depth > L.maxPathDepth) return true;
      return false;
    };
    const done = () => ({ status: 'ok', docToken: S.token, matches, more, ...(deep ? { tooDeep: true } : {}), around: aroundRows([...landmarks.values()]) });
    /** Adds `el` if a path names it (deeper than `maxPathDepth` it is left out, and said; so is one outside `<html>`); `false` once the list is full. */
    const add = (el: PageElement): boolean => {
      if (tooDeep(el)) {
        deep = true;
        return true;
      }
      const path = pathOf(el);
      if (path === null || resolve(path) !== el) return true;
      const inside = parentsOf(el, path).filter((parent) => isLandmark(tagOf(parent.el)) && !landmarks.has(parent.el));
      if (matches.length >= L.maxResults || landmarks.size + inside.length > L.maxAround) {
        more = true;
        return false;
      }
      for (const parent of inside) landmarks.set(parent.el, parent);
      matches.push({ path, node: row(el, path.length === 0 ? 0 : path[path.length - 1]!) });
      return true;
    };
    const host = ownHost();
    if (request.mode === 'selector') {
      let found: PageList<PageElement>;
      try {
        found = document.querySelectorAll(String(request.query));
      } catch {
        return { status: 'invalid-selector' };
      }
      const n = Math.min(found.length, L.maxNodesVisited);
      for (let i = 0; i < n; i++) {
        const el = found[i];
        if (!el || el === host) continue;
        if (!add(el)) break;
      }
      if (found.length > n) more = true;
      return done();
    }
    const fold = (text: string): string => text.replace(/\s+/g, ' ').toLowerCase();
    const needle = fold(String(request.query)).trim();
    const root = document.documentElement;
    if (needle === '' || !root) return done();
    // Document order, iteratively, in one pass over each element's child nodes: every node looked at
    // (`<html>`, then each child node of any kind: element, text, comment) counts once.
    const stack: PageElement[] = [root];
    let visited = 1;
    /** The most of one element's own text read (characters): enough to hold any query. */
    const textBudget = Math.max(L.maxTextPreviewChars * 4, needle.length * 8, 4_096);
    walk: while (stack.length > 0) {
      const el = stack.pop()!;
      let own = '';
      let short = false;
      const kids: PageElement[] = [];
      for (let node = el.firstChild; node !== null; node = node.nextSibling) {
        if (++visited > L.maxNodesVisited) {
          more = true;
          if (own !== '' && fold(own).includes(needle)) add(el);
          break walk;
        }
        if (node.nodeType === ELEMENT_NODE) {
          if (node !== host) kids.push(node as PageElement);
        } else if (node.nodeType === TEXT_NODE) {
          const data = node as PageText;
          if (data.length > textBudget - own.length) short = true;
          if (own.length < textBudget) own += data.substringData(0, Math.min(data.length, textBudget - own.length));
        }
      }
      const found = own !== '' && fold(own).includes(needle);
      // A text read only in part may hold it further on.
      if (short && !found) more = true;
      if (found && !add(el)) break;
      for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]!);
    }
    return done();
  }
  if (request.op === 'source') {
    const root = document.documentElement;
    const doctype = document.doctype;
    let head = '';
    if (doctype) {
      const name = String(doctype.name);
      const publicId = String(doctype.publicId ?? '');
      const systemId = String(doctype.systemId ?? '');
      head = `<!DOCTYPE ${name}${publicId !== '' ? ` PUBLIC "${publicId}"` : ''}${systemId !== '' ? `${publicId !== '' ? '' : ' SYSTEM'} "${systemId}"` : ''}>`;
    }
    let html = '';
    if (root) {
      const host = ownHost();
      if (!host || host.parentElement !== root || !root.childNodes) html = String(root.outerHTML ?? '');
      else {
        // `<html>`'s start tag from its attributes (never a clone), its children one by one, our host left out.
        const name = String(root.localName);
        const escapeAttribute = (value: string): string => value.replace(/&/g, '&amp;').replace(/\u00a0/g, '&nbsp;').replace(/"/g, '&quot;');
        let start = `<${name}`;
        const attributes = root.attributes;
        for (let i = 0; i < attributes.length; i++) {
          const a = attributes[i]!;
          start += ` ${String(a.name)}="${escapeAttribute(String(a.value))}"`;
        }
        const parts: string[] = [`${start}>`];
        const nodes = root.childNodes;
        const escapeText = (text: string): string => text.replace(/&/g, '&amp;').replace(/\u00a0/g, '&nbsp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        for (let i = 0; i < nodes.length; i++) {
          const node = nodes[i]!;
          if (node === host) continue;
          if (node.nodeType === ELEMENT_NODE) parts.push(String((node as PageElement).outerHTML ?? ''));
          else if (node.nodeType === TEXT_NODE) parts.push(escapeText(String(node.nodeValue ?? '')));
          else if (node.nodeType === 8) parts.push(`<!--${String(node.nodeValue ?? '')}-->`);
        }
        parts.push(`</${name}>`);
        html = parts.join('');
      }
    }
    const text = head === '' ? html : html === '' ? head : `${head}\n${html}`;
    const truncated = text.length > L.maxSourceChars;
    return { status: 'ok', docToken: S.token, text: truncated ? cut(text, L.maxSourceChars) : text, truncated };
  }

  // ---- Pick ----
  S.pick?.cancel();
  if (!view || !document.documentElement) return Promise.resolve(null);
  S.selected = null;
  S.hover = null;
  return new Promise((resolvePick) => {
    let done = false;
    const pick = { cancel: () => finish(null) };
    S.pick = pick;
    const host = overlay().host;
    refresh();
    const swallow = (event: PageEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation?.();
    };
    /** Whether the overlay is still in the page (a page that took it out has ended the pick). */
    const live = (): boolean => {
      if (host.isConnected !== false) return true;
      lost();
      return false;
    };
    /** The page element under the event's point (hit-testing, the overlay's host left out); without hit-testing, its target. */
    const under = (event: PageEvent): PageElement | null => {
      if (typeof document.elementsFromPoint === 'function') {
        const x = event.clientX;
        const y = event.clientY;
        if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
        const hits = document.elementsFromPoint(x, y);
        for (let i = 0; i < hits.length && i < 64; i++) {
          const hit = hits[i];
          if (isElement(hit) && hit !== host) return hit;
        }
        return null;
      }
      return isElement(event.target) && event.target !== host ? event.target : null;
    };
    const onMove: Listener = (event) => {
      if (!event.isTrusted) return;
      swallow(event);
      if (!live()) return;
      const el = under(event);
      if (el === null || S.hover === el) return;
      S.hover = el;
      refresh();
    };
    // Every other pointer, mouse and touch event, and the context menu, is stopped too: the page's
    // later listeners never hear them, nothing is focused, selected or opened, and no default action
    // runs. Only a trusted click picks.
    const onOther: Listener = (event) => {
      if (!event.isTrusted) return;
      swallow(event);
      live();
    };
    const onClick: Listener = (event) => {
      if (!event.isTrusted) return;
      swallow(event);
      if (!live()) return;
      const el = under(event);
      const path = el === null ? null : pathOf(el);
      if (path === null) return;
      const picked = resolve(path);
      finish(picked ? { status: 'picked', docToken: S.token, path } : null, picked);
    };
    const onKey: Listener = (event) => {
      if (!event.isTrusted || event.key !== 'Escape') return;
      swallow(event);
      finish(null);
    };
    const onLeave: Listener = (event) => {
      if (event.isTrusted) finish(null);
    };
    const listeners: [string, Listener][] = [
      ['pointermove', onMove],
      ...['mousemove', 'pointerover', 'pointerout', 'mouseover', 'mouseout', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'auxclick', 'dblclick', 'contextmenu', 'touchstart', 'touchmove', 'touchend', 'touchcancel'].map((type): [string, Listener] => [type, onOther]),
      ['click', onClick],
      ['keydown', onKey],
    ];
    const timer = setTimeout(() => finish(null), L.pickTimeoutMs);
    function finish(result: { status: 'picked'; docToken: string; path: NodePath } | null, picked: PageElement | null = null): void {
      if (done) return;
      done = true;
      clearTimeout(timer);
      for (const [type, listener] of listeners) view!.removeEventListener(type, listener, true);
      view!.removeEventListener('pagehide', onLeave);
      if (S.pick === pick) S.pick = null;
      S.hover = null;
      S.selected = picked;
      refresh();
      resolvePick(result);
    }
    // Not passive: a touch's default action (scrolling, a tap's click) is cancelled too.
    for (const [type, listener] of listeners) view.addEventListener(type, listener, { capture: true, passive: false });
    view.addEventListener('pagehide', onLeave);
  });
}

const call = (request: InspectorRequest, limits: InspectorScriptLimits = INSPECTOR_SCRIPT_LIMITS): string =>
  `(${inspectPage.toString()})(document, globalThis, ${JSON.stringify(INSPECTOR_STATE_KEY)}, ${JSON.stringify(request)}, ${JSON.stringify(limits)})`;

/** The script for `request`, run in `INSPECTOR_WORLD_ID`. */
export const inspectorScript = call;

/** Runs `request` in the tab's inspector world; resolves its (untrusted, unvalidated) answer. */
export function runInspector(target: InspectorScriptTarget, request: InspectorRequest, limits?: InspectorScriptLimits): Promise<unknown> {
  return target.executeJavaScriptInIsolatedWorld(INSPECTOR_WORLD_ID, [{ code: call(request, limits) }]);
}
