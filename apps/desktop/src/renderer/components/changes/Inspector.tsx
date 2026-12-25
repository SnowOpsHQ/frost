import { useSheetStatus } from '../seo/sheet-status';
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode, type Ref, type RefObject } from 'react';
import type { TabState } from '@app/specs/browser.spec';
import {
  INSPECTOR_LABELS,
  INSPECTOR_PICK_HINT,
  INSPECTOR_PICK_NOTE,
  INSPECTOR_SEARCH_LIMITS,
  INSPECTOR_SOURCE_NOTES,
  INSPECTOR_SOURCE_VIEW,
  type InspectorChild,
  type InspectorChildrenAnswer,
  type InspectorCopySourceAnswer,
  type InspectorNode,
  type InspectorPickAnswer,
  type InspectorRefusal,
  type InspectorSearchMatch,
  type InspectorSearchMode,
  type InspectorSourceAnswer,
  type InspectorSourceKind,
  type NodePath,
} from '@app/specs/inspector.spec';
import { SERVED_UNAVAILABLE_MESSAGES } from '@app/specs/seo-javascript.spec';
import { inspectorPaletteSources } from '../../inspector-palette';
import {
  ROOT_KEY,
  canInspect,
  findRows,
  mergeChildren,
  languageAt,
  readAgain,
  readNode,
  moreKey,
  pathKey,
  pathSteps,
  pathsToReveal,
  pickOutcomeText,
  refusalText,
  rowLabel,
  rowMark,
  rowPreview,
  sameRow,
  seoRows,
  setExpanded,
  treePlan,
  type TreePlan,
  extendWindow,
  firstWindow,
  sourceRows,
  summaryRows,
  sameUpTo,
  tabStop,
  treeKeyAction,
  visibleRows,
  windowAround,
  type FactRow,
  type RowWindow,
  type SourceRow,
  type Tree,
  type TreeEntry,
} from '../../inspector-view';
import { focusHeld } from '../../focus-held';
import { useFocusKept } from '../../hooks/useFocusKept';
import { ipc } from '../../ipc';
import { registerPaletteActions } from '../../palette/registry';
import { ChevronIcon, SearchIcon } from '../../icons';
import { KeptDetails, SheetCard } from '../seo/SheetSection';
import { StatusMark } from '../StatusMark';
import { InspectorIcon, PickGlyph } from './changes-icons';
import '../../inspector-panel.css';

// The Inspector panel (acceptance `inspector.feature.md`, The panel): the active tab's DOM as a
// lazily read tree (the ARIA tree-view pattern: arrows, Home/End, roving tabIndex), "Pick element",
// and the selected node's details. Everything from the page is React text (never markup, never a
// link), and no inline styles (strict CSP). A row says what its element is for search ("Level 2",
// "No alt": the facts come with the row, so nothing more is read for them). Hovering or focusing a row outlines its node on the page
// (`inspector.highlight`); leaving it removes the outline. Every new document or URL in the tab takes
// the rows and details away and reads the tree again: in the same document what was open is opened
// again (`treePlan`), a new one starts over, with a note.
//
// Phase 11 Task 5: a search form over the tree (own text or a CSS selector; a match opens the tree to
// it), and the Rendered and Served source views: numbered rows of plain text (`<bdi dir="auto">`,
// never markup), a page of rows at a time, find in source, and "Copy source" (main writes it).

/** Most pages of children read to reveal one picked node, or to open again what was open, over all levels (`maxChildren` each). */
const MAX_REVEAL_PAGES = 100;

// ---- Pick runs (outside any component, so the palette and a remounted panel share them) ----------

const picking = new Set<number>();
const pickChanged = new Set<() => void>();
/** `held`: whether what had the focus when the pick began still has it. */
const pickFinished = new Set<(tabId: number, answer: InspectorPickAnswer | null, held: () => boolean) => void>();
const notifyPick = (): void => {
  for (const listener of [...pickChanged]) listener();
};

/** Picks an element on `tabId`'s page, recorded as running until it answers; the answer goes to every panel listening. */
async function startPick(tabId: number, docToken: string | null): Promise<InspectorPickAnswer | null> {
  const owner = !picking.has(tabId);
  const held = focusHeld();
  if (owner) {
    picking.add(tabId);
    notifyPick();
  }
  let answer: InspectorPickAnswer | null = null;
  try {
    answer = await ipc.inspector.pick.mutate({ tabId, docToken }).catch(() => null);
  } finally {
    if (owner) {
      picking.delete(tabId);
      notifyPick();
    }
  }
  for (const listener of [...pickFinished]) listener(tabId, answer, held);
  return answer;
}

const subscribePick = (listener: () => void): (() => void) => {
  pickChanged.add(listener);
  return () => {
    pickChanged.delete(listener);
  };
};
const usePicking = (tabId: number): boolean => useSyncExternalStore(subscribePick, () => picking.has(tabId));

// The command palette's Inspector actions (`inspector-palette.ts`), once per module instance. Its pick
// is for whichever document the tab shows (`null`): the panel reads that document if it is not the one
// it shows.
const unregisterPaletteActions = registerPaletteActions(...inspectorPaletteSources({ pick: (tabId) => startPick(tabId, null) }));
import.meta.hot?.dispose(unregisterPaletteActions);

// ---- The panel -----------------------------------------------------------------------------------

const PICKED = pickOutcomeText({ status: 'picked', docToken: '', path: [], tag: '' });
/** What the person chose or did last. Whatever is still under way for it ends once there is another. */
interface Choice {
  /** Whether the focus is still where it was then. */
  readonly held: () => boolean;
  /** The pages of children that may still be read to show it. */
  pages: number;
}
type OkChildren = Extract<InspectorChildrenAnswer, { status: 'ok' }>;
type View = 'tree' | InspectorSourceKind;
const VIEWS: readonly { readonly view: View; readonly label: string }[] = [
  { view: 'tree', label: INSPECTOR_LABELS.viewTree },
  { view: 'rendered', label: INSPECTOR_LABELS.viewRendered },
  { view: 'served', label: INSPECTOR_LABELS.viewServed },
];
/** `old`: something was read since, so the matches are of an earlier moment than what is beside them. */
type Search = { readonly status: 'loading' } | { readonly status: 'ok'; readonly matches: readonly InspectorSearchMatch[]; readonly more: boolean; readonly inPart: boolean; readonly tooDeep: boolean; readonly old: boolean } | { readonly status: 'refused'; readonly message: string };
/** A source view's state, for the document `token`. */
type Source = { readonly kind: InspectorSourceKind; readonly token: string } & ({ readonly status: 'loading' } | { readonly status: 'ok'; readonly ref: number; readonly text: string; readonly truncated: boolean } | { readonly status: 'pending' } | { readonly status: 'message'; readonly message: string });
/** How often, and how many times, a served source still being fetched is read again. */
const PENDING_RETRY_MS = 1_000;
const PENDING_RETRIES = 30;
/** Control characters (a pasted tab, a line separator) read as spaces in a query. */
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;

/** What a source or copy answer that is not text says. */
function sourceMessage(answer: Exclude<InspectorSourceAnswer | InspectorCopySourceAnswer, { status: 'ok' } | { status: 'copied' }> | null): string {
  if (answer !== null && answer.status === 'refused' && answer.reason === 'stale') return INSPECTOR_LABELS.sourceChanged;
  if (answer === null) return refusalText('failed');
  if (answer.status === 'pending') return INSPECTOR_LABELS.servedPending;
  if (answer.status === 'unavailable') return SERVED_UNAVAILABLE_MESSAGES[answer.reason].replace('{status}', answer.httpStatus === null ? '' : String(answer.httpStatus));
  return refusalText(answer.reason);
}
/** What is known of the row `key`: its element as it was read when the tree had `row` for it, and `lang` for the language there. */
type Details = { readonly key: string; readonly row: InspectorChild; readonly lang: string | null } & ({ readonly status: 'loading' } | { readonly status: 'ready'; readonly node: InspectorNode } | { readonly status: 'refused'; readonly message: string });

