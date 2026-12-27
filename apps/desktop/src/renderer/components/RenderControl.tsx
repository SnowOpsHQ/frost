import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
// Type-only from browser.spec (its Zod schemas must stay out of this bundle: strict Trusted Types).
import type { BrowserState } from '@app/specs/browser.spec';
import { editRenderProfile, type RenderCustomKind } from '@app/specs/browser-menu.spec';
import {
  DEFAULT_RENDER_PROFILE,
  GEOLOCATION_FIELD_NOTE,
  GEOLOCATION_LIMITS,
  GEOLOCATION_PRESETS,
  MAX_CUSTOM_USER_AGENT_LENGTH,
  NOT_THE_REAL_CRAWLER_LABEL,
  PINNED_TO_SITE_LABEL,
  RELOAD_TO_APPLY_LABEL,
  RENDER_CHANGES_LABEL,
  RENDER_CONTROL_TEST_IDS as IDS,
  RENDER_CONTROL_TEXT,
  RENDER_CUSTOM_CANCEL_LABEL,
  RENDER_CUSTOM_CITIES_LABEL,
  RENDER_CUSTOM_FIELD_LABELS,
  RENDER_CUSTOM_GRID,
  RENDER_CUSTOM_SET_LABELS,
  RENDER_NOTES_CLOSE_LABEL,
  RENDER_NOTES_ID,
  RENDER_NOTES_LABEL,
  RENDER_NOTES_LIMITS_LABEL,
  RENDER_UNCONFIRMED,
  type RenderChangeKey,
  type RenderControlProps,
  type RenderControlTab,
  type RenderNotesToggle,
} from '@app/specs/render-profile.spec';
import { BlockedIcon, ChevronIcon, CloseIcon, CodeIcon, GlobeIcon, LocationIcon, PinIcon, ReloadIcon, RobotIcon, SpeedIcon, ThemeIcon, WarningGlyph } from '../icons';
import { useFocusKept } from '../hooks/useFocusKept';
import { actions } from '../ipc';
import {
  consumeRenderCustomRequest,
  RENDER_CUSTOM_UNSEEN,
  renderChanges,
  renderControlView,
  renderCustomFieldEnds,
  renderNeedsReload,
  renderNotes,
  renderNotesOpen,
  NO_RENDER_NOTES,
  setRenderNotesOpen,
  trackRenderNotes,
} from '../render-control-view';
import { draftOf, draftPosition, geolocationDraftOf, geolocationOfDraft, positionText, profileOfDraft, type GeolocationDraft } from '../render-profile-view';
import '../render-notes.css';
import { Chip, ChipGroup } from './Chips';
import { RenderProfileIcon } from './RenderProfile';

// The address bar's render control, the notes row and the custom field (spec `render-profile.feature.md`,
// The render control, The notes row, The custom field; the Browser-menu plan, D6, as lane L5 moved it).
// What they show comes from `render-control-view.ts`; every change goes through an existing procedure
// (`browser.popupRenderMenu`, `setRenderProfile`, `clearRenderProfile`, `tabOverrides.set`, `reload`). The
// chip that counts the changes is the status bar's (`StatusBar.tsx`). Styling is the bundled stylesheets only
// (render-notes.css, styles.css; strict CSP).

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

const CHANGE_ICONS: Record<RenderChangeKey, typeof GlobeIcon> = {
  device: RenderProfileIcon,
  'user-agent': GlobeIcon,
  network: SpeedIcon,
  javascript: CodeIcon,
  cache: ReloadIcon,
  css: ThemeIcon,
  cookies: BlockedIcon,
  location: LocationIcon,
};

const LIMITS_ID = 'render-notes-full';

/**
 * The notes row under the page header: what this tab pretends, a cell per change; the full notes behind a
 * disclosure; Reload to apply while one is needed; and a close button at its end, which gives focus to the
 * status bar's render chip. `hidden` while closed. A focused control that goes, with the row or on its own (the page
 * reloaded, the last change was turned off, another tab), hands focus to the open row's close button, else to
 * the chip, else to the render control.
 */
