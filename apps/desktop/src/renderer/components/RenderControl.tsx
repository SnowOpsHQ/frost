import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
// Type-only from browser.spec (its Zod schemas must stay out of this bundle: strict Trusted Types).
import type { BrowserState } from '@app/specs/browser.spec';
import { editRenderProfile, type RenderCustomKind } from '@app/specs/browser-menu.spec';
import {
  DEFAULT_RENDER_PROFILE,
  GEOLOCATION_LIMITS,
  MAX_CUSTOM_USER_AGENT_LENGTH,
  RENDER_CONTROL_TEST_IDS as IDS,
  RENDER_CONTROL_TEXT,
  RENDER_CUSTOM_CANCEL_LABEL,
  RENDER_CUSTOM_FIELD_LABELS,
  RENDER_CUSTOM_SET_LABEL,
  RENDER_NOTES_CLOSE_LABEL,
  RENDER_NOTES_ID,
  RENDER_NOTES_LABEL,
  type RenderControlProps,
  type RenderControlTab,
  type RenderNotesToggle,
} from '@app/specs/render-profile.spec';
import { ChevronIcon, CloseIcon, WarningGlyph } from '../icons';
import { actions } from '../ipc';
import {
  consumeRenderCustomRequest,
  RENDER_CUSTOM_UNSEEN,
  renderControlView,
  renderCustomFieldEnds,
  renderNotes,
  renderNotesOpen,
  NO_RENDER_NOTES,
  setRenderNotesOpen,
  trackRenderNotes,
} from '../render-control-view';
import { draftOf, geolocationDraftOf, geolocationOfDraft, profileOfDraft, type GeolocationDraft } from '../render-profile-view';
import { RenderProfileIcon } from './RenderProfile';

// The address bar's render control, the notes row and the custom field (spec `render-profile.feature.md`,
// The render control, The notes row, The custom field; the Browser-menu plan, D6, as lane L5 moved it).
// What they show comes from `render-control-view.ts`; every change goes through an existing procedure
// (`browser.popupRenderMenu`, `setRenderProfile`, `clearRenderProfile`, `tabOverrides.set`). The summary is
// the status bar's (`StatusBar.tsx`). Styling is the bundled styles.css only (strict CSP).

/** The render control's class: focus returns to it (`focusRenderControl`). */
export const RENDER_MENU_BUTTON_CLASS = 'render-control';

/** Focuses the render control inside `root`, if it is there. */
export function focusRenderControl(root: ParentNode | null): void {
  root?.querySelector<HTMLElement>(`.${RENDER_MENU_BUTTON_CLASS}`)?.focus();
}

/**
 * Pops the render menu up at the control's bottom-left and, once it closes on anything but a Custom…
 * item, gives focus back to the control if it is still mounted and the tab it opened for is still active.
 */
function useRenderMenu(tabId: number | undefined) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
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
    const el = button.current;
    if (!el || open) return;
    const rect = el.getBoundingClientRect();
    const forTab = activeTab.current;
    setOpen(true);
    const result = await actions.popupRenderMenu({ x: Math.max(0, rect.left), y: Math.max(0, rect.bottom) });
    if (!mounted.current) return;
    setOpen(false);
    // Custom…: the custom field's first input takes focus instead (it focuses itself as it mounts).
    if (result.custom || activeTab.current !== forTab) return;
    if (button.current?.isConnected) button.current.focus();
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
 * The control's announcer: crawler and failure text, said here and never by a button. It stays mounted
 * and empty while there is nothing to say (at rest, behind the custom field), so the text arrives in a
 * live region that already exists and is announced.
 */
export function RenderStatus({ tab }: { readonly tab: RenderControlTab | undefined }) {
  return (
    <span className="visually-hidden" role="status" data-testid={IDS.status}>
      {renderControlView(tab).status}
    </span>
  );
}

/**
 * The render control at the address bar's leading end: the render icon, "Render" (hidden in a narrow
 * address bar) and a chevron, a menu button that pops the render menu up; then the hairline divider.
 */
export function RenderControl({ tab }: RenderControlProps) {
  const view = renderControlView(tab);
  const menu = useRenderMenu(tab?.id);
  return (
    <>
      <button
        ref={menu.button}
        type="button"
        className={RENDER_MENU_BUTTON_CLASS}
        data-testid={IDS.control}
        data-state={view.state}
        aria-label={view.label}
        title={view.title}
        aria-haspopup="menu"
        aria-expanded={menu.open}
        aria-busy={view.busy}
        onClick={() => void menu.popup()}
        onKeyDown={menu.onKeyDown}
      >
        <RenderProfileIcon className="render-control-icon" />
        <span className="render-control-label" data-testid={IDS.label}>
          {RENDER_CONTROL_TEXT}
        </span>
        {view.state === 'failed' ? (
          <span className="render-control-mark" data-testid={IDS.warning}>
            <WarningGlyph />
          </span>
        ) : null}
        <ChevronIcon className="render-control-chevron" />
      </button>
      <span className="render-control-divider" aria-hidden="true" />
    </>
  );
}

/**
 * The notes row under the page header: whichever notes apply to the active tab, and a close button at its
 * end, which gives focus to the status bar's first render chip; `hidden` while closed.
 */
export function RenderNotes({ tab, notes }: { readonly tab: RenderControlTab | undefined; readonly notes: RenderNotesToggle }) {
  if (!tab || tab.fullscreen !== null) return null;
  const list = renderNotes(tab);
  if (list.length === 0) return null;
  const close = (): void => {
    if (notes.open) notes.toggle();
    document.querySelector<HTMLElement>(`[aria-controls="${RENDER_NOTES_ID}"]`)?.focus();
  };
  return (
    <section id={RENDER_NOTES_ID} className="render-notes" data-testid={IDS.notes} aria-label={RENDER_NOTES_LABEL} hidden={!notes.open}>
      {/* A scrolling region, so it takes keyboard focus (tabIndex 0) to be scrolled. */}
      <ul className="render-notes-list" tabIndex={0}>
        {list.map((note) => (
          <li key={note.key} className="render-note" data-tone={note.tone} data-testid={`render-note-${note.key}`}>
            {note.text}
            {note.detail ? <span className="render-note-detail"> {note.detail}</span> : null}
          </li>
        ))}
      </ul>
      <button type="button" className="tool render-notes-close" data-testid={IDS.notesClose} aria-label={RENDER_NOTES_CLOSE_LABEL} title={RENDER_NOTES_CLOSE_LABEL} onClick={close}>
        <CloseIcon />
      </button>
    </section>
  );
}

/**
 * Each tab's notes row, kept in the chrome (`trackRenderNotes`): updated from every browser state, the
 * background tabs' too, so a warning that starts to apply to a tab in the background opens its row for when
 * it is shown. Returns whether the active tab's row is open, and its toggle (the status bar's chips).
 */
export function useRenderNotes(state: BrowserState | null): RenderNotesToggle {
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

/** The field the Custom… items ask for: which, for which tab, and the request that asked (`seq`). */
export interface RenderCustomField {
  readonly kind: RenderCustomKind;
  readonly tabId: number;
  /** The request's sequence number: the same Custom… item chosen again, while the field is open, is a new one. */
  readonly seq: number;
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
  // On opening, and when its Custom… item is chosen again while it is open (the menu button is still in the
  // address bar): what is typed stays, and focus comes back to the first input.
  useEffect(() => first.current?.focus(), [field.seq]);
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