function Hint({ title, message, testId }: { readonly title: string; readonly message: string; readonly testId: string }) {
  return (
    <div className="seo-hint changes-hint" data-testid={testId} tabIndex={-1}>
      <span className="seo-hint-art" aria-hidden="true">
        <InspectorIcon className="panel-art" />
      </span>
      <p className="seo-hint-title">{title}</p>
      <p className="seo-hint-message">{message}</p>
    </div>
  );
}

/** Where the focus of a control that went away goes, from what is left around it (`useFocusKept`). */
function focusAfter(near: Element, panel: HTMLElement | null): HTMLElement | null | undefined {
  const row = '[role="treeitem"][tabindex="0"]';
  return (
    // A row's: its nearest parent still listed, else the tree's tab stop; the details': the row they are of. With
    // no row, the tree while it is read again.
    near.closest<HTMLElement>('[role="treeitem"]') ??
    (near.closest('.inspector-tree, .inspector-selected') ? (panel?.querySelector<HTMLElement>(row) ?? panel?.querySelector<HTMLElement>('.inspector-tree[aria-busy]')) : null) ??
    near.closest<HTMLElement>('.inspector-source') ??
    // A match's: the search it came from.
    near.closest('.inspector')?.querySelector<HTMLElement>('.inspector-search-query') ??
    panel?.querySelector<HTMLElement>('.inspector-pick, .changes-hint')
  );
}

export function Inspector({ tab }: { readonly tab: TabState | undefined }) {
  const panel = useRef<HTMLDivElement>(null);
  useFocusKept(panel, (near) => focusAfter(near, panel.current));
  return (
    <div ref={panel} className="inspector-panel">
      {canInspect(tab) ? (
        // One panel per tab: another tab starts afresh (and the one left has its outlines cleared).
        <InspectorTab key={tab.id} tab={tab} />
      ) : (
        <Hint testId="inspector-empty" title="No page yet" message={refusalText('no-page')} />
      )}
    </div>
  );
}

