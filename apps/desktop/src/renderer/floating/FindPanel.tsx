import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { FIND_IN_FIELD, FIND_PAGE_MOVED, FIND_PLACEHOLDER, FIND_QUOTES_UNAVAILABLE, FIND_TEXT_MAX_CHARS, findCountLabel, findListLabel, findPlacesNote } from '@app/specs/browser-polish.spec';
// Type-only (its Zod schemas must stay out of this bundle: strict Trusted Types).
import type { FloatingFind } from '@app/specs/floating-view.schema';
import { ChevronIcon, CloseIcon, SearchIcon } from '../icons';
import { floatingActions } from './ipc';

// Find in page (spec `browser-polish.spec.ts`; acceptance `browser-polish.feature.md`, Find in page and Matches in
// their sentences). Main owns the state per tab and runs `findInPage`; the text typed here goes only to main, and the
// sentences come from the page: untrusted text, drawn as text.

/** The last focus request taken (one counter for every tab: a bar shown again after a switch is not one). */
let focusSeen = 0;

/** The matches in the words around them, the active one marked; one goes to its match. */
function Sentences({ find, list }: { readonly find: FloatingFind; readonly list: NonNullable<FloatingFind['list']> }) {
  const active = useRef<HTMLButtonElement>(null);
  const current = find.quotes === 'shown' ? find.active : 0;
  useEffect(() => {
    // Its answer (a promise for the end of the scroll) is not this effect's clean-up.
    active.current?.scrollIntoView?.({ block: 'nearest' });
  }, [current, list]);
  const part = findListLabel(list.from, list.rows.length, find.matches);
  return (
    <>
      <ul className="find-list" data-testid="find-list" aria-label="Matches">
        {list.rows.map((row, index) => {
          const ordinal = list.from + index;
          return (
            <li key={ordinal}>
              <button ref={ordinal === current ? active : undefined} type="button" data-testid="find-match" aria-current={ordinal === current ? 'true' : undefined} onClick={() => void floatingActions.goTo(find.tabId, find.reading, ordinal)}>
                {row === null ? (
                  FIND_IN_FIELD
                ) : (
                  <bdi>
                    {row.before}
                    <b>{row.match}</b>
                    {row.after}
                  </bdi>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {find.quotes === 'shown' && part !== '' ? <p className="find-note">{part}</p> : null}
    </>
  );
}

/** `asking`: a permission request is asked under the field, so nothing the page can change is drawn above it. Key it by tab. */
export function FindPanel({ find, asking, input }: { readonly find: FloatingFind; readonly asking: boolean; readonly input: RefObject<HTMLInputElement | null> }) {
  const [text, setText] = useState(find.text);
  const [matchCase, setMatchCase] = useState(find.matchCase);
  const { tabId } = find;

  // Main asked for the bar (Mod+F, the menu, the palette): focus it, the text selected.
  useEffect(() => {
    if (find.focusSeq <= focusSeen) return;
    focusSeen = find.focusSeq;
    input.current?.focus();
    input.current?.select();
  }, [find.focusSeq]);

  const search = (next: string, nextCase: boolean) => void floatingActions.search(tabId, next, nextCase);
  // Before Chromium has counted (or after the page moved on) there may be some: a step finds out.
  const none = find.text === '' || (find.counted && find.matches === 0);
  const step = (forward: boolean) => {
    if (!none) void floatingActions.step(tabId, forward);
  };
  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void floatingActions.step(tabId, !event.shiftKey);
  };
  const close = () => void floatingActions.closeFind(tabId);
  const note = find.quotes === 'unavailable' ? FIND_QUOTES_UNAVAILABLE : find.quotes === 'moved' ? FIND_PAGE_MOVED : find.places !== null && find.text !== '' ? findPlacesNote(find.places) : '';
  return (
    <div
      className="find-panel"
      role="search"
      aria-label="Find in page"
      onKeyDown={(event) => {
        // (An input method's own Escape, or one held since a request it answered, isn't for the bar.)
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        if (!event.repeat) close();
      }}
    >
      <div className="find-bar" data-testid="find-bar">
        <span className="find-icon" aria-hidden="true">
          <SearchIcon />
        </span>
        <input
          ref={input}
          className="find-input"
          data-testid="find-input"
          type="text"
          spellCheck={false}
          autoComplete="off"
          aria-label={FIND_PLACEHOLDER}
          placeholder={FIND_PLACEHOLDER}
          maxLength={FIND_TEXT_MAX_CHARS}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            search(event.target.value, matchCase);
          }}
          onKeyDown={onInputKeyDown}
        />
        <output className="find-count" data-testid="find-count" aria-live="polite" data-empty={find.text !== '' && none}>
          {findCountLabel(find)}
        </output>
        <button
          type="button"
          className="find-tool find-case"
          data-testid="find-case"
          aria-pressed={matchCase}
          aria-label="Match case"
          title="Match case"
          onClick={() => {
            setMatchCase(!matchCase);
            search(text, !matchCase);
          }}
        >
          Aa
        </button>
        {/* Not `disabled`: the last match can go while one of them has the focus. */}
        <button type="button" className="find-tool find-previous" data-testid="find-previous" aria-label="Previous match" title="Previous match (Shift+Enter)" aria-disabled={none} onClick={() => step(false)}>
          <ChevronIcon />
        </button>
        <button type="button" className="find-tool" data-testid="find-next" aria-label="Next match" title="Next match (Enter)" aria-disabled={none} onClick={() => step(true)}>
          <ChevronIcon />
        </button>
        <button type="button" className="find-tool" data-testid="find-close" aria-label="Close find bar" title="Close (Esc)" onClick={close}>
          <CloseIcon />
        </button>
      </div>
      {asking ? null : (
        <>
          {find.list && find.text !== '' ? <Sentences find={find} list={find.list} /> : null}
          {note === '' ? null : (
            <p className="find-note" data-testid="find-note" data-quotes={find.quotes}>
              {note}
            </p>
          )}
        </>
      )}
    </div>
  );
}
