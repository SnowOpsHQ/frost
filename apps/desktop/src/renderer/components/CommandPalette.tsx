import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type FocusEvent, type KeyboardEvent, type RefObject } from 'react';
import type { SeoAuditResponse } from '@app/seo-core';
// Type-only from browser.spec (its Zod schemas must stay out of this bundle: strict Trusted Types).
import type { BrowserState, TabState } from '@app/specs/browser.spec';
import {
  OPEN_IN_BACK_LABEL,
  PALETTE_CONFIRM_STALE_MESSAGE,
  PALETTE_EMPTY_MESSAGE,
  PALETTE_FAILED_MESSAGE,
  PALETTE_GROUPS,
  PALETTE_PREVIEW_CUT_NOTE,
  PALETTE_QUERY_MAX_CHARS,
  PALETTE_SCROLL_HINT,
  PALETTE_STATUS_MS,
  PALETTE_TOO_SHORT_MESSAGE,
} from '@app/specs/command-palette.spec';
import { findCoveredMessage } from '@app/specs/browser-polish.spec';
import type { SeoPanelId } from '@app/specs/seo-sidebar.spec';
import { coveringSheet } from '../covering-sheet';
import { useSeqChange } from '../hooks/useSeqChange';
import { actions } from '../ipc';
import { builtinPaletteSources } from '../palette/builtins';
import { createConsentStore } from '../palette/consent';
import { PaletteIcon, PaletteMark, SearchGlyph } from '../palette/icons';
import { paletteKey, resolveActive, shortcutLabel } from '../palette/keys';
import { closesForFullscreen, columnContentHeight, paletteFits } from '../palette/layout';
import { paletteSections, rankActions, relatedActions, type RankedAction } from '../palette/match';
import { pushRecent, readRecents, writeRecents } from '../palette/recents';
import { focusFell, pageFocus } from '../page-focus';
import { paletteRegistry, registerPaletteActions, type PaletteAction, type PaletteConfirm, type PaletteContext, type PalettePreview, type PanelJump } from '../palette/registry';
import { isolatedTooltip } from '../seo-view';
import { exportPaletteSources } from '../export-palette';
import '../command-palette.css';

// The command palette (spec `command-palette.spec.ts`; acceptance `command-palette.feature.md`).
// Main opens it (Mod+K is reserved in `before-input-event`, View › Command Palette…) by bumping
// `BrowserState.commandPalette.seq`. While open it is a sheet at the top of the page column: the page
// area below shrinks and main lays the tab's view out below the sheet (the view is drawn above the
// chrome's DOM, so the palette must never be where the view is). ARIA combobox + listbox, fully
// keyboard-driven; no network requests; every string is React text (page text bidi-isolated).
// The active option is kept as an action id, so a list that changes under it never makes Enter run
// another action. An action may ask first ("Open in": once per destination host), as an inline step.
// It never opens in a page column too short to show it, and closes when the page goes fullscreen.

// The built-ins, registered like any feature's actions (once per module instance); "Open in" keeps
// its per-host answers in the chrome's own localStorage (a preference, not browsing data).
const unregisterBuiltins = registerPaletteActions(...builtinPaletteSources(actions, createConsentStore(storage())));
import.meta.hot?.dispose(unregisterBuiltins);
// Phase 11 Task 1 (`seo-exports.feature.md`): the SEO table exports, written by main.
const unregisterExports = registerPaletteActions(...exportPaletteSources(actions));
import.meta.hot?.dispose(unregisterExports);

const MAC = /\bMac/.test(navigator.userAgent);
const GROUP_LABELS: Readonly<Record<string, string>> = Object.fromEntries(PALETTE_GROUPS.map((g) => [g.id, g.label]));

/** The chrome's own `localStorage`; `null` if it cannot be reached. */
function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** A subscription to nothing: the palette listens for changes only while open. */
const subscribeNothing = () => () => undefined;

/** Where focus goes back to on close. */
type Origin = { readonly kind: 'page' } | { readonly kind: 'chrome'; readonly element: HTMLElement | null };

