import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
// Type-only from browser.spec (its Zod schemas must stay out of this bundle: strict Trusted Types).
import type { TabState } from '@app/specs/browser.spec';
import { KEYBOARD_SHORTCUTS, shortcutKeysFor, SHORTCUTS_TEXT, type HelpOpenResult, type HelpSheet, type KeyboardShortcut } from '@app/specs/help.spec';
// Type-only from the Zod specs (their schemas must stay out of this bundle: strict Trusted Types).
import type { HelpOpenLinkInput, HelpViewState } from '@app/specs/whats-new.schema';
import { helpPaletteSources, onHelpSheetRequest, requestHelpSheet } from '../help-palette';
import { CloseIcon, SearchIcon } from '../icons';
import { actions, ipc } from '../ipc';
import { shortcutLabel, shortcutParts } from '../palette/keys';
import { registerPaletteActions } from '../palette/registry';
import { askSettingsToClose, onSettingsOpened } from '../settings-open';
import { useSeqChange } from '../hooks/useSeqChange';
import { closeProjects, onProjectsOpened } from './changes/projects-sheet';
import { closeCrawl, onCrawlOpened } from './crawl/crawl-sheet';
import { closeAiAnswers, onAiAnswersOpened } from './ai-answers/ai-answers-sheet';
import { closeScreenshotEditor, onScreenshotEditorOpened } from '../screenshot-editor';
import { createWatchStore } from '../settings-store';
import '../help.css';

// The keyboard shortcuts screen (Phase 11 Task 11, SL-118; acceptance `help.feature.md`), and what the
// Help sheets share. A sheet fills the page column while open (the page area below is laid out
// zero-high by `help.css`, so the tab's view never covers it). It opens from Help › Keyboard Shortcuts
// (Mod+/; main's `help.watch` counter), the palette and Explore frost; it closes on Close, Esc,
// a page change, and another sheet opening (Help, Settings, History, Projects, the screenshot editor: one at a time). The table is `KEYBOARD_SHORTCUTS` as
// this platform shows it (⌘ on macOS, Ctrl elsewhere), with a filter in the header. Every string is frost's own.

const MAC = /\bMac/.test(navigator.userAgent);

/** Help's calls to main, each from the click or key that asked. */
export const helpActions = {
  openLink: (link: HelpOpenLinkInput): Promise<HelpOpenResult> => ipc.help.openLink.mutate(link).catch(() => 'unavailable' as const),
  whatsNew: () => ipc.help.whatsNew.query().catch(() => null),
  takeWhatsNew: () => ipc.help.takeWhatsNew.mutate().catch(() => false),
};

// The palette's Help actions, once per module instance.
const unregisterPaletteActions = registerPaletteActions(...helpPaletteSources({ openSheet: requestHelpSheet, openLink: (link) => helpActions.openLink({ link }) }));
import.meta.hot?.dispose(unregisterPaletteActions);

/** This window's Help menu requests: one `help.watch` for the chrome. */
const helpMenuStore = createWatchStore<HelpViewState>((since) => ipc.help.watch.query({ sinceSeq: since }), (value) => value.seq);

/** Where focus goes once a sheet is gone (if it was inside): the page, else the address bar. */
function focusAfterClose(): void {
  void actions.focusPage().then((onPage) => {
    if (!onPage && (document.activeElement === null || document.activeElement === document.body)) document.querySelector<HTMLElement>('[data-testid="address"]')?.focus();
  });
}

/** What a Help sheet needs from the App: the active tab, History's requests, and how to close History. */
export interface HelpSheetProps {
  readonly tab: Pick<TabState, 'id' | 'documentSeq' | 'loading'> | undefined;
  /** History's open requests (`BrowserState.historyViewSeq`): History opening closes the sheet. */
  readonly historySeq: number | undefined;
  /** Closes History (the sheet opening closes it: one sheet at a time). */
  readonly onOpen: () => void;
}

/**
 * Whether Help sheet `sheet` shows, `show` and `close`. One sheet at a time: opening it closes
 * Settings (unless a sign-in waits for its confirmation there; then it stays shut and `show` answers
 * `false`), Projects, the screenshot editor and History; it closes when the other Help sheet,
 * Settings, Projects, the screenshot editor or History opens, and when another tab shows or a new document commits in this one. It opens on a request for
 * it (the palette, the Start View, the menu's counter: its first value is history). `focusSeq` rises
 * with every request. An alias can request the same sheet with a different initial choice
 * (Report an Issue opens Feedback with Bug report selected).
 */
