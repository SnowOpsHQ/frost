import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
// Type-only from browser.spec (its Zod schemas must stay out of this bundle: strict Trusted Types).
import type { BrowserState } from '@app/specs/browser.spec';
import { editRenderProfile, type RenderCustomKind } from '@app/specs/browser-menu.spec';
import {
  DEFAULT_RENDER_PROFILE,
  DEFAULT_TAB_OVERRIDES,
  GEOLOCATION_LIMITS,
  MAX_CUSTOM_USER_AGENT_LENGTH,
  NOT_THE_REAL_CRAWLER_LABEL,
  PINNED_TO_SITE_LABEL,
  RELOAD_TO_APPLY_LABEL,
  RENDER_CONTROL_LABEL,
  RENDER_CONTROL_TEST_IDS as IDS,
  RENDER_CUSTOM_CANCEL_LABEL,
  RENDER_CUSTOM_FIELD_LABELS,
  RENDER_CUSTOM_SET_LABEL,
  RENDER_NOTES_ID,
  RENDER_NOTES_LABEL,
  RENDER_RESET_WHEN_FOLDED,
  type RenderControlProps,
  type RenderControlTab,
} from '@app/specs/render-profile.spec';
import { CloseIcon, InfoGlyph, PinIcon, ReloadIcon, WarningGlyph } from '../icons';
import { actions } from '../ipc';
import {
  consumeRenderCustomRequest,
  RENDER_CUSTOM_UNSEEN,
  RENDER_UNFOLDED,
  renderControlView,
  renderCustomFieldEnds,
  renderFoldStep,
  renderNotes,
  renderNotesOpen,
  NO_RENDER_NOTES,
  setRenderNotesOpen,
  trackRenderNotes,
  type RenderFold,
} from '../render-control-view';
import { draftOf, geolocationDraftOf, geolocationOfDraft, profileOfDraft, type GeolocationDraft } from '../render-profile-view';
import { RenderProfileIcon } from './RenderProfile';

// The page header's render control, the notes row and the custom field (spec `render-profile.feature.md`,
// The render control, The notes row, The custom field; the Browser-menu plan, D6). What they show comes
// from `render-control-view.ts`; every change goes through an existing procedure (`browser.popupRenderMenu`,
// `clearRenderProfile`, `setRenderProfile`, `tabOverrides.set`, `reload`). Styling is the bundled
// styles.css only (strict CSP).

/** The class of the button that opens the render menu (the icon button, or the chip): focus returns to it. */
export const RENDER_MENU_BUTTON_CLASS = 'render-control-menu';

/** Focuses the render control's menu button inside `root`, if it is there. */
export function focusRenderControl(root: ParentNode | null): void {
  root?.querySelector<HTMLElement>(`.${RENDER_MENU_BUTTON_CLASS}`)?.focus();
}

/**
 * Pops the render menu up at `button`'s bottom-left and, once it closes on anything but a Custom… item,
 * gives focus back to the menu button if it is still mounted and the tab it opened for is still active.
 */
function useRenderMenu(tabId: number | undefined) {
  const [open, setOpen] = useState(false);
  const node = useRef<HTMLButtonElement | null>(null);
  const carry = useRef(false);
  // The menu button is the icon or the chip, and the one gives way to the other as the tab's render state
  // changes (Set in the custom field, say): a focused button that goes hands its focus to the one that comes,
  // unless focus has moved elsewhere meanwhile.
  const button = useCallback((el: HTMLButtonElement | null) => {
    if (el === null) {
      const old = node.current;
      carry.current = old !== null && old.ownerDocument.activeElement === old;
      node.current = null;
      return;
    }
    node.current = el;
    if (!carry.current) return;
    carry.current = false;
    const active = el.ownerDocument.activeElement;
    if (active === null || active === el.ownerDocument.body) el.focus();
  }, []);
  const activeTab = useRef(tabId);
  activeTab.current = tabId;
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const popup = async (): Promise<void> => {
    const el = node.current;
    if (!el || open) return;
    const rect = el.getBoundingClientRect();
    const forTab = activeTab.current;
    setOpen(true);
    const result = await actions.popupRenderMenu({ x: Math.max(0, rect.left), y: Math.max(0, rect.bottom) });
    if (!mounted.current) return;
    setOpen(false);
    // Custom…: the custom field's first input takes focus instead (it focuses itself as it mounts).
    if (result.custom || activeTab.current !== forTab) return;
    const now = node.current;
    if (now?.isConnected) now.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    // Enter and Space click the button; ArrowDown opens the menu too, as a menu button's.
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      void popup();
    }
  };
  return { open, button, popup, onKeyDown };
}