/** `label` with the matched code points marked. */
function Highlighted({ label, indices }: { readonly label: string; readonly indices: readonly number[] }) {
  if (indices.length === 0) return <>{label}</>;
  const marked = new Set(indices);
  const chars = Array.from(label);
  const parts: { text: string; hit: boolean }[] = [];
  chars.forEach((char, i) => {
    const hit = marked.has(i);
    const last = parts[parts.length - 1];
    if (last && last.hit === hit) last.text += char;
    else parts.push({ text: char, hit });
  });
  return (
    <>
      {parts.map((part, i) =>
        part.hit ? (
          <mark key={i} className="palette-hit">
            {part.text}
          </mark>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </>
  );
}

/** What `read` answers of an action, or `null` (a reader that throws never breaks the palette). */
function safely<T>(read: () => T | null | undefined): T | null {
  try {
    return read() ?? null;
  } catch {
    return null;
  }
}

/** An action's description and detail in `ctx`. */
function wordsOf(action: PaletteAction, ctx: PaletteContext): { readonly description: string | null; readonly detail: string | null } {
  return {
    description: safely(() => (typeof action.description === 'function' ? action.description(ctx) : action.description)),
    detail: safely(() => action.detail?.(ctx)),
  };
}

/** One option row. Its second line shows only where the preview pane does not (a narrow palette). */
function Option({
  id,
  item,
  ctx,
  selected,
  showGroup,
  previewId,
  onHover,
  onRun,
}: {
  readonly id: string;
  readonly item: RankedAction<PaletteAction>;
  readonly ctx: PaletteContext;
  readonly selected: boolean;
  readonly showGroup: boolean;
  readonly previewId: string;
  readonly onHover: (x: number, y: number) => void;
  readonly onRun: () => void;
}) {
  const { action } = item;
  const words = wordsOf(action, ctx);
  const detail = words.detail ?? words.description;
  return (
    <div
      id={id}
      role="option"
      aria-selected={selected}
      aria-describedby={selected ? previewId : undefined}
      className="palette-option"
      data-testid="command-palette-option"
      data-action={action.id}
      data-active={selected}
      onMouseMove={(event) => onHover(event.clientX, event.clientY)}
      // Keep focus in the search box: the click runs the option.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onRun}
    >
      <span className="palette-option-icon" aria-hidden="true">
        <PaletteIcon name={action.icon} group={action.group} />
      </span>
      <span className="palette-option-text">
        <span className="palette-option-label">
          <Highlighted label={action.label} indices={item.indices} />
        </span>
        {detail ? (
          <bdi className="palette-option-detail" dir="auto" title={isolatedTooltip(detail)} data-testid="command-palette-detail">
            {detail}
          </bdi>
        ) : null}
      </span>
      {showGroup ? <span className="palette-option-group">{GROUP_LABELS[action.group]}</span> : null}
      {action.shortcut ? <kbd className="palette-kbd">{shortcutLabel(action.shortcut, MAC)}</kbd> : null}
    </div>
  );
}

/** Where a value sits on the scale of values frost steps through: a bar per step, now and next marked. */
function Scale({ change }: { readonly change: Extract<PalettePreview, { kind: 'change' }> }) {
  const last = change.scale.length - 1;
  return (
    <div className="palette-scale" aria-hidden="true">
      <svg viewBox={`0 0 ${change.scale.length * 14 - 3} 30`} preserveAspectRatio="none" focusable="false">
        {change.scale.map((step, i) => {
          const height = 6 + (24 * i) / last;
          return <rect key={step} className="palette-scale-step" data-mark={i === change.next ? 'next' : i === change.now ? 'now' : undefined} x={i * 14} y={30 - height} width={11} height={height} rx={2} />;
        })}
      </svg>
      <span>{change.scale[0]}</span>
      <span>{change.scale[last]}</span>
    </div>
  );
}

/** What the selected command does (`command-palette.feature.md`, The effect is shown before running). */
function Preview({
  id,
  action,
  ctx,
  pane,
  onScrolls,
}: {
  readonly id: string;
  readonly action: PaletteAction;
  readonly ctx: PaletteContext;
  readonly pane: RefObject<HTMLDivElement | null>;
  /** Whether the pane holds more than it shows. */
  readonly onScrolls: (scrolls: boolean) => void;
}) {
  const { description, detail } = wordsOf(action, ctx);
  const preview = safely(() => action.preview?.(ctx));
  const undo = safely(() => action.undo?.(ctx));
  const text = preview?.kind === 'text' ? preview.text : null;
  // Another command, or the same one with other text, starts at its top.
  useLayoutEffect(() => {
    if (pane.current) pane.current.scrollTop = 0;
  }, [pane, action.id, text]);
  useLayoutEffect(() => {
    const measure = () => onScrolls(pane.current !== null && pane.current.scrollHeight > pane.current.clientHeight + 1);
    measure();
    if (!pane.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(pane.current);
    return () => observer.disconnect();
  }, [pane, onScrolls, action.id, text, description, detail]);
  return (
    // A press here must not take focus from the search box (that closes the palette).
    <div ref={pane} id={id} className="palette-preview" data-testid="command-palette-preview" data-preview-of={action.id} onMouseDown={(event) => event.preventDefault()}>
      <p className="palette-preview-title" aria-hidden="true">
        {action.label}
      </p>
      {preview?.kind === 'change' ? (
        <>
          <p className="palette-change" data-testid="command-palette-change">
            <span>{preview.before}</span> <span aria-hidden="true">→</span>
            <span className="visually-hidden"> to </span> <strong>{preview.after}</strong>
          </p>
          <Scale change={preview} />
        </>
      ) : null}
      {preview?.kind === 'text' ? (
        <>
          <bdi className="palette-preview-text" dir="auto" data-testid="command-palette-preview-text">
            {preview.text}
          </bdi>
          {preview.cut ? <p className="palette-preview-note">{PALETTE_PREVIEW_CUT_NOTE}</p> : null}
        </>
      ) : null}
      {description ? <p className="palette-preview-note">{description}</p> : null}
      {detail && !preview ? (
        <bdi className="palette-preview-note palette-preview-detail" dir="auto" data-testid="command-palette-preview-detail">
          {detail}
        </bdi>
      ) : null}
      <dl className="palette-preview-facts">
        {action.shortcut ? (
          <div>
            <dt>Shortcut</dt>
            <dd>
              <kbd className="palette-kbd">{shortcutLabel(action.shortcut, MAC)}</kbd>
            </dd>
          </div>
        ) : null}
        {undo ? (
          <div>
            <dt>Undo with</dt>
            <dd>
              <kbd className="palette-kbd">{shortcutLabel(undo, MAC)}</kbd>
            </dd>
          </div>
        ) : null}
        <div>
          <dt>Group</dt>
          <dd>{GROUP_LABELS[action.group]}</dd>
        </div>
      </dl>
    </div>
  );
}

/** The question `action` asks now (`null`: none). One that cannot be put together is never skipped: nothing runs. */
function questionOf(action: PaletteAction, ctx: PaletteContext): PaletteConfirm | null | 'failed' {
  try {
    return action.confirm?.(ctx) ?? null;
  } catch {
    return 'failed';
  }
}

/** Whether what the user is reading is still what would be asked. */
const sameQuestion = (shown: PaletteConfirm, now: PaletteConfirm | null | 'failed'): boolean =>
  now !== null && now !== 'failed' && shown.message === now.message && (shown.note ?? null) === (now.note ?? null) && shown.subject === now.subject;

export function CommandPalette({
  quickOpen,
  state,
  tab,
  audit,
  sidebarOpen,
  onSidebarOpenChange,
  onPanelJump,
}: {
  readonly quickOpen?: number;
  readonly state: BrowserState | null;
  readonly tab: TabState | undefined;
  readonly audit: SeoAuditResponse | null;
  readonly sidebarOpen: boolean;
  readonly onSidebarOpenChange: (open: boolean) => void;
  readonly onPanelJump: (jump: PanelJump) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  // The active option, by action id (`null`: the first row).
  const [activeId, setActiveId] = useState<string | null>(null);
  // An action waiting for the user's answer to its question (`PaletteConfirm`), and the page it asked about.
  const [pending, setPending] = useState<{ readonly item: RankedAction<PaletteAction>; readonly step: PaletteConfirm; readonly page: string } | null>(null);
  const page = tab ? `${tab.id} ${tab.documentSeq} ${tab.url}` : '';
  const [previewScrolls, setPreviewScrolls] = useState(false);
  const [recents, setRecents] = useState<string[]>([]);
  const [status, setStatus] = useState('');
  const openRef = useRef(false);
  const origin = useRef<Origin | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const anchor = useRef<HTMLSpanElement>(null);
  const acceptButton = useRef<HTMLButtonElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const jumps = useRef(0);
  const statusTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const baseId = useId();
  const listId = `${baseId}-list`;
  const previewId = `${baseId}-preview`;

  useEffect(() => () => clearTimeout(statusTimer.current), []);
  const flash = (message: string) => {
    clearTimeout(statusTimer.current);
    setStatus(message);
    statusTimer.current = setTimeout(() => setStatus(''), PALETTE_STATUS_MS);
  };

  const ctx = useMemo<PaletteContext>(
    () => ({
      state,
      tab,
      audit,
      sidebarOpen,
      chrome: {
        openPanel: (panel: SeoPanelId, options) => {
          jumps.current += 1;
          onPanelJump({ panel, focus: options?.focus === true, seq: jumps.current });
        },
        setSidebarOpen: onSidebarOpenChange,
      },
    }),
    [state, tab, audit, sidebarOpen, onSidebarOpenChange, onPanelJump],
  );

  // Availability inputs outside `ctx` (Settings reads main's answers) change while the palette is open.
  const inputs = useSyncExternalStore(open ? paletteRegistry.subscribe : subscribeNothing, paletteRegistry.version);
  const available = useMemo(() => (open ? paletteRegistry.resolve(ctx) : []), [open, ctx, inputs]);
  const ranked = useMemo(() => rankActions(query, available, recents), [query, available, recents]);
  const sections = useMemo(() => paletteSections(query, ranked, relatedActions(query, ranked, available)), [query, ranked, available]);
  const flat = useMemo(() => sections.flatMap((section) => section.items), [sections]);
  const current = resolveActive(
    flat.map((item) => item.action.id),
    activeId,
  );
  const optionId = (index: number) => `${baseId}-option-${index}`;

  /** Gives focus back to where the palette was opened from; that can be gone by now, or never have been a control (`pageFocus`). */
  const giveBack = (from: Origin) => {
    if (from.kind === 'chrome' && from.element?.isConnected) {
      from.element.focus();
      if (document.activeElement === from.element) return;
    }
    pageFocus()?.focus();
  };

  const close = (restore: boolean) => {
    if (!openRef.current) return;
    openRef.current = false;
    setOpen(false);
    setPending(null);
    const from = origin.current;
    origin.current = null;
    if (restore && from) giveBack(from);
  };

  /** The page column (the anchor's parent) and whether its content box holds the palette's sheet. */
  const columnFits = () => {
    const column = anchor.current?.parentElement;
    return column ? paletteFits(columnContentHeight(column.getBoundingClientRect(), getComputedStyle(column))) : false;
  };

  const openPalette = (fromPage = state?.commandPalette.returnFocus === 'page') => {
    // Never open invisible: a page column too short for the sheet says so instead.
    if (!columnFits()) {
      flash(PALETTE_TOO_SHORT_MESSAGE);
      if (fromPage) pageFocus()?.focus();
      return;
    }
    const focused = document.activeElement;
    origin.current = fromPage ? { kind: 'page' } : { kind: 'chrome', element: focused instanceof HTMLElement && focused !== document.body ? focused : null };
    openRef.current = true;
    pointer.current = null;
    setRecents(readRecents(storage()));
    setQuery('');
    setActiveId(null);
    setPending(null);
    setOpen(true);
  };

  // A click in Overview always came from chrome, even if the last shortcut came from a page.
  useSeqChange(quickOpen, () => openPalette(false));
  // Main's request (Mod+K, the menu): open, or close if open.
  useSeqChange(state?.commandPalette.seq, () => (openRef.current ? close(true) : openPalette()));
  // Mod+F or the menu's Find while something covers the page (`floating-view.feature.md`, Focus). The palette makes way,
  // as for its own action, and the focus is back where it was before Find is asked for: main has Find give it back there.
  // A sheet stays as it is, and so does the focus: what is in it isn't Find's to throw away.
  useSeqChange(state?.findAskedSeq, () => {
    const sheet = coveringSheet();
    close(true);
    if (sheet === null) void actions.openFind();
    else flash(findCoveredMessage(sheet));
  });

  useLayoutEffect(() => {
    if (open && pending === null) input.current?.focus();
    else if (open) acceptButton.current?.focus();
  }, [open, pending]);
  // A question is about the page it was asked on: once the tab, its document or its URL changed, or the
  // question would now read otherwise, it closes before that change is painted, and running the action asks again.
  const stale = pending !== null && (pending.page !== page || !sameQuestion(pending.step, questionOf(pending.item.action, ctx)));
  useLayoutEffect(() => {
    if (!stale) return;
    setPending(null);
    flash(PALETTE_CONFIRM_STALE_MESSAGE);
  }, [stale]);
  // While open, the column can shrink under the palette (a band, the DevTools drawer, a shorter window):
  // once it no longer holds the sheet, close as Esc does and say why. The observer goes with the palette.
  const closeRef = useRef(close);
  closeRef.current = close;
  const flashRef = useRef(flash);
  flashRef.current = flash;
  useEffect(() => {
    const column = anchor.current?.parentElement;
    if (!open || !column || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (!openRef.current || columnFits()) return;
      closeRef.current(true);
      flashRef.current(PALETTE_TOO_SHORT_MESSAGE);
    });
    observer.observe(column);
    return () => observer.disconnect();
  }, [open]);
  // The page went fullscreen: its view now covers the chrome, the palette too. Close, and leave focus alone.
  const fullscreen = tab?.fullscreen ?? null;
  useEffect(() => {
    if (open && closesForFullscreen(tab)) close(false);
  }, [open, fullscreen]);
  useLayoutEffect(() => {
    if (open && current >= 0) document.getElementById(optionId(current))?.scrollIntoView({ block: 'nearest' });
  }, [open, current]);

  /** Runs `item`, or asks its question first (`PaletteConfirm`). */
  const run = (item: RankedAction<PaletteAction>) => {
    const step = questionOf(item.action, ctx);
    if (step === 'failed') return flash(PALETTE_FAILED_MESSAGE);
    if (step) setPending({ item, step, page });
    else execute(item, null);
  };

  const accept = () => {
    if (pending && !stale) execute(pending.item, pending.step);
  };

  const back = () => {
    setPending(null);
  };

  const execute = (item: RankedAction<PaletteAction>, answered: PaletteConfirm | null) => {
    const { action } = item;
    const next = pushRecent(recents, action.id);
    setRecents(next);
    writeRecents(storage(), next);
    const context = ctx;
    const from = origin.current;
    close(action.focus !== 'handler');
    // A handler that was to take focus and opened nothing leaves it nowhere: back to where it was.
    const failed = (message: string) => {
      flash(message);
      if (action.focus === 'handler' && from !== null && document.hasFocus() && focusFell()) giveBack(from);
    };
    void Promise.resolve()
      .then(() => action.run(context, answered))
      .then(
        (outcome) => {
          if (typeof outcome === 'object' && outcome !== null) failed(outcome.refused);
          else if (typeof outcome === 'string' && outcome !== '') flash(outcome);
        },
        () => failed(PALETTE_FAILED_MESSAGE),
      );
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    const result = paletteKey(event, current, flat.length);
    if (result === null) return;
    event.preventDefault();
    if (result.type === 'move') setActiveId(flat[result.index]?.action.id ?? null);
    else if (result.type === 'scroll' && pane.current) pane.current.scrollTop += (result.by * pane.current.clientHeight) / 2;
    else if (result.type === 'close') close(true);
    else if (result.type === 'run' && current >= 0) run(flat[current]!);
  };

  // The question step: Esc goes back to the list; Tab stays on its two buttons.
  const onConfirmKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      back();
    } else if (event.key === 'Tab') {
      event.preventDefault();
      const buttons = [...event.currentTarget.querySelectorAll('button')];
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[(at + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
    }
  };

  // Focus leaving the palette (a click in the chrome or on the page, another window) closes it,
  // leaving focus where the user put it.
  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.contains(next)) return;
    close(false);
  };

  // Matches only: the related commands under them are not what was asked for.
  const counted = ranked.length === 1 ? '1 command' : `${ranked.length} commands`;
  let index = -1;
  const renderItems = (items: readonly RankedAction<PaletteAction>[], showGroup: boolean) =>
    items.map((item) => {
      index += 1;
      const at = index;
      return (
        <Option
          key={item.action.id}
          id={optionId(at)}
          item={item}
          ctx={ctx}
          selected={at === current}
          showGroup={showGroup}
          previewId={previewId}
          onHover={(x, y) => {
            // Only a pointer that really moved picks an option (not the list scrolling under a still one).
            const last = pointer.current;
            pointer.current = { x, y };
            if (last !== null && (last.x !== x || last.y !== y)) setActiveId(item.action.id);
          }}
          onRun={() => run(item)}
        />
      );
    });

  return (
    <>
      {open ? (
        <div className="palette-sheet" data-testid="command-palette-sheet">
          <div
            className="palette"
            role="dialog"
            aria-label="Command palette"
            data-testid="command-palette"
            onBlur={onBlur}
          >
            <div className="palette-search">
              <SearchGlyph className="palette-search-icon" />
              <input
                ref={input}
                className="palette-input"
                data-testid="command-palette-input"
                type="text"
                role="combobox"
                aria-expanded="true"
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={current >= 0 ? optionId(current) : undefined}
                aria-label="Search commands"
                placeholder="Search commands…"
                autoComplete="off"
                spellCheck={false}
                maxLength={PALETTE_QUERY_MAX_CHARS}
                value={query}
                readOnly={pending !== null}
                onChange={(event) => {
                  setQuery(event.target.value.slice(0, PALETTE_QUERY_MAX_CHARS));
                  setActiveId(null);
                }}
                onKeyDown={onKeyDown}
              />
              <kbd className="palette-kbd" aria-hidden="true">
                Esc
              </kbd>
            </div>
            {pending ? (
              <div className="palette-confirm" role="group" aria-labelledby={`${baseId}-confirm`} data-testid="command-palette-confirm" data-action={pending.item.action.id} onKeyDown={onConfirmKey}>
                <span className="palette-confirm-icon" aria-hidden="true">
                  <PaletteIcon name={pending.item.action.icon} group={pending.item.action.group} />
                </span>
                <p className="palette-confirm-title">{pending.item.action.label}</p>
                <p id={`${baseId}-confirm`} className="palette-confirm-message" data-testid="command-palette-confirm-message">
                  {pending.step.message}
                </p>
                {pending.step.note ? (
                  <p className="palette-confirm-note" data-testid="command-palette-confirm-note">
                    {pending.step.note}
                  </p>
                ) : null}
                <div className="palette-confirm-actions">
                  <button type="button" className="palette-button" data-testid="command-palette-confirm-back" onClick={back}>
                    {OPEN_IN_BACK_LABEL}
                  </button>
                  <button ref={acceptButton} type="button" className="palette-button palette-button-primary" data-testid="command-palette-confirm-accept" onClick={accept}>
                    {pending.step.confirmLabel}
                  </button>
                </div>
              </div>
            ) : null}
            <div className="palette-body" hidden={pending !== null}>
              <div className="palette-list" id={listId} role="listbox" aria-label="Commands" data-testid="command-palette-list">
                {sections.map((section) => (
                  <div key={section.id} role="group" aria-labelledby={`${baseId}-group-${section.id}`} className="palette-group" data-testid="command-palette-group" data-group={section.id}>
                    <div id={`${baseId}-group-${section.id}`} className="palette-group-label" role="presentation">
                      {section.label}
                    </div>
                    {renderItems(section.items, section.id === 'results' || section.id === 'related')}
                  </div>
                ))}
              </div>
              {current >= 0 ? <Preview id={previewId} action={flat[current]!.action} ctx={ctx} pane={pane} onScrolls={setPreviewScrolls} /> : null}
            </div>
            {flat.length === 0 && pending === null ? (
              <div className="palette-empty" data-testid="command-palette-empty">
                <PaletteMark className="palette-empty-mark" />
                <span>{PALETTE_EMPTY_MESSAGE}</span>
              </div>
            ) : null}
            <footer className="palette-foot" aria-hidden="true" data-step={pending ? 'confirm' : 'list'}>
              <span className="palette-foot-hint palette-foot-list">
                <kbd className="palette-kbd">↑</kbd>
                <kbd className="palette-kbd">↓</kbd>
                <span className="palette-foot-label">to move</span>
              </span>
              <span className="palette-foot-hint">
                <kbd className="palette-kbd">↵</kbd>
                <span className="palette-foot-label">{pending ? 'to confirm' : 'to run'}</span>
              </span>
              {pending ? (
                <span className="palette-foot-hint">
                  <kbd className="palette-kbd">Esc</kbd>
                  <span className="palette-foot-label">to go back</span>
                </span>
              ) : null}
              {previewScrolls && current >= 0 ? (
                <span className="palette-foot-hint palette-foot-list" data-testid="command-palette-scroll-hint">
                  <kbd className="palette-kbd">{shortcutLabel('Alt+Up', MAC)}</kbd>
                  <kbd className="palette-kbd">↓</kbd>
                  <span className="palette-foot-label">{PALETTE_SCROLL_HINT}</span>
                </span>
              ) : null}
              <span className="palette-foot-count palette-foot-list" data-testid="command-palette-count">
                {counted}
              </span>
            </footer>
            <span className="visually-hidden" role="status" aria-live="polite">
              {flat.length === 0 ? PALETTE_EMPTY_MESSAGE : counted}
            </span>
          </div>
        </div>
      ) : null}
      {/* Its parent is the page column: measured before opening (never open invisible) and watched while open. */}
      <span ref={anchor} hidden />
      <div className="palette-status" role="status" aria-live="polite" data-testid="command-palette-status" data-shown={status !== ''}>
        {status}
      </div>
    </>
  );
}