export function useHelpSheet(sheet: HelpSheet, { tab, historySeq, onOpen }: HelpSheetProps, alias?: HelpSheet): { readonly request: HelpSheet; readonly open: boolean; readonly focusSeq: number; readonly show: () => boolean; readonly close: () => void } {
  const [state, setState] = useState({ open: false, focusSeq: 0, request: sheet });
  const latestOnOpen = useRef(onOpen);
  latestOnOpen.current = onOpen;
  const close = useCallback(() => setState((was) => (was.open ? { ...was, open: false } : was)), []);
  const show = useCallback((request: HelpSheet = sheet) => {
    if (!askSettingsToClose()) return false;
    closeProjects();
    closeScreenshotEditor();
    closeCrawl();
    closeAiAnswers();
    latestOnOpen.current();
    setState((was) => ({ open: true, focusSeq: was.focusSeq + 1, request }));
    return true;
  }, [sheet]);
  useEffect(
    () =>
      onHelpSheetRequest((asked) => {
        if (asked === sheet || asked === alias) show(asked);
        else close();
      }),
    [sheet, alias, show, close],
  );
  useEffect(() => onSettingsOpened(close), [close]);
  useEffect(() => onScreenshotEditorOpened(close), [close]);
  // Every open request, the first one included (a request counter's first value is not history here).
  useEffect(() => onProjectsOpened(close), [close]);
  useEffect(() => onCrawlOpened(close), [close]);
  useEffect(() => onAiAnswersOpened(close), [close]);
  const menu = useSyncExternalStore(helpMenuStore.subscribe, helpMenuStore.current);
  const seenMenu = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!menu) return;
    if (seenMenu.current !== undefined && menu.seq !== seenMenu.current) {
      if (menu.sheet === sheet || menu.sheet === alias) show(menu.sheet);
      else close();
    }
    seenMenu.current = menu.seq;
  }, [menu, sheet, alias, show, close]);
  useSeqChange(historySeq, close);
  // Another tab, or a new document in this one.
  const pageKey = tab ? `${tab.id} ${tab.documentSeq}` : '';
  const seenPage = useRef(pageKey);
  useEffect(() => {
    if (seenPage.current !== pageKey && seenPage.current !== '') close();
    seenPage.current = pageKey;
  }, [pageKey, close]);
  return { ...state, show, close };
}

/** A Help sheet's frame: heading, Close (and Esc), focus on open, focus back to the page on close. */
export function HelpSheetFrame({ testId, title, closeLabel, focusSeq, onClose, actions, scrollLabel, children }: { readonly testId: string; readonly scrollLabel?: string; readonly title: string; readonly closeLabel: string; readonly focusSeq: number; readonly onClose: () => void; /** Controls of the sheet's own, in its header before Close. */ readonly actions?: ReactNode; readonly children: ReactNode }) {
  const sheet = useRef<HTMLElement>(null);
  const titleId = `${testId}-title`;
  // Before paint, so a key pressed as soon as the sheet shows (Esc) reaches it, not the field that had focus.
  useLayoutEffect(() => {
    const initial = sheet.current?.querySelector<HTMLElement>('[data-help-focus]');
    (initial ?? sheet.current?.querySelector<HTMLElement>(`#${titleId}`))?.focus();
  }, [focusSeq, titleId]);
  // Closed with focus inside: the sheet's nodes are gone, so focus fell to the body. Checked once this
  // commit's effects ran: a sheet that replaced this one has focused itself by then, and keeps focus.
  useEffect(
    () => () => {
      queueMicrotask(() => {
        if (document.activeElement === null || document.activeElement === document.body) focusAfterClose();
      });
    },
    [],
  );
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    onClose();
  };
  return (
    <section ref={sheet} className="help-sheet" data-testid={testId} aria-labelledby={titleId} onKeyDown={onKeyDown}>
      <div className="help">
        <header className="help-header">
          <h1 className="help-title" id={titleId} tabIndex={-1}>
            {title}
          </h1>
          {actions}
          <button type="button" className="help-close" data-testid={`${testId}-close`} aria-label={closeLabel} title={`${closeLabel} (Esc)`} onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        <div className="help-body" role={scrollLabel ? 'region' : undefined} aria-label={scrollLabel} tabIndex={scrollLabel ? 0 : undefined}>
          {children}
        </div>
      </div>
    </section>
  );
}

