import { useRef } from 'react';
import type { PermissionPrompt } from '@app/specs/browser.spec';
import { FLOATING_PROMPT_HINT } from '@app/specs/floating-view.spec';
import { promptView } from '../permission-prompt';

/**
 * Says the active tab's permission request once it is on screen, and how to reach it (`permissions.feature.md`, The
 * card): the card is drawn in the floating view, which never takes focus. Said once per request. Always mounted, so
 * assistive technology hears the change.
 */
export function RequestAnnouncement({ prompt, shown }: { readonly prompt: PermissionPrompt | null; readonly shown: boolean }) {
  const said = useRef<string | null>(null);
  if (prompt === null) said.current = null;
  else if (shown) said.current = prompt.id;
  return (
    <p className="visually-hidden" aria-live="polite" data-testid="permission-announcement">
      {prompt !== null && said.current === prompt.id ? `${promptView(prompt).sentence}. ${FLOATING_PROMPT_HINT}` : ''}
    </p>
  );
}
