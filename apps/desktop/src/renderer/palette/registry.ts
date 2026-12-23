import type { SeoAudit, SeoAuditResponse } from '@app/seo-core';
// Type-only from browser.spec (its Zod schemas must stay out of this bundle: strict Trusted Types).
import type { BrowserState, TabState } from '@app/specs/browser.spec';
import { PALETTE_ACTION_ID_MAX, PALETTE_ACTION_ID_PATTERN, PALETTE_GROUPS, type PaletteGroupId } from '@app/specs/command-palette.spec';
import type { SeoPanelId } from '@app/specs/seo-sidebar.spec';

// The command palette's action registry (spec `command-palette.spec.ts`, Registration API;
// acceptance `command-palette.feature.md`, Registry). Pure: no React, no IPC. Features register
// their actions here with one call (`registerPaletteActions`), at module load; the palette asks the
// registry for the actions available in the current context each time it renders its list.

/** Glyphs the palette draws for an action (`palette/icons.tsx`); without one, its group's. */
export const PALETTE_ICON_NAMES = [
  'panel',
  'panel-overview',
  'panel-on-page',
  'panel-content',
  'render-profile',
  'panel-links',
  'panel-images',
  'panel-social',
  'panel-schema',
  'panel-indexability',
  'panel-speed',
  'panel-compliance',
  'panel-javascript',
  'panel-serp',
  'panel-visibility',
  'panel-search-console',
  'sidebar',
  'highlight',
  'audit',
  'accessibility',
  'copy',
  'code',
  'external',
  'robot',
  'sitemap',
  'reload',
  'stop',
  'back',
  'forward',
  'zoom-in',
  'zoom-out',
  'zoom-reset',
  'tab-new',
  'tab-close',
  'tab-switch',
  'settings',
  'clear',
  'panel-changes',
  'panel-inspector',
] as const;
export type PaletteIconName = (typeof PALETTE_ICON_NAMES)[number];

/** A shortcut in the spec notation (`Mod+Shift+R`), or one per platform. */
export type PaletteShortcut = string | { readonly mac: string; readonly other: string };

/** Chrome-side commands handlers may use (the chrome owns the sidebar's state). */
export interface PaletteChrome {
  /** Opens the SEO sidebar on `panel`; `focus` moves keyboard focus to that panel's rail item. */
  openPanel(panel: SeoPanelId, options?: { readonly focus?: boolean }): void;
  setSidebarOpen(open: boolean): void;
}

/** What predicates and handlers see: the browser state, the active tab, its shown audit, the sidebar. */
export interface PaletteContext {
  readonly state: BrowserState | null;
  /** The active tab (`undefined` before the first state). */
  readonly tab: TabState | undefined;
  /** The active tab's audit as the sidebar shows it (`null`: an empty tab, or none yet). */
  readonly audit: SeoAuditResponse | null;
  readonly sidebarOpen: boolean;
  readonly chrome: PaletteChrome;
}

/** A request to open the SEO sidebar on a panel (`PaletteChrome.openPanel`); `seq` makes each one new. */
export interface PanelJump {
  readonly panel: SeoPanelId;
  readonly focus: boolean;
  readonly seq: number;
}

/**
 * A question the palette asks, inline, before running an action (an "Open in" tool's first use of a
 * host): `message`, an optional `note`, and the button that runs it. The run then gets the question the
 * user said yes to, so it can act on exactly that; going back runs nothing.
 */
export interface PaletteConfirm {
  readonly message: string;
  readonly note?: string | null;
  readonly confirmLabel: string;
  /** What else the question is about, for the run to hand to main (a search's words). A question whose words or subject would now differ is out of date and closes. */
  readonly subject?: string;
}

/** What the preview pane shows of an action beside its description. */
export type PalettePreview =
  /** A value now and after, and their places on the scale of values frost steps through (`-1`: off it). */
  | { readonly kind: 'change'; readonly before: string; readonly after: string; readonly scale: readonly string[]; readonly now: number; readonly next: number }
  /** Text that would be copied (page text: rendered inert and bidi-isolated). `cut`: only its start is shown; `partial`: frost read only part of the source, so the copy is short too. */
  | { readonly kind: 'text'; readonly text: string; readonly cut: boolean; readonly partial?: true };

/**
 * A handler's answer: a short status line (frost's own words) to show after the palette closed, or nothing.
 * `refused`: the line of one that opened nothing after all, so focus goes back where it was (`PaletteAction.focus`).
 */