/**
 * The chip's fold (`renderFoldStep`): measured after every layout of the header (its size, the tablist's,
 * the control's), and back to unfolded whenever what the chip shows changes, so it is measured again.
 */
function useFold(group: RefObject<HTMLDivElement | null>, text: RefObject<HTMLSpanElement | null>, content: string): boolean {
  const [fold, setFold] = useState<RenderFold>(RENDER_UNFOLDED);
  const [shown, setShown] = useState(content);
  let current = fold;
  if (shown !== content) {
    setShown(content);
    setFold(RENDER_UNFOLDED);
    current = RENDER_UNFOLDED;
  }
  const foldRef = useRef(current);
  foldRef.current = current;
  useLayoutEffect(() => {
    const el = group.current;
    const header = el?.parentElement;
    if (!el || !header) return;
    const measure = (): void => {
      const before = el.previousElementSibling;
      const gap = parseFloat(getComputedStyle(header).columnGap) || 0;
      const controlWidth = el.getBoundingClientRect().width;
      const freeRoom = before ? el.getBoundingClientRect().left - before.getBoundingClientRect().right - gap : 0;
      const span = text.current;
      const next = renderFoldStep(foldRef.current, {
        controlWidth,
        freeRoom: Math.max(0, freeRoom),
        ...(span ? { textWidth: span.clientWidth, textNatural: span.scrollWidth } : {}),
      });
      if (next !== foldRef.current) {
        foldRef.current = next;
        setFold(next);
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    observer.observe(el);
    const tabs = header.querySelector('.tabs');
    if (tabs) observer.observe(tabs);
    if (text.current) observer.observe(text.current);
    return () => observer.disconnect();
  }, [current.folded, content]);
  return current.folded;
}

/**
 * The control's announcer: crawler and failure text, said here and never by a button. It stays mounted
 * and empty while there is nothing to say (the icon button, the custom field), so the text arrives in a
 * live region that already exists and is announced.
 */
export function RenderStatus({ tab }: { readonly tab: RenderControlTab | undefined }) {
  const view = renderControlView(tab);
  return (
    <span className="visually-hidden" role="status" data-testid={IDS.status}>
      {view.kind === 'chip' ? view.status : ''}
    </span>
  );
}

/** The render control at the page header's end. */
export function RenderControl({ tab, notesOpen, onToggleNotes }: RenderControlProps) {
  const view = renderControlView(tab);
  const menu = useRenderMenu(tab?.id);
  if (view.kind === 'icon') {
    return (
      <button
        ref={menu.button}
        type="button"
        className={`tool render-control-button ${RENDER_MENU_BUTTON_CLASS}`}
        data-testid="render-control"
        aria-label={view.label}
        title={view.title}
        aria-haspopup="menu"
        aria-expanded={menu.open}
        onClick={() => void menu.popup()}
        onKeyDown={menu.onKeyDown}
      >
        <RenderProfileIcon />
      </button>
    );
  }
  // Only reached with a tab: no tab is the icon button.
  return <RenderChip tab={tab!} view={view} menu={menu} notesOpen={notesOpen} onToggleNotes={onToggleNotes} />;
}

function RenderChip({
  tab,
  view,
  menu,
  notesOpen,
  onToggleNotes,
}: {
  readonly tab: RenderControlTab;
  readonly view: Extract<ReturnType<typeof renderControlView>, { kind: 'chip' }>;
  readonly menu: ReturnType<typeof useRenderMenu>;
  readonly notesOpen: boolean;
  readonly onToggleNotes: () => void;
}) {
  const group = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  const folded = useFold(group, text, `${tab.id}\u0000${view.text}\u0000${view.crawler}\u0000${view.reload}\u0000${view.pinned}`);
  const hasNotes = renderNotes(tab).length > 0;
  const reset = (): void => {
    if (view.reset.target === 'profile') void actions.clearRenderProfile(tab.id);
    else void actions.setTabOverrides(tab.id, DEFAULT_TAB_OVERRIDES);
  };
  return (
    <div ref={group} className="render-control" data-testid="render-control" role="group" aria-label={RENDER_CONTROL_LABEL} data-folded={folded}>
      <button
        ref={menu.button}
        type="button"
        className={`render-control-chip ${RENDER_MENU_BUTTON_CLASS}`}
        data-testid={IDS.chip}
        data-failed={view.failed}
        data-summary={view.text}
        aria-label={view.label}
        title={view.label}
        aria-haspopup="menu"
        aria-expanded={menu.open}
        aria-busy={view.busy}
        aria-describedby={hasNotes ? RENDER_NOTES_ID : undefined}
        onClick={() => void menu.popup()}
        onKeyDown={menu.onKeyDown}
      >
        <RenderProfileIcon className="render-control-icon" />
        {folded ? null : (
          <span className="render-control-text">
            <span ref={text}>{view.text}</span>
          </span>
        )}
        {folded && view.warning ? (
          <span className="render-control-mark" data-testid={IDS.warning}>
            <WarningGlyph />
          </span>
        ) : null}
        {view.pinned ? (
          <span className="render-control-mark" data-testid={IDS.pin}>
            <PinIcon />
            <span className="visually-hidden">{PINNED_TO_SITE_LABEL}</span>
          </span>
        ) : null}
        {view.crawler && !folded ? (
          <span className="render-control-tag" data-testid={IDS.crawler} aria-hidden="true">
            {NOT_THE_REAL_CRAWLER_LABEL}
          </span>
        ) : null}
      </button>
      {view.reload ? (
        folded ? (
          <button type="button" className="tool render-control-tool" data-testid={IDS.reload} aria-label={RELOAD_TO_APPLY_LABEL} title={RELOAD_TO_APPLY_LABEL} onClick={() => void actions.reload()}>
            <ReloadIcon />
          </button>
        ) : (
          <button type="button" className="render-control-reload" data-testid={IDS.reload} onClick={() => void actions.reload()}>
            {RELOAD_TO_APPLY_LABEL}
          </button>
        )
      ) : null}
      {folded && !RENDER_RESET_WHEN_FOLDED ? null : (
        <button type="button" className="tool render-control-tool" data-testid={IDS.reset} aria-label={view.reset.label} title={view.reset.title} onClick={reset}>
          <CloseIcon />
        </button>
      )}
      {hasNotes ? (
        <button
          type="button"
          className="tool render-control-tool render-notes-toggle"
          data-testid={IDS.notesToggle}
          aria-label={RENDER_NOTES_LABEL}
          title={RENDER_NOTES_LABEL}
          aria-expanded={notesOpen}
          aria-controls={RENDER_NOTES_ID}
          onClick={onToggleNotes}
        >
          <InfoGlyph />
        </button>
      ) : null}
    </div>
  );
}

/** The notes row under the page header: whichever notes apply to the active tab; `hidden` while closed. */
export function RenderNotes({ tab, open }: { readonly tab: RenderControlTab | undefined; readonly open: boolean }) {
  if (!tab || tab.fullscreen !== null) return null;
  const notes = renderNotes(tab);
  if (notes.length === 0) return null;
  return (
    // A scrolling region, so it takes keyboard focus (tabIndex 0) to be scrolled.
    <section id={RENDER_NOTES_ID} className="render-notes" data-testid={IDS.notes} aria-label={RENDER_NOTES_LABEL} tabIndex={0} hidden={!open}>
      <ul className="render-notes-list">
        {notes.map((note) => (
          <li key={note.key} className="render-note" data-tone={note.tone} data-testid={`render-note-${note.key}`}>
            {note.text}
            {note.detail ? <span className="render-note-detail"> {note.detail}</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Each tab's notes row, kept in the chrome (`trackRenderNotes`): updated from every browser state, the
 * background tabs' too, so a warning that starts to apply to a tab in the background opens its row for when
 * it is shown. Returns whether the active tab's row is open, and its toggle.
 */
export function useRenderNotes(state: BrowserState | null): { readonly open: boolean; readonly toggle: () => void } {
  const [store, setStore] = useState(NO_RENDER_NOTES);
  const [seenTabs, setSeenTabs] = useState<BrowserState['tabs'] | null>(null);
  let current = store;
  if (state !== null && state.tabs !== seenTabs) {
    setSeenTabs(state.tabs);
    current = trackRenderNotes(store, state.tabs);
    if (current !== store) setStore(current);
  }
  const activeTabId = state?.activeTabId ?? undefined;
  return {
    open: renderNotesOpen(current, activeTabId),
    toggle: () => {
      if (activeTabId !== undefined) setStore((old) => setRenderNotesOpen(old, activeTabId, !renderNotesOpen(old, activeTabId)));
    },
  };
}

// ---- The custom field --------------------------------------------------------------------------------

/** The field the Custom… items ask for: which, and for which tab. */
export interface RenderCustomField {
  readonly kind: RenderCustomKind;
  readonly tabId: number;
}

/**
 * The open custom field, if any (`consumeRenderCustomRequest`): opened by a new `renderCustomRequest` for
 * the active tab, ended without applying when another tab becomes active, the tab closes or goes into
 * HTML fullscreen. `close()` ends it (Set, Cancel, Esc).
 */
export function useRenderCustomField(state: BrowserState | null): { readonly field: RenderCustomField | null; readonly close: () => void } {
  const [field, setField] = useState<RenderCustomField | null>(null);
  const seen = useRef(RENDER_CUSTOM_UNSEEN);
  useEffect(() => {
    if (state === null) return;
    const step = consumeRenderCustomRequest(seen.current, state.renderCustomRequest, state.activeTabId);
    seen.current = step.seen;
    if (step.open) {
      setField(step.open);
      return;
    }
    setField((open) => {
      if (open === null) return open;
      return renderCustomFieldEnds(open.tabId, state.activeTabId, state.tabs.find((t) => t.id === open.tabId)) ? null : open;
    });
  }, [state]);
  return { field, close: () => setField(null) };
}

/** The custom field in the page header: a custom user agent, or a location; Set, Cancel, Esc. */
export function RenderCustomFieldForm({ field, tab, onDone }: { readonly field: RenderCustomField; readonly tab: RenderControlTab; readonly onDone: () => void }) {
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
  const state = tab.renderProfile;
  const [userAgent, setUserAgent] = useState(() => (state?.profile.userAgent === 'custom' ? state.profile.customUserAgent : ''));
  const [geo, setGeo] = useState<GeolocationDraft>(() => geolocationDraftOf(tab.tabOverrides.geolocation));
  const [error, setError] = useState<string | null>(null);
  const label = RENDER_CUSTOM_FIELD_LABELS[field.kind];
  const set = (): void => {
    if (field.kind === 'user-agent') {
      const checked = profileOfDraft({ ...draftOf(state), userAgent: 'custom', customUserAgent: userAgent });
      if (!checked.ok) return setError(checked.error);
      const edit = editRenderProfile(state?.profile ?? DEFAULT_RENDER_PROFILE, { kind: 'custom-user-agent', text: checked.profile.customUserAgent });
      // The tab's own profile; the site's pin, if any, stays (`pin` left out, as the menu's items).
      if (edit.kind === 'set') void actions.setRenderProfile(field.tabId, edit.profile);
      else if (edit.kind === 'clear') void actions.clearRenderProfile(field.tabId);
    } else {
      const checked = geolocationOfDraft(geo);
      if (!checked.ok) return setError(checked.error);
      void actions.setTabOverrides(field.tabId, { ...tab.tabOverrides, geolocation: checked.geolocation });
    }
    onDone();
  };
  return (
    <form
      className="render-custom"
      data-testid={IDS.customField}
      data-kind={field.kind}
      role="group"
      aria-label={label}
      onSubmit={(event) => {
        event.preventDefault();
        set();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onDone();
        }
      }}
    >
      <span className="render-custom-title">{label}</span>
      {field.kind === 'user-agent' ? (
        <input
          ref={first}
          className="render-custom-input render-custom-ua"
          data-testid={IDS.customUserAgent}
          aria-label={label}
          placeholder="User-Agent header"
          spellCheck={false}
          maxLength={MAX_CUSTOM_USER_AGENT_LENGTH}
          value={userAgent}
          onChange={(event) => setUserAgent(event.target.value)}
        />
      ) : (
        <>
          <input ref={first} className="render-custom-input render-custom-geo" data-testid={IDS.customLatitude} aria-label="Latitude" placeholder="Latitude" inputMode="decimal" value={geo.latitude} onChange={(event) => setGeo({ ...geo, latitude: event.target.value })} />
          <input className="render-custom-input render-custom-geo" data-testid={IDS.customLongitude} aria-label="Longitude" placeholder="Longitude" inputMode="decimal" value={geo.longitude} onChange={(event) => setGeo({ ...geo, longitude: event.target.value })} />
          <input
            className="render-custom-input render-custom-geo"
            data-testid={IDS.customAccuracy}
            aria-label={`Accuracy in metres (${GEOLOCATION_LIMITS.minAccuracy}–${GEOLOCATION_LIMITS.maxAccuracy})`}
            placeholder="Accuracy (m)"
            inputMode="numeric"
            value={geo.accuracy}
            onChange={(event) => setGeo({ ...geo, accuracy: event.target.value })}
          />
        </>
      )}
      <button type="submit" className="render-custom-button render-custom-set" data-testid={IDS.customSet}>
        {RENDER_CUSTOM_SET_LABEL}
      </button>
      <button type="button" className="render-custom-button" data-testid={IDS.customCancel} onClick={onDone}>
        {RENDER_CUSTOM_CANCEL_LABEL}
      </button>
      {error !== null ? (
        <span className="render-custom-error" role="alert" data-testid="render-custom-error">
          {error}
        </span>
      ) : null}
    </form>
  );
}
