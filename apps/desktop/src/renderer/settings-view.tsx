import { useEffect, useMemo, useReducer, useRef, useState, type KeyboardEvent } from 'react';
// Type-only from browser.spec (its Zod schemas must stay out of this bundle: strict Trusted Types).
import type { TabState } from '@app/specs/browser.spec';
import type { AccountState, AccountStatus } from '@app/specs/account-state.schema';
import { ACCOUNT_SETTINGS_TEXT, SETTINGS_GROUPS, SETTINGS_SECTIONS, SETTINGS_TITLE, settingsLanding, settingsSectionInView, settingsSectionsShown, type SettingsSectionId } from '@app/specs/account-settings.spec';
import { useFocusKept } from './hooks/useFocusKept';
import { CloseIcon } from './icons';
import { actions } from './ipc';
import { registerPaletteActions, watchPaletteInputs } from './palette/registry';
import { AccountSettings } from './settings-account';
import { AiChecksSettings } from './settings-ai-checks';
import { AppearanceSettings } from './settings-appearance';
import { DataSourcesSettings } from './settings-data-sources';
import { GscSettings } from './settings-gsc';
import { HistorySettings } from './settings-history';
import { LocationsSettings } from './settings-locations';
import { accountStore, gscStore, settingsActions, useAccountState, useGscStatus, useSettingsMenuSeq } from './settings-hooks';
import { closeCancelsSignIn, holdsSheet, isMenuRequest, onSettingsCloseAsked, onSettingsRequest, opensForConfirmation, requestSettings, SETTINGS_CLOSED, settingsOpened, settingsReducer } from './settings-open';
import { settingsPaletteSources, watchSettingsAvailability } from './settings-palette';
import { TelemetrySettings } from './settings-telemetry';
import './settings.css';

// The Settings view (Phase 4 Task 9; acceptance `account-settings.feature.md`): a sheet that fills the
// page column while open (the page area below is laid out zero-high by `settings.css`, so the tab's
// view never covers it), with the sections of `SETTINGS_SECTIONS`, listed in `SETTINGS_GROUPS`. Opened by the palette (`settings-palette.ts`), the menu's Settings… (main's
// `account.settingsWatch` counter), and a
// sign-in that waits for its confirmation; closed by Close, Esc, History opening, another tab or a new
// document. While a confirmation waits, History and page changes leave it open and Close / Esc cancel
// the sign-in first, so a waiting confirmation is never hidden. When it closes and focus was inside it,
// focus goes to the page (else the address bar). The settings sections use main's values and procedures.
// A section this build has nothing for (accounts or Search Console unconfigured, as main says) is left
// out, and a request for it lands on the top of the sheet (`settingsSectionsShown`, `settingsLanding`).
// The section list marks the section in view as the content scrolls (`settingsSectionInView`); a
// request marks its own section until the content is scrolled again.

/** Where focus goes once the sheet is gone (if it was inside): the page, else the address bar. */
function focusAfterClose(): void {
  void actions.focusPage().then((onPage) => {
    if (!onPage && (document.activeElement === null || document.activeElement === document.body)) document.querySelector<HTMLElement>('[data-testid="address"]')?.focus();
  });
}

// The palette's Settings actions, once per module instance.
const unregisterPaletteActions = registerPaletteActions(
  ...settingsPaletteSources({ openSettings: requestSettings, accountStatus: () => accountStore.current()?.status ?? null, gscConfigured: () => gscStore.current()?.configured ?? null }),
);
import.meta.hot?.dispose(unregisterPaletteActions);
// Their availability reads main's answers, so an open palette resolves again when either changes.
const unwatchPaletteInputs = watchPaletteInputs(watchSettingsAvailability([accountStore, gscStore]));
import.meta.hot?.dispose(unwatchPaletteInputs);

const headingId = (section: SettingsSectionId) => `settings-section-${section}`;

