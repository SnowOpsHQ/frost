import { actions } from './ipc';

// Where focus goes when its control is gone and nothing nearer can take it (`browse-guard.feature.md`,
// `command-palette.feature.md`, `update-client.feature.md`): the page; with no page to focus, the main
// button of the panel in its place; else the address bar. Noticing that a control went is
// `hooks/useFocusKept.ts`; this only answers where to.

/** Whether focus fell to the page's body: nothing in the chrome holds it. */
export const focusFell = (): boolean => document.activeElement === null || document.activeElement === document.body;

const inTheChrome = (): HTMLElement | null => document.querySelector<HTMLElement>('.page-fallback .panel-button-primary') ?? document.querySelector<HTMLElement>('.address-input');

/**
 * Sends focus to the page and answers `null`, or answers the chrome's own element for the caller to focus. While the
 * window (or the page) has the focus instead of the chrome, the page is never asked for it: only the chrome's
 * own place is kept for when the user comes back.
 */
export function pageFocus(): HTMLElement | null {
  if (!document.hasFocus()) return inTheChrome();
  void Promise.resolve(actions.focusPage())
    .catch(() => false)
    .then((onPage) => {
      if (onPage !== true && focusFell()) inTheChrome()?.focus();
    });
  return null;
}