export type PaletteOutcome = string | { readonly refused: string } | null | undefined | void;

export interface PaletteAction {
  /** Unique and stable (recent actions are stored by id): `PALETTE_ACTION_ID_PATTERN`. */
  readonly id: string;
  /** frost's own words, never page text. */
  readonly label: string;
  readonly group: PaletteGroupId;
  /** What running it does, in a sentence: true on every platform and in every state it is offered in. */
  readonly description: string | ((ctx: PaletteContext) => string);
  /** More words the search matches (ranked below a label match). */
  readonly keywords?: readonly string[];
  readonly icon?: PaletteIconName;
  readonly shortcut?: PaletteShortcut;
  /** What this run would change or copy, or `null`. */
  readonly preview?: (ctx: PaletteContext) => PalettePreview | null;
  /** The shortcut that puts back what it changed, or `null`. */
  readonly undo?: (ctx: PaletteContext) => PaletteShortcut | null;
  /** More about this run (a host, what is sent, a value): rendered as inert, bidi-isolated text. */
  readonly detail?: (ctx: PaletteContext) => string | null;
  /**
   * `restore` (the default): closing the palette puts focus back where it was before the handler
   * runs. `handler`: the handler moves focus itself (a new tab, a panel jump), so nothing is restored.
   */
  readonly focus?: 'restore' | 'handler';
  /** A question to ask first, or `null` to run at once (see `PaletteConfirm`). */
  readonly confirm?: (ctx: PaletteContext) => PaletteConfirm | null;
  /** Whether it is offered now; without one, always. A predicate that throws leaves it out. */
  readonly available?: (ctx: PaletteContext) => boolean;
  /** `answered`: the question the user just said yes to; none when nothing was asked. */
  readonly run: (ctx: PaletteContext, answered?: PaletteConfirm | null) => PaletteOutcome | Promise<PaletteOutcome>;
}

/** What `register` takes: an action, or a function answering the actions for the current context. */
export type PaletteSource = PaletteAction | ((ctx: PaletteContext) => readonly PaletteAction[]);

export interface PaletteRegistry {
  /** Registers `sources` (in order); answers a function that unregisters exactly them. Throws on a bad or duplicate static action. */
  register(...sources: PaletteSource[]): () => void;
  /** The actions available in `ctx`, in registration order (dynamic sources expanded in place). */
  resolve(ctx: PaletteContext): PaletteAction[];
  /** The ids of every registered static action. */
  ids(): string[];
  /** Calls `listener` whenever an availability input outside the context changed (a watcher's `invalidate`); answers the unsubscribe. */
  subscribe(listener: () => void): () => void;
  /** Changes with every `invalidate` and with the first `subscribe`: a snapshot for `useSyncExternalStore`. */
  version(): number;
  /**
   * Registers an availability input: `start(invalidate)` runs while at least one listener is subscribed
   * (an open palette), and answers its stop; nothing is watched while the palette is closed.
   */
  watch(start: (invalidate: () => void) => () => void): () => void;
}

const GROUP_IDS: ReadonlySet<string> = new Set(PALETTE_GROUPS.map((group) => group.id));

/** Why `action` is not a well-formed action, or `null`. */
function problem(action: PaletteAction): string | null {
  if (typeof action !== 'object' || action === null) return 'not an action';
  if (typeof action.id !== 'string' || action.id.length > PALETTE_ACTION_ID_MAX || !PALETTE_ACTION_ID_PATTERN.test(action.id)) return `bad id ${JSON.stringify(action.id)}`;
  if (typeof action.label !== 'string' || action.label.trim() === '') return `${action.id}: empty label`;
  if (!GROUP_IDS.has(action.group)) return `${action.id}: unknown group ${JSON.stringify(action.group)}`;
  if (typeof action.description !== 'function' && (typeof action.description !== 'string' || action.description.trim() === '')) return `${action.id}: no description`;
  if (typeof action.run !== 'function') return `${action.id}: no handler`;
  return null;
}

/** Whether `action` is offered in `ctx` (a throwing predicate: no). */
function isAvailable(action: PaletteAction, ctx: PaletteContext): boolean {
  if (!action.available) return true;
  try {
    return action.available(ctx) === true;
  } catch {
    return false;
  }
}