function SettingsView({ sections, section, focusSeq, account, tabId, closeLabel, onClose, onSection }: {
  /** The sections shown, in order (`settingsSectionsShown`). */
  readonly sections: readonly SettingsSectionId[];
  /** The section asked for, as it lands (`settingsLanding`: always one of `sections`). */
  readonly section: SettingsSectionId;
  readonly focusSeq: number;
  readonly account: AccountState | null;
  /** The active tab (AI checks' state is read per tab; the mode is the app's). */
  readonly tabId: number | undefined;
  readonly closeLabel: string;
  readonly onClose: () => void;
  readonly onSection: (section: SettingsSectionId) => void;
}) {
  const sheet = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  // A control went with what it did (Connect, Try again): focus goes to its section's heading.
  useFocusKept(sheet, (near) => (near.closest('.settings-section') ?? sheet.current)?.querySelector<HTMLElement>('.settings-section-title'));
  // The section the list marks: the one asked for, then the one in view as the content scrolls.
  const [current, setCurrent] = useState(section);
  // Where the content was scrolled to by the last request (`null` once scrolled since): until then the
  // section asked for stays current, even when its heading cannot reach the top (the end of the content).
  const pinned = useRef<number | null>(null);
  const pin = () => {
    pinned.current = content.current?.scrollTop ?? null;
  };
  // Each request moves focus to its section's heading (and scrolls it into view).
  useEffect(() => {
    const heading = sheet.current?.querySelector<HTMLElement>(`#${headingId(section)}`);
    // On Account with a confirmation waiting, its question takes focus (it is what to answer).
    const question = section === 'account' ? sheet.current?.querySelector<HTMLElement>('#account-question') : null;
    (question ?? heading)?.focus();
    heading?.scrollIntoView({ block: 'start' });
    setCurrent(section);
    pin();
  }, [section, focusSeq]);
  /** The section in view now (`null` without content or sections). */
  const sectionInView = (): SettingsSectionId | null => {
    const box = content.current;
    if (!box) return null;
    // Each heading's offset from the top of the scrolled area.
    const origin = box.getBoundingClientRect().top - box.scrollTop;
    const tops = sections.flatMap((id) => {
      const heading = box.querySelector<HTMLElement>(`#${headingId(id)}`);
      return heading ? [{ id, top: heading.getBoundingClientRect().top - origin }] : [];
    });
    return settingsSectionInView(tops, box);
  };
  const onScroll = () => {
    const box = content.current;
    if (!box) return;
    // The request's own scroll (its event comes after the effect): the section asked for stays current.
    if (pinned.current !== null) {
      if (Math.abs(box.scrollTop - pinned.current) <= 1) return;
      // Moved up onto the end of the content: the layout clamped it (a section left out, the sheet
      // resized), since a user scrolling up from a valid position cannot land past the end. Move the pin.
      if (box.scrollTop < pinned.current && box.scrollTop >= box.scrollHeight - box.clientHeight - 1) return pin();
    }
    pinned.current = null;
    const inView = sectionInView();
    if (inView !== null) setCurrent(inView);
  };
  // Worked out again with no scroll when the sections shown change (main's late answer leaves one out)
  // or the content is resized; a section asked for that is still shown stays current.
  const sectionInViewRef = useRef(sectionInView);
  sectionInViewRef.current = sectionInView;
  useEffect(() => {
    const box = content.current;
    if (!box) return;
    const recompute = () => {
      // A late answer can grow an earlier section without resizing the scroll box. Follow the
      // requested heading until the user scrolls, without stealing focus from a control.
      if (pinned.current !== null) {
        box.querySelector<HTMLElement>(`#${headingId(section)}`)?.scrollIntoView({ block: 'start' });
        pin();
      }
      const inView = sectionInViewRef.current();
      setCurrent((last) => (pinned.current !== null && sections.includes(last) ? last : (inView ?? last)));
    };
    recompute();
    if (typeof ResizeObserver === 'undefined') return;
    const resized = new ResizeObserver(recompute);
    resized.observe(box);
    for (const child of box.querySelectorAll('.settings-section')) resized.observe(child);
    return () => resized.disconnect();
  }, [sections, section]);
  // Closed for any reason with focus inside: the sheet's nodes are gone, so focus fell to the body.
  // Checked once this commit's effects ran: a sheet that replaced this one has focused itself by then
  // (React runs this cleanup before the new sheet's mount effect), and keeps focus.
  useEffect(
    () => () => {
      queueMicrotask(() => {
        if (document.activeElement === null || document.activeElement === document.body) focusAfterClose();
      });
    },
    [],
  );
  const entries = SETTINGS_SECTIONS.filter((entry) => sections.includes(entry.id));
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    // Let the native picker cancel first. Its option events bubble through the sheet.
    if (event.key !== 'Escape' || event.defaultPrevented || event.currentTarget.querySelector('select:open')) return;
    event.preventDefault();
    onClose();
  };
  return (
    <section ref={sheet} className="settings-sheet" data-testid="settings-view" aria-labelledby="settings-title" onKeyDown={onKeyDown}>
      <div className="settings">
        <header className="settings-header">
          <h1 className="settings-title" id="settings-title">
            {SETTINGS_TITLE}
          </h1>
          <button type="button" className="settings-close" data-testid="settings-close" aria-label={closeLabel} title={`${closeLabel} (Esc)`} onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        <div className="settings-body">
          <nav className="settings-nav" aria-label="Settings sections">
            {SETTINGS_GROUPS.map((group) => (
              <div key={group.id} className="settings-nav-group" role="group" aria-labelledby={`settings-group-${group.id}`}>
                <span className="settings-nav-caption" id={`settings-group-${group.id}`}>
                  {group.label}
                </span>
                {entries
                  .filter((entry) => entry.group === group.id)
                  .map((entry) => (
                    <button key={entry.id} type="button" className="settings-nav-item" data-testid={`settings-nav-${entry.id}`} aria-current={entry.id === current ? 'true' : undefined} onClick={() => onSection(entry.id)}>
                      {entry.label}
                    </button>
                  ))}
              </div>
            ))}
          </nav>
          <div ref={content} className="settings-content" data-testid="settings-content" onScroll={onScroll}>
            {entries.map((entry) => (
              <section key={entry.id} className="settings-section" aria-labelledby={headingId(entry.id)} data-testid={`settings-${entry.id}`}>
                <h2 className="settings-section-title" id={headingId(entry.id)} tabIndex={-1}>
                  {entry.label}
                </h2>
                {entry.id === 'account' ? <AccountSettings state={account} /> : null}
                {entry.id === 'appearance' ? <AppearanceSettings /> : null}
                {entry.id === 'search-console' ? <GscSettings /> : null}
                {entry.id === 'data-sources' ? <DataSourcesSettings /> : null}
                {entry.id === 'locations' ? <LocationsSettings /> : null}
                {entry.id === 'ai-checks' ? <AiChecksSettings tabId={tabId} /> : null}
                {entry.id === 'telemetry' ? <TelemetrySettings /> : null}
                {entry.id === 'history' ? <HistorySettings /> : null}
              </section>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * The App slot: holds whether Settings shows. `historySeq` (History's open requests) closes it;
 * opening it calls `onOpen` (App closes History), so at most one of the two shows.
 */
export function SettingsSlot({ tab, historySeq, onOpen }: { readonly tab: Pick<TabState, 'id' | 'documentSeq'> | undefined; readonly historySeq: number | undefined; readonly onOpen: () => void }) {
  const [state, dispatch] = useReducer(settingsReducer, SETTINGS_CLOSED);
  const account = useAccountState();
  const status: AccountStatus | null = account?.status ?? null;
  // What this build has: a section main says is unconfigured is left out (none until main answers).
  const accountUnconfigured = status === 'unconfigured';
  const gscUnconfigured = useGscStatus()?.configured === false;
  const shown = useMemo(() => settingsSectionsShown({ account: accountUnconfigured, 'search-console': gscUnconfigured }), [accountUnconfigured, gscUnconfigured]);
  const latestOnOpen = useRef(onOpen);
  latestOnOpen.current = onOpen;
  const open = (section: SettingsSectionId) => {
    latestOnOpen.current();
    // Phase 11 Task 11: the Help sheets close (one sheet at a time).
    settingsOpened();
    dispatch({ type: 'request', section });
  };
  const openRef = useRef(open);
  openRef.current = open;

  // The palette's requests.
  useEffect(() => onSettingsRequest((section) => openRef.current(section)), []);
  // The menu's (main's counter; its first value is history).
  const menuSeq = useSettingsMenuSeq();
  const seenMenu = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (menuSeq === undefined) return;
    if (isMenuRequest(seenMenu.current, menuSeq)) openRef.current('account');
    seenMenu.current = menuSeq;
  }, [menuSeq]);
  // A sign-in that now waits for its confirmation.
  const lastStatus = useRef<AccountStatus | null>(null);
  useEffect(() => {
    if (opensForConfirmation(lastStatus.current, status)) openRef.current('account');
    lastStatus.current = status;
  }, [status]);
  const holding = holdsSheet(status);
  // Phase 11 Task 11: a Help sheet opening closes Settings, unless a confirmation waits here (the Help sheet stays shut).
  const holdingRef = useRef(false);
  holdingRef.current = holding && state.open;
  useEffect(
    () =>
      onSettingsCloseAsked(() => {
        if (holdingRef.current) return false;
        dispatch({ type: 'close' });
        return true;
      }),
    [],
  );
  // History opening closes Settings; while a confirmation waits, History is closed instead.
  const seenHistory = useRef(historySeq);
  useEffect(() => {
    if (historySeq !== undefined && seenHistory.current !== undefined && historySeq !== seenHistory.current) {
      if (holding && state.open) latestOnOpen.current();
      dispatch({ type: 'history-opened', holding });
    }
    seenHistory.current = historySeq;
    // Only a new History request counts (`holding` and `open` are read as they are then).
  }, [historySeq]);
  // Another tab, or a new document in this one.
  const pageKey = tab ? `${tab.id} ${tab.documentSeq}` : '';
  const seenPage = useRef(pageKey);
  useEffect(() => {
    if (seenPage.current !== pageKey && seenPage.current !== '') dispatch({ type: 'page-changed', holding });
    seenPage.current = pageKey;
  }, [pageKey, holding]);

  if (!state.open) return null;
  const cancels = closeCancelsSignIn(status);
  const close = () => {
    // A waiting confirmation is never hidden: closing cancels the sign-in (main revokes its token).
    if (cancels && account?.requestId) void settingsActions.cancelSignIn(account.requestId);
    dispatch({ type: 'close' });
  };
  return (
    <SettingsView
      sections={shown}
      section={settingsLanding(state.section, shown)}
      focusSeq={state.focusSeq}
      account={account}
      tabId={tab?.id}
      closeLabel={cancels ? ACCOUNT_SETTINGS_TEXT.closeCancels : 'Close settings'}
      onClose={close}
      onSection={(section) => dispatch({ type: 'request', section })}
    />
  );
}