/** One key combination as this platform shows it, a cap for each key; `to`: a range's last key after it. */
export function ShortcutKeys({ combo, to, mac = MAC }: { readonly combo: string; readonly to?: string; readonly mac?: boolean }) {
  return (
    <span className="help-keys">
      {shortcutParts(combo, mac).map((key, i) => (
        <Fragment key={key}>
          {i > 0 && !mac ? <span className="visually-hidden">+</span> : null}
          <kbd className="help-kbd">{key}</kbd>
        </Fragment>
      ))}
      {to === undefined ? null : (
        <>
          <span className="help-or">{SHORTCUTS_TEXT.to}</span>
          <kbd className="help-kbd">{shortcutParts(to, mac).at(-1)}</kbd>
        </>
      )}
    </span>
  );
}

function ShortcutRow({ shortcut }: { readonly shortcut: KeyboardShortcut }) {
  const [first, ...others] = shortcutKeysFor(shortcut.keys, MAC);
  const range = shortcut.display === 'range';
  return (
    <div className="row-card-row shortcuts-row" data-testid="shortcut" data-shortcut={shortcut.id}>
      <dt className="shortcuts-label">
        {shortcut.label}
        {others.length > 0 && !range ? <span className="row-card-help">{`${SHORTCUTS_TEXT.also} ${others.map((key) => shortcutLabel(key, MAC)).join(` ${SHORTCUTS_TEXT.or} `)}`}</span> : null}
      </dt>
      <dd className="shortcuts-keys">
        <ShortcutKeys combo={first!} {...(range ? { to: others.at(-1) } : {})} />
      </dd>
    </div>
  );
}

/** What the filter reads: the label, its group and the keys, as shown (`⌘K`, `Alt+←`) and spelled out (`Cmd+K`, `Alt+Left`). */
function searchText(group: string, shortcut: KeyboardShortcut): string {
  const keys = shortcutKeysFor(shortcut.keys, MAC).flatMap((key) => [shortcutLabel(key, MAC), key.replace('Mod', MAC ? 'Cmd' : 'Ctrl')]);
  return [shortcut.label, group, ...keys].join(' ').toLowerCase();
}

/** The App slot: the keyboard shortcuts sheet while it is open. */
export function ShortcutsSheet(props: HelpSheetProps) {
  const { open, focusSeq, close } = useHelpSheet('shortcuts', props);
  return open ? <Shortcuts focusSeq={focusSeq} close={close} /> : null;
}

function Shortcuts({ focusSeq, close }: { readonly focusSeq: number; readonly close: () => void }) {
  const [query, setQuery] = useState('');
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const groups = KEYBOARD_SHORTCUTS.map((group) => ({
    ...group,
    shortcuts: group.shortcuts.filter((shortcut) => {
      const text = searchText(group.label, shortcut);
      return shortcutKeysFor(shortcut.keys, MAC).length > 0 && words.every((word) => text.includes(word));
    }),
  })).filter((group) => group.shortcuts.length > 0);
  const count = groups.reduce((sum, group) => sum + group.shortcuts.length, 0);
  return (
    <HelpSheetFrame
      testId="shortcuts-view"
      scrollLabel="Shortcut list"
      title={SHORTCUTS_TEXT.title}
      closeLabel={SHORTCUTS_TEXT.close}
      focusSeq={focusSeq}
      onClose={close}
      actions={
        <label className="shortcuts-find">
          <SearchIcon />
          <input type="search" data-testid="shortcuts-find" aria-label={SHORTCUTS_TEXT.find} placeholder={SHORTCUTS_TEXT.find} value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
      }
    >
      <p className={count > 0 ? 'visually-hidden' : 'help-note'} role="status" data-testid="shortcuts-status">
        {words.length === 0 ? '' : count === 0 ? SHORTCUTS_TEXT.none : `${count} ${count === 1 ? 'shortcut' : 'shortcuts'}`}
      </p>
      <div className="shortcuts-groups">
        {groups.map((group) => (
          <section key={group.id} className="shortcuts-group" data-testid="shortcuts-group" data-group={group.id} aria-labelledby={`shortcuts-${group.id}`}>
            <h2 className="shortcuts-group-title" id={`shortcuts-${group.id}`}>
              {group.label}
            </h2>
            <dl className="row-card">
              {group.shortcuts.map((shortcut) => (
                <ShortcutRow key={shortcut.id} shortcut={shortcut} />
              ))}
            </dl>
            {group.note ? <p className="shortcuts-note">{group.note}</p> : null}
          </section>
        ))}
      </div>
    </HelpSheetFrame>
  );
}