export function createPaletteRegistry(): PaletteRegistry {
  // Each registration keeps its own entry, so unregistering removes exactly what it added.
  const entries: { readonly source: PaletteSource }[] = [];

  const staticIds = (): Set<string> => {
    const ids = new Set<string>();
    for (const { source } of entries) if (typeof source !== 'function') ids.add(source.id);
    return ids;
  };

  const listeners = new Set<() => void>();
  const watchers = new Map<(invalidate: () => void) => () => void, (() => void) | null>();
  let version = 0;
  const invalidate = () => {
    version += 1;
    for (const listener of [...listeners]) listener();
  };
  // A watcher that throws never breaks the palette (like a predicate or a source): a failed start has
  // nothing to stop, and a failed stop leaves the other watchers still stopped. Each start gets its own
  // `invalidate`, so two watchers subscribing it to one store never collapse into one entry.
  const begin = (start: (invalidate: () => void) => () => void): (() => void) | null => {
    try {
      return start(() => invalidate());
    } catch {
      return null;
    }
  };
  const end = (stop: (() => void) | null | undefined): void => {
    try {
      stop?.();
    } catch {
      // Contained: the watcher's own teardown failed, nothing else depends on it.
    }
  };

  return {
    register(...sources) {
      const taken = staticIds();
      for (const source of sources) {
        if (typeof source === 'function') continue;
        const bad = problem(source);
        if (bad !== null) throw new Error(`command palette: ${bad}`);
        if (taken.has(source.id)) throw new Error(`command palette: ${source.id} is already registered`);
        taken.add(source.id);
      }
      const added = sources.map((source) => ({ source }));
      entries.push(...added);
      return () => {
        for (const entry of added) {
          const at = entries.indexOf(entry);
          if (at >= 0) entries.splice(at, 1);
        }
      };
    },

    resolve(ctx) {
      const seen = staticIds();
      const out: PaletteAction[] = [];
      for (const { source } of entries) {
        if (typeof source !== 'function') {
          if (isAvailable(source, ctx)) out.push(source);
          continue;
        }
        let produced: readonly PaletteAction[];
        try {
          produced = source(ctx);
        } catch {
          continue;
        }
        if (!Array.isArray(produced)) continue;
        for (const action of produced) {
          // A dynamic action never takes an id another action has, and a malformed one is dropped.
          if (problem(action) !== null || seen.has(action.id)) continue;
          seen.add(action.id);
          if (isAvailable(action, ctx)) out.push(action);
        }
      }
      return out;
    },

    ids: () => [...staticIds()],

    subscribe(listener) {
      listeners.add(listener);
      // An answer that landed between a render and this subscribe changed an input unseen: moving `version`
      // makes `useSyncExternalStore`'s check after subscribing resolve again.
      if (listeners.size === 1) version += 1;
      if (listeners.size === 1) for (const start of watchers.keys()) watchers.set(start, begin(start));
      return () => {
        if (!listeners.delete(listener) || listeners.size > 0) return;
        for (const [start, stop] of watchers) {
          end(stop);
          watchers.set(start, null);
        }
      };
    },

    version: () => version,
    watch(start) {
      // Like `register`, a duplicate is a programming error: it would overwrite (and leak) the stop.
      if (watchers.has(start)) throw new Error('palette watch: this start is already registered');
      watchers.set(start, listeners.size > 0 ? begin(start) : null);
      let watching = true;
      return () => {
        if (!watching) return;
        watching = false;
        end(watchers.get(start));
        watchers.delete(start);
      };
    },
  };
}

/** The app's one registry: the palette lists what is registered here. */
export const paletteRegistry: PaletteRegistry = createPaletteRegistry();

/**
 * Registers actions with the palette (see `command-palette.spec.ts`, Registration API): call it once
 * at module load in the feature's own file. Answers a function that unregisters them.
 */
export function registerPaletteActions(...sources: PaletteSource[]): () => void {
  return paletteRegistry.register(...sources);
}

/** Registers an availability input with the palette (`PaletteRegistry.watch`); answers the unwatch. */
export function watchPaletteInputs(start: (invalidate: () => void) => () => void): () => void {
  return paletteRegistry.watch(start);
}

/** The ready audit in `ctx`, or `null`. */
export function readyAudit(ctx: PaletteContext): SeoAudit | null {
  return ctx.audit?.status === 'ready' ? ctx.audit.audit : null;
}
