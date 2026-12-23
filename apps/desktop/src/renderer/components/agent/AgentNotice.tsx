import { useState } from 'react';
import type { AgentNoticeView } from '@app/specs/agent-session.spec';
import { visibleNotice } from '../../agent-view';
import { CloseIcon } from '../../icons';

/**
 * Why a send or a skill run was refused, right above the composer it came from: it shows wherever the
 * composer does (the chat and Chats, and the line with Stop in every view), and is still there on the way back from
 * Agent settings. In a low panel it gives way to a waiting request (agent.css). Dismissing it hides that one only.
 */
export function AgentNotice({ notice, onOpenSettings, onDismissed }: { readonly notice: AgentNoticeView | null; readonly onOpenSettings: (() => void) | null; readonly onDismissed: () => void }) {
  const [dismissed, setDismissed] = useState(0);
  const shown = visibleNotice(notice, dismissed);
  if (shown === null) return null;
  return (
    <div className="agent-banner" role="status" data-testid="agent-notice" data-kind={shown.kind}>
      <span className="agent-banner-text">{shown.message}</span>
      {shown.kind === 'setup-needed' && onOpenSettings !== null ? (
        <button type="button" className="agent-link" onClick={onOpenSettings}>
          Settings
        </button>
      ) : null}
      <button
        type="button"
        className="tool agent-banner-close"
        aria-label="Dismiss"
        title="Dismiss"
        onClick={() => {
          setDismissed(shown.seq);
          onDismissed();
        }}
      >
        <CloseIcon />
      </button>
    </div>
  );
}
