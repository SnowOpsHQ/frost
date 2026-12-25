import type { KeyboardEvent } from 'react';
import { tablistFocusTarget } from './tablist-keys';

// specs/account-settings.feature.md (settings-keyboard-choices). Theme is local and
// reversible. Browsing retention or AI modes must never trigger a confirmation.
export function moveChoice(event: KeyboardEvent<HTMLElement>, select = false): void {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return;
  const key = event.key === 'ArrowDown' ? 'ArrowRight' : event.key === 'ArrowUp' ? 'ArrowLeft' : event.key;
  const choices = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="radio"]')];
  const index = choices.findIndex((choice) => choice === event.target);
  if (index === -1 || choices[index]?.getAttribute('aria-disabled') === 'true') return;
  const next = tablistFocusTarget(key, index, choices.length);
  if (next === null) return;
  event.preventDefault();
  const target = choices[next]!;
  target.focus();
  if (select && next !== index) target.click();
}