export function RenderNotes({ tab, notes }: { readonly tab: RenderControlTab | undefined; readonly notes: RenderNotesToggle }) {
  const slot = useRef<HTMLDivElement>(null);
  useFocusKept(slot, () => slot.current?.querySelector<HTMLElement>(':scope > :not([hidden]) .render-notes-close') ?? renderNotesChip() ?? document.querySelector<HTMLElement>(`.${RENDER_MENU_BUTTON_CLASS}`));
  return (
    // Always there, and no box of its own: it outlives the row to notice that a focused control went.
    <div ref={slot} className="render-notes-slot">
      {!tab || tab.fullscreen !== null || renderChanges(tab).length === 0 ? null : <NotesRow key={tab.id} tab={tab} notes={notes} />}
    </div>
  );
}

/** The status bar's chip that opens the row, while there is one. */
const renderNotesChip = () => document.querySelector<HTMLElement>(`[aria-controls="${RENDER_NOTES_ID}"]`);

function NotesRow({ tab, notes }: { readonly tab: RenderControlTab; readonly notes: RenderNotesToggle }) {
  const [limits, setLimits] = useState(false);
  const full = useRef<HTMLUListElement>(null);
  const list = renderNotes(tab);
  const failures = list.filter((note) => note.tone === 'danger');
  const limited = list.filter((note) => note.tone !== 'danger' && note.key !== 'pinned');
  // Opened, the notes may start under the row's fold: bring them into its scroll box.
  useEffect(() => {
    if (limits) full.current?.scrollIntoView({ block: 'nearest' });
  }, [limits]);
  const close = (): void => {
    if (notes.open) notes.toggle();
    renderNotesChip()?.focus();
  };
  return (
    <section id={RENDER_NOTES_ID} className="render-notes" data-testid={IDS.notes} aria-label={RENDER_NOTES_LABEL} hidden={!notes.open} tabIndex={0}>
      {/* The section is a scrolling region, so it takes keyboard focus (tabIndex 0) to be scrolled. */}
      <div role="group" aria-label={RENDER_CHANGES_LABEL}>
        {failures.map((note) => (
          <p key={note.key} className="render-note" data-tone={note.tone} data-testid={`render-note-${note.key}`}>
            {note.text}
          </p>
        ))}
        <ul className="render-changes">
          {renderChanges(tab).map((change) => {
            const ChangeIcon = change.crawler ? RobotIcon : CHANGE_ICONS[change.key];
            return (
              <li key={change.key} className="render-change" data-testid={`render-change-${change.key}`}>
                <div className="render-change-head">
                  <ChangeIcon />
                  <span className="render-change-title">{change.title}</span>
                  {change.crawler ? (
                    <span className="render-change-tag" data-tone="warn" data-testid={IDS.crawler}>
                      {NOT_THE_REAL_CRAWLER_LABEL}
                    </span>
                  ) : null}
                  {change.unconfirmed ? (
                    <span className="render-change-tag" data-tone="danger">
                      {RENDER_UNCONFIRMED}
                    </span>
                  ) : null}
                </div>
                <p className="render-change-note">
                  {change.note}
                  {change.value === undefined ? null : <span className="render-change-value"> {change.value}</span>}
                </p>
              </li>
            );
          })}
        </ul>
        {limited.length > 0 ? (
          <ul ref={full} id={LIMITS_ID} className="render-notes-full" hidden={!limits}>
            {limited.map((note) => (
              <li key={note.key} data-testid={`render-note-${note.key}`}>
                {note.detail ? <span className="render-note-name">{note.text}</span> : note.text}
                {note.detail ? ` ${note.detail}` : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="render-notes-foot">
        {limited.length > 0 ? (
          <button type="button" className="render-notes-limits" data-testid={IDS.notesLimits} aria-expanded={limits} aria-controls={LIMITS_ID} onClick={() => setLimits(!limits)}>
            {RENDER_NOTES_LIMITS_LABEL}
            <ChevronIcon />
          </button>
        ) : null}
        {tab.renderProfile?.pinned === true ? (
          <span className="render-notes-pinned" data-testid="render-note-pinned">
            <PinIcon />
            {PINNED_TO_SITE_LABEL}
          </span>
        ) : null}
        <span className="render-notes-end">
          {renderNeedsReload(tab) ? (
            <button type="button" className="render-button render-button-primary" data-testid={IDS.notesReload} onClick={() => void actions.reload()}>
              {RELOAD_TO_APPLY_LABEL}
            </button>
          ) : null}
          <button type="button" className="tool render-notes-close" data-testid={IDS.notesClose} aria-label={RENDER_NOTES_CLOSE_LABEL} title={RENDER_NOTES_CLOSE_LABEL} onClick={close}>
            <CloseIcon />
          </button>
        </span>
      </div>
    </section>
  );
}

/**
 * Each tab's notes row, kept in the chrome (`trackRenderNotes`): updated from every browser state, the
 * background tabs' too, so a warning that starts to apply to a tab in the background opens its row for when
 * it is shown. Returns whether the active tab's row is open, and its toggle (the status bar's chip).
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

/** Where the typed position is on the globe: the equator, the prime meridian and a line each 60° and 45°, the point on its two lines. */
function PositionGrid({ draft }: { readonly draft: GeolocationDraft }) {
  const { width, height, label, empty } = RENDER_CUSTOM_GRID;
  const position = draftPosition(draft);
  const x = position === null ? 0 : ((position.longitude + 180) / 360) * width;
  const y = position === null ? 0 : ((90 - position.latitude) / 180) * height;
  const meridians = [60, 120, 240, 300].map((degrees) => `M${(degrees / 360) * width} 0V${height}`);
  return (
    <svg className="render-custom-grid" data-testid="render-custom-grid" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${label}: ${position === null ? empty : positionText(position)}`}>
      <path className="render-custom-grid-line" d={`${meridians.join('')}M0 ${height / 4}H${width}M0 ${(height / 4) * 3}H${width}`} />
      <path className="render-custom-grid-axis" d={`M${width / 2} 0V${height}M0 ${height / 2}H${width}`} />
      {position === null ? null : (
        <>
          <path className="render-custom-grid-cross" d={`M${x} 0V${height}M0 ${y}H${width}`} />
          <circle className="render-custom-grid-point" cx={x} cy={y} r="3.5" />
        </>
      )}
    </svg>
  );
}

type CustomInput = keyof GeolocationDraft | 'user-agent';

/** The custom field in the page header: a custom user agent, or a location; Set, Cancel, Esc. */
export function RenderCustomFieldForm({ field, tab, onDone }: { readonly field: RenderCustomField; readonly tab: RenderControlTab; readonly onDone: () => void }) {
  const first = useRef<HTMLInputElement>(null);
  // On opening, and when its Custom… item is chosen again while it is open (the menu button is still in the
  // address bar): what is typed stays, and focus comes back to the first input.
  useEffect(() => first.current?.focus(), [field.seq]);
  const state = tab.renderProfile;
  const [userAgent, setUserAgent] = useState(() => (state?.profile.userAgent === 'custom' ? state.profile.customUserAgent : ''));
  const [geo, setGeo] = useState<GeolocationDraft>(() => geolocationDraftOf(tab.tabOverrides.geolocation));
  const [error, setError] = useState<{ field: CustomInput; message: string } | null>(null);
  const message = useRef<HTMLParagraphElement>(null);
  const validation = (name: CustomInput) => (error?.field === name ? { 'aria-invalid': true, 'aria-describedby': 'render-custom-error' } : {});
  const editCoordinate = (name: keyof GeolocationDraft, value: string) => {
    if (error?.field === name) setError(null);
    setGeo({ ...geo, [name]: value });
  };

  useLayoutEffect(() => {
    const alert = message.current;
    if (!alert) return;
    const input = alert.closest('form')?.querySelector<HTMLInputElement>('[aria-invalid="true"]');
    input?.focus({ preventScroll: true });
    alert.scrollIntoView?.({ block: 'nearest' });
    input?.scrollIntoView?.({ block: 'nearest' });
  }, [error]);
  const label = RENDER_CUSTOM_FIELD_LABELS[field.kind];
  const set = (): void => {
    if (field.kind === 'user-agent') {
      const checked = profileOfDraft({ ...draftOf(state), userAgent: 'custom', customUserAgent: userAgent });
      if (!checked.ok) return setError({ field: 'user-agent', message: checked.error });
      const edit = editRenderProfile(state?.profile ?? DEFAULT_RENDER_PROFILE, { kind: 'custom-user-agent', text: checked.profile.customUserAgent });
      // The tab's own profile; the site's pin, if any, stays (`pin` left out, as the menu's items).
      if (edit.kind === 'set') void actions.setRenderProfile(field.tabId, edit.profile);
      else if (edit.kind === 'clear') void actions.clearRenderProfile(field.tabId);
    } else {
      const checked = geolocationOfDraft(geo);
      if (!checked.ok) return setError({ field: checked.field, message: checked.error });
      void actions.setTabOverrides(field.tabId, { ...tab.tabOverrides, geolocation: checked.geolocation });
    }
    onDone();
  };
  const buttons = (
    <span className="render-custom-buttons">
      <button type="submit" className="render-button render-button-primary" data-testid={IDS.customSet}>
        {RENDER_CUSTOM_SET_LABELS[field.kind]}
      </button>
      <button type="button" className="render-button" data-testid={IDS.customCancel} onClick={onDone}>
        {RENDER_CUSTOM_CANCEL_LABEL}
      </button>
    </span>
  );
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
      {field.kind === 'location' ? <PositionGrid draft={geo} /> : null}
      <div className="render-custom-main">
        <div className="render-custom-row">
          <span className="render-custom-title">{label}</span>
          {field.kind === 'user-agent' ? (
            <input
              ref={first}
              className="render-custom-input render-custom-ua"
              data-testid={IDS.customUserAgent}
              {...validation('user-agent')}
              aria-label={label}
              placeholder="User-Agent header"
              spellCheck={false}
              maxLength={MAX_CUSTOM_USER_AGENT_LENGTH}
              value={userAgent}
              onChange={(event) => {
                setError(null);
                setUserAgent(event.target.value);
              }}
            />
          ) : (
            <ChipGroup label={RENDER_CUSTOM_CITIES_LABEL}>
              {GEOLOCATION_PRESETS.map((city) => {
                const at = draftPosition(geo);
                const pressed = at !== null && at.latitude === city.geolocation.latitude && at.longitude === city.geolocation.longitude;
                return (
                  <Chip
                    key={city.id}
                    pressed={pressed}
                    data-testid={`render-custom-city-${city.id}`}
                    onClick={() => {
                      setError(null);
                      setGeo(geolocationDraftOf(city.geolocation));
                    }}
                  >
                    {city.label}
                  </Chip>
                );
              })}
            </ChipGroup>
          )}
          {field.kind === 'user-agent' ? buttons : null}
        </div>
        {field.kind === 'location' ? (
          <div className="render-custom-row render-custom-coordinates">
            <label className="render-custom-input render-custom-labelled">
              Latitude
              <input ref={first} className="render-custom-number" data-testid={IDS.customLatitude} {...validation('latitude')} inputMode="decimal" value={geo.latitude} onChange={(event) => editCoordinate('latitude', event.target.value)} />
            </label>
            <label className="render-custom-input render-custom-labelled">
              Longitude
              <input className="render-custom-number" data-testid={IDS.customLongitude} {...validation('longitude')} inputMode="decimal" value={geo.longitude} onChange={(event) => editCoordinate('longitude', event.target.value)} />
            </label>
            <label className="render-custom-input render-custom-labelled">
              Accuracy
              <input
                className="render-custom-number render-custom-metres"
                data-testid={IDS.customAccuracy}
                {...validation('accuracy')}
                aria-label={`Accuracy in metres (${GEOLOCATION_LIMITS.minAccuracy}–${GEOLOCATION_LIMITS.maxAccuracy})`}
                inputMode="numeric"
                value={geo.accuracy}
                onChange={(event) => editCoordinate('accuracy', event.target.value)}
              />
              <span aria-hidden="true">m</span>
            </label>
            {buttons}
          </div>
        ) : null}
        {error !== null ? (
          <p ref={message} className="render-custom-error" id="render-custom-error" role="alert" data-testid="render-custom-error">
            {error.message}
          </p>
        ) : null}
        {field.kind === 'location' ? <p className="render-custom-note">{GEOLOCATION_FIELD_NOTE}</p> : null}
      </div>
    </form>
  );
}