function InspectorTab({ tab }: { readonly tab: TabState }) {
  const tabId = tab.id;
  const ids = useId();
  const [tree, setTree] = useState<Tree>(() => new Map());
  const treeRef = useRef<Tree>(tree);
  const tokenRef = useRef<string | null>(null);
  /** Bumped by each read of the tree's top: an older read's answers are dropped. */
  const generation = useRef(0);
  /** The choice that decides what is shown, and has the focus. */
  const choice = useRef<Choice | null>(null);
  const chooses = (held = focusHeld()): Choice => {
    pendingFocus.current = null;
    return (choice.current = { held, pages: MAX_REVEAL_PAGES });
  };
  /** What is to be opened again, until it is (`null`: nothing). */
  const plan = useRef<TreePlan | null>(null);
  /** The page has changed and its tree is being read. */
  const [reading, setReading] = useState(false);
  /** Whether a tree was ever shown: from then on the search field stays. */
  const [opened, setOpened] = useState(false);
  const treeList = useRef<HTMLUListElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'refused'>('loading');
  const [message, setMessage] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState(ROOT_KEY);
  const focusKeyRef = useRef(focusKey);
  focusKeyRef.current = focusKey;
  const [details, setDetailsState] = useState<Details | null>(null);
  const detailsRef = useRef<Details | null>(null);
  const setDetails = useCallback((next: Details | null) => {
    detailsRef.current = next;
    setDetailsState(next);
  }, []);
  /** Bumped by each read of an element's details: only the last one is shown. */
  const detailsRun = useRef(0);
  const [announce, setAnnounce] = useState('');
  /** Nothing is chosen any more: the details go, an answer awaited for them, and the pick that led to them. */
  const dropDetails = useCallback(() => {
    detailsRun.current += 1;
    pendingFocus.current = null;
    setDetails(null);
    setAnnounce((said) => (said === PICKED ? '' : said));
  }, [setDetails]);
  const [outlined, setOutlined] = useState(false);
  const isPicking = usePicking(tabId);
  useSheetStatus(isPicking ? 'Picking an element' : status === 'ready' ? 'Connected to page' : status === 'loading' ? 'Reading page…' : 'Page unavailable');
  const rowRefs = useRef(new Map<string, HTMLLIElement>());
  /** The row that is to have the focus, and whether what had it when that was asked for still has. */
  const pendingFocus = useRef<{ readonly key: string; readonly held: () => boolean } | null>(null);
  const [focusAsks, setFocusAsks] = useState(0);
  /** Moves the focus to the row `key` once it is drawn, unless it has moved by then. */
  const focusRow = useCallback((key: string, held = focusHeld()) => {
    pendingFocus.current = { key, held };
    setFocusAsks((n) => n + 1);
  }, []);
  const pickRef = useRef<HTMLButtonElement | null>(null);
  /** The details' disclosures, as the reader left them. */
  const [shown, setShown] = useState<DetailsShown>({ attributes: false, styles: false });
  /** The row whose node the hover outline is on (`null`: none). */
  const hovered = useRef<string | null>(null);
  /** The document the panel shows (`tokenRef`, as state: a source view reads again when it changes). */
  const [token, setToken] = useState<string | null>(null);
  const [view, setView] = useState<View>('tree');
  const [searchMode, setSearchMode] = useState<InspectorSearchMode>('text');
  const [searchQuery, setSearchQuery] = useState('');
  const searchId = useRef(0);
  const [search, setSearchState] = useState<Search | null>(null);
  const searchRef = useRef<Search | null>(null);
  const setSearch = useCallback((next: Search | null) => {
    searchRef.current = next;
    setSearchState(next);
  }, []);
  /** Forgets the search's matches, and one under way. */
  const dropSearch = useCallback(() => {
    searchId.current += 1;
    setSearch(null);
  }, [setSearch]);
  /** Answers read from the page so far, and the search's matches being of before the last of them. */
  const reads = useRef(0);
  const readSince = useCallback(() => {
    reads.current += 1;
    const now = searchRef.current;
    if (now?.status === 'ok' && !now.old) setSearch({ ...now, old: true });
  }, [setSearch]);
  const [source, setSourceState] = useState<Source | null>(null);
  const sourceRef = useRef<Source | null>(null);
  const setSource = useCallback((next: Source | null) => {
    sourceRef.current = next;
    setSourceState(next);
  }, []);
  /** Bumped by each read of a source: an older one's answer is dropped. */
  const sourceRun = useRef(0);
  /** The source view a pending read is for (`null`: none): a read again is dropped once another view shows. */
  const pendingRead = useRef<InspectorSourceKind | null>(null);

  const commit = useCallback((next: Tree) => {
    treeRef.current = next;
    setTree(next);
  }, []);

  /** Takes in one page of a node's children. */
  const take = useCallback(
    (answer: OkChildren): Tree => {
      readSince();
      const next = mergeChildren(treeRef.current, answer);
      commit(next);
      return next;
    },
    [commit, readSince],
  );

  /** Outlines the row `key`'s node on the page (`null`: takes that outline off, always, whatever the panel is doing). */
  const outline = useCallback(
    (key: string | null): void => {
      const token = tokenRef.current;
      if (key === null) {
        if (hovered.current !== null && token !== null) void ipc.inspector.highlight.mutate({ tabId, node: null, docToken: token }).catch(() => null);
        hovered.current = null;
        return;
      }
      const entry = treeRef.current.get(key);
      if (!entry || token === null || picking.has(tabId)) return;
      hovered.current = key;
      void ipc.inspector.highlight.mutate({ tabId, node: { path: entry.path, tag: entry.row.tag }, docToken: token }).catch(() => null);
    },
    [tabId],
  );

  /**
   * Opens `planned` again in the tree just read, each row's children anew, while `goesOn`. A row whose element is
   * another one, or that cannot be read, stays closed.
   */
  const reopen = useCallback(
    async (planned: TreePlan, token: string, goesOn: () => boolean): Promise<'done' | 'stale'> => {
      let pages = 0;
      for (const { key, row, kids, expanded } of planned.open) {
        // The top was read already, its first children with it.
        let entry = treeRef.current.get(key);
        if (!entry || entry.row.tag !== row.tag || entry.row.id !== row.id) continue;
        while (entry && entry.row.childElementCount > 0 && (entry.kids === null || (entry.more && entry.kids.length < kids)) && pages < MAX_REVEAL_PAGES) {
          pages += 1;
          const answer: InspectorChildrenAnswer | null = await ipc.inspector.children.query({ tabId, path: entry.path, tag: entry.row.tag, docToken: token, offset: entry.kids?.length ?? 0 }).catch(() => null);
          if (!goesOn()) return 'done';
          if (answer === null || answer.status === 'refused') {
            if (answer?.status === 'refused' && answer.reason === 'stale') return 'stale';
            break;
          }
          take(answer);
          entry = treeRef.current.get(key);
        }
        if (!expanded) commit(setExpanded(treeRef.current, key, false));
      }
      return 'done';
    },
    [tabId, commit, take],
  );

  /**
   * Reads the tree, taking away what it shows. `again`: for the document the panel shows; the same one answering
   * has what was open opened again, another one (`stale`) is cleared and read afresh, with a note.
   */
  const load = useCallback(
    async (again: boolean, staleNote: string | null = null): Promise<void> => {
      const run = ++generation.current;
      const last = choice.current;
      pendingFocus.current = null;
      outline(null);
      const token = again ? tokenRef.current : null;
      if (token === null) plan.current = null;
      else plan.current ??= treePlan(treeRef.current, detailsRef.current?.key ?? null);
      const rootTag = plan.current?.open[0]?.row.tag ?? null;
      detailsRun.current += 1;
      setDetails(null);
      commit(new Map());
      setReading(true);
      setStatus('loading');
      const answer = await ipc.inspector.children
        .query(token === null || rootTag === null ? { tabId, path: [], tag: null, docToken: null, offset: 0 } : { tabId, path: [], tag: rootTag, docToken: token, offset: 0 })
        .catch(() => null);
      if (run !== generation.current) return;
      if (answer !== null && answer.status === 'refused' && token !== null && (answer.reason === 'stale' || answer.reason === 'not-found')) {
        // Another document (or another root): its outlines and any pick go, and it is read afresh.
        void ipc.inspector.clear.mutate({ tabId }).catch(() => null);
        return load(false, answer.reason === 'stale' ? refusalText('stale') : null);
      }
      if (answer === null || answer.status === 'refused') {
        setMessage(refusalText(answer === null ? 'failed' : answer.reason));
        setStatus('refused');
        setReading(false);
        return;
      }
      setOpened(true);
      readSince();
      const planned = plan.current;
      if (token !== null && rootTag !== null && planned !== null) {
        // The same document: what was open is read anew, then the row that was chosen.
        commit(mergeChildren(new Map(), answer));
        setStatus('ready');
        const ended = await reopen(planned, token, () => run === generation.current && last === choice.current);
        if (run !== generation.current) return;
        if (ended === 'stale') {
          void ipc.inspector.clear.mutate({ tabId }).catch(() => null);
          return load(false, refusalText('stale'));
        }
        plan.current = null;
        setReading(false);
        // Something was done in the tree meanwhile: that decides what is chosen, and what has the focus.
        if (last !== choice.current) return;
        if (document.activeElement === treeList.current) {
          const key = tabStop(visibleRows(treeRef.current), sameUpTo(planned.was, treeRef.current, focusKeyRef.current));
          focusRow(key);
          setFocusKey(key);
        }
        if (planned.chosen !== null && treeRef.current.has(planned.chosen) && sameUpTo(planned.was, treeRef.current, planned.chosen) === planned.chosen) readChosen.current(planned.chosen);
        else setAnnounce((said) => (said === PICKED ? '' : said));
        return;
      }
      tokenRef.current = answer.docToken;
      setToken(answer.docToken);
      dropSearch();
      commit(mergeChildren(new Map(), answer));
      setFocusKey(ROOT_KEY);
      if (document.activeElement === treeList.current) focusRow(ROOT_KEY);
      setOutlined(false);
      setNote(staleNote);
      setReading(false);
      setStatus('ready');
    },
    [tabId, commit, outline, dropSearch, setDetails, reopen, focusRow, readSince],
  );

  // A new document, or a new URL in the same one: what the panel shows is of the last page, so it goes at once and
  // is read again. Loading is not waited for: a page that never stops loading still shows its tree.
  const documentRead = useRef(tab.documentSeq);
  useLayoutEffect(() => {
    dropSearch();
    const another = documentRead.current !== tab.documentSeq && tokenRef.current !== null;
    documentRead.current = tab.documentSeq;
    if (another) {
      setAnnounce('');
      outline(null);
      tokenRef.current = null;
      setToken(null);
      setSource(null);
      setOutlined(false);
      setNote(null);
    }
    void load(tokenRef.current !== null, another ? refusalText('stale') : null);
  }, [tab.documentSeq, tab.url, load, dropSearch, outline, setSource]);

  // Leaving the tab (or closing the panel) ends a pick and takes every outline off its page.
  useEffect(
    () => () => {
      generation.current += 1;
      choice.current = null;
      void ipc.inspector.clear.mutate({ tabId }).catch(() => null);
    },
    [tabId],
  );

  /** Reads the details of a row once the tree is read again (set below: `load` comes before it). */
  const readChosen = useRef<(key: string) => void>(() => undefined);

  /** One page of the node's children from `offset`; `not-found`: it is not there now; or `null` (a `stale` answer reads the tree afresh; another refusal is announced, unless `by`, which it was read for, is not the choice any more). */
  const readChildren = useCallback(
    async (entry: Pick<TreeEntry, 'path' | 'row'>, offset: number, by?: Choice): Promise<OkChildren | 'not-found' | null> => {
      const run = generation.current;
      const token = tokenRef.current;
      if (token === null) return null;
      const answer = await ipc.inspector.children.query({ tabId, path: entry.path, tag: entry.row.tag, docToken: token, offset }).catch(() => null);
      if (run !== generation.current) return null;
      if (answer === null || answer.status === 'refused') {
        if (answer?.status === 'refused' && answer.reason === 'stale') {
          void ipc.inspector.clear.mutate({ tabId }).catch(() => null);
          void load(false, refusalText('stale'));
          return null;
        }
        if (answer?.reason === 'not-found') {
          readSince();
          return 'not-found';
        }
        if (by === undefined || by === choice.current) setAnnounce(refusalText(answer === null ? 'failed' : answer.reason));
        return null;
      }
      return answer;
    },
    [tabId, load, readSince],
  );

  const expand = async (key: string): Promise<void> => {
    const entry = treeRef.current.get(key);
    if (!entry || entry.row.childElementCount === 0) return;
    if (entry.kids !== null) return commit(setExpanded(treeRef.current, key, true));
    const answer = await readChildren(entry, 0);
    if (answer === 'not-found') setAnnounce(refusalText(answer));
    else if (answer) take(answer);
  };
  const collapse = (key: string): void => commit(setExpanded(treeRef.current, key, false));
  /** Reads the node's next children; focus moves to the first of them (from the keyboard, or when "Show more" goes). */
  const showMore = async (key: string): Promise<void> => {
    const by = chooses();
    const entry = treeRef.current.get(key);
    if (!entry || !entry.more) return;
    const from = entry.kids?.length ?? 0;
    /** A listing that closed, being of another number of children by now, is read from its start to where it was. */
    let next = treeRef.current;
    for (let pages = 0, at: TreeEntry | undefined = entry; at !== undefined && (at.kids === null || (at.more && at.kids.length <= from)) && pages < MAX_REVEAL_PAGES; pages += 1) {
      const answer = await readChildren(at, at.kids?.length ?? 0, by);
      if (answer === 'not-found' && by === choice.current) setAnnounce(refusalText(answer));
      if (!answer || answer === 'not-found') return;
      next = take(answer);
      at = next.get(key);
    }
    const first = next.get(key)?.kids?.[from];
    const more = rowRefs.current.get(moreKey(key));
    if (first !== undefined && more !== undefined && document.activeElement === more) {
      focusRow(first);
      setFocusKey(first);
    }
  };

  /** Reads the details of the row `key`; none are shown until they arrive. `moved`: another element is around it by now, whose listing is not the one it was in; `gone`: it is not there (else its details say so). */
  const readDetails = async (key: string, moved: () => void, gone?: () => void): Promise<void> => {
    const entry = treeRef.current.get(key);
    const token = tokenRef.current;
    if (!entry || token === null) return;
    const { path, row } = entry;
    const run = ++detailsRun.current;
    const lang = languageAt(treeRef.current, path);
    setDetails({ key, row, lang, status: 'loading' });
    const answer = await ipc.inspector.node.query({ tabId, path, tag: row.tag, docToken: token }).catch(() => null);
    if (token === tokenRef.current && answer !== null) readSince();
    if (run !== detailsRun.current || token !== tokenRef.current) return;
    if (answer !== null && answer.status === 'refused' && answer.reason === 'stale') {
      void ipc.inspector.clear.mutate({ tabId }).catch(() => null);
      return void load(false, refusalText('stale'));
    }
    if (answer === null || answer.status === 'refused') {
      if (answer?.reason === 'not-found' && gone) return gone();
      setAnnounce((said) => (said === PICKED ? '' : said));
      return setDetails({ key, row, lang, status: 'refused', message: refusalText(answer === null ? 'failed' : answer.reason) });
    }
    // The row, and what those around it say, as they were read with the details: the tree's own may be older.
    const next = readNode(treeRef.current, answer);
    commit(next);
    if (!next.has(key)) return moved();
    setDetails({ key, row: answer.row, lang: languageAt(next, path), status: 'ready', node: answer.node });
  };
  readChosen.current = (key) => void readDetails(key, dropDetails);
  /** Nothing is chosen, and `reason` says why. */
  const lose = (reason: InspectorRefusal): void => {
    dropDetails();
    setAnnounce(refusalText(reason));
  };
  /** Selects the row `key` for the choice `by`. With another element around it by now, the tree is read down to it from its top, once (`anew`), while that is still the choice. */
  const select = (key: string, by: Choice, anew = false, gone?: () => void): Promise<void> => {
    setFocusKey(key);
    const row = treeRef.current.get(key);
    const moved = (): void => {
      dropDetails();
      if (by !== choice.current) return;
      if (anew || !row) lose('stale');
      else void reveal(row.path, row.row.tag, by, true);
    };
    return readDetails(key, moved, gone);
  };
  /** The user's own choice of a row: a reveal still on its way to another one stops, and what was said of the one before goes. */
  const choose = (key: string): void => {
    setAnnounce('');
    void select(key, chooses());
  };

  /**
   * Opens the tree down to `path` (as many pages of children as `by` has left), then selects it, while `by` is the choice. The
   * focus goes with it unless it has moved since that was made. The element is a `tag`: a listing read before that lacks it is read
   * again, from the top down, before it is said to be gone (`anew`: they all are at once).
   */
  const reveal = async (path: NodePath, tag: string, by: Choice, anew = false): Promise<void> => {
    const key = pathKey(path);
    /** Whether the listings, each read `again` first or not, have the element; `null`: stopped. */
    const open = async (again: boolean): Promise<boolean | null> => {
      for (const prefix of pathsToReveal(path)) {
        const at = pathKey(prefix);
        const target = pathKey(path.slice(0, prefix.length + 1));
        for (let first = again; first || !treeRef.current.get(at)?.kidSet?.has(target); first = false) {
          const entry = treeRef.current.get(at);
          if (!entry || (!first && entry.kids !== null && !entry.more)) return false;
          if (by.pages <= 0) return null;
          by.pages -= 1;
          const answer = await readChildren(entry, first ? 0 : (entry.kids?.length ?? 0), by);
          if (answer === null || by !== choice.current) return null;
          if (answer === 'not-found') return false;
          take(answer);
        }
        if (!treeRef.current.get(at)!.expanded) commit(setExpanded(treeRef.current, at, true));
      }
      return treeRef.current.get(key)?.row.tag === tag;
    };
    let there = await open(anew);
    if (there === false && !anew) there = await open(true);
    if (there === null || by !== choice.current) return;
    if (!there) return lose('not-found');
    focusRow(key, by.held);
    await select(key, by, anew, () => lose('not-found'));
  };

  // A pick's answer (from the button or the palette): open the tree to the element and show it.
  const onPicked = useRef<(answer: InspectorPickAnswer | null, held: () => boolean) => void>(() => undefined);
  onPicked.current = (answer, held) => {
    // What was chosen before is not what was picked.
    if (answer?.status === 'picked') dropDetails();
    setAnnounce(pickOutcomeText(answer));
    if (answer === null || answer.status === 'refused') {
      // The document it was for may be gone already, and the one shown now read: then that one stays.
      if (answer?.status === 'refused' && answer.reason === 'stale') void load(true);
      return;
    }
    readSince();
    void (async () => {
      const by = chooses(held);
      if (answer.docToken !== tokenRef.current) await load(true);
      if (answer.docToken !== tokenRef.current) return;
      setOutlined(true);
      if (by === choice.current) await reveal(answer.path, answer.tag, by);
    })();
  };
  useEffect(() => {
    const listener = (id: number, answer: InspectorPickAnswer | null, held: () => boolean): void => {
      if (id === tabId) onPicked.current(answer, held);
    };
    pickFinished.add(listener);
    return () => {
      pickFinished.delete(listener);
    };
  }, [tabId]);

  // A new pick (from the button or the palette) starts with no outcome announced, and stops a reveal.
  useEffect(() => {
    if (!isPicking) return;
    setAnnounce('');
    chooses();
    hovered.current = null;
  }, [isPicking]);

  /** Searches the panel's document; a `stale` answer reads the tree afresh. */
  const runSearch = async (): Promise<void> => {
    const docToken = tokenRef.current;
    const query = searchQuery.replace(CONTROL, ' ');
    if (docToken === null || query.trim() === '') return;
    chooses();
    // Only what was said of a choice that is still there stays.
    setAnnounce((said) => (said === PICKED ? said : ''));
    const id = ++searchId.current;
    const before = reads.current;
    setSearch({ status: 'loading' });
    const answer = await ipc.inspector.search.query({ tabId, docToken, mode: searchMode, query }).catch(() => null);
    if (tokenRef.current !== docToken || searchId.current !== id) return;
    if (answer?.status === 'refused' && answer.reason === 'stale') {
      void ipc.inspector.clear.mutate({ tabId }).catch(() => null);
      return void load(false, refusalText('stale'));
    }
    if (answer?.status === 'ok') commit(readAgain(treeRef.current, answer.matches));
    setSearch(answer === null || answer.status === 'refused' ? { status: 'refused', message: refusalText(answer === null ? 'failed' : answer.reason) } : { status: 'ok', matches: answer.matches, more: answer.more, inPart: answer.inPart ?? false, tooDeep: answer.tooDeep ?? false, old: reads.current !== before });
  };

  /** Reads the `kind` source of the panel's document (a served source still being fetched is read again, a few times). */
  const readSource = useCallback(
    async (kind: InspectorSourceKind, tries = 0): Promise<void> => {
      const docToken = tokenRef.current;
      if (docToken === null) return;
      if (tries === 0) setSource({ kind, token: docToken, status: 'loading' });
      const run = ++sourceRun.current;
      const answer = await ipc.inspector.source.query({ tabId, docToken, kind }).catch(() => null);
      if (tokenRef.current !== docToken || run !== sourceRun.current) return;
      if (answer?.status === 'refused' && answer.reason === 'stale') {
        void ipc.inspector.clear.mutate({ tabId }).catch(() => null);
        return void load(false, refusalText('stale'));
      }
      let next: Source;
      if (answer !== null && answer.status === 'ok') next = { kind, token: docToken, status: 'ok', ref: answer.ref, text: answer.text, truncated: answer.truncated };
      else if (answer !== null && answer.status === 'pending') next = { kind, token: docToken, status: 'pending' };
      else next = { kind, token: docToken, status: 'message', message: sourceMessage(answer) };
      // Only while that view still shows that document's source.
      const shown = sourceRef.current;
      if (shown === null || shown.kind !== kind || shown.token !== docToken) return;
      setSource(next);
      if (next.status === 'pending' && tries < PENDING_RETRIES)
        setTimeout(() => {
          if (run === sourceRun.current && pendingRead.current === kind && tokenRef.current === docToken && sourceRef.current?.status === 'pending') void readSource(kind, tries + 1);
        }, PENDING_RETRY_MS);
    },
    [tabId, load, setSource],
  );
  // A source view reads its source when shown, for a new document, and for a new URL in the same
  // document (an in-page move: the served HTML is the new URL's, and the page has likely changed).
  useEffect(() => {
    pendingRead.current = view === 'tree' ? null : view;
    if (view !== 'tree' && token !== null) void readSource(view);
  }, [view, token, tab.url, readSource]);
  useEffect(
    () => () => {
      pendingRead.current = null;
    },
    [],
  );

  const rows = useMemo(() => visibleRows(tree), [tree]);
  const tabKey = useMemo(() => tabStop(rows, focusKey), [rows, focusKey]);

  // The details are of the element its row names now: a row that went, or is another element's, takes them with it; one read
  // differently, or in another language by now, has them read again.
  useLayoutEffect(() => {
    if (details === null) return;
    const entry = tree.get(details.key);
    if (entry === undefined || entry.row.tag !== details.row.tag) dropDetails();
    else if ((entry.row !== details.row && !sameRow(entry.row, details.row)) || languageAt(tree, entry.path) !== details.lang) void readDetails(details.key, dropDetails);
  }, [tree, details]);

  // The hovered row gone (closed, read again, the tree replaced): its outline goes too.
  useEffect(() => {
    if (hovered.current !== null && !rows.some((row) => row.key === hovered.current)) outline(null);
  });

  // Focus follows the keyboard (and a revealed node) once its row is rendered.
  useEffect(() => {
    const asked = pendingFocus.current;
    if (asked === null) return;
    const row = rowRefs.current.get(asked.key);
    const free = asked.held() || document.activeElement === treeList.current;
    if (free && !row) return;
    pendingFocus.current = null;
    if (!free || !row) return;
    row.focus();
    row.scrollIntoView?.({ block: 'nearest' });
  }, [tree, focusKey, focusAsks]);

  const onTreeKey = (event: KeyboardEvent<HTMLUListElement>): void => {
    // Tree keys belong to the rows only.
    if (!(event.target instanceof HTMLElement) || event.target.getAttribute('role') !== 'treeitem') return;
    const action = treeKeyAction(event.key, rows, tabKey);
    if (action === null) return;
    event.preventDefault();
    chooses();
    if (action.type === 'focus') {
      setFocusKey(action.key);
      rowRefs.current.get(action.key)?.focus();
    } else if (action.type === 'expand') void expand(action.key);
    else if (action.type === 'collapse') collapse(action.key);
    else if (action.type === 'more') void showMore(action.key);
    else choose(action.key);
  };

  const canPick = isPicking || status === 'ready';
  const selectedPath = details && tree.get(details.key)?.path;
  // Keep the latest committed actions available to rows whose content
  // and tab stop have not changed since the user's last interaction.
  const actions: TreeActions = {
    choose,
    showMore,
    toggle(key, expandable, expanded) {
      chooses();
      if (expandable) void (expanded ? collapse(key) : expand(key));
    },
    setFocusKey,
    outline,
  };
  const rowActions = useRef(actions);
  useLayoutEffect(() => { rowActions.current = actions; });

  return (
    <div className="changes inspector" data-testid="inspector" data-state={status}>
      <div className="inspector-top">
        <div className="inspector-bar">
          <div className="seo-segmented sheet-segments" role="group" aria-label={INSPECTOR_LABELS.views}>
            {VIEWS.map((entry) => (
              <button key={entry.view} type="button" className="seo-segment" aria-pressed={view === entry.view} data-testid="inspector-view" data-view={entry.view} onClick={() => {
                  pendingFocus.current = null;
                  setView(entry.view);
                }}>
                {entry.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="panel-button panel-button-primary inspector-pick"
            data-testid={isPicking ? 'inspector-pick-cancel' : 'inspector-pick'}
            aria-disabled={canPick ? undefined : 'true'}
            aria-describedby={`${ids}-pick-note`}
            ref={pickRef}
            onClick={() => {
              if (!canPick) return;
              if (isPicking) void ipc.inspector.cancelPick.mutate({ tabId }).catch(() => false);
              else void startPick(tabId, tokenRef.current);
            }}
          >
            <PickGlyph />
            <span>{isPicking ? INSPECTOR_LABELS.cancelPick : INSPECTOR_LABELS.pick}</span>
          </button>
        </div>
        <KeptDetails id="inspector-pick" className="sheet-details" data-testid="inspector-pick-note">
          <summary id={`${ids}-pick-note`}>{INSPECTOR_LABELS.pickNote}</summary>
          {INSPECTOR_PICK_NOTE}
        </KeptDetails>
        {isPicking ? (
          <div className="changes-shot-selecting" role="status" aria-live="polite" data-testid="inspector-pick-hint">
            <span>{INSPECTOR_PICK_HINT}</span>
          </div>
        ) : null}
        <div className="inspector-picked">
          <p className="changes-status" role="status" aria-live="polite" data-testid="inspector-status">
            {announce}
          </p>
          {outlined && !isPicking ? (
            <button
              type="button"
              className="seo-action"
              data-testid="inspector-clear"
              onClick={() => {
                // It goes with the outline: its focus stays with the picker.
                pickRef.current?.focus();
                setOutlined(false);
                hovered.current = null;
                void ipc.inspector.clear.mutate({ tabId }).catch(() => null);
              }}
            >
              {INSPECTOR_LABELS.clear}
            </button>
          ) : null}
        </div>
      </div>
      {note !== null ? (
        <p className="changes-note" data-tone="warn" data-testid="inspector-note">
          {note}
        </p>
      ) : null}
      {status === 'refused' ? (
        <p className="changes-note" data-tone="warn" data-testid="inspector-refused">
          {message}
        </p>
      ) : status === 'loading' && !opened ? (
        <p className="changes-note">{INSPECTOR_LABELS.loading}</p>
      ) : view === 'tree' ? (
        <SheetCard>
          <form
            className="inspector-search"
            role="search"
            aria-label={INSPECTOR_LABELS.search}
            data-testid="inspector-search"
            onSubmit={(event) => {
              event.preventDefault();
              void runSearch();
            }}
          >
            <input
              className="inspector-search-query"
              type="search"
              spellCheck={false}
              autoComplete="off"
              aria-label={searchMode === 'text' ? 'Search element text' : 'Search by CSS selector'}
              placeholder={searchMode === 'text' ? 'Find text' : 'CSS selector'}
              title={searchMode === 'text' ? 'Try Contact us' : 'Try main h2'}
              maxLength={INSPECTOR_SEARCH_LIMITS.maxQueryChars}
              data-testid="inspector-search-query"
              value={searchQuery}
              onChange={(event) => {
                chooses();
                dropSearch();
                setSearchQuery(event.target.value);
              }}
            />
            <select
              className="inspector-search-mode"
              aria-label={INSPECTOR_LABELS.searchBy}
              data-testid="inspector-search-mode"
              value={searchMode}
              onChange={(event) => {
                chooses();
                dropSearch();
                setSearchMode(event.target.value === 'selector' ? 'selector' : 'text');
              }}
            >
              <option value="text">{INSPECTOR_LABELS.searchModeText}</option>
              <option value="selector">{INSPECTOR_LABELS.searchModeSelector}</option>
            </select>
            <button type="submit" className="inspector-search-run" aria-label={INSPECTOR_LABELS.searchRun} title={INSPECTOR_LABELS.searchRun} data-testid="inspector-search-run" aria-disabled={status !== 'ready' || searchQuery.trim() === '' ? 'true' : undefined}>
              <SearchIcon />
            </button>
          </form>
          <SearchResults search={search} onAgain={() => void runSearch()} onChoose={(match) => {
              dropDetails();
              setAnnounce('');
              void reveal(match.path, match.node.tag, chooses());
            }} />
          {/* While the page is read again it holds the focus of a row that went. */}
          <ul ref={treeList} className="inspector-tree" role="tree" aria-label={INSPECTOR_LABELS.tree} aria-busy={reading || undefined} tabIndex={reading ? -1 : undefined} data-testid="inspector-tree" onKeyDown={onTreeKey}>
            <InspectorRows
              tree={tree}
              selectedKey={details?.key}
              tabKey={tabKey}
              matching={search?.status === 'ok'}
              rowRefs={rowRefs}
              rowActions={rowActions}
            />
          </ul>
          <div className="inspector-selected">
            {details && selectedPath ? (
              <ol className="inspector-path" aria-label={INSPECTOR_LABELS.path} data-testid="inspector-path">
                {pathSteps(tree, selectedPath).map((step, i) => (
                  <li key={i}>
                    <bdi>{step}</bdi>
                  </li>
                ))}
              </ol>
            ) : null}
            <NodeDetails reading={reading} details={details} shown={shown} onShown={setShown} />
          </div>
        </SheetCard>
      ) : (
        <SourceView key={`${view}:${source?.token ?? ''}`} tabId={tabId} kind={view} source={source !== null && source.kind === view ? source : null} onReadAgain={() => void readSource(view)} />
      )}
    </div>
  );
}

interface TreeActions {
  readonly choose: (key: string) => void;
  readonly showMore: (key: string) => Promise<void>;
  readonly toggle: (key: string, expandable: boolean, expanded: boolean) => void;
  readonly setFocusKey: (key: string) => void;
  readonly outline: (key: string | null) => void;
}

// A query edit only changes the listing when it clears search results.
// In that case, reconsider which closed rows may show earlier link counts.
const InspectorRows = memo(function InspectorRows({ tree, selectedKey, tabKey, matching, rowRefs, rowActions }: {
  readonly tree: Tree;
  readonly selectedKey: string | undefined;
  readonly tabKey: string;
  readonly matching: boolean;
  readonly rowRefs: RefObject<Map<string, HTMLLIElement>>;
  readonly rowActions: RefObject<TreeActions>;
}) {
  const ids = useId();
  /** One ref callback per row key (stable, so React calls it only when the row mounts or unmounts). */
  const refCallbacks = useRef(new Map<string, (el: HTMLLIElement | null) => void>());
  const refFor = (key: string): ((el: HTMLLIElement | null) => void) => {
    let callback = refCallbacks.current.get(key);
    if (!callback) {
      callback = (el) => {
        if (el) rowRefs.current.set(key, el);
        else {
          rowRefs.current.delete(key);
          refCallbacks.current.delete(key);
        }
      };
      refCallbacks.current.set(key, callback);
    }
    return callback;
  };

  const renderItem = (key: string, level: number) => {
    const entry = tree.get(key);
    if (!entry) return null;
    const expandable = entry.row.childElementCount > 0;
    const expanded = expandable && entry.expanded;
    const more = moreKey(key);
    return (
      <InspectorItem
        key={key}
        path={key}
        level={level}
        row={entry.row}
        expanded={expanded}
        selected={selectedKey === key}
        tabStop={tabKey === key}
        previewId={`${ids}-preview-${key || 'root'}`}
        showCounts={!expanded && !matching && !selectedKey?.startsWith(`${key}.`)}
        itemRef={refFor(key)}
        actions={rowActions}
      >
        {expanded && entry.kids ? (
          <ul role="group" className="inspector-group">
            {entry.kids.map((kid) => renderItem(kid, level + 1))}
            {entry.more ? (
              <li
                key={more}
                role="treeitem"
                className="inspector-item inspector-more"
                aria-level={level + 1}
                tabIndex={tabKey === more ? 0 : -1}
                data-testid="inspector-show-more"
                data-path={more}
                ref={refFor(more)}
                onFocus={(event) => {
                  if (event.target !== event.currentTarget) return;
                  rowActions.current.setFocusKey(more);
                }}
                onClick={() => void rowActions.current.showMore(key)}
              >
                <span className="inspector-row inspector-more-row">{INSPECTOR_LABELS.showMore}</span>
              </li>
            ) : null}
          </ul>
        ) : null}
      </InspectorItem>
    );
  };
  return renderItem(ROOT_KEY, 1);
});

interface InspectorItemProps {
  readonly path: string;
  readonly level: number;
  readonly row: InspectorChild;
  readonly expanded: boolean;
  readonly selected: boolean;
  readonly tabStop: boolean;
  readonly previewId: string;
  readonly showCounts: boolean;
  readonly itemRef: Ref<HTMLLIElement>;
  readonly actions: RefObject<TreeActions>;
  readonly children: ReactNode;
}

// Each listing can have hundreds of siblings. Typing a query or moving
// focus between two of them leaves the others' labels and handlers alone.
const InspectorItem = memo(function InspectorItem({
  path: key, level, row, expanded, selected, tabStop, previewId, showCounts, itemRef, actions, children,
}: InspectorItemProps) {
  const expandable = row.childElementCount > 0;
  const label = `<${rowLabel(row)}>`;
  // How many links are inside is not said beside them, nor beside what was read of them at another moment.
  const mark = rowMark(row, showCounts);
  const preview = rowPreview(row);
  return (
    <li
      role="treeitem"
      className="inspector-item"
      aria-level={level}
      aria-expanded={expandable ? expanded : undefined}
      aria-selected={selected}
      aria-describedby={preview !== '' ? previewId : undefined}
      tabIndex={tabStop ? 0 : -1}
      data-testid="inspector-row"
      data-path={key}
      data-tag={row.tag}
      ref={itemRef}
      onFocus={(event) => {
        if (event.target !== event.currentTarget) return;
        actions.current.setFocusKey(key);
        actions.current.outline(key);
      }}
      onBlur={(event) => {
        if (event.target !== event.currentTarget) return;
        actions.current.outline(null);
      }}
    >
      <span
        className="inspector-row"
        data-selected={selected}
        onClick={() => actions.current.choose(key)}
        onMouseEnter={() => actions.current.outline(key)}
        onMouseLeave={() => actions.current.outline(null)}
      >
        <span
          className="inspector-twisty"
          data-open={expanded}
          data-leaf={!expandable}
          aria-hidden="true"
          data-testid="inspector-twisty"
          onClick={(event) => {
            event.stopPropagation();
            actions.current.toggle(key, expandable, expanded);
          }}
        >
          {expandable ? <ChevronIcon /> : null}
        </span>
        <span className="inspector-tag">{label}</span>
        {row.shadow ? <span className="inspector-shadow">{INSPECTOR_LABELS.shadow}</span> : null}
        {preview !== '' ? (
          <bdi className="inspector-preview" dir="auto" id={previewId} aria-hidden="true">
            {preview}
          </bdi>
        ) : null}
        <RowMark mark={mark} />
      </span>
      {children}
    </li>
  );
});

/** What a row says for search, at its end: a warning with its mark. */
function RowMark({ mark }: { readonly mark: ReturnType<typeof rowMark> }) {
  if (mark === null) return null;
  return (
    <span className="inspector-mark" data-testid="inspector-mark" data-warn={mark.warn}>
      {mark.warn ? <StatusMark status="warning" /> : null}
      <bdi>{mark.text}</bdi>
    </span>
  );
}

/** What a search found, and what it left out: the elements that match but the tree cannot name, and the page it did not read. */
function searchSaid({ matches, more, inPart, tooDeep, old }: Extract<Search, { status: 'ok' }>): string {
  const deep = tooDeep ? [INSPECTOR_LABELS.searchTooDeep] : [];
  if (matches.length > 0) {
    const count = `${matches.length} ${matches.length === 1 ? 'match' : 'matches'}${old ? ` ${INSPECTOR_LABELS.searchThen}` : ''}`;
    return [count, ...(more ? [INSPECTOR_LABELS.searchMore] : []), ...(inPart ? [INSPECTOR_LABELS.searchInPart] : []), ...deep].join(' · ');
  }
  const part = more || inPart;
  const said = tooDeep ? [...deep, ...(part ? [INSPECTOR_LABELS.searchStopped] : [])].join(' · ') : part ? INSPECTOR_LABELS.searchNoneInPart : INSPECTOR_LABELS.searchNone;
  return old ? `${INSPECTOR_LABELS.searchNoneThen} ${said}` : said;
}

function SearchResults({ search, onAgain, onChoose }: { readonly search: Search | null; readonly onAgain: () => void; readonly onChoose: (match: InspectorSearchMatch) => void }) {
  if (search === null) return null;
  if (search.status === 'loading') return <p className="changes-note inspector-search-said">{INSPECTOR_LABELS.loading}</p>;
  if (search.status === 'refused')
    return (
      <p className="changes-note inspector-search-said" data-tone="warn" role="status" data-testid="inspector-search-status">
        {search.message}
      </p>
    );
  return (
    <>
      <div className="changes-note inspector-search-said">
        <p role="status" data-testid="inspector-search-status">
          {searchSaid(search)}
        </p>
        {search.old ? (
          <button type="button" className="seo-action" data-testid="inspector-search-again" onClick={onAgain}>
            {INSPECTOR_LABELS.searchAgain}
          </button>
        ) : null}
      </div>
      {search.matches.length > 0 ? (
        <ul className="inspector-matches" aria-label={INSPECTOR_LABELS.searchResults} data-testid="inspector-search-results">
          {search.matches.map((match) => {
            const row = match.node;
            return (
              <li key={pathKey(match.path)}>
                <button type="button" className="inspector-row inspector-match" data-testid="inspector-search-match" data-path={pathKey(match.path)} data-tag={row.tag} onClick={() => onChoose(match)}>
                  <span className="inspector-tag">{`<${rowLabel(row)}>`}</span>
                  {rowPreview(row) !== '' ? (
                    <bdi className="inspector-preview" dir="auto">
                      {rowPreview(row)}
                    </bdi>
                  ) : null}
                  <RowMark mark={rowMark(row, false)} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </>
  );
}

/** A source view: what it is, Copy source, Read again, find in source and the numbered rows (a page at a time). */
function SourceView({ tabId, kind, source, onReadAgain }: { readonly tabId: number; readonly kind: InspectorSourceKind; readonly source: Source | null; readonly onReadAgain: () => void }) {
  const ids = useId();
  const text = source?.status === 'ok' ? source.text : null;
  const listing = useMemo(() => (text === null ? null : sourceRows(text)), [text]);
  const total = listing?.rows.length ?? 0;
  const [win, setWin] = useState<RowWindow>(() => firstWindow(total));
  // Another reading of the source starts at its top.
  useEffect(() => {
    setWin(firstWindow(listing?.rows.length ?? 0));
  }, [listing]);
  const [find, setFind] = useState('');
  const [at, setAt] = useState<number | null>(null);
  /** What the last Copy answered: of the reading `of`, or (`null`) that the reading is not the page's any more. */
  const [copied, setCopied] = useState<{ readonly of: number | null; readonly text: string } | null>(null);
  const shownRef = useRef<number | null>(null);
  shownRef.current = source?.status === 'ok' ? source.ref : null;
  const listRef = useRef<HTMLOListElement | null>(null);
  // One more than is listed is looked for: whether there are more is known, not guessed from a full list.
  const found = useMemo(() => (listing === null ? [] : findRows(text ?? '', listing.rows, find, INSPECTOR_SOURCE_VIEW.maxFindMatches + 1)), [text, listing, find]);
  const matches = useMemo(() => found.slice(0, INSPECTOR_SOURCE_VIEW.maxFindMatches), [found]);
  const current = at === null || matches.length === 0 ? null : matches[Math.min(at, matches.length - 1)]!;

  /** Moves to the next (or previous) match; a match outside the rendered window renders the rows around it instead. */
  const step = (by: 1 | -1): void => {
    if (matches.length === 0) return;
    const next = at === null ? (by === 1 ? 0 : matches.length - 1) : (Math.min(at, matches.length - 1) + by + matches.length) % matches.length;
    setAt(next);
    setWin((shown) => windowAround(shown, matches[next]!, total));
  };
  // The current match is scrolled into view once rendered.
  useEffect(() => {
    if (current === null) return;
    listRef.current?.querySelector(`[data-row="${current}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [current, win]);

  /** Copy source: main writes the text it answered under this view's `ref`; if the page changed since, the source is read again. */
  const copy = async (): Promise<void> => {
    if (source === null || source.status !== 'ok') return;
    setCopied(null);
    const { ref } = source;
    const answer = await ipc.inspector.copySource.mutate({ tabId, docToken: source.token, kind, ref }).catch(() => null);
    // Another reading is shown by now: this is not its answer.
    if (shownRef.current !== ref) return;
    const stale = answer !== null && answer.status === 'refused' && answer.reason === 'stale';
    setCopied({ of: stale ? null : ref, text: answer?.status === 'copied' ? INSPECTOR_LABELS.sourceCopied : sourceMessage(answer) });
    if (stale) onReadAgain();
  };

  return (
    <section className="inspector-source" aria-label={kind === 'rendered' ? INSPECTOR_LABELS.viewRendered : INSPECTOR_LABELS.viewServed} data-testid="inspector-source" tabIndex={-1} data-kind={kind} data-state={source?.status ?? 'loading'}>
      <p className="changes-note">{INSPECTOR_SOURCE_NOTES[kind]}</p>
      <div className="inspector-source-actions">
        <button type="button" className="seo-action" data-testid="inspector-copy-source" aria-disabled={source?.status !== 'ok'} onClick={() => void copy()}>
          {INSPECTOR_LABELS.copySource}
        </button>
        <button type="button" className="seo-action" data-testid="inspector-read-source" aria-disabled={source?.status === 'loading'} onClick={() => source?.status !== 'loading' && onReadAgain()}>
          {INSPECTOR_LABELS.readSource}
        </button>
      </div>
      <p className="changes-status" role="status" aria-live="polite" data-testid="inspector-source-status">
        {copied !== null && (copied.of === null || copied.of === shownRef.current) ? copied.text : ''}
      </p>
      {source === null || source.status === 'loading' ? (
        <p className="changes-note">{INSPECTOR_LABELS.loading}</p>
      ) : source.status === 'pending' ? (
        <p className="changes-note" data-testid="inspector-source-message">
          {INSPECTOR_LABELS.servedPending}
        </p>
      ) : source.status === 'message' ? (
        <p className="changes-note" data-tone="warn" data-testid="inspector-source-message">
          {source.message}
        </p>
      ) : listing === null ? null : (
        <>
          <form
            className="inspector-find"
            role="search"
            aria-label={INSPECTOR_LABELS.findInSource}
            onSubmit={(event) => {
              event.preventDefault();
              step(1);
            }}
          >
            <input
              className="projects-input"
              type="search"
              spellCheck={false}
              autoComplete="off"
              aria-label={INSPECTOR_LABELS.findInSource}
              aria-describedby={`${ids}-find-count`}
              placeholder={INSPECTOR_LABELS.findInSource}
              maxLength={INSPECTOR_SOURCE_VIEW.maxFindChars}
              data-testid="inspector-find"
              value={find}
              onChange={(event) => {
                setFind(event.target.value);
                setAt(null);
              }}
            />
            <button type="button" className="seo-action" aria-label={INSPECTOR_LABELS.findPrevious} data-testid="inspector-find-previous" disabled={matches.length === 0} onClick={() => step(-1)}>
              ↑
            </button>
            <button type="submit" className="seo-action" aria-label={INSPECTOR_LABELS.findNext} data-testid="inspector-find-next" disabled={matches.length === 0}>
              ↓
            </button>
            <span className="inspector-find-count" id={`${ids}-find-count`} data-testid="inspector-find-count">
              {find.trim() === '' ? '' : matches.length === 0 ? (source.truncated || listing.cut ? INSPECTOR_LABELS.findNoneInPart : INSPECTOR_LABELS.findNone) : `${at === null ? 0 : Math.min(at, matches.length - 1) + 1} / ${found.length > matches.length || source.truncated || listing.cut ? `${matches.length.toLocaleString('en-US')}+` : matches.length}`}
            </span>
          </form>
          {source.truncated ? (
            <p className="changes-note" data-tone="warn" data-testid="inspector-source-truncated">
              {INSPECTOR_LABELS.sourceTruncated}
            </p>
          ) : null}
          {listing.cut ? <p className="changes-note">{INSPECTOR_LABELS.sourceRowsCut}</p> : null}
          {win.start > 0 ? (
            <button type="button" className="seo-action inspector-more-lines" data-testid="inspector-earlier-lines" onClick={() => setWin((shown) => extendWindow(shown, 'before', total))}>
              {INSPECTOR_LABELS.showEarlierLines}
            </button>
          ) : null}
          <SourceLines rows={listing.rows} start={win.start} end={win.end} matches={matches} current={current} listRef={listRef} />
          {win.end < total ? (
            <button type="button" className="seo-action inspector-more-lines" data-testid="inspector-more-lines" onClick={() => setWin((shown) => extendWindow(shown, 'after', total))}>
              {INSPECTOR_LABELS.showMoreLines}
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}

/**
 * A source's rows as a numbered list: each row's text is React text in `<bdi dir="auto">` (the
 * page's markup is never markup here), only the window `start`–`end` (`data-row` is the row's index
 * in the whole source); rows holding the find query are marked (`data-match`), the current one
 * `aria-current`. Memoised: typing elsewhere re-renders nothing here.
 */
export const SourceLines = memo(function SourceLines({
  rows,
  start,
  end,
  matches,
  current,
  listRef,
}: {
  readonly rows: readonly SourceRow[];
  readonly start: number;
  readonly end: number;
  readonly matches: readonly number[];
  readonly current: number | null;
  readonly listRef?: Ref<HTMLOListElement>;
}) {
  const marked = useMemo(() => new Set(matches), [matches]);
  return (
    <ol className="inspector-source-lines" tabIndex={0} aria-label={INSPECTOR_LABELS.sourceLines} data-testid="inspector-source-lines" ref={listRef}>
      {rows.slice(start, end).map((row, offset) => {
        const i = start + offset;
        return (
          <li key={i} className="inspector-source-row" data-testid="inspector-source-row" data-row={i} data-line={row.line ?? undefined} data-match={marked.has(i) ? 'true' : undefined} aria-current={current === i ? 'true' : undefined}>
            <span className="inspector-source-no" aria-hidden="true">
              {row.line ?? ''}
            </span>
            <bdi dir="auto">{row.text}</bdi>
          </li>
        );
      })}
    </ol>
  );
});

type DetailsShown = { readonly attributes: boolean; readonly styles: boolean };

function NodeDetails({ reading, details, shown, onShown }: { readonly reading: boolean; readonly details: Details | null; readonly shown: DetailsShown; readonly onShown: (shown: DetailsShown) => void }) {
  const ids = useId();
  if (details === null) return <p className="changes-note">{reading ? INSPECTOR_LABELS.loading : INSPECTOR_LABELS.empty}</p>;
  if (details.status === 'loading') return <p className="changes-note">{INSPECTOR_LABELS.loading}</p>;
  if (details.status === 'refused')
    return (
      <p className="changes-note" data-tone="warn" data-testid="inspector-details-refused">
        {details.message}
      </p>
    );
  const { node, row } = details;
  return (
    <section className="inspector-details" aria-label={INSPECTOR_LABELS.details} data-testid="inspector-details" data-tag={node.tag}>
      <Facts label={INSPECTOR_LABELS.seo} rows={seoRows(node)} testId="inspector-seo" />
      <Facts label={INSPECTOR_LABELS.details} rows={[...(row.textPreview === '' ? [] : [['Text', row.textPreview] as FactRow]), ...summaryRows(node)]} testId="inspector-summary" />
      <div className="inspector-more-facts">
        <button type="button" className="seo-action" aria-expanded={shown.attributes} aria-controls={`${ids}-attributes`} data-testid="inspector-attributes-toggle" onClick={() => onShown({ ...shown, attributes: !shown.attributes })}>
          {`${INSPECTOR_LABELS.attributes} · ${node.attributes.length}${node.attributesMore ? '+' : ''}`}
        </button>
        <button type="button" className="seo-action" aria-expanded={shown.styles} aria-controls={`${ids}-styles`} data-testid="inspector-styles-toggle" onClick={() => onShown({ ...shown, styles: !shown.styles })}>
          {INSPECTOR_LABELS.styles}
        </button>
      </div>
      <div id={`${ids}-attributes`} hidden={!shown.attributes}>
        {node.attributes.length === 0 ? (
          <p className="changes-note">{INSPECTOR_LABELS.noAttributes}</p>
        ) : (
          <table className="inspector-table" data-testid="inspector-attributes">
            <caption className="visually-hidden">{INSPECTOR_LABELS.attributes}</caption>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Value</th>
              </tr>
            </thead>
            <tbody>
              {node.attributes.map((attribute, i) => (
                <tr key={`${i}:${attribute.name}`}>
                  <th scope="row">
                    <bdi dir="ltr">{attribute.name}</bdi>
                  </th>
                  <td>
                    <bdi dir="auto">{attribute.value}</bdi>
                    {attribute.truncated ? <span className="inspector-cut">(cut)</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {node.attributesMore ? <p className="changes-note">More attributes are not listed.</p> : null}
      </div>
      <div id={`${ids}-styles`} hidden={!shown.styles}>
        <Facts label={INSPECTOR_LABELS.styles} rows={node.styles.map((style) => [style.name, style.value])} testId="inspector-styles" />
      </div>
    </section>
  );
}

function Facts({ label, rows, testId }: { readonly label: string; readonly rows: readonly FactRow[]; readonly testId: string }) {
  return (
    <div role="group" aria-label={label}>
      <dl className="inspector-facts" data-testid={testId}>
        {rows.map(([name, value, tone], i) => (
          <div key={`${i}:${name}`} className="inspector-fact" data-name={name}>
            <dt>{name}</dt>
            <dd>
              {tone === 'warn' ? (
                <span className="seo-pill" data-tone="warn">
                  {value}
                </span>
              ) : (
                <bdi dir="auto">{value}</bdi>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
